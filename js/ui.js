// Screen + clicks. Reads Game.state() and redraws everything on each change.

const $ = (s) => document.querySelector(s);
const fmt = (n) => n.toLocaleString("en-US");
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (m) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[m]));
const PREF = (() => { const p = { cut: true, fx: true, confirm: true }; try { Object.assign(p, JSON.parse(localStorage.getItem("vt-fight") || "{}")); } catch { /* private mode */ } return p; })();
function savePref() { try { localStorage.setItem("vt-fight", JSON.stringify(PREF)); } catch { /* private mode */ } if (typeof Cutscene !== "undefined" && Cutscene.setPrefs) Cutscene.setPrefs(PREF); }
const hue = (s) => [...String(s || "x")].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) % 360, 7);

const ui = { sel: null, mode: null, attacker: null, boost: true, unitSel: null, mull: new Set(), pick: new Set(), online: null };
const seen = new Map(); // uid -> card, for the info panel
const ONLINE = new URLSearchParams(location.search).get("online"); // "host" | "join" | null
const imgOf = (c) => (typeof Net !== "undefined" ? Net.img(c) : c.image || "");

// ---------- card pictures: preloaded, kept decoded in memory, with fallback ----------
// Every picture of both decks starts loading when the game starts, so cards never pop in blank.
// A picture that fails is retried once, then the card uses its backup web picture (source.imageWeb),
// then the plain coloured card. When a picture's state changes the table redraws once.
const Pics = (() => {
  const st = new Map(); // url -> {img, ok: null (loading) | true | false, src}
  let redraw = () => {}, t = 0;
  const changed = () => { clearTimeout(t); t = setTimeout(() => redraw(), 60); };
  function load(url) {
    let e = st.get(url);
    if (e) return e;
    const img = new Image();
    img.decoding = "async";
    img.referrerPolicy = "no-referrer";
    e = { img, ok: null, src: url, tries: 0 };
    e.p = new Promise((settle) => {
      img.onload = () => {
        const done = () => { e.ok = true; e.src = img.src; settle(true); if (isWide(img)) changed(); }; // a landscape picture: redraw it sideways
        // decode() can stall in background tabs: never wait more than 1 s for it
        Promise.race([img.decode ? img.decode() : Promise.resolve(), new Promise((r) => setTimeout(r, 1000))]).then(done, done);
      };
      img.onerror = () => {
        if (++e.tries < 2) { setTimeout(() => { img.src = url + (url.includes("?") ? "&" : "?") + "r=" + e.tries; }, 1200); return; }
        e.ok = false;
        settle(false);
        changed();
      };
    });
    img.src = url;
    st.set(url, e);
    return e;
  }
  // sideways-printed order pictures: the upright copy (Upright.turn) replaces them everywhere on the table
  const turned = new Map(); // original src -> blob: URL ("" while making it or when it can't be read)
  function upright(e) {
    if (turned.has(e.src)) return turned.get(e.src) || e.src;
    const src = e.src;
    turned.set(src, "");
    if (typeof Upright !== "undefined") Upright.turn(src).then((u) => { if (!u) return; turned.set(src, u); load(u); changed(); });
    return src;
  }
  // an order printed sideways (its own picture is landscape): only these turn when they are played
  function sideways(c) {
    if (!c || c.type !== "order") return false;
    for (const u of [imgOf(c), c.source && c.source.imageWeb]) {
      const e = u && st.get(u);
      if (e && e.ok !== false) return !!(e.ok && isWide(e.img));
    }
    return false;
  }
  // The picture to draw for card c right now ("" = none)
  function url(c) {
    if (!c || c.hidden) return "";
    for (const u of [imgOf(c), c.source && c.source.imageWeb]) {
      if (!u) continue;
      const e = load(u);
      if (e.ok !== false) return c.type === "order" && e.ok && isWide(e.img) ? upright(e) : e.src;
    }
    return "";
  }
  // Resolves when every picture started so far has loaded or failed; onProgress(0..1)
  function settled(onProgress) {
    const all = [...st.values()];
    let n = 0;
    if (!all.length) { if (onProgress) onProgress(1); return Promise.resolve(); }
    return Promise.all(all.map((e) => e.p.then(() => { n++; if (onProgress) onProgress(n / all.length); })));
  }
  // a landscape card (its picture is wider than tall: crests, tokens, some special cards) is drawn sideways
  const isWide = (img) => img.naturalWidth > img.naturalHeight * 1.1;
  function wide(c) {
    const u = url(c), e = u && [...st.values()].find((x) => x.src === u);
    return !!(e && e.ok && isWide(e.img));
  }
  return { url, load, settled, wide, sideways, onRedraw: (f) => (redraw = f), get size() { return st.size; } };
})();
// Loading screen while the table's pictures load (1–5 s, see loader.js), then the table appears complete
async function loadingTable(msg) {
  const hide = Loader.show(msg);
  try {
    preloadPictures();
    Loader.progress(0);
    await Promise.race([Pics.settled((f) => Loader.progress(f)), new Promise((r) => setTimeout(r, 5000))]); // max 5 s
  } finally { hide(); }
}
// Load every picture the game can show: all cards of both players (+ playmats, + online image map)
function preloadPictures() {
  const S = Game.state();
  if (!S) return;
  S.players.forEach((p) => {
    [...p.deck, ...p.hand, ...p.ride, ...p.soul, ...p.damage, ...p.drop, ...p.bind, ...(p.gDeck || []), ...(p.gUp || []), ...Object.values(p.slots).filter(Boolean).flatMap((s) => [s.card, s.heart, s.mate, s.heartMate, ...(s.under || []), ...(s.arms || [])].filter(Boolean)), ...(p.orderZone || [])].forEach((c) => Pics.url(c));
  });
  if (typeof Net !== "undefined") Object.values(Net.images).forEach((u) => u && Pics.load(u));
}
// Online: you may only act when the engine is waiting on your seat.
const myMove = () => (ui.online ? Game.state().controller === ui.online.seat : ui.bot ? Game.state().controller === 0 : true);

// ---------- setup ----------
async function loadSetup() {
  await DB.removeSamples();
  const decks = await DB.all("decks");
  const byId = Object.fromEntries((await DB.all("cards")).map((c) => [c.id, c]));
  const opts = decks.map((d) => {
    const bad = validateDeck(d, byId);
    return `<option value="${esc(d.id)}">${esc(d.name)} · ${esc(FORMATS[formatOf(d)].label)}${bad.length ? " ⚠ " + esc(bad[0]) : ""}</option>`;
  }).join("") || `<option value="">No decks yet: build one in the editor</option>`;
  $("#d1").innerHTML = opts;
  const me = typeof Auth !== "undefined" && Auth.get();
  if (me) $("#n1").value = me.name;
  if (ONLINE && !ui.netReady) setupOnline();
  if (BOSS) setupBoss();
  if (BOT) {
    $("#botBox").hidden = false;
    $("#d2").innerHTML = `<option value="same">Same as mine</option>` + opts;
    $("#botLevel").value = Bot.LEVELS.includes(BOT) ? BOT : "normal";
    $("#setup h1").textContent = "Play vs Bot";
    $("#n1Label").textContent = "Your name";
  }
}

// ---------- staying in a match ----------
// the screen stays on while a game runs (a locked phone would cut the connection)
let wakeLock = null, wantAwake = false;
async function keepAwake() {
  wantAwake = true;
  try { if (navigator.wakeLock && !document.hidden && (!wakeLock || wakeLock.released)) wakeLock = await navigator.wakeLock.request("screen"); } catch { /* not allowed or low battery */ }
}
document.addEventListener("visibilitychange", () => { if (!document.hidden && wantAwake) keepAwake(); });
// the guest's seat, kept so a reloaded or killed page can come back (3 hours)
const SEAT = "vt-online-seat";
function savedSeat() { try { const s = JSON.parse(localStorage.getItem(SEAT) || "null"); return s && s.code && Date.now() - s.at < 3 * 3600e3 ? s : null; } catch { return null; } }
function saveSeat(s) { try { if (s) localStorage.setItem(SEAT, JSON.stringify(s)); else localStorage.removeItem(SEAT); } catch { /* blocked storage */ } }
// leaving in the middle of an online game asks first (the host's page holds the whole game)
const midGame = () => { const S = Game.state(); return !!(ui.online && S && S.winner === null); };
let leaving = false; // already confirmed with the question below
window.addEventListener("beforeunload", (e) => { if (midGame() && !leaving) { e.preventDefault(); e.returnValue = ""; } });
if (typeof Loader !== "undefined") Loader.canLeave = () => !midGame() || (leaving = confirm(ONLINE === "host" ? "Leave the game? It ends for both players." : "Leave the game? You can rejoin with the same code."));

// ---------- online setup (host / join) ----------
const netStatus = (t) => ($("#netStatus").textContent = t);
async function setupOnline() {
  ui.netReady = true;
  document.body.classList.add("online", "online-" + ONLINE);
  $("#onlineBox").hidden = false;
  $("#n1Label").textContent = "Your name";
  $("#setup h1").textContent = ONLINE === "host" ? "Host online" : "Join online";
  const btn = $("#startBtn");
  if (ONLINE === "join") {
    btn.textContent = "Join game"; netStatus("Type the host's room code, pick your deck, then join.");
    const saved = savedSeat(); // this page was closed or reloaded in the middle of a game
    if (saved) { $("#joinCode").value = saved.code; btn.textContent = "Rejoin game"; netStatus(`You were in room ${saved.code}. Press Rejoin to carry on.`); }
    return;
  }
  btn.disabled = true;
  btn.textContent = "Waiting for opponent…";
  netStatus("Opening a room…");
  try {
    $("#roomCode").textContent = await Net.host(onNet);
    netStatus("Send this code to your opponent. Keep this page open.");
  } catch (e) { netStatus(e.message); btn.textContent = "Couldn't open a room"; }
}
function onNet(ev) {
  if (ev.type === "joined") {          // host: guest is here
    ui.guest = ev;
    netStatus(`${ev.name} joined with “${ev.deck.name}”. Press Start when ready.`);
    Object.assign($("#startBtn"), { disabled: false, textContent: "Start game" });
  } else if (ev.type === "start") {    // guest: host started the match
    const rejoined = !!ui.online && !$("#netLost").hidden; // back after a drop: no loading screen, just carry on
    ui.sleeves = (ev.sleeves || []).map((x) => (/^data:image\//.test(x) ? x : ""));
    Object.assign(ui, { online: { seat: ev.seat }, sel: null, mode: null, attacker: null, unitSel: null, mull: new Set(), pick: new Set() });
    $("#setup").hidden = true;
    $("#win").hidden = true;
    $("#netLost").hidden = true;
    keepAwake();
    if (rejoined) { toast("Back in the game"); FX.reset(); } else loadingTable("Joining the table…");
  } else if (ev.type === "retry") {
    if (ui.online && !$("#netLost").hidden) $("#netLostText").innerHTML = `Lost connection to the host. Reconnecting…<br><span>Room ${esc(Net.code)} · try ${ev.n}. The host's screen may be off.</span>`;
  } else if (ev.type === "left") {
    if (!ui.online) {                   // still on the setup screen
      netStatus(ONLINE === "host" ? "Opponent left. Waiting for someone to join…" : "Disconnected from the host.");
      if (ONLINE === "host") Object.assign($("#startBtn"), { disabled: true, textContent: "Waiting for opponent…" });
      else Object.assign($("#startBtn"), { disabled: false, textContent: "Join game" });
      return;
    }
    const host = ONLINE === "host";
    $("#netLostText").innerHTML = host
      ? `Your opponent disconnected. Waiting for them to come back…<br><span>They reconnect by themselves, or can join again with code <b>${esc(Net.code)}</b>. The game is kept: don't close this page.</span>`
      : `Lost connection to the host. Reconnecting…<br><span>Room ${esc(Net.code)}</span>`;
    $("#netRetry").hidden = host;
    $("#netRetry").textContent = "Try now";
    $("#netLost").hidden = false;
  } else if (ev.type === "back") {     // host: guest rejoined mid-game
    $("#netLost").hidden = true;
    toast("Your opponent is back");
  } else if (ev.type === "error") toast(ev.msg);
}
async function joinOnline() {
  const btn = $("#startBtn");
  btn.disabled = true;
  btn.textContent = "Connecting…";
  try {
    const deck = await DB.loadDeck($("#d1").value);
    const name = $("#n1").value.trim() || "Guest";
    const room = $("#joinCode").value.toUpperCase().trim(), saved = savedSeat();
    const token = await Net.join(room, { name, deck, token: saved && saved.code === room ? saved.token : null, uid: (() => { const u = Auth.get(); return u && !u.guest ? u.id : null; })() }, onNet);
    saveSeat({ code: room, token, at: Date.now() });
    btn.textContent = "Connected";
    netStatus("Connected! Waiting for the host to start…");
  } catch (e) {
    netStatus(e.message);
    Object.assign(btn, { disabled: false, textContent: "Join game" });
  }
}
async function startHosted() {
  if (!ui.guest) return;
  const deck = await DB.loadDeck($("#d1").value);
  const names = [$("#n1").value.trim() || "Host", ui.guest.name || "Guest"];
  Object.assign(ui, { online: { seat: 0 }, sel: null, mode: null, attacker: null, unitSel: null, mull: new Set(), pick: new Set() });
  $("#setup").hidden = true;
  keepAwake();
  Net.startHosted(names, [deck, ui.guest.deck], [(() => { const u = Auth.get(); return u && !u.guest ? u.id : null; })(), ui.guest.uid || null], await DB.extras());
  const loading = loadingTable("Shuffling decks…");
  render();
  await loading;
}
async function startGame() {
  if (!$("#d1").value) return toast("Build a deck in the Card & deck editor first");
  if (ONLINE === "join") return joinOnline();
  if (ONLINE === "host") return startHosted().catch((e) => toast(e.message));
  if (BOT) return startBot().catch((e) => toast(e.message));
  if (BOSS) return startBoss().catch((e) => toast(e.message));
}
// ---------- boss events (supabase/008_bosses.sql): the bot with the boss's deck, level and advantages ----------
const BOSS = new URLSearchParams(location.search).get("boss"); // a boss id, or "try" (the admin page's preview)
async function loadBossDef() {
  if (BOSS === "try") {
    try { const t = JSON.parse(sessionStorage.getItem("vt-boss-try") || "null"); return t && t.deck ? { ...t, try: true } : null; } catch { return null; }
  }
  const me = Auth.get();
  if (!me || me.guest) return { guest: true };
  const cl = await Cloud.client();
  const { data, error } = await cl.from("bosses").select("*").eq("id", +BOSS).maybeSingle();
  if (error || !data) return { closed: true };
  const now = Date.now();
  if (!data.active || now < Date.parse(data.starts_at) || now > Date.parse(data.ends_at)) return { closed: true, name: data.name };
  return data;
}
async function setupBoss() {
  $("#bossBox").hidden = false;
  const btn = $("#startBtn"), say = (html) => ($("#bossText").innerHTML = html);
  btn.disabled = true;
  let def = null;
  try { def = await loadBossDef(); } catch { def = { closed: true }; }
  if (!def) return say("No boss to try: open it from the admin page.");
  if (def.guest) return say(`Sign in to fight bosses. <a href="login.html">Sign in</a>`);
  if (def.closed) return say(`${def.name ? esc(def.name) + ": t" : "T"}his event is closed.`);
  // every boss card must be in this browser's card library, or the fight can't start
  const byId = Object.fromEntries((await DB.all("cards")).map((c) => [c.id, c]));
  const { deck, missing } = deckFromLayout(def.deck || {}, byId);
  if (!deck.main.length) return say("This boss has no deck. Ask the admin to check it.");
  if (missing.length) return say(`This boss's deck uses ${missing.length} card(s) that aren't in the card library: ${esc(missing.slice(0, 5).join(", "))}${missing.length > 5 ? "…" : ""}. Ask the admin to check this boss's deck.`);
  ui.bossDef = def;
  const adv = def.adv || {};
  const perks = [adv.maxDamage > 6 ? `loses at ${adv.maxDamage} damage` : "", adv.extraDraw ? `+${adv.extraDraw} card at the start` : "", adv.vcPower ? `vanguard +${fmt(adv.vcPower)} on your turn` : ""].filter(Boolean).join(" · ");
  $("#setup h1").textContent = def.try ? `Try: ${def.name}` : def.name;
  say(`<b>${esc(def.blurb || "Boss event")}</b><br><span class="muted">${def.level === "easy" ? "Easy" : "Hard"} bot${perks ? " · " + esc(perks) : ""}${def.try ? " · preview, no reward" : ` · reward ${fmt(def.reward || 0)} coins, once`}</span>`);
  $("#n1Label").textContent = "Your name";
  btn.textContent = "Fight";
  btn.disabled = false;
}
async function startBoss() {
  const def = ui.bossDef;
  if (!def) return;
  const mine = await DB.loadDeck($("#d1").value);
  const byId = Object.fromEntries((await DB.all("cards")).map((c) => [c.id, c]));
  const r = deckFromLayout(def.deck || {}, byId);
  if (r.missing.length || !r.deck.main.length) return toast("This boss's deck can't be built on this device. Ask the admin to check it.");
  const name = $("#n1").value.trim() || "Player";
  Object.assign(ui, { bot: { seat: 1, level: def.level === "easy" ? "easy" : "normal" }, boss: { id: def.id, reward: def.reward || 0, try: !!def.try, game: ((ui.boss && ui.boss.game) || 0) + 1, claimed: 0 }, online: null, sel: null, mode: null, attacker: null, unitSel: null, mull: new Set(), pick: new Set() });
  Game.newGame([name, def.name], [mine, r.deck], { first: null, rps: true, extras: await DB.extras(), boss: { seat: 1, ...(def.adv || {}) } });
  $("#setup").hidden = true;
  $("#win").hidden = true;
  const loading = loadingTable("The boss appears…");
  render();
  await loading;
}
// after a win against a boss: ask the database for the reward once per game
async function claimBoss(S) {
  const box = $("#winCoins"), B = ui.boss;
  if (S.winner !== 0) { box.hidden = true; return; }
  box.hidden = false;
  if (B.try) { box.textContent = "Preview game: no reward."; return; }
  if (B.claimed === B.game) return;
  B.claimed = B.game;
  box.textContent = "Claiming the reward…";
  try {
    const r = await Cloud.rpc("claim_boss_reward", { boss: +B.id, turns: S.turn });
    box.textContent = r.status === "paid" ? `+${fmt(r.coins)} coins!` : r.status === "already" ? "Already claimed for this event." : r.status === "short" ? "The game was too short for the reward (3 turns)." : r.status === "guest" ? "Sign in to get the reward." : "This event is closed.";
    if (r.status === "paid" && typeof Cloud.refresh === "function") Cloud.refresh().catch(() => {});
  } catch (e) { box.textContent = "Couldn't claim the reward: " + e.message; B.claimed = 0; }
}
// ---------- vs the bot (js/bot.js): a local game, the bot plays seat 1 ----------
const BOT = new URLSearchParams(location.search).get("bot"); // "easy" | "normal"
async function startBot() {
  const mine = await DB.loadDeck($("#d1").value);
  const botDeck = $("#d2").value === "same" ? mine : await DB.loadDeck($("#d2").value);
  const level = Bot.LEVELS.includes($("#botLevel").value) ? $("#botLevel").value : "normal";
  const name = $("#n1").value.trim() || "Player";
  Object.assign(ui, { bot: { seat: 1, level }, online: null, sel: null, mode: null, attacker: null, unitSel: null, mull: new Set(), pick: new Set() });
  Game.newGame([name, `Bot · ${{ easy: "Easy", normal: "Hard", veryhard: "Very Hard" }[level] || "Hard"}`], [mine, botDeck], { first: null, rps: true, extras: await DB.extras() });
  $("#setup").hidden = true;
  $("#win").hidden = true;
  const loading = loadingTable("Shuffling decks…");
  render();
  await loading;
}
// after every redraw: if the bot must act, it thinks for a moment, then makes one move
function botTick() {
  if (!ui.bot || ui.botTimer || !Bot.wants(ui.bot.seat)) return;
  ui.botThinking = true;
  ui.botTimer = setTimeout(async () => {
    try { await Bot.step(ui.bot.seat, ui.bot.level); }
    catch (e) { console.error(e); }
    finally { ui.botTimer = 0; ui.botThinking = false; scheduleRender(); }
  }, document.hidden ? 0 : Bot.THINK_MS);
  scheduleRender();
}
// online: your seat; vs the bot: seat 0; the editor's test table: whoever must act
const view = () => (ui.online ? ui.online.seat : ui.bot ? 0 : Game.state().controller);

// ---------- card drawing ----------
// A card is drawn in three parts so an existing card element can be updated in place
// (no flicker, picture stays decoded): class, background picture, inner text.
const cardClass = (src, s = {}, extra = "", c = null) => { const f = src && c ? foilOf(c) : ""; return `card${c && Pics.sideways(c) ? " ord" : ""}${src ? " img" : ""}${src && c && Pics.wide(c) ? " wide" : ""}${s.rest ? " rest" : ""}${f ? ` foiled f-${f}` : ""}${extra}`; };
const cardBg = (src) => (src ? `linear-gradient(#0000 78%,#0007),url("${src.replace(/"/g, "%22")}")` : "");
function cardInner(c, pi = null, key = null) {
  if (c.type === "locked") return `<div class="cn facedown">🔒 Locked</div>`;
  if (c.type === "deleted") return `<div class="cn facedown">⛔ Deleted</div><div class="cs"><span class="cp">${fmt(pi !== null && key ? Game.power(pi, key) : 0)}</span></div>`;
  const pw = pi !== null && key ? Game.power(pi, key) : c.power;
  const cr = pi !== null && key ? Game.crit(pi, key) : c.crit || 1;
  return `<div class="ctop"><span class="cg">${c.type === "order" ? "ORD" : "G" + c.grade}</span>
      ${c.trigger ? `<span class="ct t-${c.trigger}">${(typeof TrigIcon !== "undefined" ? TrigIcon.mini(c.trigger) : TRIG[c.trigger].icon)}</span>` : ""}${c.sentinel ? `<span class="ct t-sent">◆</span>` : ""}${(c.abilities || []).length ? `<span class="ab">✦</span>` : ""}</div>
    <div class="cn">${esc(c.name)}</div>
    ${pi !== null && key === "vc" && Game.state().players[pi].slots.vc && Game.state().players[pi].slots.vc.heart ? `<div class="heart">♥ ${esc(Game.state().players[pi].slots.vc.heart.name)}</div>` : ""}
    ${pi !== null && key === "vc" && Game.state().players[pi].slots.vc && Game.state().players[pi].slots.vc.mate ? `<div class="heart mate">⚭ ${esc(Game.state().players[pi].slots.vc.mate.name)}</div>` : ""}
    <div class="cs${key !== null && c.type !== "order" ? " ust" : ""}">${key !== null && c.type !== "order" ? `<span class="cc">★${cr}</span>${typeof TrigIcon !== "undefined" ? TrigIcon.sword() : ""}` : ""}${c.type === "order" ? "" : `<span class="cp${pw !== c.power ? " buffed" : ""}">${fmt(pw)}</span>`}${cr > 1 && key === null ? `<span class="cc">★${cr}</span>` : ""}${c.shield && key === null ? `<span class="csh">🛡${c.shield / 1000}k</span>` : ""}</div>${Pics.url(c) ? foilLayers(foilOf(c)) : ""}`; // shield only off the field (hand, guardians); foil by rarity
}
function cardHTML(c, s = {}, pi = null, key = null, extra = "") {
  seen.set(c.uid, c);
  const src = Pics.url(c);
  return `<div class="${cardClass(src, s, extra, c)}" data-uid="${c.uid}" data-src="${esc(src)}" style="--h:${hue(c.nation)}${src ? `;background-image:${esc(cardBg(src))}` : ""}">${cardInner(c, pi, key)}</div>`;
}
// Update a card element that already shows card c
function patchCard(el, c, s = {}, pi = null, key = null, extra = "") {
  seen.set(c.uid, c);
  const src = Pics.url(c);
  const cls = cardClass(src, s, extra, c);
  if (el.className !== cls) el.className = cls;
  if (el.dataset.src !== src) { el.style.backgroundImage = cardBg(src); el.dataset.src = src; }
  setHTML(el, cardInner(c, pi, key));
}
// Make `box` hold exactly one card element for c (reuses the existing one when it's the same card)
function placeCard(box, c, s, pi, key, extra = "") {
  const old = box.querySelector(":scope > .card");
  if (!c) { if (old) old.remove(); return; }
  if (old && old.dataset.uid === String(c.uid)) return patchCard(old, c, s, pi, key, extra);
  const tmp = document.createElement("div");
  tmp.innerHTML = cardHTML(c, s, pi, key, extra);
  if (old) old.replaceWith(tmp.firstElementChild); else box.appendChild(tmp.firstElementChild);
}
// innerHTML only when it really changed
function setHTML(el, html) {
  if (el._h === html) return;
  el.innerHTML = html;
  el._h = html;
}
const SLOT_LABEL = { vc: "VC", fl: "RC", fr: "RC", bl: "RC", bc: "RC", br: "RC" };
// Box [left, top, right, bottom] in % → CSS. The opponent's mat is turned 180°, so mirror it.
const boxCSS = (r, opp) => {
  const [l, t, rr, b] = opp ? [100 - r[2], 100 - r[3], 100 - r[0], 100 - r[1]] : r;
  return `left:${l}%;top:${t}%;width:${rr - l}%;height:${b - t}%`;
};
// Damage box i (0–5) inside the damage zone, as top/height % of the zone (mirrored on the opponent's mat)
// phones held upright get the tall table (js/mats.js MAT_LAYOUT_TALL); turning the phone redraws it
const TALL = window.matchMedia ? matchMedia("(orientation: portrait) and (max-width: 600px)") : { matches: false };
const matLayout = () => (TALL.matches ? MAT_LAYOUT_TALL : MAT_LAYOUT);
if (TALL.addEventListener) TALL.addEventListener("change", () => { if (Game.state()) { FX.reset(); scheduleRender(); } });
function dmgBox(i, opp) {
  const [top, bot] = matLayout().dmgSlots[i];
  if (matLayout().dmgAxis === "x") return `left:${opp ? 100 - bot : top}%;width:${bot - top}%;top:0;height:100%;z-index:${i + 1}`;
  return `top:${opp ? 100 - bot : top}%;height:${bot - top}%;z-index:${i + 1}`;
}
const backHTML = (cls = "") => `<span class="cback${cls}"></span>`;
// a player's card sleeve (their deck's): the --sleeve picture on their half of the table
const sleeveOf = (pi) => { const S = Game.state(), s = (S && S.players[pi] && S.players[pi].sleeve) || (ui.sleeves && ui.sleeves[pi]) || ""; return /^data:image\//.test(s) ? s : ""; };
function setSleeve(el, pi) {
  const s = sleeveOf(pi), key = s ? s.length + s.slice(-24) : "";
  if (el._slv === key) return;
  el._slv = key;
  el.classList.toggle("has-sleeve", !!s);
  if (s) el.style.setProperty("--sleeve", `url("${s}")`); else el.style.removeProperty("--sleeve");
}
// a small picture of a card for the zones (order zone, drop top, trigger zone): hover / right-click works like any card
const zoneCard = (c, extra = "") => cardHTML(c, {}, null, null, " zc" + extra);
// Draws one player's half of the table into root (#me or #opp): the Standard mat with every zone on its printed spot.
// The mat and its zone boxes are built once; later calls only patch what changed (pictures are never re-created).
function renderSide(root, pi, side) {
  const S = Game.state(), p = S.players[pi], v = view(), opp = side === "opp";
  setSleeve(root, pi);
  const L = matLayout();
  const skey = `${pi}|v6|${L.dmgAxis || "y"}`;
  if (root._skey !== skey) {
    root._skey = skey;
    root.innerHTML = `<div class="mat classic v6 ${side}">
      <div class="mz field" style="${boxCSS(L.field, opp)}"></div>
      <div class="mz order" style="${boxCSS(L.order, opp)}" title="Order zone"><small class="zl">Order</small><div class="ozc"></div></div>
      <div class="mz damage" style="${boxCSS(L.damage, opp)}" title="Damage zone">${L.dmgSlots.map((_, i) => `<div class="dslot" style="${dmgBox(i, opp)}"><i>${i + 1}</i></div>`).join("")}</div>
      <div class="mz trig" style="${boxCSS(L.trigger, opp)}" title="Trigger check zone"><small class="zl">Trigger check</small><div class="tzc"></div></div>
      <div class="mz deck" style="${boxCSS(L.deck, opp)}" title="Deck"></div>
      <button class="mz drop" style="${boxCSS(L.drop, opp)}" data-zone="${pi}:drop" title="Drop zone (click to see every card)"></button>
      <button class="mz ride" style="${boxCSS(L.ride, opp)}" title="Ride deck"></button>
      <div class="mz crest" style="${boxCSS(L.crest, opp)}" title="Crest zone"></div>
      <button class="mz gzone" style="${boxCSS(L.gzone, opp)}" data-zone="${pi}:gzone" title="G zone (click to see the cards)"></button>
      <div class="plate" style="${boxCSS(L.plate, opp)}"></div>
      ${Object.keys(L.slots).map((key) => {
        const [x, y] = L.slots[key];
        const pos = opp ? `left:${100 - x}%;top:${100 - y}%` : `left:${x}%;top:${y}%`;
        return `<div class="slot" style="${pos}" data-side="${side}" data-key="${key}"><span class="sl">${SLOT_LABEL[key]}</span></div>`;
      }).join("")}
    </div>`;
    const q = (s) => root.querySelector(s);
    root._parts = {
      plate: q(".plate"), order: q(".mz.order .ozc"), damage: [...root.querySelectorAll(".dslot")], trig: q(".mz.trig"), tzc: q(".mz.trig .tzc"),
      deck: q(".mz.deck"), drop: q(".mz.drop"), ride: q(".mz.ride"), crest: q(".mz.crest"), gzone: q(".mz.gzone"),
      slots: Object.fromEntries([...root.querySelectorAll(".slot")].map((el) => [el.dataset.key, el])),
    };
  }
  const P = root._parts;
  for (const k of Object.keys(P.slots)) { // accel circles from an earlier game
    if (k[0] === "x" && !(p.accel || []).some((a) => a.key === k)) { P.slots[k].remove(); delete P.slots[k]; }
  }
  for (const a of p.accel || []) {
    if (P.slots[a.key]) continue;
    // accel circles sit beside the table; upright phones have no room there, so they sit over the side columns
    const x = TALL.matches ? (a.side === "L" ? 10 + 8 * a.idx : 90 - 8 * a.idx) : a.side === "L" ? -9 - 19 * a.idx : 109 + 19 * a.idx, y = matLayout().slots.fl[1];
    const el = document.createElement("div");
    el.className = "slot accel";
    el.style.cssText = opp ? `left:${100 - x}%;top:${100 - y}%` : `left:${x}%;top:${y}%`;
    el.dataset.side = side; el.dataset.key = a.key;
    el.innerHTML = `<span class="sl">ACCEL</span>`;
    root.querySelector(".mat").appendChild(el);
    P.slots[a.key] = el;
  }
  const hl = (key) => {
    const c = [];
    if (S.battle) {
      if (pi === S.active && key === S.battle.att) c.push("attacking");
      if (pi === S.active && key === S.battle.boostKey) c.push("boosting");
      if (pi !== S.active && key === S.battle.tgt) c.push("targeted");
    }
    const fp = fieldPickIds(S, v);
    if (fp && fp.has(`${pi}:${key}`)) c.push(ui.pick.has(`${pi}:${key}`) ? "chosen" : "can-choose");
    if (side === "me" && (ui.attacker === key || ui.unitSel === key)) c.push("picked");
    if (side === "me" && ui.attacker && ui.boostAsk && key === Game.boosterFor(S.active, ui.attacker)) c.push("can-choose");
    if (opp && ui.attacker && !ui.boostAsk && Game.frontOf(pi).includes(key) && p.slots[key]) c.push("can-target");
    if (side === "me" && ui.sel && S.phase === "main" && v === S.active && key !== "vc") c.push("can-drop");
    if (side === "me" && ui.sel && S.phase === "ride" && key === "vc") c.push("can-drop");
    if (side === "me" && !ui.attacker && !ui.sel && S.phase === "battle" && !S.battle && v === S.active && !S.pending && Game.canAttack(key)) c.push("can-attack");
    return c.join(" ");
  };
  for (const key of [...Object.keys(L.slots), ...(p.accel || []).map((a) => a.key)]) {
    const el = P.slots[key];
    if (!el) continue;
    const cls = `slot${key === "vc" ? " vcs" : ""}${key[0] === "x" ? " accel" : ""}${hl(key) ? " " + hl(key) : ""}`;
    if (el.className !== cls) el.className = cls;
    const s = p.slots[key];
    const shown = s && (s.locked || s.deleted) ? { uid: -1000000 - s.card.uid, name: s.locked ? "Locked" : "Deleted", type: s.locked ? "locked" : "deleted", grade: s.card.grade, power: 0, abilities: [], image: "" } : s && s.card;
    placeCard(el, shown, s, pi, key);
    // gift markers on this circle (Force I/II, Protect II) and the accel bonus
    const m = (p.marks || {})[key] || {}, a = (p.accel || []).find((x) => x.key === key);
    // other named markers (Dragontree, Treasure, Cradle…): first letters ×count
    const named = Object.entries(m).filter(([k, n]) => !["forceI", "forceII", "protectII"].includes(k) && +n > 0).map(([k, n]) => `${k.replace(/\b\w/g, (x) => x.toUpperCase())}${+n > 1 ? "×" + n : ""}`);
    const badge = [m.forceI ? `F+${10 * m.forceI}k` : "", m.forceII ? "F★2" : "", m.protectII ? "P+10k" : "", ...named, a ? `A${a.variant}` : "",
      s && s.under && s.under.length ? `Dress${s.under.length > 1 ? "×" + s.under.length : ""}` : "", s && s.arms && s.arms.length ? `Arms×${s.arms.length}` : ""].filter(Boolean).join(" ");
    let mk = el.querySelector(":scope > .mk");
    if (badge && !mk) { mk = document.createElement("span"); mk.className = "mk"; el.appendChild(mk); }
    if (mk) { if (mk.textContent !== badge) mk.textContent = badge; mk.hidden = !badge; }
    // the soul sits under the vanguard: a small counter on the circle (click to see the cards)
    if (key === "vc") {
      let sb = el.querySelector(":scope > .soulb");
      if (!sb) { sb = document.createElement("button"); sb.className = "soulb"; sb.dataset.zone = `${pi}:soul`; sb.title = "Soul (click to see the cards)"; el.appendChild(sb); }
      const txt = `◎ ${p.soul.length}`;
      if (sb.textContent !== txt) sb.textContent = txt;
      sb.hidden = !p.soul.length;
    }
  }
  // ---- damage zone: one card per printed box, picture side up (face down = card back) ----
  P.damage.forEach((box, i) => {
    const c = p.damage[i];
    if (c) seen.set(c.uid, c);
    const src = c && !c.down ? Pics.url(c) : "";
    const pic = src ? ` style="background-image:url('${esc(src.replace(/'/g, "%27"))}')"` : "";
    setHTML(box, `<i>${i + 1}</i>${c ? `<div class="dmgc${c.down ? " down" : ""}" data-uid="${c.uid}" title="${esc(c.name)}${c.down ? " (face down)" : ""}">${c.down ? backHTML(" side") : `<b class="dpic"${pic}></b>`}<span>${esc(c.name)}</span></div>` : ""}`);
    box.classList.toggle("on", !!c);
  });
  // extra damage beyond 6 (rare: a draw game check) still shows as a count
  P.damage[5].dataset.more = p.damage.length > 6 ? `+${p.damage.length - 6}` : "";
  // ---- order zone: set orders and Songs (face down) ----
  const oz = p.orderZone || [];
  setHTML(P.order, oz.map((c) => (c.faceDown && pi !== v ? `<div class="zc-back">${backHTML()}</div>` : zoneCard(c, c.faceDown ? " fdown" : ""))).join(""));
  P.order.parentElement.classList.toggle("has", !!oz.length);
  // ---- trigger check zone: the card being checked right now ----
  const chk = S.checking && S.checking.pi === pi ? S.checking : null;
  setHTML(P.tzc, chk ? `<span class="tzt">${chk.type} check</span>${zoneCard(chk.card, chk.card.trigger ? " trig" : "")}` : "");
  P.trig.classList.toggle("on", !!chk);
  // ---- deck, drop, ride deck, crest ----
  setHTML(P.deck, `${p.deck.length ? backHTML() : ""}<small>Deck</small><b>${p.deck.length}</b>`);
  P.deck.classList.toggle("low", p.deck.length > 0 && p.deck.length <= 5);
  const topDrop = p.drop[p.drop.length - 1];
  setHTML(P.drop, `${p.drop.length > 2 ? '<span class="dpile b"></span>' : ""}${p.drop.length > 1 ? '<span class="dpile"></span>' : ""}${topDrop ? zoneCard(topDrop) : ""}<small>Drop</small><b>${p.drop.length}</b>`);
  // ---- G zone: face-down G deck (count) + the newest face-up G unit ----
  const gUp = p.gUp || [], gDown = p.gDeck || [];
  setHTML(P.gzone, `${gDown.length ? backHTML(" g") : ""}${gUp.length ? zoneCard(gUp[gUp.length - 1], " gup") : ""}<small>G zone</small><b>${gDown.length}<em>·</em>${gUp.length}</b>`);
  P.gzone.classList.toggle("has", !!(gUp.length || gDown.length));
  P.gzone.hidden = !(gUp.length || gDown.length); // it shares the ride deck's place (v14)
  P.gzone.classList.toggle("both", !P.gzone.hidden && (p.hasRideDeck || p.ride.length > 0));
  const rideMine = pi === v;
  if (rideMine) P.ride.dataset.zone = `${pi}:ride`; else delete P.ride.dataset.zone;
  P.ride.hidden = !p.hasRideDeck && !p.ride.length;
  setHTML(P.ride, `${p.ride.length ? backHTML() : ""}<small>Ride</small><b>${p.ride.length}</b>`);
  const crest = p.crest || [];
  P.crest.hidden = !p.useEnergy && !crest.length;
  setHTML(P.crest, `${p.useEnergy ? `<div class="eg${p.egPlaced ? " on" : ""}" title="Energy Generator${p.egPlaced ? " (in the crest zone)" : " (goes to the crest zone at your first ride)"}"><small>Energy</small><b>${p.energy}</b><span class="enbar">${Array.from({ length: 10 }, (_, i) => `<i class="${i < p.energy ? "f" : ""}"></i>`).join("")}</span></div>` : ""}${crest.length ? `<button class="crestb" data-zone="${pi}:crest">Crest ${crest.length}</button>` : ""}`);
  // ---- player plate (screen corner: opponent top-right, you bottom-left): badge, name, damage / deck / hand, then the counts ----
  const chip = (label, val, cls = "", zone = "", tip = "") => zone
    ? `<button class="chip ${cls}" data-zone="${pi}:${zone}" title="${tip || label}"><small>${label}</small><b>${val}</b></button>`
    : `<span class="chip ${cls}" title="${tip || label}"><small>${label}</small><b>${val}</b></span>`;
  const acts = S.controller === pi && S.winner === null;
  setHTML(P.plate, `<div class="cp-av" style="--h:${hue(p.name)}">${esc((p.name || "?").trim().charAt(0).toUpperCase())}</div>
    <div class="cp-main">
      <div class="pname">${esc(p.name)}${pi === S.active ? '<span class="turnmark">TURN</span>' : ""}${acts ? '<span class="actmark" title="This player acts now">● acting</span>' : ""}${ui.bot && pi === ui.bot.seat && ui.botThinking ? '<span class="thinking">thinking…</span>' : ""}</div>
      <div class="cp-stats"><span class="st dmg${p.damage.length >= 5 ? " hot" : ""}" title="Damage"><small>Damage</small><b>${p.damage.length}/${p.maxDamage || 6}</b></span><span class="st" title="Cards in deck"><small>Deck</small><b>${p.deck.length}</b></span><span class="st" title="Cards in hand"><small>Hand</small><b>${p.hand.length}</b></span></div>
      <div class="cp-dmg" title="Damage zone">${Array.from({ length: p.maxDamage || 6 }, (_, i) => `<i class="${i < p.damage.length ? (p.damage[i].down ? "d" : "u") : ""}"></i>`).join("")}</div>
      <div class="chips">${chip("Soul", p.soul.length, "", "soul")}${chip("CB", Game.faceUp(p), "cb", "", "Face-up damage you can Counter-Blast")}${p.useEnergy ? chip("Energy", p.energy, "en") : ""}${p.bind.length ? chip("Bind", p.bind.length, "", "bind") : ""}${p.removed && p.removed.length ? chip("Removed", p.removed.length, "", "removed") : ""}${(p.orderZone || []).length ? chip("Orders", p.orderZone.length, "oz", "orderZone") : ""}${(p.automod || []).length ? chip("AutoMOD", p.automod.length, "am", "automod") : ""}${Game.worldOf(pi) ? chip("World", esc(Game.worldOf(pi)), "world") : ""}${p.giftType ? chip("Gift", `${p.giftType[0].toUpperCase() + p.giftType.slice(1)} ${(p.giftVariant || {})[p.giftType] || ""}`, "gift") : ""}${(p.gDeck && p.gDeck.length) || (p.gUp && p.gUp.length) ? chip("G zone", `${(p.gDeck || []).length}·${(p.gUp || []).length}↑`, "gz", "gzone") : ""}</div>
    </div>`);
  P.plate.classList.toggle("acting", acts);
}
// ---------- phase list (top-left): whose turn, every phase of the turn, the current one big with what to do ----------
const PHASES = [["stand", "Stand"], ["draw", "Draw"], ["ride", "Ride"], ["main", "Main"], ["battle", "Battle"], ["end", "End"]];
let lastBeat = "";
function renderRail(S) {
  const v = view();
  $("#turnTag").textContent = "";
  const ph = S.phase === "stride" ? "ride" : S.phase;
  const i = PHASES.findIndex(([k]) => k === ph);
  const mine = S.active === v;
  const head = S.phase === "rps" ? "Who goes first?" : S.phase === "mulligan" ? "Mulligan" : `${mine ? "Your" : "Opponent's"} turn <b>${S.turn}</b>`;
  setHTML($("#rail"), `<div class="ph-head${mine ? " mine" : ""}">${head}</div>${S.phase === "mulligan" || S.phase === "rps" ? "" : PHASES.map(([k, l], j) =>
    `<div class="ph${j === i ? " on" : j < i ? " done" : ""}"><span>${S.phase === "stride" && k === "ride" ? "Stride" : l}</span>${j === i ? `<small class="ph-hint"></small>` : ""}</div>`).join("")}`);
  // a banner for every phase, like Dear Days 2: End Phase (the turn that ended) → Stand & Draw → Main Phase → Battle Phase
  const beat = S.winner !== null ? "" : S.phase === "mulligan" ? "mulligan" : `${S.turn}:${S.phase === "stride" ? "ride" : S.phase}`;
  if (beat && beat !== lastBeat) {
    const [pt] = lastBeat.split(":");
    lastBeat = beat;
    const who = mine ? "Your turn" : "Opponent's turn", prevWho = mine ? "Opponent's turn" : "Your turn";
    if (S.phase === "mulligan") queueBanner("Mulligan", "");
    else if (pt !== String(S.turn)) { if (pt && pt !== "mulligan") queueBanner("End Phase", prevWho); queueBanner("Stand & Draw", `${who} ${S.turn}`); }
    else if (S.phase === "main") queueBanner("Main Phase", who);
    else if (S.phase === "battle") queueBanner("Battle Phase", who);
  }
}
// banners play one after another (a quick turn can change several phases at once)
const bannerQ = [];
let bannerBusy = false;
function queueBanner(text, sub) { bannerQ.push([text, sub]); if (bannerQ.length > 3) bannerQ.splice(0, bannerQ.length - 3); if (!bannerBusy) nextBanner(); }
function nextBanner() {
  const n = bannerQ.shift();
  if (!n) { bannerBusy = false; return; }
  bannerBusy = true;
  showBanner(n[0], n[1]);
  setTimeout(nextBanner, FX_FAST() ? 300 : 1200);
}
let bannerT;
function showBanner(text, sub) {
  $("#bannerText").innerHTML = `${esc(text)}${sub ? `<small>${esc(sub)}</small>` : ""}`;
  const b = $("#banner");
  b.classList.toggle("theirs", /opponent/i.test(String(sub || "") + " " + String(text || "")));
  b.hidden = false; b.classList.remove("go"); void b.offsetWidth; b.classList.add("go");
  clearTimeout(bannerT); bannerT = setTimeout(() => (b.hidden = true), 1150);
}

// Hand: keeps one element per card (by uid) and only adds/removes/reorders what changed
function renderHand(hand, picked) {
  const box = $("#hand");
  if (!hand.length) { if (!box.querySelector(".hint")) box.innerHTML = `<span class="hint">No cards in hand</span>`; return; }
  const have = new Map();
  [...box.children].forEach((el) => (el.dataset.hand ? have.set(el.dataset.hand, el) : el.remove()));
  let prev = null;
  for (const c of hand) {
    let el = have.get(String(c.uid));
    if (el) { have.delete(String(c.uid)); patchCard(el.firstElementChild, c); }
    else {
      el = document.createElement("div"); el.dataset.hand = c.uid; el.innerHTML = cardHTML(c);
      if (box.dataset.ready && !FX_FAST()) { el.dataset.drawn = "1"; setTimeout(() => { delete el.dataset.drawn; el.classList.remove("drawn"); }, 600); }
    }
    const cls = "hc" + picked(c) + (el.dataset.drawn ? " drawn" : "");
    if (el.className !== cls) el.className = cls;
    const want = prev ? prev.nextSibling : box.firstChild;
    if (want !== el) box.insertBefore(el, want);
    prev = el;
  }
  have.forEach((el) => el.remove());
  box.dataset.ready = "1"; // the first hand of a game doesn't count as "drawn"
}
// Engine updates can come in bursts (abilities, triggers): draw at most once per frame.
// The timeout covers background tabs, where animation frames are paused.
let renderReq = 0, renderTO = 0;
function scheduleRender() {
  if (renderReq) return;
  const go = () => { cancelAnimationFrame(renderReq); clearTimeout(renderTO); renderReq = 0; render(); };
  renderReq = requestAnimationFrame(go);
  renderTO = setTimeout(go, 100);
}
Pics.onRedraw(scheduleRender);
// the opponent unit under the pointer while you pick an attack target (battle panel preview)
document.addEventListener("pointerover", (e) => {
  const s = e.target && e.target.closest ? e.target.closest("#opp .slot[data-key]") : null, k = s ? s.dataset.key : null;
  if (k === ui.hoverTgt) return;
  ui.hoverTgt = k;
  if (ui.attacker && !ui.boostAsk) scheduleRender();
});

// ---------- animations (2026-11-13) ----------
// Every card on the table keeps its element (data-uid). Before a redraw we note where each card is; after it we slide
// cards that moved from the old spot to the new one, and fly cards that left the table into the zone they went to.
// Battle moments (attack, hit, guard, triggers, ride) are read from new log lines. Only transform / opacity animate.
// Players who prefer reduced motion get no animations.
const FX = (() => {
  const reduced = () => FX_FAST();
  const EASE = "cubic-bezier(.2,.8,.2,1)";
  let layer = null, svg = null, prev = null, prevWhere = new Map(), lastN = 0, lastView = null, lastBattle = "", pow = new Map();
  function ensure() {
    if (layer) return;
    layer = document.createElement("div"); layer.id = "fx"; layer.setAttribute("aria-hidden", "true");
    document.body.appendChild(layer);
    svg = document.createElementNS("http://www.w3.org/2000/svg", "svg"); svg.id = "fxsvg"; svg.setAttribute("aria-hidden", "true");
    svg.innerHTML = `<defs><marker id="fxah" viewBox="0 0 10 10" refX="7" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="currentColor"/></marker></defs><g class="chevs"></g>`;
    document.body.appendChild(svg);
  }
  const tracked = () => document.querySelectorAll(".table [data-uid]");
  const center = (r) => [r.left + r.width / 2, r.top + r.height / 2];
  // where every card is (by uid): "pi:zone" or "pi:slot:key"; used to find where an unseen card came from / went to
  function whereMap(S) {
    const m = new Map();
    S.players.forEach((p, pi) => {
      for (const z of ["deck", "hand", "soul", "drop", "damage", "bind", "removed", "ride", "orderZone", "gDeck", "gUp", "automod", "crest"])
        for (const c of p[z] || []) m.set(String(c.uid), `${pi}:${z}`);
      for (const [k, s] of Object.entries(p.slots)) if (s && s.card) {
        m.set(String(s.card.uid), `${pi}:slot:${k}`);
        if (s.heart) m.set(String(s.heart.uid), `${pi}:slot:${k}`);
      }
    });
    if (S.battle) for (const c of S.battle.guards) m.set(String(c.uid), `${1 - S.active}:gc`);
    if (S.checking) m.set(String(S.checking.card.uid), `${S.checking.pi}:trig`);
    return m;
  }
  // the element that stands for a zone on the screen
  function zoneEl(w) {
    if (!w) return null;
    const [pi, z, key] = w.split(":");
    const root = +pi === view() ? $("#me") : $("#opp"), P = root && root._parts;
    if (!P) return null;
    switch (z) {
      case "slot": return P.slots[key] || null;
      case "deck": return P.deck;
      case "ride": return P.ride.hidden ? P.deck : P.ride;
      case "drop": return P.drop;
      case "soul": return P.slots.vc;
      case "damage": return P.damage[0].parentElement;
      case "orderZone": return P.order.parentElement;
      case "trig": return P.trig;
      case "gc": return $("#gc");
      case "hand": return +pi === view() ? $("#hand") : P.plate;
      default: return P.plate; // bind, removed, G zone, AutoMOD, crest
    }
  }
  // screen delta → the element's own (maybe rotated) coordinates, so a rested card slides straight
  function local(el, dx, dy) {
    const t = getComputedStyle(el).transform;
    if (!t || t === "none") return [dx, dy];
    const m = t.match(/matrix\(([^)]+)\)/);
    if (!m) return [dx, dy];
    const [a, b, c, d] = m[1].split(",").map(Number), det = a * d - b * c || 1;
    return [(d * dx - c * dy) / det, (-b * dx + a * dy) / det];
  }
  function fly(el, from, to, ms = 420) {
    const [fx, fy] = center(from), [tx, ty] = center(to);
    const s = Math.max(0.25, Math.min(3, from.width / (to.width || 1)));
    const [lx, ly] = local(el, fx - tx, fy - ty);
    try { el.animate([{ transform: `translate(${lx}px,${ly}px) scale(${s})` }, { transform: "translate(0,0) scale(1)" }], { duration: ms, easing: EASE, composite: "add" }); } catch { /* old browser */ }
  }
  function ghost(o, to) {
    const g = o.el;
    if (!g || g.isConnected) return;
    const r = o.r, [fx, fy] = center(r), [tx, ty] = center(to);
    g.style.position = "fixed"; g.style.left = r.left + "px"; g.style.top = r.top + "px"; g.style.width = r.width + "px"; g.style.height = r.height + "px";
    g.style.margin = "0"; g.classList.remove("rest"); g.classList.add("ghost");
    layer.appendChild(g);
    const s = Math.max(0.2, Math.min(1, (to.width || r.width) / r.width));
    const a = g.animate([{ transform: "none", opacity: 1 }, { transform: `translate(${tx - fx}px,${ty - fy}px) scale(${s})`, opacity: 0.15 }], { duration: 520, easing: EASE });
    a.onfinish = a.oncancel = () => g.remove();
  }
  // a word that pops over a spot ("HIT!", "★ CRITICAL TRIGGER"…)
  function burst(text, el, color, big) {
    if (!el) return;
    const [x, y] = center(el.getBoundingClientRect());
    const b = document.createElement("div");
    b.className = "fxb" + (big ? " big" : "");
    b.textContent = text;
    b.style.left = x + "px"; b.style.top = y + "px"; b.style.setProperty("--c", color);
    layer.appendChild(b);
    setTimeout(() => b.remove(), 1100);
  }
  function ring(el, color) {
    if (!el) return;
    const r = el.getBoundingClientRect(), [x, y] = center(r);
    const d = document.createElement("div");
    d.className = "fxring"; d.style.left = x + "px"; d.style.top = y + "px";
    d.style.width = d.style.height = Math.max(r.width, r.height) * 1.2 + "px"; d.style.setProperty("--c", color);
    layer.appendChild(d);
    setTimeout(() => d.remove(), 800);
  }
  function shake(el) {
    if (!el) return;
    try { el.animate([{ transform: "translateX(0)" }, { transform: "translateX(-7px)" }, { transform: "translateX(7px)" }, { transform: "translateX(-4px)" }, { transform: "translateX(0)" }], { duration: 380, composite: "add" }); } catch { /* */ }
  }
  const slotEl = (pi, key) => { const r = +pi === view() ? $("#me") : $("#opp"); return r && r._parts ? r._parts.slots[key] : null; };
  const cardIn = (el) => (el && el.querySelector(":scope > .card")) || el;
  // the attack path (Dear Days 2 style): a column of chevrons running from the attacker to its target while the battle
  // lasts, and gold chevrons rising from the booster into the attacker. Rebuilt only when a card moves.
  let chevKey = "";
  function chevrons(x1, y1, x2, y2, cls) {
    const mx = (x1 + x2) / 2 + (y2 - y1) * 0.1, my = (y1 + y2) / 2 - (x2 - x1) * 0.1;
    const len = Math.hypot(x2 - x1, y2 - y1), n = Math.max(4, Math.round(len / 30)), sz = Math.max(9, Math.min(17, len / 18));
    let g = "";
    for (let i = 1; i < n; i++) {
      const t = i / n, u = 1 - t;
      const x = u * u * x1 + 2 * u * t * mx + t * t * x2, y = u * u * y1 + 2 * u * t * my + t * t * y2;
      const dx = 2 * u * (mx - x1) + 2 * t * (x2 - mx), dy = 2 * u * (my - y1) + 2 * t * (y2 - my);
      const ang = (Math.atan2(dy, dx) * 180) / Math.PI;
      g += `<path class="chev ${cls}" style="animation-delay:${(i * 90) % 1100}ms" transform="translate(${x.toFixed(1)},${y.toFixed(1)}) rotate(${ang.toFixed(1)})" d="M${-sz * 0.7},${-sz} L${sz * 0.5},0 L${-sz * 0.7},${sz}"/>`;
    }
    return g;
  }
  function arrow(S) {
    const g = svg.querySelector(".chevs");
    const b = S.battle;
    const a = b && slotEl(S.active, b.att), t = b && slotEl(1 - S.active, b.tgt), bo = b && b.boostKey && slotEl(S.active, b.boostKey);
    if (!a || !t) { svg.classList.remove("on"); if (chevKey) { g.innerHTML = ""; chevKey = ""; } return; }
    const [ax, ay] = center(a.getBoundingClientRect()), [tx, ty] = center(t.getBoundingClientRect());
    const bc = bo ? center(bo.getBoundingClientRect()) : null;
    const key = [ax, ay, tx, ty, ...(bc || [])].map(Math.round).join(",");
    if (key !== chevKey) {
      chevKey = key;
      g.innerHTML = chevrons(ax, ay, tx, ty, "atk") + (bc ? chevrons(bc[0], bc[1], ax, ay, "bst") : "");
    }
    svg.classList.add("on");
  }
  const TRIG_COLOR = { crit: "#f2b94b", draw: "#5fd0ff", front: "#ff8a5c", heal: "#6fd39a", stand: "#b896ff", over: "#ff5fa2" };
  return {
    // call before a redraw
    before() {
      if (reduced() || !layer) { prev = null; return; }
      prev = new Map();
      for (const el of tracked()) { const r = el.getBoundingClientRect(); if (r.width && !prev.has(el.dataset.uid)) prev.set(el.dataset.uid, { r, el }); }
    },
    // call after a redraw
    after(S) {
      ensure();
      const v = view(), where = whereMap(S);
      const newGame = (S.logN || 0) < lastN;
      const switched = lastView !== null && v !== lastView; // hot-seat: the table turned to the other player, nothing "moved"
      lastView = v;
      if (prev && !switched && !newGame) {
        const now = new Map();
        for (const el of tracked()) if (!now.has(el.dataset.uid)) now.set(el.dataset.uid, el);
        for (const [uid, el] of now) {
          const old = prev.get(uid);
          const r = el.getBoundingClientRect();
          if (!r.width) continue;
          let from = old && old.el !== el ? old.r : old ? old.r : null;
          if (!old) { const z = zoneEl(prevWhere.get(uid)); from = z ? z.getBoundingClientRect() : null; }
          if (from && (Math.abs(from.left - r.left) > 3 || Math.abs(from.top - r.top) > 3)) fly(el, from, r);
        }
        for (const [uid, o] of prev) if (!now.has(uid)) { const z = zoneEl(where.get(uid)); if (z) ghost(o, z.getBoundingClientRect()); }
      }
      prev = null;
      if (!reduced() && !switched && !newGame) for (const [uid, w] of where) {
        const was = prevWhere.get(uid);
        if (was && /:hand$/.test(was) && /:slot:/.test(w)) { const [pi, , key] = w.split(":"); const el = slotEl(pi, key); ring(el, "#ffd86b"); setTimeout(() => ring(el, "#6fd39a"), 160); }
      }
      prevWhere = where;
      // battle moments from the log lines written since the last redraw
      const n = Math.min(S.log.length, Math.max(0, (S.logN || 0) - lastN));
      lastN = S.logN || 0;
      if (!reduced() && !switched && !newGame && n) {
        const fresh = S.log.slice(0, n).reverse();
        const ai = S.active;
        for (const line of fresh) {
          if (/→ HIT!/.test(line) && S.battle) { const t = slotEl(1 - ai, S.battle.tgt); burst("HIT!", t, "#ff5f6d", true); shake(cardIn(t)); slashAt(cardIn(t)); }
          else if (/→ guarded/.test(line)) burst("GUARD", $("#gc"), "#5fd0ff", true);
          else if (/Persona Ride!/.test(line)) { burst("PERSONA RIDE", slotEl(ai, "vc"), "#f2b94b", true); ring(slotEl(ai, "vc"), "#f2b94b"); }
          else if (/ rides /.test(line)) ring(slotEl(ai, "vc"), "#5fd0ff");
          else if (/ strides /i.test(line)) { burst("STRIDE", slotEl(ai, "vc"), "#b896ff", true); ring(slotEl(ai, "vc"), "#b896ff"); }
        }
      }
      // the attacker lunges toward its target once per attack
      const bk = S.battle ? `${S.battleNo || 0}:${S.active}:${S.battle.att}:${S.battle.tgt}` : "";
      if (bk && bk !== lastBattle && !reduced() && !switched) {
        const a = cardIn(slotEl(S.active, S.battle.att)), t = slotEl(1 - S.active, S.battle.tgt);
        if (a && t) {
          const [ax, ay] = center(a.getBoundingClientRect()), [tx, ty] = center(t.getBoundingClientRect());
          const [lx, ly] = local(a, (tx - ax) * 0.22, (ty - ay) * 0.22);
          try { a.animate([{ transform: "translate(0,0)" }, { transform: `translate(${lx}px,${ly}px)`, offset: 0.4 }, { transform: "translate(0,0)" }], { duration: 480, easing: "ease-out", composite: "add" }); } catch { /* */ }
        }
      }
      lastBattle = bk;
      arrow(S);
      // power that changed on a circle pops for a moment
      S.players.forEach((p, pi) => Object.entries(p.slots).forEach(([k, s]) => {
        const id = `${pi}:${k}`;
        if (!s || !s.card) { pow.delete(id); return; }
        const val = `${s.card.uid}:${Game.power(pi, k)}:${Game.crit(pi, k)}`, was = pow.get(id);
        pow.set(id, val);
        if (!was || was.split(":")[0] !== String(s.card.uid) || was === val || reduced() || switched) return;
        const cp = slotEl(pi, k) && slotEl(pi, k).querySelector(".cs");
        if (cp) { cp.classList.remove("pop"); void cp.offsetWidth; cp.classList.add("pop"); }
      }));
    },
    ring,
    reset() { prev = null; prevWhere = new Map(); lastN = 0; lastView = null; lastBattle = ""; pow = new Map(); if (layer) layer.innerHTML = ""; },
  };
})();
// ---------- aura: cards with an ability you can use now glow; click one to use it ----------
function usableMap(S, v) {
  const m = new Map();
  if (!S || S.winner !== null || S.pending || S.busy || S.judge || !myMove() || S.phase === "mulligan") return m;
  const add = (k, label, run) => { if (!m.has(k)) m.set(k, []); m.get(k).push({ label, run }); };
  const short = (t) => String(t || "").replace(/^[^:]+\(\w+\):\s*/, "").slice(0, 90);
  const p = S.players[v];
  for (const k of ["vc", ...Game.rcOf(v)]) {
    if (!p.slots[k] || p.slots[k].locked) continue;
    for (const a of Game.actList(v, k) || []) if (a.ready) add(`slot:${k}`, a.text, () => act(Game.activate(k, a.i, a.src || 0)));
  }
  for (const a of Game.zoneActs(v) || []) if (a.ready) { add(`uid:${a.uid}`, short(a.text), () => act(Game.activateZone(a.uid, a.i))); if (a.zone !== "hand") add(`zone:${a.zone}`, a.text, () => act(Game.activateZone(a.uid, a.i))); }
  for (const a of Game.orderZoneActs(v) || []) if (a.ready) add(`uid:${a.uid}`, a.text, () => act(Game.activateOrderZone(a.uid, a.i)));
  if (S.active === v && S.phase === "main" && !S.battle) for (const c of p.hand) if (c.type === "order" && !c.protect) add(`uid:${c.uid}`, `Play ${c.name}`, () => act(Game.playOrder(c.uid)));
  return m;
}
function renderAura(S, v, usable) {
  ui.usable = usable;
  const P = $("#me") && $("#me")._parts;
  if (P) {
    const ask = ui.abAsk ? ui.abAsk.key : ""; // the card whose choices are in the question bar
    for (const [k, el] of Object.entries(P.slots)) { el.classList.toggle("aura", usable.has(`slot:${k}`)); el.classList.toggle("asking", ask === `slot:${k}`); }
    P.drop.classList.toggle("asking", ask === "zone:drop");
    P.order.querySelectorAll("[data-uid]").forEach((el) => el.classList.toggle("asking", ask === `uid:${el.dataset.uid}`));
    P.drop.classList.toggle("aura", usable.has("zone:drop"));
    const sb = P.slots.vc && P.slots.vc.querySelector(".soulb"); if (sb) sb.classList.toggle("aura", usable.has("zone:soul"));
    P.order.querySelectorAll("[data-uid]").forEach((el) => el.classList.toggle("aura", usable.has(`uid:${el.dataset.uid}`)));
  }
  if (!usable.size) closeAbMenu();
}
// No box over the cards (the user, 2026-11-28: no panels while playing). A glowing card with one thing to do uses it at once;
// with more (two abilities, or an ability and attack / call) the choices are buttons in the question bar at the top.
// "[ACT](VC)[1/Turn]: draw 1." → "Draw 1" (the card is highlighted, so its name and header are left out)
const abLabel = (t) => {
  let s2 = String(t || "").replace(/^[^:\[]*: (?=\[)/, "").replace(/^(\[[^\]]*\]|\([^)]*\))*\s*:?\s*/, "").replace(/\.$/, "");
  s2 = s2.charAt(0).toUpperCase() + s2.slice(1);
  return s2.length > 70 ? s2.slice(0, 68) + "…" : s2;
};
function closeAbMenu() { if (ui.abAsk) { ui.abAsk = null; render(); } }
function openAbMenu(anchor, entries, key) {
  if (entries.length === 1) { entries[0].run(); return; }
  ui.abAsk = { key, entries };
  render();
}
document.addEventListener("click", (e) => {
  const t = e.target;
  const cf = t.closest && t.closest("[data-cfm]");
  if (cf) { const q = ui.confirmAsk; ui.confirmAsk = null; e.stopPropagation(); if (cf.dataset.cfm === "yes" && q) q.run(); else render(); return; }
  const gb = t.closest && t.closest("#pickbar [data-grd]");
  if (gb) {
    e.stopPropagation();
    if (gb.dataset.grd === "done") {
      const B0 = Game.state().battle, go = () => { ui.gpick = null; ui.sel = null; act(Game.confirmGuard()); };
      if (B0 && !B0.perfect && Game.attackPower() >= Game.defensePower()) return askConfirm("Take the attack?", go);
      go(); return;
    }
    const list = [...(ui.gpick || [])]; ui.gpick = null;
    (async () => { for (const u of list) { const r = await Game.guard(u); if (r && !r.ok) { toast(r.msg); break; } } render(); })();
    return;
  }
  const ab2 = t.closest && t.closest("#pickbar [data-atk]");
  if (ab2) { if (ab2.dataset.atk === "noboost") { ui.boost = false; ui.boostAsk = false; } else { ui.attacker = null; ui.boostAsk = false; } e.stopPropagation(); render(); return; }
  const mb = t.closest && t.closest("[data-abask]");
  if (mb) { const en = ui.abAsk ? ui.abAsk.entries : []; const i = mb.dataset.abask; closeAbMenu(); if (i !== "x" && en[+i]) en[+i].run(); e.stopPropagation(); return; }
  if (ui.abAsk && t.closest && !t.closest("#pickbar, #popup, .cinfo")) closeAbMenu();
  const S = Game.state(), v = S && view();
  if (!S || !ui.usable || !ui.usable.size || ui.attacker || ui.mode || choiceMode(S, v)) return;
  // which glowing thing was clicked
  const slot = t.closest("#me .slot.aura"), hand = t.closest("#hand [data-hand]"), oz = t.closest("#me .mz.order [data-uid].aura"), dropBox = t.closest("#me .mz.drop.aura"), soul = t.closest("#me .soulb.aura");
  let key = null, anchor = null, normal = null;
  if (slot) { key = `slot:${slot.dataset.key}`; anchor = slot; normal = S.phase === "battle" && Game.canAttack(slot.dataset.key) ? { label: "Attack with this unit", run: () => { ui.attacker = slot.dataset.key; ui.boost = false; ui.boostAsk = !!Game.boosterFor(Game.state().active, ui.attacker); render(); } } : S.phase === "main" && slot.dataset.key !== "vc" ? { label: "Move this unit", run: () => { ui.unitSel = slot.dataset.key; render(); } } : null; }
  else if (hand && ui.usable.has(`uid:${hand.dataset.hand}`) && !ui.sel) { key = `uid:${hand.dataset.hand}`; anchor = hand; normal = { label: "Pick it (call / ride / guard)", run: () => { ui.sel = +hand.dataset.hand; render(); } }; }
  else if (oz) { key = `uid:${oz.dataset.uid}`; anchor = oz; }
  else if (dropBox) { key = "zone:drop"; anchor = dropBox; normal = { label: "Look at the drop", run: () => showZone(dropBox.dataset.zone) }; }
  else if (soul) { key = "zone:soul"; anchor = soul; normal = { label: "Look at the soul", run: () => showZone(soul.dataset.zone) }; }
  if (!key || !ui.usable.has(key)) return;
  e.stopPropagation(); e.preventDefault();
  openAbMenu(anchor, [...ui.usable.get(key).map((x) => ({ ...x, main: true })), ...(normal ? [normal] : [])], key);
}, true);

// ---------- rock-paper-scissors: what both players threw, and who won ----------
const RPS = { rock: ["✊", "Rock"], paper: ["✋", "Paper"], scissors: ["✌", "Scissors"] };
function renderRps(S, v) {
  let el = $("#rps");
  const R2 = S.phase === "rps" ? S.rpsShow : null;
  // shown while the moment plays, then stays for whoever is only waiting (a window of your own replaces it)
  const show = !!R2 && (S.beat === "rpsShow" || !(S.pending && S.pending.player === v));
  if (!show) { if (el) { el.hidden = true; el._h = ""; } return; }
  if (!el) { el = document.createElement("div"); el.id = "rps"; el.className = "rps"; el.setAttribute("role", "status"); document.body.appendChild(el); }
  const won = R2.winner === null ? null : R2.winner === v;
  const side = (pi, who) => { const [icon, name] = RPS[R2.picks[pi]] || ["?", ""]; return `<div class="rps-side${R2.winner === pi ? " win" : R2.winner === null ? "" : " lose"}"><small>${who}</small><i>${icon}</i><b>${name}</b><span>${esc(S.players[pi].name)}</span></div>`; };
  const note = won === null ? "Throw again" : S.beat === "rpsShow" ? (won ? "You choose: go first or second" : `${esc(S.players[R2.winner].name)} chooses who goes first`) : `Waiting for ${esc(S.players[S.controller].name)} to choose…`;
  setHTML(el, `<div class="rps-box"><div class="rps-row">${side(v, "YOU")}<em>VS</em>${side(1 - v, "OPPONENT")}</div>
    <h2 class="${won === null ? "tie" : won ? "won" : "lost"}">${won === null ? "TIE" : won ? "YOU WIN" : "YOU LOSE"}</h2><p>${note}</p></div>`);
  el.hidden = false;
}
// the last throw in one line (shown inside the next window)
function rpsLine(S, v) {
  const R2 = S.phase === "rps" ? S.rpsShow : null;
  if (!R2) return "";
  const say = (pi) => (RPS[R2.picks[pi]] || ["?", ""]).join(" ");
  return `<p class="rps-line">You ${say(v)} · ${esc(S.players[1 - v].name)} ${say(1 - v)} — <b>${R2.winner === null ? "tie" : R2.winner === v ? "you win" : "you lose"}</b></p>`;
}

// ---------- moments: the opponent's draw, key ride cut-in, SKILL strip ----------
const MO = { oppHand: null, ride: "", resolveN: 0, logN: -1, beat: "", won: false, fight: -1, scene: 0 };
const TRIG_TINT = { crit: "#ffd23f", draw: "#5fd0ff", front: "#ff7a3d", heal: "#6dff9a", stand: "#c8a6ff", over: "#ffffff" };
function renderMoments(S, v) {
  // a new game: the log counter starts again (the guest's state is a new object after every snapshot, so identity can't tell)
  const fresh = (S.logN || 0) < MO.logN || MO.logN < 0;
  MO.logN = S.logN || 0;
  if (fresh) { MO.won = false; MO.beat = ""; MO.oppHand = null; MO.ride = ""; MO.resolveN = (S.resolving && S.resolving.n) || 0; MO.scene = (S.scene && S.scene.n) || 0; }
  const reduced = FX_FAST();
  // the opponent drew: a card back flies from their deck to their plate (their cards stay hidden)
  const oh = S.players[1 - v].hand.length;
  if (MO.oppHand !== null && oh > MO.oppHand && !reduced && S.phase !== "mulligan") {
    const P = $("#opp")._parts;
    if (P) flyBack(P.deck, P.plate, Math.min(3, oh - MO.oppHand));
  }
  MO.oppHand = oh;
  // key ride (grade 3+ / persona / stride): the name across the middle
  // grade 3 ride / persona ride / stride: a full-screen cutscene (Cutscene, js/cutscene.js); the engine's beat waits for it
  const RIDE_SCENE = { keyRide: "ride", personaRide: "persona", stride: "stride" };
  if (RIDE_SCENE[S.beat]) {
    const pi = S.active, vc = S.players[pi].slots.vc, key = `${S.turn}:${pi}:${vc && vc.card.uid}`;
    if (vc && key !== MO.ride) {
      MO.ride = key;
      const kind = vc.heart && S.beat !== "personaRide" ? "stride" : RIDE_SCENE[S.beat];
      const g = +vc.card.grade;
      Cutscene.play(kind, { card: vc.card, mine: pi === v, sub: kind === "ride" ? `Grade ${g}` : kind === "stride" && vc.card.ultimate ? "Ultimate · Grade 4" : undefined });
      Sound.play(kind === "ride" ? "keyRide" : kind === "persona" ? "personaRide" : "stride");
    }
  }
  // fight start (engine beat after both mulligans): a FIGHT! scene, then both starting vanguards flip face up
  if (S.beat === "fightStart" && MO.fight !== S.logN) {
    MO.fight = S.logN;
    const first = S.players[S.first];
    const side = (pi) => { const p = S.players[pi], key = (p.ride || []).slice().sort((a, b) => (+b.grade || 0) - (+a.grade || 0))[0] || (p.slots.vc && p.slots.vc.card); return { name: p.name, hue: hue(p.name), card: key }; };
    Cutscene.play("vs", { left: side(v), right: side(1 - v) });
    Cutscene.play("fight", { mine: S.first === v, sub: S.first === v ? "You go first" : `${first ? first.name : "Opponent"} goes first` });
    Sound.play("keyRide");
    if (!reduced) setTimeout(() => ["#me", "#opp"].forEach((id, i) => {
      const P = $(id)._parts, el = P && P.slots.vc && P.slots.vc.querySelector(":scope > .card");
      if (!el) return;
      try { el.animate([{ transform: "perspective(700px) rotateY(90deg) scale(1.15)" }, { transform: "perspective(700px) rotateY(0deg) scale(1.08)", offset: 0.6 }, { transform: "none" }], { duration: 520, delay: i * 120, easing: "cubic-bezier(.2,.8,.2,1)", fill: "backwards", composite: "add" }); } catch { /* old browser */ }
      setTimeout(() => FX.ring && FX.ring(P.slots.vc, "#f2b94b"), 300 + i * 120);
    }), 1350);
  }
  // Final Turn (fight menu): a big call-out on both screens
  if (S.beat === "finalTurn" && S.finalTurn && MO.final !== S.finalTurn.turn) {
    MO.final = S.finalTurn.turn;
    Cutscene.play("final", { mine: S.finalTurn.pi === v, sub: S.players[S.finalTurn.pi].name });
    Sound.play("skill");
  }
  // overDress / XoverDress / Legion (engine S.scene + beat "dress" / "legion"): a full-screen scene with the card
  const SC = S.scene;
  if (SC && SC.n !== MO.scene) {
    MO.scene = SC.n;
    const c = cardByUid(S, SC.uid), mate = SC.mate != null ? cardByUid(S, SC.mate) : null;
    if (c && !fresh) {
      const kind = SC.kind === "legion" ? "legion" : SC.kind === "XoverDress" ? "xover" : "dress";
      Cutscene.play(kind, { card: c, mine: SC.pi === v, sub: kind === "legion" && mate ? `with ${mate.name}` : "" });
      Sound.play(kind === "legion" ? "personaRide" : "stride");
    }
  }
  // sounds and hits (S.beat comes from the host, so both screens hear and see the same)
  const bk = S.beat ? `${S.beat}:${S.logN}:${S.checking ? S.checking.card.uid : ""}` : "";
  if (bk && bk !== MO.beat) {
    const hit = S.beat === "result" && S.lastHit && S.lastHit.hit;
    const snd = { call: "call", attack: "attack", checkTrigger: "trigger", ride: "ride", finish: "finish" }[S.beat] || (S.beat === "result" ? (hit ? "hit" : "guard") : "");
    const trig = S.checking && S.checking.trig && S.checking.trig.type;
    if (snd) Sound.play(snd, { trig });
    if (S.beat === "attack") Cutscene.shake(3);
    if (hit) { Cutscene.shake(12); Cutscene.flash("#ff1f3d", 0.55, 420); }
    if (S.beat === "result" && !hit) Cutscene.flash("#7fd2ff", 0.35, 360);
    if (S.beat === "checkTrigger") Cutscene.flash(TRIG_TINT[trig] || "#ffd86b", 0.45, 500);
    if (S.beat === "finish") { Cutscene.shake(18); Cutscene.flash("#ffffff", 0.7, 600); }
  }
  MO.beat = bk;
  if (S.winner !== null && !MO.won) {
    MO.won = true;
    if (S.winner === v) { Sound.play("win"); Cutscene.play("win", { mine: true }); }
    else if (S.winner >= 0) { Sound.play("lose"); Cutscene.play("lose", { mine: false }); }
  }
  // an ability resolves: a short SKILL strip with the card's picture from its owner's corner;
  // Divine / Unique Skill and Regalis Piece get a full cutscene instead (engine beat "skill")
  const R = S.resolving;
  if (R && R.n !== MO.resolveN) {
    MO.resolveN = R.n;
    const c = cardByUid(S, R.uid);
    if (R.special && c) { Cutscene.play("skill", { card: c, mine: R.pi === v, title: R.special, sub: "" }); Sound.play("skill"); }
    else if (c && (R.kind === "AUTO" || R.kind === "ACT" || R.kind === "ORDER" || R.kind === "BLITZ")) {
      const ab = Number.isInteger(R.i) && c.abilities ? c.abilities[R.i] : null;
      skillBanner(c, R.pi === v, R.kind, ab, reduced);
      Sound.play("skillSmall");
    }
  }
}
function cardByUid(S, uid) {
  if (seen.has(uid)) return seen.get(uid);
  for (const p of S.players) {
    for (const s of Object.values(p.slots)) if (s && s.card && s.card.uid === uid) return s.card;
    for (const z of ["hand", "drop", "soul", "orderZone", "damage", "bind", "gUp"]) { const c = (p[z] || []).find((x) => x.uid === uid); if (c) return c; }
  }
  return null;
}
function flyBack(from, to, n) {
  if (!from || !to) return;
  const a = from.getBoundingClientRect(), b = to.getBoundingClientRect();
  for (let i = 0; i < n; i++) {
    const g = document.createElement("div");
    g.className = "flyback";
    const sh = from.closest(".has-sleeve"); if (sh) { g.style.backgroundImage = sh.style.getPropertyValue("--sleeve"); g.style.backgroundSize = "cover"; }
    g.style.left = a.left + a.width / 2 + "px"; g.style.top = a.top + a.height / 2 + "px";
    document.body.appendChild(g);
    const dx = b.left + b.width / 2 - (a.left + a.width / 2), dy = b.top + b.height / 2 - (a.top + a.height / 2);
    const an = g.animate([{ transform: "translate(-50%,-50%) scale(1)", opacity: 1 }, { transform: `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px)) scale(.5)`, opacity: .2 }], { duration: 420, delay: i * 90, easing: "cubic-bezier(.4,0,.6,1)", fill: "both" });
    an.onfinish = an.oncancel = () => g.remove();
    setTimeout(() => g.remove(), 900 + i * 90);
  }
}
function cutIn(card, kind, mine) {
  let el = $("#cutin");
  if (!el) { el = document.createElement("div"); el.id = "cutin"; el.setAttribute("aria-live", "polite"); document.body.appendChild(el); }
  el.className = "cutin" + (mine ? " mine" : " theirs");
  el.innerHTML = `<small>${esc(kind)}</small><b>${esc(card.name)}</b>`;
  el.hidden = false;
  void el.offsetWidth;
  el.classList.add("on");
  clearTimeout(el._t);
  el._t = setTimeout(() => { el.classList.remove("on"); setTimeout(() => (el.hidden = true), 300); }, 1000);
}
// a resolved ability (Dear Days 2 feel, our own look): a framed band slides in from its owner's side with the card picture,
// a kind badge (AUTO / ACT / ORDER), the card name and the ability text; one at a time (a short queue), ~1.7 s each
// the card's own printed line for one of its abilities: the k-th "[AUTO]" / "[ACT]"… line of its text, where k counts
// abilities of the same kind on the card (granted ones and split halves are skipped); null when the lines don't line up
function printedLine(card, ab) {
  const text = String(card.text || "");
  if (!text || !ab || ab.granted || ab.part) return null;
  const tag = ab.kind === "BLITZ" ? "ORDER" : ab.kind;
  const own = (card.abilities || []).filter((a) => !a.granted && !a.part && (a.kind === "BLITZ" ? "ORDER" : a.kind) === tag);
  const k = own.indexOf(ab);
  const lines = text.split(/\n+/).map((l) => l.trim()).filter((l) => new RegExp("\\[" + tag + "\\]", "i").test(l.slice(0, 60)));
  return k >= 0 && lines.length === own.length ? lines[k] : null;
}
const SB = { q: [], busy: false };
function skillBanner(card, mine, kind, ab, reduced) {
  if (SB.q.length >= 3) SB.q.shift(); // a burst of abilities: keep the latest few
  SB.q.push({ card, mine, kind, ab, reduced });
  if (!SB.busy) nextSkillBanner();
}
function nextSkillBanner() {
  const it = SB.q.shift();
  if (!it) { SB.busy = false; return; }
  SB.busy = true;
  const { card, mine, kind, ab, reduced } = it;
  const src = Pics.url(card);
  let txt = "";
  try { txt = ab ? printedLine(card, ab) || describeAbility(ab) : ""; } catch { txt = ""; }
  txt = txt.replace(/^\[(AUTO|ACT|CONT|ORDER|BLITZ)\]\s*:?\s*/i, "");
  const el = document.createElement("div");
  // long texts (newer cards often have several sentences): smaller letters, more lines, more time on screen
  const len = txt.length, size = len > 340 ? " xlong" : len > 170 ? " long" : "";
  el.className = "skb" + (mine ? " mine" : " theirs") + " k-" + String(kind).toLowerCase() + size;
  if (typeof Pics !== "undefined" && Pics.wide(card)) el.classList.add("wide");
  if (Pics.sideways(card) && (kind === "ORDER" || kind === "BLITZ")) el.classList.add("played");
  el.setAttribute("aria-hidden", "true");
  const label = kind === "ORDER" || kind === "BLITZ" ? "ORDER" : kind;
  // special skill kinds get their own tag and colour: Generation Break, Limit Break, a labelled ability (Magia, Operate…)
  const cond = ((ab && ab.conds) || []).find((c) => c.type === "genBreak" || c.type === "limitBreak");
  const special = cond ? (cond.type === "genBreak" ? `GENERATION BREAK ${cond.n || ""}` : `LIMIT BREAK ${cond.n || ""}`) : ab && ab.keyword && ab.keyword !== "Stride" ? String(ab.keyword).toUpperCase() : "";
  if (cond) el.classList.add(cond.type === "genBreak" ? "gb" : "lb");
  else if (special) el.classList.add("kw");
  el.innerHTML = `<div class="skb-band"><i class="skb-shine"></i></div>
    <div class="skb-art">${src ? `<img src="${esc(src)}" alt="">` : `<span>${esc(card.name)}</span>`}<i class="skb-glint"></i></div>
    <div class="skb-body"><div class="skb-head"><span class="skb-kind">${esc(label)}</span>${special ? `<span class="skb-sp">${esc(special.trim())}</span>` : ""}<span class="skb-who">${mine ? "YOUR SKILL" : "OPPONENT'S SKILL"}</span></div>
    <b class="skb-name">${esc(card.name)}</b>${txt ? `<p class="skb-text">${esc(txt)}</p>` : ""}</div>`;
  document.body.appendChild(el);
  const T = Math.round((reduced ? 1200 : 1700) + Math.min(2600, Math.max(0, len - 120) * 7));
  if (cond && !reduced) { Cutscene.flash(cond.type === "genBreak" ? "#b48cff" : "#ff7a3d", 0.45, 520); Cutscene.shake(6); }
  const done = () => { el.remove(); setTimeout(nextSkillBanner, 60); };
  if (reduced || !el.animate) { el.classList.add("on"); setTimeout(done, T); return; }
  const d = mine ? -1 : 1, k = (f) => f.map((x) => ({ easing: "cubic-bezier(.2,.85,.25,1)", ...x }));
  const q = (c) => el.querySelector(c);
  el.animate(k([{ opacity: 0 }, { opacity: 1, offset: 0.08 }, { opacity: 1, offset: 0.86 }, { opacity: 0 }]), { duration: T, fill: "both" });
  q(".skb-band").animate(k([{ transform: `translateX(${d * 110}%) skewX(-14deg)` }, { transform: "translateX(0) skewX(-14deg)", offset: 0.16 }, { transform: "translateX(0) skewX(-14deg)", offset: 0.84 }, { transform: `translateX(${-d * 40}%) skewX(-14deg) scaleY(.1)` }]), { duration: T, fill: "both" });
  q(".skb-shine").animate([{ transform: "translateX(-120%) skewX(-20deg)" }, { transform: "translateX(-120%) skewX(-20deg)", offset: 0.18 }, { transform: "translateX(420%) skewX(-20deg)", offset: 0.5 }, { transform: "translateX(420%) skewX(-20deg)" }], { duration: T, fill: "both" });
  q(".skb-art").animate(k([{ transform: `translateX(${d * 60}vw) rotate(${-d * 12}deg) scale(1.3)`, opacity: 0 }, { transform: `rotate(${-d * 4}deg) scale(1.04)`, opacity: 1, offset: 0.18 }, { transform: `rotate(${-d * 4}deg) scale(1)`, opacity: 1, offset: 0.84 }, { transform: `rotate(${-d * 4}deg) scale(.9)`, opacity: 0 }]), { duration: T, fill: "both" });
  q(".skb-glint").animate([{ transform: "translateX(-150%) rotate(25deg)" }, { transform: "translateX(-150%) rotate(25deg)", offset: 0.2 }, { transform: "translateX(250%) rotate(25deg)", offset: 0.45 }, { transform: "translateX(250%) rotate(25deg)" }], { duration: T, fill: "both" });
  q(".skb-body").animate(k([{ transform: `translateX(${d * 50}px)`, opacity: 0 }, { transform: `translateX(${d * 50}px)`, opacity: 0, offset: 0.12 }, { transform: "none", opacity: 1, offset: 0.26 }, { transform: "none", opacity: 1 }]), { duration: T, fill: "both" });
  setTimeout(done, T + 20);
}
// call: a translucent preview of the picked hand card on the circle under the pointer
document.addEventListener("mouseover", (e) => {
  const slot = e.target.closest && e.target.closest("#me .slot.can-drop");
  document.querySelectorAll(".cpreview").forEach((p) => { if (!slot || p.parentElement !== slot) p.remove(); });
  if (!slot || slot.querySelector(".cpreview") || !ui.sel) return;
  const S = Game.state(), c = S && S.players[view()].hand.find((x) => x.uid === ui.sel);
  if (!c || (slot.querySelector(":scope > .card") && slot.dataset.key === "vc" && S.phase !== "ride")) return;
  const p = document.createElement("div");
  p.className = "cpreview";
  p.innerHTML = cardHTML(c, {}, null, null, "");
  slot.appendChild(p);
});

// numbers that count up to their new value (text only, a timer, no layout animation)
const NUMS = {};
function setNum(k, v) {
  const el = document.querySelector(`b.cu[data-k="${k}"]`);
  if (v === null) { delete NUMS[k]; return; }
  const was = NUMS[k];
  NUMS[k] = v;
  if (!el) return;
  if (was === undefined || was === v || FX_FAST()) { if (!el._cu) el.textContent = fmt(v); if (was !== v && el._cu) { clearInterval(el._cu); el._cu = 0; el.textContent = fmt(v); } return; }
  countUp(el, was, v);
}
function countUp(el, from, to, ms = 350) {
  if (el._cu) clearInterval(el._cu);
  const t0 = Date.now();
  el.classList.add("counting");
  el.textContent = fmt(from);
  el._cu = setInterval(() => {
    const k = Math.min(1, (Date.now() - t0) / ms);
    el.textContent = fmt(Math.round(from + (to - from) * (1 - Math.pow(1 - k, 3))));
    if (k >= 1) { clearInterval(el._cu); el._cu = 0; el.classList.remove("counting"); }
  }, 30);
}

// ---------- check zoom: the drive / damage check card, large in the middle of both screens ----------
// S.checking (engine): {pi, card, type, n, of, stage "shown" | "trigger", trig {type, power, crit, to}}. Checks are public, so both players see the same.
const CZ_COLOR = { crit: "#f2b94b", draw: "#5fd0ff", front: "#ff8a5c", heal: "#6fd39a", stand: "#b896ff", over: "#ff5fa2" };
const CZ = { key: "", uid: null, last: null };
// the camera (Dear Days 2): a check swoops in, tilted, onto that player's trigger check zone; the card flips there.
// The whole table element moves (transform only); the plates and the hand, fixed inside it, fade out meanwhile.
const CAM = { on: false, anim: null };
function camIn(pi, v) {
  if (CAM.on || FX_FAST() || document.hidden) return;
  const root = +pi === v ? $("#me") : $("#opp"), z = root && root._parts && root._parts.trig, t = document.querySelector("main.table");
  if (!z || !t) return;
  const tr = t.getBoundingClientRect(), zr = z.getBoundingClientRect();
  const zx = zr.left + zr.width / 2, zy = zr.top + zr.height / 2;
  t.style.transformOrigin = `${zx - tr.left}px ${zy - tr.top}px`;
  const dx = (innerWidth / 2 - zx) * 0.9, dy = (innerHeight / 2 - zy) * 0.9, tilt = +pi === v ? 16 : -16;
  CAM.on = true;
  document.body.classList.add("cam");
  try {
    CAM.anim = t.animate([{ transform: "none" }, { transform: `translate(${dx}px, ${dy}px) perspective(1400px) rotateX(${tilt}deg) rotateZ(${+pi === v ? -4 : 4}deg) scale(1.9)` }],
      { duration: 520, easing: "cubic-bezier(.2,.85,.25,1)", fill: "forwards" });
  } catch { CAM.anim = null; }
}
function camOut() {
  if (!CAM.on) return;
  CAM.on = false;
  const t = document.querySelector("main.table"), a = CAM.anim;
  CAM.anim = null;
  const done = () => { if (!CAM.on && t) t.style.transformOrigin = ""; if (!CAM.on) document.body.classList.remove("cam"); };
  if (!t || !a) { done(); return; }
  const cur = getComputedStyle(t).transform;
  a.cancel();
  try {
    const back = t.animate([{ transform: cur && cur !== "none" ? cur : "none" }, { transform: "none" }], { duration: 380, easing: "cubic-bezier(.4,0,.2,1)" });
    back.onfinish = back.oncancel = done;
  } catch { done(); }
}
function renderCheckZoom(S, v) {
  const box = $("#checkZoom");
  if (!box) return;
  const chk = S.checking;
  if (!chk) {
    if (CZ.uid !== null) checkZoomOut(box, v);
    camOut();
    return;
  }
  if (chk.stage !== "shown" || S.pending) camOut(); // a trigger, or a choice: the camera pulls back to the whole table
  // a choice is open ("to which unit?"): the card moves aside so the units you pick from stay visible
  box.classList.toggle("aside", !!S.pending);
  const key = `${chk.card.uid}:${chk.stage}`;
  if (key === CZ.key) return;
  const fresh = CZ.uid !== chk.card.uid;
  if (fresh && chk.stage === "shown" && !S.pending) camIn(chk.pi, v);
  CZ.key = key; CZ.uid = chk.card.uid; CZ.last = { pi: chk.pi, type: chk.type, trigger: chk.card.trigger };
  const label = chk.type === "Drive" ? `DRIVE CHECK${chk.of > 1 ? ` ${chk.n}/${chk.of}` : ""}` : `DAMAGE CHECK${chk.of > 1 ? ` ${chk.n}/${chk.of}` : ""}`;
  const t = chk.stage === "trigger" && chk.trig ? chk.trig : null;
  const tname = t && TRIG[t.type] ? TRIG[t.type].name : "";
  if (fresh) {
    seen.set(chk.card.uid, chk.card);
    box.className = `czoom ${chk.type === "Drive" ? "drive" : "damage"}${chk.pi === v ? " mine" : " theirs"}`;
    box.innerHTML = `<div class="czb a">${esc(label)}</div>
      <div class="czrays"></div><div class="czc">${cardHTML(chk.card, {}, null, null, " czcard")}<div class="czt" hidden></div></div>`;
    box.hidden = false;
    void box.offsetWidth; // start the zoom-in transition from the small state
    box.classList.add("in");
  }
  box.classList.toggle("aside", !!S.pending); // again: a new check resets the classes above
  const tag = box.querySelector(".czt");
  if (t && tag) {
    tag.style.setProperty("--c", CZ_COLOR[t.type] || "#f2b94b"); box.style.setProperty("--tc", CZ_COLOR[t.type] || "#f2b94b");
    tag.innerHTML = `<small>GET TRIGGER</small>${typeof TrigIcon !== "undefined" ? `<span class="czicon">${TrigIcon.block(t.type, { power: t.power })}</span>` : ""}<b>${esc(tname)}</b>`;
    tag.hidden = false;
    box.classList.add("trig");
    // the units that got the trigger's power show it for a moment
    const root = chk.pi === v ? $("#me") : $("#opp");
    for (const k of t.to || []) {
      const el = root && root._parts && root._parts.slots[k];
      if (!el) continue;
      const pill = document.createElement("span");
      pill.className = "tpill";
      pill.style.setProperty("--c", CZ_COLOR[t.type] || "#f2b94b");
      pill.innerHTML = `${typeof TrigIcon !== "undefined" ? TrigIcon.sword() : ""}+${fmt(t.power)}${t.crit ? ` ${typeof TrigIcon !== "undefined" ? `<span class="ti-mini">${TrigIcon.star()}</span>` : "★"}+1` : ""}`;
      const col = CZ_COLOR[t.type] || "#f2b94b", src = box.querySelector(".czcard");
      const land = () => { el.appendChild(pill); setTimeout(() => pill.remove(), 1600); if (FX.ring) FX.ring(el, col); };
      if (src && !FX_FAST()) { powerOrb(src, el, col, land); } else land();
    }
  }
}
// a glowing orb that flies from the check card to a unit (trigger power), then calls done()
function powerOrb(from, to, color, done) {
  const a = from.getBoundingClientRect(), b = to.getBoundingClientRect();
  const o = document.createElement("i");
  o.className = "porb"; o.style.setProperty("--c", color);
  o.style.left = a.left + a.width / 2 + "px"; o.style.top = a.top + a.height / 2 + "px";
  document.body.appendChild(o);
  const dx = b.left + b.width / 2 - (a.left + a.width / 2), dy = b.top + b.height / 2 - (a.top + a.height / 2);
  const an = o.animate([{ transform: "translate(-50%,-50%) scale(.4)", opacity: 0 }, { transform: "translate(-50%,-50%) scale(1.3)", opacity: 1, offset: 0.2 },
    { transform: `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px)) scale(.8)`, opacity: 1 }], { duration: 520, easing: "cubic-bezier(.5,0,.3,1)", fill: "both" });
  const fin = () => { o.remove(); done(); };
  an.onfinish = fin; an.oncancel = fin;
}
// a hit: two crossing slashes over the unit
function slashAt(el, color = "#ff3d5a") {
  if (!el || FX_FAST()) return;
  const r = el.getBoundingClientRect();
  const w = document.createElement("div");
  w.className = "slash"; w.style.setProperty("--c", color);
  Object.assign(w.style, { left: r.left + r.width / 2 + "px", top: r.top + r.height / 2 + "px", width: Math.max(r.width, r.height) * 1.5 + "px" });
  w.innerHTML = "<i></i><i></i>";
  document.body.appendChild(w);
  setTimeout(() => w.remove(), 700);
}
// the check card leaves: it shrinks toward where it went (hand, damage zone or the plate for an over trigger)
function checkZoomOut(box, v) {
  const last = CZ.last;
  CZ.key = ""; CZ.uid = null; CZ.last = null;
  const card = box.querySelector(".czc");
  let dest = null;
  if (last) {
    const root = last.pi === v ? $("#me") : $("#opp"), P = root && root._parts;
    if (last.trigger === "over") dest = P && P.plate;
    else if (last.type === "Drive") dest = last.pi === v ? $("#hand") : P && P.plate;
    else dest = P && P.damage[0] && P.damage[0].parentElement;
  }
  const reduced = FX_FAST();
  if (card && dest && !reduced) {
    const a = card.getBoundingClientRect(), b = dest.getBoundingClientRect();
    const dx = b.left + b.width / 2 - (a.left + a.width / 2), dy = b.top + b.height / 2 - (a.top + a.height / 2);
    try { card.animate([{ transform: "translate(0,0) scale(1)", opacity: 1 }, { transform: `translate(${dx}px,${dy}px) scale(.18)`, opacity: .2 }], { duration: 380, easing: "cubic-bezier(.4,0,.6,1)", fill: "forwards" }); } catch { /* old browser */ }
  }
  if (last && last.type !== "Drive" && dest && !reduced) { setTimeout(() => { if (FX.ring) FX.ring(dest, "#ff3d5a"); Sound.play("damage"); }, 330); }
  box.classList.remove("in", "trig");
  setTimeout(() => { if (CZ.uid === null) { box.hidden = true; box.innerHTML = ""; } }, reduced ? 0 : 400);
}

// Every battle moment waits on screen (js/pace.js) so both players can follow it; the test table and hidden tabs barely wait
Game.setPace((kind) => new Promise((ok) => setTimeout(ok, Pace.ms(kind, { reduced: FX_FAST(), hidden: document.hidden, test: !!ui.test, noCut: !PREF.cut }))));
// Dear Days 2 flow on the game screen: the battle phase ends by itself, every AUTO waits for Activate (text shown)
Game.setFlow({ autoEnd: true, confirmAuto: true });
function FX_FAST() { return !PREF.fx || !!(window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches); }

// ---------- full render ----------
function render() {
  const S = Game.state();
  if (!S) return;
  const v = view();
  document.body.classList.toggle("tall", TALL.matches);
  preloadPictures(); // cheap after the first time: every picture is already in the cache
  FX.before();
  placePlates();
  renderSide($("#opp"), 1 - v, "opp");
  renderSide($("#me"), v, "me");

  renderRail(S);
  // battle panel: ATTACK (booster included) with drive and critical · DEFENSE with the guard; numbers count up when they change
  const B = S.battle, atkV = B ? Game.attackPower() : 0, defV = B ? Game.defensePower() : 0;
  const drv = B && B.att === "vc" && S.players[S.active].slots.vc ? Game.driveOf(S.players[S.active].slots.vc.card) + (S.players[S.active].driveBonus || 0) : 0;
  let mid = B ? `<small>ATTACK</small><b class="cu" data-k="atk"></b><span class="bsub">${drv ? `Drive ${drv} · ` : ""}★${Game.crit(S.active, B.att)}</span>` : "";
  const gsh = B ? B.guards.reduce((n, c) => n + (c.shield || 0), 0) : 0;
  // choosing a target (Dear Days 2): the unit under the pointer previews ATTACK vs DEFENSE before you attack
  const pk = !B && ui.attacker && !ui.boostAsk && ui.hoverTgt && S.phase === "battle" && myMove() && Game.frontOf(1 - S.active).includes(ui.hoverTgt) ? ui.hoverTgt : null;
  const pts = pk && S.players[1 - S.active].slots[pk];
  let defPrev = "";
  if (pts && pts.card && S.players[S.active].slots[ui.attacker]) {
    const bk = ui.boost ? Game.boosterFor(S.active, ui.attacker) : null;
    const ap = Game.power(S.active, ui.attacker) + (bk ? Game.power(S.active, bk) : 0), dp = Game.power(1 - S.active, pk);
    mid = `<small>ATTACK</small><b class="pv">${fmt(ap)}</b><span class="bsub">${ap >= dp ? "Hits if not guarded" : "Short by " + fmt(dp - ap)}</span>`;
    defPrev = `<small>DEFENSE</small><b class="pv">${fmt(dp)}</b><span class="bsub">${esc(pts.card.name)}</span>`;
  }
  document.querySelector(".center").classList.toggle("previewing", !!defPrev);
  setHTML($("#def"), defPrev || B ? defPrev || `<small>DEFENSE</small><b class="cu" data-k="def"></b>${gsh ? `<span class="gsh">🛡 +${fmt(gsh)} guard</span>` : ""}${B.perfect ? `<span class="perfect">🛡 Can't be hit</span>` : ""}` : "");
  // revealed cards (drive / damage checks): beside the table, as small pictures you can point at; inline only when there's no side room
  const rb = $("#revealBox");
  const side = window.innerWidth - (document.querySelector(".mat") ? document.querySelector(".mat").getBoundingClientRect().right : window.innerWidth) >= 150;
  if (rb) {
    rb.hidden = !(S.reveal.length && side);
    setHTML(rb, S.reveal.length && side ? `<small>REVEALED</small>${S.reveal.slice(-6).map((r) => `<div class="rvc${r.card.trigger ? " rt" : ""}">${cardHTML(r.card, {}, null, null, " mini")}<span>${r.type}${r.card.trigger && TRIG[r.card.trigger] ? " " + TRIG[r.card.trigger].icon : ""}</span></div>`).join("")}` : "");
  }
  if (S.reveal.length && !side) mid += `<span class="reveal">${S.reveal.map((r) => `<span class="rv ${r.card.trigger ? "rt" : ""}">${r.type}: ${esc(r.card.name)} ${r.card.trigger ? TRIG[r.card.trigger].icon : ""}</span>`).join("")}</span>`;
  setHTML($("#mid"), mid);
  setNum("atk", B ? atkV : null);
  const gPrev = B && ui.gpick && ui.gpick.size && v !== S.active ? [...ui.gpick].reduce((n, u) => { const c = S.players[v].hand.find((x) => x.uid === u); return n + (c ? +c.shield || 0 : 0); }, 0) : 0;
  setNum("def", B ? defV + gPrev : null); // with the picked guardians (Dear Days 2 shows the new total before you confirm)
  const row = document.querySelector(".center");
  row.classList.toggle("fighting", !!B);
  // guard total: both numbers grow, the losing side dims (S.beat comes from the host, so the guest sees it too)
  const duel = !!B && S.beat === "guardTotal";
  row.classList.toggle("duel", duel);
  const hits = !!B && !B.perfect && atkV >= defV;
  $("#mid").classList.toggle("lose", duel && !hits);
  $("#def").classList.toggle("lose", duel && hits);
  const guards = S.battle ? S.battle.guards : [];
  const shield = guards.reduce((n, c) => n + (c.shield || 0), 0);
  setHTML($("#gc"), guards.length
    ? `<div class="gcards" title="+${fmt(shield)} shield">${guards.map((c) => `<div class="gw">${cardHTML(c, {}, null, null, " mini")}${(S.battle.intercepted || []).includes(c.uid) ? '<span class="itag">INTERCEPT</span>' : ""}</div>`).join("")}</div>`
    : `<span class="gl">GC</span>`);

  const mine = S.players[v];
  const handPick = choiceMode(S, v) === "hand" ? new Set(S.pending.options.map((o) => String(o.id))) : null;
  const usable = usableMap(S, v);
  const picked = (c) => (handPick && handPick.has(String(c.uid)) ? (ui.pick.has(String(c.uid)) ? " chosen" : " can-choose") : "") + ((S.phase === "mulligan" ? ui.mull.has(c.uid) : ui.sel === c.uid) ? " picked" : "") + (usable.has(`uid:${c.uid}`) ? " aura" : "");
  renderHand(mine.hand, picked);
  markPlayable(S, v);
  setHTML($("#actions"), actionsHTML(S, v));
  const hEl = $("#rail .ph-hint"), hTxt = ($("#actions .hint") || {}).textContent || "";
  if (hEl && hEl.textContent !== hTxt) hEl.textContent = hTxt;
  if (!$("#logDrawer").hidden) setHTML($("#log"), S.log.map((l) => `<li>${esc(l)}</li>`).join(""));
  renderPending(S, v);
  renderRps(S, v);
  renderDoing(S, v);
  renderCheckZoom(S, v);
  renderMoments(S, v);
  renderAura(S, v, usable);
  renderKeyHints();
  if (!$("#fightMenu").hidden) renderFightMenu();
  if (ui.test) renderTest(S);
  $("#win").hidden = S.winner === null;
  if (ONLINE === "join" && ui.online && S.winner !== null) saveSeat(null); // the game is over: nothing to rejoin
  if (S.winner !== null) $("#winText").textContent = S.winner < 0 ? "Draw game!" : `${S.players[S.winner].name} wins!`;
  if (S.winner !== null) { if (ui.boss) claimBoss(S); else reportMatch(S); } else if (!$("#winCoins").hidden) $("#winCoins").hidden = true;
  if (ui.online) $("#winBtn").textContent = ONLINE === "host" ? "Rematch" : "Waiting for the host…";
  if (ui.bot) $("#winBtn").textContent = "Play again";
  FX.after(S);
  botTick();
}
// the player plates sit beside the mats when the screen has room on the right; otherwise inside the mat (between order and damage)
function placePlates() { document.body.classList.add("plate-out"); }

// ---------- coins from online matches (supabase/004_matches.sql) ----------
// Both players report; the server pays when both agree. Test-table games never pay.
const reported = new Set();
function reportMatch(S) {
  const box = $("#winCoins"), m = ui.online && typeof Net !== "undefined" ? Net.match : null;
  const me = Auth.get();
  if (!m || !me || me.guest) { box.hidden = true; return; }
  if (reported.has(m.id)) return;
  reported.add(m.id);
  const seat = ui.online.seat, opp = m.uids[1 - seat];
  box.hidden = false;
  if (!opp) { box.textContent = "No coins: your opponent is playing as a guest."; return; }
  const winner = S.winner < 0 ? null : m.uids[S.winner];
  box.textContent = "◈ Checking the result with the server…";
  let tries = 0;
  const ask = async () => {
    try {
      const r = await Cloud.rpc("report_match", { match: m.id, opponent: opp, winner, turns: S.turn });
      if (r.status === "waiting" && ++tries < 6) { box.textContent = "◈ Waiting for your opponent to confirm the result…"; return setTimeout(ask, 2500 * tries); }
      Auth.set({ ...Auth.get(), coins: r.balance });
      box.textContent = r.status === "paid" ? (r.coins ? `◈ +${r.coins} coins (you have ${r.balance.toLocaleString()})` : r.capped ? "No coins: you reached today's limit of rewarded matches." : "◈ +0 coins")
        : r.status === "short" ? "No coins: the game was too short (under 3 turns)."
        : r.status === "mismatch" ? "No coins: the two players reported different results."
        : "Your opponent didn't confirm the result, so no coins this time.";
    } catch (e) { box.textContent = "Couldn't reach the server for coins: " + (e.message || e); }
  };
  ask();
}

function actionsHTML(S, v) {
  const b = (id, text, cls = "", data = "") => `<button data-act="${id}" class="${cls}" ${data}>${text}</button>`;
  const hint = (t) => `<p class="hint">${t}</p>`;
  if (S.winner !== null) return b("restart", "New game", "go");
  if ((ui.online || ui.bot) && S.controller !== v) return hint(S.pending ? `${esc(S.players[S.controller].name)} is choosing…` : S.battle ? `${esc(S.players[S.controller].name)} is guarding…` : `${esc(S.players[S.controller].name)}'s move…`);
  if (S.pending) return hint("Waiting for a choice…");
  const isActive = v === S.active;
  if (S.phase === "mulligan") return hint("Tap cards to send back") + b("mull", ui.mull.size ? `Redraw ${ui.mull.size}` : "Keep hand", "go");

  const selCard = ui.sel && S.players[v].hand.find((c) => c.uid === ui.sel);
  if (S.battle && !isActive) {
    let h = hint("Pick guardians in your hand · tap a front G2 to intercept");
    if (Game.canGGuard(v)) h += b("gguard", "G guard", "on");
    return h;
  }
  if (!isActive) return "";
  let h = "";
  if (S.phase === "stride") {
    return hint("Stride step: put a G unit on your vanguard (discard grade 3+)") + b("stride", "Stride ⇧", "go") + b("skipStride", "Skip stride", "ghost");
  }
  if (S.phase === "ride") {
    const next = Game.nextRide(S.active);
    if (ui.mode === "rideDiscard") return hint(`Discard 1 card to ride ${esc(next.name)}`) + (Game.rideAlt(S.active) ? b("rideAlt", `Soul-Blast ${Game.rideAlt(S.active)} instead`, "go") : "") + b("cancel", "Cancel");
    h += hint("Ride from the ride deck, or pick a hand card and tap VC");
    return h; // the Ride / End the Phase buttons are in the ride step bar at the top (Dear Days 2)
  }
  if (S.phase === "main") {
    h += hint(ui.sel ? "Tap a circle to call" : ui.unitSel ? "Use an ACT, or tap a circle to move" : "Select a card or unit");
    if (selCard && selCard.dress && Game.dressTargets(S.active, selCard).length) h += b("dress", ui.mode === "dress" ? "Tap a rear-guard to overDress" : `overDress ${esc(selCard.name)}`, ui.mode === "dress" ? "on" : "go");
    if (selCard && selCard.xoverDress) h += b("xdress", `XoverDress ${esc(selCard.name)}`, "go");
    if (ui.unitSel) {
      // abilities: the unit glows and is used from its own menu (aura)
    }
    const me = S.players[S.active];
    if (me.useEnergy && me.energy >= 7 && me.egTurn !== S.turn) h += b("egdraw", "⚡ Energy-Blast 7: draw 1", "on");
    if (S.turn === 1) return h + hint("First turn: no attacks") + b("end", "End turn ▶", "go");
    return h + b("end", "End turn", "ghost") + b("battle", "Battle ▶", "go");
  }
  if (S.phase === "battle") {
    h += hint(ui.attacker ? (ui.boostAsk ? "Pick the booster" : "Tap a target") : "Tap a standing front unit to attack");
    return h + b("end", "End turn ▶", ui.attacker ? "ghost" : "go");
  }
  return "";
}

// A choice whose options are all units on the field ("0:fl", "1:vc"…) is made by clicking the circles themselves;
// a slim bar shows the question (and Confirm when several are picked). "Show list" opens the usual window.
function fieldPickIds(S, v) {
  const p = S && S.pending;
  if (!p || p.player !== v || S.judge) return null;
  return p.options.length && p.options.every((o) => /^[01]:[a-z0-9]+$/.test(String(o.id))) ? new Set(p.options.map((o) => String(o.id))) : null;
}
// how a choice is made on the table: units (glowing circles), buttons (yes / no, "one of the following"),
// hand (your hand cards glow), row (other cards laid across the middle of the table)
function choiceMode(S, v) {
  const p = S && S.pending;
  if (!p || p.player !== v || S.judge) return null;
  if (fieldPickIds(S, v)) return "units";
  if (p.options.every((o) => !o.card)) return "buttons";
  const hand = new Set(S.players[v].hand.map((c) => String(c.uid)));
  if (p.options.every((o) => hand.has(String(o.id)))) return "hand";
  return "row";
}
// ---------- windows in the middle of the table (Dear Days 2 behaviour, our own look) ----------
// Confirmations, "Activate / Don't use", yes / no and "choose one" questions, and a glowing card's choices open here.
// Choosing on the table (units, targets, guards, hand cards) stays in the strip at the top so the table can be clicked.
function showPop(html, key, kind) {
  let el = $("#popup");
  if (!el) { el = document.createElement("div"); el.id = "popup"; el.className = "popup"; el.setAttribute("role", "dialog"); document.body.appendChild(el); }
  if (el._key !== key) { el._key = key; ui.peek = false; }
  el.className = `popup ${kind}${ui.peek ? " peek" : ""}`;
  setHTML(el, `<div class="pop">${html}<button class="pop-peek" data-peek>${ui.peek ? "Show the question" : "Look at the field"}</button></div>`);
  el.hidden = false;
  ui.popShown = true;
  const bar = $("#pickbar"), row = $("#cardrow");
  if (bar) bar.hidden = true;
  if (row) row.hidden = true;
}
function hidePop() { const el = $("#popup"); if (el) { el.hidden = true; el._key = ""; } ui.peek = false; }
const fullLabel = (t) => { const s2 = String(t || "").replace(/^[^:\[]*: (?=\[)/, ""); return s2.charAt(0).toUpperCase() + s2.slice(1); };
// the picture in a window: double-click / Detail opens the whole card
function popCard(c) {
  if (!c) return "";
  seen.set(c.uid, c);
  const u = Pics.url(c);
  return `<div class="pop-card${u && Pics.wide(c) ? " wide" : ""}" data-uid="${c.uid}">${u ? `<img src="${esc(u)}" alt="${esc(c.name)}">` : `<span>${esc(c.name)}</span>`}</div>`;
}
// "Select the ability to resolve": the picked ability's printed line beside its card, the waiting cards below
function abilityPop(S, p) {
  const list = p.options.filter((o) => /^Activate · /.test(o.label));
  if (!list.length) return false;
  const cur = list.find((o) => o.id === ui.popSel) || list[0];
  const no = p.options.find((o) => o.id === "x" + String(cur.id).slice(1));
  const c = cur.uid != null ? cardByUid(S, cur.uid) : null;
  const ab = c && Number.isInteger(cur.abi) ? (c.abilities || [])[cur.abi] : null;
  const m = String(cur.label).match(/^Activate · ([^:]+?): ([\s\S]*)$/);
  let text = (ab && printedLine(c, ab)) || (m ? m[2] : cur.label);
  const tag = (ab && ab.kind) || (text.match(/^\[(AUTO|ACT|CONT)\]/i) || [])[1] || "AUTO";
  text = text.replace(/^\[(AUTO|ACT|CONT)\]\s*:?\s*/i, "");
  const pics = list.map((o) => { const x = o.uid != null && cardByUid(S, o.uid), u = x && Pics.url(x); return `<button class="pop-pick${o === cur ? " on" : ""}" data-popsel="${esc(o.id)}" title="${esc(o.label)}">${u ? `<img src="${esc(u)}" alt="">` : `<span>${esc(x ? x.name : o.label)}</span>`}</button>`; }).join("");
  showPop(`<div class="pop-main">${popCard(c)}<div class="pop-body"><div class="pop-head"><span class="pop-tag k-${esc(String(tag).toLowerCase())}">${esc(tag)}</span><b>${esc(c ? c.name : m ? m[1] : "")}</b></div><p class="pop-text">${esc(text)}</p></div></div>
    <div class="pop-tray"><h3>${esc(p.prompt)}${list.length > 1 ? ` <small>${list.length} waiting</small>` : ""}</h3>${list.length > 1 ? `<div class="pop-list">${pics}</div>` : ""}
    <div class="pop-btns"><button class="go" data-opt="${esc(cur.id)}">Activate</button>${no ? `<button class="ghost" data-opt="${esc(no.id)}">Don't use</button>` : ""}${c ? `<button class="ghost pop-detail" data-detail="${c.uid}">Detail</button>` : ""}</div></div>`,
    "ab|" + p.options.map((o) => o.id).join(","), "ability");
  return true;
}
function renderPickBar(S, v) {
  ui.popShown = false;
  const r = renderAsk(S, v);
  if (!ui.popShown) hidePop();
  return r;
}
function renderAsk(S, v) {
  let bar = $("#pickbar"), row = $("#cardrow");
  const mode = choiceMode(S, v), p = S.pending;
  document.body.classList.toggle("field-pick", mode === "units");
  document.body.classList.toggle("hand-pick", mode === "hand");
  // Dear Days 2 lays the hand out large while you pick from it: mulligan, guard, the ride cost, hand choices
  const guarding = !mode && !!S.battle && v !== S.active && myMove() && !S.pending;
  document.body.classList.toggle("hand-big", S.winner === null && (mode === "hand" || guarding || (S.phase === "mulligan" && S.controller === v && !S.pending) || (ui.mode === "rideDiscard" && S.active === v)));
  if (!row) { row = document.createElement("div"); row.id = "cardrow"; row.className = "cardrow"; row.hidden = true; document.body.appendChild(row); }
  const ensureBar = () => { if (!bar) { bar = document.createElement("div"); bar.id = "pickbar"; bar.className = "pickbar"; document.body.appendChild(bar); } bar.hidden = false; row.hidden = true; };
  if (!mode && ui.confirmAsk && S.winner === null) { showPop(`<h2 class="pop-q">${esc(ui.confirmAsk.text)}</h2><div class="pop-btns"><button class="ghost" data-cfm="no">No</button><button class="go" data-cfm="yes">Yes</button></div>`, "cfm|" + ui.confirmAsk.text, "confirm"); return true; }
  // how many cards of each grade are in your hand (Dear Days 2 shows this while riding)
  const gradeCount = () => { const n = [0, 0, 0, 0, 0]; S.players[v].hand.forEach((c) => { if (c.type !== "order") n[Math.min(4, Math.max(0, +c.grade || 0))]++; }); return n.map((k, g) => `<span class="gcn"><b>G${g}${g === 4 ? "+" : ""}</b> ${k}</span>`).join(""); };
  if (!mode && S.phase === "ride" && S.active === v && myMove() && !S.pending && !ui.sel) {
    ensureBar();
    if (ui.mode === "rideDiscard") { setHTML(bar, `<span class="pb-q">Select the cost</span><small>Discard 1 card from your hand · 0/1</small>${Game.rideAlt(v) ? `<button class="go" data-act="rideAlt">Soul-Blast ${Game.rideAlt(v)} instead</button>` : ""}<button class="ghost" data-act="cancel">Cancel</button><span class="gcount">${gradeCount()}</span>`); }
    else { const next = Game.nextRide(v); setHTML(bar, `<span class="pb-q">Ride step</span><small>Choose a unit to ride on: from the ride deck, or a hand card onto your vanguard</small>${next ? `<button class="go" data-act="ride">Ride ${esc(next.name)}</button>` : ""}<button class="ghost" data-act="skipRide">End the Phase</button><span class="gcount">${gradeCount()}</span>`); }
    return true;
  }
  if (!mode && S.battle && v !== S.active && myMove() && !S.pending) { // guarding (Dear Days 2): pick, see the total, Guard; more rounds; No Guard / Done
    if (!bar) { bar = document.createElement("div"); bar.id = "pickbar"; bar.className = "pickbar"; document.body.appendChild(bar); }
    bar.hidden = false; row.hidden = true;
    const hand = S.players[v].hand, picks = [...(ui.gpick || [])].filter((u) => hand.some((c) => c.uid === u));
    ui.gpick = new Set(picks);
    const placed = S.battle.guards.length > 0;
    setHTML(bar, `<span class="pb-q">Select cards to use for guarding</span><small>${picks.length ? picks.length + " picked" : "Click cards in your hand"}</small>` +
      (picks.length ? `<button class="go" data-grd="go">Guard (${picks.length})</button>` : `<button class="${placed ? "go" : "ghost"}" data-grd="done">${placed ? "Done" : "No Guard"}</button>`));
    document.querySelectorAll("#hand [data-hand]").forEach((el) => { const c = hand.find((x) => String(x.uid) === el.dataset.hand); el.classList.toggle("can-choose", !!c && c.type !== "order"); el.classList.toggle("chosen", ui.gpick.has(+el.dataset.hand)); });
    return true;
  }
  if (!mode && ui.attacker && S.phase === "battle" && !S.battle && myMove()) { // attacking, step by step (Dear Days 2): booster, then target
    if (!bar) { bar = document.createElement("div"); bar.id = "pickbar"; bar.className = "pickbar"; document.body.appendChild(bar); }
    bar.hidden = false; row.hidden = true;
    const atk = Game.power(S.active, ui.attacker) + (ui.boost && Game.boosterFor(S.active, ui.attacker) ? Game.power(S.active, Game.boosterFor(S.active, ui.attacker)) : 0);
    setHTML(bar, ui.boostAsk
      ? `<span class="pb-q">Select a unit to boost with</span><small>Click the glowing unit behind it</small><button class="ghost" data-atk="noboost">No Boost</button><button class="ghost" data-atk="cancel">Cancel</button>`
      : `<span class="pb-q">Select an attack target</span><small>Attack ${atk.toLocaleString()}${ui.boost ? " (boosted)" : ""}</small><button class="ghost" data-atk="cancel">Cancel</button>`);
    return true;
  }
  if (!mode && ui.abAsk && ui.abAsk.entries.length) { // a glowing card with several things to do: pick one in a window
    const k = ui.abAsk.key, P = S.players[v];
    const c = k.startsWith("slot:") ? (P.slots[k.slice(5)] || {}).card : k.startsWith("uid:") ? cardByUid(S, +k.slice(4)) : null;
    showPop(`<div class="pop-main">${popCard(c)}<div class="pop-body"><div class="pop-head"><b>${esc(c ? c.name : "What do you want to do?")}</b></div>
      <div class="pop-choices">${ui.abAsk.entries.map((x, i) => `<button class="${x.main ? "go" : "ghost"}" data-abask="${i}">${esc(fullLabel(x.label))}</button>`).join("")}</div></div></div>
      <div class="pop-btns"><button class="ghost" data-abask="x">Cancel</button>${c ? `<button class="ghost pop-detail" data-detail="${c.uid}">Detail</button>` : ""}</div>`, "abask|" + k, "actions");
    return true;
  }
  if (!mode) { if (bar) bar.hidden = true; row.hidden = true; return false; }
  if (!bar) { bar = document.createElement("div"); bar.id = "pickbar"; bar.className = "pickbar"; document.body.appendChild(bar); }
  bar.hidden = false;
  const multi = !(p.min === 1 && p.max === 1);
  const how = { units: "Click a glowing circle", hand: "Click glowing cards in your hand", row: "Click a card", buttons: "" }[mode];
  // the cards the question is about glow on the table
  document.querySelectorAll(".asking[data-uid]").forEach((el) => el.classList.remove("asking"));
  for (const o of p.options) if (o.uid != null) document.querySelectorAll(`[data-uid="${o.uid}"]`).forEach((el) => el.classList.add("asking"));
  const okBtn = multi ? `<button class="go" data-pickok ${ui.pick.size < p.min ? "disabled" : ""}>Confirm${ui.pick.size ? " (" + ui.pick.size + ")" : ""}</button>` : "";
  const count = multi ? `${ui.pick.size} picked (${p.min === p.max ? p.max : p.min + "–" + p.max})` : "";
  if (mode === "buttons") { // a question with no cards to click: a window in the middle
    if (!multi && abilityPop(S, p)) return true;
    const yesNo = p.options.some((o) => o.label === "Yes");
    const opts = p.options.map((o) => `<button class="${ui.pick.has(String(o.id)) || (yesNo && o.label === "Yes") ? "go" : "ghost"}" data-opt="${esc(o.id)}">${esc(o.label)}</button>`).join("");
    const long = p.options.some((o) => String(o.label).length > 24);
    if (S.beat === "rpsShow") return true;
    showPop(`${rpsLine(S, v)}<h2 class="pop-q">${esc(p.prompt)}</h2>${count ? `<small>${count}</small>` : ""}<div class="pop-btns${long ? " stack" : ""}">${opts}${okBtn}</div>`, "q|" + p.prompt + "|" + p.options.map((o) => o.id).join(","), "choose");
    return true;
  }
  setHTML(bar, `<span class="pb-q">${esc(p.prompt)}</span>${how ? `<small>${how}${multi ? ` · ${count}` : ""}</small>` : ""}${okBtn}`);
  row.hidden = mode !== "row";
  if (mode === "row") setHTML(row, p.options.map((o) => `<button class="crc${ui.pick.has(String(o.id)) ? " chosen" : ""}" data-opt="${esc(o.id)}" title="${esc(o.label)}">${o.card ? cardHTML(o.card, {}, null, null, "") : `<span>${esc(o.label)}</span>`}</button>`).join(""));
  return true;
}
document.addEventListener("click", (e) => {
  if (e.target.closest("[data-pickok]")) { act(Promise.resolve(Game.answer([...ui.pick].map(parseId)))); ui.pick.clear(); }
});
function renderPending(S, v) {
  const p = S.pending;
  $("#choice").hidden = true; // every choice is made on the table (renderPickBar)
  if (!p || p.player !== v || S.judge) { ui.pick.clear(); renderPickBar(S, v); return; } // a manual effect is answered on the table (task bar)
  // a new prompt starts with nothing picked (picks never carry over from an earlier prompt)
  const key = p.prompt + "|" + p.options.map((o) => o.id).join(",");
  if (ui.pendingKey !== key) { ui.pendingKey = key; ui.pick.clear(); }
  if (renderPickBar(S, v)) return;
  $("#choice").hidden = false;
  $("#choicePrompt").textContent = p.prompt;
  setHTML($("#choiceOpts"), p.options.map((o) => `<button class="opt${ui.pick.has(String(o.id)) ? " picked" : ""}" data-opt="${esc(o.id)}">
    ${o.card ? cardHTML(o.card, {}, null, null, " mini") : ""}<span>${esc(o.label)}</span></button>`).join(""));
  const single = p.min === 1 && p.max === 1;
  $("#choiceOk").hidden = single;
  $("#choiceOk").textContent = `Confirm (${ui.pick.size}${p.min === p.max ? "/" + p.max : ", " + p.min + "–" + p.max})`;
}


// ---------- interaction ----------
let toastT;
function toast(m) {
  const t = $("#toast");
  t.textContent = m;
  t.hidden = false;
  clearTimeout(toastT);
  toastT = setTimeout(() => (t.hidden = true), 2600);
}
async function act(promise) {
  const res = await promise;
  // a click while a battle moment is still showing is refused by the engine; no toast for that
  if (res && !res.ok && !(Game.state() && Game.state().busy && /finish the current choice/i.test(res.msg || ""))) toast(res.msg);
  render();
}

function onSlot(side, key) {
  const S = Game.state(), v = view();
  const pickIds = myMove() ? fieldPickIds(S, v) : null;
  if (pickIds) { const id = `${side === "me" ? v : 1 - v}:${key}`; if (pickIds.has(id)) onOpt(id); return; }
  if (S.winner !== null || S.pending || !myMove()) return;
  if (S.battle) { if (v !== S.active && side === "me") act(Game.intercept(key)); return; }
  if (v !== S.active || side !== "me" && S.phase !== "battle") return;
  if (S.phase === "ride") {
    if (side === "me" && key === "vc" && ui.sel) { const id = ui.sel; ui.sel = null; act(Game.rideFromHand(id)); }
    return;
  }
  if (S.phase === "main") {
    if (ui.sel && ui.mode === "dress") { const id = ui.sel; ui.sel = null; ui.mode = null; return act(Game.overDress(id, key)); }
    if (ui.sel) { const id = ui.sel; ui.sel = null; return act(Game.call(id, key)); }
    if (ui.unitSel && ui.unitSel !== key && ui.unitSel !== "vc" && key !== "vc" && S.players[v].slots[ui.unitSel]) {
      const from = ui.unitSel; ui.unitSel = null; return act(Game.move(from, key));
    }
    ui.unitSel = ui.unitSel === key || !S.players[v].slots[key] ? null : key;
    return render();
  }
  if (S.phase === "battle") {
    if (side === "me") {
      if (ui.attacker && ui.boostAsk && key === Game.boosterFor(S.active, ui.attacker)) { ui.boost = true; ui.boostAsk = false; return render(); } // the booster
      if (Game.canAttack(key)) { ui.attacker = ui.attacker === key ? null : key; ui.boost = false; ui.boostAsk = !!(ui.attacker && Game.boosterFor(S.active, ui.attacker)); }
      else toast("That unit can't attack (front row, standing)");
      return render();
    }
    if (ui.attacker && ui.boostAsk) return; // pick the booster (or No Boost) first
    if (ui.attacker) { const a = ui.attacker; ui.attacker = null; act(Game.attack(a, ui.boost, key)); }
  }
}
function onHand(uid) {
  const S = Game.state(), v = view();
  if (choiceMode(S, v) === "hand") return onOpt(String(uid));
  if (S.winner !== null || S.pending || !myMove()) return;
  if (S.phase === "mulligan") { ui.mull.has(uid) ? ui.mull.delete(uid) : ui.mull.add(uid); return render(); }
  const card = S.players[v].hand.find((c) => c.uid === uid);
  if (S.battle && v !== S.active) {
    if (card.type === "order") { ui.sel = ui.sel === uid ? null : uid; return render(); }
    ui.gpick = ui.gpick || new Set(); // Dear Days 2: pick guardians, see the total, then Guard
    ui.gpick.has(uid) ? ui.gpick.delete(uid) : ui.gpick.add(uid);
    return render();
  }
  if (v !== S.active) return;
  if (ui.mode === "rideDiscard") { ui.mode = null; return act(Game.rideFromDeck(uid)); }
  ui.sel = ui.sel === uid ? null : uid;
  ui.unitSel = null;
  if (ui.mode === "dress") ui.mode = null; // a new selection cancels a pending overDress
  render();
}
function onAction(a, el) {
  switch (a) {
    case "mull": { const ids = [...ui.mull]; ui.mull = new Set(); return act(Game.mulligan(ids)); }
    case "rideAlt": ui.mode = null; return act(Game.rideFromDeck(null)); // pay Soul-Blast instead of discarding (your vanguard allows it)
    case "ride": if (Game.rideFree(Game.state().active)) return act(Game.rideFromDeck(null)); ui.mode = "rideDiscard"; ui.sel = null; return render(); // no discard this turn (an effect said so)
    case "skipRide": return act(Game.skipRide());
    case "cancel": ui.mode = null; ui.attacker = null; ui.boostAsk = false; return render();
    case "play": { const id = ui.sel; ui.sel = null; return act(Game.playOrder(id)); }
    case "actv": return act(Game.activate(ui.unitSel, /^\d+$/.test(el.dataset.i) ? +el.dataset.i : el.dataset.i, +(el.dataset.src || 0)));
    case "zact": return act(Game.activateZone(+el.dataset.uid, +el.dataset.i));
    case "ozact": return act(Game.activateOrderZone(+el.dataset.uid, +el.dataset.i));
    case "dress": ui.mode = ui.mode === "dress" ? null : "dress"; return render();
    case "xdress": { const id = ui.sel; ui.sel = null; ui.mode = null; return act(Game.xoverDress(id)); }
    case "egdraw": return act(Game.energyDraw());
    case "stride": return act(Game.stride());
    case "skipStride": return act(Game.skipStride());
    case "gguard": return act(Game.gGuard());
    case "battle": Object.assign(ui, { sel: null, unitSel: null, mode: null }); return askConfirm("End the Main Phase?", () => act(Game.toBattle()));
    case "boost": ui.boost = !ui.boost; return render();
    case "confirm": ui.sel = null; return act(Game.confirmGuard());
    case "end": Object.assign(ui, { sel: null, attacker: null, unitSel: null, mode: null, boostAsk: false }); return askConfirm(Game.state().phase === "battle" ? "End the Battle Phase?" : "End your turn?", () => act(Game.endTurn()));
    case "restart":
      if (ui.online) {
        if (ONLINE !== "host") return toast("The host starts the next game");
        Object.assign(ui, { sel: null, mode: null, attacker: null, unitSel: null, mull: new Set(), pick: new Set() });
        $("#win").hidden = true;
        Net.rematch();
        loadingTable("Shuffling decks…");
        return render();
      }
      if (ui.boss) { $("#win").hidden = true; return startBoss().catch((e) => toast(e.message)); }
      if (ui.bot) { $("#win").hidden = true; return startBot().catch((e) => toast(e.message)); }
      return Loader.go("lobby.html");
  }
}
function onOpt(id) {
  const p = Game.state().pending;
  if (!p || !p.options.some((o) => String(o.id) === String(id))) return; // only this prompt's options
  if (p.min === 1 && p.max === 1) { ui.pick.clear(); return act(Promise.resolve(Game.answer([parseId(id)]))); }
  ui.pick.has(id) ? ui.pick.delete(id) : ui.pick.size < p.max && ui.pick.add(id);
  render();
}
const parseId = (id) => (/^\d+$/.test(id) ? +id : id);
function showZone(z) {
  const [pi, zone] = z.split(":");
  const S = Game.state(), pl = S.players[+pi];
  const cards = zone === "gzone" ? [...(pl.gUp || []), ...(+pi === view() ? (pl.gDeck || []) : [])] : pl[zone];
  const label = zone === "orderZone" ? "order zone" : zone === "gzone" ? `G zone: ${(pl.gUp || []).length} face up${+pi === view() ? `, ${(pl.gDeck || []).length} face down` : ""}` : zone;
  $("#zoneTitle").textContent = `${pl.name}: ${label} (${cards.length})`;
  const canPlay = (c) => zone === "drop" && +pi === view() && c.playFromDrop && c.type === "order" && S.phase === "main" && S.active === +pi && !S.battle && myMove();
  $("#zoneCards").innerHTML = cards.map((c) => canPlay(c) ? `<div class="zplay">${cardHTML(c, {}, null, null, " mini")}<button class="go" data-playdrop="${c.uid}">Play</button></div>` : cardHTML(c, {}, null, null, " mini")).join("") || "<p class='muted'>Empty</p>";
  $("#zone").hidden = false;
}

document.addEventListener("click", (e) => {
  const t = e.target;
  const btn = t.closest("[data-act]"); if (btn) return onAction(btn.dataset.act, btn);
  const opt = t.closest("[data-opt]"); if (opt) return onOpt(opt.dataset.opt);
  const zb = t.closest("[data-zone]"); if (zb) return showZone(zb.dataset.zone);
  const hand = t.closest("[data-hand]"); if (hand) return onHand(+hand.dataset.hand);
  const slot = t.closest("[data-key]"); if (slot) return onSlot(slot.dataset.side, slot.dataset.key);
});
// ---------- card window: double-click (or right-click / long press, or C) a card to read it ----------
function openDetail(uid) {
  const S = Game.state(), c = seen.get(+uid) || (S && cardByUid(S, +uid));
  if (!c || typeof CardInfo === "undefined") return;
  const trig = c.trigger && TRIG[c.trigger] ? `<p class="ci-trig">${typeof TrigIcon !== "undefined" ? TrigIcon.mini(c.trigger) : TRIG[c.trigger].icon} <b>${TRIG[c.trigger].name}</b>: ${TRIG[c.trigger].desc}</p>` : "";
  const how = (c.abilities || []).length ? `<details class="ci-notes" ${c.text ? "" : "open"}><summary>How the game plays it (${c.abilities.length})</summary>${c.abilities.map((a) => `<p>${esc(describeAbility(a))}</p>`).join("")}</details>` : "";
  CardInfo.open({ ...c, image: Pics.url(c) || c.image }, { extra: trig + how });
}
const detailOpen = () => !!document.querySelector(".cinfo:not([hidden])");
const cardUnder = (t) => { const el = t && t.closest && t.closest("[data-uid]"); return el && !el.closest(".cinfo") && seen.has(+el.dataset.uid) ? +el.dataset.uid : null; };
let hoverUid = null, pressT = null, pressed = false;
document.addEventListener("mouseover", (e) => { hoverUid = cardUnder(e.target); });
// a second click on a card (double-click) reads it; the drop and the soul badge keep opening their lists
document.addEventListener("dblclick", (e) => {
  if (e.target.closest("[data-zone]")) return;
  const uid = cardUnder(e.target);
  if (uid !== null) { e.preventDefault(); openDetail(uid); }
});
document.addEventListener("contextmenu", (e) => {
  const uid = cardUnder(e.target);
  if (uid !== null) { e.preventDefault(); openDetail(uid); }
});
document.addEventListener("touchstart", (e) => {
  pressed = false;
  const uid = cardUnder(e.target);
  if (uid !== null) pressT = setTimeout(() => { pressT = null; pressed = true; openDetail(uid); }, 500);
}, { passive: true });
["touchend", "touchmove", "touchcancel"].forEach((ev) => document.addEventListener(ev, () => { clearTimeout(pressT); pressT = null; }, { passive: true }));
// the finger lifting after a long press must not also play the card
window.addEventListener("click", (e) => { if (pressed) { pressed = false; if (!e.target.closest(".cinfo")) { e.stopPropagation(); e.preventDefault(); } } }, true);
// buttons inside the windows: Detail, which waiting ability is shown, look at the field
document.addEventListener("click", (e) => {
  const d = e.target.closest("[data-detail]"), s = e.target.closest("[data-popsel]"), k = e.target.closest("[data-peek]");
  if (d) return openDetail(+d.dataset.detail);
  if (s) { ui.popSel = s.dataset.popsel; return render(); }
  if (k) { ui.peek = !ui.peek; return render(); }
});
window.addEventListener("resize", () => { if (Game.state()) scheduleRender(); });

// ---------- card steps done on the table (Manual blocks): task bar + card menu ----------
// Online it only works while a Manual effect is open (both players see what was done in the log).
// ---------- card steps the game can't do by itself: done on the table (no panel) ----------
// A bar at the top shows the card and its text with Done / Skip. Click any card (field, hand, drop, damage, order zone,
// or inside the Drop / Soul / Deck viewer): a small menu beside it moves it anywhere, changes power / critical,
// rests / stands it. Or click a card, then a circle or a zone on the mat (drop, deck, soul on the vanguard, damage, order zone, hand).
const DO = { uid: null };
const doingOn = (S) => !!(S && S.judge && S.winner === null);
const myStep = (S, v) => doingOn(S) && S.pending && S.pending.player === v && myMove();
// where a card is: { pi, zone } or { pi, key } on a circle
function cardAt(S, uid) {
  for (const pi of [0, 1]) {
    const p = S.players[pi];
    for (const z of ["hand", "deck", "drop", "soul", "damage", "bind", "removed", "orderZone", "automod", "gUp", "gDeck"]) if ((p[z] || []).some((c) => c.uid === uid)) return { pi, zone: z, card: p[z].find((c) => c.uid === uid) };
    for (const k of Game.unitsOf(pi)) if (p.slots[k] && p.slots[k].card.uid === uid) return { pi, key: k, card: p.slots[k].card };
  }
  return null;
}
async function doOp(op) { const r = await Game.judgeOp(op); if (r && !r.ok) toast(r.msg); render(); }
function renderDoing(S, v) {
  let bar = $("#taskbar"), menu = $("#domenu");
  if (!bar) { bar = document.createElement("div"); bar.id = "taskbar"; bar.className = "taskbar"; document.body.appendChild(bar); }
  if (!menu) { menu = document.createElement("div"); menu.id = "domenu"; menu.className = "domenu"; document.body.appendChild(menu); }
  const on = doingOn(S);
  document.body.classList.toggle("doing", on);
  if (!on) { bar.hidden = true; menu.hidden = true; DO.uid = null; document.querySelectorAll(".dsel").forEach((el) => el.classList.remove("dsel")); return; }
  const mine = myStep(S, v), by = S.players[S.judge.by];
  bar.hidden = false;
  setHTML(bar, `<div class="tb-text"><b>✋ ${esc(S.judge.name || "Card")}</b><span>${esc(S.judge.text)}</span></div>
    ${mine ? `<div class="tb-help">Do it on the table: click a card, then where it goes (or use the menu beside it).</div>
    <div class="tb-btns"><button class="go" data-opt="done">Done ✓</button><button data-opt="skip" class="ghost">Skip</button>
      <span class="tb-sep"></span><button data-dop="draw">Draw 1</button><button data-dop="shuffle">Shuffle deck</button><button data-dop="deck">Look at deck</button>
      ${S.players[S.judge.by].useEnergy ? `<button data-dop="energy" data-a="1">Energy +1</button><button data-dop="energy" data-a="-1">Energy −1</button>` : ""}</div>`
    : `<div class="tb-help">${esc(by.name)} is doing this card's text…</div>`}`);
  // the picked card and its menu
  document.querySelectorAll(".dsel").forEach((el) => { if (+el.dataset.uid !== DO.uid) el.classList.remove("dsel"); });
  const at = DO.uid !== null && mine ? cardAt(S, DO.uid) : null;
  if (!at) { DO.uid = null; menu.hidden = true; return; }
  const els = [...document.querySelectorAll(`.table [data-uid="${DO.uid}"], #zoneCards [data-uid="${DO.uid}"]`)];
  els.forEach((el) => el.classList.add("dsel"));
  const p = S.players[at.pi];
  const b = (attrs, label, cls = "") => `<button ${attrs} class="${cls}">${label}</button>`;
  const dests = [["hand", "Hand"], ["deckTop", "Deck top"], ["deckBottom", "Deck bottom"], ["drop", "Drop"], ["soul", "Soul"], ["damage", "Damage ↑"], ["damageDown", "Damage ↓"], ["bind", "Bind"], ["removed", "Remove"], ["orderZone", "Order zone"]]
    .filter(([d]) => d !== at.zone);
  const sl = at.key ? p.slots[at.key] : null;
  setHTML(menu, `<div class="dm-head"><b>${esc(at.card.name)}</b><small>${esc(S.players[at.pi].name)} · ${at.key ? at.key.toUpperCase() : at.zone}</small><button data-dop="cancel" class="ghost" title="Unpick">✕</button></div>
    ${sl ? `<div class="dm-row">${b(`data-dop="power" data-a="5000"`, "+5000")}${b(`data-dop="power" data-a="-5000"`, "−5000")}${b(`data-dop="crit" data-a="1"`, "★+1")}${b(`data-dop="crit" data-a="-1"`, "★−1")}${b(`data-dop="rest" data-a="${sl.rest ? 0 : 1}"`, sl.rest ? "Stand" : "Rest")}${at.key !== "vc" ? b(`data-dop="lock"`, sl.locked ? "Unlock" : "Lock") : ""}</div>` : ""}
    ${at.zone === "damage" ? `<div class="dm-row">${b(`data-dop="flip"`, at.card.down ? "Turn face up" : "Turn face down")}</div>` : ""}
    ${at.key !== "vc" ? `<div class="dm-row">${dests.map(([d, l]) => b(`data-dto="${d}"`, l)).join("")}</div>
    <div class="dm-row">${Game.rcOf(at.pi).filter((k) => k !== at.key).map((k) => b(`data-dto="${k}"`, "→ " + ({ fl: "front left", fr: "front right", bl: "back left", bc: "back center", br: "back right" }[k] || k) + (p.slots[k] ? " (replace)" : ""))).join("")}</div>` : `<p class="muted">The vanguard changes by riding.</p>`}`);
  menu.hidden = false;
  // beside the picked card (on screen), else at the top
  const r = (els.find((el) => el.getBoundingClientRect().width) || bar).getBoundingClientRect();
  const mw = menu.offsetWidth || 300, mh = menu.offsetHeight || 160;
  let x = r.right + 10, y = r.top;
  if (x + mw > innerWidth - 8) x = Math.max(8, r.left - mw - 10);
  if (y + mh > innerHeight - 8) y = Math.max(8, innerHeight - mh - 8);
  menu.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
}
// what a click on the mat means while doing a card's text
function doTarget(t, S, v) {
  const sideOf = (el) => (el.closest("#me") ? v : el.closest("#opp") ? 1 - v : null);
  const slot = t.closest(".slot");
  if (slot && !slot.querySelector(":scope > .card")) return { pi: sideOf(slot), to: slot.dataset.key }; // an open circle
  const zones = [[".mz.drop", "drop"], [".mz.deck", "deckTop"], [".soulb", "soul"], [".mz.damage", "damage"], [".mz.order", "orderZone"], [".plate", "hand"]];
  for (const [sel, to] of zones) { const z = t.closest(sel); if (z) return { pi: sideOf(z) ?? (z.closest(".mat.me") ? v : 1 - v), to }; }
  if (t.closest("#hand")) return { pi: v, to: "hand" };
  return null;
}
document.addEventListener("click", (e) => {
  const S = Game.state();
  if (!S || !document.body.classList.contains("doing")) return;
  const t = e.target, v = view();
  const btn = t.closest("[data-dop], [data-dto]");
  if (btn && (btn.closest("#domenu") || btn.closest("#taskbar"))) {
    e.stopPropagation(); e.preventDefault();
    if (!myStep(S, v)) return;
    const op = btn.dataset.dop, at = DO.uid !== null ? cardAt(S, DO.uid) : null, pi = at ? at.pi : S.judge.by;
    if (btn.dataset.dto) { const uid = DO.uid; DO.uid = null; return doOp({ op: "move", pi, uid, to: btn.dataset.dto }); }
    if (op === "cancel") { DO.uid = null; return render(); }
    if (op === "deck") return showZone(`${S.judge.by}:deck`);
    if (op === "draw" || op === "shuffle") return doOp({ op, pi: S.judge.by });
    if (op === "energy") return doOp({ op, pi: S.judge.by, amount: +btn.dataset.a });
    if (!at) return;
    if (op === "power" || op === "crit") return doOp({ op, pi, key: at.key, amount: +btn.dataset.a });
    if (op === "rest") return doOp({ op, pi, key: at.key, value: btn.dataset.a === "1" });
    if (op === "lock") return doOp({ op, pi, key: at.key });
    if (op === "flip") return doOp({ op, pi, uid: at.card.uid });
    return;
  }
  if (t.closest("#taskbar [data-opt]")) return; // Done / Skip: the usual answer handler
  if (!myStep(S, v) || t.closest("#domenu") || t.closest("#taskbar")) return;
  // a card picked first, then a place on the mat
  if (DO.uid !== null) {
    const dest = doTarget(t, S, v), at = cardAt(S, DO.uid);
    const hitCard = t.closest("[data-uid]");
    const sameCard = hitCard && +hitCard.dataset.uid === DO.uid;
    // another card you click is picked instead (only the picture that stands for a zone, like the drop's top card, counts as the zone)
    const otherCard = hitCard && !sameCard && !hitCard.closest(".mz, .plate");
    if (dest && at && !sameCard && !otherCard && dest.pi === at.pi && dest.to !== at.zone && dest.to !== at.key) { e.stopPropagation(); e.preventDefault(); const uid = DO.uid; DO.uid = null; return doOp({ op: "move", pi: at.pi, uid, to: dest.to }); }
  }
  const cardEl = t.closest(".table [data-uid], #zoneCards [data-uid]");
  if (cardEl && cardAt(S, +cardEl.dataset.uid)) {
    e.stopPropagation(); e.preventDefault();
    DO.uid = DO.uid === +cardEl.dataset.uid ? null : +cardEl.dataset.uid;
    if (cardEl.closest("#zoneCards")) $("#zone").hidden = true;
    return render();
  }
  // a zone box without a card picked: open it to pick a card inside (drop / soul / deck / bind…)
  const zb = t.closest("[data-zone]");
  if (zb) { e.stopPropagation(); e.preventDefault(); return showZone(zb.dataset.zone); }
}, true);

$("#soundBtn").textContent = Sound.muted() ? "🔇" : "🔊";
$("#soundBtn").addEventListener("click", () => { $("#soundBtn").textContent = Sound.toggle() ? "🔊" : "🔇"; });
$("#logBtn").addEventListener("click", () => { $("#logDrawer").hidden = !$("#logDrawer").hidden; render(); });
$("#logClose").addEventListener("click", () => ($("#logDrawer").hidden = true));
document.addEventListener("keydown", (e) => { if (e.key === "Escape") $("#logDrawer").hidden = true; });
$("#choiceOk").addEventListener("click", () => {
  act(Promise.resolve(Game.answer([...ui.pick].map(parseId))));
  ui.pick.clear();
});
$("#startBtn").addEventListener("click", startGame);
$("#winBtn").addEventListener("click", () => onAction("restart"));
$("#zoneClose").addEventListener("click", () => ($("#zone").hidden = true));
$("#zoneCards").addEventListener("click", (e) => { const b = e.target.closest("[data-playdrop]"); if (!b) return; $("#zone").hidden = true; act(Game.playOrder(+b.dataset.playdrop)); });
$("#netRetry").addEventListener("click", async () => {
  $("#netRetry").disabled = true;
  try { await Net.retryNow(); } catch (e) { toast(e.message); }
  setTimeout(() => ($("#netRetry").disabled = false), 1500);
});
$("#joinCode").addEventListener("input", (e) => (e.target.value = e.target.value.toUpperCase()));
// Host: every engine change goes to the guest too.
Game.setOnChange(() => { scheduleRender(); if (ui.online && ONLINE === "host") Net.pushState(); });
const TEST = new URLSearchParams(location.search).get("test"); // card id: open the test table for that card
// every match is online (host / join); the only local table is the editor's test table
if (!ONLINE && !TEST && !BOT && !BOSS) Loader.go("lobby.html");
else Loader.wait(TEST && !ONLINE ? startTest(TEST) : loadSetup());

// ---------- test table (editor → 🧪 Test this card) ----------
// A solo table: you (seat 0) with the test card ×4 in the deck (or in the G deck), plain filler cards, and a dummy opponent.
// The 🧪 panel puts the card in hand / on VC / on RC, fires any event on any circle, and fills zones. Card steps the game can't do are done on the table (click a card for its menu).
const testFiller = () => {
  const u = (g, extra = {}) => ({ id: "test-g" + g + (extra.trigger || ""), name: extra.trigger ? `Test ${TRIG[extra.trigger].name}` : `Test Unit G${g}`,
    grade: g, type: extra.trigger ? "trigger" : "unit", power: [5000, 8000, 10000, 13000][g], shield: g === 3 ? 0 : g === 0 ? 5000 : 5000 + (g === 1 ? 0 : 5000),
    crit: 1, trigger: null, nation: "Test", race: "", image: "", text: "", abilities: [], ...extra });
  return { u, trig: (t) => u(0, { trigger: t, shield: t === "heal" ? 15000 : 10000, power: 5000 }) };
};
function testDeck(card) {
  const { u, trig } = testFiller();
  const isG = card && card.type === "g";
  const main = [];
  if (card && !isG) for (let i = 0; i < 4; i++) main.push(card);
  const add = (c, n) => { for (let i = 0; i < n; i++) main.push(c); };
  add(trig("crit"), 8); add(trig("draw"), 4); add(trig("heal"), 4);
  add(u(1), 12); add(u(2), 11); add(u(3), 50);
  return { name: "Test deck", format: "standard", energy: true, ride: [u(0), u(1), u(2), u(3)], starter: null, main: main.slice(0, 50), g: isG ? [card, card, card] : [] };
}
async function startTest(id) {
  const card = (await DB.all("cards")).find((c) => c.id === id);
  if (!card) { toast("Test card not found. Save it in the editor first."); return Loader.go("editor.html"); }
  ui.test = { card };
  Game.newGame(["Tester", "Dummy"], [testDeck(card), testDeck(null)], { first: 0, extras: await DB.extras() });
  Object.assign(ui, { sel: null, mode: null, attacker: null, unitSel: null, mull: new Set(), pick: new Set() });
  await Game.mulligan([]);
  await Game.mulligan([]);
  $("#setup").hidden = true;
  $("#testBtn").hidden = false;
  $("#testBox").hidden = false;
  document.title = "Test: " + card.name;
  render();
}
const T = { key: "vc", event: "attack", zone: "soul" };
function renderTest(S) {
  if (!ui.test || $("#testBox").hidden || !S) return;
  const p = S.players[0], c = ui.test.card;
  const copies = ["hand", "deck", "drop", "soul", "damage", "bind", "gDeck", "gUp"].flatMap((z) => (p[z] || []).filter((x) => x.id === c.id).map((x) => ({ z, x })));
  const onField = Game.unitsOf(0).filter((k) => p.slots[k] && p.slots[k].card.id === c.id);
  const first = copies[0];
  const where = (z) => ({ hand: "hand", deck: "deck", drop: "drop", soul: "soul", damage: "damage", bind: "bind", gDeck: "G deck", gUp: "G zone" }[z]);
  const circles = Game.unitsOf(0).map((k) => `<option value="${k}" ${T.key === k ? "selected" : ""}>${k.toUpperCase()}${p.slots[k] ? " · " + esc(p.slots[k].card.name) : " (empty)"}</option>`).join("");
  setHTML($("#testBody"), `
    <p class="tt-card"><b>${esc(c.name)}</b><br><span class="muted">${copies.length} cop${copies.length === 1 ? "y" : "ies"} off the field${copies.length ? " (" + [...new Set(copies.map((y) => where(y.z)))].join(", ") + ")" : ""}${onField.length ? " · on " + onField.map((k) => k.toUpperCase()).join(", ") : ""}</span></p>
    <h4>Put the test card</h4>
    <div class="jrow">${first ? `<button data-t="hand" ${first.z === "hand" ? "disabled" : ""}>To hand</button><button data-t="ride">Ride it (VC)</button>
      <select id="ttCallKey">${Game.rcOf(0).map((k) => `<option value="${k}">${k.toUpperCase()}</option>`).join("")}</select><button data-t="call">Call to RC</button>` : '<span class="muted">No copy left off the field. Use the Judge panel to move one back.</span>'}</div>
    <h4>Fire an event</h4>
    <div class="jrow"><select id="ttKey">${circles}</select><select id="ttEvent">${Object.entries(SCHEMA.events).map(([k, v]) => `<option value="${k}" ${T.event === k ? "selected" : ""}>${esc(v)}</option>`).join("")}</select><button data-t="fire" class="go">Fire</button></div>
    <p class="muted small">Runs that circle's AUTO abilities for the event (as if it happened), then resolves them. Conditions and costs still apply.</p>
    <h4>Set up</h4>
    <div class="jrow">${[["damage", "+1 damage"], ["soul", "+1 soul"], ["drop", "+1 drop"], ["hand", "+1 hand"], ["bind", "+1 bind"]].map(([z, l]) => `<button data-t="fill" data-z="${z}">${l}</button>`).join("")}${p.gDeck.length ? '<button data-t="fill" data-z="gUp">+1 face-up G</button>' : ""}
      <button data-t="fill" data-z="damage" data-n="5">Damage to 5</button><button data-t="opp" data-z="damage">Opponent +1 damage</button><button data-t="energy">Energy +3</button></div>
    <h4>Phase</h4>
    <div class="jrow"><span class="muted">Now: turn ${S.turn}, ${esc(S.phase)}${S.active ? " (dummy's turn)" : ""}</span>${S.phase === "ride" ? '<button data-t="skipRide">Skip ride → main</button>' : ""}${S.phase === "main" && S.active === 0 ? '<button data-t="battle">To battle</button>' : ""}<button data-t="restart">Start over</button></div>
    <p class="muted small">Click any card on the table during a card step to move it or change its power. Turn 1 can't attack: end the turn twice to attack. Watch the log (☰) for ✦ ability lines.</p>`);
}
$("#testBody").addEventListener("change", (e) => { if (e.target.id === "ttKey") T.key = e.target.value; if (e.target.id === "ttEvent") T.event = e.target.value; });
$("#testBody").addEventListener("click", async (e) => {
  const b = e.target.closest("button[data-t]");
  if (!b || !ui.test) return;
  const S = Game.state(), p = S.players[0], c = ui.test.card;
  const copy = ["hand", "deck", "drop", "soul", "damage", "bind", "gDeck", "gUp"].flatMap((z) => (p[z] || []).filter((x) => x.id === c.id))[0];
  let r;
  switch (b.dataset.t) {
    case "hand": r = await Game.judgeOp({ op: "move", pi: 0, uid: copy.uid, to: "hand" }); break;
    case "ride": r = await Game.testOp({ op: "ride", uid: copy.uid }); break;
    case "call": r = await Game.testOp({ op: "call", uid: copy.uid, key: $("#ttCallKey").value }); break;
    case "fire": T.key = $("#ttKey").value; T.event = $("#ttEvent").value; r = await Game.testOp({ op: "fire", key: T.key, event: T.event }); break;
    case "fill": r = await Game.testOp({ op: "fill", zone: b.dataset.z, n: b.dataset.n ? Math.max(0, +b.dataset.n - p.damage.length) || 0 : 1 }); break;
    case "opp": r = await Game.testOp({ op: "fill", pi: 1, zone: "damage", n: 1 }); break;
    case "energy": for (let i = 0; i < 3; i++) Game.judgeOp({ op: "energy", pi: 0, amount: 1 }); break;
    case "skipRide": r = await Game.skipRide(); break;
    case "battle": r = await Game.toBattle(); break;
    case "restart": location.reload(); return;
  }
  if (r && !r.ok) toast(r.msg);
  render();
});
$("#testBtn").addEventListener("click", () => { $("#testBox").hidden = !$("#testBox").hidden; render(); });
$("#testClose").addEventListener("click", () => { $("#testBox").hidden = true; });

// ---------- fight menu, keyboard play, playable markers (2026-11-29, docs/research/dd2-battle-deep.md) ----------
if (typeof Cutscene !== "undefined" && Cutscene.setPrefs) Cutscene.setPrefs(PREF);
// a yes / no question in the question bar, unless the player switched confirmations off in the fight menu
function askConfirm(text, run) {
  if (!PREF.confirm) { run(); return; }
  ui.confirmAsk = { text, run };
  render();
}
// hand cards you can play right now (main phase: units up to your vanguard's grade, orders) carry a marker
function markPlayable(S, v) {
  const on = S.phase === "main" && S.active === v && !S.pending && !S.battle && S.winner === null && myMove();
  const vc = S.players[v].slots.vc, vg = vc ? +vc.card.grade || 0 : -1;
  document.querySelectorAll("#hand [data-hand]").forEach((el) => {
    const c = on && S.players[v].hand.find((x) => String(x.uid) === el.dataset.hand);
    el.classList.toggle("can-play", !!(c && ((c.type === "order") || (c.type !== "g" && (+c.grade || 0) <= vg))));
  });
}
// trigger information (fight menu): for you, each trigger type out of the deck (not in deck or hand) / in the deck list;
// for the opponent, the ones seen in open zones / "?"
const TRIG_ORDER = ["crit", "draw", "front", "heal", "over", "stand"];
function zoneCards(S, pi, open) {
  const p = S.players[pi], out = [];
  const zones = open ? ["drop", "damage", "soul", "bind", "removed", "orderZone", "gUp"] : ["deck", "hand", "drop", "damage", "soul", "bind", "removed", "orderZone", "gUp", "ride"];
  for (const z of zones) out.push(...(p[z] || []));
  for (const s of Object.values(p.slots)) if (s && s.card) out.push(s.card, ...(s.heart ? [s.heart] : []), ...(s.mate ? [s.mate] : []), ...(s.under || []));
  if (S.battle && pi === 1 - S.active) out.push(...S.battle.guards);
  if (S.checking && S.checking.pi === pi) out.push(S.checking.card);
  return out.filter((c) => c && !c.hidden);
}
function trigInfo(S, pi, own) {
  const all = zoneCards(S, pi, !own), hidden = own ? new Set([...S.players[pi].deck, ...S.players[pi].hand]) : null;
  const row = {};
  for (const t of [...TRIG_ORDER, "sent"]) {
    const is = (c) => (t === "sent" ? !!c.sentinel : c.trigger === t);
    const total = all.filter(is).length, out = own ? all.filter((c) => is(c) && !hidden.has(c)).length : total;
    row[t] = own ? (total ? `${out}/${total}` : "0/0") : `${out}/?`;
  }
  return row;
}
function renderFightMenu() {
  const S = Game.state(), box = $("#fightMenu");
  if (!S || !box) return;
  const v = view(), me = trigInfo(S, v, true), op = trigInfo(S, 1 - v, false);
  const head = [...TRIG_ORDER, "sent"].map((t) => `<th title="${t === "sent" ? "Sentinels" : esc(TRIG[t].name)}">${t === "sent" ? "◆" : typeof TrigIcon !== "undefined" ? TrigIcon.mini(t) : TRIG[t].icon}</th>`).join("");
  const cells = (r) => [...TRIG_ORDER, "sent"].map((t) => `<td>${esc(r[t])}</td>`).join("");
  const canFinal = S.winner === null && S.active === v && !["mulligan", "rps"].includes(S.phase) && !(S.finalTurn && S.finalTurn.turn === S.turn) && !ui.test;
  const tog = (k, label, sub) => `<label class="fm-tog"><input type="checkbox" data-pref="${k}" ${PREF[k] ? "checked" : ""}><span><b>${label}</b><small>${sub}</small></span></label>`;
  setHTML(box, `<div class="drawer-head"><b>Fight menu</b><button class="hud-btn" data-fm="close" aria-label="Close">✕</button></div>
    <h4>Trigger information</h4>
    <table class="fm-trig"><tr><th></th>${head}</tr><tr><th>You</th>${cells(me)}</tr><tr><th>${esc(S.players[1 - v].name)}</th>${cells(op)}</tr></table>
    <p class="muted fm-note">You: out of the deck / in your deck list. Opponent: seen so far.</p>
    <h4>Options</h4>
    ${tog("cut", "Cut-ins", "Ride, persona, stride, skill and dress scenes")}
    ${tog("fx", "Effects", "Attack paths, bursts, flashes, card movement")}
    ${tog("confirm", "Confirmations", "End the phase? · Take the attack?")}
    <label class="fm-tog"><input type="checkbox" data-sound ${Sound.muted && !Sound.muted() ? "checked" : ""}><span><b>Sound</b><small>Game sounds</small></span></label>
    <h4>Fight</h4>
    <div class="fm-acts"><button class="go" data-fm="final" ${canFinal ? "" : "disabled"}>🔥 Declare the Final Turn</button><button class="danger" data-fm="concede" ${S.winner === null ? "" : "disabled"}>🏳 Concede</button></div>
    <h4>Keys</h4>
    <p class="muted fm-note"><kbd>Z</kbd> / <kbd>Enter</kbd> the main button · <kbd>X</kbd> cancel, No, end the phase · <kbd>S</kbd> your soul · <kbd>B</kbd> this menu · right-click a card to pin it</p>`);
}
function toggleFightMenu(open) {
  const box = $("#fightMenu");
  box.hidden = open === undefined ? !box.hidden : !open;
  if (!box.hidden) renderFightMenu();
}
$("#menuBtn").addEventListener("click", () => toggleFightMenu());
$("#fightMenu").addEventListener("change", (e) => {
  const k = e.target.dataset.pref;
  if (k) { PREF[k] = e.target.checked; savePref(); render(); return; }
  if (e.target.hasAttribute("data-sound")) { $("#soundBtn").click(); renderFightMenu(); }
});
$("#fightMenu").addEventListener("click", async (e) => {
  const b = e.target.closest("[data-fm]");
  if (!b || b.disabled) return;
  if (b.dataset.fm === "close") return toggleFightMenu(false);
  if (b.dataset.fm === "final") { toggleFightMenu(false); const r = await Game.finalTurn(view()); if (r && !r.ok) toast(r.msg); return; }
  if (b.dataset.fm === "concede") {
    if (!window.confirm("Concede this fight? Your opponent wins.")) return;
    toggleFightMenu(false);
    const r = await Game.concede(view());
    if (r && !r.ok) toast(r.msg);
  }
});
// keyboard play (Dear Days 2 can be played from the keyboard): Z / Enter = the main button, X = cancel / No / end the
// phase, S = your soul, B = the fight menu. The strip at the bottom says what Z and X do right now (mouse computers only).
function keyTarget(kind) {
  const vis = (el) => el && !el.disabled && el.offsetParent !== null;
  const pop = $("#popup");
  if (pop && !pop.hidden) { // a window is open: its buttons are the keys' targets
    const btns = [...pop.querySelectorAll("button:not(.pop-peek):not(.pop-detail):not(.pop-pick)")].filter(vis);
    if (kind === "primary") return btns.find((b) => b.classList.contains("go")) || null;
    // X only ever says no: it never picks one of several equal answers (rock / paper / scissors)
    return btns.find((b) => b.dataset.cfm === "no" || b.dataset.abask === "x" || b.textContent === "No" || b.textContent === "Don't use") || null;
  }
  const bar = $("#pickbar"), inBar = bar && !bar.hidden ? [...bar.querySelectorAll("button")].filter(vis) : [];
  if (kind === "primary") return inBar.find((b) => b.classList.contains("go")) || [...document.querySelectorAll("[data-pickok]")].find(vis) || [...document.querySelectorAll("#actions button.go")].find(vis) || null;
  return inBar.find((b) => b.classList.contains("ghost")) || [...document.querySelectorAll("#actions button.ghost")].find(vis) || null;
}
function renderKeyHints() {
  const box = $("#keyHints");
  if (!box) return;
  const fine = !(window.matchMedia && !matchMedia("(pointer: fine)").matches);
  box.hidden = !fine;
  if (!fine) return;
  const lab = (b) => { if (b.dataset.abask !== undefined && b.dataset.abask !== "x") return "Use"; const t = (b.querySelector("b") || b).textContent.replace(/\s+/g, " ").trim(); return t.length > 22 ? t.slice(0, 21) + "…" : t; };
  const p = keyTarget("primary"), x = keyTarget("secondary");
  setHTML(box, `${p ? `<span><kbd>Z</kbd>${esc(lab(p))}</span>` : ""}${x ? `<span><kbd>X</kbd>${esc(lab(x))}</span>` : ""}<span><kbd>C</kbd>Card</span><span><kbd>S</kbd>Soul</span><span><kbd>B</kbd>Menu</span>`);
}
document.addEventListener("keydown", (e) => {
  if (e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
  const t = e.target;
  if (t && (/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.isContentEditable)) return;
  if ($("#setup") && !$("#setup").hidden) return;
  const k = e.key.toLowerCase();
  if (detailOpen()) { if (k === "x" || k === "backspace" || k === "c") { e.preventDefault(); CardInfo.close(); } return; }
  if (k === "c" && hoverUid !== null) { e.preventDefault(); openDetail(hoverUid); return; }
  if ((k === "enter" || k === " ") && t && t.tagName === "BUTTON") return; // the focused button handles it
  if (k === "z" || k === "enter") { const b = keyTarget("primary"); if (b) { e.preventDefault(); b.click(); } }
  else if (k === "x" || k === "backspace") { const b = keyTarget("secondary"); if (b) { e.preventDefault(); b.click(); } }
  else if (k === "b") { e.preventDefault(); toggleFightMenu(); }
  else if (k === "s") { const sb = document.querySelector("#me .soulb"); if (sb) sb.click(); }
});
