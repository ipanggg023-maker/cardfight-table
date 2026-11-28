// Dear Days 2 style flow (Game.setFlow): the battle phase ends by itself, every AUTO waits for "Activate",
// rock-paper-scissors decides who goes first.
const test = require("node:test");
const assert = require("node:assert/strict");
const { load, unit, settle } = require("./load.cjs");

let uid = 12500;
const inst = (c) => ({ ...c, uid: ++uid });
const slot = (c) => ({ card: inst(c), rest: false, pow: 0, crit: 0, powB: 0, critB: 0 });
const tick = () => new Promise((r) => setTimeout(r, 0));
function table(flow, phase = "main", turn = 3) {
  const { Game, TextParse: TP, Bot } = load();
  const main = Array.from({ length: 50 }, (_, i) => unit(TP, "m" + i, "Filler " + i, 1));
  const deck = { name: "t", format: "premium", ride: [], main, g: [] };
  Game.newGame(["A", "B"], [deck, deck], { first: 0 });
  Game.setFlow(flow);
  const S = Game.state();
  Object.assign(S, { phase, active: 0, controller: 0, turn, pending: null });
  S.players[0].slots.vc = slot(unit(TP, "v", "Vanguard", 3));
  S.players[1].slots.vc = slot(unit(TP, "o", "Other", 3));
  return { Game, TP, S, Bot };
}

test("battle phase with no possible attacker ends by itself (first player, turn 1)", async () => {
  const { Game, S } = table({ autoEnd: true }, "main", 1);
  const r = Game.toBattle(); await settle(Game); await r;
  assert.equal(S.turn, 2, "the turn moved on");
  assert.equal(S.active, 1);
});

test("without the flow the battle phase waits (rules tests keep the plain engine)", async () => {
  const { Game, S } = table({ autoEnd: false }, "main", 1);
  const r = Game.toBattle(); await settle(Game); await r;
  assert.equal(S.turn, 1);
  assert.equal(S.phase, "battle");
});

test("after the last possible attack the battle phase ends by itself", async () => {
  const { Game, S } = table({ autoEnd: true }, "battle", 3);
  const a = Game.attack("vc", false, "vc"); await settle(Game); await a;
  const g = Game.confirmGuard(); await settle(Game); await g;
  assert.equal(S.turn, 4, "no other unit could attack, so the turn ended");
});

test("every AUTO waits for Activate, with its text; a 'you may' one can be left unused", async () => {
  const { Game, TP, S } = table({ confirmAuto: true });
  const p = S.players[0];
  const c = inst(unit(TP, "x", "Drawer", 1, "[AUTO]:When this unit is placed on (RC), draw a card."));
  p.hand.push(c);
  const hand = p.hand.length;
  const r = Game.call(c.uid, "fl");
  for (let i = 0; i < 10 && !S.pending; i++) await tick();
  assert.ok(S.pending, "a mandatory AUTO waits");
  assert.equal(S.pending.prompt, "Select the ability to resolve");
  assert.match(S.pending.options[0].label, /^Activate · Drawer: /);
  assert.equal(S.pending.options.length, 1, "mandatory: no Don't use");
  Game.answer([S.pending.options[0].id]);
  await settle(Game); await r;
  assert.equal(p.hand.length, hand, "called one, drew one");

  const d = inst(unit(TP, "y", "Maybe", 1, "[AUTO]:When this unit is placed on (RC), you may draw a card."));
  p.hand.push(d);
  const r2 = Game.call(d.uid, "fr");
  for (let i = 0; i < 10 && !S.pending; i++) await tick();
  const skip = S.pending.options.find((o) => /^Don't use/.test(o.label));
  assert.ok(skip, "'you may' can be left unused");
  const before = p.hand.length;
  Game.answer([skip.id]);
  await settle(Game); await r2;
  assert.equal(p.hand.length, before, "not used: no draw");
});

test("rock-paper-scissors: the winner picks first or second, then the mulligan", async () => {
  const { Game, TextParse: TP } = load();
  const main = Array.from({ length: 50 }, (_, i) => unit(TP, "m" + i, "Filler " + i, 1));
  const deck = { name: "t", format: "premium", ride: [], main, g: [] };
  Game.newGame(["A", "B"], [deck, deck], { rps: true });
  const S = Game.state();
  assert.equal(S.phase, "rps");
  await tick();
  assert.equal(S.pending.player, 0);
  Game.answer(["paper"]); await tick();
  assert.equal(S.pending.player, 1, "then the other player picks");
  Game.answer(["rock"]); await tick();
  assert.equal(S.pending.player, 0, "paper beats rock: A chooses");
  assert.match(S.pending.prompt, /first or go second/);
  Game.answer(["2nd"]); await tick();
  assert.equal(S.phase, "mulligan");
  assert.equal(S.first, 1, "A chose to go second");
});

test("the bot throws a random hand", () => {
  const { Bot } = load();
  const picks = new Set();
  for (let i = 0; i < 40; i++) {
    const view = { pending: { player: 1, prompt: "Determining who is going first", options: [{ id: "rock" }, { id: "paper" }, { id: "scissors" }], min: 1, max: 1 }, players: [{ hand: [] }, { hand: [] }] };
    picks.add(Bot.decide(view, 1, "normal")[0].args[0][0]);
  }
  assert.ok(picks.size > 1, "not always the same throw");
});
