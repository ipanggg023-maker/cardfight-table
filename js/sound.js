// Short game sounds made in the browser (Web Audio oscillators, no sound files, all original).
// Nothing plays before the player has interacted with the page (browser rule); without Web Audio it stays silent.
// Mute is remembered in localStorage "vt-sound" ("off" / "on").
const Sound = (() => {
  let ctx = null, unlocked = false, bus = null;
  const get = () => { try { return localStorage.getItem("vt-sound") !== "off"; } catch { return true; } };
  let on = get();
  const AC = typeof window !== "undefined" ? window.AudioContext || window.webkitAudioContext : null;
  function audio() {
    if (!AC || !unlocked) return null;
    if (!ctx) {
      try { ctx = new AC(); } catch { return null; }
      // everything goes through one compressor, so layered scenes never clip
      try { bus = ctx.createDynamicsCompressor(); bus.threshold.value = -14; bus.ratio.value = 6; bus.connect(ctx.destination); } catch { bus = null; }
    }
    if (ctx.state === "suspended") ctx.resume().catch(() => {});
    return ctx;
  }
  if (typeof document !== "undefined") {
    const unlock = () => { unlocked = true; audio(); };
    document.addEventListener("pointerdown", unlock, { once: true, capture: true });
    document.addEventListener("keydown", unlock, { once: true, capture: true });
  }
  const out = (a) => bus || a.destination;
  // one tone: type, start / end frequency, length, volume, delay
  function tone(a, type, f0, f1, dur, vol, at = 0) {
    const t = a.currentTime + at, o = a.createOscillator(), g = a.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(out(a));
    o.start(t); o.stop(t + dur + 0.02);
  }
  // a short noise burst (whoosh / thud)
  function noise(a, dur, vol, from, to, at = 0) {
    const t = a.currentTime + at, n = Math.floor(a.sampleRate * dur), buf = a.createBuffer(1, n, a.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n);
    const src = a.createBufferSource(), f = a.createBiquadFilter(), g = a.createGain();
    src.buffer = buf; f.type = "bandpass"; f.frequency.setValueAtTime(from, t); f.frequency.exponentialRampToValueAtTime(to, t + dur);
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f).connect(g).connect(out(a));
    src.start(t);
  }
  // a rising noise sweep (the build-up before an impact)
  function riser(a, dur, vol, from, to, at = 0) {
    const t = a.currentTime + at, n = Math.floor(a.sampleRate * dur), buf = a.createBuffer(1, n, a.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
    const src = a.createBufferSource(), f = a.createBiquadFilter(), g = a.createGain();
    src.buffer = buf; f.type = "bandpass"; f.Q.value = 3; f.frequency.setValueAtTime(from, t); f.frequency.exponentialRampToValueAtTime(to, t + dur);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + dur * 0.95); g.gain.exponentialRampToValueAtTime(0.0001, t + dur + 0.04);
    src.connect(f).connect(g).connect(out(a));
    src.start(t); src.stop(t + dur + 0.06);
  }
  // a deep impact: falling sine + low noise thump
  function boom(a, vol = 0.6, at = 0) {
    tone(a, "sine", 140, 32, 0.7, vol, at);
    tone(a, "triangle", 90, 40, 0.35, vol * 0.5, at);
    noise(a, 0.4, vol * 0.7, 400, 60, at);
  }
  // a held chord of detuned saws through a low-pass (the "power" swell)
  function chord(a, freqs, dur, vol, at = 0, cutoff = 2200) {
    const t = a.currentTime + at, f = a.createBiquadFilter(), g = a.createGain();
    f.type = "lowpass"; f.frequency.setValueAtTime(cutoff * 0.3, t); f.frequency.exponentialRampToValueAtTime(cutoff, t + dur * 0.3);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.06); g.gain.setValueAtTime(vol, t + dur * 0.6); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    f.connect(g).connect(out(a));
    for (const fr of freqs) for (const det of [-7, 7]) {
      const o = a.createOscillator(); o.type = "sawtooth"; o.frequency.value = fr; o.detune.value = det;
      o.connect(f); o.start(t); o.stop(t + dur + 0.05);
    }
  }
  // a metallic bell (inharmonic partials, long ring)
  function bell(a, f0, vol, at = 0) {
    [[1, 1], [2.76, 0.5], [5.4, 0.3], [8.9, 0.15]].forEach(([m, v]) => tone(a, "sine", f0 * m, f0 * m, 2.2 / Math.sqrt(m), vol * v, at));
  }
  const sparkle = (a, at, base = 1568) => [0, 1, 2, 3, 4, 5].forEach((i) => tone(a, "sine", base * Math.pow(1.122, i * 2), base * Math.pow(1.122, i * 2), 0.18, 0.05, at + i * 0.045));
  const TRIG_PITCH = { crit: 880, draw: 660, front: 587, heal: 523, stand: 740, over: 988 };
  const SOUNDS = {
    call: (a) => { tone(a, "triangle", 520, 780, 0.09, 0.12); noise(a, 0.08, 0.12, 3000, 1200); },
    ride: (a) => { noise(a, 0.25, 0.18, 500, 2500); tone(a, "triangle", 392, 587, 0.16, 0.1, 0.05); },
    attack: (a) => { noise(a, 0.32, 0.32, 500, 3200); tone(a, "sawtooth", 200, 70, 0.26, 0.08); tone(a, "square", 880, 440, 0.06, 0.03, 0.02); },
    hit: (a) => { boom(a, 0.7); noise(a, 0.12, 0.5, 4000, 900); tone(a, "sawtooth", 160, 50, 0.4, 0.12, 0.02); },
    guard: (a) => { tone(a, "triangle", 330, 330, 0.22, 0.14); tone(a, "triangle", 495, 495, 0.3, 0.1, 0.05); noise(a, 0.18, 0.2, 2500, 6000); bell(a, 660, 0.06, 0.02); },
    trigger: (a, o) => { const f = TRIG_PITCH[o && o.trig] || 700; riser(a, 0.22, 0.12, 800, 5000); tone(a, "sine", f, f, 0.2, 0.16, 0.2); tone(a, "sine", f * 1.5, f * 1.5, 0.3, 0.12, 0.28); sparkle(a, 0.3, f * 2); },
    keyRide: (a) => { riser(a, 0.25, 0.25, 300, 4000); boom(a, 0.55, 0.22); chord(a, [196, 294, 392], 1.0, 0.05, 0.22); [392, 494, 587, 784].forEach((f, i) => tone(a, "triangle", f, f, 0.45, 0.08, 0.3 + i * 0.06)); },
    personaRide: (a) => {
      riser(a, 0.3, 0.3, 250, 5000); boom(a, 0.7, 0.28); boom(a, 0.45, 0.9);
      chord(a, [220, 277, 330, 440], 1.8, 0.06, 0.28, 3000);
      [440, 554, 659, 880, 1109].forEach((f, i) => tone(a, "triangle", f, f, 0.6, 0.08, 0.35 + i * 0.07));
      sparkle(a, 0.95, 1760);
    },
    stride: (a) => {
      tone(a, "sawtooth", 40, 80, 0.4, 0.12); riser(a, 0.3, 0.3, 150, 3500); boom(a, 0.8, 0.29); boom(a, 0.5, 0.9);
      chord(a, [110, 165, 220, 330], 1.9, 0.07, 0.29, 1800);
      [330, 440, 659, 880].forEach((f, i) => tone(a, "square", f, f, 0.25, 0.035, 0.4 + i * 0.09));
      sparkle(a, 1.0, 1318);
    },
    skill: (a) => {
      riser(a, 0.32, 0.3, 200, 6000); boom(a, 0.75, 0.3); bell(a, 196, 0.22, 0.3);
      chord(a, [147, 175, 220, 294], 2.2, 0.06, 0.3, 2600); bell(a, 392, 0.12, 1.0); boom(a, 0.45, 1.0);
      sparkle(a, 1.05, 2093);
    },
    skillSmall: (a) => { riser(a, 0.14, 0.12, 900, 6000); bell(a, 784, 0.08, 0.08); tone(a, "triangle", 587, 880, 0.18, 0.06, 0.05); sparkle(a, 0.16, 1760); },
    damage: (a) => { boom(a, 0.45); noise(a, 0.2, 0.3, 1200, 300); tone(a, "sawtooth", 110, 55, 0.3, 0.07, 0.02); },
    finish: (a) => { boom(a, 0.9); noise(a, 0.6, 0.4, 2000, 80); },
    win: (a) => { chord(a, [262, 330, 392, 523], 2.0, 0.06, 0.1, 3200); [523, 659, 784, 1047, 1319].forEach((f, i) => tone(a, "triangle", f, f, 0.5, 0.1, i * 0.12)); sparkle(a, 0.7, 2093); boom(a, 0.5, 0); },
    lose: (a) => { [392, 349, 311, 262].forEach((f, i) => tone(a, "triangle", f, f * 0.98, 0.55, 0.08, i * 0.22)); chord(a, [131, 156, 196], 1.6, 0.04, 0.2, 900); },
  };
  function play(name, opt) {
    if (!on || !SOUNDS[name]) return;
    const a = audio();
    if (!a) return;
    try { SOUNDS[name](a, opt); } catch { /* never break the game for a sound */ }
  }
  function toggle() {
    on = !on;
    try { localStorage.setItem("vt-sound", on ? "on" : "off"); } catch { /* storage blocked: only this page */ }
    return on;
  }
  return { play, toggle, muted: () => !on };
})();
