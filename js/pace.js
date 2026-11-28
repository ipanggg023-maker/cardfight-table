// How long the game waits on screen at each battle moment (engine beat kinds), so both players can follow it.
// Reduced motion: half. A hidden tab or the editor's test table: 60 ms, so nothing stalls.
const Pace = (() => {
  // cutscenes: keyRide (grade 3 ride), personaRide, stride, skill (Divine / Unique Skill, Regalis Piece)
  const MS = { fightStart: 2200, dress: 1900, legion: 2200, draw: 300, ride: 450, keyRide: 1500, personaRide: 2200, stride: 2200, skill: 2500, call: 300, attack: 650, guardTotal: 900, result: 750, checkShow: 1200, checkTrigger: 900, checkMove: 400, finish: 1200 };
  function ms(kind, opts = {}) {
    if (opts.hidden || opts.test) return 60;
    const v = MS[kind] ?? 400;
    return opts.reduced ? Math.round(v / 2) : v;
  }
  return { ms, MS };
})();
if (typeof module !== "undefined" && module.exports) module.exports = Pace;
