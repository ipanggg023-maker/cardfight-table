// Full-screen cutscenes for the big moments (all original visuals: light rays, flashes, the card's own picture, our own titles).
// Cutscene.play(kind, {card, mine, ms}) — kind: ride (grade 3), persona, stride, skill (Divine / Unique Skill, Regalis Piece),
// fight (the start of a game), win, lose. Cutscene.shake(px), Cutscene.flash(color) for hits and triggers. Transform / opacity only (Web Animations).
// Reduced motion: a plain fade of the title, no rays, no shake. Scenes queue: one plays at a time.
const Cutscene = (() => {
  const reduced = () => (typeof matchMedia !== "undefined" && matchMedia("(prefers-reduced-motion: reduce)").matches) || document.hidden || (typeof P !== "undefined" && !P.fx);
  const LOOK = {
    ride:    { title: "Ride", sub: "Grade 3", hue: "gold", ms: 1500 },
    persona: { title: "Persona ride", sub: "Front row +10000 · draw 1", hue: "gold", ms: 2200, double: true },
    stride:  { title: "Stride", sub: "Grade 4 · G unit", hue: "violet", ms: 2200, double: true },
    skill:   { title: "Divine skill", sub: "", hue: "crimson", ms: 2500, double: true },
    dress:   { title: "overDress", sub: "", hue: "teal", ms: 1900, double: true },
    xover:   { title: "XoverDress", sub: "", hue: "teal", ms: 1900, double: true },
    legion:  { title: "Legion", sub: "", hue: "azure", ms: 2200, double: true },
    final:   { title: "Final turn", sub: "", hue: "crimson", ms: 2000, double: true, noArt: true },
    vs:      { title: "Vs", sub: "", hue: "gold", ms: 2000, noArt: true },
    fight:   { title: "Fight", sub: "", hue: "gold", ms: 1600, double: true, noArt: true },
    win:     { title: "Victory", sub: "", hue: "gold", ms: 1900, noArt: true },
    lose:    { title: "Defeat", sub: "", hue: "ash", ms: 1700, noArt: true },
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
    root.innerHTML = `<div class="cs-bg"></div>${art}
      <div class="cs-text"><div class="cs-title">${esc(head)}</div>${card && !L.noArt ? `<div class="cs-name">${esc(card.name)}</div>` : ""}${(sub ?? L.sub) ? `<div class="cs-sub">${esc(sub ?? L.sub)}</div>` : ""}</div>`;
    document.body.appendChild(root);
    const q = (s) => root.querySelector(s), qa = (s) => [...root.querySelectorAll(s)];
    const end = () => root.remove();
    if (reduced()) {
      anim(root, [{ opacity: 0 }, { opacity: 1, offset: 0.15 }, { opacity: 1, offset: 0.85 }, { opacity: 0 }], { duration: Math.min(T, 1200) });
      setTimeout(end, Math.min(T, 1200) + 50);
      return Math.min(T, 1200);
    }
    const dir = mine ? 1 : -1, ease = "cubic-bezier(.2,.8,.2,1)";
    anim(root, [{ opacity: 0 }, { opacity: 1, offset: 0.1 }, { opacity: 1, offset: 0.88 }, { opacity: 0 }], { duration: T });
    // the card is laid down from its owner's side, the words follow
    const a = q(".cs-art");
    if (a) anim(a, [{ transform: `translate(-50%, calc(-50% + ${18 * dir}vh)) rotate(${7 * dir}deg)`, opacity: 0 }, { transform: "translate(-50%, -50%) rotate(-2deg)", opacity: 1, offset: 0.2 }, { transform: "translate(-50%, -50%) rotate(-2deg)", opacity: 1 }], { duration: T, easing: ease });
    anim(q(".cs-text"), [{ opacity: 0 }, { opacity: 0, offset: 0.16 }, { opacity: 1, offset: 0.28 }, { opacity: 1 }], { duration: T });
    setTimeout(() => shake(4), T * 0.2); // the card hits the table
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
      return `<div class="vs-half ${cls}"><div class="vs-card">${src ? `<img src="${esc(src)}" alt="">` : ""}</div><div class="vs-name"><b>${esc(o.name || "")}</b></div></div>`;
    };
    root.innerHTML = `${half(left, "l")}${half(right, "r")}<div class="vs-word">vs</div>`;
    document.body.appendChild(root);
    const end = () => root.remove();
    if (reduced()) {
      anim(root, [{ opacity: 0 }, { opacity: 1, offset: 0.15 }, { opacity: 1, offset: 0.85 }, { opacity: 0 }], { duration: 1200 });
      setTimeout(end, 1250);
      return 1200;
    }
    const q = (c) => root.querySelector(c), k = "cubic-bezier(.2,.85,.25,1)";
    anim(root, [{ opacity: 0 }, { opacity: 1, offset: 0.1 }, { opacity: 1, offset: 0.9 }, { opacity: 0 }], { duration: T });
    anim(q(".vs-half.l"), [{ transform: "translateX(-30%)" }, { transform: "translateX(0)", offset: 0.22 }, { transform: "translateX(0)" }], { duration: T, easing: k });
    anim(q(".vs-half.r"), [{ transform: "translateX(30%)" }, { transform: "translateX(0)", offset: 0.22 }, { transform: "translateX(0)" }], { duration: T, easing: k });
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
