// How long the game waits on screen at each battle moment (engine beat kinds), so both players can follow it.
// Reduced motion: half. A hidden tab or the editor's test table: 60 ms, so nothing stalls.
const Pace = (() => {
  // cutscenes: keyRide (grade 3 ride), personaRide, stride, skill (Divine / Unique Skill, Regalis Piece)
  const MS = { rpsShow: 2600, fightStart: 3600, finalTurn: 2000, dress: 1900, legion: 2200, draw: 300, ride: 450, keyRide: 1500, personaRide: 2200, stride: 2200, skill: 2500, call: 300, attack: 650, guardTotal: 900, result: 750, checkShow: 1200, checkTrigger: 900, checkMove: 400, finish: 1200 };
  const CUT = new Set(["keyRide", "personaRide", "stride", "skill", "fightStart", "dress", "legion", "finalTurn"]);
  function ms(kind, opts = {}) {
    if (opts.hidden || opts.test) return 60;
    if (opts.noCut && CUT.has(kind)) return 450; // cut-ins switched off in the fight menu: no long pause
    const v = MS[kind] ?? 400;
    return opts.reduced ? Math.round(v / 2) : v;
  }
  return { ms, MS };
})();
if (typeof module !== "undefined" && module.exports) module.exports = Pace;
