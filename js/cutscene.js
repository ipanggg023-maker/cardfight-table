// Full-screen cutscenes for the big moments (all original visuals: light rays, flashes, the card's own picture, our own titles).
// Cutscene.play(kind, {card, mine, ms}) — kind: ride (grade 3), persona, stride, skill (Divine / Unique Skill, Regalis Piece),
// fight (the start of a game), win, lose. Cutscene.shake(px), Cutscene.flash(color) for hits and triggers. Transform / opacity only (Web Animations).
// Reduced motion: a plain fade of the title, no rays, no shake. Scenes queue: one plays at a time.
const Cutscene = (() => {
  const reduced = () => (typeof matchMedia !== "undefined" && matchMedia("(prefers-reduced-motion: reduce)").matches) || document.hidden || (typeof P !== "undefined" && !P.fx);
  const LOOK = {
    ride:    { title: "RIDE", sub: "Grade 3", hue: "gold", ms: 1500 },
    persona: { title: "PERSONA RIDE", sub: "Front row +10000 · draw 1", hue: "gold", ms: 2200, double: true },
    stride:  { title: "STRIDE", sub: "Grade 4 · G unit", hue: "violet", ms: 2200, double: true },
    skill:   { title: "DIVINE SKILL", sub: "", hue: "crimson", ms: 2500, double: true },
    dress:   { title: "overDress", sub: "", hue: "teal", ms: 1900, double: true },
    xover:   { title: "XoverDress", sub: "", hue: "teal", ms: 1900, double: true },
    legion:  { title: "LEGION", sub: "", hue: "azure", ms: 2200, double: true },
    final:   { title: "FINAL TURN", sub: "", hue: "crimson", ms: 2000, double: true, noArt: true },
    vs:      { title: "VS", sub: "", hue: "gold", ms: 2000, noArt: true },
    fight:   { title: "FIGHT!", sub: "", hue: "gold", ms: 1600, double: true, noArt: true },
    win:     { title: "VICTORY", sub: "", hue: "gold", ms: 1900, noArt: true },
    lose:    { title: "DEFEAT", sub: "", hue: "ash", ms: 1700, noArt: true },
  };
  const queue = [];
  let busy = false;
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  // the easing goes on every keyframe (an option-level easing would bend the whole scene's timeline)
  const anim = (el, frames, { easing, ...opt } = {}) =>
    (el && el.animate ? el.animate(easing ? frames.map((f) => ({ easing, ...f })) : frames, { fill: "both", ...opt }) : null);

  // fight menu toggles (ui.js PREF): cut-ins off skips every scene but the result; effects off = no shake / flash
  const P = { cut: true, fx: true };
  function setPrefs(p) { P.cut = p.cut !== false; P.fx = p.fx !== false; }
  function play(kind, opt = {}) {
    if (!LOOK[kind] || typeof document === "undefined") return;
    if (!P.cut && kind !== "win" && kind !== "lose") return;
    queue.push({ kind, opt });
    if (!busy) next();
  }
  function next() {
    const it = queue.shift();
    if (!it) { busy = false; return; }
    busy = true;
    const ms = it.kind === "vs" ? showVs(it.opt) : show(it.kind, it.opt);
    setTimeout(next, ms + 60);
  }

  // one scene: returns its length in ms
  function show(kind, { card, mine = true, title, sub, ms } = {}) {
    const L = LOOK[kind];
    const T = ms || L.ms;
    const head = title || L.title;
    const root = document.createElement("div");
    root.className = `cscene cs-${L.hue}${mine ? " mine" : " theirs"}${card && typeof Pics !== "undefined" && Pics.wide && Pics.wide(card) ? " wide-art" : ""}`;
    const src = card && typeof Pics !== "undefined" ? Pics.url(card) : "";
    const art = L.noArt || !card ? "" :
      `<div class="cs-art">${src ? `<img src="${esc(src)}" alt="">` : `<span>${esc(card.name)}</span>`}</div>`;
    const letters = [...head].map((ch, i) => `<i style="--i:${i}">${ch === " " ? "&nbsp;" : esc(ch)}</i>`).join("");
    const sparks = Array.from({ length: 22 }, (_, i) => `<em style="--a:${(i * 360) / 22 + Math.random() * 12}deg;--d:${0.6 + Math.random() * 0.8}"></em>`).join("");
    root.innerHTML = `<div class="cs-bg"></div><div class="cs-rays"></div><div class="cs-rays b"></div><div class="cs-band"></div>${art}
      <div class="cs-sparks">${sparks}</div>
      <div class="cs-text"><div class="cs-title">${letters}</div>${card && !L.noArt ? `<div class="cs-name">${esc(card.name)}</div>` : ""}${(sub ?? L.sub) ? `<div class="cs-sub">${esc(sub ?? L.sub)}</div>` : ""}</div>
      <div class="cs-flash"></div>`;
    document.body.appendChild(root);
    const q = (s) => root.querySelector(s), qa = (s) => [...root.querySelectorAll(s)];
    const end = () => root.remove();
    if (reduced()) {
      anim(root, [{ opacity: 0 }, { opacity: 1, offset: 0.15 }, { opacity: 1, offset: 0.85 }, { opacity: 0 }], { duration: Math.min(T, 1200) });
      setTimeout(end, Math.min(T, 1200) + 50);
      return Math.min(T, 1200);
    }
    const dir = mine ? 1 : -1;
    // backdrop and the rotating light rays
    anim(root, [{ opacity: 1 }, { opacity: 1, offset: 0.86 }, { opacity: 0 }], { duration: T, easing: "ease-in" });
    anim(q(".cs-bg"), [{ opacity: 0 }, { opacity: 1, offset: 0.08 }, { opacity: 1 }], { duration: T });
    anim(q(".cs-rays"), [{ transform: "translate(-50%,-50%) rotate(0deg) scale(.6)", opacity: 0 }, { transform: "translate(-50%,-50%) rotate(40deg) scale(1)", opacity: 1, offset: 0.15 }, { transform: `translate(-50%,-50%) rotate(${120 * dir}deg) scale(1.15)`, opacity: 0.9 }], { duration: T, easing: "linear" });
    anim(q(".cs-rays.b"), [{ transform: "translate(-50%,-50%) rotate(0deg) scale(1.3)", opacity: 0 }, { transform: `translate(-50%,-50%) rotate(${-80 * dir}deg) scale(1.1)`, opacity: 0.6, offset: 0.3 }, { transform: `translate(-50%,-50%) rotate(${-160 * dir}deg) scale(1)`, opacity: 0.4 }], { duration: T, easing: "linear" });
    // a diagonal band sweeps across, the card picture slams in behind the title
    anim(q(".cs-band"), [{ transform: `translate(${-130 * dir}%, -50%) rotate(-8deg) scaleY(.2)` }, { transform: "translate(-50%, -50%) rotate(-8deg) scaleY(1)", offset: 0.14 }, { transform: "translate(-50%, -50%) rotate(-8deg) scaleY(1)", offset: 0.8 }, { transform: `translate(${30 * dir}%, -50%) rotate(-8deg) scaleY(0)` }], { duration: T, easing: "cubic-bezier(.2,.8,.2,1)" });
    const a = q(".cs-art");
    if (a) anim(a, [{ transform: `translate(calc(-50% + ${45 * dir}vw), -50%) scale(1.6) rotate(${6 * dir}deg)`, opacity: 0 }, { transform: "translate(-50%, -50%) scale(1.05) rotate(0deg)", opacity: 1, offset: 0.16 }, { transform: "translate(-50%, -50%) scale(1)", opacity: 1, offset: 0.82 }, { transform: "translate(-50%, -50%) scale(1.25)", opacity: 0 }], { duration: T, easing: "cubic-bezier(.15,.9,.25,1)" });
    // the title: every letter stamps down one after the other
    const lt = qa(".cs-title i");
    lt.forEach((el, i) => anim(el, [{ transform: "scale(3.2) translateY(-20%)", opacity: 0 }, { transform: "scale(.92)", opacity: 1, offset: 0.7 }, { transform: "scale(1)", opacity: 1 }], { duration: 260, delay: T * 0.12 + i * Math.min(70, 600 / lt.length), easing: "cubic-bezier(.3,1.6,.5,1)" }));
    anim(q(".cs-title"), [{ transform: "scale(1)" }, { transform: "scale(1.08)" }], { duration: T * 0.6, delay: T * 0.3, easing: "ease-out" });
    anim(q(".cs-name"), [{ transform: `translateX(${-40 * dir}px)`, opacity: 0 }, { transform: "none", opacity: 1 }], { duration: 300, delay: T * 0.3, easing: "ease-out" });
    anim(q(".cs-sub"), [{ opacity: 0 }, { opacity: 1 }], { duration: 300, delay: T * 0.42 });
    // sparks burst out from the middle
    qa(".cs-sparks em").forEach((el) => {
      const d = parseFloat(el.style.getPropertyValue("--d")), ang = el.style.getPropertyValue("--a");
      anim(el, [{ transform: `rotate(${ang}) translateX(0) scale(1)`, opacity: 1 }, { transform: `rotate(${ang}) translateX(${48 * d}vmax) scale(.3)`, opacity: 0 }], { duration: 700 + 500 * d, delay: T * 0.14, easing: "cubic-bezier(.1,.8,.3,1)" });
    });
    // white flash on the impact (two for the biggest ones), and the table shakes
    const fl = q(".cs-flash");
    const flashes = L.double ? [[0.12, 0.9], [0.4, 0.55]] : [[0.13, 0.8]];
    const fr = [{ opacity: 0, offset: 0 }];
    for (const [at, v] of flashes) fr.push({ opacity: 0, offset: Math.max(0, at - 0.01) }, { opacity: v, offset: at }, { opacity: 0, offset: Math.min(1, at + 0.1) });
    fr.push({ opacity: 0, offset: 1 });
    anim(fl, fr, { duration: T });
    setTimeout(() => shake(L.double ? 14 : 9), T * 0.13);
    if (L.double) setTimeout(() => shake(8), T * 0.41);
    setTimeout(end, T + 40);
    return T;
  }

  // the VS screen before a fight (our own look): two halves split by a slanted line, each player's colour, name and
  // key card, a big VS stamped in the middle. opt = {left: {name, hue, card}, right: {…}}
  function showVs({ left = {}, right = {} } = {}) {
    const T = 2000;
    const root = document.createElement("div");
    root.className = "cscene vsc";
    const half = (o, cls) => {
      const src = o.card && typeof Pics !== "undefined" ? Pics.url(o.card) : "";
      return `<div class="vs-half ${cls}" style="--h:${+o.hue || 210}"><div class="vs-card">${src ? `<img src="${esc(src)}" alt="">` : ""}</div>
        <div class="vs-name"><i>${esc((o.name || "?").trim().charAt(0).toUpperCase())}</i><b>${esc(o.name || "")}</b></div></div>`;
    };
    root.innerHTML = `${half(left, "l")}${half(right, "r")}<div class="vs-line"></div><div class="vs-word">VS</div><div class="cs-flash"></div>`;
    document.body.appendChild(root);
    const end = () => root.remove();
    if (reduced()) {
      anim(root, [{ opacity: 0 }, { opacity: 1, offset: 0.15 }, { opacity: 1, offset: 0.85 }, { opacity: 0 }], { duration: 1200 });
      setTimeout(end, 1250);
      return 1200;
    }
    const q = (c) => root.querySelector(c), k = "cubic-bezier(.2,.85,.25,1)";
    anim(root, [{ opacity: 1 }, { opacity: 1, offset: 0.88 }, { opacity: 0 }], { duration: T });
    anim(q(".vs-half.l"), [{ transform: "translateX(-60%)" }, { transform: "translateX(0)", offset: 0.18 }, { transform: "translateX(-2%)" }], { duration: T, easing: k });
    anim(q(".vs-half.r"), [{ transform: "translateX(60%)" }, { transform: "translateX(0)", offset: 0.18 }, { transform: "translateX(2%)" }], { duration: T, easing: k });
    anim(q(".vs-line"), [{ transform: "translate(-50%, -50%) rotate(14deg) scaleY(0)" }, { transform: "translate(-50%, -50%) rotate(14deg) scaleY(1)", offset: 0.2 }, { transform: "translate(-50%, -50%) rotate(14deg) scaleY(1)" }], { duration: T, easing: k });
    anim(q(".vs-word"), [{ transform: "translate(-50%, -50%) scale(3.4)", opacity: 0 }, { transform: "translate(-50%, -50%) scale(3.4)", opacity: 0, offset: 0.2 }, { transform: "translate(-50%, -50%) scale(.9)", opacity: 1, offset: 0.32 }, { transform: "translate(-50%, -50%) scale(1.05)", opacity: 1 }], { duration: T, easing: "cubic-bezier(.3,1.6,.5,1)" });
    anim(q(".cs-flash"), [{ opacity: 0 }, { opacity: 0, offset: 0.3 }, { opacity: 0.8, offset: 0.32 }, { opacity: 0, offset: 0.45 }, { opacity: 0 }], { duration: T });
    setTimeout(() => shake(10), T * 0.32);
    setTimeout(end, T + 40);
    return T;
  }

  // the table shakes (the main table element only, so fixed overlays stay put)
  function shake(px = 8) {
    if (reduced()) return;
    const t = document.querySelector("main.table") || document.querySelector("main");
    if (!t || !t.animate) return;
    const f = [];
    for (let i = 0; i < 8; i++) { const k = 1 - i / 8; f.push({ transform: `translate(${(Math.random() * 2 - 1) * px * k}px, ${(Math.random() * 2 - 1) * px * k}px)` }); }
    f.push({ transform: "none" });
    t.animate(f, { duration: 380, easing: "linear" });
  }
  // a colored flash over the screen (hits red, triggers by type)
  function flash(color = "#fff", strength = 0.5, ms = 380) {
    if (reduced() || typeof document === "undefined") return;
    const el = document.createElement("div");
    el.className = "cs-tint";
    el.style.background = `radial-gradient(circle at 50% 50%, transparent 30%, ${color} 100%)`;
    document.body.appendChild(el);
    const a = el.animate([{ opacity: 0 }, { opacity: strength, offset: 0.2 }, { opacity: 0 }], { duration: ms, easing: "ease-out", fill: "both" });
    a.onfinish = a.oncancel = () => el.remove();
    setTimeout(() => el.remove(), ms + 200);
  }
  return { play, shake, flash, setPrefs, busy: () => busy, LOOK };
})();
