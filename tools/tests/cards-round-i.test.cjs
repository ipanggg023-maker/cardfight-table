// Card round I: a search whose cards go by grade, a bind-zone tier given to the front row, three or more cards discarded
// from the deck at once (a crest's AUTO), crest abilities in the crest zone, and the ✔ checker on the newer blocks.
// The wordings here are short generic rule phrasings written for the tests, not card text.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs"), vm = require("vm"), path = require("path");
const { load, unit, settle, ROOT } = require("./load.cjs");

let uid = 11500;
const inst = (c) => ({ ...c, uid: ++uid });
const slot = (c) => ({ card: inst(c), rest: false, pow: 0, crit: 0, powB: 0, critB: 0 });
const same = (a, b, m) => assert.equal(JSON.stringify(a), JSON.stringify(b), m);
function table() {
  const { Game, TextParse: TP } = load();
  const main = Array.from({ length: 50 }, (_, i) => unit(TP, "m" + i, "Filler " + i, 1));
  const deck = { name: "t", format: "premium", ride: [], main, g: [] };
  Game.newGame(["A", "B"], [deck, deck], { first: 0 });
  const S = Game.state();
  Object.assign(S, { phase: "main", active: 0, controller: 0, turn: 3, pending: null });
  S.players[0].slots.vc = slot(unit(TP, "v", "Vanguard", 3));
  S.players[1].slots.vc = slot(unit(TP, "o", "Other", 3));
  return { Game, TP, S };
}
function checker() {
  const ctx = { console };
  vm.createContext(ctx);
  vm.runInContext(["js/cards.js", "js/schema.js", "js/formats.js", "js/textparse.js", "js/cardcheck.js"].map((f) => fs.readFileSync(path.join(ROOT, f), "utf8")).join("\n;\n") + "\n;this.CardCheck = CardCheck; this.TextParse = TextParse;", ctx);
  return ctx;
}

test(`a search whose cards go by grade: grade 3 to (RC), grade 4 to hand`, () => {
  const { TP } = table();
  const [a] = TP.parse("Search your deck or drop for up to a total of two grade 3 or 4 unit cards with different card names and reveal them, call all revealed grade 3 cards to (RC), and put all revealed grade 4 cards into hand.", { type: "order" }).abilities;
  const m = a.effects.find((e) => e.type === "move");
  assert.equal(m.to, "hand");
  same(m.toIf, { filter: { gmin: 3, gmax: 3 }, to: "RC" });
  assert.equal(a.effects.filter((e) => e.type === "manual").length, 0);
});

test(`'You get "If your bind zone has one or more X cards …, +10000 instead"' = +5000 or +10000 by the count`, () => {
  const { TP } = table();
  const [a] = TP.abilities('[ACT](VC):Perform all of the following.\n・You get "If your bind zone has one or more Moon cards, all of your front row units get [Power]+5000. If it has three or more Moon cards, they get [Power]+10000 instead of +5000." until end of turn.\n・Draw a card.');
  same(a.effects.filter((e) => e.type === "power").map((e) => e.amount), [5000, 10000]);
  assert.equal(a.effects[1].ifCond.n, 3);
});

test(`three or more cards discarded from the deck by your vanguard's ability: a crest puts one on the bottom`, async () => {
  const { Game, TP, S } = table();
  const crest = { ...unit(TP, "cr", "Night Crest", 0), type: "crest", abilities: TP.parse("[AUTO]:When three or more of your cards are discarded from deck at the same time by your vanguard's ability, choose a card from among the discarded cards, and you may put it on the bottom of the deck.", { type: "crest" }).abilities };
  assert.equal(crest.abilities[0].zone, "crest", "a crest's ability works from the crest zone");
  const p = S.players[0];
  p.crest = [inst(crest)];
  p.slots.vc.card.abilities = TP.abilities("[ACT](VC):[COST][discard the top three cards of the deck], draw a card.");
  const bottom = p.deck[0];
  const r = Game.activate("vc", 0); await settle(Game); await r;
  assert.notEqual(p.deck[0], bottom, "a discarded card went to the bottom of the deck");
  assert.equal(p.drop.length, 2, "the other two stay in the drop");
});

test(`the ✔ checker counts costs in 'A or B', mid-ability costs and reduced costs; card-rule lines are fields`, () => {
  const { CardCheck, TextParse: TP } = checker();
  const card = (text, extra = {}) => { const r = TP.parse(text); const { abilities, ...f } = r; return { name: "x", type: "unit", text, abilities, ...f, ...extra }; };
  assert.equal(CardCheck.analyze(card("[AUTO]:When this unit is put on (GC) from hand, [COST][Counter-Blast 1] or [Energy-Blast 3], and draw a card.")).status, "auto");
  assert.equal(CardCheck.analyze(card('[AUTO](Drop):When your unit with "Zed" in its card name is placed on (RC), [COST][Counter-Blast 1], and call this card to the back row (RC) in the same column as that unit. If that unit was placed by the ability of your vanguard with "Star" in its card name, this cost is reduced by [Counter-Blast 1].')).status, "auto");
  assert.equal(CardCheck.analyze(card("[AUTO]:If you rode this unit from hand, reduce this [Soul-Blast] cost by ①. When this unit is placed on (VC), [COST][Soul-Blast 1], draw a card.")).status, "auto");
  assert.equal(CardCheck.analyze(card("[CONT]:The normal ride of this card from a grade 3 card with an Aichi icon and a different card name from this card also becomes a persona ride.\n[CONT](GC):If you have a vanguard with an Aichi icon, this unit gets [Shield]+10000.")).status, "auto");
  assert.equal(CardCheck.analyze(card("[CONT](Bind zone):This card cannot be chosen or moved to other zones by any player's card abilities.")).status, "vanilla");
  assert.equal(CardCheck.analyze(card("[AUTO]Ride Deck:When you ride, put this card into the crest zone, and if you went second, [Energy-Charge 3].\n[CONT]:You may have up to ten energy.")).status, "vanilla");
});
