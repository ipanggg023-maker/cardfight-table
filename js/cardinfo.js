// Card info window (Store, collection, deck builder): the card large with its foil (tilts with the pointer), name,
// the official stat line and number, rarity, how many you own, its full text and rulings notes, and optional action buttons
// (for example "Craft · 300 CP"). CardInfo.open(card, {rarity, owned, max, actions: [{label, cls, disabled, note, run}]}).
// Esc, the ✕ button or a click outside closes it. Our own look; loaded after formats.js.
const CardInfo = (() => {
  let root = null, current = null;
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  function ensure() {
    if (root) return root;
    root = document.createElement("div");
    root.className = "cinfo";
    root.hidden = true;
    root.setAttribute("role", "dialog");
    root.setAttribute("aria-modal", "true");
    root.addEventListener("click", (e) => {
      if (e.target === root || e.target.closest("[data-ci-close]")) return close();
      const b = e.target.closest("[data-ci-act]");
      if (b && current && current.actions) { const a = current.actions[+b.dataset.ciAct]; if (a && !a.disabled && a.run) a.run(); }
    });
    document.addEventListener("keydown", (e) => { if (e.key === "Escape" && root && !root.hidden) close(); });
    document.body.appendChild(root);
    return root;
  }
  function picture(card, rarity) {
    const alt = card.source && card.source.imageWeb && card.source.imageWeb !== card.image ? card.source.imageWeb : "";
    const src = card.image || alt;
    if (!src) return `<div class="ci-noimg">${esc(card.name)}</div>`;
    const img = `<img src="${esc(src)}" data-alt="${esc(src === alt ? "" : alt)}" alt="${esc(card.name)}" onerror="if(this.dataset.alt){this.src=this.dataset.alt;this.dataset.alt=''}">`;
    return typeof foilWrap === "function" ? foilWrap(card, img, true, rarity || "") : img;
  }
  function open(card, opt = {}) {
    if (!card) return;
    ensure();
    current = opt;
    const rar = opt.rarity || card.rarity || "";
    const tier = typeof foilOf === "function" ? foilOf(card, rar) || "plain" : "plain";
    const stat = typeof cardStatLine === "function" ? cardStatLine(card) : "";
    const no = typeof cardNoLine === "function" ? cardNoLine(card) : "";
    const owned = opt.owned == null ? "" : `<span class="ci-own${opt.owned ? "" : " none"}">Owned <b>${opt.owned}</b>${opt.max ? ` / ${opt.max}` : ""}</span>`;
    const acts = (opt.actions || []).map((a, i) => `<button class="${esc(a.cls || "go")}" data-ci-act="${i}" ${a.disabled ? "disabled" : ""}>${esc(a.label)}</button>${a.note ? `<small class="ci-note">${esc(a.note)}</small>` : ""}`).join("");
    root.innerHTML = `<div class="ci-box">
      <button class="ci-x" data-ci-close aria-label="Close">✕</button>
      <div class="ci-pic">${picture(card, rar)}</div>
      <div class="ci-body">
        <div class="ci-tags">${rar ? `<span class="rar rt-${esc(tier)}">${esc(rar)}</span>` : ""}${owned}</div>
        <h2 class="ci-name">${esc(card.name)}</h2>
        ${stat ? `<p class="ci-stat">${esc(stat)}</p>` : ""}${no ? `<p class="ci-no">${esc(no)}</p>` : ""}
        <div class="ci-text">${card.text ? esc(card.text) : `<span class="muted">No card text.</span>`}</div>
        ${opt.extra || ""}
        ${card.notes ? `<details class="ci-notes"><summary>Rulings notes</summary><p>${esc(card.notes)}</p></details>` : ""}
        ${acts ? `<div class="ci-acts">${acts}</div>` : ""}
      </div></div>`;
    root.hidden = false;
    if (!opt.quiet) { root.classList.remove("on"); void root.offsetWidth; root.classList.add("on"); const x = root.querySelector(".ci-x"); if (x) x.focus(); }
  }
  function close() { if (root) { root.hidden = true; root.innerHTML = ""; } current = null; }
  return { open, close };
})();
