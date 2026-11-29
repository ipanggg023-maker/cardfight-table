// Rock-paper-scissors before the game: both throws and the winner are kept in the state so both screens can show them.
const test = require("node:test");
const assert = require("node:assert/strict");
const { load, unit } = require("./load.cjs");
const tick = () => new Promise((ok) => setTimeout(ok, 0));

test("the throws and the winner are shown, a tie goes again, and the record is cleared when the game starts", async () => {
  const { Game, TextParse: TP } = load();
  const main = Array.from({ length: 50 }, (_, i) => unit(TP, "m" + i, "Filler " + i, i % 4));
  const deck = { name: "t", format: "premium", ride: [], main, g: [] };
  const seen = [];
  Game.setPace(async (kind) => { if (kind === "rpsShow") seen.push(JSON.parse(JSON.stringify(Game.snapshot(1).rpsShow))); });
  Game.newGame(["A", "B"], [deck, deck], { rps: true });
  const answer = async (id) => { for (let i = 0; i < 30 && !Game.state().pending; i++) await tick(); Game.answer([id]); await tick(); };
  await answer("rock"); await answer("rock");
  await answer("paper"); await answer("rock");
  await answer("1st");
  for (let i = 0; i < 10; i++) await tick();
  assert.equal(JSON.stringify(seen), JSON.stringify([{ picks: ["rock", "rock"], winner: null, round: 1 }, { picks: ["paper", "rock"], winner: 0, round: 2 }]));
  assert.equal(Game.state().phase, "mulligan");
  assert.equal(Game.state().rpsShow, null);
});
