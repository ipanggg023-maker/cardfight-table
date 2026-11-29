// Card round J: Arms put on the vanguard by abilities (from drop / hand / deck), "your vanguard is armed",
// Left / Right Deity Arms, overDress instead of a call, "for each grade of that unit", "all of them if you went second",
// cards with different names. The wordings here are short generic rule phrasings written for the tests, not card text.
const test = require("node:test");
const assert = require("node:assert/strict");
const { load, unit, settle } = require("./load.cjs");

let uid = 12500;
const inst = (c) => ({ ...c, uid: ++uid });
const slot = (c) => ({ card: inst(c), rest: false, pow: 0, crit: 0, powB: 0, critB: 0 });
const same = (a, b, m) => assert.equal(JSON.stringify(a), JSON.stringify(b), m);
function table(first = 0) {
  const { Game, TextParse: TP } = load();
  const main = Array.from({ length: 50 }, (_, i) => unit(TP, "m" + i, "Filler " + i, 1));
  const deck = { name: "t", format: "premium", ride: [], main, g: [] };
  Game.newGame(["A", "B"], [deck, deck], { first });
  const S = Game.state();
  Object.assign(S, { phase: "main", active: 0, controller: 0, turn: 3, pending: null });
  S.players[0].slots.vc = slot(unit(TP, "v", "Moon Queen", 3));
  S.players[1].slots.vc = slot(unit(TP, "o", "Other", 3));
  return { Game, TP, S, p: S.players[0] };
}
const arms = (TP, id, name, side, extra = {}) => inst({ ...unit(TP, id, name, 2), type: "order", arms: true, armsName: "Moon Queen", text: `${side ? side + " Deity Arms" : "Arms"} - "Moon Queen"`, abilities: [], ...extra });
const act = async (Game, i = 0) => { const r = Game.activate("vc", i); await settle(Game); await r; };

test("an ability arms a card from drop; the Arms filter offers nothing else", async () => {
  const { Game, TP, p } = table();
  p.slots.vc.card.abilities = TP.abilities("[ACT](VC):Choose an Arms card from your drop, and arm it to this unit.");
  const sword = arms(TP, "s", "Moon Sword", "Right");
  p.drop = [inst(unit(TP, "x", "Not Arms", 1)), sword];
  await act(Game);
  same(p.slots.vc.arms.map((c) => c.name), ["Moon Sword"]);
  same(p.drop.map((c) => c.name), ["Not Arms"]);
});

test("one Arms per side: a new Left Deity Arms sends the old one to the drop", async () => {
  const { Game, TP, p } = table();
  p.slots.vc.card.abilities = TP.abilities("[ACT](VC):Choose an Arms card from your drop, and arm it to this unit.");
  p.slots.vc.arms = [arms(TP, "a", "Old Shield", "Left"), arms(TP, "b", "Moon Sword", "Right")];
  p.drop = [arms(TP, "c", "New Shield", "Left")];
  await act(Game);
  same(p.slots.vc.arms.map((c) => c.name), ["Moon Sword", "New Shield"]);
  same(p.drop.map((c) => c.name), ["Old Shield"]);
});

test("an Arms whose vanguard is only 'also regarded as' that name can be armed", async () => {
  const { Game, TP, p } = table();
  Object.assign(p.slots.vc.card, { name: "Sun King", alias: ["Moon Queen"], abilities: TP.abilities("[ACT](VC):Choose an Arms card from your drop, and arm it to this unit.") });
  p.drop = [arms(TP, "s", "Moon Sword", "")];
  await act(Game);
  same((p.slots.vc.arms || []).map((c) => c.name), ["Moon Sword"]);
});

test("'when your vanguard is armed' works from the drop and the called unit gets the power", async () => {
  const { Game, TP, p } = table();
  p.slots.vc.card.abilities = TP.abilities("[ACT](VC):Choose an Arms card from your drop, and arm it to this unit.");
  const lurker = inst({ ...unit(TP, "l", "Lurker", 2), abilities: TP.abilities("[AUTO](Drop):When your vanguard is armed, call this card to (RC), and it gets [Power] +5000 until end of turn.") });
  assert.equal(lurker.abilities[0].when, "vcArmed");
  p.drop = [arms(TP, "s", "Moon Sword", "Right"), lurker];
  await act(Game);
  const key = Game.rcOf(0).find((k) => p.slots[k] && p.slots[k].card.name === "Lurker");
  assert.ok(key, "it was called");
  assert.equal(Game.power(0, key), 15000);
});

test("'arm one from among them, and put the rest into soul'", async () => {
  const { Game, TP, p } = table();
  p.slots.vc.card.abilities = TP.abilities("[ACT](VC):Choose up to a total of two Arms cards from your hand or drop, arm one to your vanguard from among them, and put the rest into soul.");
  p.hand = [arms(TP, "s", "Moon Sword", "Right")];
  p.drop = [arms(TP, "t", "Moon Shield", "Left")];
  p.soul = [];
  const r = Game.activate("vc", 0);
  for (let i = 0; i < 40; i++) {
    await new Promise((ok) => setTimeout(ok, 0));
    const P = Game.state().pending;
    if (P) Game.answer(P.options.slice(0, P.max).map((o) => o.id).slice(0, /Arm one/.test(P.prompt) ? 1 : P.max));
  }
  await r;
  assert.equal(p.slots.vc.arms.length, 1);
  assert.equal(p.soul.length, 1);
});

test("an Arms can put itself into the drop as a cost and arm another Left Deity Arms with a different name", () => {
  const { TP } = table();
  const [a] = TP.abilities("[AUTO](VC):At the end of your turn, [COST][Counter-Blast 1 & put this card into drop], choose a card with the Left Deity Arms ability and a different card name from this card from your drop, and arm it to your vanguard.");
  const m = a.effects.find((e) => e.type === "move");
  same(m.filter, { armsSide: "left", diffNameSelf: true, arms: true });
  same(a.costs.map((c) => c.type), ["CB", "move"]);
});

test("'call it to (RC) … you may overDress it instead' puts it on the named rear-guard", async () => {
  const { Game, TP, p } = table();
  p.slots.vc.card.abilities = TP.abilities('[ACT](VC):Choose a grade 1 or less card from your drop, and call it to (RC). If you chose a card with "Ripper" in its card name, you may [overDress] it on a "Comet" on your (RC) instead of calling it.');
  p.slots.fl = slot(unit(TP, "c", "Comet", 2));
  p.drop = [inst(unit(TP, "r", "Ripper", 1))];
  await act(Game);
  assert.equal(p.slots.fl.card.name, "Ripper");
  same(p.slots.fl.under.map((c) => c.name), ["Comet"]);
  assert.equal(p.drop.length, 0);
});

test("power for each grade of the attacked unit", () => {
  const { TP } = table();
  const r = TP.parse("[AUTO](Drop):When your unit is attacked, [COST][remove this card from drop], choose one of your units being attacked, and it gets [Power] +5000 until end of that battle for each grade of that unit.", { type: "order" });
  const e = r.abilities[0].effects[0];
  assert.equal(e.target, "attacked");
  assert.equal(e.perGrade, true);
});

test("'perform one of the following; all of them if you went second'", async () => {
  const text = '[ACT](VC):Perform one of the following, and shuffle the deck. If you went second, perform all of the following instead of one.\n・Search your deck for up to one "Moon Sword, Rina", reveal it and put it into hand.\n・Search your deck for up to one "Moon Shield", reveal it and put it into hand.';
  const { Game, TP, p, S } = table(1); // player 0 went second
  p.slots.vc.card.abilities = TP.abilities(text);
  assert.equal(p.slots.vc.card.abilities[0].effects.find((e) => e.type === "move").filter.nameExact, "Moon Sword, Rina");
  p.deck.push(inst(unit(TP, "a", "Moon Sword, Rina", 1)), inst(unit(TP, "b", "Moon Shield", 1)));
  p.hand = [];
  S.active = 0;
  await act(Game);
  same(p.hand.map((c) => c.name).sort(), ["Moon Shield", "Moon Sword, Rina"]);
});

test("two Arms with different card names, and a 'during the battle your vanguard attacked' rule", () => {
  const { TP } = table();
  const [a] = TP.abilities("[ACT](VC):Search your deck for up to two Arms cards with different card names, discard them, and shuffle the deck.");
  const m = a.effects.find((e) => e.type === "move");
  assert.equal(m.diffNames, true);
  assert.equal(m.filter.arms, true);
  const [c] = TP.abilities("[CONT](VC):During the battle your vanguard attacked, when your opponent would call cards from hand to (GC), they must call two or more at the same time.");
  same(c.conds, [{ type: "inBattleAtt" }]);
  assert.equal(c.effects.filter((e) => e.type === "manual").length, 0);
});

test("a [DressBoost] line is an ability of its own; overDress counts as being placed on (RC)", async () => {
  const { Game, TP, p } = table();
  const [d] = TP.abilities("[DressBoost] - [AUTO](RC):When this unit boosts in the [overDress] state, all of your front row units get [Power] +5000 until end of turn for each card your vanguard is armed with.");
  same([d.when, d.keyword, d.effects[0].per], ["boost", "DressBoost", "myArms"]);
  same(d.conds, [{ type: "dressed" }]);
  const dresser = inst({ ...unit(TP, "dz", "Dresser", 2), dress: true, overDress: "Comet", abilities: TP.abilities("[AUTO]:When this unit is placed on (RC), draw a card.") });
  p.slots.fl = slot(unit(TP, "c", "Comet", 2));
  p.hand = [dresser];
  const r = Game.overDress(dresser.uid, "fl"); await settle(Game); await r;
  assert.equal(p.hand.length, 1, "the placed ability drew a card");
});

test("'non-sentinel' means not a sentinel", () => {
  const { TP } = table();
  const [a] = TP.abilities("[ACT](VC):Look at the top seven cards of your deck, choose up to one non-sentinel unit card from among them, reveal it and put it into hand, and shuffle the deck.");
  assert.equal(a.effects.find((e) => e.type === "move").filter.sentinel, "no");
});

test("a rear-guard's 'at the end of the battle your vanguard attacked' triggers", async () => {
  const { Game, TP, S, p } = table();
  p.slots.fl = slot(unit(TP, "w", "Watcher", 2, '[AUTO](RC)[1/turn]:At the end of the battle your vanguard with "Moon" in its card name attacked, Soul-Charge 1.'));
  assert.equal(p.slots.fl.card.abilities[0].when, "vcBattleEnd");
  Object.assign(S, { phase: "battle" });
  p.soul = []; // drive checks move cards to the hand, never to the soul
  const r = Game.attack("vc", false, "vc"); await settle(Game); await r;
  for (let i = 0; i < 3 && Game.state().battle; i++) { const g = Game.confirmGuard(); await settle(Game); await g; }
  assert.equal(Game.state().battle, null, "the battle ended");
  assert.equal(p.soul.length, 1, "the watcher charged");
});
