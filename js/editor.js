// Card + deck editor. Forms are generated from SCHEMA in schema.js.

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (m) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[m]));
let cards = [], decks = [], cur = null, curDeck = null, dirty = false;
// Players with an account: only cards they own (Store packs) show in the deck builder. owned = {cardId: copies} or null = no limit.
// allCards keeps the whole library so decks can still show (and flag) cards the player doesn't own.
let owned = null, allCards = [];

// innerHTML only when it really changed (keeps pictures and focus in place)
function setHTML(el, html) { if (el && el._h !== html) { el.innerHTML = html; el._h = html; } }

// ---------- card pictures ----------
// Grids use imgTag() instead of <img loading="lazy">: native lazy loading sometimes never starts
// (pictures stayed blank in the Card library). Pictures load 8 at a time in page order, try the
// fallback address if the first one fails (local vanguard_images ↔ web), retry once, then show the name.
const imgTag = (src, fallback = "", alt = "") => src || fallback
  ? `<img data-src="${esc(src || fallback)}" data-fb="${esc(src ? fallback : "")}" alt="${esc(alt)}" referrerpolicy="no-referrer">`
  : `<div class="noimg">${esc(alt || "No image")}</div>`;
const imgQ = [];
let imgBusy = 0;
function pumpImages() {
  while (imgBusy < 8 && imgQ.length) {
    const img = imgQ.shift();
    if (!img.isConnected || !img.dataset.src) continue;
    const src = img.dataset.src;
    img.removeAttribute("data-src");
    imgBusy++;
    const done = () => { img.onload = img.onerror = null; imgBusy--; pumpImages(); };
    img.onload = done;
    img.onerror = () => {
      if (img.dataset.fb) { const fb = img.dataset.fb; img.dataset.fb = ""; img.src = fb; return; }
      if (!img.dataset.retry) { img.dataset.retry = "1"; const s = img.src; setTimeout(() => { img.src = s + (s.includes("?") ? "&" : "?") + "r=1"; }, 1500); return; }
      const ph = document.createElement("div");
      ph.className = "noimg";
      ph.textContent = img.alt || "Picture not found";
      img.replaceWith(ph);
      done();
    };
    img.src = src;
  }
}
new MutationObserver(() => {
  const found = document.querySelectorAll("img[data-src]:not([data-q])");
  if (!found.length) return;
  found.forEach((img) => { img.dataset.q = "1"; imgQ.push(img); });
  pumpImages();
}).observe(document.body, { childList: true, subtree: true });
// cards is replaced (never mutated) by reload(), so the id map and a version number follow it
let idsCache = null, idsFor = null, cardsVer = 0, poolQT = 0;
const byId = () => (idsFor === allCards ? idsCache : ((idsFor = allCards), cardsVer++, (idsCache = Object.fromEntries(allCards.map((c) => [c.id, c])))));

let toastT;
function toast(m, bad) {
  const t = $("#toast");
  t.textContent = m;
  t.style.background = bad ? "var(--red)" : "var(--green)";
  t.hidden = false;
  clearTimeout(toastT);
  toastT = setTimeout(() => (t.hidden = true), 2200);
}
async function reload() {
  allCards = (await DB.all("cards")).sort((a, b) => (a.type === "order") - (b.type === "order") || a.grade - b.grade || a.name.localeCompare(b.name));
  cards = owned ? allCards.filter((c) => owned[c.id]) : allCards;
  decks = await DB.all("decks");
}

// ---------- tabs ----------
document.querySelectorAll("[data-tab]").forEach((b) => b.addEventListener("click", () => {
  document.querySelectorAll("[data-tab]").forEach((x) => x.classList.toggle("on", x === b));
  document.querySelectorAll(".tab").forEach((t) => (t.hidden = t.id !== "tab-" + b.dataset.tab));
  if (b.dataset.tab === "decks") renderDecks();
}));

// ---------- filters (shared by the Cards list and the deck builder) ----------
// key: a card field name, or a function (card → value)
const uniq = (key) => [...new Set(cards.map((c) => String((typeof key === "function" ? key(c) : c[key]) || "").trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b));
// Fills a <select> with "All …" + the values found on cards; hides it when there's nothing to pick.
function fillPick(el, all, key, value) {
  const vals = uniq(key);
  el.innerHTML = `<option value="">${esc(all)}</option>` + vals.map((v) => `<option value="${esc(v)}">${esc(v)}</option>`).join("");
  el.value = vals.includes(value) ? value : "";
  el.hidden = !vals.length;
  return el.value;
}
// f = {q: name text, g: "" | "0".."3" | "o", n: clan/nation, r: race}
const cardMatches = (c, f) => c.name.toLowerCase().includes((f.q || "").toLowerCase())
  && (!f.g || (f.g === "o" ? c.type === "order" : c.type !== "order" && c.grade === +f.g))
  && (!f.n || clanOf(c) === f.n)
  && (!f.r || String(c.race || "").trim() === f.r);

// ---------- card list ----------
function renderList() {
  const f = { q: $("#q").value, g: $("#qg").value, n: fillPick($("#qn"), "All clans", clanOf, $("#qn").value), r: fillPick($("#qr"), "All races", "race", $("#qr").value) };
  const LIMIT = 400; // drawing thousands of rows at once stalls the page; search to narrow down
  const qs = $("#qs").value;
  const qset = $("#qset") ? $("#qset").value : "", sort = $("#qsort") ? $("#qsort").value : "";
  const found = cards.filter((c) => cardMatches(c, f) && (!qs || CardCheck.analyze(c).status === qs) && (!qset || Tools.setsOf(c).includes(qset)));
  const rank = { gaps: 0, none: 1, manual: 2, auto: 3, vanilla: 4 };
  if (sort === "name") found.sort((a, b) => a.name.localeCompare(b.name));
  if (sort === "status") found.sort((a, b) => rank[CardCheck.analyze(a).status] - rank[CardCheck.analyze(b).status]);
  if (sort === "box") found.sort((a, b) => Tools.inBox(b.id) - Tools.inBox(a.id) || rank[CardCheck.analyze(a).status] - rank[CardCheck.analyze(b).status]);
  if (sort === "set") found.sort((a, b) => String(Tools.setOf(a) + " " + (a.source && a.source.number || "")).localeCompare(Tools.setOf(b) + " " + (b.source && b.source.number || ""), undefined, { numeric: true }));
  if (typeof fillSets === "function") fillSets();
  if (typeof renderBoard === "function") renderBoard();
  const tally = {};
  cards.forEach((c) => { const s = CardCheck.analyze(c).status; tally[s] = (tally[s] || 0) + 1; });
  setHTML($("#cardStats"), Object.entries(CardCheck.STATUS).filter(([k]) => tally[k]).map(([k, v]) => `<button data-st="${k}" class="${qs === k ? "on" : ""}" title="${v.label}">${v.icon} ${tally[k].toLocaleString()}</button>`).join(""));
  setHTML($("#cardList"), found.slice(0, LIMIT)
    .map((c) => `<li data-id="${esc(c.id)}" class="${cur && cur.id === c.id ? "on" : ""}${typeof picked !== "undefined" && picked.has(c.id) ? " picked" : ""}">${typeof Tools !== "undefined" && Tools.inBox(c.id) ? '<span class="inbox" title="In a Store box">◈</span>' : ""}<span class="st st-${CardCheck.analyze(c).status}" title="${CardCheck.STATUS[CardCheck.analyze(c).status].label}">${CardCheck.STATUS[CardCheck.analyze(c).status].icon}</span><span class="g">${c.type === "order" ? "ORD" : "G" + c.grade}</span>${esc(c.name)}
      <span class="x">${c.type === "trigger" && !c.trigger ? "!" : ""}${c.trigger ? TRIG[c.trigger].icon : ""}${c.sentinel ? "◆" : ""}${(c.abilities || []).length ? "✦" + c.abilities.length : ""}</span></li>`).join("")
    || `<li class="muted">No cards</li>`) ;
  if (found.length > LIMIT) $("#cardList").insertAdjacentHTML("beforeend", `<li class="muted">… ${(found.length - LIMIT).toLocaleString()} more. Search or filter to see them.</li>`), ($("#cardList")._h = null);
}
let listT = 0;
$("#q").addEventListener("input", () => { clearTimeout(listT); listT = setTimeout(renderList, 120); });
$("#qg").addEventListener("change", renderList);
$("#qn").addEventListener("change", renderList);
$("#qr").addEventListener("change", renderList);
$("#qs").addEventListener("change", renderList);
$("#cardStats").addEventListener("click", (e) => { const b = e.target.closest("[data-st]"); if (!b) return; $("#qs").value = $("#qs").value === b.dataset.st ? "" : b.dataset.st; renderList(); });
$("#cardList").addEventListener("click", (e) => {
  const li = e.target.closest("[data-id]");
  if (!li) return;
  if (dirty && !window.confirm("Discard unsaved changes?")) return;
  cur = JSON.parse(JSON.stringify(cards.find((c) => c.id === li.dataset.id)));
  dirty = false;
  renderList();
  renderCard();
});
const blankCard = () => ({ id: DB.newId(), name: "New card", grade: 0, type: "unit", power: 5000, shield: 10000, crit: 1, trigger: null,
  sentinel: false, persona: false, nation: "", race: "", image: "", text: "", abilities: [] });
$("#newCard").addEventListener("click", () => { cur = blankCard(); dirty = true; renderList(); renderCard(); });

// ---------- card form ----------
const sel = (path, options, value) => `<select data-path="${path}">${Object.entries(options).map(([k, v]) => `<option value="${esc(k)}" ${String(value ?? "") === k ? "selected" : ""}>${esc(v)}</option>`).join("")}</select>`;
const num = (path, v, ph = "") => `<input type="number" data-path="${path}" value="${esc(v ?? "")}" placeholder="${ph}">`;
const txt = (path, v, ph = "") => `<input type="text" data-path="${path}" value="${esc(v ?? "")}" placeholder="${esc(ph)}">`;

function renderCard() {
  const c = cur;
  if (!c) { $("#cardForm").innerHTML = `<p class="muted">Pick a card on the left or create a new one.</p>`; return; }
  $("#cardForm").innerHTML = `
    <h2>${esc(c.name)}</h2>
    <p class="statline" title="As the official card list prints it: compare with the card's page"><span class="sl">${esc(cardStatLine(c))}</span>${cardNoLine(c) ? ` <span class="muted">· ${esc(cardNoLine(c))}</span>` : ""}</p>
    ${typeof cardExtrasHTML === "function" ? cardExtrasHTML(c) : ""}
    <details class="paste" ${c.abilities.length || c.text ? "" : "open"}>
      <summary>Fill from card text</summary>
      <p class="muted">Paste the card from its page on the official card list: name, the stat line (Normal Unit | Nation | Race | … | Grade | Power | Critical | Shield | skills), the ability text, card number and rarity. Every field is filled in; abilities are a best guess, so check every purple line below, then save. Pasting only the stat line keeps the abilities.</p>
      <textarea id="pasteText" placeholder="Card name&#10;Normal Unit | Dragon Empire | Flame Dragon | Kagero | Grade 3 | Power 13000 | Critical 1 | Shield | Twin Drive!!, Persona Ride&#10;[AUTO](VC):When this unit attacks, [COST][Counter-Blast 1], …&#10;DZ-SS03/018EN | RRR"></textarea>
      <button data-do="fill" class="go">Fill from text</button>
    </details>
    <div class="fgrid">
      <label>Name ${txt("name", c.name)}</label>
      <label>Card type ${sel("type", { unit: "Normal unit", trigger: "Trigger unit", order: "Order", g: "G unit (grade 4)", crest: "Crest (made by effects)" }, c.type)}</label>
      ${c.type === "g" ? `<label>G unit kind ${sel("gKind", { stride: "Stride (vanguard)", guardian: "G guardian (guard step)" }, c.gKind || "stride")}</label>` : ""}
      <label>Grade ${num("grade", c.grade)}</label>
      <label title="“While you are paying the cost for [Stride], this card gets grade +N”">Stride cost grade + ${num("strideGrade", c.strideGrade, "0")}</label>
      <label title="“When this card would be discarded, it may be discarded as a grade N” (counts for stride costs)">May be discarded as grade ${num("discardAs", c.discardAs, "—")}</label>
      ${c.type === "g" ? `<label title="The printed [Stride] cost. Blank = discard cards whose grades total 3 or more">Stride cost: discard a card named ${txt("strideCost.name", (c.strideCost && c.strideCost.name) || "", "blank = grades total 3+")}</label>
      <label>… of grade ${num("strideCost.grade", c.strideCost && c.strideCost.grade, "any")}</label>
      <label title="Total grade needed when discarding by grade (default 3)">… or grades total ${num("strideCost.sum", c.strideCost && c.strideCost.sum, "3")}</label>
      <label class="chk"><input type="checkbox" data-path="strideCost.sameNameVC" ${c.strideCost && c.strideCost.sameNameVC ? "checked" : ""}> Stride cost: discard a card with your vanguard's name</label>` : ""}
      <label>Power${c.type === "g" ? " (+ added to the heart's)" : ""} ${num("power", c.power)}</label>
      <label>Shield ${num("shield", c.shield)}</label>
      <label>Critical ${num("crit", c.crit)}</label>
      <label>Trigger ${sel("trigger", { "": "None", crit: "Critical", front: "Front", draw: "Draw", heal: "Heal", over: "Over", stand: "Stand (Premium)" }, c.trigger || "")}</label>
      ${c.trigger ? `<label>Trigger power ${num("trigPower", c.trigPower, c.trigger === "over" ? "100000000" : "10000")}</label>` : ""}
      <label>Drive ${sel("drive", { "": `Auto (${c.grade >= 3 ? "Twin" : "1"})`, 1: "1 check", 2: "Twin Drive (2)", 3: "Triple Drive (3)" }, c.drive ?? "")}</label>
      <label>Boost ${sel("boost", { "": `Auto (${c.grade <= 1 ? "yes" : "no"})`, 1: "Yes", 0: "No" }, c.boost === true ? "1" : c.boost === false ? "0" : c.boost ?? "")}</label>
      <label>Intercept ${sel("intercept", { "": `Auto (${c.grade === 2 ? "yes" : "no"})`, 1: "Yes", 0: "No" }, c.intercept === true ? "1" : c.intercept === false ? "0" : c.intercept ?? "")}</label>
      <label>Nation ${txt("nation", c.nation, "Dragon Empire")}</label>
      <label title="Cards with two nations (they fit a deck of either one)">Second nation ${txt("nation2", c.nation2, "only for dual-nation cards")}</label>
      <label>Clan (older cards) ${txt("clan", c.clan, "e.g. Kagero")}</label>
      <label>Race ${txt("race", c.race)}</label>
      <label title="“This card is also regarded as …”: extra names, separated by |">Also named ${txt("aliasText", (c.alias || []).join(" | "), "e.g. Name A | Name B")}</label>
      ${c.type === "order" && c.arms ? `<label>Arms: vanguard name contains ${txt("armsName", c.armsName, "e.g. Vyrgilla")}</label>` : ""}
      ${c.type === "unit" && c.dress ? `<label>overDress onto a rear-guard named (blank = any) ${txt("overDress", c.overDress, "e.g. Lianorn")}</label>` : ""}
      ${c.type === "unit" ? `<label>XoverDress: needed rear-guards (names, separated by |) ${txt("xoverDress", c.xoverDress, "e.g. Name A | Name B")}</label>` : ""}
      ${c.type === "unit" || c.type === "trigger" ? `<label>Imaginary Gift icon ${sel("gift", { "": "None", force: "Force", accel: "Accel", protect: "Protect" }, c.gift || "")}</label>` : ""}
      <label>Card No. ${txt("source.number", (c.source && c.source.number) || "", "e.g. DZ-SS03/018EN")}</label>
      <label title="As printed: C, R, RR, RRR, SP, SEC, TD…">Rarity ${txt("rarity", c.rarity, "e.g. RRR")}</label>
      <label>Format icon ${sel("icon", { "": `Auto (${iconOf(c) || "unknown"})`, D: "D (Standard)", V: "V (V Premium)", "-": "None (Premium only)" }, c.icon || "")}</label>
    </div>
    <div class="btnrow">
      <label class="chk"><input type="checkbox" data-path="sentinel" ${c.sentinel ? "checked" : ""}> Sentinel (perfect guard: discard 1)</label>
      <label class="chk"><input type="checkbox" data-path="persona" ${c.persona ? "checked" : ""}> Persona Ride</label>
      <label class="chk" title="The Kai icon printed on the card"><input type="checkbox" data-path="kai" ${c.kai ? "checked" : ""}> Kai icon</label>
      <label class="chk" title="“The normal ride of this card from a grade 3 card with a Kai icon and a different card name also becomes a persona ride”"><input type="checkbox" data-path="personaFromKai" ${c.personaFromKai ? "checked" : ""}> Persona Ride from a Kai grade 3</label>
      <label class="chk" title="The Aichi icon printed on the card"><input type="checkbox" data-path="aichi" ${c.aichi ? "checked" : ""}> Aichi icon</label>
      <label class="chk" title="“The normal ride of this card from a grade 3 card with an Aichi icon and a different card name also becomes a persona ride”"><input type="checkbox" data-path="personaFromAichi" ${c.personaFromAichi ? "checked" : ""}> Persona Ride from an Aichi grade 3</label>
      <label class="chk"><input type="checkbox" data-path="regalis" ${c.regalis ? "checked" : ""}> Regalis Piece (max 1 per deck)</label>
      <label class="chk" title="Your opponent's effects can't choose this unit"><input type="checkbox" data-path="resist" ${c.resist ? "checked" : ""}> Resist</label>
      <label class="chk" title="“This card is from all clans and nations”"><input type="checkbox" data-path="allClans" ${c.allClans ? "checked" : ""}> All clans</label>
      <label class="chk" title="Can't attack while you have a unit of another clan / nation"><input type="checkbox" data-path="lord" ${c.lord ? "checked" : ""}> Lord</label>
      <label class="chk" title="When a unit of the same clan rides this unit, you may call it from the soul to (RC)"><input type="checkbox" data-path="forerunner" ${c.forerunner ? "checked" : ""}> Forerunner</label>
      <label class="chk" title="When your other unit is placed in this unit's column, both are in harmony until end of turn"><input type="checkbox" data-path="harmony" ${c.harmony ? "checked" : ""}> Harmony</label>
      <label class="chk" title="This card can't be called (from hand or by effects)"><input type="checkbox" data-path="cantBeCalled" ${c.cantBeCalled ? "checked" : ""}> Can't be called</label>
      <label class="chk" title="Made by effects only (Plant, Shadow Army…): exists only on circles, can't be in a deck"><input type="checkbox" data-path="token" ${c.token ? "checked" : ""}> Token</label>
      <label class="chk" title="Made by effects only (Quick Shield…): exists only in hand / order zone, can't be in a deck"><input type="checkbox" data-path="ticket" ${c.ticket ? "checked" : ""}> Ticket</label>
      ${c.type === "order" ? `<label class="chk" title="Music set order: goes to the drop at the end of the turn"><input type="checkbox" data-path="music" ${c.music ? "checked" : ""}> Music</label>` : ""}
      ${c.type === "order" ? `<label class="chk"><input type="checkbox" data-path="setOrder" ${c.setOrder ? "checked" : ""}> Set order (stays in the order zone)</label>
        <label class="chk"><input type="checkbox" data-path="alchemagic" ${c.alchemagic ? "checked" : ""}> Alchemagic (may add a normal order from your drop)</label>
        <label class="chk"><input type="checkbox" data-path="arms" ${c.arms ? "checked" : ""}> Arms (attaches to your vanguard)</label>` : ""}
      ${c.type === "unit" ? `<label class="chk"><input type="checkbox" data-path="dress" ${c.dress ? "checked" : ""}> overDress</label>
        <label class="chk"><input type="checkbox" data-path="ace" ${c.ace ? "checked" : ""}> Ace Unit (max 1 per deck)</label>` : ""}
      ${c.type === "g" ? `<label class="chk"><input type="checkbox" data-path="ultimate" ${c.ultimate ? "checked" : ""}> Ultimate Stride (needs 3 face-up G cards; removes the G zone when it returns)</label>` : ""}
    </div>
    <div class="imgrow">
      ${c.image ? `<img src="${esc(c.image)}" alt="">` : ""}
      <div class="full">
        <label class="filebtn">Upload image… <input type="file" id="imgFile" accept="image/*"></label>
        <label>…or image path / URL (e.g. images/vyrgilla.png) ${txt("image", c.image && c.image.startsWith("data:") ? "" : c.image, "images/card.png")}</label>
        ${c.image ? `<button data-do="clearImg">Remove image</button>` : ""}
      </div>
    </div>
    <div class="full"><label>Official card text (checked against the blocks below) <textarea data-path="text" id="cardText">${esc(c.text)}</textarea></label></div>
    ${c.text ? `<div class="btnrow"><button data-do="reread" title="Replace the abilities with what the reader finds in the card text">Read the card text again</button></div>` : ""}
    <div id="textCheck" class="tcheck"></div>
    <div class="full"><label>Rulings notes (official Q&amp;A, how it works; shown in the game's card detail) <textarea data-path="notes" class="notes" placeholder="e.g. Q: Can this target a locked card? A: No.">${esc(c.notes || "")}</textarea></label></div>
    <h2>Abilities</h2>
    ${(c.abilities || []).map(abilityHTML).join("") || `<p class="muted">No abilities. Vanilla units, triggers and sentinels need none.</p>`}
    <div class="btnrow">
      <button data-do="addAb">+ Add ability</button>
      <select id="tplPick"><option value="">+ Add from template…</option></select>
      <button data-x="delTpl" title="Delete the template picked in the list">Delete template</button>
    </div>
    <div class="btnrow">
      <button data-do="save" class="go">Save card</button>
      <button data-do="test" title="Save, then try this card on a test table in a new tab">Test this card</button>
      <button data-do="dup">Duplicate</button>
      <button data-do="del" class="del">Delete</button>
    </div>`;
  $("#imgFile").addEventListener("change", onImage);
  renderCheck();
  if (typeof templatePicker === "function") templatePicker();
}
// Text ↔ blocks check (js/cardcheck.js): each text ability, the block it matched, and what differs
function renderCheck() {
  const box = $("#textCheck");
  if (!box || !cur) return;
  const r = CardCheck.analyze({ ...cur, abilities: JSON.parse(JSON.stringify(cur.abilities || [])) });
  const S = CardCheck.STATUS[r.status];
  const icon = { ok: "✓", flag: "✓", warn: "!", missing: "✕", note: "i" };
  setHTML(box, `<div class="tc-head"><b>${S.icon} ${S.label}</b><span class="muted">Text check: each line of the card text and the block that does it</span></div>
    ${r.items.map((it) => `<div class="tc-item tc-${it.state}"${it.ab !== null ? ` data-goab="${it.ab}"` : ""}>
      <span class="tc-ic">${icon[it.state]}</span>
      <div><p>${esc(it.text)}</p>${it.ab !== null ? `<small class="tc-link">→ Ability ${it.ab + 1}${it.manual ? " (Manual)" : ""}</small>` : ""}
      ${it.notes.length && it.state !== "ok" ? `<ul>${it.notes.map((n) => `<li>${esc(n)}</li>`).join("")}</ul>` : it.state === "flag" ? `<small class="muted">${esc(it.notes[0])}</small>` : ""}</div></div>`).join("") || '<p class="muted">No card text. Paste the official text above to check the blocks against it.</p>'}
    ${r.extraBlocks.length ? `<p class="tc-extra">Ability ${r.extraBlocks.map((i) => i + 1).join(", ")} doesn't match any line of the text.</p>` : ""}`);
  document.querySelectorAll("#cardForm .abil").forEach((el, i) => {
    const it = r.items.find((x) => x.ab === i);
    el.dataset.state = it ? it.state : "extra";
  });
}
$("#cardForm").addEventListener("click", (e) => {
  const it = e.target.closest("[data-goab]");
  if (!it) return;
  const el = document.querySelectorAll("#cardForm .abil")[+it.dataset.goab];
  if (el) { el.scrollIntoView({ behavior: "smooth", block: "center" }); el.classList.remove("flash"); void el.offsetWidth; el.classList.add("flash"); }
});

function abilityHTML(ab, ai) {
  const base = `abilities.${ai}`;
  const order = ab.kind === "ORDER" || ab.kind === "BLITZ";
  const part = (key, title, lib) => `<div class="part"><h4>${title}</h4>
    ${(ab[key] || []).map((row, ri) => rowHTML(`${base}.${key}.${ri}`, row, lib, ab.kind === "CONT" && key === "effects")).join("")}
    <div class="addrow">${sel(`@add:${base}.${key}`, { "": "+ add " + title.toLowerCase().replace(/s$/, "") + "…", ...Object.fromEntries(Object.entries(lib).filter(([k]) => ab.kind !== "CONT" || key !== "effects" || ["power", "crit", "restrict", "playerRule"].includes(k)).map(([k, v]) => [k, v.label])) }, "")}</div></div>`;
  return `<div class="abil" data-ab="${ai}">
    <div class="head">
      <span class="abno">Ability ${ai + 1}</span>
      <label>Kind ${sel(`${base}.kind`, SCHEMA.kinds, ab.kind)}</label>
      ${order ? "" : `<label>Zone ${sel(`${base}.zone`, SCHEMA.zones, ab.zone || "VC")}</label>`}
      ${ab.kind === "AUTO" ? `<label>When ${sel(`${base}.when`, SCHEMA.events, ab.when)}</label>` : ""}
      ${ab.kind === "REPL" ? `<label>If ${sel(`${base}.when`, SCHEMA.replEvents, SCHEMA.replEvents[ab.when] ? ab.when : "wouldBeRetired")}</label><label>Instead ${sel(`${base}.insteadTo`, SCHEMA.insteadTo, ab.insteadTo || "stay")}</label>` : ""}
      <label>Limit ${sel(`${base}.once`, { "": "No limit", turn: "1/Turn", game: "1/Game (1/Fight, per card)", divine: "Divine Skill (1 per game, all cards)", unique: "Unique Skill (1 per game, all cards)", nameTurn: "Same-name cards 1/Turn" }, ab.once || "")}</label>
      ${ab.kind === "AUTO" || ab.kind === "REPL" ? `<label class="chk" title="Tick when the card text has no &quot;you may&quot;: it resolves without asking"><input type="checkbox" data-path="${base}.mandatory" ${ab.mandatory ? "checked" : ""}> Mandatory</label>` : ""}
      <label class="chk" title="This ability is the quoted one another ability gives (&quot;gets [AUTO]…&quot;). It does nothing on its own; a ★ Give an ability step gives it to units."><input type="checkbox" data-path="${base}.granted" ${ab.granted ? "checked" : ""}> Given by another ability only</label>
      ${typeof abilityExtrasHTML === "function" ? abilityExtrasHTML(ai) : ""}
      <button class="del" data-do="delAb" data-i="${ai}">Remove ability</button>
    </div>
    ${ab.kind === "AUTO" && (SCHEMA.eventSubject[ab.when] || SCHEMA.fromEvents[ab.when]) ? `<div class="evdetail">
      ${SCHEMA.fromEvents[ab.when] ? `<label>${ab.when === "placedVC" || ab.when === "riddenUpon" ? "Rode from" : "Placed from"} ${sel(`${base}.whenFrom`, { "": "anywhere", hand: "hand", notHand: "not from hand", rideDeck: "ride deck", deck: "deck", drop: "drop", soul: "soul", bind: "bind zone", damage: "damage zone" }, ab.whenFrom || "")}</label>` : ""}
      ${SCHEMA.eventSubject[ab.when] ? filterHTML(`${base}.whenFilter`, ab.whenFilter || {}, "only if " + SCHEMA.eventSubject[ab.when] + " is") : ""}</div>` : ""}
    <div class="preview">${esc(describeAbility(ab))}</div>
    ${part("conds", "Conditions", SCHEMA.conds)}
    ${ab.kind === "CONT" ? "" : part("costs", "Costs", SCHEMA.costs)}
    ${part("effects", "Effects", SCHEMA.effects)}
  </div>`;
}

function rowHTML(path, row, lib, contOnly) {
  const def = lib[row.type];
  if (!def) return "";
  const field = ([k, kind, label]) => {
    const p = `${path}.${k}`, v = row[k];
    const lab = (inner) => `<label>${esc(label || k)} ${inner}</label>`;
    switch (kind) {
      case "num": return lab(num(p, v));
      case "text": return lab(txt(p, v));
      case "target": {
        const opts = contOnly ? Object.fromEntries(CONT_TARGETS.map((t) => [t, TARGETS[t]])) : TARGETS;
        return lab(sel(p, opts, v || "self"));
      }
      case "dur": return contOnly ? "" : lab(sel(p, SCHEMA.paramOptions.dur, v || "turn"));
      case "from": return lab(sel(p, SCHEMA.paramOptions.from, v || "deck"));
      case "dest": return lab(sel(p, SCHEMA.paramOptions.dest, v || "hand"));
      case "restDest": return lab(sel(p, SCHEMA.paramOptions.restDest, v || "shuffle"));
      case "giftKind": return lab(sel(p, SCHEMA.paramOptions.gift, v || "force"));
      case "mwhere": return lab(sel(p, SCHEMA.paramOptions.mwhere, v || "rc"));
      case "mwhere2": return lab(sel(p, SCHEMA.paramOptions.mwhere2, v || "all"));
      case "count": return lab(sel(p, { ...(k === "per" ? { "": "— (no “for each”)" } : {}), ...SCHEMA.paramOptions.count }, v || (k === "per" ? "" : "mySoul")));
      case "op": return lab(sel(p, SCHEMA.paramOptions.op, v || "ge"));
      case "who": return lab(sel(p, SCHEMA.paramOptions.who, v || "vc"));
      case "restrict": return lab(sel(p, SCHEMA.paramOptions.restrict, v || "cantAttack"));
      case "prule": return lab(sel(p, SCHEMA.paramOptions.prule, v || "cantGuard"));
      case "side": return lab(sel(p, SCHEMA.paramOptions.side, v || "opp"));
      case "rideFrom": return lab(sel(p, SCHEMA.paramOptions.rideFrom, v || "deck"));
      case "tokenWhere": return lab(sel(p, SCHEMA.paramOptions.tokenWhere, v || "any"));
      case "powWho": return lab(sel(p, SCHEMA.paramOptions.powWho, v || "self"));
      case "mfrom": return lab(sel(p, SCHEMA.paramOptions.mfrom, v || "drop"));
      case "mto": return lab(sel(p, SCHEMA.paramOptions.mto, v || "hand"));
      case "chooser": return lab(sel(p, SCHEMA.paramOptions.chooser, v || "me"));
      case "lookRest": return (row.from === "deckTop" || row.from === "oppDeckTop") ? lab(sel(p, SCHEMA.paramOptions.lookRest, v || "shuffle")) : "";
      case "bool": return `<label class="chk"><input type="checkbox" data-path="${p}" ${v ? "checked" : ""}> ${esc(label || k)}</label>`;
      case "filter": {
        if (k === "perFilter" && !row.per) return "";
        return filterHTML(p, v || {}, label);
      }
    }
    return "";
  };
  // every effect step can depend on the step before ("if you did…") and be an option of "choose N of the following"
  const isEffect = lib === SCHEMA.effects && !contOnly;
  const flow = isEffect && row.type !== "chooseOpts" ? `<div class="flow">${sel(path + ".onlyIf", SCHEMA.paramOptions.onlyIf, row.onlyIf || "")}${sel(path + ".opt", SCHEMA.paramOptions.opt, row.opt || "")}${sel(path + ".later", SCHEMA.paramOptions.later, row.later || "")}
    ${row.ifCond && SCHEMA.conds[row.ifCond.type] ? `<span class="ifcond">only if ${esc(SCHEMA.conds[row.ifCond.type].text(row.ifCond))} <button class="del" data-do="delRow" data-path="${path}.ifCond" title="Remove this condition">✕</button></span>` : ""}
    ${row.onlyIf === "match" || row.onlyIf === "noMatch" ? filterHTML(path + ".onlyFilter", row.onlyFilter || {}, "the step before's cards") : ""}</div>` : "";
  const params = def.params.filter(([k, kind]) => !(kind === "num" && k === "look" && row.from !== "deckTop" && row.from !== "oppDeckTop"));
  return `<div class="prow${row.opt ? " opt" : ""}"><b>${row.opt ? `<span class="optL">${row.opt}</span>` : ""}${esc(def.label)}</b>${params.map(field).join("")}${flow}<button class="del" data-do="delRow" data-path="${path}">✕</button></div>`;
}

// path helpers
// Card filter form (Ability Language v2): grade, name, type + more (clan/nation, trigger, exact name, vs your vanguard, other than this card)
function filterHTML(p, f, title) {
  const more = f.kai || f.aichi || f.clan || f.trig || f.nameExact || f.sentinel || f.sameNameVC || f.gradeVC || f.other || f.state || f.restState;
  return `<div class="flt">${title ? `<span class="ftitle">${esc(title)}:</span>` : ""}<label>min grade ${num(p + ".gmin", f.gmin)}</label><label>max grade ${num(p + ".gmax", f.gmax)}</label>
    <label>name has ${txt(p + ".name", f.name)}</label><label>type ${sel(p + ".ctype", SCHEMA.paramOptions.ctype, f.ctype || "any")}</label>
    <details class="fmore" ${more ? "open" : ""}><summary>more</summary>
      <label>clan / nation / race ${txt(p + ".clan", f.clan, "e.g. Royal Paladin")}</label>
      <label>trigger ${sel(p + ".trig", SCHEMA.paramOptions.trig, f.trig || "")}</label>
      <label>exact name ${txt(p + ".nameExact", f.nameExact)}</label>
      <label>grade vs your vanguard ${sel(p + ".gradeVC", SCHEMA.paramOptions.gradeVC, f.gradeVC || "")}</label>
      <label>sentinel ${sel(p + ".sentinel", { "": "any", yes: "sentinels only", no: "not sentinels" }, f.sentinel || "")}</label>
      <label class="chk"><input type="checkbox" data-path="${p}.sameNameVC" ${f.sameNameVC ? "checked" : ""}> same name as your vanguard</label>
      <label class="chk"><input type="checkbox" data-path="${p}.other" ${f.other ? "checked" : ""}> other than this card</label>
      <label class="chk"><input type="checkbox" data-path="${p}.kai" ${f.kai ? "checked" : ""}> with a Kai icon</label>
      <label class="chk"><input type="checkbox" data-path="${p}.aichi" ${f.aichi ? "checked" : ""}> with an Aichi icon</label>
      <label>in state (units) ${txt(p + ".state", f.state, "e.g. harmony")}</label>
      <label>rested? (units) ${sel(p + ".restState", { "": "any", rest: "rested", stand: "standing" }, f.restState || "")}</label>
    </details></div>`;
}
function getParent(obj, path) {
  const parts = path.split(".");
  const last = parts.pop();
  let o = obj;
  for (const k of parts) { if (o[k] === undefined) o[k] = {}; o = o[k]; }
  return [o, last];
}
const NUM_FIELDS = new Set(["grade", "power", "shield", "crit", "n", "amount", "pick", "look", "strideGrade", "discardAs", "sum"]);
function setPath(path, value) {
  const [o, k] = getParent(cur, path);
  o[k] = NUM_FIELDS.has(k) && value !== "" ? Number(value) : value;
}

$("#cardForm").addEventListener("input", (e) => {
  const el = e.target;
  if (!el.dataset.path || el.dataset.path.startsWith("@")) return;
  dirty = true;
  let v = el.type === "checkbox" ? el.checked : el.value;
  if (el.dataset.path === "trigger") v = v || null;
  setPath(el.dataset.path, v);
  if (el.dataset.path === "aliasText") { cur.alias = String(v).split("|").map((x) => x.trim()).filter(Boolean); delete cur.aliasText; }
  if (el.dataset.path === "type" && v === "g" && !(cur.grade >= 4)) { cur.grade = 4; cur.gKind = cur.gKind || "stride"; } // G units are grade 4
  // switching an ability between AUTO and Replacement: give it a timing of the right kind
  const km = el.dataset.path.match(/^abilities\.(\d+)\.kind$/);
  if (km) {
    const ab = cur.abilities[+km[1]];
    if (v === "REPL" && !SCHEMA.replEvents[ab.when]) { ab.when = "wouldBeRetired"; ab.insteadTo = ab.insteadTo || "stay"; ab.zone = ab.zone || "RC"; }
    if (v === "AUTO" && !SCHEMA.events[ab.when]) ab.when = "attack";
  }
  if (el.tagName === "SELECT" || el.type === "checkbox") renderCard();
  else updatePreviews();
});
$("#cardForm").addEventListener("change", (e) => {
  const el = e.target;
  if (!el.dataset.path || !el.dataset.path.startsWith("@add:") || !el.value) return;
  const listPath = el.dataset.path.slice(5);
  const [o, k] = getParent(cur, listPath);
  (o[k] = o[k] || []).push(defaultRow(el.value));
  dirty = true;
  renderCard();
});
function defaultRow(type) {
  const r = { type };
  const def = SCHEMA.conds[type] || SCHEMA.costs[type] || SCHEMA.effects[type];
  def.params.forEach(([k, kind]) => {
    if (kind === "num") r[k] = k === "amount" ? (type === "crit" || type === "drive" ? 1 : 5000) : 1;
    if (kind === "target") r[k] = "self";
  });
  if (type === "lookTop") { r.n = 5; r.pick = 1; }
  if (type === "move") Object.assign(r, { from: "drop", to: "hand", n: 1, chooser: "me" });
  if (type === "count") Object.assign(r, { what: "mySoul", op: "ge", n: 1 });
  if (type === "unit") r.who = "vc";
  if (type === "restrict") r.what = "cantAttack";
  if (type === "playerRule") Object.assign(r, { who: "opp", what: "cantGuard" });
  if (type === "grant") r.ability = 2;
  if (type === "rideBy") Object.assign(r, { from: "deck" });
  if (type === "token") Object.assign(r, { name: "Plant", where: "any" });
  if (type === "ticket") Object.assign(r, { name: "Quick Shield", who: "me" });
  if (type === "power" && SCHEMA.conds.power && !r.amount) Object.assign(r, { who: "self", op: "ge", n: 20000 });
  if (["draw", "CC", "SC", "EC", "power", "crit"].includes(type)) delete r.per;
  return r;
}
let checkT = 0;
function updatePreviews() {
  document.querySelectorAll(".abil .preview").forEach((el, i) => (el.textContent = describeAbility(cur.abilities[i])));
  clearTimeout(checkT); checkT = setTimeout(renderCheck, 150);
  const h = document.querySelector("#cardForm h2");
  if (h) h.textContent = cur.name;
}

$("#cardForm").addEventListener("click", async (e) => {
  const b = e.target.closest("[data-do]");
  if (!b) return;
  switch (b.dataset.do) {
    case "addAb": cur.abilities.push({ kind: "AUTO", zone: "VC", when: "attack", once: "", conds: [], costs: [], effects: [] }); dirty = true; return renderCard();
    case "delAb": cur.abilities.splice(+b.dataset.i, 1); dirty = true; return renderCard();
    case "delRow": { const [o, k] = getParent(cur, b.dataset.path); if (Array.isArray(o)) o.splice(+k, 1); else delete o[k]; dirty = true; return renderCard(); }
    case "reread": case "fill": {
      const t = b.dataset.do === "reread" ? String(cur.text || "").trim() : $("#pasteText").value.trim();
      if (!t) return toast("Paste the card text first", true);
      // the official stat line ("Normal Unit | Dragon Empire | … | Grade 3 | Power 13000 | …") is read into fields, not kept as text
      const abText = TextParse.splitStats(t).rest;
      if (abText && cur.abilities.length && !window.confirm("Replace the current abilities with the ones read from the text?")) return;
      // a blitz order is only known from its saved abilities (the text alone reads as a normal order)
      const r = TextParse.parse(t, { type: (cur.abilities || []).some((a) => a.kind === "BLITZ") ? "blitz order" : cur.type });
      const { abilities, ...statsFound } = r;
      abilities.forEach((a) => delete a.unread);
      // re-reading text of an imported card keeps its printed stats; only flags and abilities are taken
      const keep = b.dataset.do === "reread" ? Object.fromEntries(Object.entries(statsFound).filter(([k]) => !["grade", "power", "shield", "crit", "type", "trigger", "nation", "nation2", "race", "clan", "name", "number", "rarity", "icon"].includes(k))) : statsFound;
      if (keep.number) { cur.source = { ...(cur.source || {}), number: keep.number }; delete keep.number; }
      Object.assign(cur, keep, abText ? { text: abText, abilities } : {});
      if (cur.type !== "trigger") cur.trigger = cur.trigger || null;
      dirty = true;
      renderCard();
      return toast(`Read ${Object.keys(statsFound).length} stat(s) and ${abilities.length} abilit${abilities.length === 1 ? "y" : "ies"}. Check them, then save.`);
    }
    case "clearImg": cur.image = ""; dirty = true; return renderCard();
    case "save": {
      if (!cur.name.trim()) return toast("Name is required", true);
      if (cur.type === "order") { cur.power = 0; cur.shield = 0; }
      if (cur.type !== "trigger") cur.trigger = null;
      if (cur.source && cur.source.from === "cgs") cur.source = { ...cur.source, edited: true }; // a later import keeps your abilities
      await DB.put("cards", cur);
      let re = 0;
      if ($("#syncReprints") && $("#syncReprints").checked) re = await Tools.syncReprints(cur);
      dirty = false;
      await reload();
      renderList();
      if (re) renderCard();
      return toast(re ? `Saved (and ${re} reprint${re === 1 ? "" : "s"})` : "Saved");
    }
    case "test": {
      if (dirty) {
        if (!window.confirm("Save this card first, then test it?")) return;
        await DB.put("cards", cur); dirty = false; await reload(); renderList();
      }
      window.open("index.html?test=" + encodeURIComponent(cur.id), "_blank");
      return;
    }
    case "dup": cur = { ...JSON.parse(JSON.stringify(cur)), id: DB.newId(), name: cur.name + " (copy)" }; dirty = true; renderList(); return renderCard();
    case "del": {
      const used = decks.filter((d) => [...d.ride, ...d.main].includes(cur.id)).map((d) => d.name);
      if (!window.confirm(used.length ? `Used in: ${used.join(", ")}. Delete anyway?` : `Delete ${cur.name}?`)) return;
      await DB.del("cards", cur.id);
      cur = null; dirty = false;
      await reload(); renderList(); return renderCard();
    }
  }
});

// Shrink uploaded images so the database stays small
function onImage(e) {
  const f = e.target.files[0];
  if (!f) return;
  const img = new Image();
  img.onload = () => {
    const scale = Math.min(1, 480 / img.width);
    const cv = document.createElement("canvas");
    cv.width = Math.round(img.width * scale);
    cv.height = Math.round(img.height * scale);
    cv.getContext("2d").drawImage(img, 0, 0, cv.width, cv.height);
    cur.image = cv.toDataURL("image/jpeg", 0.85);
    dirty = true;
    URL.revokeObjectURL(img.src);
    renderCard();
  };
  img.src = URL.createObjectURL(f);
}

// ---------- decks ----------
function renderDecks() {
  $("#deckList").innerHTML = decks.map((d) => {
    const bad = validateDeck(d, byId());
    return `<li data-id="${esc(d.id)}" class="${curDeck && curDeck.id === d.id ? "on" : ""}" title="${esc(bad.join(" · "))}">${esc(d.name)}<span class="x"><span class="fmt">${esc(FORMATS[formatOf(d)].label)}</span> ${bad.length ? "⚠" : "✓"} ${d.main.length}</span></li>`;
  }).join("") || `<li class="muted">No decks</li>`;
  renderDeckForm();
}
$("#deckList").addEventListener("click", (e) => {
  const li = e.target.closest("[data-id]");
  if (!li) return;
  curDeck = JSON.parse(JSON.stringify(decks.find((d) => d.id === li.dataset.id)));
  renderDecks();
});
$("#newDeck").addEventListener("click", () => {
  quick.open = false;
  const format = lastFormat();
  curDeck = { id: DB.newId(), name: "New deck", format, energy: FORMATS[format].crest, ride: ["", "", "", ""], starter: "", main: [], g: [] };
  renderDecks();
});
// The deck builder is built once per deck, then patched: + / − only change counts, stats and
// the "In this deck" list; the card pictures in "Your cards" are never rebuilt for that.
function renderDeckForm() {
  const d = curDeck, root = $("#deckForm");
  const tab = $("#tab-decks");
  if (!d) {
    root._deck = null;
    tab.classList.remove("building");
    if (quick.open) return renderQuick();
    root.innerHTML = deckTiles();
    return;
  }
  tab.classList.add("building");
  const ids = byId();
  if (root._deck !== d || !root.querySelector("#dkPool")) { // new deck object (picked, created, built) → fresh form
    root._deck = d;
    root._poolKey = root._inKey = null;
    // three columns (DD2-style): card preview + deck data | the deck | your cards
    root.innerHTML = `<div class="dkb">
      <aside class="dkb-left"><div class="dkb-prev" id="dkPrev"><p class="muted">Point at a card to see it here.</p></div><div class="dkb-chart" id="dkChart"></div></aside>
      <section class="dkb-mid">
        <div class="dkb-head"><button type="button" id="dkBack" class="ghost" title="Back to all decks">Back to decks</button><h2 id="dkTitle"></h2></div>
        <details class="dkb-set" ${d.main.length ? "" : "open"}><summary>Deck settings</summary>
        <div class="fgrid">
          <label>Deck name <input type="text" id="deckName" value="${esc(d.name)}"></label>
          <label>Format <select id="deckFormat">${Object.entries(FORMATS).map(([k, F]) => `<option value="${k}" title="${esc(F.sub)}" ${formatOf(d) === k ? "selected" : ""}>${esc(F.label)}</option>`).join("")}</select></label>
          <label class="chk" id="deckGRow"><input type="checkbox" id="deckGUnlock" ${d.gUnlock ? "checked" : ""}> My ride deck unlocks a G deck (listed combinations only)</label>
          <label class="chk" id="deckEnergyRow"><input type="checkbox" id="deckEnergy" ${d.energy ? "checked" : ""}> Energy Generator crest (5th ride deck card: +3 energy each ride phase, max 10)</label>
        </div></details>
        <div class="slvpick" id="slvPick">${typeof Sleeves !== "undefined" ? Sleeves.pickerHTML(d.sleeve || "") : ""}</div>
        <h4 id="dkRideTitle">Ride deck</h4>
        <div class="ridegrid" id="dkRide"></div>
        <div id="dkStats"></div>
        <div class="btnrow"><button id="saveDeck" class="go">Save deck</button><button id="delDeck" class="del">Delete deck</button></div>
        <h4 id="dkInTitle"></h4>
        <div class="pool deck" id="dkIn"></div>
      </section>
      <section class="dkb-right">
        <h4 id="dkPoolTitle"></h4>
        <div class="tools">
          <input id="poolQ" placeholder="Search name…" value="${esc(poolF.q)}">
          <select id="poolG"><option value="">All grades</option>${["0", "1", "2", "3"].map((g) => `<option ${poolF.g === g ? "selected" : ""}>${g}</option>`).join("")}<option value="4" ${poolF.g === "4" ? "selected" : ""}>G units (4)</option><option value="o" ${poolF.g === "o" ? "selected" : ""}>Orders</option></select>
          <select id="poolN" title="Clan / nation"></select>
          <select id="poolR" title="Race"></select>
        </div>
        <div class="pool cards" id="dkPool"></div>
      </section></div>`;
  }
  const cnt = {};
  if (!d.g) d.g = [];
  [...d.main, ...d.g].forEach((id) => (cnt[id] = (cnt[id] || 0) + 1));
  const mainCards = d.main.map((id) => ids[id]).filter(Boolean);
  const statCards = FORMATS[formatOf(d)].rideDeck ? [...mainCards, ...(d.ride || []).map((id) => ids[id]).filter(Boolean)] : mainCards;
  const errs = [...validateDeck(d, ids), ...ownErrors(d, ids)];
  setHTML($("#dkTitle"), esc(d.name));
  const F = FORMATS[formatOf(d)];
  $("#deckEnergyRow").hidden = !F.crest;
  $("#deckGRow").hidden = F.gDeck !== "unlock";
  const gOn = gDeckAllowed(d);
  if (!F.crest) d.energy = false;
  setHTML($("#dkRideTitle"), F.rideDeck ? "Ride deck (grade 0–3 + crest)" : "First vanguard (a grade 0 from your 50 cards)");
  // Ride deck slots / first vanguard slot: buttons that open the big picture picker
  const slotBtn = (attr, label, c, empty) => `<button type="button" class="ridepick" ${attr} title="Click to choose"><span class="rl">${label}</span>
      <div class="rideface">${c ? face(c) : `<div class="ph empty">${empty}</div>`}</div><span class="tn">${c ? esc(c.name) : "Click to choose"}</span></button>`;
  setHTML($("#dkRide"), F.rideDeck
    ? [0, 1, 2, 3].map((g) => slotBtn(`data-ride="${g}"`, `Grade ${g}`, ids[(d.ride || [])[g]], `＋ G${g}`)).join("")
    : slotBtn("data-starter", "First vanguard", ids[d.starter], "＋ G0"));
  setHTML($("#dkStats"), `<div class="stats">
      <span class="pile">Main ${mainCards.length}/50</span>
      <span class="pile">Triggers ${statCards.filter((c) => c.trigger).length}/16</span>
      <span class="pile">Heal ${statCards.filter((c) => c.trigger === "heal").length}/4</span>
      <span class="pile">Sentinel ${statCards.filter((c) => c.sentinel).length}/4</span>
      ${[0, 1, 2, 3].map((g) => `<span class="pile">G${g}: ${mainCards.filter((c) => c.type !== "order" && c.grade === g).length}</span>`).join("")}
      <span class="pile">Orders ${mainCards.filter((c) => c.type === "order").length}</span>
      ${gOn || d.g.length ? `<span class="pile">G deck ${d.g.length}/16</span>` : ""}
    </div>
    ${errs.length ? `<ul class="errs">${errs.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>` : `<p class="okmsg">✓ Deck is legal</p>`}`);
  setHTML($("#dkChart"), deckChart(statCards, mainCards));
  // In this deck: rebuilt only when a card is added or removed completely, otherwise counts are patched
  const inDeck = [...new Set([...d.main, ...d.g])].map((id) => ids[id]).filter(Boolean)
    .sort((a, b) => (a.type === "order") - (b.type === "order") || a.grade - b.grade || a.name.localeCompare(b.name));
  setHTML($("#dkInTitle"), `In this deck (${d.main.length}${d.g.length ? ` + G deck ${d.g.length}` : ""})`);
  const inKey = inDeck.map((c) => c.id).join(",") + "|" + cardsVer;
  if (root._inKey !== inKey) {
    root._inKey = inKey;
    $("#dkIn").innerHTML = inDeck.map((c) => tile(c, cnt[c.id])).join("") || `<p class="muted">Empty. Add cards from the list below with +.</p>`;
  }
  // Your cards: rebuilt only when the filters or the card list change
  const poolKey = JSON.stringify(poolF) + "|" + cardsVer;
  if (root._poolKey !== poolKey) {
    root._poolKey = poolKey;
    poolF.n = fillPick($("#poolN"), "All clans", clanOf, poolF.n);
    poolF.r = fillPick($("#poolR"), "All races", "race", poolF.r);
    const pool = cards.filter((c) => cardMatches(c, poolF));
    const box = $("#dkPool"), scroll = box.scrollTop;
    setHTML($("#dkPoolTitle"), `Your cards (${pool.length})`);
    if (!pool.length) box.innerHTML = owned ? `<p class="muted">No cards match. You can only use cards you own: <a href="store.html">open packs in the Store</a>.</p>` : `<p class="muted">No cards match. Create cards in the Cards tab.</p>`;
    else fillChunked(box, pool, (c) => tile(c, deckCount(c.id)));
    box.scrollTop = scroll;
  }
  // Patch counts everywhere
  root.querySelectorAll(".tc[data-id]").forEach((t) => {
    const n = cnt[t.dataset.id] || 0, b = t.querySelector(".tb b"), pips = t.querySelector(".pips");
    if (b && b.textContent !== String(n)) b.textContent = n;
    const p = n > 4 ? "◆".repeat(n) : "◆".repeat(n) + "◇".repeat(4 - n); // copies in the deck, like four slots
    if (pips && pips.textContent !== p) pips.textContent = p;
    t.classList.toggle("in", n > 0);
  });
}
// Deck data (DD2-style): a bar per grade, then counts per trigger type, sentinels and orders
function deckChart(statCards, mainCards) {
  const units = statCards.filter((c) => c.type !== "order");
  const gr = [0, 1, 2, 3, 4].map((g) => units.filter((c) => Math.min(4, Math.max(0, +c.grade || 0)) === g).length);
  const max = Math.max(1, ...gr);
  const trig = ["crit", "draw", "front", "heal", "over", "stand"].map((t) => [t, statCards.filter((c) => c.trigger === t).length]).filter(([t, n]) => n || ["crit", "draw", "front", "heal"].includes(t));
  return `<h4>Deck data</h4><div class="dch-bars">${gr.map((n, g) => `<div class="dch-b"><b>${n}</b><span class="dch-bar"><i style="--h:${(n / max).toFixed(3)}"></i></span><small>G${g}${g === 4 ? "+" : ""}</small></div>`).join("")}</div>
    <div class="dch-t">${trig.map(([t, n]) => `<span class="t-${t}" title="${esc(TRIG[t].name)}">${typeof TrigIcon !== "undefined" ? TrigIcon.mini(t) : TRIG[t].icon} <b>${n}</b></span>`).join("")}<span title="Sentinels">◆ <b>${statCards.filter((c) => c.sentinel).length}</b></span><span title="Orders">ORD <b>${mainCards.filter((c) => c.type === "order").length}</b></span></div>`;
}
// The deck list without an open deck: one tile per deck (key card, format ribbon, name, legal), "+" makes a new one
function deckTiles() {
  const ids = byId();
  const keyCard = (d) => ids[(d.ride || [])[3]] || d.main.map((x) => ids[x]).find((c) => c && +c.grade === 3) || ids[d.starter] || ids[(d.ride || [])[0]] || ids[d.main[0]];
  return `<div class="dtiles"><button type="button" class="dtile new" data-newdeck><span class="dt-plus">＋</span><span class="dt-name">New deck</span></button>${decks.map((d) => {
    const k = keyCard(d), bad = validateDeck(d, ids).length, f = formatOf(d);
    return `<button type="button" class="dtile" data-open="${esc(d.id)}"><span class="dt-fmt f-${esc(f)}">${esc(FORMATS[f].label)}</span><span class="dt-pic">${k ? face(k) : ""}</span><span class="dt-name">${esc(d.name)}</span><span class="dt-ok ${bad ? "warn" : "ok"}">${bad ? `Needs work: ${d.main.length}/50` : "✓ Legal"}</span></button>`;
  }).join("")}</div>`;
}
// the big card preview on the left of the builder: the card under the pointer
let prevId = null;
function showDeckPreview(c) {
  const box = $("#dkPrev");
  if (!box || !c) return;
  const pic = c.image || (c.source && c.source.imageWeb) ? foilWrap(c, imgTag(c.image || c.source.imageWeb, c.source && c.source.imageWeb !== c.image ? c.source.imageWeb || "" : "", c.name), true) : face(c);
  box.innerHTML = `${pic}<h3>${esc(c.name)}</h3><p class="statline">${esc(cardStatLine(c))}</p>${c.text ? `<p class="pre">${esc(c.text)}</p>` : ""}`;
}
$("#deckForm").addEventListener("mouseover", (e) => {
  const t = e.target.closest(".tc[data-id]") || e.target.closest(".ridepick[data-ride]");
  if (!t) return;
  const id = t.dataset.id || (curDeck && (curDeck.ride || [])[+t.dataset.ride]);
  if (!id || id === prevId) return;
  prevId = id;
  showDeckPreview(byId()[id]);
});
$("#deckForm").addEventListener("click", (e) => {
  const open = e.target.closest("[data-open]"), nw = e.target.closest("[data-newdeck]"), back = e.target.closest("#dkBack");
  if (open) { curDeck = JSON.parse(JSON.stringify(decks.find((d) => d.id === open.dataset.open))); prevId = null; return renderDecks(); }
  if (nw) return $("#newDeck").click();
  if (back) {
    const saved = decks.find((d) => d.id === curDeck.id);
    if ((!saved || JSON.stringify(saved) !== JSON.stringify(curDeck)) && !confirm("Leave this deck without saving your changes?")) return;
    curDeck = null; prevId = null; renderDecks();
  }
});
// Big lists are drawn 48 tiles per task so a frame never waits on hundreds of tiles at once.
function fillChunked(box, items, html) {
  const t = (box._chunk = (box._chunk || 0) + 1), N = 48; // a newer fill of the same box cancels this one
  box.innerHTML = items.slice(0, N).map(html).join("");
  let i = N;
  const next = () => {
    if (t !== box._chunk || !box.isConnected || i >= items.length) return;
    box.insertAdjacentHTML("beforeend", items.slice(i, i + N).map(html).join(""));
    i += N;
    setTimeout(next, 0);
  };
  setTimeout(next, 0);
}
// copies of one card id in a deck (ride deck + main + G deck)
const copiesIn = (d, id) => [...(d.ride || []), ...d.main, ...(d.g || [])].filter((x) => x === id).length;
function ownErrors(d, ids) {
  if (!owned) return [];
  return [...new Set([...(d.ride || []), ...d.main, ...(d.g || [])].filter(Boolean))]
    .filter((id) => copiesIn(d, id) > (owned[id] || 0))
    .map((id) => `You own ${owned[id] || 0} × ${ids[id] ? ids[id].name : "a deleted card"} but the deck uses ${copiesIn(d, id)}`);
}
const deckCount = (id) => (curDeck ? [...curDeck.main, ...(curDeck.g || [])].filter((x) => x === id).length : 0);
const lastFormat = () => { try { const f = localStorage.getItem("vt-last-format"); return FORMATS[f] ? f : DEFAULT_FORMAT; } catch { return DEFAULT_FORMAT; } };
const rememberFormat = (f) => { try { localStorage.setItem("vt-last-format", f); } catch { /* storage blocked */ } };
// Deck builder filters, kept while switching decks
const poolF = { q: "", g: "", n: "", r: "" };
const hueOf = (s) => [...String(s || "x")].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) % 360, 7);
// Card face: the picture, or a coloured placeholder with grade, name and power
const face = (c) => c.image
  ? foilWrap(c, imgTag(c.image, c.source && c.source.imageWeb !== c.image ? c.source.imageWeb || "" : "", c.name))
  : `<div class="ph" style="--h:${hueOf(c.nation)}"><b>${c.type === "order" ? "ORDER" : "G" + c.grade}</b><span>${esc(c.name)}</span>${c.type !== "order" ? `<small>${(c.power || 0).toLocaleString("en-US")}</small>` : ""}</div>`;
// card details window (js/cardinfo.js): the ⓘ button on a deck builder tile, or right-click a tile
function showCardInfo(id) {
  const c = (typeof allCards !== "undefined" && allCards.find ? allCards.find((x) => x.id === id) : null) || cards.find((x) => x.id === id);
  if (c && typeof CardInfo !== "undefined") CardInfo.open(c, { rarity: c.rarity, owned: owned ? owned[c.id] || 0 : null, max: owned ? 4 : 0 });
}
document.addEventListener("click", (e) => { const b = e.target.closest("[data-ciid]"); if (b) { e.stopPropagation(); e.preventDefault(); showCardInfo(b.dataset.ciid); } }, true);
document.addEventListener("contextmenu", (e) => { const t = e.target.closest("#tab-decks .tc[data-id]"); if (t) { e.preventDefault(); showCardInfo(t.dataset.id); } });
const tile = (c, n) => `<div class="tc${n ? " in" : ""}" data-id="${esc(c.id)}" title="${esc(c.name)}${c.nation ? " · " + esc(c.nation) : ""}">
    <div class="face">${face(c)}${c.trigger ? `<span class="tg tgi">${typeof TrigIcon !== "undefined" ? TrigIcon.mini(c.trigger) : TRIG[c.trigger].icon}</span>` : ""}${c.sentinel ? `<span class="tg">◆</span>` : ""}<button class="ci-open" data-ciid="${esc(c.id)}" title="Card details" aria-label="Card details">i</button></div>
    <div class="tn">${esc(c.name)}</div>
    <div class="tb"><button data-dk="-" data-id="${esc(c.id)}" aria-label="Remove one">−</button><b>${n || 0}</b><button data-dk="+" data-id="${esc(c.id)}" aria-label="Add one">+</button></div>
    <div class="tpips"><span class="pips">${n > 4 ? "◆".repeat(n) : "◆".repeat(n || 0) + "◇".repeat(4 - (n || 0))}</span>${owned ? `<small class="own" title="Copies you own">own ×${owned[c.id] || 0}</small>` : ""}</div>
  </div>`;
// card sleeve: the choice goes into the deck (saved with "Save deck")
const repaintSleeves = () => { const b = $("#slvPick"); if (b && curDeck) b.innerHTML = Sleeves.pickerHTML(curDeck.sleeve || ""); };
$("#deckForm").addEventListener("click", (e) => {
  const b = e.target.closest("[data-slv]");
  if (!b || !curDeck) return;
  curDeck.sleeve = b.dataset.slv || "";
  repaintSleeves();
});
$("#deckForm").addEventListener("change", async (e) => {
  if (!e.target.matches("[data-slvadd]") || !curDeck) return;
  const n = await Sleeves.add([...e.target.files]);
  if (n < 0) alert("This browser's storage is full: the pictures could not be kept.");
  repaintSleeves();
});
$("#deckForm").addEventListener("input", (e) => {
  if (!curDeck) return;
  if (e.target.id === "deckName") { curDeck.name = e.target.value; setHTML($("#dkTitle"), esc(curDeck.name)); }
  if (e.target.id === "poolQ") { poolF.q = e.target.value; clearTimeout(poolQT); poolQT = setTimeout(renderDeckForm, 120); }
});
$("#deckForm").addEventListener("change", (e) => {
  if (!curDeck) return;
  if (e.target.id === "deckEnergy") { curDeck.energy = e.target.checked; renderDeckForm(); }
  if (e.target.id === "deckGUnlock") { curDeck.gUnlock = e.target.checked; renderDeckForm(); }
  if (e.target.id === "deckFormat") {
    curDeck.format = e.target.value;
    rememberFormat(curDeck.format);
    if (FORMATS[curDeck.format].crest && curDeck.energy === undefined) curDeck.energy = true;
    if (!curDeck.ride) curDeck.ride = ["", "", "", ""];
    renderDecks();
  }
  const pf = { poolG: "g", poolN: "n", poolR: "r" }[e.target.id];
  if (pf) { poolF[pf] = e.target.value; renderDeckForm(); }
});
$("#deckForm").addEventListener("click", async (e) => {
  const b = e.target.closest("button");
  if (!b || !curDeck) return;
  if (b.dataset.ride !== undefined) {
    const g = +b.dataset.ride, deck = curDeck;
    const others = deck.ride.filter((id, i) => id && i !== g).map((id) => byId()[id]).filter(Boolean);
    const c = await pickCard({ title: `Ride deck · grade ${g}`, list: rideChoices(g), clan: poolF.n || (others[0] ? clanOf(others[0]) : ""), current: deck.ride[g], allowClear: !!deck.ride[g] });
    if (c === undefined || curDeck !== deck) return;
    deck.ride[g] = c ? c.id : "";
    return renderDeckForm();
  }
  if (b.dataset.starter !== undefined) {
    const deck = curDeck, ids = byId();
    const inDeck = [...new Set(deck.main)].map((id) => ids[id]).filter((c) => c && c.grade === 0 && c.type !== "order");
    const list = inDeck.length ? inDeck : rideChoices(0);
    const c = await pickCard({ title: inDeck.length ? "First vanguard · grade 0 cards in this deck" : "First vanguard · grade 0 (add it to the deck too)", list, clan: poolF.n, current: deck.starter, allowClear: !!deck.starter });
    if (c === undefined || curDeck !== deck) return;
    deck.starter = c ? c.id : "";
    if (c && !deck.main.includes(c.id)) deck.main.push(c.id); // the first vanguard is one of the 50
    return renderDeckForm();
  }
  if (b.dataset.dk) {
    const c = byId()[b.dataset.id], list = c && c.type === "g" ? (curDeck.g = curDeck.g || []) : curDeck.main;
    if (b.dataset.dk === "+") {
      if (owned && copiesIn(curDeck, b.dataset.id) >= (owned[b.dataset.id] || 0)) return toast(`You own ${owned[b.dataset.id] || 0} of this card. Open packs in the Store for more.`, true);
      list.push(b.dataset.id);
    }
    else { const i = list.lastIndexOf(b.dataset.id); if (i >= 0) list.splice(i, 1); }
    return renderDeckForm();
  }
  if (b.id === "saveDeck") {
    const { _q, ...clean } = curDeck;
    await DB.put("decks", clean);
    await reload();
    renderDecks();
    toast(validateDeck(clean, byId()).length ? "Saved (deck is not legal yet)" : "Saved");
  }
  if (b.id === "delDeck" && window.confirm(`Delete deck ${curDeck.name}?`)) {
    await DB.del("decks", curDeck.id);
    curDeck = null;
    await reload();
    renderDecks();
  }
});

// ---------- card picker: big window with pictures + search ----------
// pickCard({title, list, clan, current}) → Promise<card | null | undefined>  (null = "clear", undefined = closed)
const picker = { list: [], resolve: null, q: "", n: "" };
function pickCard({ title, list, clan = "", current = "", allowClear = false }) {
  Object.assign(picker, { list, q: "", n: list.some((c) => clanOf(c) === clan) ? clan : "", current, allowClear });
  $("#pickTitle").textContent = title;
  $("#pickQ").value = "";
  const clans = [...new Set(list.map(clanOf).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  $("#pickN").innerHTML = `<option value="">All clans</option>` + clans.map((n) => `<option value="${esc(n)}">${esc(n)}</option>`).join("");
  $("#pickN").value = picker.n;
  $("#pickN").hidden = clans.length < 2;
  $("#pickClear").hidden = !allowClear;
  renderPicker();
  $("#picker").hidden = false;
  setTimeout(() => $("#pickQ").focus(), 0);
  return new Promise((res) => (picker.resolve = res));
}
function renderPicker() {
  const q = picker.q.toLowerCase();
  const shown = picker.list.filter((c) => (!picker.n || clanOf(c) === picker.n)
    && (!q || `${c.name} ${c.text || ""} ${c.race || ""}`.toLowerCase().includes(q)));
  $("#pickCount").textContent = `${shown.length} card${shown.length === 1 ? "" : "s"}`;
  const pickTile = (c) => `<button type="button" class="tc pickv${c.id === picker.current ? " in" : ""}" data-pick="${esc(c.id)}" title="${esc(c.name)}">
      <div class="face">${face(c)}${c.trigger ? `<span class="tg tgi">${typeof TrigIcon !== "undefined" ? TrigIcon.mini(c.trigger) : TRIG[c.trigger].icon}</span>` : ""}</div><div class="tn">${esc(c.name)}</div></button>`;
  if (!shown.length) $("#pickGrid").innerHTML = `<p class="muted">No cards match.</p>`;
  else fillChunked($("#pickGrid"), shown.slice(0, 300), pickTile);
}
function closePicker(result) {
  $("#picker").hidden = true;
  const r = picker.resolve;
  picker.resolve = null;
  if (r) r(result);
}
let pickT = 0;
$("#pickQ").addEventListener("input", (e) => { picker.q = e.target.value; clearTimeout(pickT); pickT = setTimeout(renderPicker, 100); });
$("#pickN").addEventListener("change", (e) => { picker.n = e.target.value; renderPicker(); });
$("#pickGrid").addEventListener("click", (e) => {
  const b = e.target.closest("[data-pick]");
  if (b) closePicker(picker.list.find((c) => c.id === b.dataset.pick));
});
$("#pickQ").addEventListener("keydown", (e) => { // Enter picks the first match
  if (e.key === "Enter") { clearTimeout(pickT); picker.q = e.target.value; renderPicker(); const b = $("#pickGrid [data-pick]"); if (b) b.click(); }
});
$("#pickClose").addEventListener("click", () => closePicker(undefined));
$("#pickClear").addEventListener("click", () => closePicker(null));
$("#picker").addEventListener("click", (e) => { if (e.target.id === "picker") closePicker(undefined); });
document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !$("#picker").hidden) closePicker(undefined); });
// Cards that can go in ride deck slot g (grade 0 may also be a trigger)
const rideChoices = (g) => cards.filter((c) => c.grade === g && (c.type === "unit" || (g === 0 && c.type === "trigger")));

// ---------- quick deck: builds a legal deck from your own cards of one clan ----------
const TRIG_MIX = {
  balanced: { label: "Balanced", sub: "8 Critical · 4 Draw · 4 Heal", want: { crit: 8, draw: 4, heal: 4 } },
  crit: { label: "Aggressive", sub: "8 Critical · 4 Front · 4 Heal", want: { crit: 8, front: 4, heal: 4 } }, // Standard caps each type at 8
  draw: { label: "Card advantage", sub: "4 Critical · 8 Draw · 4 Heal", want: { crit: 4, draw: 8, heal: 4 } },
  front: { label: "Front row", sub: "4 Critical · 8 Front · 4 Heal", want: { crit: 4, front: 8, heal: 4 } },
};
// Option menus. Each preset fills them in; you can change any of them afterwards.
const QUICK_OPTS = {
  grades: { label: "Grade split (34 non-trigger cards)", items: {
    std: { label: "Standard", sub: "G1 14 · G2 12 · G3 8", v: [14, 12, 8] },
    low: { label: "Low grades", sub: "G1 16 · G2 12 · G3 6", v: [16, 12, 6] },
    mid: { label: "Grade 2 heavy", sub: "G1 13 · G2 15 · G3 6", v: [13, 15, 6] },
    high: { label: "Grade 3 heavy", sub: "G1 12 · G2 12 · G3 10", v: [12, 12, 10] },
  } },
  sent: { label: "Sentinels (perfect guards)", items: {
    4: { label: "4", sub: "Safest" }, 2: { label: "2", sub: "Some" }, 0: { label: "None", sub: "More attackers" },
  } },
  prio: { label: "Pick cards with", items: {
    abil: { label: "Most abilities", sub: "Skills first" },
    link: { label: "Vanguard support", sub: "Cards that name your vanguard" },
    power: { label: "High power", sub: "Hit harder" },
    shield: { label: "High shield", sub: "Guard better" },
  } },
  copies: { label: "Copies of each card", items: {
    4: { label: "4 each", sub: "Most consistent" }, 3: { label: "3 each", sub: "Mix" }, 2: { label: "2 each", sub: "Most variety" },
  } },
  orders: { label: "Order cards", items: {
    0: { label: "None", sub: "" }, 2: { label: "Up to 2", sub: "" }, 4: { label: "Up to 4", sub: "" },
  } },
};
const QUICK_PRESETS = {
  standard: { label: "Standard", sub: "Solid, all-round deck", o: { mix: "balanced", grades: "std", sent: "4", prio: "abil", copies: "4", orders: "0" } },
  rush: { label: "Rush", sub: "Many attackers, high power", o: { mix: "crit", grades: "low", sent: "2", prio: "power", copies: "4", orders: "0" } },
  defend: { label: "Defensive", sub: "Big shields, draws, sentinels", o: { mix: "draw", grades: "std", sent: "4", prio: "shield", copies: "4", orders: "2" } },
  combo: { label: "Vanguard combo", sub: "Cards that support your vanguard", o: { mix: "balanced", grades: "high", sent: "4", prio: "link", copies: "4", orders: "2" } },
  variety: { label: "Variety", sub: "Many different cards", o: { mix: "balanced", grades: "std", sent: "4", prio: "abil", copies: "2", orders: "4" } },
};
const quick = { open: false, format: "", n: "", v: "", preset: "standard", over: true, energy: true, rideAuto: true, ride: ["", "", ""], ...QUICK_PRESETS.standard.o };
// The group a card belongs to in filters and Quick deck: its nation, or its clan for older cards
const clanOf = (c) => String(c.nation || c.clan || "").trim();
$("#quickDeck").addEventListener("click", () => {
  if (dirty && !window.confirm("Discard unsaved changes?")) return;
  curDeck = null;
  quick.open = true;
  renderDecks();
});

const chips = (name, items, value) => `<div class="chips-row" data-opt="${name}">${Object.entries(items).map(([k, it]) =>
  `<button type="button" class="chipbtn${String(value) === k ? " on" : ""}" data-val="${esc(k)}"><b>${esc(it.label)}</b>${it.sub ? `<small>${esc(it.sub)}</small>` : ""}</button>`).join("")}</div>`;

// Built once, then each section is patched (vanguard pictures stay put when you click options)
function renderQuick() {
  const root = $("#deckForm");
  const clans = uniq(clanOf).map((n) => {
    const cs = cards.filter((c) => clanOf(c) === n);
    return { n, units: cs.filter((c) => c.type === "unit").length, trig: cs.filter((c) => c.trigger).length, g3: cs.filter((c) => c.type === "unit" && c.grade === 3).length };
  }).filter((c) => c.g3 && c.n !== "-").sort((a, b) => b.units + b.trig - (a.units + a.trig));
  if (!clans.length) {
    root.innerHTML = `<h2>Quick deck</h2><p class="muted">No clan has a grade 3 unit yet. Import cards from the Card library, or fill in "Nation / clan" on your cards.</p>`;
    return;
  }
  if (!clans.some((c) => c.n === quick.n)) { quick.n = clans[0].n; quick.ride = ["", "", ""]; }
  const g3s = quickScore(cards.filter((c) => clanOf(c) === quick.n && c.type === "unit" && c.grade === 3), null, "abil");
  if (!g3s.some((c) => c.id === quick.v)) quick.v = g3s[0] ? g3s[0].id : "";
  const v = cards.find((c) => c.id === quick.v);
  const autoRide = v ? quickRide(quick, v) : [];
  if (!root.querySelector("#quick")) {
    root.innerHTML = `<div id="quick" class="quick">
      <h2>Quick deck</h2>
      <p class="muted">Choose how you want the deck built. Everything comes from <b>your own cards</b>, and the result opens in the deck builder so you can still change it before you press Save.</p>
      <h4>1 · Format and clan</h4>
      <div class="chips-row" data-qformat id="qkFormat"></div>
      <div class="fgrid"><label>Clan <select id="qkClan"></select></label></div>
      <h4 id="qkVTitle"></h4>
      <div class="pool deck vpick" id="qkV"></div>
      <h4>3 · Deck style</h4>
      <div class="chips-row" data-preset id="qkStyle"></div>
      <details class="qkmore" ${quick.preset === "custom" ? "open" : ""}>
        <summary>Fine-tune (changes the style to Custom)</summary>
        <div id="qkOpts" class="qkopts"></div>
        <label class="chk"><input type="checkbox" id="qkOver"> Add 1 Over trigger if this clan has one (instead of 1 Critical)</label>
        <label class="chk"><input type="checkbox" id="qkEnergy"> Energy Generator crest</label>
      </details>
      <h4>4 · Ride deck</h4>
      <div class="chips-row" data-rideauto id="qkRideMode"></div>
      <div class="ridegrid" id="qkRide"></div>
      <div class="btnrow"><button id="qkBuild" class="go">Build deck</button><button id="qkCancel">Cancel</button></div>
    </div>`;
  }
  if (!FORMATS[quick.format]) quick.format = lastFormat();
  setHTML($("#qkFormat"), Object.entries(FORMATS).map(([k, F]) => `<button type="button" class="chipbtn${quick.format === k ? " on" : ""}" data-val="${k}"><b>${esc(F.label)}</b><small>${esc(F.sub)}</small></button>`).join(""));
  setHTML($("#qkClan"), clans.map((c) => `<option value="${esc(c.n)}">${esc(c.n)} · ${c.units} units, ${c.trig} triggers</option>`).join(""));
  $("#qkClan").value = quick.n;
  setHTML($("#qkVTitle"), `2 · Vanguard (${g3s.length})`);
  // vanguard pictures: rebuilt only when the clan changes; the selection is just a class
  setHTML($("#qkV"), g3s.map((c) => `<button type="button" class="tc pickv" data-v="${esc(c.id)}" title="${esc(c.name)}">
      <div class="face">${face(c)}</div><div class="tn">${esc(c.name)}</div></button>`).join(""));
  $("#qkV").querySelectorAll("[data-v]").forEach((b) => b.classList.toggle("in", b.dataset.v === quick.v));
  setHTML($("#qkStyle"), Object.entries(QUICK_PRESETS).map(([k, p]) =>
    `<button type="button" class="chipbtn big${quick.preset === k ? " on" : ""}" data-val="${k}"><b>${esc(p.label)}</b><small>${esc(p.sub)}</small></button>`).join(""));
  setHTML($("#qkOpts"), `<div class="qkopt"><span>Triggers</span>${chips("mix", TRIG_MIX, quick.mix)}</div>
      ${Object.entries(QUICK_OPTS).map(([k, o]) => `<div class="qkopt"><span>${esc(o.label)}</span>${chips(k, o.items, quick[k])}</div>`).join("")}`);
  $("#qkOver").checked = quick.over;
  $("#qkEnergy").checked = quick.energy;
  setHTML($("#qkRideMode"), `<button type="button" class="chipbtn${quick.rideAuto ? " on" : ""}" data-val="1"><b>Auto</b><small>Best fit for your vanguard</small></button>
      <button type="button" class="chipbtn${quick.rideAuto ? "" : " on"}" data-val="0"><b>I'll choose</b><small>Click a slot to pick</small></button>`);
  const rideSlot = (g) => {
    const c = cards.find((x) => x.id === (quick.rideAuto ? (autoRide[g] || {}).id : quick.ride[g])) || null;
    return `<button type="button" class="ridepick" data-qride="${g}" ${quick.rideAuto ? "disabled" : ""}><span class="rl">Grade ${g}</span>
      <div class="rideface">${c ? face(c) : `<div class="ph empty">G${g}</div>`}</div><span class="tn">${c ? esc(c.name) : "Pick a card"}</span></button>`;
  };
  setHTML($("#qkRide"), `${[0, 1, 2].map(rideSlot).join("")}
      <div class="ridepick" aria-disabled="true"><span class="rl">Grade 3</span><div class="rideface">${v ? face(v) : `<div class="ph empty">G3</div>`}</div><span class="tn">${v ? esc(v.name) : ""}</span></div>`);
  $("#qkBuild").disabled = !quick.v;
}
$("#deckForm").addEventListener("change", (e) => {
  if (!e.target.closest("#quick")) return;
  const id = e.target.id;
  if (id === "qkClan") { quick.n = e.target.value; quick.v = ""; quick.ride = ["", "", ""]; renderQuick(); }
  if (id === "qkOver") quick.over = e.target.checked;
  if (id === "qkEnergy") quick.energy = e.target.checked;
});
$("#deckForm").addEventListener("click", async (e) => {
  if (!e.target.closest("#quick")) return;
  const pv = e.target.closest("[data-v]");
  if (pv) { quick.v = pv.dataset.v; return renderQuick(); }
  const chip = e.target.closest(".chipbtn");
  if (chip) {
    const row = chip.closest(".chips-row"), val = chip.dataset.val;
    if (row.hasAttribute("data-qformat")) { quick.format = val; rememberFormat(val); }
    else if (row.hasAttribute("data-preset")) Object.assign(quick, { preset: val }, QUICK_PRESETS[val].o);
    else if (row.hasAttribute("data-rideauto")) {
      quick.rideAuto = val === "1";
      if (!quick.rideAuto && !quick.ride.some(Boolean)) { const v = cards.find((c) => c.id === quick.v); if (v) quick.ride = quickRide(quick, v).map((c) => (c ? c.id : "")); }
    } else { quick[row.dataset.opt] = val; quick.preset = "custom"; }
    renderQuick();
    return;
  }
  const rp = e.target.closest("[data-qride]");
  if (rp && !quick.rideAuto) {
    const g = +rp.dataset.qride;
    const c = await pickCard({ title: `Ride deck · grade ${g}`, list: rideChoices(g), clan: quick.n, current: quick.ride[g] });
    if (c) { quick.ride[g] = c.id; renderQuick(); }
    return;
  }
  if (e.target.id === "qkCancel") { quick.open = false; return renderDecks(); }
  if (e.target.id === "qkBuild") {
    const r = quickBuild(quick);
    curDeck = r.deck;
    quick.open = false;
    renderDecks();
    const errs = validateDeck(curDeck, byId());
    toast(errs.length ? `Built, but not legal yet: ${errs[0]}${r.notes.length ? " · " + r.notes[0] : ""}` : "Deck built! Check it, then press Save deck.", errs.length > 0);
  }
});

// Sort best first. prio: abil | link | power | shield
function quickScore(list, v, prio = "abil") {
  const vName = v ? v.name.toLowerCase() : "", vText = v ? String(v.text || "").toLowerCase() : "";
  const link = (c) => (v && c.id !== v.id && String(c.text || "").toLowerCase().includes(vName) ? 3 : 0)
    + (v && c.id !== v.id && vText.includes(c.name.toLowerCase()) ? 3 : 0);
  const abil = (c) => (c.abilities || []).length * 2 + (c.text ? 1 : 0);
  const sc = {
    abil: (c) => abil(c) + link(c) + (c.power || 0) / 10000 + (/ride deck/i.test(c.text || "") ? 1 : 0),
    link: (c) => link(c) * 3 + abil(c) + (c.power || 0) / 10000,
    power: (c) => (c.power || 0) / 1000 + abil(c) * 0.5 + link(c),
    shield: (c) => (c.shield || 0) / 1000 + abil(c) * 0.5 + link(c),
  }[prio] || ((c) => abil(c));
  return [...list].sort((a, b) => sc(b) - sc(a) || a.name.localeCompare(b.name));
}
// Ride line chosen automatically: grade 0 starter (non-trigger if possible), best grade 1 and 2 for the vanguard
function quickRide(o, v) {
  const clan = cards.filter((c) => clanOf(c) === o.n && !c.needsTrigger);
  return [0, 1, 2].map((g) => {
    const units = quickScore(clan.filter((c) => c.grade === g && c.type === "unit"), v, "link");
    return units[0] || (g === 0 ? quickScore(clan.filter((c) => c.grade === 0 && c.type === "trigger"), v)[0] : null) || null;
  });
}
function quickBuild(o) {
  const v = cards.find((c) => c.id === o.v);
  const clan = cards.filter((c) => clanOf(c) === o.n && !c.needsTrigger && c.type !== "g");
  const notes = [];
  const copies = {}; // name -> copies used (ride deck + main), max 4
  const used = (c) => copies[c.name.toLowerCase()] || 0;
  const use = (c, k) => { copies[c.name.toLowerCase()] = used(c) + k; };
  const ride = o.rideAuto ? quickRide(o, v) : [0, 1, 2].map((g) => cards.find((c) => c.id === o.ride[g]) || quickRide(o, v)[g]);
  ride.forEach((c, g) => { if (!c) notes.push(`No grade ${g} unit for the ride deck`); });
  ride.push(v);
  ride.forEach((c) => c && use(c, 1));
  const main = [];
  const cap = +o.copies || 4;
  // take up to n from list; first pass keeps to `cap` copies per name, second pass allows 4 if still short
  const take = (list, n, perName = cap) => {
    for (const lim of perName < 4 ? [perName, 4] : [4]) {
      for (const c of list) {
        if (n <= 0) break;
        const k = Math.min(lim - used(c), 4 - used(c), n);
        if (k > 0) { for (let i = 0; i < k; i++) main.push(c.id); use(c, k); n -= k; }
      }
    }
    return n;
  };
  const sc = (list) => quickScore(list, v, o.prio);
  // Triggers: 16, heal max 4, over max 1
  const trigOf = (t) => sc(clan.filter((c) => c.trigger === t));
  const want = { ...TRIG_MIX[o.mix].want };
  // triggers in the ride deck (e.g. a trigger starter) count toward the 16 (CR 8.1.6)
  let trigLeft = 16;
  for (const rc of ride) if (rc && rc.trigger) { trigLeft--; if (want[rc.trigger] > 0) want[rc.trigger]--; else if (want.crit > 0) want.crit--; else want[Object.keys(want).find((k) => want[k] > 0)]--; }
  if (o.over && trigOf("over").length) { take(trigOf("over"), 1); trigLeft--; if (want.crit) want.crit--; else want[Object.keys(want)[0]]--; }
  for (const [t, n] of Object.entries(want)) trigLeft -= n - take(trigOf(t), n);
  if (trigLeft > 0) {
    for (const t of ["crit", "draw", "front"]) if (trigLeft > 0) trigLeft = take(trigOf(t), trigLeft);
    if (trigLeft > 0) notes.push(`Only ${16 - trigLeft}/16 trigger units in this clan (import more sets or set trigger types ⚠)`);
  }
  const extra = Math.max(0, trigLeft); // missing triggers are replaced by grade 1 units so the deck still has 50
  const [G1, G2, G3] = (QUICK_OPTS.grades.items[o.grades] || QUICK_OPTS.grades.items.std).v;
  const units = (g) => sc(clan.filter((c) => c.type === "unit" && c.grade === g));
  // Orders come out of the grade 1 slots
  const nOrders = Math.min(+o.orders || 0, 4);
  const ordersTaken = nOrders - take(sc(clan.filter((c) => c.type === "order")), nOrders, 2);
  let g1 = G1 + extra - ordersTaken;
  const nSent = Math.min(+o.sent || 0, 4);
  g1 -= nSent - take(units(1).filter((c) => c.sentinel), nSent, 4);
  let short = take(units(1).filter((c) => !c.sentinel), g1);
  short = take(units(2), G2 + short);
  const vAdded = 3 - take([v], 3, 4);    // the vanguard: 4 copies in total (1 in the ride deck)
  short = take(units(3).filter((c) => c.id !== v.id), G3 - vAdded + short);
  if (short > 0) short = take([...units(1).filter((c) => !c.sentinel), ...units(2)], short);
  if (short > 0) short = take(sc(clan.filter((c) => c.type === "order")), short);
  if (short > 0) short = take(units(1).filter((c) => c.sentinel), short, 4);
  if (short > 0) notes.push(`${short} card(s) short of 50`);
  let deck = { id: DB.newId(), name: `${o.n} · ${v.name}`.slice(0, 60), format: o.format || DEFAULT_FORMAT, energy: !!o.energy, ride: ride.map((c) => (c ? c.id : "")), starter: "", main, g: [] };
  if (gDeckAllowed(deck)) {
    const gs = cards.filter((c) => c.type === "g" && clanOf(c) === o.n);
    const order = [...quickScore(gs.filter((c) => c.gKind !== "guardian"), v, o.prio), ...quickScore(gs.filter((c) => c.gKind === "guardian"), v, o.prio)];
    for (const c of order) for (let i = 0; i < 4 && deck.g.length < 16; i++) deck.g.push(c.id);
  }
  const F = FORMATS[deck.format] || FORMATS.standard;
  if (!F.crest) deck.energy = false;
  if (!F.rideDeck) {
    // No ride deck: the ride line joins the 50 (one copy each, already counted in the 4-copy limit)
    // and the grade 0 becomes the first vanguard; 4 extra cards from the end of the list make room.
    const rideIds = deck.ride.filter(Boolean), ids = byId();
    const m = [...main, ...rideIds];
    for (let i = m.length - 1; i >= 0 && m.length > 50; i--) {
      const c = ids[m[i]];
      if (c && !c.trigger && !c.sentinel && !rideIds.includes(m[i])) m.splice(i, 1);
    }
    deck = { ...deck, main: m, starter: rideIds[0] || "", ride: ["", "", "", ""] };
  }
  return { deck, notes };
}

// ---------- backup ----------
$("#exportBtn").addEventListener("click", async () => {
  const data = await DB.exportAll();
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([JSON.stringify(data)], { type: "application/json" }));
  a.download = `vanguard-cards-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  URL.revokeObjectURL(a.href);
});
$("#importFile").addEventListener("change", async (e) => {
  const f = e.target.files[0];
  if (!f) return;
  try {
    const data = JSON.parse(await f.text());
    const replace = $("#importReplace").checked;
    if (replace && !window.confirm("Replace ALL current cards and decks?")) return;
    await DB.importAll(data, replace);
    await reload();
    renderList();
    toast(`Imported ${data.cards.length} cards, ${(data.decks || []).length} decks`);
  } catch (err) { toast(err.message, true); }
  e.target.value = "";
});

// ---------- CSV ----------
function download(name, text, type) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name;
  a.click();
  URL.revokeObjectURL(a.href);
}
$("#csvTemplate").addEventListener("click", () => {
  const ex = [CSV_COLUMNS.join(","),
    'Example Dragon,unit,3,13000,0,1,,,yes,Dragon Empire,Flame Dragon,example.png,"[AUTO](VC):When this unit attacks, [COST][Counter-Blast 1], this unit gets [Power]+10000 until end of that battle."',
    'Example Imp,trigger,0,5000,15000,1,critical,,,Dragon Empire,Elemental,,',
    'Example Wall,unit,1,6000,0,1,,yes,,Dragon Empire,,,"[AUTO]:When this unit is placed on (GC), [COST][discard a card from hand], choose one of your units, and that unit cannot be hit until end of that battle."'];
  download("vanguard-cards-template.csv", "\ufeff" + ex.join("\n"), "text/csv");
});
$("#csvFile").addEventListener("change", async (e) => {
  const f = e.target.files[0];
  if (!f) return;
  try {
    const rows = parseCSV((await f.text()).replace(/^\ufeff/, "")).filter((r) => r.name);
    if (!rows.length) throw new Error("No rows with a name column found");
    const byName = Object.fromEntries(cards.map((c) => [c.name.toLowerCase(), c]));
    let added = 0, updated = 0, abil = 0;
    for (const r of rows) {
      const card = cardFromRow(r, $("#csvGuess").checked);
      if (card.image && !/[\/:]/.test(card.image)) card.image = "images/" + card.image;
      const old = byName[card.name.toLowerCase()];
      if (old) {
        if (!card.abilities.length) card.abilities = old.abilities || [];
        if (!card.image) card.image = old.image;
        await DB.put("cards", { ...old, ...card, id: old.id });
        updated++;
      } else { await DB.put("cards", { ...card, id: DB.newId() }); added++; }
      abil += card.abilities.length;
    }
    await reload();
    renderList();
    $("#csvResult").innerHTML = `<p class="okmsg">✓ ${added} added, ${updated} updated, ${abil} abilities built from text. Open the cards to check the abilities.</p>`;
  } catch (err) { toast(err.message, true); }
  e.target.value = "";
});

// ---------- online cards (tcgapi.dev) ----------
const api = { mode: null, q: "", setId: "", page: 1, items: [], setsLoaded: false };
function showQuota() {
  const l = TcgApi.limit();
  $("#apiQuota").hidden = !l;
  if (l) $("#apiQuota").textContent = `Requests left today: ${l.daily_remaining ?? "?"} / ${l.daily_limit ?? "?"}`;
}
function apiError(e) { $("#apiResults").innerHTML = `<p class="errs">${esc(e.message)}</p>`; showQuota(); }
(() => { const st = TcgApi.settings(); $("#apiKey").value = st.key; $("#apiRelay").value = st.relay; })();

$("#apiSave").addEventListener("click", async () => {
  TcgApi.save($("#apiKey").value, $("#apiRelay").value);
  $("#apiStatus").textContent = "Testing the connection…";
  try {
    const g = await TcgApi.games();
    const vg = (g.data || []).find((x) => /vanguard/i.test(x.slug || x.name));
    $("#apiStatus").innerHTML = `<span class="okmsg">✓ Relay works.</span> ${vg ? `${vg.card_count} Vanguard cards available.` : ""} The key is checked on your first search.`;
  } catch (e) { $("#apiStatus").innerHTML = `<span class="errs">${esc(e.message)}</span>`; }
  showQuota();
});

$("#apiSets").addEventListener("focus", async () => {
  if (api.setsLoaded) return;
  api.setsLoaded = true;
  const sel = $("#apiSets");
  sel.innerHTML = `<option value="">Loading sets…</option>`;
  try {
    const r = await TcgApi.sets();
    const sets = (r.data || []).slice().sort((a, b) => String(b.published_on || b.release_date || "").localeCompare(String(a.published_on || a.release_date || "")));
    sel.innerHTML = `<option value="">Pick a set…</option>` + sets.map((x) => `<option value="${esc(x.id)}">${esc(x.name)}${x.card_count ? ` (${x.card_count})` : ""}</option>`).join("");
  } catch (e) { api.setsLoaded = false; sel.innerHTML = `<option value="">Load sets (1 request)</option>`; apiError(e); }
  showQuota();
});
$("#apiSets").addEventListener("change", () => {
  const id = $("#apiSets").value;
  if (!id) return;
  Object.assign(api, { mode: "set", setId: id, page: 1, items: [] });
  $("#apiTitle").textContent = $("#apiSets").selectedOptions[0].textContent;
  apiLoad();
});
$("#apiSearch").addEventListener("click", () => {
  const q = $("#apiQ").value.trim();
  if (!q) return toast("Type a card name", true);
  Object.assign(api, { mode: "search", q, page: 1, items: [] });
  $("#apiTitle").textContent = `Results for "${q}"`;
  apiLoad();
});
$("#apiQ").addEventListener("keydown", (e) => { if (e.key === "Enter") $("#apiSearch").click(); });
$("#apiMore").addEventListener("click", () => { api.page++; apiLoad(); });

async function apiLoad() {
  if (api.page === 1) $("#apiResults").innerHTML = `<p class="muted">Loading…</p>`;
  try {
    const r = api.mode === "set" ? await TcgApi.setCards(api.setId, api.page) : await TcgApi.search(api.q, api.page);
    const got = (r.data || []).filter(isSingleCard);
    api.items.push(...got);
    const m = r.meta || {};
    const more = m.has_more ?? m.hasMore ?? (m.total ? api.items.length < m.total && (r.data || []).length > 0 : false);
    $("#apiMore").hidden = !more;
    renderApi();
  } catch (e) { apiError(e); }
  showQuota();
}
const hasAttrs = (d) => Object.keys(apiAttrs(d)).length > 0;
function renderApi() {
  const names = new Set(cards.map((c) => c.name.toLowerCase()));
  const useImg = $("#apiImages").checked;
  $("#apiImportAll").hidden = !api.items.length;
  if (!api.items.length) { $("#apiResults").innerHTML = `<p class="muted">No single cards found.</p>`; return; }
  $("#apiResults").innerHTML = api.items.map((d, i) => {
    const c = apiToCard(d);
    const have = names.has(c.name.toLowerCase());
    const stats = hasAttrs(d) ? `${c.type === "order" ? "Order" : "G" + c.grade} · ${c.power} · SH ${c.shield}${c.trigger ? " · " + TRIG[c.trigger].name : ""}` : "Stats load on import";
    return `<div class="oc${have ? " done" : ""}">
      ${useImg && d.image_url ? imgTag(d.image_url, "", c.name) : `<div class="noimg">No image</div>`}
      <b>${esc(c.name)}</b>
      <small>${esc([d.number, d.rarity, d.set_name].filter(Boolean).join(" · "))}</small>
      <small>${esc(stats)}</small>
      <button data-imp="${i}" class="${have ? "" : "go"}">${have ? "Update card" : "Import"}</button>
      <details><summary>Raw data</summary><pre>${esc(JSON.stringify(d.custom_attributes || d, null, 1))}</pre></details>
    </div>`;
  }).join("");
}
$("#apiImages").addEventListener("change", renderApi);

async function importApiItem(d) {
  if (!hasAttrs(d)) {
    const full = await TcgApi.card(d.id);
    d = { ...d, ...(full.data || {}) };
  }
  const c = apiToCard(d);
  if (!$("#apiImages").checked) c.image = "";
  const old = cards.find((x) => x.name.toLowerCase() === c.name.toLowerCase());
  if (old) {
    // keep abilities you already fixed by hand; refresh everything else
    await DB.put("cards", { ...old, ...c, id: old.id, abilities: (old.abilities || []).length ? old.abilities : c.abilities });
  } else {
    await DB.put("cards", { ...c, id: DB.newId() });
  }
  return c;
}
$("#apiResults").addEventListener("click", async (e) => {
  const b = e.target.closest("[data-imp]");
  if (!b) return;
  b.disabled = true; b.textContent = "Importing…";
  try {
    const c = await importApiItem(api.items[+b.dataset.imp]);
    await reload(); renderList(); renderApi();
    toast(`${c.name}: imported with ${c.abilities.length} abilit${c.abilities.length === 1 ? "y" : "ies"}. Check it in the Cards tab.`);
  } catch (err) { toast(err.message, true); b.disabled = false; b.textContent = "Import"; }
  showQuota();
});
$("#apiImportAll").addEventListener("click", async () => {
  const todo = api.items;
  const cost = todo.filter((d) => !hasAttrs(d)).length;
  if (!window.confirm(`Import ${todo.length} cards?${cost ? ` This uses about ${cost} API requests.` : ""}`)) return;
  let ok = 0;
  for (const d of todo) {
    try { await importApiItem(d); ok++; } catch (err) { toast(`Stopped after ${ok}: ${err.message}`, true); break; }
  }
  await reload(); renderList(); renderApi(); showQuota();
  toast(`Imported ${ok} cards. Check their abilities in the Cards tab.`);
});

// ---------- card library (CGS community files on GitHub) ----------
const cgs = { items: [], shown: 60, all: false, pick: {} };
const cgsKey = (d) => d.number || d.name;
function cgsStatus(m, bad) { $("#cgsStatus").innerHTML = bad ? `<span class="errs">${esc(m)}</span>` : esc(m); }
(async () => {
  try {
    const sets = await Cgs.allSets();
    $("#cgsSets").innerHTML = `<option value="">Pick a set…</option>` +
      sets.slice().reverse().map((x) => `<option value="${esc(x.code)}">${esc(x.name.replace(/^\[[^\]]*\]\s*/, "").replace(/^Cardfight!! Vanguard\s*/i, ""))}</option>`).join("");
  } catch (e) { $("#cgsSets").innerHTML = `<option value="">Couldn't load sets</option>`; cgsStatus(e.message, true); }
})();
$("#cgsSets").addEventListener("change", async () => {
  const code = $("#cgsSets").value;
  if (!code) return;
  cgs.all = false;
  $("#cgsTitle").textContent = $("#cgsSets").selectedOptions[0].textContent;
  $("#cgsResults").innerHTML = `<p class="muted">Loading…</p>`;
  try { cgs.items = await Cgs.setCards(code); cgs.shown = 60; renderCgs(); }
  catch (e) { $("#cgsResults").innerHTML = ""; cgsStatus(e.message, true); }
});
$("#cgsAll").addEventListener("click", async () => {
  $("#cgsAll").disabled = true;
  try {
    cgs.items = await Cgs.everything((n, t) => cgsStatus(`Loading sets ${n}/${t}…`));
    cgs.all = true; cgs.shown = 60;
    cgsStatus(`${cgs.items.length.toLocaleString()} cards loaded. Type a name to search.`);
    $("#cgsTitle").textContent = "All sets";
    $("#cgsSets").value = "";
    renderCgs();
  } catch (e) { cgsStatus(e.message, true); }
  $("#cgsAll").disabled = false;
});
let cgsTimer;
$("#cgsQ").addEventListener("input", () => { clearTimeout(cgsTimer); cgsTimer = setTimeout(() => { cgs.shown = 60; renderCgs(); }, 200); });
$("#cgsType").addEventListener("change", () => { cgs.shown = 60; renderCgs(); });
$("#cgsImages").addEventListener("change", renderCgs);
(() => { try { $("#cgsLocal").checked = localStorage.getItem("vt-cgs-local") === "1"; } catch { /* storage blocked */ } })();
$("#cgsLocal").addEventListener("change", () => { try { localStorage.setItem("vt-cgs-local", $("#cgsLocal").checked ? "1" : "0"); } catch { /* storage blocked */ } renderCgs(); });
$("#cgsRelink").addEventListener("click", async () => {
  const todo = cards.filter((c) => c.source && c.source.from === "cgs" && c.source.setCode && c.source.number);
  const old = cards.filter((c) => c.source && c.source.from === "cgs" && !c.source.setCode).length;
  if (!todo.length) return toast(old ? "Re-import these cards once from the Card library so they know their set, then try again." : "No cards imported from the Card library yet.", true);
  if (!window.confirm(`Point ${todo.length} cards at pictures in vanguard_images?`)) return;
  for (const c of todo) await DB.put("cards", { ...c, image: cgsLocalImage(c.source.setCode, c.source.number), source: { ...c.source, imageWeb: c.source.imageWeb || (/^https?:/.test(c.image || "") ? c.image : "") } });
  await reload(); renderList();
  toast(`${todo.length} cards now use local pictures.${old ? ` ${old} older imports need a re-import first.` : ""}`);
});
$("#cgsMore").addEventListener("click", () => { cgs.shown += 60; renderCgs(); });

function cgsFiltered() {
  const q = $("#cgsQ").value.trim().toLowerCase(), t = $("#cgsType").value;
  const seen = new Set();
  return cgs.items.filter((d) => {
    if (!CGS_PLAYABLE.test(d.type)) return false;
    if (t && (t === "Order" ? !/Order/.test(d.type) : d.type !== t)) return false;
    if (q && !(`${d.name} ${d.clan}`.toLowerCase().includes(q))) return false;
    if (cgs.all) { const k = d.name.toLowerCase(); if (seen.has(k)) return false; seen.add(k); } // reprints: show once
    return true;
  });
}
function renderCgs() {
  const list = cgsFiltered();
  const names = new Set(cards.map((c) => c.name.toLowerCase()));
  const useImg = $("#cgsImages").checked;
  $("#cgsCount").hidden = !cgs.items.length;
  $("#cgsCount").textContent = `${list.length.toLocaleString()} cards`;
  $("#cgsImportAll").hidden = !list.length;
  if (!cgs.busy) $("#cgsImportAll").textContent = `Import all ${list.length.toLocaleString()}`;
  $("#cgsMore").hidden = list.length <= cgs.shown;
  if (!list.length) { $("#cgsResults").innerHTML = `<p class="muted">${cgs.items.length ? "No matching cards." : "Pick a set."}</p>`; return; }
  const trigOpts = (d) => {
    const v = cgs.pick[cgsKey(d)] ?? cgsTriggerGuess(d) ?? "";
    return `<select data-trig="${esc(cgsKey(d))}" class="${v ? "" : "warn"}"><option value="">? trigger</option>${Object.entries(TRIG).map(([k, x]) => `<option value="${k}" ${v === k ? "selected" : ""}>${esc(x.icon + " " + x.name)}</option>`).join("")}</select>`;
  };
  $("#cgsResults").innerHTML = list.slice(0, cgs.shown).map((d) => {
    const have = names.has(d.name.trim().toLowerCase());
    const stats = /Order/.test(d.type) ? d.type : `G${d.grade ?? "?"} · ${d.power ?? "-"} · SH ${d.shield ?? "-"}`;
    return `<div class="oc${have ? " done" : ""}">
      ${useImg && d.image_url ? ($("#cgsLocal").checked ? imgTag(cgsLocalImage(d._set, d.number), d.image_url, d.name) : imgTag(d.image_url, "", d.name)) : `<div class="noimg">No image</div>`}
      <b>${esc(d.name)}</b>
      <small>${esc([d.number, d.clan].filter(Boolean).join(" · "))}</small>
      <small>${esc(stats)}</small>
      ${d.type === "Trigger Unit" ? trigOpts(d) : ""}
      <button data-cgs="${esc(cgsKey(d))}" class="${have ? "" : "go"}">${have ? "Update card" : "Import"}</button>
      <details><summary>Card text</summary><pre>${esc(d.effect || "(no text)")}</pre></details>
    </div>`;
  }).join("");
}
$("#cgsResults").addEventListener("change", (e) => {
  const s = e.target.closest("[data-trig]");
  if (!s) return;
  cgs.pick[s.dataset.trig] = s.value;
  s.classList.toggle("warn", !s.value);
});
// byName: optional Map(lower-case name -> saved card), kept up to date during a bulk import
async function importCgsItem(d, byName) {
  const picked = cgs.pick[cgsKey(d)];
  const c = cgsToCard(d, picked === undefined ? undefined : (picked || null));
  if (!$("#cgsImages").checked) c.image = "";
  else if ($("#cgsLocal").checked) c.image = cgsLocalImage(d._set, d.number);
  if (d.image_url) c.source.imageWeb = d.image_url; // backup picture when the local file is missing (e.g. on the website)
  const key = c.name.toLowerCase();
  const old = byName ? byName.get(key) : cards.find((x) => x.name.toLowerCase() === key);
  let saved;
  if (old) {
    const keep = { abilities: (old.abilities || []).length ? old.abilities : c.abilities };
    if (old.trigger && !c.trigger) { keep.trigger = old.trigger; keep.needsTrigger = false; } // don't wipe a type you set by hand
    saved = { ...old, ...c, ...keep, id: old.id };
  } else {
    saved = { ...c, id: DB.newId() };
  }
  await DB.put("cards", saved);
  if (byName) byName.set(key, saved);
  return c;
}
$("#cgsResults").addEventListener("click", async (e) => {
  const b = e.target.closest("[data-cgs]");
  if (!b) return;
  const d = cgsFiltered().find((x) => cgsKey(x) === b.dataset.cgs);
  if (!d) return;
  b.disabled = true; b.textContent = "Importing…";
  try {
    const c = await importCgsItem(d);
    await reload(); renderList(); renderCgs();
    toast(`${c.name}: imported with ${c.abilities.length} abilit${c.abilities.length === 1 ? "y" : "ies"}${c.needsTrigger ? ". ⚠ Set its trigger type" : ""}. Check it in the Cards tab.`, c.needsTrigger);
  } catch (err) { toast(err.message, true); b.disabled = false; b.textContent = "Import"; }
});
// Imports every card in the current list (set / search / type filter). Click again while running to stop.
// ---------- Import everything: all sets → game cards with their printings ----------
$("#cgsEverything").addEventListener("click", async () => {
  const btn = $("#cgsEverything"), st = $("#cgsEvStatus");
  if (cgs.busy) { cgs.stop = true; btn.textContent = "Stopping…"; return; }
  if (!window.confirm("Import every set (about 14,600 cards)? It takes a few minutes. You can keep using the page; the button stops it.")) return;
  Object.assign(cgs, { busy: true, stop: false });
  const say = (t) => (st.textContent = t);
  try {
    btn.textContent = "Stop";
    say("Loading the card list…");
    const sets = await Cgs.allSets();
    const entries = await Cgs.everything((n, total) => say(`Loading sets ${n}/${total}…`));
    const groups = cgsGameCards(entries, Object.fromEntries(sets.map((s) => [s.code, s.name])));
    // match cards you already have: same game key (name + text) first, then the same name with the same text
    const norm = (s) => String(s || "").toLowerCase().replace(/[“”]/g, '"').replace(/\s+/g, " ").trim();
    const byKey = new Map(allCards.map((c) => [(c.source && c.source.gameKey) || norm(c.name) + "|" + norm(c.text), c]));
    const out = [];
    let made = 0, updated = 0, kept = 0, needTrig = 0;
    for (let i = 0; i < groups.length; i++) {
      if (cgs.stop) break;
      const g = groups[i];
      const old = byKey.get(g.key);
      const c = cgsGameCard(g, old && old.trigger ? old.trigger : undefined);
      // pictures: your choice in the options below; the web picture stays as a backup
      const web = g.prints[0].image;
      if (!$("#cgsImages").checked) c.image = "";
      else if ($("#cgsLocal").checked) c.image = cgsLocalImage(g.prints[0].setCode, g.prints[0].number);
      if (web) c.source.imageWeb = web;
      let saved;
      if (old) {
        const mine = { id: old.id };
        if ((old.abilities || []).length && JSON.stringify(old.abilities) !== JSON.stringify(c.abilities) && old.source && old.source.edited) { mine.abilities = old.abilities; kept++; }
        else if ((old.abilities || []).length && !(old.source && old.source.from === "cgs")) { mine.abilities = old.abilities; kept++; } // made by hand: keep
        if (old.image && !/^https?:\/\/en\.cf-vanguard\.com/i.test(old.image)) mine.image = old.image; // your own picture
        if (old.trigger && !c.trigger) mine.trigger = old.trigger;
        if (old.notes) mine.notes = old.notes;
        // fields the data doesn't have (race, rarity, Persona Ride…) are yours; on a card you saved, every printed field you set is kept
        const yours = old.source && old.source.edited
          ? ["race", "rarity", "persona", "drive", "boost", "intercept", "crit", "nation", "clan", "trigPower", "gift", "alias", "sentinel", "icon", "strideGrade", "powerPlus"]
          : ["race", "rarity"];
        for (const k of yours) if (old[k] !== undefined && old[k] !== "" && old[k] !== null) mine[k] = old[k];
        saved = { ...old, ...c, ...mine };
        updated++;
      } else { saved = { ...c, id: DB.newId() }; made++; }
      if (saved.type === "trigger" && !saved.trigger) { saved.needsTrigger = true; needTrig++; }
      out.push(saved);
      if (i % 200 === 199) { say(`Reading abilities ${i + 1}/${groups.length}…`); await new Promise((r) => setTimeout(r, 0)); }
    }
    for (let i = 0; i < out.length && !cgs.stop; i += 500) {
      say(`Saving ${Math.min(i + 500, out.length)}/${out.length}…`);
      await DB.putMany("cards", out.slice(i, i + 500));
    }
    await reload(); renderList(); renderCgs();
    const msg = `${cgs.stop ? "Stopped. " : ""}${made.toLocaleString()} new, ${updated.toLocaleString()} updated${kept ? ` (${kept} kept your abilities)` : ""}. ${needTrig ? needTrig + " trigger(s) need their type (⚠). " : ""}Check cards with the ⚠ / ✋ filters and the 📊 Progress board.`;
    say(msg);
    toast(msg);
  } catch (err) { say("Stopped: " + (err.message || err)); toast(err.message || String(err), true); }
  finally { Object.assign(cgs, { busy: false, stop: false }); btn.textContent = "Import every set"; }
});
$("#cgsImportAll").addEventListener("click", async () => {
  const btn = $("#cgsImportAll");
  if (cgs.busy) { cgs.stop = true; btn.textContent = "Stopping…"; return; }
  // Same name twice in the list (reprints, alt arts): import it once
  const seenNames = new Set();
  const todo = cgsFiltered().filter((d) => { const k = d.name.trim().toLowerCase(); if (seenNames.has(k)) return false; seenNames.add(k); return true; });
  const unset = todo.filter((d) => d.type === "Trigger Unit" && !(cgs.pick[cgsKey(d)] ?? cgsTriggerGuess(d))).length;
  const big = todo.length > 1000 ? `\n\nThat's a lot of cards: it can take a few minutes and makes the Cards list long. You can stop it with the same button.` : "";
  if (!window.confirm(`Import ${todo.length.toLocaleString()} cards?${unset ? `\n${unset} trigger(s) have no type yet and will be marked ⚠.` : ""}${big}`)) return;
  const byName = new Map(cards.map((c) => [c.name.toLowerCase(), c]));
  Object.assign(cgs, { busy: true, stop: false });
  let ok = 0, failed = 0;
  for (const d of todo) {
    if (cgs.stop) break;
    try { await importCgsItem(d, byName); ok++; } catch { failed++; }
    if (ok % 20 === 0) btn.textContent = `Importing ${ok.toLocaleString()}/${todo.length.toLocaleString()}… (click to stop)`;
  }
  const stopped = cgs.stop;
  Object.assign(cgs, { busy: false, stop: false });
  await reload(); renderList(); renderCgs();
  toast(`${stopped ? "Stopped. " : ""}Imported ${ok.toLocaleString()} cards${failed ? `, ${failed} failed` : ""}. Check their abilities in the Cards tab.`, failed > 0);
});

// ---------- link pictures from a folder by file name ----------
const picKey = (s) => String(s || "").toLowerCase().replace(/\.[a-z0-9]+$/, "").replace(/[^a-z0-9ก-๙]+/g, "");
$("#picFolder").addEventListener("change", async (e) => {
  const files = [...e.target.files].filter((f) => /\.(png|jpe?g|webp|gif)$/i.test(f.name));
  e.target.value = "";
  if (!files.length) return toast("No pictures found in that folder", true);
  const byKey = new Map();
  cards.forEach((c) => {
    byKey.set(picKey(c.name), c);
    if (c.source && c.source.number) byKey.set(picKey(c.source.number), c);
  });
  const overwrite = $("#picOverwrite").checked, linked = [], skipped = [], unknown = [];
  for (const f of files) {
    const c = byKey.get(picKey(f.name));
    if (!c) { unknown.push(f.name); continue; }
    if (c.image && !overwrite && !/^https?:/i.test(c.image)) { skipped.push(f.name); continue; }
    const path = (f.webkitRelativePath || f.name).replace(/\\/g, "/");
    await DB.put("cards", { ...c, image: path });
    linked.push(`${c.name} ← ${path}`);
  }
  await reload(); renderList();
  $("#picResult").innerHTML = `<p class="okmsg">Linked ${linked.length} card${linked.length === 1 ? "" : "s"}.</p>
    ${skipped.length ? `<p class="muted">${skipped.length} skipped (card already has a picture; tick "Also replace" to change them).</p>` : ""}
    ${unknown.length ? `<details><summary>${unknown.length} files didn't match a card</summary><pre>${esc(unknown.join("\n"))}</pre></details>` : ""}
    ${linked.length ? `<details><summary>Show linked</summary><pre>${esc(linked.join("\n"))}</pre></details>` : ""}`;
  toast(`Linked ${linked.length} pictures${unknown.length ? ` · ${unknown.length} unmatched` : ""}`);
});

window.addEventListener("beforeunload", (e) => { if (dirty) { e.preventDefault(); e.returnValue = ""; } });
// Leaving through an app link: ask here (before the loading screen), then don't ask again
Loader.canLeave = () => { if (!dirty) return true; if (!window.confirm("Discard unsaved changes?")) return false; dirty = false; return true; };

// Players with an account build decks from the shared library; only admins (and guests, locally) edit cards.
if (!DB.canEditCards()) {
  ["cards", "cgs", "online", "formats"].forEach((t) => { document.querySelector(`[data-tab="${t}"]`).hidden = true; });
  document.querySelector('[data-tab="decks"]').click();
}
// start once every script on the page has run (js/editor-tools.js loads after this file)
const scriptsReady = document.readyState === "loading" ? new Promise((r) => addEventListener("DOMContentLoaded", r, { once: true })) : Promise.resolve();
Loader.wait((async () => {
  await scriptsReady;
  await DB.removeSamples();
  owned = await Cloud.owned();
  if (DB.canEditCards()) await Tools.loadBoxCards();
  if (owned) $("#tab-decks").classList.add("owned-only");
  await reload();
  renderList();
  renderCard();
  // the page may have opened straight on another tab (editor.html#decks) before the data was loaded
  if (!$("#tab-decks").hidden) renderDecks();
  if (!$("#tab-formats").hidden) renderFormats();
})());

// ---------- Formats tab: rule summary + editable restriction lists (js/formats.js) ----------
function renderFormats() {
  $("#fmtRules").innerHTML = `<table class="rtable"><thead><tr><th>Format</th><th>Cards</th><th>Ride deck</th><th>Triggers (of 16)</th><th>G assist</th></tr></thead><tbody>${Object.values(FORMATS).map((F) => `<tr>
      <td><b>${esc(F.label)}</b><br><small class="muted">${esc(F.sub)}</small></td>
      <td>${F.poolIcon ? F.poolIcon + "-icon cards" : "all cards"} · ${F.identity === "nation" ? "one nation" : F.identity ? "one clan" : "any mix"}</td>
      <td>${F.rideDeck ? "4 units + Energy Generator crest" : "none (grade 0 first vanguard from the 50)"}</td>
      <td>${Object.entries(F.trigCaps).map(([t, n]) => `${TRIG[t] ? TRIG[t].name : t} ≤${n}`).join(", ")}${F.standTrigger ? ", stand OK" : ""}</td>
      <td>${F.gAssist ? "yes" : "no"}</td></tr>`).join("")}</tbody></table>`;
  if (!$("#rsFormat").options.length) {
    $("#rsFormat").innerHTML = Object.entries(FORMATS).filter(([, F]) => F.restrictions).map(([k, F]) => `<option value="${k}">${esc(F.label)}</option>`).join("");
    $("#rsRule").innerHTML = Object.entries(RESTRICT_RULES).map(([k, v]) => `<option value="${k}">${esc(v)}</option>`).join("");
  }
  $("#rsNames").innerHTML = [...new Set(cards.map((c) => c.name))].sort().map((n) => `<option value="${esc(n)}">`).join("");
  const fmt = $("#rsFormat").value, R = Restrictions.of(fmt);
  $("#rsList").innerHTML = R.list.map((r, i) => `<tr><td>${esc(r.name)}</td><td>${esc(RESTRICT_RULES[r.rule] || r.rule)}</td><td><button class="del" data-rsdel="${i}">Remove</button></td></tr>`).join("")
    || `<tr><td colspan="3" class="muted">No restrictions for this format yet.</td></tr>`;
  if (document.activeElement !== $("#rsChoice")) $("#rsChoice").value = R.choice.map((g) => g.join(" | ")).join("\n");
}
function saveRestrictions(fmt, list, choice) {
  const all = Restrictions.all();
  all[fmt] = list;
  all.choice = { ...(all.choice || {}), [fmt]: choice };
  if (!Restrictions.save(all)) toast("Couldn't save (browser storage blocked)", true);
}
document.querySelector('[data-tab="formats"]').addEventListener("click", renderFormats);
$("#rsFormat").addEventListener("change", renderFormats);
$("#rsAdd").addEventListener("click", () => {
  const name = $("#rsName").value.trim();
  if (!name) return;
  const fmt = $("#rsFormat").value, R = Restrictions.of(fmt);
  saveRestrictions(fmt, [...R.list.filter((r) => r.name !== name), { name, rule: $("#rsRule").value }], R.choice);
  $("#rsName").value = "";
  renderFormats();
  toast(`${name}: ${RESTRICT_RULES[$("#rsRule").value]}`);
});
$("#rsList").addEventListener("click", (e) => {
  const b = e.target.closest("[data-rsdel]");
  if (!b) return;
  const fmt = $("#rsFormat").value, R = Restrictions.of(fmt);
  R.list.splice(+b.dataset.rsdel, 1);
  saveRestrictions(fmt, R.list, R.choice);
  renderFormats();
});
$("#rsChoice").addEventListener("change", () => {
  const fmt = $("#rsFormat").value, R = Restrictions.of(fmt);
  const groups = $("#rsChoice").value.split("\n").map((l) => l.split("|").map((x) => x.trim()).filter(Boolean)).filter((g) => g.length > 1);
  saveRestrictions(fmt, R.list, groups);
  toast("Choice restrictions saved");
});

// keep the official-style stat line under the card name in step with the fields
$("#cardForm").addEventListener("input", () => {
  const el = $("#cardForm .statline .sl");
  if (el && cur) el.textContent = cardStatLine(cur);
});
$("#cardForm").addEventListener("change", () => {
  const el = $("#cardForm .statline .sl");
  if (el && cur) el.textContent = cardStatLine(cur);
});
