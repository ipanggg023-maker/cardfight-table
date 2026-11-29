// Play formats and deck rules. No DOM: shared by the editor, the lobby and the game.
// Sources: docs/rules/03-format-standard.md, 04-format-v-premium.md, 05-format-premium.md
// (Comprehensive Rules ver. 4.59, Fighter's Rules, Deck Construction Rules, as of Nov 2026).

const FORMATS = {
  standard: {
    label: "Standard", sub: "Nation Fight · D cards · ride deck + crest",
    rideDeck: true,        // 4 units G0–G3 + crest; first vanguard = ride deck G0; no G assist
    crest: true,           // Energy Generator (deck.energy)
    gAssist: false,
    poolIcon: "D",         // only cards with the D icon
    identity: "nation",    // one nation (cards with no nation/clan go anywhere)
    trigCaps: { heal: 4, over: 1, crit: 8, draw: 8, front: 8 },
    standTrigger: false,
    gDeck: "unlock",       // only with a listed ride deck / crest (deck.gUnlock)
    restrictions: true,
  },
  vpremium: {
    label: "V Premium", sub: "Clan Fight · V cards · no ride deck",
    rideDeck: false, crest: false, gAssist: true,
    poolIcon: "V", identity: "clan",
    trigCaps: { heal: 4, over: 1 },
    standTrigger: false,
    gDeck: false,
    restrictions: true,
  },
  premium: {
    label: "Premium", sub: "Clan Fight · all cards · no ride deck",
    rideDeck: false, crest: false, gAssist: true,
    poolIcon: null, identity: "clanPremium", // one clan; D cards must be from that clan's nation
    trigCaps: { heal: 4, over: 1 },
    standTrigger: true,
    gDeck: true,           // 0–16 G units of the clan
    restrictions: true,
  },
  extreme: {
    label: "Premium Extreme", sub: "Any clans mixed · all cards · no restriction list",
    rideDeck: false, crest: false, gAssist: true,
    poolIcon: null, identity: null,
    trigCaps: { heal: 4, over: 1 },
    standTrigger: true,
    gDeck: true,
    restrictions: false,
  },
};
const DEFAULT_FORMAT = "standard";
const gDeckAllowed = (deck) => { const F = FORMATS[formatOf(deck)]; return F.gDeck === true || (F.gDeck === "unlock" && !!deck.gUnlock); };
const formatOf = (deck) => FORMATS[deck && deck.format] ? deck.format : DEFAULT_FORMAT;

// Old clan → D nation (official at nation level; the clan rows are [unverified], see docs/rules/01).
const CLAN_NATION = {
  "royal paladin": "Keter Sanctuary", "oracle think tank": "Keter Sanctuary", "angel feather": "Keter Sanctuary",
  "shadow paladin": "Keter Sanctuary", "gold paladin": "Keter Sanctuary",
  "kagero": "Dragon Empire", "tachikaze": "Dragon Empire", "murakumo": "Dragon Empire", "narukami": "Dragon Empire",
  "nubatama": "Dragon Empire", "gear chronicle": "Dragon Empire",
  "nova grappler": "Brandt Gate", "dimension police": "Brandt Gate", "link joker": "Brandt Gate",
  "dark irregulars": "Dark States", "spike brothers": "Dark States", "pale moon": "Dark States",
  "megacolony": "Stoicheia", "great nature": "Stoicheia", "neo nectar": "Stoicheia", "granblue": "Stoicheia",
  "aqua force": "Stoicheia", "genesis": "Stoicheia",
  "bermuda triangle": "Lyrical Monasterio",
};
const NATIONS = ["Keter Sanctuary", "Dragon Empire", "Brandt Gate", "Dark States", "Stoicheia", "Lyrical Monasterio"];
const fmtNorm = (s) => String(s || "").trim().toLowerCase();
const isNationName = (s) => NATIONS.some((n) => fmtNorm(n) === fmtNorm(s));
// Cards with no clan or nation (and "Cray Elemental") belong to every deck (CR 2.2.4–2.2.5)
const isNeutral = (c) => { const k = fmtNorm(c.clan || c.nation); return !k || k === "cray elemental" || k === "-"; };

// Card pool icon: the card's own field, else guessed from its collection number (D-/DZ- = D, V- = V).
// The card's stat line as the official card list prints it:
// "Normal Unit | Dragon Empire | Flame Dragon | Kagero | Grade 3 | Power 13000 | Critical 1 | Shield | Twin Drive!!, Persona Ride"
// Skills follow the same defaults as the engine (Boost G0–1, Intercept G2, Twin Drive G3+, Triple Drive stride G units).
function cardStatLine(c) {
  if (!c) return "";
  const fl = (v, d) => (v === true || v === "1" ? true : v === false || v === "0" ? false : d);
  const num = (n) => (n == null || n === "" ? "" : String(n));
  const type = c.type === "order" ? (c.ticket ? "Ticket" : c.setOrder ? "Set Order" : (c.abilities || []).some((a) => a.kind === "BLITZ") ? "Blitz Order" : "Normal Order")
    : c.type === "trigger" ? "Trigger Unit" : c.type === "g" ? "G Unit" : c.type === "crest" ? "Crest" : c.token ? "Token Unit" : "Normal Unit";
  const parts = [type, c.nation, c.nation2, c.race, c.clan && c.clan !== c.nation ? c.clan : ""].filter((x) => x && x !== "-");
  if (c.type === "crest") return parts.join(" | ");
  parts.push(`Grade ${num(c.grade)}`);
  if (c.type !== "order") {
    parts.push(`Power ${c.type === "g" ? "+" : ""}${num(c.power)}`, `Critical ${num(c.crit || 1)}`, `Shield${c.shield ? " " + c.shield : ""}`);
    const sk = [];
    if (fl(c.boost, c.grade <= 1)) sk.push("Boost");
    if (fl(c.intercept, c.grade === 2)) sk.push("Intercept");
    const dr = +c.drive || (c.type === "g" ? (c.gKind === "guardian" ? 0 : 3) : c.grade >= 3 ? 2 : 1);
    if (dr === 2) sk.push("Twin Drive!!"); else if (dr === 3) sk.push("Triple Drive!!!");
    if (c.persona) sk.push("Persona Ride");
    if (c.kai) sk.push("Kai");
    if (c.aichi) sk.push("Aichi");
    if (c.gift) sk.push("Imaginary Gift: " + c.gift[0].toUpperCase() + c.gift.slice(1));
    if (sk.length) parts.push(sk.join(", "));
    if (c.trigger) {
      const tn = { crit: "Critical", front: "Front", draw: "Draw", heal: "Heal", over: "Over", stand: "Stand" }[c.trigger] || c.trigger;
      parts.push(`${tn} Trigger`, `+${+c.trigPower || (c.trigger === "over" ? 100000000 : 10000)}`);
    }
  }
  return parts.join(" | ");
}
// "DZ-SS03/018EN · RRR"
const cardNoLine = (c) => [c.number || (c.source && c.source.number) || "", c.rarity || ""].filter(Boolean).join(" · ");

function iconOf(c) {
  if (c.icon === "D" || c.icon === "V" || c.icon === "-") return c.icon;
  const num = String((c.source && c.source.number) || c.number || "");
  if (/^(D|DZ)-/i.test(num)) return "D";
  if (/^V-/i.test(num)) return "V";
  return "";
}
// Identity strings for the deck checks
function cardNation(c) {
  if (c.nation && isNationName(c.nation)) return c.nation;
  return CLAN_NATION[fmtNorm(c.clan || c.nation)] || c.nation || "";
}
function cardClan(c) {
  if (c.clan) return c.clan;
  return c.nation && !isNationName(c.nation) ? c.nation : ""; // old cards imported with the clan in "nation"
}

// ---------- restriction lists (editable, stored in this browser) ----------
// { [format]: [{ name, rule: "banned"|"1"|"2"|"noFV" }], choice: { [format]: [[name, name, …], …] } }
const Restrictions = (() => {
  const KEY = "vt-restrict";
  const load = () => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; } };
  return {
    all: load,
    save: (data) => { try { localStorage.setItem(KEY, JSON.stringify(data)); return true; } catch { return false; } },
    of: (fmt) => { const d = load(); return { list: d[fmt] || [], choice: (d.choice && d.choice[fmt]) || [] }; },
  };
})();
const RESTRICT_RULES = { banned: "Restricted (banned)", 1: "Restricted to 1", 2: "Restricted to 2", noFV: "Not as first vanguard" };

// ---------- deck check ----------
// deck: {format, ride:[ids G0..G3] (ride-deck formats), starter: id (other formats), energy, main:[50 ids]}
// Returns a list of problems (empty = legal).
// tokens, tickets and crests are made by effects; they can't be put in a deck (CR 15.4–15.7)
const notForDecks = (c) => !!(c && (c.token || c.ticket || c.type === "crest"));
function validateDeck(deck, byId) {
  const F = FORMATS[formatOf(deck)], errs = [];
  const main = deck.main.map((id) => byId[id]).filter(Boolean);
  const missing = deck.main.length - main.length;
  if (missing) errs.push(`${missing} card(s) in this deck were deleted`);
  let ride = [], extra = [];
  const made = [...main, ...(deck.ride || []).map((id) => byId[id]), ...(deck.g || []).map((id) => byId[id])].filter(notForDecks);
  if (made.length) errs.push(`Tokens, tickets and crests can't be in a deck: ${[...new Set(made.map((c) => c.name))].join(", ")}`);
  if (F.rideDeck) {
    ride = (deck.ride || []).map((id) => byId[id]);
    if (ride.length !== 4 || ride.some((c) => !c)) errs.push("Ride deck needs 4 units (grade 0–3)");
    else if (ride.map((c) => c.grade).join() !== "0,1,2,3") errs.push("Ride deck must be grade 0, 1, 2, 3");
    if (F.crest && !deck.energy) errs.push("Ride deck needs a crest: tick Energy Generator");
  } else {
    const st = byId[deck.starter];
    if (!st) errs.push("Choose a grade 0 first vanguard");
    else {
      if (st.grade !== 0 || st.type === "order") errs.push("The first vanguard must be a grade 0 unit");
      if (!deck.main.includes(deck.starter)) errs.push("The first vanguard must be one of the 50 main deck cards");
    }
  }
  if (main.length !== 50) errs.push(`Main deck has ${main.length}/50 cards`);
  // G deck (CR 8.1.4.3): up to 16 G units, max 4 per name; G units never go in the main deck
  const gcards = (deck.g || []).map((id) => byId[id]).filter(Boolean);
  if (main.some((c) => c.type === "g")) errs.push("G units go in the G deck, not the main deck");
  if (gcards.some((c) => c.type !== "g")) errs.push("Only G units can go in the G deck");
  if (gcards.length > 16) errs.push(`G deck has ${gcards.length}/16 cards`);
  if (gcards.length && !gDeckAllowed(deck)) errs.push(F.gDeck === "unlock" ? "Standard allows a G deck only with a listed ride deck: tick \"My ride deck unlocks a G deck\"" : `${F.label} has no G deck`);
  const gNames = {};
  gcards.forEach((c) => (gNames[c.name] = (gNames[c.name] || 0) + 1));
  Object.entries(gNames).forEach(([n, k]) => { if (k > 4) errs.push(`G deck: "${n}" ${k} copies (max 4)`); });
  // triggers, sentinels and copies count across the main deck and the ride deck (CR 8.1.5–8.1.7)
  const both = [...main, ...ride.filter(Boolean)];
  const count = (fn) => both.filter(fn).length;
  const trig = count((c) => c.trigger);
  if (trig !== 16) errs.push(`Triggers: ${trig}/16`);
  const noType = both.filter((c) => c.type === "trigger" && !c.trigger);
  if (noType.length) errs.push(`Set the trigger type: ${[...new Set(noType.map((c) => c.name))].join(", ")}`);
  for (const [t, max] of Object.entries(F.trigCaps)) {
    const n = count((c) => c.trigger === t);
    if (n > max) errs.push(`Max ${max} ${typeof TRIG !== "undefined" && TRIG[t] ? TRIG[t].name.toLowerCase() : t} triggers (${n})`);
  }
  if (!F.standTrigger && count((c) => c.trigger === "stand")) errs.push("Stand triggers are not allowed in this format");
  if (count((c) => c.sentinel) > 4) errs.push("Max 4 sentinels");
  if (count((c) => c.regalis) > 1) errs.push("Max 1 Regalis Piece");
  if (count((c) => c.ace) > 1) errs.push("Max 1 Ace Unit (CR 14.56)");
  const names = {};
  both.forEach((c) => (names[c.name] = (names[c.name] || 0) + 1));
  // the card's own limit ("You may only have one … in a deck" / "You may have up to sixteen …": card.deckMax) replaces 4
  const maxOf = (n) => { const c = both.find((x) => x.name === n); return c && +c.deckMax > 0 ? +c.deckMax : 4; };
  Object.entries(names).forEach(([n, k]) => { const mx = maxOf(n); if (k > mx) errs.push(`"${n}": ${k} copies (max ${mx}${F.rideDeck ? " incl. ride deck" : ""})`); });
  // card pool
  const all = [...both, ...gcards];
  if (F.poolIcon) {
    const bad = [...new Set(all.filter((c) => iconOf(c) && iconOf(c) !== F.poolIcon).map((c) => c.name))];
    if (bad.length) errs.push(`Not ${F.poolIcon}-icon cards (not legal in ${F.label}): ${bad.slice(0, 4).join(", ")}${bad.length > 4 ? "…" : ""}`);
    const unknown = all.filter((c) => !iconOf(c)).length;
    if (unknown) errs.push(`${unknown} card(s) have no format icon set (D / V). Set it in the card editor`);
  }
  // one nation / one clan
  const pool = all.filter((c) => !isNeutral(c));
  if (F.identity === "nation") {
    // a card with two nations (card.nation2) fits a deck of either one: the deck's nation is the one every card has
    const sets = pool.map((c) => [cardNation(c), c.nation2 && isNationName(c.nation2) ? c.nation2 : ""].filter(Boolean)).filter((s) => s.length);
    const shared = sets.length ? sets.reduce((acc, s) => acc.filter((n) => s.includes(n)), sets[0]) : [];
    if (sets.length && !shared.length) errs.push(`One nation only: ${[...new Set(sets.map((s) => s.join(" / ")))].join(", ")}`);
  } else if (F.identity === "clan") {
    const cs = [...new Set(pool.map(cardClan).filter(Boolean))];
    if (cs.length > 1) errs.push(`One clan only: ${cs.join(", ")}`);
  } else if (F.identity === "clanPremium") {
    // one clan; D-icon cards must belong to that clan's nation (Deck Construction Rules)
    const old = pool.filter((c) => iconOf(c) !== "D"), d = pool.filter((c) => iconOf(c) === "D");
    const cs = [...new Set(old.map(cardClan).filter(Boolean))];
    if (cs.length > 1) errs.push(`One clan only: ${cs.join(", ")}`);
    const home = cs.length === 1 ? CLAN_NATION[fmtNorm(cs[0])] : null;
    const ns = [...new Set(d.map(cardNation).filter(Boolean))];
    if (home && ns.some((n) => n !== home)) errs.push(`D cards must be from ${home} (the ${cs[0]} nation)`);
    else if (!home && ns.length > 1) errs.push(`One nation only for D cards: ${ns.join(", ")}`);
  }
  // restriction list
  if (F.restrictions) {
    const R = Restrictions.of(formatOf(deck));
    for (const r of R.list) {
      const n = names[r.name] || 0;
      if (!n && r.rule !== "noFV") continue;
      if (r.rule === "banned" && n) errs.push(`"${r.name}" is restricted (banned) in ${F.label}`);
      if ((r.rule === "1" || r.rule === "2") && n > +r.rule) errs.push(`"${r.name}" is restricted to ${r.rule}`);
      if (r.rule === "noFV") {
        const fv = F.rideDeck ? byId[(deck.ride || [])[0]] : byId[deck.starter];
        if (fv && fv.name === r.name) errs.push(`"${r.name}" can't be the first vanguard`);
      }
    }
    for (const group of R.choice) {
      const used = group.filter((nm) => names[nm]);
      if (used.length > 1) errs.push(`Choice restriction: only one of ${used.join(", ")}`);
    }
  }
  return errs;
}

// A playable deck from a saved layout {name, format, energy, ride[], main[], g[], starter} and the card library by id.
// missing = card ids the library doesn't have (deleted cards, or cards this browser hasn't synced).
function deckFromLayout(layout, byId) {
  const get = (cid) => byId[cid];
  const missing = [...new Set([...(layout.ride || []), ...(layout.main || []), ...(layout.g || []), layout.starter].filter((cid) => cid && !byId[cid]))];
  const format = formatOf(layout);
  const rideDeck = FORMATS[format].rideDeck;
  const gAllowed = gDeckAllowed(layout);
  const deck = {
    name: layout.name, format,
    sleeve: layout.sleeve || "",
    g: gAllowed ? (layout.g || []).map(get).filter(Boolean) : [],
    energy: rideDeck && !!layout.energy,
    ride: rideDeck ? (layout.ride || []).map(get) : [],
    starter: rideDeck ? null : get(layout.starter) || null,
    main: (layout.main || []).map(get),
  };
  return { deck, missing };
}

// ---------- Foil (by the card's printed rarity) ----------
// Each rarity gets the finish its real printing has: C / TD / T plain; R a light sheen; R+ / RR / TDR / PR holo picture;
// RRR full-card holo with glitter; ORR / SP / VR / OR… etched texture foil; 15thSP / SEC / gold rarities gold textured foil.
// Rarities not listed: the ending decides (…R+ holo, …SP / …SEC gold), otherwise plain.
// Every rarity printed on Vanguard cards (all eras, English and Japanese), grouped by the finish of the real card:
const FOIL_GROUPS = {
  // no foil
  "": ["C", "TD", "SD", "T", "N", "TC", "-"],
  // a light sheen (the plain rare)
  sheen: ["R", "TR", "CR"],
  // foil picture: holo over the art, frame and text plain
  holo: ["R+", "RR", "RR+", "TDR", "PR", "PR+", "SR", "H", "FR", "Re", "RE", "TRR", "EXR", "PRR", "BR"],
  // the whole card is foil, with glitter
  full: ["RRR", "RRR+", "GR", "HR", "TRRR", "RRRR", "EXRRR", "SGR+", "IR", "GRR"],
  // etched / textured foil, full-art specials
  etched: ["SP", "LSP", "MSP", "WO", "ORR", "ORRR", "OR", "OR+", "VR", "VR+", "MSR", "ZR", "XR", "FFR", "DR", "IMR", "MR", "ER", "SPR", "TSP", "ZSP", "WR", "AR", "CHR", "BSR"],
  // gold / secret / signed: gold textured foil
  gold: ["SEC", "SEC+", "SCR", "SVR", "SGR", "LR", "LSR", "DSR", "GCR", "SSR", "SSP", "SP+", "UR", "GSR", "PSR", "SIGN", "SIR", "FFR+", "LGR", "ORR+", "XRR", "SECV", "10thRRR", "10thSP", "10thSEC", "15thSP", "20thSP", "15thRRR", "15thSEC", "25thSP"],
};
const FOIL_OF = Object.fromEntries(Object.entries(FOIL_GROUPS).flatMap(([tier, list]) => list.map((r) => [r, tier])));
// a rarity not in the list goes by how it is written: anniversary / secret / signed → gold, …SP → etched, RRR → full, RR / R+ → holo, R → sheen
function foilOf(card, rarity) {
  const r = String(rarity || (card && card.rarity) || "").trim();
  if (!r || (card && (card.type === "locked" || card.type === "deleted"))) return "";
  if (r in FOIL_OF) return FOIL_OF[r];
  const u = r.toUpperCase();
  if (u in FOIL_OF) return FOIL_OF[u];
  if (/^\d+TH|SEC|SECRET|SIGN|GOLD|LSR|DSR|SCR/.test(u)) return "gold";
  if (/SP$|SP\+$|^OR|^VR/.test(u)) return "etched";
  if (/RRR/.test(u)) return "full";
  if (/RR|R\+$/.test(u)) return "holo";
  if (/R$/.test(u)) return "sheen";
  return "";
}
// the two layers a foiled face carries (rainbow foil + light glare); the face needs class "foiled f-<tier>"
const foilLayers = (tier) => (tier ? `<i class="foil-l" aria-hidden="true"></i><i class="foil-g" aria-hidden="true"></i>` : "");
// a picture wrapped with its foil (editor grids, store, card detail): tilt = leans toward the pointer
const foilWrap = (card, inner, tilt = false, rarity = "") => {
  const t = foilOf(card, rarity);
  return t ? `<span class="foilwrap foiled f-${t}${tilt ? " tilt" : ""}">${inner}${foilLayers(t)}</span>` : inner;
};
// the pointer moves the foil and the glare (CSS variables --px / --py 0..1; only transforms use them)
if (typeof document !== "undefined") {
  let cur = null;
  const set = (el, x, y) => { el.style.setProperty("--px", x.toFixed(3)); el.style.setProperty("--py", y.toFixed(3)); };
  document.addEventListener("pointermove", (e) => {
    const el = e.target && e.target.closest ? e.target.closest(".foiled") : null;
    if (cur && cur !== el) { cur.classList.remove("foil-on"); cur.style.removeProperty("--px"); cur.style.removeProperty("--py"); }
    cur = el;
    if (!el) return;
    const r = el.getBoundingClientRect();
    if (!r.width) return;
    el.classList.add("foil-on");
    set(el, Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)));
  }, { passive: true });
}

// Rarity order (low → high) for the Store's "last card is at least": by finish, the same order as FOIL_GROUPS
// (no foil < R < holo < full holo < etched < gold). supabase/009_rarities.sql ranks them the same way.
const FOIL_RANK = { "": 0, sheen: 1, holo: 2, full: 3, etched: 4, gold: 5 };
const FOIL_LABEL = { "": "No foil", sheen: "Rare (shine)", holo: "Holo picture", full: "Full holo", etched: "Etched / special", gold: "Gold / secret" };
const RARITIES = Object.values(FOIL_GROUPS).flat();
const rarityRank = (r) => FOIL_RANK[foilOf(null, r)] || 0;
const byRarity = (a, b) => rarityRank(a) - rarityRank(b) || (RARITIES.indexOf(a) + 1 || 999) - (RARITIES.indexOf(b) + 1 || 999);
// <option>s for a rarity picker, grouped by finish (an unknown current value is kept at the top)
function rarityOptions(sel) {
  const e = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const extra = sel && !RARITIES.includes(sel) ? `<option selected>${e(sel)}</option>` : "";
  return extra + Object.entries(FOIL_GROUPS).map(([t, list]) => `<optgroup label="${FOIL_LABEL[t]}">${list.map((r) => `<option ${r === sel ? "selected" : ""}>${e(r)}</option>`).join("")}</optgroup>`).join("");
}

// Order cards printed sideways (their picture is landscape): before they are played they stand upright like every card,
// so we make a turned copy (90° clockwise, the whole picture: nothing stretched or cut) in memory. Stored files stay as they
// are. register(cards) remembers which picture addresses belong to orders (db.js calls it); turn(src) → blob: URL or null.
const Upright = (() => {
  const orders = new Set(), done = new Map();
  const register = (cards) => (cards || []).forEach((c) => { if (c && c.type === "order") [c.image, c.source && c.source.imageWeb].forEach((u) => u && orders.add(u)); });
  function turn(src) {
    if (done.has(src)) return done.get(src);
    const p = fetch(src).then((r) => { if (!r.ok) throw new Error("http " + r.status); return r.blob(); }).then((b) => createImageBitmap(b)).then((bm) => {
      const cv = document.createElement("canvas");
      cv.width = bm.height; cv.height = bm.width;
      const g = cv.getContext("2d");
      g.translate(cv.width, 0); g.rotate(Math.PI / 2); g.drawImage(bm, 0, 0);
      return new Promise((ok) => cv.toBlob((blob) => ok(blob ? URL.createObjectURL(blob) : null), "image/png"));
    }).catch(() => null); // a picture we may not read (another site without permission) stays as it is
    done.set(src, p);
    return p;
  }
  return { register, turn, isOrder: (src) => orders.has(src) };
})();

// Landscape card pictures (wider than tall) on any page get class "wide": grids show them whole instead of cropping them
if (typeof document !== "undefined") {
  document.addEventListener("load", (e) => {
    const i = e.target;
    if (!i || i.tagName !== "IMG") return;
    const wide = i.naturalWidth > i.naturalHeight * 1.1, src = i.getAttribute("src");
    i.classList.toggle("wide", wide);
    // an order card stands upright like any card until it is played: swap in the turned picture
    if (wide && Upright.isOrder(src)) Upright.turn(src).then((u) => { if (u && i.getAttribute("src") === src) i.src = u; });
  }, true);
}
