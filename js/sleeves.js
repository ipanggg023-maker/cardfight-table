// Card sleeves (the back of your cards in a fight). Your pictures only, never in the repo:
// - assets/sleeves/index.js (git-ignored, made by tools/make-sleeves.ps1 from your sleeve folder): window.SLEEVE_FILES
// - pictures added in the deck builder ("+ Add pictures"), kept in this browser (localStorage vt-sleeves)
// The chosen sleeve is copied into the deck (deck.sleeve, a small data: picture), so it follows the deck to your other
// computers and your opponent sees it online.
const Sleeves = (() => {
  const KEY = "vt-sleeves", W = 286, H = 400;
  const own = () => { try { return JSON.parse(localStorage.getItem(KEY) || "[]"); } catch { return []; } };
  const list = () => [...(typeof window !== "undefined" && window.SLEEVE_FILES ? window.SLEEVE_FILES : []), ...own()];
  // a picture → a card-shaped 286×400 jpeg (centre-cropped)
  async function shrink(file) {
    const bm = await createImageBitmap(file);
    const cv = document.createElement("canvas");
    cv.width = W; cv.height = H;
    const g = cv.getContext("2d"), k = Math.max(W / bm.width, H / bm.height);
    g.fillStyle = "#fff"; g.fillRect(0, 0, W, H);
    g.drawImage(bm, (W - bm.width * k) / 2, (H - bm.height * k) / 2, bm.width * k, bm.height * k);
    return cv.toDataURL("image/jpeg", 0.86);
  }
  async function add(files) {
    const mine = own();
    let added = 0;
    for (const f of files) {
      if (!/^image\//.test(f.type)) continue;
      const url = await shrink(f);
      if (!list().some((s) => s.url === url)) { mine.push({ name: f.name.replace(/\.[^.]+$/, ""), url }); added++; }
    }
    try { localStorage.setItem(KEY, JSON.stringify(mine)); } catch { return -1; } // browser storage is full
    return added;
  }
  // the choice row in the deck builder; cur = the deck's sleeve ("" = the standard back)
  function pickerHTML(cur) {
    const esc = (s) => String(s || "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
    const items = list();
    if (cur && !items.some((s) => s.url === cur)) items.unshift({ name: "This deck's sleeve", url: cur });
    return `<h4>Card sleeve</h4><div class="slv-row">
      <button type="button" class="slv none${cur ? "" : " on"}" data-slv="" title="Standard card back"><span class="cback"></span></button>
      ${items.map((s) => `<button type="button" class="slv${s.url === cur ? " on" : ""}" data-slv="${esc(s.url)}" title="${esc(s.name)}"><img src="${esc(s.url)}" alt="${esc(s.name)}"></button>`).join("")}
      <label class="slv add" title="Add sleeve pictures from your computer">+<input type="file" accept="image/*" multiple data-slvadd></label></div>`;
  }
  return { list, add, pickerHTML };
})();
if (typeof module !== "undefined" && module.exports) module.exports = Sleeves;
