// The in-fight menu: Concede ends the game at once for that player (even during a choice); Final Turn is declared once,
// on your own turn, with its own beat so both screens can play the call-out.
const test = require("node:test");
const assert = require("node:assert/strict");
const { load, unit, settle } = require("./load.cjs");

function game() {
  const { Game, TextParse: TP } = load();
  const main = Array.from({ length: 50 }, (_, i) => unit(TP, "m" + i, "Filler " + i, 1));
  const deck = { name: "t", format: "premium", ride: [], main, g: [] };
  Game.newGame(["A", "B"], [deck, deck], { first: 0 });
  const beats = [];
  Game.setPace(async (k) => { beats.push(k); });
  return { Game, beats };
}

test("conceding makes the other player win, even while a choice is open", async () => {
  const { Game } = game();
  const S = Game.state();
  assert.ok(S.pending || S.phase === "mulligan");
  const r = Game.concede(1);
  assert.equal(r.ok, true);
  assert.equal(Game.state().winner, 0);
  assert.equal(Game.concede(0).ok, false); // the game is over
});

test("Final Turn: only the turn player, once per turn, with a finalTurn beat", async () => {
  const { Game, beats } = game();
  let r = Game.mulligan([]); await settle(Game); await r;
  r = Game.mulligan([]); await settle(Game); await r;
  const S = Game.state();
  const other = 1 - S.active;
  assert.equal((await Game.finalTurn(other)).ok, false);
  r = Game.finalTurn(S.active); await settle(Game);
  assert.equal((await r).ok, true);
  assert.ok(beats.includes("finalTurn"), beats.join(","));
  assert.equal(Game.state().finalTurn.pi, S.active);
  assert.equal((await Game.finalTurn(S.active)).ok, false);
});
