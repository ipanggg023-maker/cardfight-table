// Cutscene beats: the engine pauses on its own beat for a grade 3 ride (keyRide), a persona ride (personaRide)
// and a Divine Skill (skill, with S.resolving.special), so both screens can play the scene.
const test = require("node:test");
const assert = require("node:assert/strict");
const { load, unit, settle } = require("./load.cjs");

let uid = 13500;
const inst = (c) => ({ ...c, uid: ++uid });
const slot = (c) => ({ card: inst(c), rest: false, pow: 0, crit: 0, powB: 0, critB: 0 });
function table(phase) {
  const { Game, TextParse: TP } = load();
  const main = Array.from({ length: 50 }, (_, i) => unit(TP, "m" + i, "Filler " + i, 1));
  const deck = { name: "t", format: "premium", ride: [], main, g: [] };
  Game.newGame(["A", "B"], [deck, deck], { first: 0 });
  const beats = [];
  Game.setPace(async (k) => { beats.push(k); });
  const S = Game.state();
  Object.assign(S, { phase, active: 0, controller: 0, turn: 3, pending: null });
  S.players[0].slots.vc = slot(unit(TP, "v", "Hero", 3, "", { persona: true }));
  S.players[1].slots.vc = slot(unit(TP, "o", "Other", 3));
  return { Game, TP, S, beats };
}

test("a persona ride pauses on personaRide, a plain grade 3 ride on keyRide", async () => {
  let t = table("ride");
  const same = inst(unit(t.TP, "v", "Hero", 3, "", { persona: true }));
  t.S.players[0].hand.push(same);
  let r = t.Game.rideFromHand(same.uid); await settle(t.Game); await r;
  assert.ok(t.beats.includes("personaRide"), t.beats.join(","));
  assert.ok(!t.beats.includes("keyRide"));

  t = table("ride");
  const other = inst(unit(t.TP, "x", "Someone Else", 3));
  t.S.players[0].hand.push(other);
  r = t.Game.rideFromHand(other.uid); await settle(t.Game); await r;
  assert.ok(t.beats.includes("keyRide"), t.beats.join(","));
  assert.ok(!t.beats.includes("personaRide"));
});

test("a Divine Skill pauses on the skill beat and names itself in S.resolving.special", async () => {
  const t = table("main");
  const ab = t.TP.abilities("[ACT](VC):Draw a card.")[0];
  ab.once = "divine";
  t.S.players[0].slots.vc.card.abilities = [ab];
  const r = t.Game.activate("vc", 0); await settle(t.Game); await r;
  assert.ok(t.beats.includes("skill"), t.beats.join(","));
  assert.equal(t.S.resolving.special, "DIVINE SKILL");

  const t2 = table("main");
  t2.S.players[0].slots.vc.card.abilities = t2.TP.abilities("[ACT](VC):Draw a card.");
  const r2 = t2.Game.activate("vc", 0); await settle(t2.Game); await r2;
  assert.ok(!t2.beats.includes("skill"), "an ordinary ability has no cutscene");
});

test("both mulligans done: the fight starts with its own beat before the first draw", async () => {
  const { Game, TextParse: TP } = load();
  const main = Array.from({ length: 50 }, (_, i) => unit(TP, "m" + i, "Filler " + i, 1));
  const deck = { name: "t", format: "premium", ride: [], main, g: [] };
  Game.newGame(["A", "B"], [deck, deck], { first: 0 });
  const beats = [];
  Game.setPace(async (k) => { beats.push(k); });
  let r = Game.mulligan([]); await settle(Game); await r;
  assert.ok(!beats.includes("fightStart"));
  r = Game.mulligan([]); await settle(Game); await r;
  assert.equal(beats[0], "fightStart", beats.join(","));
  assert.ok(beats.indexOf("draw") > 0);
});

test("an overDress pauses on the dress beat and names the scene in S.scene", async () => {
  const t = table("main");
  t.S.players[0].slots.fl = slot(unit(t.TP, "r", "Old Friend", 2));
  const d = inst(unit(t.TP, "d", "Dressed Star", 2, "", { dress: true }));
  t.S.players[0].hand.push(d);
  const r = t.Game.overDress(d.uid, "fl"); await settle(t.Game); await r;
  assert.ok(t.beats.includes("dress"), t.beats.join(","));
  assert.equal(t.S.scene.kind, "overDress");
  assert.equal(t.S.scene.uid, d.uid);
});

test("a Seek Mate legion pauses on the legion beat", async () => {
  const t = table("main");
  t.S.players[0].deck.push(inst(unit(t.TP, "mate", "Mate Wing", 3)));
  const ab = t.TP.abilities("[ACT](VC):Draw a card.")[0];
  ab.effects = [{ type: "seekMate", text: "Mate Wing" }];
  t.S.players[0].slots.vc.card.abilities = [ab];
  const r = t.Game.activate("vc", 0); await settle(t.Game); await r;
  assert.ok(t.beats.includes("legion"), t.beats.join(","));
  assert.equal(t.S.scene.kind, "legion");
});
