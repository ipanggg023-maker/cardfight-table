// Store: open packs (gacha) with coins, see your collection; admins manage boxes and game settings.
// Everything about coins and rolls happens on the server (supabase/003_store.sql: open_pack, RLS).
const RAR = ["C", "R", "RR", "RRR", "SP", "SEC"]; // the rate rows every box shows; any rarity in RARITIES (formats.js) can be used
const st = { cards: {}, boxes: [], boxCards: {}, owned: {}, settings: null, edit: null, last: null, busy: false };
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]);
const me = Auth.get();
const account = !!me && !me.guest;
const isAdmin = () => Auth.isAdmin();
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

// pictures: card.image, then the web copy, then the name
document.addEventListener("error", (e) => {
  const img = e.target;
  if (!(img instanceof HTMLImageElement) || !img.closest(".pic")) return;
  if (img.dataset.alt) { img.src = img.dataset.alt; img.dataset.alt = ""; return; }
  img.replaceWith(Object.assign(document.createElement("span"), { className: "noimg", textContent: img.alt || "No image" }));
}, true);
function pic(id, tilt = false, rar = "") { // rar: the rarity it was pulled at / is in this box (its foil); else the card's own
  const c = st.cards[id];
  if (!c) return `<span class="pic"><span class="noimg">Deleted card</span></span>`;
  const alt = c.source && c.source.imageWeb && c.source.imageWeb !== c.image ? c.source.imageWeb : "";
  const src = c.image || alt;
  const img = `<img src="${esc(src)}" data-alt="${esc(src === alt ? "" : alt)}" alt="${esc(c.name)}" decoding="async">`;
  return `<span class="pic">${src ? foilWrap(c, img, tilt, rar) : `<span class="noimg">${esc(c.name)}</span>`}</span>`;
}
const cardName = (id) => (st.cards[id] ? st.cards[id].name : "Deleted card");

// ---------- loading ----------
async function every(make) { // all rows of a query, 1000 at a time
  const out = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await make().range(from, from + 999);
    if (error) throw error;
    out.push(...data);
    if (data.length < 1000) return out;
  }
}
async function load() {
  const cl = await Cloud.client();
  await Cloud.refresh().catch(() => {});
  st.cards = Object.fromEntries((await DB.all("cards")).map((c) => [c.id, c]));
  st.boxes = await every(() => cl.from("boxes").select("*").order("sort").order("id"));
  st.boxCards = {};
  let bcRows;
  try { bcRows = await every(() => cl.from("box_cards").select("box_id, card_id, rarity, qty")); }
  catch { bcRows = await every(() => cl.from("box_cards").select("box_id, card_id, rarity")); st.noDecks = true; } // 007_store_decks.sql not run yet
  for (const r of bcRows) (st.boxCards[r.box_id] = st.boxCards[r.box_id] || []).push(r);
  st.myDecks = await DB.all("decks").catch(() => []);
  st.owned = Object.fromEntries((await every(() => cl.from("collection").select("card_id, count").eq("owner", me.id))).map((r) => [r.card_id, r.count]));
  const { data: set } = await cl.from("app_settings").select("*").eq("id", 1).maybeSingle();
  st.settings = set;
  const { data: pr, error: cpErr } = await cl.from("profiles").select("cp").eq("id", me.id).maybeSingle();
  st.noCp = !!cpErr || !pr || pr.cp === undefined; // 011_cp.sql not run yet
  st.cp = st.noCp ? 0 : pr.cp || 0;
}
function coins() { return (Auth.get() || {}).coins || 0; }
function paintCoins() {
  $("#coins").innerHTML = `${coins().toLocaleString()} coins${account && !st.noCp ? ` <span class="cpbal" title="CP: copies over 4 become CP; CP crafts cards">CP ${(st.cp || 0).toLocaleString()}</span>` : ""}`;
  mountUserChip();
}
const maxCopies = () => (st.settings && st.settings.max_copies) || 4;

// ---------- tabs ----------
document.querySelectorAll("[data-stab]").forEach((b) => b.addEventListener("click", () => showTab(b.dataset.stab)));
function showTab(t) {
  document.querySelectorAll("[data-stab]").forEach((x) => x.classList.toggle("on", x.dataset.stab === t));
  document.querySelectorAll(".stab").forEach((s) => (s.hidden = s.id !== "s-" + t));
  ({ shop: renderShop, mine: renderMine, boxes: renderBoxList, settings: renderSettings })[t]();
}

// ---------- Store ----------
// chance of each rarity per normal slot, counting only rarities this box has cards for
function odds(box) {
  const have = new Set((st.boxCards[box.id] || []).map((r) => r.rarity));
  const rs = [...have].sort(byRarity);
  const total = rs.reduce((a, r) => a + Math.max(0, +box.rates[r] || 0), 0);
  return rs.map((r) => [r, total ? (Math.max(0, +box.rates[r] || 0) / total) * 100 : 100 / rs.length]);
}
const kindOf = (b) => (b.kind === "deck" ? "deck" : "booster");
function renderShop() {
  paintCoins();
  const list = st.boxes.filter((b) => b.active || isAdmin());
  if (!list.length) { $("#boxGrid").innerHTML = `<p class="muted">Nothing in the Store yet.${isAdmin() ? " Make a product in Manage boxes." : ""}</p>`; return; }
  const boosters = list.filter((b) => kindOf(b) === "booster"), decks = list.filter((b) => kindOf(b) === "deck");
  // one product opened: its card data (DD2 "pack preview") with the buy buttons
  const open = st.detail && list.find((b) => b.id === st.detail);
  if (open) return renderProduct(open);
  if (!st.shopTab) st.shopTab = boosters.length ? "booster" : "deck";
  const q = (st.shopQ || "").trim().toLowerCase();
  const shown = (st.shopTab === "deck" ? decks : boosters).filter((b) => !q || [b.name, b.description].some((v) => v && v.toLowerCase().includes(q)));
  $("#boxGrid").innerHTML = `<div class="shop-bar">
      <div class="shop-tabs" role="tablist"><button role="tab" data-shoptab="booster" class="${st.shopTab === "booster" ? "on" : ""}">Booster packs <small>${boosters.length}</small></button><button role="tab" data-shoptab="deck" class="${st.shopTab === "deck" ? "on" : ""}">Decks <small>${decks.length}</small></button></div>
      <input id="shopQ" type="search" placeholder="Search the Store…" value="${esc(st.shopQ || "")}" autocomplete="off"></div>
    <div class="shelf">${shown.map(productTile).join("") || `<p class="muted">${q ? "Nothing matches." : st.shopTab === "deck" ? "No decks for sale yet." : "No booster packs yet."}</p>`}</div>`;
}
// how much of a product you already have: different cards owned (boosters) or cards owned at the deck's count (decks)
function progressOf(b) {
  const cs = st.boxCards[b.id] || [];
  const have = kindOf(b) === "deck" ? cs.filter((r) => (st.owned[r.card_id] || 0) >= (+r.qty || 1)).length : cs.filter((r) => st.owned[r.card_id]).length;
  return { have, total: cs.length };
}
// a product on the shelf: tall cover, price strip, name, collection progress, buy buttons
function productTile(b) {
  const cs = st.boxCards[b.id] || [];
  const isDeck = kindOf(b) === "deck";
  const cover = b.cover && st.cards[b.cover] ? b.cover : (isDeck && b.deck && b.deck.ride && b.deck.ride[3]) || (cs[0] && cs[0].card_id);
  const { have, total } = progressOf(b);
  const pct = total ? Math.round((have / total) * 100) : 0;
  return `<article class="prod${b.active ? "" : " off"}">
      <button type="button" class="prod-cover" data-detail="${b.id}" title="See every card in it">${cover ? pic(cover) : `<span class="pic"><span class="noimg">${esc(b.name)}</span></span>`}
        <span class="prod-price">${b.price.toLocaleString()} coins</span>${isDeck ? `<span class="tag deck">DECK</span>` : ""}${b.active ? "" : `<span class="tag">Hidden</span>`}</button>
      <h3>${esc(b.name)}</h3>
      <div class="prog" title="${isDeck ? "Cards you already own at the deck's count" : "Different cards you already own"}"><span><i style="--p:${(pct / 100).toFixed(3)}"></i></span><small>${have} / ${total}</small></div>
      <div class="prod-buy">${isDeck
        ? `<button class="go" data-buydeck="${b.id}" ${coins() < b.price || !cs.length ? "disabled" : ""}>Buy deck</button>`
        : `<button class="go" data-open="${b.id}" data-n="1" ${coins() < b.price || !cs.length ? "disabled" : ""}>Open 1</button><button data-open="${b.id}" data-n="10" ${coins() < b.price * 10 || !cs.length ? "disabled" : ""}>Open 10</button>`}
        <button class="ghost" data-detail="${b.id}">Cards</button></div>
    </article>`;
}
// card data of one product: progress, rates / deck list, buy buttons, then every card large with owned / 4 and its foil
function renderProduct(b) {
  const cs = (st.boxCards[b.id] || []).slice();
  const isDeck = kindOf(b) === "deck";
  const { have, total } = progressOf(b);
  const rank = (r) => (typeof rarityRank === "function" ? rarityRank(r.rarity) : 0);
  cs.sort((a, c) => rank(c) - rank(a) || cardName(a.card_id).localeCompare(cardName(c.card_id)));
  $("#boxGrid").innerHTML = `<div class="shop-bar"><button class="ghost" data-shopback>Back to the Store</button><h2 class="pd-title">${esc(b.name)}</h2><span class="pd-prog">Collected <b>${have} / ${total}</b></span></div>
    <div class="pd-head">${isDeck ? deckHTML(b) : boosterHTML(b)}</div>
    <div class="pd-cards">${cs.map((r) => `<div class="pdc${st.owned[r.card_id] ? "" : " missing"}" data-ci="${esc(r.card_id)}" data-cr="${esc(isDeck ? "" : r.rarity)}" title="Card details">${pic(r.card_id, false, isDeck ? "" : r.rarity)}
      ${isDeck ? `<span class="pdn">${+r.qty || 1}×</span>` : `<span class="rar r-${esc(r.rarity)} rt-${foilOf(null, r.rarity) || "plain"}">${esc(r.rarity)}</span>`}
      <span class="own">${Math.min(st.owned[r.card_id] || 0, 99)} / 4</span><small>${esc(cardName(r.card_id))}</small></div>`).join("") || `<p class="muted">No cards in it yet.</p>`}</div>`;
}
// a deck product: the whole deck at once (every card added to your collection, and the deck copied into your decks)
function deckHTML(b) {
  const cs = st.boxCards[b.id] || [];
  const total = cs.reduce((n, r) => n + (+r.qty || 1), 0);
  const d = b.deck || {};
  const cover = b.cover && st.cards[b.cover] ? b.cover : (d.ride && d.ride[3]) || (cs[0] && cs[0].card_id);
  const fmtName = (typeof FORMATS !== "undefined" && FORMATS[d.format] && FORMATS[d.format].label) || d.format || "";
  const list = cs.slice().sort((a, c) => (st.cards[c.card_id] ? st.cards[c.card_id].grade : 0) - (st.cards[a.card_id] ? st.cards[a.card_id].grade : 0))
    .map((r) => `<li><span>${+r.qty || 1}×</span> ${esc(cardName(r.card_id))}</li>`).join("");
  return `<article class="box deckbox${b.active ? "" : " off"}">
      <div class="box-cover">${cover ? pic(cover) : `<span class="pic"><span class="noimg">${esc(b.name)}</span></span>`}<span class="tag deck">DECK</span>${b.active ? "" : `<span class="tag">Hidden from players</span>`}</div>
      <div class="box-info">
        <h3>${esc(b.name)}</h3>
        ${b.description ? `<p class="muted">${esc(b.description)}</p>` : ""}
        <p class="box-meta">${total} cards${d.ride && d.ride.filter(Boolean).length ? " · ride deck included" : ""}${fmtName ? " · " + esc(fmtName) : ""}</p>
        <details class="rates"><summary>Deck list</summary><ul class="decklist">${list}</ul></details>
        <div class="box-buy"><button class="go" data-buydeck="${b.id}" ${coins() < b.price || !cs.length ? "disabled" : ""}>Buy deck · ${b.price.toLocaleString()} coins</button></div>
      </div></article>`;
}
function boosterHTML(b) {
    const cs = st.boxCards[b.id] || [];
    const have = cs.filter((r) => st.owned[r.card_id]).length;
    const cover = b.cover && st.cards[b.cover] ? b.cover : cs[0] && cs[0].card_id;
    return `<article class="box${b.active ? "" : " off"}">
      <div class="box-cover">${cover ? pic(cover) : `<span class="pic"><span class="noimg">${esc(b.name)}</span></span>`}${b.active ? "" : `<span class="tag">Hidden from players</span>`}</div>
      <div class="box-info">
        <h3>${esc(b.name)}</h3>
        ${b.description ? `<p class="muted">${esc(b.description)}</p>` : ""}
        <p class="box-meta">${b.cards_per_pack} cards per pack · ${cs.length} cards in the box · you have ${have}</p>
        <details class="rates"><summary>Rates</summary>
          <table>${odds(b).map(([r, p]) => `<tr><td><span class="rar r-${r} rt-${foilOf(null, r) || "plain"}">${r}</span></td><td>${p.toFixed(p < 1 ? 2 : 1)}% per card</td><td class="muted">${cs.filter((x) => x.rarity === r).length} cards</td></tr>`).join("")}</table>
          ${b.guarantee ? `<p class="muted">The last card of every pack is ${esc(b.guarantee)} or better.</p>` : ""}
        </details>
        <div class="box-buy">
          <button class="go" data-open="${b.id}" data-n="1" ${coins() < b.price || !cs.length ? "disabled" : ""}>Open 1 · ${b.price.toLocaleString()} coins</button>
          <button data-open="${b.id}" data-n="10" ${coins() < b.price * 10 || !cs.length ? "disabled" : ""}>Open 10 · ${(b.price * 10).toLocaleString()} coins</button>
        </div>
      </div></article>`;
}
$("#boxGrid").addEventListener("click", (e) => {
  const b = e.target.closest("[data-open]");
  if (b) openPacks(+b.dataset.open, +b.dataset.n);
  const d = e.target.closest("[data-buydeck]");
  if (d) buyDeck(+d.dataset.buydeck);
  const det = e.target.closest("[data-detail]");
  if (det) { st.detail = +det.dataset.detail; renderShop(); window.scrollTo(0, 0); }
  if (e.target.closest("[data-shopback]")) { st.detail = null; renderShop(); }
  const tb = e.target.closest("[data-shoptab]");
  if (tb) { st.shopTab = tb.dataset.shoptab; renderShop(); }
});
// search the Store (debounced, keeps the caret)
let shopQT = 0;
$("#boxGrid").addEventListener("input", (e) => {
  if (e.target.id !== "shopQ") return;
  st.shopQ = e.target.value;
  clearTimeout(shopQT);
  shopQT = setTimeout(() => { const pos = e.target.selectionStart; renderShop(); const i = $("#shopQ"); if (i) { i.focus(); i.setSelectionRange(pos, pos); } }, 150);
});
async function buyDeck(boxId) {
  if (st.busy) return;
  const box = st.boxes.find((b) => b.id === boxId);
  if (!box || !window.confirm(`Buy "${box.name}" for ${box.price.toLocaleString()} coins? Every card is added to your collection and the deck is copied into your decks.`)) return;
  st.busy = true;
  try {
    const res = await Cloud.rpc("buy_deck", { box: boxId });
    Auth.set({ ...Auth.get(), coins: res.coins });
    for (const r of res.cards || []) st.owned[r.card] = (st.owned[r.card] || 0) + (+r.qty || 1);
    let saved = false;
    if (res.deck && Array.isArray(res.deck.main)) {
      await DB.put("decks", { ...res.deck, id: DB.newId(), name: res.deck.name || box.name, note: `Bought in the Store: ${box.name}` });
      saved = true;
    }
    const extra = await convertExtras(true);
    renderShop();
    toast(`${box.name}: ${(res.cards || []).reduce((n, r) => n + (+r.qty || 1), 0)} cards added${saved ? " · the deck is in your decks (Deck builder)" : ""}${extra ? ` · extra copies → +${extra} CP` : ""}`);
  } catch (e) { fail(e); } finally { st.busy = false; }
}
async function openPacks(boxId, n) {
  if (st.busy) return;
  st.busy = true;
  const box = st.boxes.find((b) => b.id === boxId);
  try {
    const res = await Cloud.rpc("open_pack", { box: boxId, packs: n });
    Auth.set({ ...Auth.get(), coins: res.coins });
    if (res.cp != null) st.cp = res.cp;
    st.last = { boxId, n };
    const flat = [];
    for (const pack of res.packs) for (const c of pack) {
      flat.push({ ...c, isNew: !st.owned[c.card] });
      if (!c.cp) st.owned[c.card] = (st.owned[c.card] || 0) + 1;
    }
    showOpening(box, flat);
    paintCoins();
    if (res.cp_gained) toast(`Copies over ${maxCopies()} became CP: +${res.cp_gained} CP`);
    renderShop();
  } catch (e) { fail(e); } finally { st.busy = false; }
}

// ---------- pack opening ----------
function showOpening(box, flat) {
  $("#openTitle").textContent = `${box.name} · ${flat.length} cards`;
  $("#openCards").innerHTML = flat.map((c, i) => `<button class="pk r-${c.rarity} rt-${foilOf(null, c.rarity) || "plain"}" data-i="${i}" style="--d:${i % 10}">
      <span class="pk-in"><span class="pk-back"></span><span class="pk-front">${pic(c.card, true, c.rarity)}<span class="rar r-${c.rarity} rt-${foilOf(null, c.rarity) || "plain"}">${c.rarity}</span>${c.isNew ? '<span class="new">NEW</span>' : ""}${c.cp ? `<span class="cpgain">+${c.cp} CP</span>` : ""}<small>${esc(cardName(c.card))}</small></span></span></button>`).join("");
  $("#openAgain").disabled = coins() < box.price * st.last.n;
  $("#openAgain").textContent = `Open ${st.last.n} more · ${(box.price * st.last.n).toLocaleString()} coins`;
  $("#opening").hidden = false;
}
$("#openCards").addEventListener("click", (e) => { const c = e.target.closest(".pk"); if (c) c.classList.add("up"); });
$("#openAll").addEventListener("click", () => {
  [...document.querySelectorAll(".pk:not(.up)")].forEach((c, i) => setTimeout(() => c.classList.add("up"), i * 90));
});
$("#openAgain").addEventListener("click", () => { $("#opening").hidden = true; if (st.last) openPacks(st.last.boxId, st.last.n); });
$("#openDone").addEventListener("click", () => { $("#opening").hidden = true; });
document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !$("#opening").hidden) $("#opening").hidden = true; });

// ---------- CP (011_cp.sql): copies over the limit become CP; CP crafts cards from the Store's booster packs ----------
async function convertExtras(quiet) {
  if (!account || st.noCp || !Object.values(st.owned).some((n) => n > maxCopies())) return 0;
  try {
    const res = await Cloud.rpc("convert_extras", {});
    for (const k of Object.keys(st.owned)) if (st.owned[k] > maxCopies()) st.owned[k] = maxCopies();
    st.cp = res.cp;
    paintCoins();
    if (!quiet) toast(res.copies ? `${res.copies} extra copies → +${res.cp_gained} CP` : "No extra copies");
    return res.cp_gained || 0;
  } catch (e) { if (!quiet) fail(e); return 0; }
}
const CP_PRICE = {};
async function cpPrice(id) {
  if (CP_PRICE[id]) return CP_PRICE[id];
  CP_PRICE[id] = await Cloud.rpc("cp_price", { card: id });
  return CP_PRICE[id];
}
let ciCard = null;
function cardActions(id) {
  const p = CP_PRICE[id];
  if (!account || st.noCp || !p) return [];
  const have = st.owned[id] || 0;
  if (!p.craftable) return [{ label: "Craft", cls: "ghost", disabled: true, note: "Only cards sold in the Store can be crafted" }];
  const full = have >= p.max, short = (st.cp || 0) < p.cost;
  return [{ label: `Craft · ${p.cost.toLocaleString()} CP`, cls: "go", disabled: full || short || st.busy,
    note: (full ? `You have ${p.max} already` : short ? `You have ${(st.cp || 0).toLocaleString()} CP` : `Copies over ${p.max} give ${p.give} CP each`) + (p.rarity ? ` · priced as ${p.rarity}` : ""),
    run: () => craft(id) }];
}
async function craft(id) {
  if (st.busy) return;
  const p = CP_PRICE[id], c = st.cards[id];
  if (!p || !c || !window.confirm(`Craft 1 × ${c.name} for ${p.cost} CP?`)) return;
  st.busy = true;
  try {
    const res = await Cloud.rpc("craft_card", { card: id });
    st.cp = res.cp; st.owned[id] = res.count;
    paintCoins();
    toast(`Crafted ${c.name} (−${res.spent} CP)`);
    if (!$("#s-mine").hidden) renderMine(); else renderShop();
  } catch (e) { fail(e); } finally { st.busy = false; if (ciCard === id) showCard(id, ciRar, true); }
}
let ciRar = "";
// ---------- card details window (js/cardinfo.js): click a card in a product or in your collection ----------
function showCard(id, rar, quiet) {
  const card = st.cards[id];
  if (!card || typeof CardInfo === "undefined") return;
  ciCard = id; ciRar = rar || "";
  const open = (q) => CardInfo.open(card, { rarity: rar || card.rarity, owned: account ? st.owned[id] || 0 : null, max: maxCopies(), actions: cardActions(id), quiet: q });
  open(quiet);
  if (account && !st.noCp && !CP_PRICE[id]) cpPrice(id).then(() => { if (ciCard === id) open(true); }).catch(() => {});
}
document.addEventListener("click", (e) => {
  const t = e.target.closest("[data-ci]");
  if (t && !e.target.closest("button")) showCard(t.dataset.ci, t.dataset.cr);
});

// ---------- My collection ----------
let mineT;
function renderMine() {
  const sel = $("#mineBox");
  if (sel.options.length <= 1) sel.innerHTML += st.boxes.filter((b) => b.active || isAdmin()).map((b) => `<option value="${b.id}">${esc(b.name)}</option>`).join("");
  const q = $("#mineQ").value.trim().toLowerCase(), missing = $("#mineMissing").checked;
  const rarOf = {};
  let ids;
  if (sel.value) { (st.boxCards[sel.value] || []).forEach((r) => (rarOf[r.card_id] = r.rarity)); ids = Object.keys(rarOf); }
  else ids = missing ? Object.keys(st.cards) : Object.keys(st.owned);
  if (!missing) ids = ids.filter((id) => st.owned[id]);
  if (q) ids = ids.filter((id) => cardName(id).toLowerCase().includes(q));
  ids.sort((a, b) => cardName(a).localeCompare(cardName(b)));
  const total = Object.values(st.owned).reduce((a, n) => a + n, 0);
  $("#mineCount").textContent = `${Object.keys(st.owned).filter((k) => st.owned[k]).length} different cards · ${total} copies${account && !st.noCp ? ` · ${(st.cp || 0).toLocaleString()} CP` : ""}`;
  const cv = $("#mineConvert"), extra = Object.values(st.owned).reduce((n, k) => n + Math.max(0, k - maxCopies()), 0);
  if (cv) { cv.hidden = !account || st.noCp || !extra; cv.textContent = `Turn ${extra} extra copies into CP`; }
  const grid = $("#mineGrid");
  grid.innerHTML = ids.length ? "" : `<p class="muted">${Object.keys(st.owned).length ? "No cards match." : "No cards yet. Open a pack in the Store."}</p>`;
  let i = 0;
  clearTimeout(mineT);
  (function chunk() { // draw in chunks so long lists stay smooth
    const html = ids.slice(i, i + 48).map((id) => `<div class="mc${st.owned[id] ? "" : " missing"}" data-ci="${esc(id)}" data-cr="${esc(rarOf[id] || "")}" title="Card details">${pic(id, false, rarOf[id])}<b>${esc(cardName(id))}</b><span class="cnt">×${st.owned[id] || 0}</span>${rarOf[id] ? `<span class="rar r-${rarOf[id]} rt-${foilOf(null, rarOf[id]) || "plain"}">${rarOf[id]}</span>` : ""}</div>`).join("");
    grid.insertAdjacentHTML("beforeend", html);
    i += 48;
    if (i < ids.length) mineT = setTimeout(chunk, 0);
  })();
}
let mineQT;
$("#mineQ").addEventListener("input", () => { clearTimeout(mineQT); mineQT = setTimeout(renderMine, 200); });
$("#mineBox").addEventListener("change", renderMine);
$("#mineMissing").addEventListener("change", renderMine);

// ---------- admin: boxes ----------
function renderBoxList() {
  if ($("#boxSet") && $("#boxSet").options.length <= 1) fillBoxSets();
  $("#boxList").innerHTML = st.boxes.map((b) => `<button class="${st.edit && st.edit.box.id === b.id ? "on" : ""}" data-box="${b.id}"><b>${b.kind === "deck" ? "Deck" : "Box"} · ${esc(b.name)}</b><small>${b.active ? "In the Store" : "Hidden"} · ${b.price} coins · ${(st.boxCards[b.id] || []).length} cards</small></button>`).join("") || `<p class="muted">No boxes yet.</p>`;
  renderBoxEdit();
}
$("#boxList").addEventListener("click", (e) => {
  const b = e.target.closest("[data-box]");
  if (!b) return;
  const box = st.boxes.find((x) => x.id === +b.dataset.box);
  st.edit = { box: { ...box, rates: { ...box.rates } }, cards: (st.boxCards[box.id] || []).map((r) => ({ ...r })), q: "" };
  renderBoxList();
});
// ---------- box from a set: every card printed in it (rarity C until you set it) ----------
const setLabel = (name, code) => { const m = String(name || "").match(/^\[(?:VGE-)?([^\]]+)\]/); return m ? m[1].trim() : String(name || code || "").slice(0, 40); };
const setsOfCard = (c) => (c.prints && c.prints.length ? [...new Set(c.prints.map((p) => setLabel(p.set, p.setCode)))] : c.source && (c.source.set || c.source.setCode) ? [setLabel(c.source.set, c.source.setCode)] : []);
function fillBoxSets() {
  const el = $("#boxSet");
  const sets = [...new Set(Object.values(st.cards).flatMap(setsOfCard))].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  el.innerHTML = `<option value="">Box from a set…</option>` + sets.map((s) => `<option>${esc(s)}</option>`).join("");
}
$("#boxFromSet").addEventListener("click", () => {
  const lab = $("#boxSet").value;
  if (!lab) return toast("Pick a set first", true);
  const list = Object.values(st.cards).filter((c) => setsOfCard(c).includes(lab) && !c.token && !c.ticket && c.type !== "crest");
  if (!list.length) return toast("No cards from that set", true);
  const full = (list[0].prints || []).find((p) => setLabel(p.set, p.setCode) === lab);
  st.edit = { box: { id: null, name: (full && full.set ? full.set.replace(/^\[[^\]]*\]\s*/, "") : lab).slice(0, 60), description: "", cover: "", price: 100, cards_per_pack: 5,
    rates: { C: 70, R: 20, RR: 7, RRR: 2.5, SP: 0.5, SEC: 0 }, guarantee: "R", active: false, sort: st.boxes.length }, cards: list.map((c) => ({ card_id: c.id, rarity: "C" })), q: "" };
  renderBoxList();
  toast(`${list.length} cards added as C. Set each card's rarity, then Save box.`);
});
$("#newBox").addEventListener("click", () => {
  st.edit = { box: { id: null, name: "New box", description: "", cover: "", price: 100, cards_per_pack: 5, rates: { C: 70, R: 20, RR: 7, RRR: 2.5, SP: 0.5, SEC: 0 }, guarantee: "R", active: false, sort: st.boxes.length }, cards: [], q: "" };
  renderBoxList();
});
// rate rows: the usual six, plus every rarity the box has cards of or a weight for
const rateRows = (E) => [...new Set([...RAR, ...E.cards.map((x) => x.rarity), ...Object.keys(E.box.rates || {}).filter((r) => +E.box.rates[r] > 0)])].sort(byRarity);
function renderBoxEdit() {
  const E = st.edit;
  if (!E) { $("#boxEdit").innerHTML = `<p class="muted">Pick a box or make a new one.</p>`; return; }
  const b = E.box;
  const count = (r) => E.cards.filter((x) => x.rarity === r).length;
  const isDeck = b.kind === "deck";
  if (isDeck) return renderDeckEdit(E, b);
  $("#boxEdit").innerHTML = `
    <div class="be-kind"><span class="muted">Product:</span><button class="on">Booster pack</button><button data-kind="deck" ${st.noDecks ? "disabled title=\"Run supabase/007_store_decks.sql first\"" : ""}>Deck</button></div>
    <div class="be-grid">
      <label class="field">Name <input data-f="name" value="${esc(b.name)}" maxlength="60"></label>
      <label class="field">Price per pack (coins) <input data-f="price" type="number" min="0" value="${b.price}"></label>
      <label class="field">Cards per pack <input data-f="cards_per_pack" type="number" min="1" max="20" value="${b.cards_per_pack}"></label>
      <label class="field">Order in the Store <input data-f="sort" type="number" value="${b.sort}"></label>
      <label class="field wide">Description <input data-f="description" value="${esc(b.description)}" maxlength="200"></label>
      <label class="field">Last card is at least <select data-f="guarantee"><option value="" ${b.guarantee ? "" : "selected"}>no guarantee</option>${rarityOptions(b.guarantee || "")}</select></label>
      <label class="field">Cover card <select data-f="cover"><option value="">first card</option>${E.cards.map((x) => `<option value="${esc(x.card_id)}" ${b.cover === x.card_id ? "selected" : ""}>${esc(cardName(x.card_id))}</option>`).join("")}</select></label>
      <label class="chk wide"><input type="checkbox" data-f="active" ${b.active ? "checked" : ""}> In the Store (players can see and open it)</label>
    </div>
    <h3>Rates (weight per card slot)</h3>
    <div class="be-rates">${rateRows(E).map((r) => `<label><span class="rar r-${r} rt-${foilOf(null, r) || "plain"}">${r}</span><input type="number" min="0" step="0.1" data-rate="${r}" value="${+b.rates[r] || 0}"><small class="muted">${count(r)} cards</small></label>`).join("")}</div>
    <p class="muted">A rarity with no cards in the box is skipped; the rest share the chance by weight.</p>
    <h3>Cards in this box (${E.cards.length})</h3>
    <div class="be-cards">${E.cards.map((x, i) => `<div class="be-card">${pic(x.card_id, false, x.rarity)}<span>${esc(cardName(x.card_id))}</span><select data-rar="${i}">${rarityOptions(x.rarity)}</select><button data-rm="${i}" aria-label="Remove">✕</button></div>`).join("") || `<p class="muted">No cards yet. Search the library below.</p>`}</div>
    <h3>Add cards from the library</h3>
    <div class="be-add"><input id="beQ" placeholder="Search name, set code or number" value="${esc(E.q)}" autocomplete="off">
      <label>as <select id="beRar"><option value="*" ${!E.addRar || E.addRar === "*" ? "selected" : ""}>its printed rarity</option>${rarityOptions(E.addRar && E.addRar !== "*" ? E.addRar : "")}</select></label>
      <button id="beAddAll">Add all results</button></div>
    <div id="beResults" class="be-results"></div>
    <div class="be-save"><button class="go" id="beSave">Save box</button>${b.id ? `<button id="beDel" class="danger">Delete box</button>` : ""}</div>`;
  renderResults();
}
function searchLib() {
  const E = st.edit, q = (E.q || "").trim().toLowerCase();
  if (!q) return [];
  const inBox = new Set(E.cards.map((x) => x.card_id));
  return Object.values(st.cards).filter((c) => !inBox.has(c.id) && [c.name, c.source && c.source.setCode, c.source && c.source.number, c.id].some((v) => v && String(v).toLowerCase().includes(q)));
}
function renderResults() {
  const r = searchLib();
  $("#beResults").innerHTML = r.slice(0, 60).map((c) => `<button class="be-card" data-add="${esc(c.id)}">${pic(c.id)}<span>${esc(c.name)}</span><small class="muted">${esc((c.source && [c.source.setCode, c.source.number].filter(Boolean).join(" ")) || "")}</small></button>`).join("")
    + (r.length > 60 ? `<p class="muted">${r.length - 60} more… narrow the search or use “Add all results”.</p>` : "")
    || `<p class="muted">${st.edit.q ? "No cards found (or all already in the box)." : "Type to search."}</p>`;
  $("#beAddAll").textContent = `Add all results (${r.length})`;
  $("#beAddAll").disabled = !r.length;
}
let beQT;
$("#boxEdit").addEventListener("input", (e) => {
  const E = st.edit, t = e.target;
  if (t.id === "beQ") { E.q = t.value; clearTimeout(beQT); beQT = setTimeout(renderResults, 200); return; }
  if (t.dataset.f) E.box[t.dataset.f] = t.type === "checkbox" ? t.checked : t.type === "number" ? +t.value : t.value;
  if (t.dataset.rate) E.box.rates[t.dataset.rate] = +t.value;
  if (t.dataset.rar !== undefined) E.cards[+t.dataset.rar].rarity = t.value;
  if (t.id === "beRar") E.addRar = t.value;
});
$("#boxEdit").addEventListener("change", (e) => { if (e.target.dataset.rar !== undefined) renderBoxEdit(); });
$("#boxEdit").addEventListener("click", async (e) => {
  const E = st.edit, t = e.target.closest("button");
  if (!t) return;
  const pick = $("#beRar") ? $("#beRar").value : "*";
  const rarFor = (id) => (pick === "*" ? (st.cards[id] && String(st.cards[id].rarity || "").trim()) || "C" : pick); // "*" = the rarity printed on the card
  if (t.dataset.add) { E.cards.push({ card_id: t.dataset.add, rarity: rarFor(t.dataset.add) }); return renderBoxEdit(); }
  if (t.dataset.rm !== undefined) { E.cards.splice(+t.dataset.rm, 1); return renderBoxEdit(); }
  if (t.id === "beAddAll") { searchLib().forEach((c) => E.cards.push({ card_id: c.id, rarity: rarFor(c.id) })); E.q = ""; return renderBoxEdit(); }
  if (t.dataset.kind) { E.box.kind = t.dataset.kind; if (t.dataset.kind === "booster") E.cards.forEach((x) => delete x.qty); return renderBoxEdit(); }
  if (t.id === "beSave") return saveBox();
  if (t.id === "beDel") {
    if (!window.confirm(`Delete the box "${E.box.name}"? Cards players already own stay theirs.`)) return;
    try {
      const cl = await Cloud.client();
      const { error } = await cl.from("boxes").delete().eq("id", E.box.id);
      if (error) throw error;
      st.boxes = st.boxes.filter((b) => b.id !== E.box.id);
      delete st.boxCards[E.box.id];
      st.edit = null;
      renderBoxList();
      toast("Box deleted");
    } catch (err) { fail(err); }
  }
});
// a deck product: pick one of your decks; its cards (with copies) and layout are what the buyer gets
function renderDeckEdit(E, b) {
  const total = E.cards.reduce((n, x) => n + (+x.qty || 1), 0);
  const decks = st.myDecks || [];
  $("#boxEdit").innerHTML = `
    <div class="be-kind"><span class="muted">Product:</span><button data-kind="booster">Booster pack</button><button class="on">Deck</button></div>
    <div class="be-grid">
      <label class="field">Name <input data-f="name" value="${esc(b.name)}" maxlength="60"></label>
      <label class="field">Price (coins) <input data-f="price" type="number" min="0" value="${b.price}"></label>
      <label class="field">Order in the Store <input data-f="sort" type="number" value="${b.sort}"></label>
      <label class="field wide">Description <input data-f="description" value="${esc(b.description)}" maxlength="200"></label>
      <label class="field wide">Deck to sell <select id="beDeck"><option value="">Pick one of your decks…</option>${decks.map((d) => `<option value="${esc(d.id)}" ${E.deckId === d.id ? "selected" : ""}>${esc(d.name)} · ${(d.main || []).length} + ${(d.ride || []).filter(Boolean).length} ride${(d.g || []).length ? " + " + d.g.length + " G" : ""}</option>`).join("")}</select></label>
      <label class="field">Cover card <select data-f="cover"><option value="">its grade 3</option>${E.cards.map((x) => `<option value="${esc(x.card_id)}" ${b.cover === x.card_id ? "selected" : ""}>${esc(cardName(x.card_id))}</option>`).join("")}</select></label>
      <label class="chk wide"><input type="checkbox" data-f="active" ${b.active ? "checked" : ""}> In the Store (players can see and buy it)</label>
    </div>
    <h3>Deck list (${total} cards)</h3>
    <div class="be-cards">${E.cards.map((x) => `<div class="be-card">${pic(x.card_id)}<span>${+x.qty || 1}× ${esc(cardName(x.card_id))}</span></div>`).join("") || `<p class="muted">Pick a deck above.</p>`}</div>
    <div class="be-save"><button class="go" id="beSave">Save deck product</button>${b.id ? `<button id="beDel" class="danger">Delete</button>` : ""}</div>`;
}
$("#boxEdit").addEventListener("change", (e) => {
  if (e.target.id !== "beDeck" || !st.edit) return;
  const d = (st.myDecks || []).find((x) => x.id === e.target.value);
  if (!d) return;
  st.edit.deckId = d.id;
  const all = [...(d.ride || []).filter(Boolean), ...(d.main || []), ...(d.g || [])];
  const qty = {};
  all.forEach((id) => (qty[id] = (qty[id] || 0) + 1));
  st.edit.cards = Object.entries(qty).map(([card_id, q]) => ({ card_id, rarity: "C", qty: q }));
  st.edit.box.deck = { name: d.name, format: d.format, energy: !!d.energy, ride: d.ride || [], starter: d.starter || "", main: d.main || [], g: d.g || [], gUnlock: !!d.gUnlock };
  if (!st.edit.box.name || st.edit.box.name === "New box") st.edit.box.name = d.name.slice(0, 60);
  renderBoxEdit();
});
async function saveBox() {
  const E = st.edit, b = E.box;
  if (!b.name.trim()) return toast("Give the box a name", true);
  const isDeck = b.kind === "deck";
  if (isDeck && !b.deck) return toast("Pick the deck to sell", true);
  if (!isDeck && (b.cards_per_pack < 1 || b.cards_per_pack > 20)) return toast("Cards per pack: 1 to 20", true);
  const row = { name: b.name.trim(), description: b.description || "", cover: b.cover || "", price: Math.max(0, b.price | 0), cards_per_pack: Math.min(20, Math.max(1, b.cards_per_pack | 0)), rates: b.rates, guarantee: isDeck ? null : b.guarantee || null, active: !!b.active, sort: b.sort | 0 };
  if (!st.noDecks) Object.assign(row, { kind: isDeck ? "deck" : "booster", deck: isDeck ? b.deck : null });
  try {
    const cl = await Cloud.client();
    // a rarity beyond the first six needs supabase/009_rarities.sql: check before anything is changed (saving replaces the card list)
    if (E.cards.some((x) => !RAR.includes(x.rarity || "C")) || (b.guarantee && !RAR.includes(b.guarantee))) {
      const { error: rankErr } = await cl.rpc("rarity_rank", { r: "C" });
      if (rankErr) return toast("This box uses a rarity the database does not know yet: run supabase/009_rarities.sql in the Supabase SQL Editor, then save again", true);
    }
    let id = b.id;
    if (id) { const { error } = await cl.from("boxes").update(row).eq("id", id); if (error) throw error; }
    else { const { data, error } = await cl.from("boxes").insert(row).select("id").single(); if (error) throw error; id = data.id; }
    const { error: delErr } = await cl.from("box_cards").delete().eq("box_id", id);
    if (delErr) throw delErr;
    const rows = [...new Map(E.cards.map((x) => [x.card_id, { box_id: id, card_id: x.card_id, rarity: x.rarity || "C", ...(st.noDecks ? {} : { qty: Math.max(1, +x.qty || 1) }) }])).values()];
    for (let i = 0; i < rows.length; i += 500) { const { error } = await cl.from("box_cards").insert(rows.slice(i, i + 500)); if (error) throw error; }
    const saved = { ...b, ...row, id };
    st.boxes = st.boxes.filter((x) => x.id !== id).concat(saved).sort((a, c) => a.sort - c.sort || a.id - c.id);
    st.boxCards[id] = rows;
    st.edit = { ...E, box: { ...saved, rates: { ...saved.rates } } };
    renderBoxList();
    toast("Box saved");
  } catch (err) {
    if (/box_cards_rarity_check/.test((err && err.message) || "")) return toast("This box uses a rarity the database does not know yet: run supabase/009_rarities.sql in the Supabase SQL Editor, then save again", true);
    fail(err);
  }
}

// ---------- admin: settings ----------
function renderSettings() {
  const s = st.settings || {};
  $("#setStart").value = s.start_coins ?? 1000;
  $("#setWin").value = s.win_coins ?? 100;
  $("#setLoss").value = s.loss_coins ?? 30;
  $("#setCap").value = s.daily_match_cap ?? 10;
  $("#setReq").checked = s.require_collection ?? true;
  const cp = "max_copies" in s;
  $("#cpSet").hidden = !cp;
  if (cp) { $("#setMax").value = s.max_copies; $("#setGive").value = (s.cp_give || []).join(", "); $("#setCost").value = (s.cp_cost || []).join(", "); }
}
$("#setForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const row = { start_coins: +$("#setStart").value | 0, win_coins: +$("#setWin").value | 0, loss_coins: +$("#setLoss").value | 0, daily_match_cap: +$("#setCap").value | 0, require_collection: $("#setReq").checked };
  if (!$("#cpSet").hidden) {
    const list = (v) => v.split(/[,\s]+/).filter(Boolean).map((x) => Math.max(0, Math.round(+x) || 0)).slice(0, 6);
    const give = list($("#setGive").value), cost = list($("#setCost").value);
    if (give.length !== 6 || cost.length !== 6) { toast("CP lists need six numbers each (ranks 0–5)"); return; }
    Object.assign(row, { max_copies: Math.max(1, +$("#setMax").value | 0), cp_give: give, cp_cost: cost });
  }
  try {
    const cl = await Cloud.client();
    const { error } = await cl.from("app_settings").update(row).eq("id", 1);
    if (error) throw error;
    st.settings = { ...st.settings, ...row };
    try { localStorage.setItem("vt-settings", JSON.stringify(st.settings)); } catch {}
    toast("Settings saved");
  } catch (err) { fail(err); }
});
$("#giveMe").addEventListener("click", async () => {
  try {
    const n = await Cloud.rpc("admin_add_coins", { target: me.id, amount: +$("#giveAmt").value | 0 });
    Auth.set({ ...Auth.get(), coins: n });
    paintCoins();
    toast(`You have ${n.toLocaleString()} coins`);
  } catch (err) { fail(err); }
});

// ---------- start ----------
if (!account) {
  $("#guestNote").hidden = false;
  document.querySelectorAll(".stab, .stabs [data-stab]").forEach((x) => (x.hidden = true));
} else {
  document.querySelectorAll("[data-admin]").forEach((x) => (x.hidden = !isAdmin()));
  Loader.wait(load().then(() => {
    try { localStorage.setItem("vt-settings", JSON.stringify(st.settings)); } catch {}
    showTab(location.hash === "#mine" ? "mine" : "shop");
  }).catch((e) => { $("#boxGrid").innerHTML = `<p class="muted">Couldn't load the Store: ${esc(e.message || e)}</p>`; }));
}

if ($("#mineConvert")) $("#mineConvert").addEventListener("click", async () => { await convertExtras(false); renderMine(); });
