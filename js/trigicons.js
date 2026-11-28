// Trigger marks (our own drawings, 2026-11-29, after the user's reference): a red sword for power and a yellow
// six-point star for Critical; nothing else. TrigIcon.sword() / .star() → SVG; .mini(type) → the card-chip mark
// (the star for Critical, the plain TRIG icon for the rest); .block(type, {power}) → the trigger plate of a check:
// sword + "+10,000" (and the star + "+1" for Critical).
// The user's own pictures (assets/triggers/crit.png, power.png; git-ignored) replace the drawn star / sword when present.
const TrigIcon = (() => {
  // six long points, a ring with short spokes and a dot in the middle (on a 100 × 100 square)
  function starPath() {
    let pts = "";
    for (let i = 0; i < 12; i++) {
      const a = (Math.PI / 6) * i - Math.PI / 2, r = i % 2 ? 22 : 48;
      pts += `${i ? "L" : "M"}${(50 + r * Math.cos(a)).toFixed(1)},${(50 + r * Math.sin(a)).toFixed(1)}`;
    }
    let spokes = "";
    for (let i = 0; i < 8; i++) { const a = (Math.PI / 4) * i; spokes += `M${(50 + 9 * Math.cos(a)).toFixed(1)},${(50 + 9 * Math.sin(a)).toFixed(1)}L${(50 + 15 * Math.cos(a)).toFixed(1)},${(50 + 15 * Math.sin(a)).toFixed(1)}`; }
    return { pts: pts + "Z", spokes };
  }
  const SP = starPath();
  function star() {
    return `<svg class="ti-star" viewBox="0 0 100 100" aria-hidden="true">
      <path d="${SP.pts}" fill="#f7e93a" stroke="#8a7a00" stroke-width="3" stroke-linejoin="round"/>
      <circle cx="50" cy="50" r="19" fill="none" stroke="#fffbd0" stroke-width="5"/>
      <circle cx="50" cy="50" r="19" fill="none" stroke="#c9b800" stroke-width="1.5"/>
      <path d="${SP.spokes}" stroke="#fffbd0" stroke-width="3.5" stroke-linecap="round"/>
      <circle cx="50" cy="50" r="6.5" fill="#fffbd0"/></svg>`;
  }
  // a broad red sword: point to the top left, a square guard with a round stone, two side spikes, a short grip
  function sword() {
    return `<svg class="ti-sword" viewBox="0 0 100 120" aria-hidden="true">
      <g stroke="#3a050c" stroke-width="3" stroke-linejoin="round">
        <path fill="#e8203a" fill-rule="evenodd" d="M50 86 L22 30 L16 8 L46 2 L64 20 L68 80 Z M30 14 L44 10 L54 22 L36 28 Z"/>
        <path fill="#ff6b7d" d="M28 32 L22 14 L28 12 L36 32 Z" stroke="none" opacity=".55"/>
        <path fill="#e8203a" d="M52 90 L26 104 L48 84 Z"/>
        <path fill="#e8203a" d="M70 80 L96 66 L74 90 Z"/>
        <path fill="#e8203a" d="M64 94 L72 92 L80 110 L84 112 L76 118 L72 112 Z"/>
        <rect x="52" y="78" width="20" height="18" fill="#fff" transform="rotate(-20 62 87)"/>
      </g>
      <circle cx="62" cy="87" r="6" fill="#e8203a" stroke="#3a050c" stroke-width="2"/></svg>`;
  }
  const PIC = {};
  if (typeof Image !== "undefined" && typeof location !== "undefined") {
    const base = new URL("assets/triggers/", location.href).href;
    for (const t of ["crit", "power"]) {
      const im = new Image();
      im.onload = () => { PIC[t] = im.src; if (typeof scheduleRender === "function") scheduleRender(); };
      im.src = base + t + ".png";
    }
  }
  const pic = (t, cls) => `<img class="${cls} ti-pic" src="${PIC[t]}" alt="" draggable="false">`;
  const starAny = () => (PIC.crit ? pic("crit", "ti-star") : star());
  const swordAny = () => (PIC.power ? pic("power", "ti-sword") : sword());
  function mini(type) {
    if (type === "crit") return `<span class="ti-mini">${starAny()}</span>`;
    return typeof TRIG !== "undefined" && TRIG[type] ? TRIG[type].icon : "";
  }
  function block(type, opt = {}) {
    const power = opt.power == null ? (type === "over" ? 100000000 : 10000) : opt.power;
    const p = "+" + Number(power).toLocaleString("en-US");
    return `<span class="ti-plate t-${type}">${type === "crit" ? `<span class="ti-st">${starAny()}<b>+1</b></span>` : ""}<span class="ti-pw">${swordAny()}<b>${p}</b></span></span>`;
  }
  return { block, mini, sword: swordAny, star: starAny, pics: PIC };
})();
if (typeof module !== "undefined" && module.exports) module.exports = TrigIcon;
