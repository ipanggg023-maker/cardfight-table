// Admin page: players (roles, coins, cards, bans, names), match history, packs opened, admin log.
// Every change goes through admin_* functions on the server, which check the admin role again
// (supabase/001_accounts.sql, 003_store.sql, 005_admin.sql) and write to admin_log.
const $ = (s) => document.querySelector(s);
const fmt = (n) => (+n || 0).toLocaleString("en-US");
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]);
const A = { users: [], byId: {}, cards: {}, boxes: {}, sel: null, owned: null, cardQ: "", loaded: {} };
const me = Auth.get();
let toastT;
function toast(m, bad) {
  const t = $("#toast");
  t.textContent = m;
  t.classList.toggle("bad", !!bad);
  t.hidden = false;
  clearTimeout(toastT);
  toastT = setTimeout(() => (t.hidden = true), 2600);
}
const fail = (e) => toast((e && e.message) || String(e), true);
const when = (t) => (t ? new Date(t).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" }) : "—");
const nameOf = (id) => (A.byId[id] ? A.byId[id].name : id ? "(deleted account)" : "—");
const cardName = (id) => (A.cards[id] ? A.cards[id].name : id);
const who = (id) => { const u = A.byId[id]; return `<span class="who-mini"><i style="background:${esc(u ? u.color : "#5d7598")}"></i>${esc(nameOf(id))}</span>`; };

// ---------- loading ----------
async function loadUsers() {
  A.users = await Cloud.rpc("admin_users");
  try {
    const cl = await Cloud.client();
    const { data, error } = await cl.from("profiles").select("id, cp");
    A.noCp = !!error;
    const cp = Object.fromEntries((data || []).map((r) => [r.id, r.cp]));
    A.users.forEach((u) => (u.cp = cp[u.id] || 0));
  } catch { A.noCp = true; }
  A.byId = Object.fromEntries(A.users.map((u) => [u.id, u]));
}
async function rows(table, order, limit = 200) {
  const cl = await Cloud.client();
  const { data, error } = await cl.from(table).select("*").order(order, { ascending: false }).limit(limit);
  if (error) throw error;
  return data;
}

// ---------- tabs ----------
document.querySelectorAll("[data-atab]").forEach((b) => b.addEventListener("click", () => showTab(b.dataset.atab)));
function showTab(t) {
  document.querySelectorAll("[data-atab]").forEach((x) => x.classList.toggle("on", x.dataset.atab === t));
  document.querySelectorAll(".atab").forEach((s) => (s.hidden = s.id !== "a-" + t));
  ({ players: renderPlayers, matches: renderMatches, packs: renderPacks, log: renderLog, bosses: renderBosses, cp: renderCp })[t]();
}

// ---------- players ----------
function renderPlayers() {
  const q = $("#pQ").value.trim().toLowerCase(), role = $("#pRole").value;
  const list = A.users.filter((u) => (!q || u.name.toLowerCase().includes(q) || (u.email || "").toLowerCase().includes(q))
    && (!role || (role === "banned" ? u.banned : u.role === role && !u.banned)));
  $("#pCount").textContent = `${A.users.length} accounts · ${A.users.filter((u) => u.role === "admin").length} admins · ${A.users.filter((u) => u.banned).length} banned`;
  $("#pTable").innerHTML = `<thead><tr><th>Player</th><th>Email</th><th>Role</th><th class="num">Coins</th>${A.noCp ? "" : '<th class="num">CP</th>'}<th class="num">Cards</th><th class="num">Matches</th><th class="num">Packs</th><th>Joined</th><th>Last sign-in</th></tr></thead>
    <tbody>${list.map((u) => `<tr data-uid="${u.id}" class="${A.sel === u.id ? "on" : ""}${u.banned ? " banned" : ""}">
      <td>${who(u.id)}${u.id === me.id ? ' <small class="muted">(you)</small>' : ""}</td>
      <td class="muted">${esc(u.email)}</td>
      <td><span class="role r-${u.banned ? "banned" : u.role}">${u.banned ? "Banned" : u.role === "admin" ? "Admin" : "Player"}</span></td>
      <td class="num">${u.coins.toLocaleString()} coins</td>${A.noCp ? "" : `<td class="num cpc">${(u.cp || 0).toLocaleString()}</td>`}
      <td class="num">${u.cards} <small class="muted">(${u.copies})</small></td>
      <td class="num">${u.matches}</td><td class="num">${u.packs}</td>
      <td class="muted">${when(u.created_at)}</td><td class="muted">${when(u.last_sign_in_at)}</td></tr>`).join("")
    || `<tr><td colspan="9" class="muted">No players match.</td></tr>`}</tbody>`;
  renderDetail();
}
$("#pTable").addEventListener("click", (e) => {
  const tr = e.target.closest("[data-uid]");
  if (!tr) return;
  A.sel = tr.dataset.uid;
  A.owned = null;
  renderPlayers();
  loadOwned(A.sel);
});
let pQT;
$("#pQ").addEventListener("input", () => { clearTimeout(pQT); pQT = setTimeout(renderPlayers, 150); });
$("#pRole").addEventListener("change", renderPlayers);
$("#pReload").addEventListener("click", async () => { try { await loadUsers(); renderPlayers(); toast("Reloaded"); } catch (e) { fail(e); } });

async function loadOwned(uid) {
  try {
    const cl = await Cloud.client();
    const out = [];
    for (let from = 0; ; from += 1000) {
      const { data, error } = await cl.from("collection").select("card_id, count").eq("owner", uid).gt("count", 0).range(from, from + 999);
      if (error) throw error;
      out.push(...data);
      if (data.length < 1000) break;
    }
    if (A.sel !== uid) return;
    A.owned = out.sort((a, b) => cardName(a.card_id).localeCompare(cardName(b.card_id)));
    renderDetail();
  } catch (e) { fail(e); }
}
function renderDetail() {
  const u = A.byId[A.sel], box = $("#pDetail");
  if (!u) { box.innerHTML = `<p class="muted">Click a player to manage them.</p>`; return; }
  const self = u.id === me.id;
  const found = A.cardQ.trim() ? Object.values(A.cards).filter((c) => c.name.toLowerCase().includes(A.cardQ.trim().toLowerCase())).slice(0, 30) : [];
  box.innerHTML = `
    <div class="ad-head">${who(u.id)}<span class="role r-${u.banned ? "banned" : u.role}">${u.banned ? "Banned" : u.role === "admin" ? "Admin" : "Player"}</span></div>
    <p class="muted ad-sub">${esc(u.email)} · joined ${when(u.created_at)}</p>
    <h3>Name</h3>
    <div class="give-row"><input id="adName" value="${esc(u.name)}" maxlength="20"><button data-do="rename">Rename</button></div>
    <h3>Coins: ${u.coins.toLocaleString()} coins</h3>
    <div class="give-row"><input type="number" id="adCoins" value="500" step="100"><button data-do="coins" data-sign="1">Give</button><button data-do="coins" data-sign="-1">Take</button></div>
    ${A.noCp ? "" : `<h3>CP: ${(u.cp || 0).toLocaleString()}</h3>
    <div class="give-row"><input type="number" id="adCp" value="100" step="10" min="0"><button data-do="cp" data-sign="1">Give CP</button><button data-do="cp" data-sign="-1">Take CP</button></div>`}
    <h3>Role</h3>
    <div class="give-row">${u.role === "admin"
      ? `<button data-do="role" data-role="player" ${self ? "disabled title=\"You can't remove your own admin role\"" : ""}>Make player</button>`
      : `<button data-do="role" data-role="admin">Make admin</button><span class="muted">Admins can change every card, box and player.</span>`}</div>
    <h3>Ban</h3>
    <div class="give-row">${self ? `<span class="muted">You can't ban yourself.</span>` : u.banned
      ? `<button data-do="ban" data-v="0">Unban</button>`
      : `<button data-do="ban" data-v="1" class="danger">Ban</button><span class="muted">Banned players are signed out and can't sign in, open packs or earn coins.</span>`}</div>
    <h3>Give a card</h3>
    <div class="give-row"><input id="adCardQ" placeholder="Search the library" value="${esc(A.cardQ)}" autocomplete="off"><input type="number" id="adCardN" value="1" min="1" max="99"></div>
    <div class="ad-found">${found.map((c) => `<button data-give="${esc(c.id)}">+ ${esc(c.name)}</button>`).join("") || (A.cardQ ? `<span class="muted">No cards found.</span>` : "")}</div>
    <h3>Collection ${A.owned ? `(${A.owned.length} cards, ${A.owned.reduce((a, r) => a + r.count, 0)} copies)` : ""}</h3>
    <div class="ad-owned">${A.owned === null ? `<span class="muted">Loading…</span>` : A.owned.map((r) => `<div><span>${esc(cardName(r.card_id))}</span><b>×${r.count}</b><button data-take="${esc(r.card_id)}" title="Take one copy">−1</button></div>`).join("") || `<span class="muted">No cards.</span>`}</div>`;
}
let adQT;
$("#pDetail").addEventListener("input", (e) => {
  if (e.target.id !== "adCardQ") return;
  A.cardQ = e.target.value;
  clearTimeout(adQT);
  adQT = setTimeout(() => { renderDetail(); const i = $("#adCardQ"); i.focus(); i.setSelectionRange(i.value.length, i.value.length); }, 200);
});
$("#pDetail").addEventListener("click", async (e) => {
  const b = e.target.closest("button");
  const u = A.byId[A.sel];
  if (!b || !u || b.disabled) return;
  try {
    if (b.dataset.do === "rename") {
      await Cloud.rpc("admin_rename", { target: u.id, new_name: $("#adName").value });
      toast("Renamed");
    } else if (b.dataset.do === "coins") {
      const n = Math.abs(+$("#adCoins").value | 0) * +b.dataset.sign;
      if (!n) return;
      await Cloud.rpc("admin_add_coins", { target: u.id, amount: n });
      toast(`${n > 0 ? "Gave" : "Took"} ${Math.abs(n).toLocaleString()} coins`);
    } else if (b.dataset.do === "cp") {
      const n = Math.abs(+$("#adCp").value | 0) * +b.dataset.sign;
      if (!n) return;
      const left = await Cloud.rpc("admin_add_cp", { target: u.id, amount: n });
      toast(`${n > 0 ? "Gave" : "Took"} ${Math.abs(n).toLocaleString()} CP · now ${(+left || 0).toLocaleString()}`);
    } else if (b.dataset.do === "role") {
      if (b.dataset.role === "admin" && !window.confirm(`Make ${u.name} an admin? They will be able to change every card, box and player.`)) return;
      await Cloud.rpc("admin_set_role", { target: u.id, new_role: b.dataset.role });
      toast(b.dataset.role === "admin" ? `${u.name} is now an admin` : `${u.name} is now a player`);
    } else if (b.dataset.do === "ban") {
      if (b.dataset.v === "1" && !window.confirm(`Ban ${u.name}?`)) return;
      await Cloud.rpc("admin_set_banned", { target: u.id, value: b.dataset.v === "1" });
      toast(b.dataset.v === "1" ? `${u.name} is banned` : `${u.name} is unbanned`);
    } else if (b.dataset.give || b.dataset.take) {
      const n = b.dataset.give ? Math.max(1, +$("#adCardN").value | 0) : -1;
      const id = b.dataset.give || b.dataset.take;
      await Cloud.rpc("admin_give_card", { target: u.id, card: id, amount: n });
      toast(n > 0 ? `Gave ${n} × ${cardName(id)}` : `Took 1 × ${cardName(id)}`);
      await loadOwned(u.id);
    } else return;
    await loadUsers();
    A.loaded.log = false;
    renderPlayers();
  } catch (err) { fail(err); }
});

// ---------- matches ----------
const STATUS = { waiting: "Waiting for a report", paid: "Paid", mismatch: "Results didn't match", short: "Too short" };
async function renderMatches() {
  if (!A.loaded.matches) {
    $("#mTable").innerHTML = `<tbody><tr><td class="muted">Loading…</td></tr></tbody>`;
    try { A.matches = await rows("matches", "created_at"); A.loaded.matches = true; } catch (e) { return fail(e); }
  }
  const rep = (r) => (r ? `${r.winner ? esc(nameOf(r.winner)) : "draw"} · ${r.turns} turns` : `<span class="muted">no report</span>`);
  $("#mTable").innerHTML = `<thead><tr><th>Started</th><th>Players</th><th>Winner</th><th>Status</th><th class="num">Coins</th><th>Reports</th></tr></thead>
    <tbody>${A.matches.map((m) => `<tr>
      <td class="muted">${when(m.created_at)}</td>
      <td>${who(m.p1)} vs ${who(m.p2)}</td>
      <td>${m.status === "paid" || m.status === "short" ? (m.winner ? who(m.winner) : "Draw") : "—"}</td>
      <td><span class="st st-${m.status}">${STATUS[m.status] || m.status}</span></td>
      <td class="num">${m.status === "paid" ? `${esc(nameOf(m.p1))} +${m.coins1}<br>${esc(nameOf(m.p2))} +${m.coins2}` : "—"}</td>
      <td class="muted small">${esc(nameOf(m.p1))}: ${rep(m.report1)}<br>${esc(nameOf(m.p2))}: ${rep(m.report2)}</td></tr>`).join("")
    || `<tr><td colspan="6" class="muted">No online matches yet.</td></tr>`}</tbody>`;
}

// ---------- boss events (supabase/008_bosses.sql) ----------
const B = { list: null, sel: null, wins: [], decks: [], noTable: false };
const toLocal = (iso) => { const d = new Date(iso); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 16); };
const bossOpen = (b) => b.active && Date.now() >= Date.parse(b.starts_at) && Date.now() <= Date.parse(b.ends_at);
async function renderBosses() {
  if (!B.list) {
    $("#bTable").innerHTML = `<tbody><tr><td class="muted">Loading…</td></tr></tbody>`;
    try {
      const cl = await Cloud.client();
      const { data, error } = await cl.from("bosses").select("*").order("starts_at", { ascending: false });
      if (error) throw error;
      B.list = data;
      const w = await cl.from("boss_wins").select("*").order("at", { ascending: false }).limit(1000);
      B.wins = w.error ? [] : w.data;
      B.decks = await DB.all("decks");
    } catch (e) {
      B.noTable = true;
      $("#bTable").innerHTML = `<tbody><tr><td class="muted">Run <b>supabase/008_bosses.sql</b> in the Supabase SQL editor first. (${esc(e.message || e)})</td></tr></tbody>`;
      $("#bNew").hidden = true;
      return;
    }
  }
  const wins = (id) => B.wins.filter((w) => w.boss_id === id).length;
  $("#bTable").innerHTML = `<thead><tr><th>Boss</th><th>Open</th><th>Dates</th><th class="num">Reward</th><th class="num">Beaten</th></tr></thead>
    <tbody>${B.list.map((b) => `<tr data-boss="${b.id}" class="${B.sel && B.sel.id === b.id ? "on" : ""}" style="cursor:pointer">
      <td><b>${esc(b.name)}</b><br><span class="muted small">${esc(b.blurb || "")}</span></td>
      <td>${bossOpen(b) ? '<span class="st st-paid">open</span>' : b.active ? '<span class="st">scheduled / ended</span>' : '<span class="st st-mismatch">off</span>'}</td>
      <td class="muted small">${when(b.starts_at)}<br>→ ${when(b.ends_at)}</td>
      <td class="num">${fmt(b.reward)}</td><td class="num">${wins(b.id)}</td></tr>`).join("") || `<tr><td colspan="5" class="muted">No bosses yet.</td></tr>`}</tbody>`;
  renderBossForm();
}
function renderBossForm() {
  const box = $("#bDetail"), b = B.sel;
  if (!b) { box.innerHTML = `<p class="muted">Pick a boss, or make a new one.</p>`; return; }
  const adv = b.adv || {};
  const deckOpts = B.decks.map((d) => `<option value="${esc(d.id)}">${esc(d.name)}</option>`).join("");
  const winners = B.wins.filter((w) => w.boss_id === b.id);
  box.innerHTML = `<h3 style="margin-top:0">${b.id ? "Edit boss" : "New boss"}</h3>
    <label>Name <input id="bName" maxlength="60" value="${esc(b.name || "")}"></label>
    <label>One line <input id="bBlurb" maxlength="140" value="${esc(b.blurb || "")}"></label>
    <label>Boss deck <select id="bDeck"><option value="">${b.deck ? "Keep: " + esc(b.deck.name || "saved deck") : "Pick one of your decks"}</option>${deckOpts}</select></label>
    <label>Bot level <select id="bLevel"><option value="normal">Hard</option><option value="easy" ${b.level === "easy" ? "selected" : ""}>Easy</option></select></label>
    <fieldset><legend>Advantages</legend>
      <label class="chk"><input type="checkbox" id="bA7" ${adv.maxDamage > 6 ? "checked" : ""}> Loses at 7 damage</label>
      <label class="chk"><input type="checkbox" id="bA1" ${adv.extraDraw ? "checked" : ""}> +1 card at the start</label>
      <label class="chk"><input type="checkbox" id="bAP" ${adv.vcPower ? "checked" : ""}> Vanguard +5000 on your turn</label>
    </fieldset>
    <label>Reward (coins) <input id="bReward" type="number" min="0" max="100000" value="${+b.reward || 0}"></label>
    <label>Starts <input id="bStart" type="datetime-local" value="${toLocal(b.starts_at || new Date().toISOString())}"></label>
    <label>Ends <input id="bEnd" type="datetime-local" value="${toLocal(b.ends_at || new Date(Date.now() + 7 * 864e5).toISOString())}"></label>
    <label class="chk"><input type="checkbox" id="bActive" ${b.active !== false ? "checked" : ""}> Active</label>
    <div class="row" style="display:flex;gap:8px;flex-wrap:wrap;margin-top:8px"><button id="bSave" class="go">Save</button><button id="bTry">Try this boss</button>${b.id ? '<button id="bDel">Delete</button>' : ""}</div>
    ${b.id ? `<h4>Beaten by (${winners.length})</h4>${winners.map((w) => `<p class="small">${who(w.owner)} · ${when(w.at)} · ${w.turns} turns · +${fmt(w.coins)}</p>`).join("") || '<p class="muted small">Nobody yet.</p>'}` : ""}`;
}
// the form as a row (the chosen deck is copied in, because decks are private to their owner)
function bossFromForm() {
  const b = B.sel, id = $("#bDeck").value, d = id && B.decks.find((x) => x.id === id);
  const deck = d ? { name: d.name, format: d.format, energy: !!d.energy, ride: d.ride || [], main: d.main || [], g: d.g || [], starter: d.starter || null, gUnlock: !!d.gUnlock } : b.deck;
  const adv = {};
  if ($("#bA7").checked) adv.maxDamage = 7;
  if ($("#bA1").checked) adv.extraDraw = 1;
  if ($("#bAP").checked) adv.vcPower = 5000;
  return { name: $("#bName").value.trim(), blurb: $("#bBlurb").value.trim(), deck, level: $("#bLevel").value, adv, reward: Math.max(0, +$("#bReward").value || 0),
    starts_at: new Date($("#bStart").value).toISOString(), ends_at: new Date($("#bEnd").value).toISOString(), active: $("#bActive").checked };
}
document.addEventListener("click", async (e) => {
  const tr = e.target.closest("[data-boss]");
  if (tr) { B.sel = B.list.find((b) => String(b.id) === tr.dataset.boss) || null; return renderBosses(); }
  if (e.target.id === "bNew") { B.sel = { name: "", blurb: "", level: "normal", adv: { maxDamage: 7 }, reward: 50, active: true }; return renderBossForm(); }
  if (e.target.id === "bTry") {
    const row = bossFromForm();
    if (!row.deck) return toast("Pick the boss deck first", true);
    sessionStorage.setItem("vt-boss-try", JSON.stringify({ ...row, name: row.name || "Boss", id: 0 }));
    return window.open("index.html?boss=try", "_blank");
  }
  if (e.target.id === "bSave") {
    const row = bossFromForm();
    if (!row.name) return toast("Give the boss a name", true);
    if (!row.deck) return toast("Pick the boss deck", true);
    if (!(Date.parse(row.ends_at) > Date.parse(row.starts_at))) return toast("The end must be after the start", true);
    try {
      const cl = await Cloud.client();
      const q = B.sel.id ? cl.from("bosses").update(row).eq("id", B.sel.id).select("*").single() : cl.from("bosses").insert(row).select("*").single();
      const { data, error } = await q;
      if (error) throw error;
      B.list = null; B.sel = data;
      toast("Saved");
      return renderBosses();
    } catch (err) { return toast(err.message, true); }
  }
  if (e.target.id === "bDel" && B.sel && B.sel.id && confirm(`Delete the boss "${B.sel.name}"? Its winners list goes too.`)) {
    try {
      const cl = await Cloud.client();
      const { error } = await cl.from("bosses").delete().eq("id", B.sel.id);
      if (error) throw error;
      B.list = null; B.sel = null;
      toast("Deleted");
      return renderBosses();
    } catch (err) { return toast(err.message, true); }
  }
});

// ---------- packs ----------
async function renderPacks() {
  if (!A.loaded.packs) {
    $("#kTable").innerHTML = `<tbody><tr><td class="muted">Loading…</td></tr></tbody>`;
    try {
      A.packs = await rows("pack_log", "at");
      const cl = await Cloud.client();
      const { data } = await cl.from("boxes").select("id, name");
      A.boxes = Object.fromEntries((data || []).map((b) => [b.id, b.name]));
      A.loaded.packs = true;
    } catch (e) { return fail(e); }
  }
  $("#kTable").innerHTML = `<thead><tr><th>Opened</th><th>Player</th><th>Box</th><th class="num">Cost</th><th>Cards</th></tr></thead>
    <tbody>${A.packs.map((p) => `<tr>
      <td class="muted">${when(p.at)}</td><td>${who(p.owner)}</td>
      <td>${esc(A.boxes[p.box_id] || "(deleted box)")}</td><td class="num">${p.cost} coins</td>
      <td class="small">${(p.cards || []).map((c) => `<span class="rar r-${esc(c.rarity)} rt-${foilOf(null, esc(c.rarity)) || "plain"}">${esc(c.rarity)}</span> ${esc(cardName(c.card))}`).join(" · ")}</td></tr>`).join("")
    || `<tr><td colspan="5" class="muted">No packs opened yet.</td></tr>`}</tbody>`;
}

// ---------- admin log ----------
function logText(l) {
  const d = l.detail || {};
  switch (l.action) {
    case "set_role": return `made ${who(l.target)} ${d.role === "admin" ? "an admin" : "a player"}`;
    case "add_coins": return `${d.amount >= 0 ? "gave" : "took"} ${Math.abs(d.amount).toLocaleString()} coins ${d.amount >= 0 ? "to" : "from"} ${who(l.target)} <span class="muted">(now ${d.now})</span>`;
    case "add_cp": return `${d.amount >= 0 ? "gave" : "took"} ${Math.abs(d.amount).toLocaleString()} CP ${d.amount >= 0 ? "to" : "from"} ${who(l.target)} <span class="muted">(now ${d.now})</span>`;
    case "set_banned": return `${d.banned ? "banned" : "unbanned"} ${who(l.target)}`;
    case "give_card": return `${d.amount >= 0 ? "gave" : "took"} ${Math.abs(d.amount)} × ${esc(cardName(d.card))} ${d.amount >= 0 ? "to" : "from"} ${who(l.target)} <span class="muted">(now ${d.now})</span>`;
    case "rename": return `renamed a player to “${esc(d.name)}”`;
    default: return `${esc(l.action)} ${who(l.target)} <span class="muted">${esc(JSON.stringify(d))}</span>`;
  }
}
async function renderLog() {
  if (!A.loaded.log) {
    $("#lTable").innerHTML = `<tbody><tr><td class="muted">Loading…</td></tr></tbody>`;
    try { A.log = await rows("admin_log", "at"); A.loaded.log = true; } catch (e) { return fail(e); }
  }
  $("#lTable").innerHTML = `<thead><tr><th>When</th><th>Admin</th><th>What</th></tr></thead>
    <tbody>${A.log.map((l) => `<tr><td class="muted">${when(l.at)}</td><td>${who(l.admin)}</td><td>${logText(l)}</td></tr>`).join("")
    || `<tr><td colspan="3" class="muted">Nothing yet.</td></tr>`}</tbody>`;
}

// ---------- start ----------
Loader.wait((async () => {
  try {
    await Cloud.refresh();
    if (!Auth.isAdmin()) { location.replace("lobby.html"); return; }
    const [, cards] = await Promise.all([loadUsers(), DB.all("cards")]);
    A.cards = Object.fromEntries(cards.map((c) => [c.id, c]));
    showTab("players");
  } catch (e) {
    $("#pTable").innerHTML = `<tbody><tr><td class="muted">Couldn't load: ${esc(e.message || e)}</td></tr></tbody>`;
  }
})());

// ---------- CP prices (013_cp_admin.sql) ----------
// Every rarity, grouped by finish: CP for one extra copy (over the limit) and CP to craft one copy.
// A rarity left blank uses its rank's default (the six rank rows at the top).
const CP = { set: null };
async function renderCp() {
  const box = $("#cpBody");
  try {
    const cl = await Cloud.client();
    const { data, error } = await cl.from("app_settings").select("*").eq("id", 1).maybeSingle();
    if (error) throw error;
    CP.set = data || {};
  } catch (e) { box.innerHTML = `<p class="muted">Could not load the settings: ${esc(e.message || e)}</p>`; return; }
  const s = CP.set;
  if (!("cp_rarity" in s)) { box.innerHTML = `<p class="muted">Run <b>supabase/013_cp_admin.sql</b> in the Supabase SQL Editor first (after 011 and 012).</p>`; return; }
  const used = new Set(Object.values(A.cards).map((c) => c.rarity).filter(Boolean));
  const ranks = Object.keys(FOIL_GROUPS);
  const give = s.cp_give || [], cost = s.cp_cost || [], own = s.cp_rarity || {};
  const rankRow = (t, i) => `<tr><td><b>${esc(FOIL_LABEL[t])}</b> <small class="muted">rank ${i}</small></td>
    <td><input type="number" min="0" data-rg="${i}" value="${+give[i] || 0}"></td><td><input type="number" min="0" data-rc="${i}" value="${+cost[i] || 0}"></td></tr>`;
  const rarRow = (r, i) => { const o = own[r] || {}; return `<tr class="${used.has(r) ? "used" : ""}"><td><span class="rar rt-${foilOf(null, r) || "plain"}">${esc(r)}</span>${used.has(r) ? ' <small class="muted">in your cards</small>' : ""}</td>
    <td><input type="number" min="0" data-g="${esc(r)}" value="${o.give ?? ""}" placeholder="${+give[i] || 0}"></td><td><input type="number" min="0" data-c="${esc(r)}" value="${o.cost ?? ""}" placeholder="${+cost[i] || 0}"></td></tr>`; };
  // rarities found in your cards but missing from the lists still get a row
  const extra = [...used].filter((r) => !RARITIES.includes(r));
  box.innerHTML = `
    <div class="cp-top"><label>Most copies a player keeps <input type="number" id="cpMax" min="1" max="50" value="${+s.max_copies || 4}"></label>
      <button class="go" id="cpSave">Save CP prices</button><span class="muted">Blank = the rank default. Changes apply to every player at once.</span></div>
    <h3>Rank defaults</h3>
    <table class="atable cp-t"><thead><tr><th>Finish</th><th>CP per extra copy</th><th>CP to craft</th></tr></thead><tbody>${ranks.map(rankRow).join("")}</tbody></table>
    <h3>Each rarity</h3>
    ${ranks.map((t, i) => { const list = FOIL_GROUPS[t].concat(extra.filter((r) => (FOIL_RANK[foilOf(null, r)] || 0) === i));
      return `<details class="cp-g" ${list.some((r) => used.has(r) || own[r]) ? "open" : ""}><summary>${esc(FOIL_LABEL[t])} <small class="muted">(${list.length})</small></summary>
      <table class="atable cp-t"><thead><tr><th>Rarity</th><th>CP per extra copy</th><th>CP to craft</th></tr></thead><tbody>${list.map((r) => rarRow(r, i)).join("")}</tbody></table></details>`; }).join("")}`;
}
document.addEventListener("click", async (e) => {
  if (!e.target.closest("#cpSave")) return;
  const num = (v) => (v === "" || v == null ? null : Math.max(0, Math.round(+v) || 0));
  const give = [...document.querySelectorAll("[data-rg]")].map((i) => num(i.value) ?? 0);
  const cost = [...document.querySelectorAll("[data-rc]")].map((i) => num(i.value) ?? 0);
  const own = {};
  document.querySelectorAll("[data-g]").forEach((i) => {
    const r = i.dataset.g, g = num(i.value), c = num(document.querySelector(`[data-c="${CSS.escape(r)}"]`).value);
    if (g !== null || c !== null) own[r] = { ...(g !== null ? { give: g } : {}), ...(c !== null ? { cost: c } : {}) };
  });
  const row = { max_copies: Math.max(1, +$("#cpMax").value | 0), cp_give: give, cp_cost: cost, cp_rarity: own };
  try {
    const cl = await Cloud.client();
    const { error } = await cl.from("app_settings").update(row).eq("id", 1);
    if (error) throw error;
    toast(`CP prices saved · ${Object.keys(own).length} rarities with their own price`);
    renderCp();
  } catch (err) { fail(err); }
});
