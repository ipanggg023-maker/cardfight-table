// Official card text → card fields + ability blocks (Ability Language v2). Reader v2.
// It reads clause by clause. A clause it can't read is never dropped: it becomes a ✋ Manual step with that
// sentence, so the card still plays (by hand) and the editor's text check shows what to finish.
// Always check the result in the editor (Text check panel) before saving.

const TextParse = (() => {
  const numWord = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13,
    fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20, any: 99 };
  const toNum = (s) => (s == null ? 1 : numWord[String(s).toLowerCase()] ?? (parseInt(String(s).replace(/,/g, ""), 10) || 1));
  const N = "(\\d+|a|an|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty)";
  const rx = (s, f = "i") => new RegExp(s, f);

  // ---------- a card page pasted from the official card list (en.cf-vanguard.com/cardlist/?cardno=…) ----------
  // Copying the page gives (fields glued together, no separators — the " | " are drawn by CSS only):
  //   [VGE-…] product name                      (only if copied too)
  //   Dragonic Overlord                         name (maybe "（kana）")
  //   Normal UnitDragon EmpireFlame DragonKageroGrade 3Power 13000Critical 1Shield Twin Drive!!, Persona Ride
  //     D cards (Standard):     type · nation · [nation 2] · race · [clan] · Grade · Power · Critical · Shield · skills · trigger
  //     older cards:            type · clan · race · nation · Grade · Power · Critical · Shield · skills · trigger   ("-" = none)
  //   [AUTO](VC):…              ability text, one line each; clan names show as &lt;Royal Paladin&gt;
  //   flavor text
  //   StandardDZ-SS14/001ENTDillust/伊藤彰    format ("Standard", "V-Premium", "Standard/V-Premium", "G-Regulation" or nothing),
  //                                             card number, rarity, illustrator
  //   Prev / Next …             page buttons and anything after the last line are ignored
  // The " | " form ("Normal Unit | Dragon Empire | … | Grade 3 | …") and separate "Card No.: …" / "Rarity: …" lines work too.
  // The names below are the site's own nation and clan lists (cardlist search form).
  const NATIONS_D = ["Dragon Empire", "Dark States", "Brandt Gate", "Keter Sanctuary", "Stoicheia", "Lyrical Monasterio", "Touken Ranbu",
    "Record of Ragnarok", "SHAMAN KING", "BanG Dream!", "CoroCoro", "Buddyfight", "Cray Elemental"];
  const NATIONS_OLD = ["United Sanctuary", "Dragon Empire", "Dark Zone", "Star Gate", "Magallanica", "Zoo", "Cray Elemental", "BanG Dream! FILM LIVE"];
  const CLANS = ["Royal Paladin", "Oracle Think Tank", "Angel Feather", "Shadow Paladin", "Gold Paladin", "Genesis", "Kagero", "Nubatama", "Tachikaze",
    "Murakumo", "Narukami", "Nova Grappler", "Dimension Police", "Link Joker", "Spike Brothers", "Dark Irregulars", "Pale Moon", "Gear Chronicle",
    "Granblue", "Bermuda Triangle", "Aqua Force", "Megacolony", "Great Nature", "Neo Nectar", "Cray Elemental", "Etranger", "Touken Ranbu", "BanG Dream!",
    "Dragon Empire", "Magallanica", "Zoo", "Star Gate", "United Sanctuary", "Dark Zone"];
  const KNOWN = [...new Set([...NATIONS_D, ...NATIONS_OLD, ...CLANS])];
  const isKnown = (t, list) => list.some((n) => n.toLowerCase() === String(t).toLowerCase());
  const reEsc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  // printed exactly like this on the site (case-sensitive, so "Zoo" never splits a race like "Zoological")
  // glued fields never have a space at the seam, so a name with a space next to it is part of a longer word ("CoroCoro Comic" is a race)
  const KNOWN_RE = new RegExp(`(?<! )(${KNOWN.sort((a, b) => b.length - a.length).map(reEsc).join("|")})(?! )(?!ers?(?:[A-Z|]|$))`, "g"); // …"Buddyfighter" is a race, "Lyrical Monasteriohololive" is two fields
  // every rarity the official card list uses (all 25,927 cards, 2026-11-13)
  const RARITIES = ["PR", "-", "RRR", "RR", "R", "C", "SP", "Ｒ", "Ｃ", "ЯЯЯ", "LR", "ORR", "DSR", "H", "T", "SSR", "WO", "10thRRR", "10thSEC", "10thSP", "SEC",
    "FFR", "FR", "Re", "SNR", "EX", "SECP", "SECV", "BSR", "LSP", "LSR", "MSP", "TD", "SR", "SD", "TDR", "ORRR", "Re+", "SIR", "TRR", "RGR", "SSP", "SKR", "VSR",
    "EXRRR", "EXC", "EXS", "R+", "EXP", "SER", "SER+", "15thSP", "RGGR", "TGR", "TGR+", "CR", "GCR", "LGRRR", "LGRR", "LGR", "LGTR", "PGS", "BR", "KR", "SFR",
    "GBPR", "GBPR+", "PGSP", "GR", "SCR", "SGR", "ZR", "WSP", "RE", "LD", "VR", "IMR", "OR", "SVR", "DR", "VDR", "XVR", "RLR", "ASR", "URR", "LIR", "OCR", "IGR", "SDS"];
  const RARITIES_BY_LEN = RARITIES.slice().sort((a, b) => b.length - a.length);
  const RAR_RE = RARITIES_BY_LEN.map(reEsc).join("|");
  const REG = "Standard\\/V-Premium|Standard|V-Premium|G-Regulation";
  const NUM = "[A-Za-z0-9]+(?:-[A-Za-z0-9]+)*\\/[A-Za-z0-9-]*?\\d+(?:S?EN|[ab]|[ABS])?(?:-[A-Z]{1,2})?";
  const FOOT = new RegExp(`^\\s*(${REG})?\\s*([A-Za-z0-9]+(?:-[A-Za-z0-9]+)*\\/)(.+)$`);
  // the page shows some entities as typed, sometimes without the ";" ("&ltMurakumo&gt")
  // the site's text has a few entity forms: "&lt;", "&ltMurakumo&gt" (no ";"), "& ltShadow Paladin & gt" (spaced), "&#91;" (number)
  const decode = (s) => String(s).replace(/&\s?lt;?\s?/g, "<").replace(/\s?&\s?gt;?/g, ">").replace(/&quot;?/g, '"').replace(/&#0?39;?/g, "'").replace(/&nbsp;?/g, " ")
    .replace(/&#(\d+);?/g, (m, n) => String.fromCharCode(+n)).replace(/&amp;?/g, "&");
  // the rarity right after the number: the longest one ("RRkoji" = RR + "koji"). Most illustrator names start in lower case or
  // Japanese; one that starts with a rarity's capital letter ("RRRyo-ta.H") can't be told apart — check the Rarity field then.
  function rarityAt(s) {
    return RARITIES_BY_LEN.find((r) => s.startsWith(r)) || "";
  }
  const okAfter = (s) => !s || !!rarityAt(s) || !/^[A-Za-z0-9]/.test(s);
  // the card number's part after "/": English numbers end in "EN" ("001EN", "T01EN", "10thSEC01EN", "VGP01SEN"), maybe "-R";
  // the others end at their digits ("VGP01", "VGS01a", "99A")
  function numberTail(s) {
    const en = s.match(/^[A-Za-z0-9＋+:-]*?\d+[A-Za-z-]*?EN/);
    if (en) {
      let num = en[0], rem = s.slice(num.length);
      const lab = rem.match(/^ (PR|SGR|[A-Z]{2,4})(?=\S)/); // special printings: "G-BT07/001EN SGR" (then the rarity)
      if (lab && okAfter(rem.slice(lab[0].length))) { num += lab[0]; rem = rem.slice(lab[0].length); }
      const us = rem.match(/^_\d+/); // trial deck copies: "DZ-TD01/001EN_16"
      if (us) { num += us[0]; rem = rem.slice(us[0].length); }
      for (const sx of (rem.match(/^-[A-Z]{1,2}/) || [""]).flatMap((x) => (x.length === 3 ? [x.slice(0, 2), x] : x ? [x] : []))) { // "-S" + "PR" before "-SP" + "R"
        if (okAfter(rem.slice(sx.length))) { num += sx; rem = rem.slice(sx.length); break; }
      }
      return [num, rem];
    }
    const x = s.match(/^[A-Za-z0-9＋+-]*?\d+(?!\d)([ab]|[ABS])?/);
    if (!x) return null;
    let num = x[0], rem = s.slice(num.length);
    if (x[1] && !okAfter(rem) && okAfter(x[1] + rem)) { num = num.slice(0, -1); rem = x[1] + rem; }
    const sx = rem.match(/^-[A-Z]/); // "D-TD03/003-T"
    if (sx && (okAfter(rem.slice(2)) || /^[a-z]/.test(rem.slice(2)))) { num += sx[0]; rem = rem.slice(2); }
    return [num, rem];
  }
  // the last line: format + number + rarity + illustrator
  function footer(l) {
    if (/\|/.test(l) || /\[(auto|act|cont)\]/i.test(l)) return null;
    const f = l.match(FOOT);
    if (!f) return null;
    const t = numberTail(f[3]);
    if (!t) return null;
    const m = [l, f[1], f[2] + t[0], t[1]];
    const rar = rarityAt(m[3]);
    const rest = m[3].slice(rar.length).trim();
    // a line that only starts with something number-like isn't the footer: it needs a format label, a rarity, or nothing but an illustrator after
    if (!m[1] && !rar && rest && / /.test(rest) && /[.!?]$/.test(rest)) return null;
    const reg = m[1] || "";
    return { number: m[2], rarity: rar.replace("Ｃ", "C").replace("Ｒ", "R"), illustrator: rest, icon: /Standard/.test(reg) ? "D" : /V-Premium/.test(reg) ? "V" : reg ? "-" : "" };
  }
  const TYPE_RE = /^\s*((?:normal|trigger|g|token) unit|(?:normal|blitz|set|trigger) order|ride deck crest|others)/i;
  // a few cards have no card type: the Grade…Power…Critical…Shield run is enough to know the stat line
  // (values may be "-" or empty; a few new set orders print "Critical 無", Japanese for "none")
  const STATS_RUN = /Grade\s*(?:\d+|-)?\s*Power\s*(?:\+?[\d,]+\+?|-)?\s*Critical\s*(?:\d+|-|無)?\s*Shield/;
  // the stat line, glued: put "|" between the fields again
  function unglue(l) {
    if (/\|/.test(l) || /\[(auto|act|cont)\]/i.test(l) || !(TYPE_RE.test(l) ? /grade|power|shield/i.test(l) : STATS_RUN.test(l))) return l;
    // type | middle (nation / race / clan) | Grade … Shield | tail (skills, trigger)
    const m = l.match(/^\s*(.*?)(Grade\s*(?:\d+|-)?)\s*(Power\s*(?:\+?[\d,]+\+?|-)?)\s*(Critical\s*(?:\d+|-|無)?)\s*(Shield\s*(?:[\d,]+|-)?)(.*)$/);
    if (!m) return l;
    const head = TYPE_RE.test(m[1]) ? m[1].replace(TYPE_RE, "$1|") : "|" + m[1];
    const [type, ...midParts] = head.split("|");
    const mid = midParts.join("").replace(KNOWN_RE, "|$1|");
    // skills and the trigger are glued without spaces ("Twin Drive!!-", "BoostFront +10000"): no word boundaries here
    const tail = m[6]
      .replace(/((?:Critical|Front|Draw|Heal|Over|Stand)(?: Trigger)?)\s*(\+\s*[\d,]+)/g, (x, t, p) => `|${/trigger/i.test(t) ? t : t + " Trigger"}|${p}|`)
      .replace(/((?:Critical|Front|Draw|Heal|Over|Stand) Trigger)(?!\|)/g, "|$1|")
      .replace(/(Twin Drive!*|Triple Drive!*|Persona Ride|Imaginary Gift\s*[:\-]?\s*(?:Force|Accel|Protect)|Regalis Piece|Boost|Intercept|Force|Accel|Protect|Kai|Aichi|Sentinel)/g, "|$1|");
    return [type, mid, m[2], m[3], m[4], m[5], tail].join("|")
      .replace(/\|\s*[,、]\s*/g, "|").replace(/(^|\|)\s*-\s*(?=\||$)/g, "$1").replace(/\|\s*\|/g, "|").replace(/\|{2,}/g, "|");
  }
  const isPiped = (l) => /\|/.test(l) && !/\[(auto|act|cont)\]/i.test(l) &&
    /(^|\|)\s*((normal|trigger|g|token) unit|(normal|blitz|set|trigger) order|others|ride deck crest|grade\s*[\d-]|power\s*\+?\d|critical\s*\d|shield\b|twin drive|triple drive|persona ride)/i.test(l);
  const isNoLine = (l) => /^\s*(card\s*no\.?|number|rarity)\s*[:：\-]/i.test(l);
  const JUNK = /^(prev|next|return to search results|found in the following products|card list|product page|q&a containing.*|.*is used in the follow(ing)? deck recipes)$/i;

  // → {stats, rest}: the fields read from the pasted page and the ability text (the rest)
  function splitStats(text) {
    const raw = decode(String(text || "")).replace(/\r/g, "").split("\n");
    const lines = raw.map((l) => unglue(l.replace(/[\t ]+$/, "")));
    const statAt = lines.findIndex(isPiped);
    const out = {};
    // card number / rarity written on their own lines
    const noLines = [];
    lines.forEach((l, i) => { if (isNoLine(l)) noLines.push(i); });
    let footAt = -1, foot = null;
    if (statAt >= 0) {
      for (let i = lines.length - 1; i > statAt; i--) { const f = footer(lines[i].trim()); if (f) { footAt = i; foot = f; break; } }
    } else {
      // only a footer line (number + rarity) pasted, e.g. "DZ-SS03/018EN | RRR"
      const i = lines.findIndex((l) => /^\s*[A-Z0-9]+(?:-[A-Z0-9]+)*\/[A-Za-z0-9-]+\s*(\||$)/.test(l));
      if (i < 0 && !noLines.length) return { stats: out, rest: raw.join("\n").trim() };
      if (i >= 0) { const parts = lines[i].split("|").map((x) => x.trim()).filter(Boolean); out.number = parts[0]; for (const p of parts.slice(1)) if (isKnown(p, RARITIES)) out.rarity = p; lines[i] = ""; }
    }
    for (const i of noLines) {
      const m = lines[i].match(/^\s*(card\s*no\.?|number|rarity)\s*[:：\-]\s*(.+)$/i);
      if (m) { if (/rarity/i.test(m[1])) out.rarity = m[2].trim(); else out.number = m[2].trim(); }
      lines[i] = "";
    }
    if (foot) { out.number = foot.number; if (foot.rarity && foot.rarity !== "-") out.rarity = foot.rarity; if (foot.icon) out.icon = foot.icon; }
    if (statAt < 0) return { stats: out, rest: lines.filter((l) => l.trim()).join("\n").trim() };
    // the name: the line just before the stat line (not a product header "[VGE-…] …")
    for (let i = statAt - 1; i >= 0; i--) {
      const l = lines[i].trim();
      if (!l) continue;
      if (/^\[[^\]]+\]\s*\S/.test(l) && /cardfight|booster|deck|pack|series|set|collection|promo|pr card/i.test(l)) break;
      out.name = l.replace(/\s*（[^）]*）\s*$/, "").trim();
      break;
    }
    // what's between the stat line and the footer: ability text, then flavor text
    let body = lines.slice(statAt + 1, footAt >= 0 ? footAt : lines.length).map((l) => l.trim()).filter((l) => l && l !== "-" && !JUNK.test(l));
    // stat lines that wrapped onto the next lines (" | " form)
    let statText = lines[statAt];
    while (body.length && isPiped(body[0]) && !/\[(auto|act|cont)\]/i.test(body[0])) statText += "|" + body.shift();
    // fields
    const tokens = statText.split("|").flatMap((t) => (/drive|persona|boost|intercept|gift|force|accel|protect|kai|aichi/i.test(t) ? t.split(/[,、]/) : [t])).map((t) => t.trim().replace(/^-+(?=[A-Z])|(?<=[a-z!])-+$/g, "")).filter((t) => t && t !== "-" && t !== "無"); // "-" / "無" = none
    const gAt = tokens.findIndex((t) => /^grade\b/i.test(t));
    const mids = [];
    for (const [i, t] of tokens.entries()) {
      const low = t.toLowerCase().replace(/\s+/g, " ");
      let m;
      if ((m = low.match(/^(normal|trigger|g|token) unit$/))) { out.type = m[1] === "trigger" ? "trigger" : m[1] === "g" ? "g" : "unit"; if (m[1] === "token") out.token = true; }
      else if ((m = low.match(/^(normal|blitz|set|trigger) order$/))) { out.type = "order"; if (m[1] === "set") out.setOrder = true; if (m[1] === "trigger") out.triggerOrder = true; if (m[1] === "blitz") out.blitz = true; }
      else if (low === "ride deck crest" || (low === "crest" && i === 0)) out.type = "crest";
      else if (low === "others") out.others = true;
      else if ((m = low.match(/^(critical|front|draw|heal|over|stand) trigger$/))) { out.trigger = m[1] === "critical" ? "crit" : m[1]; out.type = out.type || "trigger"; }
      else if ((m = low.match(/^grade\s*[:\-]?\s*(\d+)?$/))) { if (m[1] != null) out.grade = +m[1]; }
      else if ((m = low.match(/^power\s*[:\-]?\s*(\+)?\s*([\d,]+)?(\+)?$/))) { if (m[2]) out.power = +m[2].replace(/,/g, ""); if (m[1] || m[3]) out.powerPlus = true; }
      else if ((m = low.match(/^critical\s*[:\-]?\s*(\d+)?$/))) { if (m[1]) out.crit = +m[1]; }
      else if ((m = low.match(/^shield\s*[:\-]?\s*([\d,]*|-)$/))) { if (m[1] !== "-") out.shield = m[1] ? +m[1].replace(/,/g, "") : 0; }
      else if ((m = low.match(/^\+\s*([\d,]+)$/))) out.trigPower = +m[1].replace(/,/g, "");
      else if (/^twin drive/.test(low)) out.drive = 2;
      else if (/^triple drive/.test(low)) out.drive = 3;
      else if (low === "boost") out.boost = true;
      else if (low === "intercept") out.intercept = true;
      else if (low === "persona ride") out.persona = true;
      else if (low === "kai" || low === "kai icon") out.kai = true;
      else if (low === "aichi" || low === "aichi icon") out.aichi = true;
      else if (low === "sentinel") out.sentinel = true;
      else if (low === "regalis piece") out.regalis = true;
      else if ((m = low.match(/^(?:imaginary gift\s*[:\-]?\s*)?(force|accel|protect)$/))) out.gift = m[1];
      else if (gAt < 0 || i < gAt) mids.push(t); // between the card type and Grade: nation / race / clan
    }
    // nation / clan / race by position (the site's order differs between D cards and older cards)
    let D;
    if (foot && foot.icon) D = foot.icon === "D";
    else { // no format label: a D nation first means a D card, unless that name is also an old clan and the line ends with an old nation
      const f = mids[0], l = mids[mids.length - 1];
      D = isKnown(f, NATIONS_D) && (!isKnown(f, CLANS) || !(mids.length > 1 && isKnown(l, NATIONS_OLD) && !isKnown(l, NATIONS_D)));
    }
    const races = [];
    const clean = (t) => t.replace(/^[-\s]+|[-\s]+$/g, "");
    if (D) {
      let k = 0;
      if (k < mids.length && isKnown(mids[k], [...NATIONS_D, ...NATIONS_OLD])) out.nation = mids[k++];
      if (k < mids.length && isKnown(mids[k], [...NATIONS_D, ...NATIONS_OLD]) && !(k === mids.length - 1 && isKnown(mids[k], CLANS))) out.nation2 = mids[k++];
      let end = mids.length;
      if (end - 1 >= k && isKnown(mids[end - 1], CLANS)) out.clan = mids[--end];
      for (let j = k; j < end; j++) races.push(clean(mids[j]));
    } else {
      let k = 0, end = mids.length;
      if (end > 0 && isKnown(mids[0], CLANS)) out.clan = mids[k++];
      if (end - 1 >= k && isKnown(mids[end - 1], [...NATIONS_OLD, ...NATIONS_D])) out.nation = mids[--end];
      else if (end - 1 >= k && !out.clan && isKnown(mids[end - 1], CLANS)) out.clan = mids[--end]; // a clan printed in the nation slot
      for (let j = k; j < end; j++) races.push(clean(mids[j]));
    }
    const race = races.filter(Boolean).join(" / ");
    if (race) out.race = race;
    // flavor text: the lines after the abilities that aren't rules text. Rules text is tagged ([AUTO]…, (…) reminders, ・ options)
    // or uses rules words in lower case ("rear-guard", "your", "until end of turn"…); flavor is story text ("Ride the Vanguard!").
    // rules-only words (story text says "hand" or "your" too, but not "rear-guard", "grade" or "until end of turn")
    const RULES_ANY = /\[[A-Za-z-]+\]|\((VC|RC|GC)\)|\b(draw (a|one|two|three|four) cards?|choose (one|two|three|up to|a|an|any)|retire|search your|look at|reveal|until end of (turn|that battle)|counter-blast|soul-blast|energy-blast|grade \d|additional effect)\b/i;
    const RULES_LOW = /\b(rear-guards?|vanguards?|your opponent|deck|drop zone|your drop|damage zone|this (card|unit)|cards? (from|in|with)|guardians?|triggers?|you may)\b/;
    const RULES = { test: (l) => RULES_ANY.test(l) || RULES_LOW.test(l) };
    const tagged = (l) => /^[\[(（・•【-]/.test(l) || /\]:/.test(l) || /\[(AUTO|ACT|CONT)\]/i.test(l) || /^(AUTO|ACT|CONT)\s*[:(]/.test(l) || /^additional effect/i.test(l);
    const isUnit = ["unit", "trigger", "g", "crest"].includes(out.type) || (!out.type && !out.others);
    // the site stores some quotation marks as line breaks: "…choose a card named" / "Covert Demonic Dragon, Mandala Lord" / "from your hand…"
    // → one line with the name in quotes again
    for (let i = 0; i + 2 < body.length; i++) {
      if (!/[.!?」)\]:]$/.test(body[i]) && body[i + 1].length <= 90 && !tagged(body[i + 1]) && /^[a-z,.)\]'’]/.test(body[i + 2])) {
        body.splice(i, 3, `${body[i]} "${body[i + 1]}"${/^[,.)\]'’]/.test(body[i + 2]) ? "" : " "}${body[i + 2]}`);
        i--;
      }
    }
    // a line that starts in lower case (or with , . ) ]) carries on the line before ("…cards with [Heal] Heal" / "in a deck.)")
    for (let i = 1; i < body.length; i++) {
      if (/^[a-z,.)\]]/.test(body[i]) && !/[.!?」]$/.test(body[i - 1])) { body.splice(i - 1, 2, body[i - 1] + (/^[,.)\]]/.test(body[i]) ? "" : " ") + body[i]); i--; }
    }
    // units: every rules line is tagged, so any untagged line at the end is flavor; orders' rules text is untagged, so it needs rules words
    const isFlavor = (l) => !tagged(l) && (isUnit || !RULES.test(l));
    for (let i = body.length - 1; i >= 0; i--) {
      if (i === 0 && !isUnit) break; // an order's only line is its effect
      if (isFlavor(body[i])) { body.splice(i, 1); continue; }
      break;
    }
    // "Others": ticket / token / crest / marker, from its text
    const restText = body.join("\n").trim();
    if (out.others) {
      if (/ticket card/i.test(restText) || /^quick shield$/i.test(out.name || "")) Object.assign(out, { type: "order", ticket: true, blitz: true });
      else if (/represents an? .*?token|this card is a token/i.test(restText) || out.power != null) Object.assign(out, { type: "unit", token: true });
      else if (/^\[CONT\]/i.test(restText) && out.grade == null) out.type = "crest";
      else out.marker = true;
      delete out.others;
    }
    // the printed skills list everything a unit has: no Boost / Intercept / drive / Persona Ride on the line means it has none
    if (out.grade != null && (out.type === "unit" || out.type === "trigger") && !out.token) {
      if (out.boost === undefined) out.boost = false;
      if (out.intercept === undefined) out.intercept = false;
      if (out.drive === undefined) out.drive = 1;
      if (out.persona === undefined) out.persona = false;
    }
    if (out.trigger === "over" && !out.trigPower) out.trigPower = 100000000;
    return { stats: out, rest: restText };
  }

  // ---------- stats ----------
  function stats(text) {
    const split = splitStats(text);
    text = split.rest;
    const out = {};
    const grab = (re) => { const m = text.match(re); return m ? m[1].trim() : null; };
    const g = grab(/grade\s*[:\-]\s*(\d)/i); if (g !== null) out.grade = +g;
    const p = grab(/power\s*[:\-]\s*([\d,]+)/i); if (p) out.power = +p.replace(/,/g, "");
    const sh = grab(/shield\s*[:\-]\s*([\d,]+)/i); if (sh) out.shield = +sh.replace(/,/g, "");
    const c = grab(/critical\s*[:\-]\s*(\d)/i); if (c) out.crit = +c;
    const n = grab(/nation\s*[:\-]\s*([^\n/|]+)/i); if (n) out.nation = n;
    const r = grab(/race\s*[:\-]\s*([^\n/|]+)/i); if (r) out.race = r;
    const t = text.match(/\b(critical|front|draw|heal|over|stand)\s+trigger\b/i);
    if (t && !/\[(auto|act|cont)\]/i.test(text.slice(0, t.index))) { out.trigger = t[1].toLowerCase() === "critical" ? "crit" : t[1].toLowerCase(); out.type = "trigger"; }
    if (/(^|\n|\]:?)\s*sentinel\b/i.test(text)) out.sentinel = true;
    // Persona Ride is a printed skill icon, never ability text ("activate persona ride" is an effect): only the stat line sets it
    if (/(normal|blitz|set)\s+order/i.test(text)) out.type = "order";
    // keyword flags on their own lines
    const kw = (re) => rx(`(^|\\n|\\]:)\\s*\\[?${re}\\]?\\b`).test(text);
    if (kw("forerunner")) out.forerunner = true;
    if (kw("lord")) out.lord = true;
    if (kw("resist") || /\(GC\):\s*resist\b/i.test(text)) out.resist = true;
    if (kw("harmony")) out.harmony = true;
    if (/this card cannot be called/i.test(text)) out.cantBeCalled = true;
    if (/regalis piece/i.test(text)) out.regalis = true;
    if (/ace unit/i.test(text)) out.ace = true;
    if (/ultimate stride/i.test(text)) out.ultimate = true;
    if (/\(this card is a ticket card/i.test(text)) out.ticket = true;
    const al = [...text.matchAll(/this card is (?:also )?regarded as "([^"]+)"/gi), ...text.matchAll(/^\[CONT\][^:\n]*:\s*this unit is (?:also )?regarded as "([^"]+)"\.?\s*$/gim)].map((m) => m[1]);
    if (al.length) out.alias = al;
    if (/this card is (regarded as being )?from all clans/i.test(text)) out.allClans = true;
    const sg = text.match(/while (?:you are )?paying the cost (?:for|of) \[?stride\]?,? this card gets grade \+(\d)/i);
    if (sg) out.strideGrade = +sg[1];
    if (/this card cannot be ridden/i.test(text)) out.cantBeRidden = true;
    if (/this card can be played from (?:your )?drop/i.test(text)) out.playFromDrop = true;
    const pfn = text.match(/the normal ride from hand of a unit with ["“]([^"”]+)["”] in its (?:different )?card name(?: from this unit)? on this unit also becomes a persona ride/i);
    if (pfn) out.personaFromName = pfn[1];
    const gcs = text.match(/this card can be called to \(GC\) as a trigger unit,?\s*(?:and )?it becomes a Grade 0\/\[Shield\]\s*(\d+) guardian/i);
    if (gcs) out.gcShield = +gcs[1];
    if (/this (?:ability|card) can be played while ignoring (?:its )?grade/i.test(text)) out.ignoreGrade = true;
    if (/(?:^|[\n.:])\s*this card cannot be played(?=[.,]|$)/im.test(text)) out.cantPlay = true;
    if (/cannot be normal called to \(RC\) from (?:your )?hand/i.test(text)) out.noNormalCall = true;
    // Arms: "Right Deity Arms - "Sealed Blaze Maiden, Bavsargra"", "Arms - "X"" (the vanguard it attaches to)
    const armsM = text.match(/(?:(?:right|left) deity )?arms\s*[-–－]\s*"([^"]+)"/i);
    if (armsM) { out.arms = true; out.armsName = armsM[1].trim(); }
    const rf = text.match(/this card can only be ridden from (?:a |an )?(grade \d )?(?:card |unit )?(?:with "([^"]+)" in its card name|named "([^"]+)")/i);
    if (rf) out.rideFrom = { ...(rf[1] ? { gmin: +rf[1].match(/\d/)[0], gmax: +rf[1].match(/\d/)[0] } : {}), ...(rf[2] ? { name: rf[2] } : { nameExact: rf[3] }) };
    const onlyN = text.match(/you may only have (one|two|three|four|\d+) "([^"]+)" in (?:a|your) deck/i);
    if (onlyN) out.deckMax = toNum(onlyN[1]);
    const upToN = text.match(/you may have up to (\w+) "([^"]+)" in (?:a|your) deck/i);
    if (upToN) out.deckMax = toNum(upToN[1]);
    // "[CONT]:The normal ride of this card from a grade 3 card with a Kai icon and a different card name from this card also becomes a persona ride."
    if (/normal ride of this card from a grade 3 card with a kai icon and a different card name[^.]*also becomes a persona ride/i.test(text)) out.personaFromKai = true;
    if (/this card'?s \[auto\] ability can be resolved even if you have resolved a \[?regalis piece\]? ability this fight/i.test(text)) out.regalisAgain = true;
    // "[CONT](Deck):If you have a vanguard with "Youth" …, while this card is revealed by a Crimson Moon card's ability, this card is regarded as a Crimson Moon card"
    const asClan = text.match(/while this card is revealed by an? ([A-Z][\w ]*?) card'?s ability, this card is regarded as an? \1 card/);
    if (asClan) out.alsoClan = [asClan[1]];
    // "[CONT](Bind zone):This card cannot be chosen or moved to other zones by any player's card abilities"
    if (/\(bind zone\)\s*:\s*this card cannot be chosen or moved to other zones by any player'?s card abilities/i.test(text)) out.bindLocked = true;
    if (/normal ride of this card from a grade 3 card with an aichi icon and a different card name[^.]*also becomes a persona ride/i.test(text)) out.personaFromAichi = true;
    // "[CONT](Hand):When this card would be discarded, it may be discarded as a grade 4 or 3…" (counts for the stride cost)
    const da = text.match(/may be discarded as a grade ((?:\d+(?:\s*or\s*)?)+)/i);
    if (da) out.discardAs = Math.max(...da[1].match(/\d+/g).map(Number));
    // a G unit's printed stride cost (the default is "discard cards whose grades total 3 or more")
    const sl = text.match(/\[Stride\][^\n]*?-Stride Step-[^\n]*/i);
    if (sl) {
      const l = sl[0];
      let m;
      if ((m = l.match(/discard an? (?:grade (\d+) )?card with "([^"]+)" in its card name/i))) out.strideCost = { grade: m[1] != null ? +m[1] : null, name: m[2] };
      else if (/same card name as a card on your \(VC\)/i.test(l)) out.strideCost = { sameNameVC: true };
      else if ((m = l.match(/sum of their grades being (\d+) or greater/i)) && +m[1] !== 3) out.strideCost = { sum: +m[1] };
    }
    return Object.assign(out, split.stats);
  }

  // ---------- normalising ----------
  const norm = (s) => decode(String(s || "")).replace(/\r/g, "").replace(/\b(if|when) you hand\b/gi, "$1 your hand").replace(/until the end of/gi, "until end of").replace(/［/g, "[").replace(/］/g, "]").replace(/（/g, "(").replace(/）/g, ")")
    .replace(/\[COST\]\s*\[([^\]]*)\]\s*&\s*((?:[^\[\]]|\[[^\]]*\])*)\]/gi, "[COST][$1 & $2]")
    .replace(/&\s*Rest\]\s*this (unit|card)\]/gi, "& [Rest] this $1]")
    .replace(/\[COST\]\s*\[([^\[\]]*)\]\s*&\s*\[([^\[\]]*)\]/gi, "[COST][$1 & $2]")
    .replace(/\[COST\]\[Rest\]\s*this (unit|card)\]/gi, "[COST][[Rest] this $1]").replace(/[“”]/g, '"').replace(/[‘’]/g, "'").replace(/　/g, " ")
    .replace(/\[\s*(power|critical|shield)\s*\]\s*([+-])\s*/gi, (m, a, b) => `[${a[0].toUpperCase() + a.slice(1).toLowerCase()}] ${b}`)
    .replace(/counter-?blast\s*\(?(\d+)\)?/gi, "Counter-Blast $1").replace(/soul-?blast\s*\(?(\d+)\)?/gi, "Soul-Blast $1")
    .replace(/energy-?blast\s*\(?(\d+)\)?/gi, "Energy-Blast $1").replace(/counter-?charge\s*\(?(\d+)\)?/gi, "Counter-Charge $1")
    .replace(/soul-?charge\s*\(?(\d+)\)?/gi, "Soul-Charge $1").replace(/energy-?charge\s*\(?(\d+)\)?/gi, "Energy-Charge $1")
    .replace(/\[cost\]\s*\[\s*\]/gi, "")
    .replace(/\((?:this ability is active|active on|active if|when a unit of the same clan|you may only have|this card is regarded|this card cannot|it will not be retired|the locked card|a unit with)[^()]*(?:\([^()]*\)[^()]*)*\)/gi, "")
    .replace(/\((?![^()]*\b(?:VC|RC|GC)\b\)$)[^()]{26,}(?:\([^()]*\)[^()]*)*\)/g, (m) => (/^\((VC|RC|GC|\[)/.test(m) ? m : ""))
    .replace(/\[(soul-charge|counter-charge|energy-charge) (\d+)\]/gi, "$1 $2")
    .replace(/\[(Counter|Soul|Energy)-Blast\]\s*(\d+)\]/gi, "[$1-Blast $2]") // typo on the site: "[Counter-Blast]1]"
    .replace(/(^|:)\s*\[Rest\] this (unit|card)\]/gi, "$1[[Rest] this $2]") // "[ACT](RC):[Rest] this unit] …" (old cost with a lost bracket)
    .replace(/＋/g, "+").replace(/ +/g, " ");

  // ---------- filters ("grade 3 or greater normal unit with "X" in its card name") ----------
  function filt(t) {
    const f = {};
    let m;
    // "up to one card with "X" in its card name or up to one grade 2 or less card": either kind
    const either = String(t || "").match(/^(.+?) or up to (?:one|1) (.+)$/i);
    if (either && ((either[1].match(/"/g) || []).length % 2 === 0)) { const a = filt(either[1]), b = filt(either[2]); if (a && b && Object.keys(a).length && Object.keys(b).length) return { anyOf: [a, b] }; }
    if ((m = t.match(/grade (\d) or (less|lower)/i))) f.gmax = +m[1];
    else if ((m = t.match(/grade (\d) or (greater|higher|more)/i))) f.gmin = +m[1];
    else if ((m = t.match(/\bgrade (\d)\b/i))) { f.gmin = +m[1]; f.gmax = +m[1]; }
    const anyNames = t.match(/with ((?:"[^"]+"(?:,? (?:or|and\/or) )?){2,}) in (its|their) (different |original )?card names?/i);
    if (anyNames) f.nameAny = [...anyNames[1].matchAll(/"([^"]+)"/g)].map((x) => x[1]); // "with "A" or "B" in its card name"
    else if ((m = t.match(/with "([^"]+)" in (its|their) (different |original )?card names?/i))) f.name = m[1];
    else if ((m = t.match(/(?:card|unit)s? named "([^"]+)"/i)) || (m = t.match(/^"([^"]+)"$/)) || (!/" (?:or|and) "/.test(t) && (m = t.match(/^"((?:[^"]|"[^"]*")+)"$/)))) f.nameExact = m[1];
    else if ((m = t.match(/^(?:an? |one )?"([^"]+)"(?= with | from |$)/i))) f.nameExact = m[1]; // "a "Barcgal" with an Aichi icon"
    if ((m = t.match(/<+([^>]+)>+/))) f.clan = m[1].trim();
    if (/same card name as (your|the) vanguard/i.test(t)) f.sameNameVC = true;
    if (/with an? kai icon/i.test(t)) f.kai = true;
    if (/with an? aichi icon/i.test(t)) f.aichi = true;
    if (/\bother\b/i.test(t) && !/other than/i.test(t)) f.other = true;
    if (/normal units?/i.test(t)) f.ctype = "unit";
    else if (/trigger units?/i.test(t)) f.ctype = "trigger";
    else if (/\borders?\b/i.test(t) && !/units?/i.test(t)) f.ctype = "order";
    else if (/\bunits?\b/i.test(t) && /cards?/i.test(t) === false && /grade/i.test(t)) f.ctype = "anyunit";
    if ((m = t.match(/\b(critical|front|draw|heal|over|stand)\]? triggers?\b/i))) f.trig = m[1].toLowerCase() === "critical" ? "crit" : m[1].toLowerCase();
    else if (/\btrigger units? or more|non-trigger|without a trigger/i.test(t)) f.trig = "none";
    if (/\bsentinels?\b/i.test(t)) f.sentinel = /non-?sentinels?|other than (?:a )?sentinels?/i.test(t) ? "no" : "yes";
    if (/^(?:an? )?unit cards?$/i.test(t.trim())) f.ctype = "anyunit";
    if (/^(?:an? )?trigger cards?$/i.test(t.trim())) f.trig = "any";
    if ((m = t.match(/\[([A-Za-z!' ]+)\] state/))) f.state = m[1];
    if (/\brested\b|\[rest\] state/i.test(t)) f.restState = "rest";
    if (/with the same grade as (your|the) vanguard/i.test(t)) f.gradeVC = "eq";
    if (/grade (lower|less) than (your|the) vanguard/i.test(t)) f.gradeVC = "lt";
    if (/grade less than or equal to (your|the) vanguard/i.test(t)) f.gradeVC = "le";
    if (/with the same grade as the sum of the grades of the cards \[?(?:soul-blast|counter-blast|discarded)\]? for this cost/i.test(t)) { f.gradeAsPaid = "sum"; delete f.gmin; delete f.gmax; }
    else if (/with the same grade as the card \[?(?:soul-blast|counter-blast|discarded)\]? for this cost/i.test(t)) { f.gradeAsPaid = "one"; delete f.gmin; delete f.gmax; }
    if ((m = t.match(/with the \[([A-Za-z !']+)\] ability/i))) f.skill = m[1].trim();
    if ((m = t.match(/with the (left|right) deity arms ability/i))) f.armsSide = m[1].toLowerCase();
    else if (/\barms cards?\b|^(?:an? |one )?arms$/i.test(t.trim())) f.arms = true;
    // "a card with the [A] ability or the [B] ability or … one Arms card": any of them
    const kinds = [...t.matchAll(/\[([A-Za-z !']+)\] ability/g)].map((x) => ({ skill: x[1].trim() }));
    const orArms = /\bor (?:up to )?(?:one |an? )?arms\b(?! ability)/i.test(t);
    if (kinds.length && (kinds.length > 1 || orArms) && /\bor\b/i.test(t)) { if (orArms) kinds.push({ arms: true }); return { anyOf: kinds }; }
    if ((m = t.match(/other than "([^"]+)"/i))) f.notName = m[1];
    if ((m = t.match(/without "([^"]+)" in (?:its|their) card names?/i))) f.nameNot = m[1];
    if (/with a different card name from (?:your|the) vanguard/i.test(t)) f.diffNameVC = true;
    if (/(?:with )?a different card name from this(?: (?:unit|card))?(?=\s|$)/i.test(t)) f.diffNameSelf = true; // the pick reader may have eaten the last "card"
    return Object.keys(f).length ? f : undefined;
  }

  // ---------- targets ("choose up to two of your rear-guards in the back row") ----------
  function targetOf(t) {
    let m;
    const opp = /opponent'?s|his or her|their/i.test(t);
    if (/^\s*(this unit|this card|it itself)\b/i.test(t) && !/choose/i.test(t)) return { target: "self" };
    // the unit the timing is about: "that placed unit", "the unit that [Stand]", "that attacking unit", "the called unit"
    if (/^\s*(that (placed|attacking|called|boosted|stood|retired|bound) unit|the (placed|called|attacking) unit|the unit that \[stand\]|that unit that \[stand\])\b/i.test(t)) return { target: "eventUnit" };
    if (/all of your opponent'?s (front row )?rear-guards/i.test(t)) return { target: "chooseOppRC", n: 99, all: true };
    if (/all of your front row units/i.test(t)) return { target: "allFront" };
    if (/all of your front row rear-guards/i.test(t)) return { target: "allFrontRC" };
    if (/all of your (other )?rear-guards/i.test(t)) return { target: "allMyRC" };
    if (/all of your (other )?units/i.test(t)) return { target: "allMyUnits" };
    if ((m = t.match(rx(`choose (up to )?${N} of (your opponent'?s|your) (.*?)(rear-guards?|units?|vanguards?)\\b(.*)`)))) {
      const n = toNum(m[2]), mine = !/opponent/i.test(m[3]), what = m[5].toLowerCase(), mid = m[4] + " " + (m[6] || "");
      const front = /front row/i.test(mid), back = /back row/i.test(mid), col = /same column/i.test(mid);
      let target;
      if (what.startsWith("vanguard")) target = mine ? "vc" : "chooseOppUnit";
      else if (what.startsWith("rear-guard")) target = mine ? (front ? "chooseMyFrontRC" : back ? "chooseMyBackRC" : "chooseMyRC") : (col ? "chooseOppColumn" : front ? "chooseOppFrontRC" : "chooseOppRC");
      else target = mine ? "chooseMy" : "chooseOppUnit";
      const f = filt(mid + " " + what);
      return { target, n, filter: f, upTo: !!m[1] };
    }
    if (/your vanguard/i.test(t)) return { target: "vc" };
    if (/this unit|this card/i.test(t)) return { target: "self" };
    return opp ? { target: "chooseOppUnit", n: 1 } : { target: "self" };
  }
  const durOf = (t) => (/until end of (your opponent'?s|the opponent'?s)( next)? turn/i.test(t) ? "oppTurn" : /until end of your next turn/i.test(t) ? "nextTurn"
    : /until end of (that|the) battle/i.test(t) ? "battle" : /until end of (the|this) fight/i.test(t) ? "game" : "turn");

  // ---------- timings ----------
  // [regex, event, zone hint, extra {conds, whenFilter, whenFrom}]
  const EVENTS = [
    [/when this (?:card|unit) is placed on an? \(rc\) with an? (\w+) marker from hand during your turn/i, "placedRC", "RC", { whenFrom: "hand", markerGroup: 1, conds: [{ type: "myTurn" }] }], // (before the general "placed" timings)
    [/when this song is sung/i, "sung", "OZ"],
    [/when this card is operated/i, "operated", "OZ"],
    [/when you operate an? product/i, "operatedAny", null],
    // round 4: chosen by an ability, drawing, replaced on its circle, opponent's rear-guard into the deck
    [/when this unit is chosen by (?:the )?(?:ability|effect) of your ((?:grade \d or (?:greater|less) )?vanguard(?: with (?:"[^"]+"(?:,? or )?)+ in its card name)?)/i, "chosenBy", null, { byVCText: 1 }],
    [/when this unit is chosen by your vanguard'?s (?:ability|effect)/i, "chosenBy", null, { byVC: true }],
    [/when this unit is chosen by (?:the )?(?:ability|effect) of your ((?:grade \d or (?:greater|less) )?(?:card|unit)s?(?: with (?:"[^"]+"(?:,? or )?)+ in (?:its|their) card names?)?)/i, "chosenBy", null, { byCard: 1 }],
    [/when you draw a card/i, "drew", null],
    [/when your other unit is placed on this unit'?s circle/i, "replacedBy", null],
    [/when your opponent'?s rear-guard is put into (?:his or her|their) deck(?: (?:due to|by) (?:an effect from )?(?:one of )?your (?:other )?cards?)?/i, "oppToDeck", null],
    [/when (?:this unit|it) (?:\[stand\]|stands) by the (?:ability|effect) of your ((?:grade \d or (?:greater|less) )?vanguard(?: with (?:"[^"]+"(?:,? or )?)+ in its card name)?)/i, "stood", null, { byVCText: 1 }],
    // round 2 (official list): columns, stands, discards, soul, binds, locks, Soul-Blast at once, order zone
    [/when your other (?:unit|rear-guard)s? (?:is|are) placed (?:on (?:an? )?\(RC\) )?in the same column as this unit/i, "allyPlacedRC", null, { column: true }],
    [/when your other (?:unit|rear-guard)s? (?:is|are) placed on \(RC\) from (?:your |the )?order zone(?: by your card'?s (?:ability|effect))?/i, "allyPlacedRC", null, { fromZone: "orderzone" }],
    [/when your (?:other )?(?:unit|rear-guard)s? (with (?:"[^"]+"(?:,? or )?)+ in (?:its|their) card names?) @?\[?stand\]? by (?:a|your) card'?s? (?:ability|effect)/i, "allyStood", null, { subjectText: 1, byAny: 1 }],
    [/when your other (rear-guard|unit) in the same column as this unit is placed/i, "allyPlacedRC", null, { column: true }],
    [/when (?:this unit|it) (?:is )?(?:\[stand\]|stands|becomes \[stand\]) (?:by|due to) the (?:ability|effect) of your vanguard(?: with ((?:"[^"]+"(?:,? or )?)+) in its card name)?|when this unit is \[stand\] by your vanguard'?s (?:ability|effect)/i, "stood", null, { byVC: 1 }],
    [/when (?:this unit|it) (?:is )?(?:\[stand\]|stands) by the (?:ability|effect) of your ((?:grade \d or (?:greater|less) )?(?:card|unit)s?(?: with (?:"[^"]+"(?:,? or )?)+ in (?:its|their) card names?)?)/i, "stood", null, { byCard: 1 }],
    [/when your ((?:grade \d or (?:greater|less) )?vanguard(?: with (?:"[^"]+"(?:,? or )?)+ in its card name| with an? (?:kai|aichi) icon)?) (?:\[stand\]|stands) by your card'?s (?:ability|effect)/i, "allyStood", null, { subjectText: 1, byAny: 1, conds: [{ type: "byMe" }] }],
    [/when the unit armed with this card is attacked/i, "attacked", "VC"],
    [/when (this unit|it) (?:\[stand\]|stands) (?:by|due to) (?:an? |the )?(?:effect|ability) (?:from|of) (?:one of )?your (?:other )?cards?(?:'s)?(?: (?:ability|effect))?/i, "stood", null, { conds: [{ type: "byMe" }] }],
    [/when (?:this unit|it) (?:\[stand\]|stands) by your card'?s (?:effect|ability)/i, "stood", null, { conds: [{ type: "byMe" }], byAny: 1 }],
    [/when (?:this unit|it) (?:\[stand\]|stands) by a card'?s (?:effect|ability)/i, "stood", null, { byAny: 1 }],
    [/when your (other )?(?:rear-guard|unit)s? in the same column as this unit (?:\[stand\]|stands?)/i, "allyStood", null, { column: true }],
    [/when your other ((?:(?!in the same)[^,])*?)(?:unit|rear-guard)s? (?:with "[^"]+" in (?:its|their) card names? )?(?:\[stand\]|stands?) (?:by|due to|from) (?:an? |the )?(?:card'?s )?(?:effect|ability)/i, "allyStood", null, { subjectOther: true, subjectText: 1 }],
    [/when your other card is discarded from (?:your )?hand/i, "allyDiscarded", null, { subjectOther: true }],
    [/when (?:this unit|it) is bound from \(RC\)(?: by the ability of your vanguard(?: with ((?:"[^"]+"(?:,? or )?)+) in its card name)?)?/i, "boundFromRC", "RC", { byVC: 1 }],
    [/when this unit is bound from \(RC\)/i, "boundFromRC", "RC"],
    [/when your opponent'?s (.*?)rear-guards? (?:is|are) bound/i, "oppBound", null, { subject: 1 }],
    [/when your opponent'?s (.*?)rear-guards? (?:is|are) locked/i, "oppLocked", null, { subject: 1 }],
    [/when your opponent'?s locked cards? (?:is|are) unlocked|when an opponent'?s locked card is unlocked/i, "oppUnlocked", null],
    [/when you \[?soul-blast (\d+)\]? or more(?: cards)? at the same time for the cost of your vanguard'?s abilit(?:y|ies)/i, "soulBlasted", null, { min: 1, byVC: true }],
    [/when a card is put into your order zone/i, "cardToOrderZone", null],
    [/when your ((?:other )?(?:grade \d or (?:greater|less) |grade \d )?)(?:set )?orders? (?:card )?is put into (?:your |the )?order zone/i, "cardToOrderZone", null, { subject: 1 }],
    [/when the set order you played(?: from (?:your )?hand)? is put into (?:your |the )?order zone/i, "cardToOrderZone", null],
    [/when (?:this card|this order) is put into (?:the |your )?drop(?: zone)? from (?:the |your )?order zone/i, "ozToDrop", null],
    [/when your plant gauge is put during your main phase/i, "plantGauged", null, { conds: [{ type: "mainPhase" }] }],
    [/when your plant gauge is put/i, "plantGauged", null],
    [/when this card is a plant gauge and is discarded during your turn/i, "plantDiscarded", null, { conds: [{ type: "myTurn" }] }],
    [/when this card is a plant gauge and is discarded/i, "plantDiscarded", null],
    [/when (?:a|an|your) ((?:grade \d or (?:greater|less) |grade \d )?)(?:card|unit) is put into your soul by (?:a|your|your card'?s|one of your cards'?) (?:card'?s? )?(?:abilit(?:y|ies)|effects?)/i, "cardToSoul", null, { subject: 1 }],
    [/when your other rear-guard is put into your soul/i, "cardToSoul", null, { subjectOther: true, whenFrom: "RC" }],
    [/when (?:a|your) card is put into your soul(?! by)/i, "cardToSoul", null],
    [/when your other rear-guard is returned to (?:your )?hand(?: by your vanguard'?s abilit(?:y|ies))?/i, "allyReturnedHand", null, { subjectOther: true }],
    [/when this unit is put into your deck from \(RC\)/i, "rcToDeck", "RC"],
    [/when the unit armed with this card attacks/i, "attack", "VC"],
    [/when this unit in the \[x?overdress\] state attacks( a vanguard)?/i, "attack", null, { conds: [{ type: "dressed" }] }],
    [/when this card is put in(?:to)? (?:the |your )?order zone/i, "toOrderZone", "OZ"],
    // leaving a circle / zone
    [/when (?:this unit is |this card is )?retired from \(rc\) by (?:the ability of )?(?:one of )?your (?:own |other )?cards?'?s? ?(?:abilit(?:y|ies)|effects?)?|when (this unit|this card) is put into (the |your )?drop( zone)? from \(rc\) (?:due to|by) (?:an effect from )?(?:one of )?your (?:own |other )?cards?/i, "retired", "RC", { conds: [{ type: "byMe" }] }],
    [/when (this unit|this card) is put into (the |your )?drop( zone)? from \(rc\)|when (this unit is |this card is )?retired from \(rc\)/i, "retired", "RC"],
    [/when (this unit|this card) is put into (the |your )?drop( zone)? from \(gc\)|when (this unit is |this card is )?retired from \(gc\)/i, "leftGC", "GC"],
    [/when (this card|this unit) is put (?:into (?:the |your )?drop(?: zone)? from (?:your )?soul|from (?:your )?soul into (?:the |your )?drop(?: zone)?)/i, "soulToDrop", "soul"],
    [/when this unit is put (?:from \(rc\) into (?:your )?soul|into (?:your )?soul from \(rc\))/i, "rcToSoul", "RC"],
    [/when this unit is returned (?:to (?:your )?hand from \(rc\)|from \(rc\) to (?:your )?hand)/i, "returnedHand", "RC"],
    [/when your opponent'?s (.*?)rear-guards? (?:is|are) (?:put into the drop(?: zone)?|retired) (?:due to|by) (?:an effect (?:from|of) |the abilit(?:y|ies) of )?(?:one of )?your (?:other )?cards?(?:'s)?(?: abilit(?:y|ies)| effects?)?/i, "oppRetired", null, { subject: 1, conds: [{ type: "byMe" }] }],
    // the vanguard / field
    [/when your ((?:(?!rear-guard|opponent)[^,])*?) is placed on \(vc\)|when your ((?:(?!rear-guard|opponent)[^,])*?vanguard(?: with "[^"]*" in its card name| with an? (?:kai|aichi) icon)?) is placed\b/i, "allyPlacedVC", null, { subjectPlacedVC: true }],
    [/when your ((?:g unit|vanguard|unit)(?: with "[^"]*" in its (?:original )?card name)?|"[^"]+") (?:\[stride\]s?|strides)/i, "allyPlacedVC", null, { subjectPlacedVC: true, whenFrom: "G" }],
    [/when (?:an|your) opponent'?s (.*?)rear-guards? (?:is|are) put into the drop(?: zone)?(?! from)/i, "oppRetired", null, { subject: 1 }],
    [/when your (?:vanguard|unit) (?:\[legion\]|legions)|when this unit (?:\[legion\]|legions)/i, "legion", "VC"],
    [/when this unit becomes in harmony|when this unit is put in harmony/i, "harmonized", "RC"],
    [/when this hollowed unit is retired(?: from \(rc\))?/i, "retired", "RC", { conds: [{ type: "wasHollowed" }] }],
    [/when (\w+) or more of your cards are discarded from (?:the |your )?deck at the same time by your vanguard'?s ability/i, "deckDiscarded", null, { minGroup: 1, byVCPlain: true }],
    [/when this card is discarded from hand while riding from the ride deck during your turn/i, "discarded", "hand", { rideCost: true, conds: [{ type: "myTurn" }] }],
    [/when this card is discarded from hand while riding from the ride deck/i, "discarded", "hand", { rideCost: true }],
    [/when this unit is placed on \(vc\) by the <([^>]+)> ability/i, "placedVC", "VC", { kwGroup: 1 }],
    [/when your (unit with "[^"]+" in its card name) \[stand\] during your battle phase/i, "allyStood", null, { subjectText: 1, conds: [{ type: "battlePhase" }] }],
    [/when this unit becomes hollowed other than during (?:the |your )?battle phase/i, "hollowed", "RC", { conds: [{ type: "battlePhase", not: true }] }],
    [/when this unit becomes hollowed/i, "hollowed", "RC"],
    [/when this card becomes an originaldress/i, "originalDress", "RC"],
    [/when (?:this unit|it) (?:\[stand\]|stands|becomes \[stand\])(?=\s*,)/i, "stood", null],
    [/when (?:a|your) card is put into your damage zone/i, "toDamage", null],
    [/when your card is put into (?:your )?soul by \[?soul-?charge/i, "soulCharged", null],
    [/at the end of each turn/i, "eachTurnEnd", null],
    [/at the beginning of (?:your|the) attack step/i, "attackStep", null],
    [/when (?:its|this unit'?s) attack or the attack (?:it|this unit) boosted hits a vanguard/i, "hitOrBoost", "RC", { conds: [{ type: "targetVC" }] }],
    [/when (?:its|this unit'?s) attack or the attack (?:it|this unit) boosted hits/i, "hitOrBoost", "RC"],
    [/when this card (?:is|becomes) armed/i, "armed", null],
    [/when (?:this unit|your vanguard) (?:is|becomes) armed/i, "vcArmed", null],
    [/when (?:an?|your) unit (with (?:"[^"]+"(?:,? or )?)+ in (?:its|their) card names?) is placed on \(RC\) by your ((?:grade \d or (?:greater|less) )?vanguard)'?s (?:ability|effect) other than during (?:the |your )?battle phase/i, "allyPlacedRC", null, { subjectText: 1, byVCText: 2, conds: [{ type: "battlePhase", not: true }] }],
    [/when (?:an?|your) unit (with (?:"[^"]+"(?:,? or )?)+ in (?:its|their) card names?) is placed on \(RC\) by your ((?:grade \d or (?:greater|less) )?vanguard)'?s (?:ability|effect)/i, "allyPlacedRC", null, { subjectText: 1, byVCText: 2 }],
    [/when this unit (?:boosts in the \[x?overdress\] state|in the \[x?overdress\] state boosts)/i, "boost", null, { conds: [{ type: "dressed" }] }],
    [/when this unit is placed on \(RC\) by the \[(?:x)?overdress\] ability/i, "dressed", "RC"],
    [/when you play (?:an? )?"([^"]+)"/i, "orderPlayed", null, { nameSubject: 1 }],
    [/when (this unit|this card) is put on \(vc\)|when this unit is put on your \(vc\)/i, "placedVC", "VC"],
    [/when (this unit|this card) is put on \(rc\)|when this unit is put on your \(rc\)/i, "placedRC", "RC"],
    [/when (this unit|this card) is put on \(gc\)/i, "placedGC", "GC"],
    [/when (this card|this unit) is put into (your )?soul/i, "toSoul", "soul"],
    [/when this unit intercepts/i, "intercepts", "RC"],
    [/when your (.*?)(vanguard|unit|rear-guard)(?: with "[^"]*" in its card name| with an? (?:kai|aichi) icon)? is attacked/i, "allyAttacked", null, { subjectAtt: true }],
    [/at the beginning of (the|your) end phase/i, "endTurn", null],
    [/when this card is put into (the |your )?order zone/i, "toOrderZone", "OZ"],
    [/when this unit'?s drive check reveals (an? )?(.*?)(card|unit)?\s*,/i, "driveReveal", "VC", { subject: 2, subjectNoun: 3 }],
    [/when the attack (this unit|it) boosted hits a vanguard/i, "boostHit", "RC", { conds: [{ type: "targetVC" }] }],
    [/when the attack (this unit|it) boosted hits/i, "boostHit", "RC"],
    [/when it boosts/i, "boost", "RC"],
    [/when an attack hits during the battle (that )?(this unit|it) (attacked|boosted)/i, "attackHit", null],
    [/when your (.*?)vanguard(?: with "[^"]*" in its card name)?'?s attack hits( a vanguard)?/i, "allyHit", null, { subjectVC: true }],
    [/during your end phase/i, "endTurn", null],
    [/when an attack hits a vanguard/i, "attackHit", null, { conds: [{ type: "targetVC" }] }],
    [/when your g unit (?:\[stride\]|strides?)|when your vanguard \[stride\]s?|when this unit \[stride\]s?/i, "onStride", "VC"],
    [/when an attack hits a vanguard during the battle (that|this) unit (attacked|boosted)/i, "attackHit", null, { conds: [{ type: "targetVC" }] }],
    [/when (the attack of )?(a|your) (.*?)(unit|vanguard|rear-guard) (that this unit boosted )?hits/i, "attackHit", null],
    [/when (this unit is|this card is) placed on \(vc\) or \(rc\)/i, "placed", null], // VC or RC
    [/when (this unit is|this card is) placed on \(vc\) from (your )?ride deck/i, "placedVC", "VC", { whenFrom: "rideDeck" }],
    [/when this unit is placed by riding from ("[^"]+"|an? [^,]+?)(?=,|$)/i, "placedVC", "VC", { rodeFromGroup: 1 }], // "When this unit is placed by riding from "X""
    [/when (this unit is|this card is) placed on \(vc\)|when this unit is (ridden|rode)\b(?! upon)|when placed on \(vc\)/i, "placedVC", "VC"],
    [/when (this unit is |)(?:rode|ridden) upon by (an? )?("(?:[^"]|"[^"]*")+?"|.+?)(?=,)/i, "riddenUpon", "VC", { subject: 3 }], // a quoted name may hold a comma or "quotes"
    [/when (this unit is |)rode upon|when (this unit is |)ridden upon|when your (.+?) rides this unit|when (?:another|an?) (.+?) rides this unit/i, "riddenUpon", "VC"],
    [/when (this unit is |this card is |)placed on \(rc\) from (your )?hand|when placed (on \(rc\) )?from (your )?hand/i, "placedRC", "RC", { whenFrom: "hand" }],
    [/when (this unit is |this card is |)placed on \(rc\) other than from (your )?hand/i, "placedRC", "RC", { whenFrom: "notHand" }],
    [/when (this unit is |this card is |)placed (?:on \(rc\) )?from (your )?(deck|drop zone|drop|soul|bind zone)/i, "placedRC", "RC", { whenFromGroup: 3 }],
    [/when (this unit|this card) is placed on \(rc\)|when placed on \(rc\)/i, "placedRC", "RC"],
    [/when (this unit|this card) is placed on \(gc\)|when placed on \(gc\)/i, "placedGC", "GC"],
    [/when (this unit|this card) is placed\b|when placed\b/i, "placed", null],
    [/when your (other )?((?:(?!opponent)[^,])*?)(rear-guards?|units?|<[^>]+>|"[^"]+")((?: with (?:"[^"]+"(?:,? or )?)+ in (?:its|their) card names?)?) (is|are) placed(?: on( your| another)? \(rc\))?(?: from (?:your |the )?(deck|drop zone|drop|soul|hand|bind zone))?( in the same column as this unit)?(?=,| during| by| other|$)|when another (.*?) is placed on your \(rc\)/i, "allyPlacedRC", "RC", { allyPlaced: true }],
    [/when your opponent'?s (.*?)(?:rear-guards?|units?) (is|are) placed|when your opponent calls/i, "oppPlacedRC", null, { subject: 1 }],
    [/at the beginning of your main phase/i, "mainStart", null],
    [/at the beginning of your battle phase/i, "battleStart", null],
    [/at the beginning of the guard step|at the beginning of your opponent'?s guard step/i, "guardStart", null],
    [/at the (?:beginning|start) of your (ride phase|turn|stand phase|draw phase)/i, "turnStart", null],
    [/at the beginning of your opponent'?s (turn|ride phase)/i, "oppTurnStart", null],
    [/at the end of the battle (?:that )?your ((?:grade \d or (?:greater|less) )?vanguard(?: with (?:"[^"]+"(?:,? or )?)+ in its card name)?) attacked/i, "vcBattleEnd", null, { subjectText: 1 }],
    [/at the end of the battle (?:that )?(?:this unit|it) attacked a rear-guard/i, "battleEnd", null, { conds: [{ type: "targetRC" }] }],
    [/at the end of the battle (?:that )?(?:this unit|it) attacked a vanguard/i, "battleEnd", null, { conds: [{ type: "targetVC" }] }],
    [/at the end of the battle (that |this unit |it )?(this unit |it )?(attacked|boosted)/i, "battleEnd", null],
    [/at the end of the battle/i, "battleEnd", null],
    [/when (this unit'?s|its|the) attack (that this unit boosted |)hits a vanguard/i, "attackHit", null, { conds: [{ type: "targetVC" }] }],
    [/when (this unit'?s|its|the) attack (that this unit boosted |)hits/i, "attackHit", null],
    [/when (this unit'?s|its) attack does not hit|when the attack this unit .* does not hit/i, "attackNoHit", null],
    [/when this unit boosts( a vanguard)?/i, "boost", "RC"],
    [/when this unit is boosted/i, "boosted", null],
    [/when this unit is attacked/i, "attacked", null],
    [/when (this unit|it) attacks a vanguard/i, "attack", null, { conds: [{ type: "targetVC" }] }],
    [/when (this unit|it) attacks a rear-guard/i, "attack", null],
    [/when (this unit|it) attacks/i, "attack", null],
    [/when your (.*?)(vanguard|unit|rear-guard)(?: with (?:"[^"]*"(?:,? or )?)+ in its card name)? attacks/i, "allyAttacks", null, { subjectWhole: true }],
    [/when your opponent'?s (.*?)(vanguard|unit|rear-guard) attacks/i, "oppAttacks", null],
    [/at the end of your opponent'?s turn/i, "oppTurnEnd", null],
    [/at the end of (your|that|the) turn|at the end of turn/i, "endTurn", null],
    [/when (this unit|this card) is retired/i, "retired", "RC"],
    [/when your (other )?(.*?)rear-guards? (is|are) retired/i, "allyRetired", null, { subject: 2 }],
    [/when your opponent'?s (.*?)rear-guards? (is|are) retired/i, "oppRetired", null, { subject: 1 }],
    [/when (this card is )?discarded from (your )?hand|when this card is discarded/i, "discarded", "hand"],
    [/when (this card is )?put into (your |the )?soul/i, "toSoul", "soul"],
    [/when your drive check reveals (an? )?(.*?)(card|unit)?\s*,/i, "driveReveal", null, { subject: 2, subjectNoun: 3 }],
    [/when (this card is )?revealed (for|in|during) (?:a|your) drive check/i, "revealedDrive", "any"],
    [/when your damage check reveals (an? )?(.*?)(card|unit)?\b,/i, "damageReveal", null, { subject: 2, subjectNoun: 3 }],
    [/when (this card is )?revealed (for|in) a damage check/i, "revealedDamage", "any"],
    [/when you play an? (.*?)order/i, "orderPlayed", null, { subject: 1 }],
    [/when (your g unit|this unit) strides|when (this unit|this card) is placed on \(vc\) by stride|when your vanguard strides/i, "onStride", "VC"],
    [/when this unit is put on \(rc\) with (x)?overdress|when placed by (x)?overdress/i, "dressed", "RC"],
    [/when (?:this (?:card|unit) is )?unlocked/i, "unlocked", "RC"],
  ];
  // the timing clause: from the start of the body up to the comma that closes it
  function timing(body) {
    for (const [re, when, zone, extra = {}] of EVENTS) {
      const m = body.match(re);
      if (!m || m.index > 40) continue;
      const after = body.slice(m.index + m[0].length);
      const close = /,\s*$/.test(m[0]) ? 0 : after.search(/,/); // a pattern that already ends at the comma closes there
      const clause = body.slice(0, m.index + m[0].length + (close >= 0 ? close : 0));
      const rest = close >= 0 ? after.slice(close + 1) : after;
      const ab = { when, zoneHint: zone, conds: [...(extra.conds || [])] };
      if (extra.whenFrom) ab.whenFrom = extra.whenFrom;
      if (extra.whenFromGroup) ab.whenFrom = { deck: "deck", drop: "drop", "drop zone": "drop", soul: "soul", "bind zone": "bind" }[m[extra.whenFromGroup].toLowerCase()];
      if (extra.subject && m[extra.subject] && m[extra.subject].trim()) { const wf = filt((m[extra.subject].trim() + (extra.subjectNoun && m[extra.subjectNoun] ? " " + m[extra.subjectNoun] : "")).replace(/\s+/g, " ")); if (wf) ab.whenFilter = wf; }
      if (extra.subjectAtt) { const wf = filt(m[0].replace(/^when your /i, "").replace(/ is attacked$/i, "")); if (wf) ab.whenFilter = wf; }
      if (extra.subjectVC) { const wf = filt(m[0].replace(/^when your /i, "").replace(/'?s attack hits.*$/i, "")) || {}; ab.whenFilter = wf; ab.conds.push({ type: "unit", who: "attacker", filter: { ...wf } }); }
      if (extra.nameSubject) ab.whenFilter = { nameExact: m[extra.nameSubject] };
      if (extra.allyPlaced) {
        const subj = ((m[2] || "") + " " + (/^[<"]/.test(m[3] || "") ? m[3] : "") + (m[4] || "")).replace(/\s+/g, " ").trim();
        const wf = subj ? filt(subj) : null;
        if (wf && Object.keys(wf).length) ab.whenFilter = wf;
        if (/^"/.test(m[3] || "")) ab.whenFilter = { ...(ab.whenFilter || {}), nameExact: m[3].replace(/"/g, "") };
        if (m[1]) ab.whenFilter = { ...(ab.whenFilter || {}), other: true };
        if (m[8]) ab.whenColumn = true;
        if (m[7]) ab.whenFrom = { deck: "deck", drop: "drop", "drop zone": "drop", soul: "soul", hand: "hand", "bind zone": "bind" }[m[7].toLowerCase()];
      }
      if (extra.column) ab.whenColumn = true;
      if (extra.fromZone) ab.whenFrom = extra.fromZone;
      if (extra.byVC) { const vf = extra.byVC !== true && m[extra.byVC] ? filt("with " + m[extra.byVC] + " in its card name") : null; ab.whenByVC = vf && Object.keys(vf).length ? vf : true; }
      if (extra.min) ab.whenMin = toNum(m[extra.min]);
      // "by the ability of your grade 3 or greater vanguard with "X" in its card name": a filter on your vanguard
      if (extra.byVCText) { const vf = filt(m[extra.byVCText].replace(/vanguard/i, "")) || {}; ab.whenByVC = Object.keys(vf).length ? vf : true; }
      if (extra.byCard && m[extra.byCard]) ab.whenByCard = filt(m[extra.byCard]) || {};
      if (extra.byAny) ab.whenByCard = {}; // "[Stand] by a card's ability": not the stand phase
      if (extra.rideCost) ab.whenRideCost = true;
      if (extra.minGroup && m[extra.minGroup]) ab.whenMin = toNum(m[extra.minGroup]);
      if (extra.byVCPlain) ab.whenByVC = true;
      if (extra.markerGroup && m[extra.markerGroup]) ab.conds.push({ type: "markers", name: m[extra.markerGroup].toLowerCase(), where: "self", op: "ge", n: 1 });
      if (extra.kwGroup && m[extra.kwGroup]) ab.conds.push({ type: "vcPlacedByKw", kw: m[extra.kwGroup] });
      if (extra.rodeFromGroup && m[extra.rodeFromGroup]) ab.conds.push({ type: "rodeFrom", filter: filt(m[extra.rodeFromGroup].replace(/^an? /i, "")) || {} });
      if (extra.subjectOther) ab.whenFilter = { ...(ab.whenFilter || {}), other: true };
      if (extra.subjectText && m[extra.subjectText]) { const wf = filt(m[extra.subjectText]); if (wf && Object.keys(wf).length) ab.whenFilter = { ...(ab.whenFilter || {}), ...wf }; }
      if (extra.subjectPlacedVC) {
        const who = String(m[1] || m[2] || "").replace(/original card name/i, "card name").replace(/^"([^"]+)"$/, 'unit named "$1"').trim();
        const wf = filt(who.replace(/^(other )/i, ""));
        if (wf && Object.keys(wf).some((k) => k !== "type")) ab.whenFilter = wf;
      }
      if (extra.subjectWhole) { const wf = filt(m[0].replace(/^when your /i, "").replace(/ attacks$/i, "")); if (wf) ab.whenFilter = wf; }
      if (when === "riddenUpon" && !extra.subject && (m[3] || m[4])) { const wf = filt(m[3] || m[4]); if (wf) ab.whenFilter = wf; }
      return { ...ab, clause, rest: rest.trim() };
    }
    return null;
  }

  // ---------- conditions ("if …", "during your turn", "[Limit Break 4]") ----------
  const COUNT_ZONES = [["your opponent'?s g zone", "oppGZone"], ["your soul", "mySoul"], ["your drop( zone)?", "myDrop"], ["your hand", "myHand"], ["your damage zone", "myDamage"], ["your bind zone", "myBind"],
    ["your order zone", "myOrderZone"], ["your g zone", "myGUp"], ["your opponent'?s damage zone", "oppDamage"], ["your opponent'?s hand", "oppHand"], ["your opponent'?s soul", "oppSoul"],
    ["your opponent'?s drop( zone)?", "oppDrop"], ["your crest zone", "myCrest"]];
  function countPhrase(t) {
    t = String(t).trim().toLowerCase();
    if (/^face down cards in your order zone/.test(t)) return { what: "myOrderZoneDown" };
    let dm;
    if ((dm = t.match(/^different (?:(.+?) )?(?:cards|card names) in your order zone/))) return { what: "myOrderZoneNames", ...(dm[1] && dm[1] !== "card" ? { filter: { clan: dm[1].replace(/\b\w/g, (x) => x.toUpperCase()) } } : {}) };
    if (/^face up cards in your order zone/.test(t)) return { what: "myOrderZoneUp" };
    if (/^cards (?:\[(?:soul-blast|counter-blast)\](?:ed)?|soul-blasted|counter-blasted|discarded|put into (?:your )?soul|bound|retired)(?: (?:for|by|with))? (?:this|the) cost/.test(t)) return { what: "paidCount" };
    if (/^face up cards in your damage zone/.test(t)) return { what: "myDamageUp" };
    if (/^your opponent'?s open \(rc\)/.test(t)) return { what: "oppOpenRC" };
    if (/^your open \(rc\)/.test(t)) return { what: "myOpenRC" };
    if (/^(?:your )?opponent'?s rear-guards/.test(t)) return { what: "oppRC" };
    if (/^your (?:other )?rear-guards/.test(t)) return { what: "myRC" };
    const z = t.match(/^cards in (your (?:opponent'?s )?(?:soul|drop(?: zone)?|hand|damage zone|bind zone|order zone|g zone))/);
    if (z) { const hit = COUNT_ZONES.find(([re]) => rx("^" + re + "$").test(z[1])); if (hit) return { what: hit[1] }; }
    return null;
  }
  const CMP = (s) => (/or (more|greater)/i.test(s) ? "ge" : /or (less|fewer)/i.test(s) ? "le" : "eq");
  function condsIn(t) {
    const out = [];
    let m, read = 0;
    const add = (c, len) => { out.push(c); read += len || 1; };
    // "if A, or B": either one
    const orParts = t.split(/,\s*or\s+(?=(?:if |you |your |this |it |there ))/i);
    if (orParts.length > 1) {
      const rs = orParts.map((x, i) => condsIn(i === 0 || /^if /i.test(x) ? x : "if " + x));
      if (rs.every((r) => r.conds.length)) return { conds: [{ type: "any", of: rs.map((r) => (r.conds.length === 1 ? r.conds[0] : { type: "all", of: r.conds })) }], read: rs.reduce((s, r) => s + r.read, 0) };
    }
    if ((m = t.match(rx(`if you have ${N} or more plant gauges`)))) add({ type: "count", what: "myPlantGauge", op: "ge", n: toNum(m[1]) });
    if ((m = t.match(rx(`if your vanguard attacked ${N} or more times this turn`)))) add({ type: "count", what: "myVCAttacks", op: "ge", n: toNum(m[1]) });
    if (/if you did not persona ride this turn|you did not persona ride this turn/i.test(t)) add({ type: "persona", not: true });
    if (/all of your rear-guards have different card names from this card|(?:you )?do not have (?:another|a) rear-guard with the same card name as this (?:card|unit)/i.test(t)) add({ type: "count", what: "myRC", op: "eq", n: 0, filter: { sameNameSelf: true, other: true } });
    if (/during your turn/i.test(t) && !/opponent/i.test(t.match(/during your[^,]*turn/i)[0])) add({ type: "myTurn" });
    if (/during your opponent'?s turn/i.test(t)) add({ type: "oppTurn" });
    if ((m = t.match(/limit-?break (\d)/i))) add({ type: "limitBreak", n: +m[1] });
    if ((m = t.match(/generation break (\d)/i))) add({ type: "genBreak", n: +m[1] });
    if ((m = t.match(/ritual (\d)/i))) add({ type: "ritual", n: +m[1] });
    const vcAny = t.match(/vanguard with ((?:"[^"]+"(?:,? (?:or|and\/or) )?){2,}) in (?:its|their) card names?/i);
    if (vcAny) add({ type: "unit", who: "vc", filter: { ...(filt((t.match(/grade \d or (?:greater|less)/i) || [""])[0]) || {}), nameAny: [...vcAny[1].matchAll(/"([^"]+)"/g)].map((x) => x[1]) } });
    else if ((m = t.match(/if you have an? (vanguard )?(?:with|named) "([^"]+)"/i)) || (m = t.match(/if your vanguard is "([^"]+)"/i)) || (m = t.match(/vanguard with "([^"]+)" in its card name/i)))
      add({ type: "vcName", text: m[m.length - 1] });
    if ((m = t.match(/if (?:you have a |your vanguard is (?:an? )?)grade (\d)( or greater)?( vanguard)?/i))) add({ type: "vcGrade", n: +m[1] });
    if ((m = t.match(/(?:if )?your opponent'?s vanguard is (?:an? )?grade (\d)( or greater)?/i)) || (m = t.match(/if your opponent has an? grade (\d) or greater vanguard/i))) add({ type: "oppVcGrade", n: +m[1] });
    if ((m = t.match(rx(`if the number of rear-guards your opponent has is ${N} or (more|less|fewer)`)))) add({ type: "count", what: "oppRC", op: CMP(m[0]), n: toNum(m[1]) });
    if ((m = t.match(rx(`if the number of your (other )?(.*?)units?(?: with (?:"[^"]+"(?:,? or )?)+ in (?:its|their) card names?)? is ${N} or (more|less|fewer)`))))
      add({ type: "count", what: "myUnits", op: CMP(m[0]), n: toNum(m[3]), filter: { ...(filt(m[0].replace(/ is .*$/i, "").replace(/^if the number of your (other )?/i, "")) || {}), ...(m[1] ? { other: true } : {}) } });
    if ((m = t.match(/if (you have an?|your vanguard is an?) <+([^>]+)>+ vanguard|if your vanguard is an? <+([^>]+)>+/i))) add({ type: "unit", who: "vc", filter: { clan: (m[2] || m[3]).trim() } });
    if ((m = t.match(rx(`if you have ${N} or (more|less|fewer) (other )?(.*?)units?\\b`)))) add({ type: "count", what: "myUnits", op: CMP(m[0]), n: toNum(m[1]), filter: filt(m[4] + (m[3] ? " other" : "")) });
    if ((m = t.match(rx(`if you have ${N} or (more|less|fewer) (other )?(.*?)rear-guards?`)))) add({ type: "count", what: "myRC", op: CMP(m[0]), n: toNum(m[1]), filter: filt(m[4] + (m[3] ? " other" : "")) });
    if ((m = t.match(rx(`if your opponent has ${N} or (more|less|fewer) rear-guards?`)))) add({ type: "count", what: "oppRC", op: CMP(m[0]), n: toNum(m[1]) });
    if (/if (?:one or more of )?your opponent'?s rear-guards? (?:was|were|has been|have been) retired this turn/i.test(t)) add({ type: "retiredThisTurn", who: "opp", n: 1 });
    else if (/if (?:one or more of )?your rear-guards? (?:was|were) retired this turn/i.test(t)) add({ type: "retiredThisTurn", who: "me", n: 1 });
    if ((m = t.match(/if you have an? "(.+)" crest/i))) add({ type: "count", what: "myCrest", op: "ge", n: 1, filter: { nameExact: m[1] } });
    if ((m = t.match(rx(`if the sum of the grades of (?:(?:the )?set orders|cards) in your order zone is ${N} or (greater|more)`)))) add({ type: "count", what: "myOZGradeSum", op: "ge", n: toNum(m[m.length - 2]) });
    if (/if you did not play an order this turn|if you have not played an order this turn/i.test(t)) add({ type: "noOrderThisTurn" });
    if ((m = t.match(/if you played this card from (?:your )?(drop|hand|soul|bind zone)/i))) add({ type: "playedFrom", zone: m[1].toLowerCase().replace(" zone", "") });
    // round 19: states, battle number, "was boosted", another rear-guard with a name
    if ((m = t.match(/if (your vanguard|this unit) is in the \[?([A-Za-z@!' ]+?)\]? state/i))) add({ type: "unit", who: /vanguard/i.test(m[1]) ? "vc" : "self", filter: { state: m[2].replace(/@$/, "").trim() } });
    if ((m = t.match(/if it is the (first|second|third|fourth|fifth|sixth|\d+(?:st|nd|rd|th)) battle this turn( or (?:more|later))?/i))) add({ type: "count", what: "battleNo", op: m[2] ? "ge" : "eq", n: { first: 1, second: 2, third: 3, fourth: 4, fifth: 5, sixth: 6 }[m[1].toLowerCase()] || parseInt(m[1], 10) });
    if (/if this unit was boosted/i.test(t)) add({ type: "boosted" });
    if ((m = t.match(/if you have another rear-guard with "([^"]+)" in its card name/i))) add({ type: "count", what: "myRC", op: "ge", n: 1, filter: { name: m[1], other: true } });
    if (!out.some((c) => c.type === "count") && (m = t.match(/if your (soul|drop|drop zone|hand|order zone|damage zone|bind zone) has "([^"]+)"/i))) add({ type: "count", what: { soul: "mySoul", drop: "myDrop", "drop zone": "myDrop", hand: "myHand", "order zone": "myOrderZone", "damage zone": "myDamage", "bind zone": "myBind" }[m[1].toLowerCase()], op: "ge", n: 1, filter: { nameExact: m[2] } });
    if (/if your opponent'?s g zone has (?:a|one or more) face up cards?/i.test(t)) add({ type: "count", what: "oppGUp", op: "ge", n: 1 });
    if ((m = t.match(rx(`if you have ${N} or (more|less|fewer) open \\(RC\\)`)))) add({ type: "count", what: "myOpenRC", op: CMP(m[0]), n: toNum(m[1]) });
    if (/if the attack did not hit(?: during that battle)?/i.test(t)) add({ type: "attackNoHit" });
    if (/if a new card was put into any player'?s damage zone this turn|if a card was put into a damage zone this turn/i.test(t)) add({ type: "damageThisTurn" });
    if (/if you have another unit in your middle column|if you have a rear-guard in your back row center/i.test(t)) add({ type: "count", what: "myBC", op: "ge", n: 1 });
    if ((m = t.match(rx(`if you have (${N}|an?) (?:or more )?"?([A-Z][A-Za-z ]+?)"? tokens?`, "i")))) add({ type: "count", what: "myUnits", op: "ge", n: /^an?$/i.test(m[1]) ? 1 : toNum(m[1]), filter: { nameExact: m[m.length - 1].trim(), token: "yes" } });
    if ((m = t.match(/if you have a face up card named "(.+?)" in (?:your|you) damage zone/i))) add({ type: "count", what: "myDamageUp", op: "ge", n: 1, filter: { nameExact: m[1] } });
    if (/if you have another unit in the same column as this unit/i.test(t)) add({ type: "count", what: "myColumn", op: "ge", n: 1 });
    if ((m = t.match(rx(`if you have (${N}) or (more|less|fewer) (other )?"([^"]+)"`)))) add({ type: "count", what: "myUnits", op: CMP(m[0]), n: toNum(m[1]), filter: { state: m[m.length - 1], ...(m[m.length - 2] ? { other: true } : {}) } });
    if (/if this unit is (?:a )?"([^"]+)"/i.test(t) && (m = t.match(/if this unit is (?:a )?"([^"]+)"/i))) add({ type: "unit", who: "self", filter: { state: m[1] } });
    if ((m = t.match(/if your opponent'?s vanguard has "(twin|triple) drive"/i))) add({ type: "unit", who: "oppVc", filter: { driveMin: /triple/i.test(m[1]) ? 3 : 2 } });
    else if ((m = t.match(/if your vanguard has "(twin|triple) drive"/i))) add({ type: "unit", who: "vc", filter: { driveMin: /triple/i.test(m[1]) ? 3 : 2 } });
    if (/if any player has a locked card/i.test(t)) add({ type: "count", what: "anyLocked", op: "ge", n: 1 });
    if ((m = t.match(/[Ii]f your [Oo]rder [Zz]one only has ([A-Z][A-Za-z]+) cards/))) { add({ type: "count", what: "myOrderZone", op: "eq", n: 0, filter: { clanNot: m[1] } }); add({ type: "count", what: "myOrderZone", op: "ge", n: 1 }); }
    if (/if you have no rear-guards/i.test(t)) add({ type: "count", what: "myRC", op: "eq", n: 0 });
    if (/if your soul has another card with the same card name as this (?:card|unit)/i.test(t)) add({ type: "count", what: "mySoul", op: "ge", n: 1, filter: { sameNameSelf: true } });
    if ((m = t.match(/if (?:one of )?your units? (?:was|were) placed on \(RC\) from (?:your )?(soul|drop|hand|deck|bind zone) this turn/i))) add({ type: "placedFromThisTurn", from: m[1].toLowerCase().replace(" zone", "") });
    if (/if your and your opponent'?s vanguards have the same grade|if your vanguard and your opponent'?s vanguard have the same grade/i.test(t)) add({ type: "gradeVs", op: "eq" });
    // round 16: "if you have three or more <Ghost> on your (RC)", damage zone vs the opponent's, cards from (RC) into soul this turn
    if ((m = t.match(rx(`if you have ${N} or (more|less|fewer) <+([^>]+)>+(?: units?| rear-guards?)? on your \\(RC\\)`)))) add({ type: "count", what: "myRC", op: CMP(m[0]), n: toNum(m[1]), filter: { clan: m[m.length - 1].trim() } });
    else if ((m = t.match(rx(`if you have ${N} or (more|less|fewer) <+([^>]+)>+(?: units?)?$`)))) add({ type: "count", what: "myUnits", op: CMP(m[0]), n: toNum(m[1]), filter: { clan: m[m.length - 1].trim() } });
    if (/if your damage zone has the same number of cards as your opponent'?s(?: damage zone)? or more|if the number of cards in your damage zone is (?:equal to or more than|the same as or more than|greater than or equal to) (?:the number of cards in )?your opponent'?s/i.test(t)) add({ type: "countVs", what: "myDamage", vs: "oppDamage", op: "ge" });
    if ((m = t.match(rx(`if ${N} or more of your cards were put from \\(RC\\) into your soul this turn`)))) add({ type: "count", what: "myRCToSoulTurn", op: "ge", n: toNum(m[1]) });
    // round 14: Prison, markers, World, opponent's G zone, order zone races ("if your Order Zone has a Base / three or more Bases")
    if ((m = t.match(rx(`if ${N} or (more|less|fewer) of your opponent'?s cards are imprisoned in your prison`)))) add({ type: "count", what: "imprisoned", op: CMP(m[0]), n: toNum(m[1]) });
    else if (/if (?:any|one) of your opponent'?s cards (?:is|are) imprisoned in your prison|if your prison has (?:a|an opponent'?s) card/i.test(t)) add({ type: "count", what: "imprisoned", op: "ge", n: 1 });
    if ((m = t.match(rx(`if you have ${N} or (more|less|fewer) ([A-Za-z ]+?) markers? on your (\\(RC\\)|\\(VC\\)|circles|units)`)))) add({ type: "markers", name: m[m.length - 2].trim().replace(/s$/, "").toLowerCase(), where: /\(VC\)/i.test(m[m.length - 1]) ? "vc" : /\(RC\)/i.test(m[m.length - 1]) ? "rc" : "all", op: CMP(m[0]), n: toNum(m[1]) });
    if ((m = t.match(/^if it is ((?!your |the |an? |not )[A-Za-z' ]+?)$/i)) && !/(phase|turn|state|grade \d)$/i.test(m[1]) && !out.some((c) => c.type === "world")) add({ type: "world", text: m[1].trim() });
    if (/if your g zone has no cards/i.test(t)) add({ type: "count", what: "myGZone", op: "eq", n: 0 });
    else if (/if your g zone has (?:a|one or more) cards?/i.test(t)) add({ type: "count", what: "myGZone", op: "ge", n: 1 });
    if (/if your opponent'?s g zone has (?:a|one or more) cards?/i.test(t)) add({ type: "count", what: "oppGZone", op: "ge", n: 1 });
    else if (/if your opponent'?s g zone has no cards/i.test(t)) add({ type: "count", what: "oppGZone", op: "eq", n: 0 });
    if ((m = t.match(/if your order zone has "([^"]+)"/i))) add({ type: "count", what: "myOrderZone", op: "ge", n: 1, filter: { nameExact: m[1] } });
    if (/if your order zone does not have (?:a|any) cards? with the same card name as this (?:card|unit)/i.test(t)) add({ type: "count", what: "myOrderZone", op: "eq", n: 0, filter: { sameNameSelf: true } });
    if ((m = t.match(/[Ii]f your [Oo]rder [Zz]one has an? ((?:[A-Z][A-Za-z]+ )+[A-Z][A-Za-z]+)$/))) add({ type: "count", what: "myOrderZone", op: "ge", n: 1, filter: { clan: m[1] } }); // "a Sound System", "a Blue Storm Armada"
    if ((m = t.match(rx(`[Ii]f your [Oo]rder [Zz]one has (an?|${N}(?: or more)?) ([A-Z][A-Za-z]+)$`, ""))) && !/^(Set|Normal|Card|Order)/.test(m[m.length - 1]))
      add({ type: "count", what: "myOrderZone", op: "ge", n: /^an?$/i.test(m[1]) ? 1 : toNum(m[2] || m[1]), filter: { clan: m[m.length - 1].replace(/s$/, "") } });
    for (const [z, what] of COUNT_ZONES) {
      if ((m = t.match(rx(`if ${z} has ${N} or (more|less|fewer) (.*?)(cards?|units?)\\b`))) || (m = t.match(rx(`if the number of (.*?)cards? in ${z} is ${N} or (more|less|fewer)`)))) {
        const nIdx = m[0].startsWith("if the number") ? m.length - 2 : z.includes("(") ? 2 : 1;
        const filterText = m[0].startsWith("if the number") ? m[1] : m[m.length - 2];
        const cf = filt(filterText || "") || {};
        if (/^\s*with the same card name as this (card|unit)/i.test(t.slice(m.index + m[0].length))) cf.sameNameSelf = true; // "… one or less cards with the same card name as this card"
        add({ type: "count", what, op: CMP(m[0]), n: toNum(m[nIdx]), filter: Object.keys(cf).length ? cf : filt(filterText || "") });
        break;
      }
    }
    if (!out.length && (m = t.match(/if your (soul|drop|drop zone|hand|order zone|damage zone|bind zone) has an? (.*?)(card|unit|order)\b/i)))
      add({ type: "count", what: { soul: "mySoul", drop: "myDrop", "drop zone": "myDrop", hand: "myHand", "order zone": "myOrderZone", "damage zone": "myDamage", "bind zone": "myBind" }[m[1].toLowerCase()], op: "ge", n: 1, filter: filt(m[2] + m[3]) });
    if ((m = t.match(/if you have a (.*?)(card|unit) in your (soul|drop|hand)/i))) add({ type: "count", what: { soul: "mySoul", drop: "myDrop", hand: "myHand" }[m[3].toLowerCase()], op: "ge", n: 1, filter: filt(m[1]) });
    if ((m = t.match(/if you have an? (?:card|unit) named "([^"]+)" in your (soul|drop|hand|damage zone)/i)))
      add({ type: "count", what: { soul: "mySoul", drop: "myDrop", hand: "myHand", "damage zone": "myDamage" }[m[2].toLowerCase()], op: "ge", n: 1, filter: { nameExact: m[1] } });
    else if ((m = t.match(/if you have an? (?:card|unit) named "([^"]+)"/i))) add({ type: "count", what: "myUnits", op: "ge", n: 1, filter: { nameExact: m[1] } });
    if (!out.some((c) => c.type === "vcName" || c.type === "unit") && (m = t.match(/if you have an? (.*?)(vanguard|rear-guard|unit)\b(?! in your)((?: with an? (?:kai|aichi) icon)?)/i)) && !/named/i.test(m[1]))
      add(/vanguard/i.test(m[2]) ? { type: "unit", who: "vc", filter: filt(m[1] + m[3]) } : { type: "count", what: /rear-guard/i.test(m[2]) ? "myRC" : "myUnits", op: "ge", n: 1, filter: filt(m[1] + m[3]) });
    if ((m = t.match(/if this unit was placed from (?:your )?(hand|deck|drop|soul|ride deck)/i))) add({ type: "eventFrom", from: { "ride deck": "rideDeck" }[m[1].toLowerCase()] || m[1].toLowerCase() });
    if ((m = t.match(/if your (damage zone|soul|drop( zone)?|hand|order zone|bind zone) has no (face up |face down )?(.*?)cards?/i))) {
      const z = m[1].toLowerCase();
      add({ type: "count", what: z === "damage zone" ? (m[3] && /up/i.test(m[3]) ? "myDamageUp" : m[3] ? "myDamageDown" : "myDamage") : { soul: "mySoul", drop: "myDrop", "drop zone": "myDrop", hand: "myHand", "order zone": "myOrderZone", "bind zone": "myBind" }[z], op: "eq", n: 0, filter: filt(m[4] || "") });
    }
    if ((m = t.match(/if the number of (?:cards in )?your (damage zone|hand|soul|drop|rear-guards)(?: you have)? is (more|greater|less|fewer) than (?:the number of )?(?:cards in )?your opponent'?s/i))
      || (m = t.match(/if the number of (rear-guards) you have is (more|greater|less|fewer) than your opponent'?s/i))
      || (m = t.match(/if you have (more|fewer) (rear-guards) than your opponent/i))) {
      const word = /^(more|fewer)$/i.test(m[1]) ? m[2] : m[1], cmpw = /^(more|fewer)$/i.test(m[1]) ? m[1] : m[2];
      const k = { "damage zone": "Damage", hand: "Hand", soul: "Soul", drop: "Drop", "rear-guards": "RC" }[word.toLowerCase()];
      add({ type: "countVs", what: "my" + k, vs: "opp" + k, op: /more|greater/i.test(cmpw) ? "gt" : "lt" });
    }
    if (/if this unit is boosted/i.test(t)) add({ type: "boosted" });
    if (/during the battle (that )?this unit attacked/i.test(t)) add({ type: "inBattleAtt" });
    if (/during the battle (that )?this unit boosted/i.test(t)) add({ type: "inBattleBoost" });
    const zoneKey = (z) => ({ soul: "mySoul", drop: "myDrop", "drop zone": "myDrop", hand: "myHand", "order zone": "myOrderZone", "damage zone": "myDamage", "bind zone": "myBind" })[String(z).toLowerCase()];
    if (!out.some((c) => c.type === "count") && ((m = t.match(/if (?:there is|you have) an? (?:card named )?"([^"]+)" in your (soul|drop zone|drop|hand|order zone|damage zone|bind zone)/i))
      || (m = t.match(/if there is a card named "([^"]+)" in your (soul|drop zone|drop|hand|order zone|damage zone|bind zone)/i))))
      add({ type: "count", what: zoneKey(m[2]), op: "ge", n: 1, filter: { nameExact: m[1] } });
    if (!out.some((c) => c.type === "count") && (m = t.match(/if your (soul|drop zone|drop|hand|order zone|damage zone|bind zone) has (an?|two|three|four|five|\d+)(?: or more)? "([^"]+)"/i)))
      add({ type: "count", what: zoneKey(m[1]), op: "ge", n: toNum(m[2]), filter: { nameExact: m[3] } });
    if (!out.some((c) => c.type === "count") && (m = t.match(rx(`if the number of (.*?) in your (soul|drop zone|drop|hand|order zone|damage zone|bind zone) is ${N} or (more|greater|less|fewer)`))))
      add({ type: "count", what: zoneKey(m[2]), op: CMP(m[0]), n: toNum(m[3]), filter: filt(m[1]) });
    if ((m = t.match(/if you have another unit with "([^"]+)" in its card name/i))) add({ type: "count", what: "myUnits", op: "ge", n: 1, filter: { name: m[1], other: true } });
    if ((m = t.match(/if you have no (face up |face down )?(.*?)cards? in your (damage zone|soul|drop|hand|bind zone)/i)))
      add({ type: "count", what: /damage/i.test(m[3]) ? (m[1] && /up/i.test(m[1]) ? "myDamageUp" : m[1] ? "myDamageDown" : "myDamage") : zoneKey(m[3]), op: "eq", n: 0, filter: filt(m[2] || "") });
    if ((m = t.match(/if you have a heart card (?:with "([^"]+)" in its card name|named "([^"]+)"|(.*?))(?:,|$)/i))) add({ type: "heart", filter: m[1] ? { name: m[1] } : m[2] ? { nameExact: m[2] } : filt(m[3] || "") || {} });
    if (/persona rode/i.test(t)) add({ type: "persona" });
    if ((m = t.match(/played an? (.*?)order this turn/i))) add({ type: "playedOrder", ...(m[1].trim() && !/^(normal|set|blitz) $/i.test(m[1]) ? { filter: { clan: m[1].trim() } } : {}) }); // "an Ultimate Skill order"
    if (/if this unit was placed on \(VC\)/i.test(t)) add({ type: "onVC" });
    if ((m = t.match(/if your vanguard was placed by the <([^>]+)> ability this turn/i))) add({ type: "vcPlacedByKw", kw: m[1] });
    if ((m = t.match(rx(`if you have ${N} or more(?=,|$)`)))) add({ type: "count", what: "myRC", op: "ge", n: toNum(m[1]) }); // "If you have three or more rear-guards, …, if you have four or more, …"
    if ((m = t.match(/if it was (?:rode|ridden) upon by (?:an? )?(.+?)(?=,|$)/i))) add({ type: "eventSubject", filter: filt(m[1]) || {} }); // "If it was rode upon by a grade 3 or greater card with "X""
    if (/(?:if )?you did not \[?counter-charge\]? this turn/i.test(t)) add({ type: "ccThisTurn", not: true });
    if ((m = t.match(/if this unit was placed by (?:the |an? )?abilit(?:y|ies) of (.+?)(?=,|$)/i))) add({ type: "placedBy", filter: filt(m[1]) || {} });
    if (/^if you (?:revealed|called|discarded|retired|drew|bound) an? card$/i.test(t.trim())) add({ type: "lastDid" }); // as one half of "if A, or B"
    if ((m = t.match(/if your (.*?)cards? (was|were) put into (?:your |the )?order zone this turn/i))) add({ type: "ozPutThisTurn", ...(m[1].trim() ? { filter: { clan: m[1].trim() } } : {}) });
    if (/your card was not put in(?:to)? your order zone by a card'?s ability this turn/i.test(t)) add({ type: "ozPutThisTurn", byAbility: true, not: true });
    if (!out.some((c) => c.type === "vcName") && (m = t.match(/your vanguard is .*?with "([^"]+)" in its card name/i))) add({ type: "vcName", text: m[1] });
    if (/if you went second/i.test(t)) add({ type: "wentSecond" });
    if (/other than during (?:the |your )?battle phase/i.test(t)) add({ type: "battlePhase", not: true });
    if (/if you went first/i.test(t)) add({ type: "wentFirst" });
    if (/if your vanguard is in legion|\[legion\]/i.test(t)) add({ type: "legion" });
    if (/overdress\]? state|if this unit is in overdress/i.test(t)) add({ type: "dressed" });
    if ((m = t.match(/if it is the (second|third|fourth|fifth|\d+)(st|nd|rd|th)? battle of (that|the) turn( or (more|later))?/i)))
      add({ type: "count", what: "battleNo", op: m[4] ? "ge" : "eq", n: { second: 2, third: 3, fourth: 4, fifth: 5 }[m[1].toLowerCase()] || +m[1] });
    if ((m = t.match(/if you are in "([^"]+)"/i))) add({ type: "world", text: m[1] });
    if ((m = t.match(/if this unit is in the \[([^\]]+)\] state|if this unit is (engorged|successful|in harmony|hollowed)/i))) add({ type: "unit", who: "self", filter: { state: (m[1] || m[2]).replace(/^in /, "") } });
    if ((m = t.match(/if (this unit'?s|your vanguard'?s) \[power\] is (\d+) or (greater|more)/i))) add({ type: "power", who: /vanguard/i.test(m[1]) ? "vc" : "self", op: "ge", n: +m[2] });
    if (/if you have (another unit|a unit) in the same column/i.test(t)) add({ type: "count", what: "myColumn", op: "ge", n: 1 });
    if (/if this unit is in the front row/i.test(t)) add({ type: "selfFront" });
    if (/if this unit is in the back row/i.test(t)) add({ type: "selfBack" });
    if ((m = t.match(rx(`if your order zone has ${N} or more`)))) add({ type: "orderZone", n: toNum(m[1]) });
    // round 1 (official card list): frequent condition wordings
    if ((m = t.match(/if you have (?:an?|the) ((?:"[^"]+"(?:,? (?:or|and) )?)+) on your (?:\(VC\)(?: or \(RC\))?|\(RC\)|field|circles?)/i)))
      add({ type: "count", what: /^\(RC\)$/i.test(t.match(/on your (\([A-Z]+\))/i)?.[1] || "") && !/\(VC\)/i.test(m[0]) ? "myRC" : "myUnits", op: "ge", n: 1, filter: { names: [...m[1].matchAll(/"([^"]+)"/g)].map((x) => x[1]) } });
    if ((m = t.match(/if you have another unit named "([^"]+)" on your \(RC\)/i))) add({ type: "count", what: "myRC", op: "ge", n: 1, filter: { nameExact: m[1], other: true } });
    if (/if this unit is on \(VC\)/i.test(t)) add({ type: "onVC" });
    else if (/if this unit is on \(RC\)/i.test(t)) add({ type: "onRC" });
    if ((m = t.match(/if the number of (?:cards in )?your (damage zone|hand|soul|drop|rear-guards) is (more|greater|less|fewer) than or equal to (?:the number of )?(?:cards in )?your opponent'?s/i)))
      add({ type: "countVs", what: "my" + { "damage zone": "Damage", hand: "Hand", soul: "Soul", drop: "Drop", "rear-guards": "RC" }[m[1].toLowerCase()], vs: "opp" + { "damage zone": "Damage", hand: "Hand", soul: "Soul", drop: "Drop", "rear-guards": "RC" }[m[1].toLowerCase()], op: /more|greater/i.test(m[2]) ? "ge" : "le" });
    if (/if your opponent has no rear-guards/i.test(t)) add({ type: "count", what: "oppRC", op: "eq", n: 0 });
    if ((m = t.match(/if your vanguard'?s grade is (less|lower|greater|higher) than (?:or equal to )?your opponent'?s vanguard'?s grade/i)))
      add({ type: "gradeVs", op: /less|lower/i.test(m[1]) ? (/or equal/i.test(m[0]) ? "le" : "lt") : (/or equal/i.test(m[0]) ? "ge" : "gt") });
    if ((m = t.match(/[Ii]f your [Ww]orld is ([A-Z][A-Za-z ]+?)(?: or ([A-Z][A-Za-z ]+?))?(?=,|\.|$)/))) add({ type: "world", text: [m[1], m[2]].filter(Boolean).map((w) => w.replace(/\s+instead$/i, "")).join("|") });
    // round 3 conditions
    if ((m = t.match(/if you have an? "([^"]+)" crest/i))) add({ type: "count", what: "myCrest", op: "ge", n: 1, filter: { nameExact: m[1] } });
    if ((m = t.match(/if you have an? face up card (?:named "([^"]+)"|with "([^"]+)" in its card name) in your damage zone/i))) add({ type: "count", what: "myDamageUp", op: "ge", n: 1, filter: m[1] ? { nameExact: m[1] } : { name: m[2] } });
    if (/if your opponent'?s front row has no rear-guards/i.test(t)) add({ type: "count", what: "oppFrontRC", op: "eq", n: 0 });
    if ((m = t.match(/if it is the first battle of (?:that|this|the) turn/i))) add({ type: "count", what: "battleNo", op: "eq", n: 1 });
    if (!out.some((c) => c.what === "battleNo") && (m = t.match(/if it is the (second|third|fourth|fifth|\d+)(?:st|nd|rd|th)? battle of this turn( or (more|later))?/i)))
      add({ type: "count", what: "battleNo", op: m[2] ? "ge" : "eq", n: { second: 2, third: 3, fourth: 4, fifth: 5 }[m[1].toLowerCase()] || +m[1] });
    if ((m = t.match(/if the number of (?:cards in )?your (damage zone|hand|soul|drop|rear-guards) is equal to or (more|greater|less|fewer) than (?:the number of )?(?:cards in )?your opponent'?s/i)))
      add({ type: "countVs", what: "my" + { "damage zone": "Damage", hand: "Hand", soul: "Soul", drop: "Drop", "rear-guards": "RC" }[m[1].toLowerCase()], vs: "opp" + { "damage zone": "Damage", hand: "Hand", soul: "Soul", drop: "Drop", "rear-guards": "RC" }[m[1].toLowerCase()], op: /more|greater/i.test(m[2]) ? "ge" : "le" });
    if (/if you have another unit with the same card name as this unit/i.test(t)) add({ type: "count", what: "myUnits", op: "ge", n: 1, filter: { sameNameSelf: true, other: true } });
    if (/if your opponent has an? locked card/i.test(t)) add({ type: "count", what: "oppLocked", op: "ge", n: 1 });
    if ((m = t.match(rx(`if you have ${N} or (more|less|fewer) locked cards`)))) add({ type: "count", what: "myLocked", op: CMP(m[0]), n: toNum(m[1]) });
    if ((m = t.match(rx(`if you have ${N} rear-guards$`)))) add({ type: "count", what: "myRC", op: "ge", n: toNum(m[1]) });
    if ((m = t.match(/if "([^"]+)" is in your (soul|drop|hand|damage zone|bind zone|order zone)/i))) add({ type: "count", what: zoneKey(m[2]), op: "ge", n: 1, filter: { nameExact: m[1] } });
    if (/if it is your battle phase/i.test(t)) add({ type: "battlePhase" });
    if (/if this unit is (?:at )?\[rest\]/i.test(t)) add({ type: "unit", who: "self", filter: { restState: "rest" } });
    // AutoMOD / Song
    if ((m = t.match(rx(`if you have ${N} or (more|less|fewer) automod gauges?`)))) add({ type: "count", what: "myAutoMOD", op: CMP(m[0]), n: toNum(m[1]) });
    if (/if your vanguard sung an? song this turn|if you sung an? song this turn/i.test(t)) add({ type: "sungThisTurn" });
    if (/if you did not operate an? product this turn/i.test(t)) add({ type: "operatedThisTurn", not: true });
    else if (/if you (?:operate|operated) an? product this turn/i.test(t)) add({ type: "operatedThisTurn" });
    if ((m = t.match(rx(`if you have ${N} or more face down cards in your order zone`)))) add({ type: "count", what: "myOrderZoneDown", op: "ge", n: toNum(m[1]) });
    if (/if your order zone has an? face up song/i.test(t)) add({ type: "count", what: "myOrderZoneUp", op: "ge", n: 1 });
    // Arms on your vanguard: "if your (VC) has two or more Arms", "if you have two or more Arms on your (VC)", "if your vanguard is Armed (with two or more cards)"
    if ((m = t.match(rx(`if (?:your \\(VC\\) has|you have) ${N} or more arms(?: on your \\(VC\\))?`))) || (m = t.match(rx(`if (?:your vanguard|this unit) is armed with ${N} or more cards`))))
      add({ type: "count", what: "myArms", op: "ge", n: toNum(m[1]) });
    else if (/if your \(VC\) has an arms|if your vanguard is armed(?! with)/i.test(t)) add({ type: "count", what: "myArms", op: "ge", n: 1 });
    // markers
    if ((m = t.match(/if (?:this unit is on an? \(RC\) with an?|this unit'?s circle has an?|there is an?) ([A-Za-z ]+?) marker(?: on this unit'?s circle)?(?=,|$)/i)))
      add({ type: "markers", name: m[1].trim(), where: "self", op: "ge", n: 1 });
    else if ((m = t.match(/if there is an? ([A-Za-z ]+?) marker on your \(VC\)/i))) add({ type: "markers", name: m[1].trim(), where: "vc", op: "ge", n: 1 });
    else if ((m = t.match(rx(`if (?:you have|your (\\(VC\\)|\\(RC\\)) (?:has|have)) ${N} or (more|less|fewer) ([A-Za-z ]+?) markers?(?: on your circles)?(?=,|$)`))))
      add({ type: "markers", name: m[4].trim(), where: m[1] ? (/VC/.test(m[1]) ? "vc" : "rc") : "all", op: CMP(m[0]), n: toNum(m[2]) });
    else if ((m = t.match(rx(`if there are ${N} or more markers`)))) add({ type: "markers", name: "", where: "all", op: "ge", n: toNum(m[1]) });
    else if (/if there is a marker on this unit'?s circle/i.test(t)) add({ type: "markers", name: "", where: "self", op: "ge", n: 1 });
    if (/if this unit is (?:at )?\[stand\]/i.test(t)) add({ type: "unit", who: "self", filter: { restState: "stand" } });
    // "if this unit was placed by riding from "X" this turn", "if your vanguard was placed this turn by riding from a grade 3"
    if ((m = t.match(/if (?:this unit|your vanguard) was placed (?:this turn )?by riding from (?:a |an )?(.+?)(?: this turn)?(?=,|$)/i)))
      add({ type: "rodeFrom", filter: /^"[^"]+"$/.test(m[1].trim()) ? { nameExact: m[1].trim().replace(/"/g, "") } : filt(m[1]) || {} });
    if (/if it is your main phase/i.test(t)) add({ type: "mainPhase" });
    if (!out.some((c) => c.type === "count") && (m = t.match(/if you have an? (?:card|unit) with "([^"]+)" in its card name in your (soul|drop zone|drop|hand|damage zone|bind zone|order zone)/i)))
      add({ type: "count", what: zoneKey(m[2]), op: "ge", n: 1, filter: { name: m[1] } });
    if ((m = t.match(rx(`if the number of other (.*?)rear-guards you have is ${N} or (more|less|fewer)`)))) add({ type: "count", what: "myRC", op: CMP(m[0]), n: toNum(m[2]), filter: { ...(filt(m[1]) || {}), other: true } });
    if ((m = t.match(rx(`if you have ${N} or (more|less|fewer) cards in (?:your )?hand`)))) add({ type: "count", what: "myHand", op: CMP(m[0]), n: toNum(m[1]) });
    // round 3: "if you have four or more cards in your damage zone", "if the number of cards in your soul with "X" in its card name is three or more"
    if (!out.some((c) => c.type === "count") && (m = t.match(rx(`if you have ${N} or (more|less|fewer) (.*?)cards? in your (soul|drop zone|drop|damage zone|bind zone|order zone)`))))
      add({ type: "count", what: zoneKey(m[4]), op: CMP(m[0]), n: toNum(m[1]), filter: filt(m[3] || "") });
    if (!out.some((c) => c.type === "count") && (m = t.match(rx(`if the number of (.*?)cards? in your (soul|drop zone|drop|hand|order zone|damage zone|bind zone)( with "[^"]+" in (?:its|their) card names?)? is ${N} or (more|greater|less|fewer)`))))
      add({ type: "count", what: zoneKey(m[2]), op: CMP(m[0]), n: toNum(m[4]), filter: filt((m[1] || "") + (m[3] || "")) });
    if ((m = t.match(rx(`if the number of your (other )?(.*?)rear-guards is ${N} or (more|less|fewer)`)))) add({ type: "count", what: "myRC", op: CMP(m[0]), n: toNum(m[3]), filter: { ...(filt(m[2]) || {}), ...(m[1] ? { other: true } : {}) } });
    return { conds: out, read };
  }

  // several zones at once: "hand or drop", "hand, soul, or drop", "hand and drop zone" → "hand|soul|drop" (the engine picks from all of them)
  const ZL = "(?:hand|soul|drop(?: zone)?|bind zone)(?:,? (?:or |and )?(?:your )?(?:hand|soul|drop(?: zone)?|bind zone))+";
  const zonesOf = (s) => [...new Set(String(s).toLowerCase().match(/hand|soul|drop|bind/g) || [])].map((z) => (z === "bind" ? "bind" : z)).join("|");

  // ---------- costs ("[COST][Counter-Blast 1 & discard a card from your hand]") ----------
  // old wordings "Choose X from your Y, and bind it" / "Choose one of your other rear-guards, and lock it" rewritten into wordings costsIn reads
  function rewriteCost(p) {
    const Q = "(a|an|one|two|three|four|five|\d+)";
    const parts = p.split(/,\s*(?:and\s+)?(?=choose )/i);
    if (parts.length > 1) return parts.map((x) => rewriteCost(x) || x).join(" & ");
    let m, q = p.replace(/^choose another of your /i, "choose one of your other ").replace(/,\s*turn (it|them) face up$/i, ", and turn $1 face up").replace(/,\s*(discard|retire) (it|them)$/i, ", and $1 $2");
    if ((m = q.match(new RegExp("^choose " + Q + " ([^,]+?) from (?:your )?(hand|soul|drop|damage zone|bind zone)(?: zone)?,?(?: and)? (bind (?:it|them)(?: face (?:up|down))?|remove (?:it|them)|put (?:it|them) into (?:your )?(?:soul|drop)|put (?:it|them) on the (?:top|bottom) of (?:your |the )?deck|reveal (?:it|them)(?: to your opponent)?,? and put (?:it|them) on the (?:top|bottom) of (?:your |the )?deck)$", "i")))) {
      const [, n, what, zone, act] = m, z = zone.toLowerCase() === "drop" ? "drop" : zone.toLowerCase();
      if (/^bind/i.test(act)) return "bind " + n + " " + what + " from your " + z + (/face (up|down)/i.exec(act) ? " " + /face (up|down)/i.exec(act)[0] : "");
      if (/^remove/i.test(act)) return "remove " + n + " " + what + " from your " + z;
      if (/^reveal/i.test(act)) return "reveal " + n + " " + what + " from your hand, and put it on the " + (/bottom/i.test(act) ? "bottom" : "top") + " of your deck";
      if (/deck$/i.test(act)) return "put " + n + " " + what + " from your " + z + " on the " + (/bottom/i.test(act) ? "bottom" : "top") + " of your deck";
      return "put " + n + " " + what + " from your " + z + " into your " + (/soul/i.test(act) ? "soul" : "drop");
    }
    if ((m = q.match(new RegExp("^choose " + Q + " of your (other )?([^,]*?)rear-guards?,? and lock (?:it|them)$", "i")))) return "lock " + (/^(a|an|one)$/i.test(m[1]) ? "one of your" : m[1]) + " " + (m[2] || "") + (m[3] || "") + "rear-guards";
    return q !== p ? q : null;
  }
  function costsIn(s) {
    const out = [], unread = [];
    for (const part of s.split(/\s*&\s*/)) {
      const p = part.trim().replace(/^\[|\]$/g, "");
      if (!p) continue;
      let m;
      // "Counter-Blast 1-card with "Eradicator" in its card name": only those cards may be paid
      const paidWith = (q) => { const k = q.match(/[-‐–]\s*cards? with "([^"]+)" in (?:its|their) card names?/i) || q.match(/[-‐–]\s*"([^"]+)"/); return k ? { filter: { name: k[1] } } : {}; };
      if ((m = p.match(/^counter-blast (\d+)/i))) out.push({ type: "CB", n: +m[1], ...paidWith(p) });
      else if ((m = p.match(/^soul-blast (\d+)/i))) out.push({ type: "SB", n: +m[1], ...paidWith(p) });
      else if ((m = p.match(/^energy-blast (\d+)/i))) out.push({ type: "EB", n: +m[1] });
      else if ((m = p.match(rx(`^(?:choose ${N} (.*?)(?:cards? )?from your hand,? and )?discard (them|it|${N} (.*?)cards? from (your )?hand|this card)`)))) {
        if (/this card/i.test(m[3])) out.push({ type: "move", from: "self", to: "drop" });
        else out.push({ type: "discard", n: toNum(m[1] || m[4]), filter: filt((m[2] || "") + " " + (m[5] || "")) });
      } else if (/^put this unit into (your )?soul/i.test(p)) out.push({ type: "selfToSoul" });
      else if (/^retire this unit/i.test(p)) out.push({ type: "retireSelf" });
      else if (/^\[?rest\]? this unit/i.test(p)) out.push({ type: "restSelf" });
      else if ((m = p.match(rx(`^retire ${N} (of your )?(other )?(.*?)rear-guards?`)))) out.push({ type: "retireRC", n: toNum(m[1]) });
      else if ((m = p.match(rx(`^choose (${N}) (.*?)cards? from your hand,? and reveal (it|them)`)))) out.push({ type: "move", from: "hand", to: "hand", n: toNum(m[1]), reveal: true, filter: filt(m[3]) });
      else if ((m = p.match(rx(`^choose (${N}) (.*?)cards? from your hand,? and put (it|them) into (your )?soul`)))) out.push({ type: "move", from: "hand", to: "soul", n: toNum(m[1]), filter: filt(m[3]) });
      else if ((m = p.match(rx(`^choose (${N}) face down (.*?) (?:from|in) your g zone,? and turn (?:it|them) face up`)))) out.push({ type: "gFaceUp", n: toNum(m[1]), filter: filt(m[3].replace(/^cards?\b/i, "")) });
      else if ((m = p.match(rx(`^turn (${N}) (.*?)cards? (?:from|in) (?:your )?g zone (?:with .*? )?face up`)))) out.push({ type: "gFaceUp", n: toNum(m[1]), filter: filt(m[3] || "") });
      else if ((m = p.match(rx(`^choose (${N}) of your (other )?(.*?)rear-guards?,? and retire (it|them)`)))) out.push({ type: "retireRC", n: toNum(m[1]) });
      else if (/^\[?rest\]? this (unit|card)/i.test(p)) out.push({ type: "restSelf" });
      else if ((m = p.match(rx(`^\\[?rest\\]? (${N}) (?:of your )?(other )?(.*?)rear-guards?((?: with (?:"[^"]+"(?:,? or )?)+ in (?:its|their) card names?)?)$`)))) out.push({ type: "restRC", n: toNum(m[1]), filter: { ...(filt((m[m.length - 2] || "") + " " + (m[m.length - 1] || "")) || {}), ...(m[m.length - 2] ? { other: true } : {}) } });
      else if ((m = p.match(/^(counter|soul)-blast$/i))) out.push({ type: m[1].toLowerCase() === "counter" ? "CB" : "SB", n: 1 });
      else if (/^\[?rest\]?$/i.test(p)) out.push({ type: "restSelf" }); // "[COST][Rest]": rest this unit
      // round 8: costs from several zones: "remove a [Heal] from hand or drop", "put a card with "X" from your hand or soul into your drop"
      else if ((m = p.match(rx(`^(remove|bind|put) (?:${N} )?(.+?) from (?:your )?(${ZL})(?: into (?:your )?(drop|soul)| on the (top|bottom) of (?:your |the )?deck)?$`)))) {
        const to = /^remove/i.test(m[1]) ? "removed" : /^bind/i.test(m[1]) ? "bind" : m[5] ? m[5].toLowerCase() : m[6] ? (m[6].toLowerCase() === "top" ? "deckTop" : "deckBottom") : "drop";
        out.push({ type: "move", from: zonesOf(m[4]), to, n: m[2] ? toNum(m[2]) : 1, filter: filt(m[3].replace(/^(a|an)\s+/i, "")) || {} });
      }
      // round 21: ride deck returns, deck bottom, G zone, rear-guards, lock, reveal
      else if ((m = p.match(rx(`^put (?:a total of )?(${N}|an?) (.*?)cards? (?:that (?:were|was) in the ride deck )?from (soul or drop|drop or soul|soul|drop)(?: zone)?(?: that (?:were|was) in the ride deck)? into (?:the |your )?ride deck(?: face up)?$`)))) {
        const k = p.match(/^put (?:a total of )?(\w+)/i)[1];
        out.push({ type: "move", from: /soul or drop|drop or soul/i.test(m[m.length - 1]) ? "soul|drop" : m[m.length - 1].toLowerCase(), to: "rideDeck", n: /^an?$/i.test(k) ? 1 : toNum(k), filter: { ...(filt(m[m.length - 2] || "") || {}), wasRideDeck: true } });
      }
      else if ((m = p.match(rx(`^put (${N}|an?) (.+?) from (?:your )?(drop|soul|hand)(?: zone)? on the (top|bottom) of (?:your |the )?deck$`)))) {
        const what = m[m.length - 3].replace(/^(cards?)\s*/i, ""), k = p.match(/^put (\w+)/i)[1];
        const f = /^"[^"]+"$/.test(what) ? { nameExact: what.replace(/"/g, "") } : filt(what) || {};
        if (/other than \[heal\] trigger and \[over\] trigger/i.test(what)) { delete f.trig; f.notTrig = ["heal", "over"]; }
        out.push({ type: "move", from: m[m.length - 2].toLowerCase(), to: m[m.length - 1].toLowerCase() === "top" ? "deckTop" : "deckBottom", n: /^an?$/i.test(k) ? 1 : toNum(k), filter: f });
      }
      else if ((m = p.match(/^turn (?:an?|one) (\[G Guardian\]|\[Stride\]|card with the same card name as this (?:unit|card)|.+?) from (?:your )?g zone face up$/i))) out.push({ type: "gFaceUp", n: 1, filter: /guardian/i.test(m[1]) ? { gKind: "guardian" } : /\[stride\]/i.test(m[1]) ? { gKind: "stride" } : /same card name/i.test(m[1]) ? { sameNameSelf: true } : filt(m[1]) || {} });
      else if ((m = p.match(rx(`^put (${N}|an?|another) (other )?rear-guards? in the same column as this unit into (?:your )?soul$`)))) out.push({ type: "move", from: "myColumnRC", to: "soul", n: /^(an?|another)$/i.test(p.match(/^put (\w+)/i)[1]) ? 1 : toNum(p.match(/^put (\w+)/i)[1]) });
      else if ((m = p.match(rx(`^put (${N}|an?) (other )?rear-guards? on the (top|bottom) of (?:the |your )?deck$`)))) out.push({ type: "move", from: "myRC", to: /top/i.test(p) ? "deckTop" : "deckBottom", n: /^an?$/i.test(p.match(/^put (\w+)/i)[1]) ? 1 : toNum(p.match(/^put (\w+)/i)[1]), filter: /other/i.test(p) ? { other: true } : {} });
      else if ((m = p.match(/^put an? "([^"]+)" from your \(RC\) into (?:your )?soul$/i))) out.push({ type: "move", from: "myRC", to: "soul", n: 1, filter: { nameExact: m[1] } });
      else if ((m = p.match(rx(`^lock (${N}|an?|one of your) (?:of your )?(.*?)rear-guards?$`)))) { const k = p.match(/^lock (\w+)/i)[1]; out.push({ type: "lockRC", n: /^(an?|one)$/i.test(k) ? 1 : toNum(k), filter: filt(m[m.length - 1] || "") || {} }); }
      else if (/^reveal this card$/i.test(p)) out.push({ type: "reveal", from: "self", n: 1 });
      else if ((m = p.match(rx(`^discard the top ${N} cards? of (?:the|your) deck$`)))) out.push({ type: "move", from: "deckTop", n: toNum(m[1]), to: "drop" }); // "[COST][discard the top three cards of the deck]"
      else if ((m = p.match(rx(`^discard ${N} plant gauges?$`)))) out.push({ type: "discardPlant", n: toNum(m[1]) }); // Plant gauge (Estacion)
      else if ((m = p.match(rx(`^put ${N} or more,? up to ${N} other rear-guards face up as this unit'?s plant gauges?$`)))) out.push({ type: "rcToPlant", n: toNum(m[1]), min: toNum(m[1]), max: toNum(m[2]) });
      else if ((m = p.match(/^reveal (?:an?|one) (.+?) from (?:your )?hand$/i))) out.push({ type: "move", from: "hand", to: "hand", n: 1, reveal: true, filter: filt(m[1]) || {} });
      else if ((m = p.match(rx(`^put (${N}|an?) (.+?) from (?:your )?(hand|soul|drop)(?: zone)? into (?:your )?(drop|soul)$`)))) { const k = p.match(/^put (\w+)/i)[1]; out.push({ type: "move", from: m[m.length - 2].toLowerCase(), to: m[m.length - 1].toLowerCase(), n: /^an?$/i.test(k) ? 1 : toNum(k), filter: filt(m[m.length - 3].replace(/^cards?\s*/i, "")) || {} }); }
      else if (/^put this (?:\[stand\] )?(?:card|unit) into (?:your )?soul$/i.test(p)) out.push({ type: "selfToSoul" });
      // round 13: one zone: "bind a "Deepening Night, Tamayura" from soul", "Bind two cards with "Stealth" in their card names from soul"
      else if ((m = p.match(rx(`^(bind|remove) (?:(${N}) |an? )?(.+?) from (?:your )?(hand|soul|drop(?: zone)?|damage zone|bind zone)(?: face (?:down|up))?$`)))) {
        const zw = m[m.length - 1], whatRaw = m[m.length - 2]; // the number pattern has its own group, so count from the end
        const zone = { hand: "hand", soul: "soul", drop: "drop", "drop zone": "drop", "damage zone": "damage", "bind zone": "bind" }[zw.toLowerCase()];
        const what = whatRaw.replace(/^(cards?|units?)\s*/i, "");
        out.push({ type: "move", from: zone, to: /^bind/i.test(m[1]) ? "bind" : "removed", n: m[2] ? toNum(m[2]) : 1, filter: (/^"[^"]+"$/.test(what) ? { nameExact: what.replace(/"/g, "") } : filt(whatRaw)) || {} });
      }
      // round 7: discards and moves from hand written other ways
      else if ((m = p.match(rx(`^discard (?:${N} )?(.+?) from (?:your )?hand$`))) && !/this card/i.test(p))
        out.push({ type: "discard", n: m[1] ? toNum(m[1]) : 1, filter: filt(m[2].replace(/^(a|an)\s+/i, "")) || {} });
      else if ((m = p.match(rx(`^choose (?:${N} )?(.+?) from your hand[.,]? and discard (?:it|them)$`))))
        out.push({ type: "discard", n: m[1] ? toNum(m[1]) : 1, filter: filt(m[2].replace(/^(a|an)\s+/i, "")) || {} });
      else if ((m = p.match(rx(`^(?:choose (?:${N} )?(.+?) from your hand,? and put (?:it|them)|put (?:${N} )?(.+?) from (?:your )?hand) (?:on the (top|bottom) of (?:your |the )?deck|into (?:your )?(damage zone|soul|drop))$`)))) {
        const to = m[5] ? (m[5].toLowerCase() === "top" ? "deckTop" : "deckBottom") : /damage/i.test(m[6]) ? "damageUp" : m[6].toLowerCase();
        out.push({ type: "move", from: "hand", to, n: toNum(m[1] || m[3] || "1"), filter: filt((m[2] || m[4] || "").replace(/^(a|an)\s+/i, "")) || {} });
      }
      else if ((m = p.match(rx(`^reveal (?:${N} )?(.+?) from your hand,? and put (?:it|them) on the (top|bottom) of (?:your |the )?deck$`))))
        out.push({ type: "move", from: "hand", to: m[3].toLowerCase() === "top" ? "deckTop" : "deckBottom", n: m[1] ? toNum(m[1]) : 1, reveal: true, filter: filt(m[2].replace(/^(a|an)\s+/i, "")) || {} });
      else if ((m = p.match(rx(`^call (?:${N} )?(.+?) from (?:your )?hand to \\(RC\\)$`)))) out.push({ type: "move", from: "hand", to: "RC", n: m[1] ? toNum(m[1]) : 1, filter: filt(m[2].replace(/^(a|an)\s+/i, "")) || {} });
      // "choose one or more cards from hand with the sum of their grades being 3 or greater, and discard them"
      else if ((m = p.match(/^choose one or more cards from (?:your )?hand with the sum of their grades being (\d+) or greater,? and discard them/i)) || (m = p.match(/^choose one or more cards with the sum of their grades being (\d+) or greater from your hand,? and discard them/i)))
        out.push({ type: "discardGrades", n: +m[1] });
      else if ((m = p.match(rx(`^reveal (${N} |a |an )?(.+?) from (?:your |the )?ride deck$`)))) out.push({ type: "reveal", from: "rideDeck", n: m[1] && /\d|two|three|four|five/i.test(m[1]) ? toNum(m[1].trim()) : 1, filter: filt(m[m.length - 1] || "") || {} });
      else if ((m = p.match(/^pay (a|an|one|two|three|\d+) gauges?$/i))) out.push({ type: "payGauge", n: toNum(m[1]) });
      else if ((m = p.match(rx(`^reveal (${N} |a |an )?(.*?cards?(?: with (?:"[^"]+"(?:,? or )?)+ in (?:its|their) card names?)?) from (?:your )?hand`)))) out.push({ type: "move", from: "hand", to: "hand", n: m[1] && /\d|two|three|four|five/i.test(m[1]) ? toNum(m[1].trim()) : 1, reveal: true, filter: filt(m[m.length - 1] || "") });
      // "choose one of your (other) rear-guards (with "X" in its card name), and put it into your soul / retire it / [Rest] it"
      else if ((m = p.match(rx(`^choose ${N} of your (other )?(.*?)rear-guards?(?: (?:with|named) [^,]*)?,? and (put (?:it|them) into (?:your )?soul|retire (?:it|them)|put (?:it|them) on the bottom of (?:your |the )?deck|return (?:it|them) to (?:your )?hand|\\[rest\\] (?:it|them))`)))) {
        const f = filt(p.replace(/,? and .*$/i, "").replace(/^choose \S+ of your /i, "")) || {};
        if (m[2]) f.other = true;
        const to = /soul/i.test(m[4]) ? "soul" : /retire/i.test(m[4]) ? "drop" : /bottom/i.test(m[4]) ? "deckBottom" : /hand/i.test(m[4]) ? "hand" : "rest";
        out.push(to === "drop" ? { type: "retireRC", n: toNum(m[1]), filter: f } : to === "rest" ? { type: "restRC", n: toNum(m[1]), filter: f } : { type: "move", from: "myRC", to, n: toNum(m[1]), filter: f });
      }
      else if ((m = p.match(rx(`^retire (?:${N} |an?)?(other|another) (.*?)rear-guards?`)))) out.push({ type: "retireRC", n: m[1] ? toNum(m[1]) : 1, filter: { ...(filt(m[3] || "") || {}), other: true } });
      else if ((m = p.match(rx(`^(?:choose ${N} (.*?)cards? from your damage zone,? and put (?:it|them)|put ${N} (.*?)cards? from your damage zone) on the (top|bottom) of (?:your|the) deck`))))
        out.push({ type: "move", from: "damage", to: m[5].toLowerCase() === "top" ? "deckTop" : "deckBottom", n: toNum(m[1] || m[3]), filter: filt(m[2] || m[4] || "") });
      else if ((m = p.match(rx(`^bind ${N} (.*?)cards? from your (drop|soul|hand|damage zone)`)))) out.push({ type: "move", from: { drop: "drop", soul: "soul", hand: "hand", "damage zone": "damage" }[m[3].toLowerCase()], to: "bind", n: toNum(m[1]), filter: filt(m[2] || "") });
      else if ((m = p.match(rx(`^put (?:the top )?${N} cards? from the top of your deck into (?:your )?(drop|soul|damage zone)`)))) out.push({ type: "move", from: "deckTop", to: /soul/i.test(m[2]) ? "soul" : /damage/i.test(m[2]) ? "damageUp" : "drop", n: toNum(m[1]) });
      else if ((m = p.match(rx(`^put (${N}) (other )?(.*?)rear-guards? into (?:your )?soul$`)))) out.push({ type: "move", from: "myRC", to: "soul", n: toNum(m[1]), filter: { ...(filt(m[4] || "") || {}), ...(m[3] ? { other: true } : {}) } });
      else if ((m = p.match(rx(`^put (${N}) (?:other )?rear-guards? in the same column as this unit into (?:your )?soul$`)))) out.push({ type: "move", from: "myColumnRC", to: "soul", n: toNum(m[1]) });
      else if (/^put (?:an|one )?other rear-guard into (?:your )?soul$|^put another rear-guard into (?:your )?soul$/i.test(p)) out.push({ type: "move", from: "myRC", to: "soul", n: 1, filter: { other: true } });
      else if ((m = p.match(/^retire (?:a|an|one|two|three) "?([^"]+?)"? tokens?$/i))) out.push({ type: "retireRC", n: toNum((p.match(/^retire (\w+)/i) || [])[1] || "1"), filter: { nameExact: m[1].trim(), token: "yes" } });
      else if (/^return this (unit|card) to (your )?hand/i.test(p)) out.push({ type: "move", from: "self", to: "hand" });
      else if (/^remove this (unit|card)/i.test(p)) out.push({ type: "move", from: "self", to: "removed" });
      else if ((m = p.match(rx(`^put ${N} (.*?)cards? from your (hand|soul|drop) into (?:your )?(drop|soul)`)))) out.push({ type: "move", from: m[3].toLowerCase(), to: m[4].toLowerCase(), n: toNum(m[1]), filter: filt(m[2] || "") });
      else if ((m = p.match(rx(`^put ${N} (.*?)cards? from (your )?hand into (your )?soul`)))) out.push({ type: "move", from: "hand", to: "soul", n: toNum(m[1]), filter: filt(m[2]) });
      else if ((m = p.match(/^(bind|put) this (card|unit)( into| on the)? ?(bind zone|bottom of (your|the) deck|top of (your|the) deck|soul|drop)?/i)))
        out.push({ type: "move", from: "self", to: /^bind/i.test(p) || /bind/i.test(m[4] || "") ? "bind" : /bottom/i.test(p) ? "deckBottom" : /top/i.test(p) ? "deckTop" : /soul/i.test(p) ? "soul" : "drop" });
      else if ((m = p.match(rx(`^put ${N} (.*?)cards? from your drop( zone)? on the (top|bottom) of (your|the) deck`)))) out.push({ type: "move", from: "drop", to: m[4].toLowerCase() === "top" ? "deckTop" : "deckBottom", n: toNum(m[1]), filter: filt(m[2]) });
      else if ((m = p.match(rx(`^(?:choose ${N} (.*?)cards? from your drop,? and )?put them on the bottom of (the|your) deck`)))) out.push({ type: "move", from: "drop", to: "deckBottom", n: toNum(m[1]), filter: filt(m[2] || "") });
      else if ((m = p.match(/^put (a|an|one|two|three) (.+?) from (?:your |the )?order zone (?:into (?:your )?(drop|soul)|on the (top|bottom) of (?:your |the )?deck)$/i))) {
        const w = m[2].trim(), f = /"([^"]+)"/.test(w) ? { nameExact: w.match(/"([^"]+)"/)[1] } : /^card$/i.test(w) ? {} : /^[A-Z][A-Za-z]+(?: cards?)?$/.test(w) ? { clan: w.replace(/ cards?$/i, "").replace(/s$/, "") } : filt(w);
        if (f) out.push({ type: "move", from: "orderZone", to: m[3] ? m[3].toLowerCase() : m[4].toLowerCase() === "top" ? "deckTop" : "deckBottom", n: toNum(m[1]), filter: f }); else unread.push(p);
      }
      else if (/^bind the top card of (?:your|the) deck$/i.test(p)) out.push({ type: "move", from: "deckTop", to: "bind", n: 1 });
      else {
        const q = rewriteCost(p), r = q && q !== p ? costsIn(q) : null;
        if (r && !r.unread.length && r.costs.length) out.push(...r.costs); else unread.push(p);
      }
    }
    return { costs: out, unread };
  }

  // ---------- effects: one clause at a time ----------
  // ctx.last = the target of the previous "choose …" clause (for "and it/they get …")
  function effectOf(c, ctx) {
    const t = c.trim().replace(/^(and|then|also)\s+/i, "").replace(/^you may\s+/i, "").replace(/^you (?=draw |call |\[?soul-charge|\[?counter-charge|\[?energy-charge)/i, "").replace(/[.!]$/, "");
    if (!t) return [];
    let m;
    const dur = /until end of/i.test(t) ? durOf(t) : ctx.dur || durOf(t);
    const per = (() => {
      if (/for each (?:unit|card|rear-guard)s? (?:\[[^\]]+\]|[a-z]+ed|put into [a-z ]+?|called|retired|bound) by this effect/i.test(t)) return { per: "lastCount" };
      const pg = t.match(rx(`for every ${N} (?:plant )?gauges? (?:that )?(?:this unit|you) (?:has|have)`));
      if (pg) return { per: "myPlantGauge", perDiv: toNum(pg[1]) }; // "+5000 for every three gauges that this unit have"
      if (/for each card your vanguard is armed with/i.test(t)) return { per: "myArms" };
      if (/for each grade of (?:that|this) unit/i.test(t)) return { perGrade: true };
      const pm = t.match(/for each (.*?)(card|unit)s? in (your (?:opponent'?s )?(soul|drop|hand|damage zone|bind zone|g zone|order zone))|for each of your (.*?)(rear-guards|units)/i);
      if (!pm) return {};
      if (pm[6]) return { per: /units/i.test(pm[6]) ? "myUnits" : "myRC", perFilter: filt(pm[5] || "") };
      const z = pm[3].toLowerCase();
      const what = (COUNT_ZONES.find(([re]) => rx(`^${re}$`).test(z)) || [])[1] || "mySoul";
      return { per: what, perFilter: filt(pm[1]) };
    })();
    // "it / they / that unit": the first time it means the choice itself, after that the units already chosen
    const useLast = () => { if (ctx.lastUsed) return { target: "thatUnit" }; ctx.lastUsed = true; return { ...ctx.last }; };
    const it = (fallback = { target: "self" }) => (/\b(it|they|them|that unit|those units)\b/i.test(t) && ctx.last ? useLast() : fallback);
    const who = () => (/^(this unit|this card)\b/i.test(t) ? { target: "self" } : /^(it|they|that unit|those units|these units|those|the chosen units?|that card)\b/i.test(t) && ctx.last ? useLast()
      : /^that unit\b/i.test(t) ? { target: "eventUnit" } : targetOf(t)); // nothing chosen before: the unit the timing is about ("when your vanguard is attacked, … that unit gets")
    // choose … (sets the target for "and it/they …")
    // "choose a grade 3 card with an Aichi icon from your ride deck, and you may reveal it": the reveal is the step ("If you revealed a card, …")
    if ((m = t.match(/^choose (?:an?|one) (.+?) from your ride deck$/i)) && !/,/.test(t)) { ctx.pendingReveal = { from: "rideDeck", filter: filt(m[1]) || {} }; return []; } // (from hand the next step is usually a discard)
    if (/^reveal it$/i.test(t) && ctx.pendingReveal) { const pr = ctx.pendingReveal; ctx.pendingReveal = null; return [{ type: "revealPick", from: pr.from, filter: pr.filter, upTo: /you may/i.test(c) }]; }
    // "your vanguard and this unit get [Power]+5000"
    if ((m = t.match(/^your vanguard and this unit (get .+)$/i))) { const one = effectOf("this unit " + m[1].replace(/^get /i, "gets "), ctx) || []; return [...one.map((x) => ({ ...x, target: "vc" })), ...one]; }
    if ((m = t.match(rx(`^choose (up to )?${N} of (your|your opponent'?s) .*?(rear-guards?|units?|vanguards?)`))) && !/,|being attacked/.test(t)) { ctx.last = targetOf(t); ctx.lastUsed = false; return []; }
    if (/^choose (one of )?your vanguards?$/i.test(t)) { ctx.last = { target: "vc" }; return []; }
    // "choose a column, [Stand] all of your rear-guards in that column, and they get …"
    if ((m = t.match(/^choose (a|one|two) columns?$/i))) { ctx.last = { target: "thatUnit" }; ctx.lastUsed = true; return [{ type: "chooseColumn", n: /two/i.test(m[1]) ? 2 : 1 }]; }
    if (/^\[stand\] all of your rear-guards in (?:that|those|the chosen) columns?$/i.test(t)) return [{ type: "stand", target: "thatUnit" }];
    if ((m = t.match(/^choose (?:an?|one|up to one) (?:of your )?opponent'?s (.*?)rear-guards?$/i))) { ctx.last = { target: "chooseOppRC", n: 1, ...(/up to/i.test(t) ? { upTo: true } : {}), filter: filt(m[1]) || {} }; ctx.lastUsed = false; return []; }
    if ((m = t.match(/^choose (?:a|one|up to one) rear-guards? in your opponent'?s front row$/i))) { ctx.last = { target: "chooseOppFrontRC", n: 1 }; ctx.lastUsed = false; return []; }
    // "that (placed) unit and this unit get [Power] +5000": the unit the timing is about, and this unit
    if ((m = t.match(/^(that (?:placed |called )?unit|it) and this unit (get .+)$/i)) && !ctx.bothDone) {
      ctx.bothDone = true;
      const a = effectOf("this unit " + m[2].replace(/^get /i, "gets "), ctx) || [];
      // after "choose one of your units …, and that unit and this unit get": the first one makes the choice
      const who = ctx.last && !ctx.lastUsed ? useLast() : { target: ctx.last ? "thatUnit" : "eventUnit" };
      const b = (effectOf("this unit " + m[2].replace(/^get /i, "gets "), ctx) || []).map((x) => ({ ...x, ...who }));
      ctx.bothDone = false;
      if (a.length) return [...b, ...a];
    }
    // stats
    const outs = [];
    if ((m = t.match(/\[Power\] ([+-])\s*([\d,]+)/i))) outs.push({ type: "power", amount: (m[1] === "-" ? -1 : 1) * +m[2].replace(/,/g, ""), dur, ...who(), ...per });
    if ((m = t.match(/\[Critical\] ([+-])\s*(\d+)/i))) outs.push({ type: "crit", amount: (m[1] === "-" ? -1 : 1) * +m[2], dur, ...who(), ...per });
    if ((m = t.match(/\[Shield\] \+\s*([\d,]+)/i)) && !/\[Power\]/i.test(t)) outs.push({ type: "shield", amount: +m[1].replace(/,/g, "") });
    if ((m = t.match(/drive ([+-])(\d+)/i))) outs.push({ type: "drive", amount: (m[1] === "-" ? -1 : 1) * +m[2] });
    if (outs.length) return outs;
    // resources
    if ((m = t.match(rx(`^draw ${N} cards?`))) || (m = t.match(/^draw (a|one) card/i))) return [{ type: "draw", n: toNum(m[1]), ...per }];
    if ((m = t.match(/^counter-charge (\d+)/i))) return [{ type: "CC", n: +m[1], ...per }];
    // round 1: "choose a card from your damage zone, and turn it face up" = Counter-Charge; the rest of these were common unread steps
    if ((m = t.match(rx(`^choose (?:up to )?${N} (?:face down )?(?:cards? )?(?:from|in) your damage zone,? and turn (?:it|them) face up`)))) return [{ type: "CC", n: toNum(m[1]) }];
    if ((m = t.match(rx(`^choose (?:up to )?${N} (?:face down )?cards? (?:from|in) your damage zone$`)))) { ctx.lastDamage = toNum(m[1]); return []; }
    if ((m = t.match(rx(`^put (up to )?${N} (.*?)cards? from your (hand|drop|soul) into (?:your |the )?(soul|drop|hand)$`))))
      return [{ type: "move", from: m[4].toLowerCase(), to: m[5].toLowerCase(), n: toNum(m[2]), upTo: !!m[1], filter: filt(m[3] || "") }];
    if ((m = t.match(rx(`^choose (up to )?(${N} |)(?:an)?other of your (.*?)$`))) && /<|"|rear-guard|unit/i.test(m[4])) {
      ctx.last = { target: /rear-guard/i.test(m[4]) ? "chooseMyRC" : "chooseMy", n: m[2] ? toNum(m[2].trim()) : 1, filter: { ...(filt(m[4]) || {}), other: true } }; ctx.lastUsed = false; return [];
    }
    if (/^turn (it|them) face up$/i.test(t) && ctx.lastDamage) return [{ type: "CC", n: ctx.lastDamage }];
    if (/^heal (it|them)$/i.test(t) && ctx.lastDamage) { const k = ctx.lastDamage; ctx.lastDamage = 0; return [{ type: "heal", n: k }]; }
    if ((m = t.match(rx(`^put the top (?:${N} )?cards? of your deck (face (?:down|up) )?into your damage zone`)))) return [{ type: "move", from: "deckTop", to: /up/i.test(m[2] || "") ? "damageUp" : "damageDown", n: m[1] ? toNum(m[1]) : 1 }];
    if (/^remove this card( from the game)?$/i.test(t)) return [{ type: "move", from: "self", to: "removed" }];
    if (/^bind this (unit|card)$/i.test(t)) return [{ type: "move", from: "self", to: "bind" }];
    // AutoMOD gauge: "put the top card of your deck face up as your AutoMOD gauge", "choose a card from your drop, put it face up as your AutoMOD gauge",
    // "Choose a card from your AutoMOD gauge, and you may put it into hand"
    if ((m = t.match(rx(`^put the top (?:${N} )?cards? of your deck face up as (?:your )?automod gauges?$`)))) return [{ type: "move", from: "deckTop", to: "automod", n: m[1] ? toNum(m[1]) : 1 }];
    if (ctx.pick && /^put (it|them) face up as (?:your )?automod gauges?$/i.test(t)) { const P = ctx.pick; ctx.pick = null; return [{ type: "move", from: P.from, to: "automod", n: P.n, upTo: P.upTo, filter: P.filter }]; }
    if ((m = t.match(rx(`^choose (up to )?${N} (.*?)cards? from your automod gauges?$`)))) { ctx.pick = { from: "automod", n: toNum(m[2]), upTo: !!m[1], filter: filt(m[3] || "") }; return []; }
    // Song: "choose a face up Song from your Order Zone, and sing it", "choose a face down card in your Order Zone, and you may turn it face up"
    if (/^choose an? face up song from your order zone,? and sing it$|^sing an? (face up )?song$/i.test(t)) return [{ type: "sing" }];
    if (/^choose an? product from your order zone,? and operate it$/i.test(t)) return [{ type: "operate" }];
    if (/^choose an? product from your order zone$/i.test(t)) { ctx.product = true; return []; }
    if (ctx.product && /^operate it$/i.test(t)) { ctx.product = false; return [{ type: "operate" }]; }
    if (/^choose an? face up song from your order zone$/i.test(t)) { ctx.song = true; return []; }
    if (ctx.song && /^sing it$/i.test(t)) { ctx.song = false; return [{ type: "sing" }]; }
    if ((m = t.match(rx(`^choose (up to )?${N} face (down|up) cards? in your order zone,? and (?:you may )?turn (?:it|them) face (up|down)$`)))) return [{ type: "flipOZ", n: toNum(m[2]), up: m[4].toLowerCase() === "up", ...(m[1] || /you may/i.test(t) ? { upTo: true } : {}) }];
    // markers: "choose one of your (RC) without any Dragontree markers, put a Dragontree marker", "choose two of your (RC), put a Dragontree marker on each of them",
    // "choose one of your (VC) or (RC) without any Treasure markers, put a Treasures marker", "put a Cradle marker on it"
    if ((m = t.match(rx(`^choose (up to )?${N} of your (\\(VC\\) or \\(RC\\)|\\(RC\\)|\\(VC\\)|circles?)(?: without any ([A-Za-z ]+?) markers?)?$`)))) { ctx.markCircle = { n: toNum(m[2]), where: /VC\) or/i.test(m[3]) ? "units" : /^\(VC\)/i.test(m[3]) ? "vc" : "rc", without: !!m[4] }; return []; }
    if ((m = t.match(/^(?:and )?put an? ([A-Za-z ]+?) markers?(?: on (it|them|each of them|this unit'?s circle|that unit'?s circle|your \(VC\)))?$/i))) {
      const name = m[1].trim().replace(/s$/, "");
      if (ctx.markCircle) { const c = ctx.markCircle; ctx.markCircle = null; return [{ type: "marker", name, where: c.where, n: c.n, ...(c.without ? { without: true } : {}) }]; }
      if (/this unit/i.test(m[2] || "")) return [{ type: "marker", name, where: "self" }];
      if (/\(VC\)/i.test(m[2] || "")) return [{ type: "marker", name, where: "vc" }];
      if (ctx.last && /it|them|each|that unit/i.test(m[2] || "")) return [{ type: "marker", name, ...useLast() }];
      return [{ type: "marker", name, where: "rc" }];
    }
    // round 7: [Stand] / [Rest] steps
    if ((m = t.match(rx(`^\\[stand\\] (up to )?${N} of your (other )?(.*?)rear-guards?$`)))) return [{ type: "stand", target: "chooseMyRC", n: toNum(m[2]), ...(m[1] ? { upTo: true } : {}), filter: { ...(filt(m[4] || "") || {}), ...(m[3] ? { other: true } : {}) } }];
    if ((m = t.match(/^(this unit|it|they|those units|that unit|all of your opponent'?s rear-guards) cannot \[stand\] during (?:the|your|your opponent'?s)?\s*(?:next )?stand phase$/i))) {
      const who = /all of your opponent/i.test(m[1]) ? { target: "chooseOppRC", n: 99, all: true } : /this unit/i.test(m[1]) ? { target: "self" } : it();
      return [{ type: "restrict", what: "cantStand", dur: /opponent/i.test(t) || who.target === "chooseOppRC" ? "oppTurn" : "nextTurn", ...who }];
    }
    if ((m = t.match(/^ride (?:a |an |one )?(.+?) from your (soul|drop|hand|bind zone|deck)(?: as \[(stand|rest)\])?$/i)))
      return [{ type: "rideBy", from: { soul: "soul", drop: "drop", hand: "hand", "bind zone": "bind", deck: "deck" }[m[2].toLowerCase()], filter: /^"[^"]+"$/.test(m[1]) ? { nameExact: m[1].replace(/"/g, "") } : filt(m[1]) || {}, stand: /stand/i.test(m[3] || "") }];
    // "get an Imaginary Gift:Force, put that marker on your (VC)", "you get two Imaginary Gift:Accel"
    if ((m = t.match(/^(?:you )?get (an?|one|two|three) imaginary gifts?\s*:?\s*(force|accel|protect)/i))) return Array.from({ length: toNum(m[1]) }, () => ({ type: "gift", kind: m[2].toLowerCase() }));
    if (/^put (that|the) marker on your \(VC\)$/i.test(t)) return [];
    if ((m = t.match(/^deal (one|two|three|\d+) damage(?: to (?:your opponent|that unit|it|the vanguard))?$/i))) return [{ type: "dealDamage", n: toNum(m[1]), who: "opp" }];
    if (/^choose (one of )?your opponent'?s vanguards?$/i.test(t)) { ctx.last = { target: "oppVc" }; ctx.lastUsed = false; return []; }
    if (/^return this (unit|card) to (your|the) deck$/i.test(t)) return [{ type: "move", from: "self", to: "deck" }];
    if (/^return (it|that unit|them) to (your|the|his or her|its owner'?s) deck$/i.test(t))
      return ctx.last ? [{ type: "move", from: /Opp/.test(ctx.last.target || "") ? "oppRC" : "myRC", to: "deck", n: ctx.last.n || 1, filter: ctx.last.filter }] : [{ type: "move", from: "self", to: "deck" }];
    if ((m = t.match(/^(this unit|it|they) cannot be retired by (?:card )?effects$/i))) return [{ type: "restrict", what: "cantBeRetired", dur, ...(/this unit/i.test(m[1]) ? { target: "self" } : it()) }];
    // "choose one of your opponent's rear-guards, your opponent puts that unit on the bottom of his or her deck": the chosen unit moves
    if (ctx.last && /^your opponent puts (that unit|those units|it|them) /i.test(t)) return effectOf(t.replace(/^your opponent puts/i, "put"), ctx);
    if (/^this card (?:is only from <[^>]+>|can be played from (?:your )?drop|cannot be played)$/i.test(t)) return []; // card rules (fields)
    if (/^when you would play a normal order,? you can bind a normal order with a different card name from your drop(?:,? alchemagic)?$/i.test(t)) return []; // Alchemagic's own reminder (card flag)
    if (/^alchemagic$/i.test(t) || /^when you would play a normal order$/i.test(t) || /^you can bind a normal order with a different card name from your drop(?:,? alchemagic)?$/i.test(t)) return [];
    if (/^this (?:ability|card) can be played while ignoring (?:its )?grade$/i.test(t)) return [];
    if (/^\/?\(GC\):resist$/i.test(t)) return []; // card flag
    if (/^\([^()]{0,60}\)$/.test(t)) return []; // a short reminder in brackets ("(Includes this unit)", "(You must reveal it)"), nothing to do
    if (/^choose one of the units being attacked$/i.test(t)) { ctx.last = { target: "attacked" }; ctx.lastUsed = false; return []; }
    if ((m = t.match(/^all of your (grade \d or (?:greater|less) )?(front row |back row )?rear-guards(?: with (?:"[^"]+"(?:,? or )?)+ in (?:its|their) card names?)? cannot be chosen by your opponent'?s (?:card )?(?:effects|abilities)$/i)))
      return [{ type: "restrict", what: "cantBeChosen", target: /front/i.test(m[2] || "") ? "allFrontRC" : "allMyRC", filter: filt(t.replace(/ cannot be chosen.*$/i, "").replace(/^all of your /i, "")) || {}, dur }];
    if ((m = t.match(/^retire all of your (?:other )?rear-guards in the same column as this unit$/i))) return [{ type: "move", from: "myColumnRC", to: "drop", all: true }];
    if (ctx.lookMove && /^shuffle the rest(?:,)? and put them on the bottom of (?:your|the) deck$/i.test(t)) { ctx.lookMove.rest = "bottom"; return []; }
    if (/^choose an? units? being attacked$/i.test(t)) { ctx.last = { target: "attacked" }; ctx.lastUsed = false; return []; }
    if ((m = t.match(/(this unit|it|they) (?:gets? "boost",? and )?can intercept from the back row/i))) return [{ type: "restrict", what: "canInterceptBack", dur, ...(/this unit/i.test(m[1]) ? { target: "self" } : it()) }, ...(/"boost"/i.test(t) ? [{ type: "restrict", what: "canBoost", dur, ...(/this unit/i.test(m[1]) ? { target: "self" } : it()) }] : [])];
    if (/^can intercept from the back row$/i.test(t)) return [{ type: "restrict", what: "canInterceptBack", dur, ...(ctx.last ? { ...ctx.last } : { target: "self" }) }];
    if (/your opponent cannot call sentinels(?: to \(GC\))? from (?:his or her |their )?hand/i.test(t))
      return [{ type: "playerRule", who: "opp", what: "cantGuard", filter: { sentinel: "yes" }, dur: /for the battle|until end of (that|the) battle/i.test(t) ? "battle" : dur }];
    if ((m = t.match(rx(`^call (up to )?${N} (.*?)(?:cards? )?(?:with "([^"]+)" in (?:its|their) card names? )?(?:from your hand )?to \\(RC\\)(?: from your hand)?$`))) && /hand/i.test(t))
      return [{ type: "callFromHand", n: toNum(m[2]), filter: { ...(filt(m[3] || "") || {}), ...(m[4] ? { name: m[4] } : {}) } }];
    if ((m = t.match(/^soul-charge (\d+)/i))) return [{ type: "SC", n: +m[1], ...per }];
    if ((m = t.match(/^energy-charge (\d+)/i))) return [{ type: "EC", n: +m[1], ...per }];
    // stand / rest / retire / bind / lock
    if ((m = t.match(/^choose (one|a|up to one) of your (.*?)(?:units? )?(?:that is |which is )?being attacked/i))) { ctx.last = { target: "attacked", filter: filt(m[2]) }; ctx.lastUsed = false; return []; }
    if ((m = t.match(rx(`^choose (up to )?${N} of your (<+[^>]+>+)$`)))) { ctx.last = { target: "chooseMy", n: toNum(m[2]), filter: { clan: m[3].replace(/[<>]/g, "").trim() } }; ctx.lastUsed = false; return []; }
    if ((m = t.match(/(this unit|it|they) gets? "(boost|intercept)"/i))) return [{ type: "restrict", what: /boost/i.test(m[2]) ? "canBoost" : "canIntercept", dur, ...(/this unit/i.test(m[1]) ? { target: "self" } : it()) }];
    if ((m = t.match(/(this unit|it|they|that unit) cannot be chosen by (your )?opponent'?s/i))) return [{ type: "restrict", what: "cantBeChosen", dur: /until end/i.test(t) ? dur : "game", ...(/this unit/i.test(m[1]) ? { target: "self" } : it()) }];
    if ((m = t.match(/(this unit|it|they|that unit) cannot \[stand\] during (your|your opponent'?s) next stand phase/i))) return [{ type: "restrict", what: "cantStand", dur: /opponent/i.test(m[2]) ? "oppTurn" : "nextTurn", ...(/this unit/i.test(m[1]) ? { target: "self" } : it()) }];
    if ((m = t.match(/(this unit|it|they) can attack from the back row/i))) return [{ type: "restrict", what: "canAttackBack", dur, ...(/this unit/i.test(m[1]) ? { target: "self" } : it()) }];
    if (/he or she must call two or more|must call two or more (cards )?(from hand )?(to \(gc\) )?at the same time/i.test(t)) return [{ type: "playerRule", who: "opp", what: "mustGuard2", dur }];
    if (/^when your opponent would call cards from (?:their |his or her )?hand to \(gc\)(?: (?:during|for) the battle (?:that )?this unit attacked)?$/i.test(t)) { if (/the battle/i.test(t)) ctx.dur = "battle"; return []; }
    if (/(?:they|he or she) must call three or more(?: cards)? at the same time/i.test(t)) return [{ type: "playerRule", who: "opp", what: "mustGuard3", dur }];
    // equip gauge
    if ((m = t.match(rx(`^put the top (?:${N} )?cards? of (?:your|the) deck face down as (?:an )?equip gauges? for this unit$`)))) return [{ type: "gauge", n: m[1] ? toNum(m[1]) : 1 }];
    // "ride the card revealed for this cost as [Stand]"
    if ((m = t.match(/^ride the card (?:revealed|bound|discarded|put into (?:your )?(?:soul|drop)) (?:for|by) this cost(?: as \[(stand|rest)\])?$/i))) return [{ type: "rideBy", from: "revealed", stand: /stand/i.test(m[1] || "") }];
    // "Choose up to the same number of cards [Soul-Charge] by this effect from your soul, and call them to open (RC)"
    if (/^choose up to the same number of cards \[soul-charge\]d? by this effect from your soul$/i.test(t)) { ctx.pick = { from: "soul", n: 99, upTo: true, fromLast: true }; return []; }
    if (/^choose (?:one|a card) of the discarded cards$/i.test(t)) { ctx.pick = { from: "drop", n: 1, upTo: false, eventCard: true }; return []; }
    // card rules written in the text (they are card fields, nothing to do)
    if (/^this card cannot be ridden(?:,? (?:and )?cannot be normal called to \(RC\) from (?:your )?hand)?$/i.test(t) || /^cannot be normal called to \(RC\) from (?:your )?hand$/i.test(t)) return [];
    // "All of your rear-guards with "X" in their card names cannot be retired by your opponent's card effects"
    if ((m = t.match(/^all of your (.*?)(rear-guards|units)(?: with (?:"[^"]+"(?:,? or )?)+ in (?:its|their) card names?)? cannot be retired by (?:your opponent'?s )?(?:card )?effects$/i))) return [{ type: "restrict", what: "cantBeRetired", target: /units/i.test(m[2]) ? "allMyUnits" : "allMyRC", filter: filt(t.replace(/ cannot be retired.*$/i, "").replace(/^all of your /i, "")) || {}, dur }];
    if (/^(?:this unit )?cannot be retired by your opponent'?s (?:card )?effects$/i.test(t)) return [{ type: "restrict", what: "cantBeRetired", dur, ...it({ target: "self" }) }];
    if (/^bind the top card of your deck(?: face up)?$/i.test(t)) return [{ type: "move", from: "deckTop", look: 1, n: 1, all: true, to: "bind" }];
    // "put that called unit into (the) soul", "retire that called unit"
    if ((m = t.match(/^put the units? called (?:with|by) this effect on the (top|bottom) of (?:your|the) deck(?: in any order)?$/i))) return [{ type: "move", from: "myRC", to: m[1].toLowerCase() === "top" ? "deckTop" : "deckBottom", n: 99, upTo: true, all: true, fromLast: true }];
    if ((m = t.match(/^(put|retire) (?:that|those) (?:called )?units?(?: into (?:your |the )?(soul|drop|hand)| on the (top|bottom) of (?:your |the )?deck)?$/i)))
      return [{ type: "move", from: "myRC", to: /^retire/i.test(m[1]) ? "drop" : m[2] ? m[2].toLowerCase() : m[3] ? (m[3].toLowerCase() === "top" ? "deckTop" : "deckBottom") : "soul", n: 99, upTo: true, all: true, fromLast: true }];
    if ((m = t.match(/^choose (up to )?the same number of your (other )?(.*?)(rear-guards|units) as the number of (.+)$/i))) {
      const what = countPhrase(m[5]);
      if (what) { ctx.last = { target: /units/i.test(m[4]) ? "chooseMy" : "chooseMyRC", n: 99, ...(m[1] ? { upTo: true } : {}), nCount: what, filter: { ...(filt(m[3] || "") || {}), ...(m[2] ? { other: true } : {}) } }; ctx.lastUsed = false; return []; }
    }
    if (ctx.search && /^call (?:each of )?them to \(rc\) in the same column$/i.test(t)) { const s2 = ctx.search; ctx.search = null; return [{ type: "move", from: s2.from || "deck", to: "RCpairCol", n: s2.n, upTo: true, filter: s2.filter }]; } // "search … for up to two cards, call each of them to (RC) in the same column"
    if (ctx.search && /^call (it|them) to (?:a |an open )?(?:back row )?\(rc\) in the same column as this unit$/i.test(t)) { const s2 = ctx.search; ctx.search = null; return [{ type: "move", from: s2.from || "deck", to: /back row/i.test(t) ? "RCcolBack" : "RCcol", n: s2.n, upTo: true, filter: s2.filter }]; }
    if (ctx.pick && /^call (it|them) to (?:a |an open )?(?:back row )?\(rc\) in the same column as this unit$/i.test(t)) { const P = ctx.pick; ctx.pick = null; return [{ type: "move", from: P.from, to: /back row/i.test(t) ? "RCcolBack" : "RCcol", n: P.n, upTo: P.upTo, filter: P.filter }]; }
    if (ctx.look && /^call (it|them) to (?:a |an open )?(?:back row )?\(rc\) in the same column as this unit$/i.test(t)) { const L = ctx.look; const e = { type: "move", from: "deckTop", look: L.n, ...(L.count ? { lookCount: L.count } : {}), n: L.pick || 1, upTo: L.upTo !== false, to: /back row/i.test(t) ? "RCcolBack" : "RCcol", filter: L.filter, rest: "shuffle" }; ctx.lookMove = e; return [e]; }
    if ((m = t.match(/^you (?:are in )?"([^"]+)"$/i))) return [{ type: "setWorld", text: m[1], dur: ctx.dur || "turn" }]; // "until end of turn, you "Final Rush""
    if ((m = t.match(/^you get an? "(.+)" crest$/i))) return [{ type: "crest", name: m[1] }];
    if (/^(?:this unit )?cannot \[stand\] during (?:the|your) stand phase$/i.test(t)) return [{ type: "restrict", what: "cantStand", ...(ctx.dur ? { dur: ctx.dur } : {}), target: "self" }];
    if ((m = t.match(/^(this unit|it|that unit|that called unit|those units|they) cannot (?:be moved|move) to (?:other|another) (?:\(RC\)|circles?)(?: until end of (?:turn|that battle))?$/i)))
      return [{ type: "restrict", what: "cantMove", dur: /battle/i.test(t) ? "battle" : "turn", ...(/^this unit/i.test(m[1]) ? { target: "self" } : /called/i.test(m[1]) ? { target: "thatUnit" } : it({ target: "self" })) }];
    // "All of your (grade 2 or greater / back row) rear-guards get "Boost" (until end of turn)"
    if ((m = t.match(/^all of your (grade \d(?: or (?:greater|less))? )?(?:back row )?rear-guards get "(boost|intercept)"(?: until end of turn)?$/i)))
      return [{ type: "restrict", what: /boost/i.test(m[2]) ? "canBoost" : "canIntercept", target: "allMyRC", filter: filt(m[1] || "") || {}, ...(/until end of turn/i.test(t) ? { dur: "turn" } : {}) }];
    if (/^all of your opponent'?s (?:front row )?rear-guards cannot \[stand\] during (?:the|their|your opponent'?s) next stand phase$/i.test(t))
      return [{ type: "restrict", what: "cantStand", dur: "oppTurn", target: /front row/i.test(t) ? "chooseOppFrontRC" : "chooseOppRC", n: 99, all: true }];
    if ((ctx.pick || ctx.look || ctx.search) && /^call (it|them) to your back row center \(rc\)$/i.test(t)) {
      if (ctx.pick) { const P = ctx.pick; ctx.pick = null; return [{ type: "move", from: P.from, to: "RCbc", n: 1, upTo: P.upTo, filter: P.filter }]; }
      if (ctx.search) { const s2 = ctx.search; ctx.search = null; return [{ type: "move", from: s2.from || "deck", to: "RCbc", n: 1, upTo: true, filter: s2.filter }]; }
      const L = ctx.look; const e = { type: "move", from: "deckTop", look: L.n, n: 1, upTo: L.upTo !== false, to: "RCbc", filter: L.filter, rest: "shuffle" }; ctx.lookMove = e; return [e];
    }
    if ((m = t.match(/^this (?:card|unit) is in the \[?([A-Za-z@!' ]+?)\]? state$/i))) return [{ type: "setState", name: m[1].replace(/@$/, "").trim(), target: "self" }];
    if ((m = t.match(/^that unit and this unit become "([^"]+)"$/i))) return [{ type: "setState", name: m[1], target: "selfAndColumn" }]; // "Friends"
    if (/^put this (?:unit|card) into your g zone face up$/i.test(t)) return [{ type: "move", from: "self", to: "gUp" }];
    // "call five cards from the top of your deck to (GC) at [Rest]"
    if ((m = t.match(rx(`^call (${N}) cards? from the top of your deck to \\(GC\\)(?: at \\[rest\\])?$`)))) return [{ type: "move", from: "deckTop", look: toNum(m[1]), n: toNum(m[1]), all: true, to: "GC" }];
    // after "reveal five cards from the top": "call all <X> to (GC) at [Rest] from among them"
    if (ctx.look && (m = t.match(/^call all (.*?) to \(GC\)(?: at \[rest\])?(?: from among them)?$/i))) { const L = ctx.look; const e = { type: "move", from: "deckTop", look: L.n, n: 99, all: true, to: "GC", filter: filt(m[1]) || {}, rest: "drop", reveal: true }; ctx.lookMove = e; return [e]; }
    if (ctx.lookMove && /^put the rest into (?:your )?drop(?: zone)?$/i.test(t)) { ctx.lookMove.rest = "drop"; return []; }
    if (/^\[stride\] this card on your \(vc\)(?: from face down)?$/i.test(t)) return ctx.strideRule ? [] : [{ type: "strideSelf" }];
    if (/^this unit'?s "when (?:its |this unit'?s )?attack hits" (?:effects|abilities) activate even if the attack did not hit$/i.test(t)) return [{ type: "hitsAnyway" }];
    // trigger orders that guard: card fields
    if (/^this card can be called to \(GC\) as a trigger unit$/i.test(t) || /^(?:and )?it becomes a Grade 0\/\[Shield\]\s*\d+ guardian$/i.test(t)) return [];
    if (/^during your opponent'?s turn'?s guard step$/i.test(t) && ctx.unconditional !== undefined) return [];
    // "bind all [Critical] triggers [Soul-Blast] for this cost"
    if ((m = t.match(/^(bind|put) all (.*?)(?:triggers?|cards?) \[soul-blast\] for this cost(?: into (?:your )?(hand|deck))?$/i))) return [{ type: "move", from: "drop", to: /^bind/i.test(m[1]) ? "bind" : (m[3] || "hand").toLowerCase(), all: true, n: 99, fromPaid: true, filter: filt((m[2] || "").trim() + " trigger") || {} }];
    if (/^you cannot put (?:a )?unit cards? on (?:the |your )?back row center \(RC\)$/i.test(t)) return [{ type: "playerRule", who: "me", what: "noBC" }];
    if (/^<[^<>]+>$/.test(t)) return []; // a lone clan label ("<Dragon World>")
    if (/^during this fight$/i.test(t)) { ctx.dur = "game"; return []; }
    if (ctx.search && /^call (it|them) to (?:a |an open )?back row \(rc\)$/i.test(t)) { const s2 = ctx.search; ctx.search = null; return [{ type: "move", from: s2.from || "deck", to: "RCback", n: s2.n, upTo: true, filter: s2.filter }]; }
    if ((m = t.match(/^retire this unit at the end of (?:that |this |the )?(turn|battle)$/i))) return [{ type: "retire", target: "self", later: m[1].toLowerCase() }];
    if (/^you can play an additional order(?: this turn)?$/i.test(t)) return [{ type: "extraOrder" }];
    if (/^swap their positions$/i.test(t) && ctx.last) { const L = ctx.last; ctx.last = null; return [{ type: "swap", ...L, n: 2 }]; }
    if (/^swap (?:that unit'?s|its) position with this unit$/i.test(t) && ctx.last) { const L = ctx.last; ctx.last = null; return [{ type: "swap", ...L, n: 1, with: "self" }]; }
    if (/^the normal ride from hand of a unit with "[^"]+" in its (?:different )?card name(?: from this unit)? on this unit also becomes a persona ride$/i.test(t)) return []; // card field personaFromName
    if (/^you can perform \[stride\]$/i.test(t)) return [];
    if ((m = t.match(/^the original \[power\] of your (.+?) becomes? ([\d,]+)(?:,? \(including heart cards\))?$/i))) return [{ type: "setBasePower", value: +m[2].replace(/,/g, ""), filter: filt(m[1]) || {} }]; // the deck's G deck is turned on with "My ride deck unlocks a G deck"
    if ((m = t.match(/^(?:and )?(?:you )?cannot ride (.+)$/i)) && /grade|card|unit/i.test(m[1])) {
      const f = filt(m[1].replace(/^(?:a |an )/i, "")) || {};
      if (/different card name from your vanguard/i.test(m[1])) f.diffNameVC = true;
      if (Object.keys(f).length) return [{ type: "playerRule", who: "me", what: "cantRide", filter: f }];
    }
    if ((m = t.match(/^reduce the next \[counter-blast\](?: cost)? you pay(?: this turn)?(?: for (that (?:card|unit)'?s|this (?:unit|card)'?s|its) (?:abilities|ability|\[auto\] abilities?|\[act\] abilities?))?(?: this turn)? by (?:①|1|one)$/i))) return [{ type: "cbDiscount", n: 1, ...(m[1] ? { forCard: /^that/i.test(m[1]) ? "last" : "self" } : {}) }];
    if ((m = t.match(/^your world becomes ([A-Z][A-Za-z' ]+?)$/i))) return [{ type: "setWorld", text: m[1].trim() }];
    if ((m = t.match(/^put the top (?:(\w+) )?cards? of your deck (?:face (up|down) )?in(?:to)? (?:your |the )damage zone(?: face (up|down))?$/i))) return [{ type: "move", from: "deckTop", to: /down/i.test((m[2] || "") + (m[3] || "")) ? "damageDown" : "damageUp", look: m[1] ? toNum(m[1]) : 1, n: m[1] ? toNum(m[1]) : 1, all: true }];
    if (/^(?:your )?persona ride also increases the \[power\] of your back row units$/i.test(t)) return [{ type: "personaBack" }];
    if (/^while (?:you are )?paying the cost (?:for|of) \[?stride\]?$/i.test(t) || /^this card gets grade \+\d$/i.test(t) || /^this card may be discarded as (?:a )?grade \d$/i.test(t)) return []; // card fields strideGrade / discardAs
    if (/^discard the top card of your deck$/i.test(t)) return [{ type: "move", from: "deckTop", look: 1, n: 1, all: true, to: "drop" }];
    if (/^(this card is (also )?regarded as "[^"]+"|this card is (regarded as being )?from all clans.*)$/i.test(t)) return []; // card fields (Also named / All clans)
    if (/^this unit is (also )?regarded as "[^"]+"$/i.test(t) && ctx.unconditional) return []; // card field Also named
    if (/^\[stand\] (this unit|it|them|that unit|your vanguard|all)/i.test(t)) return [{ type: "stand", ...(/this unit/i.test(t) ? { target: "self" } : /vanguard/i.test(t) ? { target: "vc" } : it()) }];
    if (/^\[rest\] (this unit)$/i.test(t)) return [{ type: "rest", target: "self" }];
    if (/^\[rest\] (it|them|that unit|this unit)/i.test(t)) return [{ type: "rest", ...(/this unit/i.test(t) ? { target: "self" } : it()) }];
    if (/^retire (it|them|that unit|those units)$/i.test(t) && ctx.last) return [{ type: "retire", ...useLast() }];
    if (/^retire that unit$/i.test(t)) return [{ type: "retire", target: "eventUnit" }]; // the unit the timing is about
    if (/^retire (this unit)$/i.test(t)) return [{ type: "retire", target: "self" }];
    if ((m = t.match(/^retire all of your opponent'?s (front row |back row )?rear-guards/i))) return [{ type: "move", from: m[1] && /front/i.test(m[1]) ? "oppFrontRC" : "oppRC", to: "drop", all: true }];
    if ((m = t.match(rx(`^retire (up to )?${N} of your opponent'?s (.*?)rear-guards?`)))) return [{ type: "retire", target: /front row/i.test(m[3]) ? "chooseOppFrontRC" : "chooseOppRC", n: toNum(m[2]), filter: filt(m[3]) }];
    if (/^bind (it|them|that unit)$/i.test(t) && ctx.last) return [{ type: "bind", ...ctx.last }];
    if (/^lock (it|them|that unit)$/i.test(t) && ctx.last) return [{ type: "lock", ...ctx.last }];
    if (/^delete (it|your opponent'?s vanguard)/i.test(t)) return [{ type: "delete", target: "chooseOppUnit" }];
    // opponent chooses and retires / discards
    if ((m = t.match(rx(`^your opponent chooses (up to )?${N} of (his or her|their) (.*?)rear-guards?,? and retires? (it|them)`)))) return [{ type: "move", from: "oppRC", to: "drop", n: toNum(m[2]), upTo: !!m[1], chooser: "opp", filter: filt(m[4]) }];
    if ((m = t.match(rx(`^your opponent chooses (up to )?${N} (.*?)cards? from (his or her|their) hand,? and discards? (it|them)`)))) return [{ type: "move", from: "oppHand", to: "drop", n: toNum(m[2]), upTo: !!m[1], chooser: "opp", filter: filt(m[3]) }];
    // look at the top N … choose … put into hand / call / soul (+ rest)
    if ((m = t.match(rx(`^look at (the top )?${N} cards? (from the top )?of your deck`)))) { ctx.look = { n: toNum(m[2]) }; return []; }
    if (/^look at the top card of your deck$/i.test(t)) { ctx.look = { n: 1 }; return []; }
    // "look at the same number of cards from the top of your deck as the number of your opponent's open (RC)"
    if ((m = t.match(/^look at the same number of cards from the top of your deck as the number of (.+)$/i)) && countPhrase(m[1]) && !/open \(RC\)|^cards in your/i.test(m[1])) { const cp = countPhrase(m[1]); ctx.look = { n: 5, count: { what: cp.what, ...(cp.filter ? { filter: cp.filter } : {}) } }; return []; }
    if ((m = t.match(/^look at the same number of cards from the top of your deck as the number of (your opponent'?s open \(RC\)|your open \(RC\)|cards in (your (?:soul|drop|hand|damage zone|order zone|bind zone)))$/i))) {
      const what = /opponent'?s open/i.test(m[1]) ? "oppOpenRC" : /your open/i.test(m[1]) ? "myOpenRC" : (COUNT_ZONES.find(([re]) => rx("^" + re + "$").test((m[2] || "").toLowerCase())) || [])[1] || "mySoul";
      ctx.look = { n: 5, count: { what } }; return [];
    }
    if (ctx.look && (m = t.match(/^choose any number of (.*?)(?:cards?|units?)? from among them$/i))) { ctx.look.pick = 99; ctx.look.upTo = true; ctx.look.filter = filt(m[1] || ""); return []; }
    if ((m = t.match(rx(`^look at up to ${N} cards? from the top of your deck`)))) { ctx.look = { n: toNum(m[1]) }; return []; }
    if (ctx.look && /^put (it|them) on the top or bottom of (your|the) deck/i.test(t)) { const L = ctx.look; ctx.look = null; return [{ type: "move", from: "deckTop", look: L.n, ...(L.count ? { lookCount: L.count } : {}), n: L.n, upTo: true, to: "deckBottom", rest: "top" }]; }
    if ((m = t.match(rx(`^reveal the top (${N} )?cards? of your deck`)))) { ctx.look = { n: m[2] ? toNum(m[2]) : 1, reveal: true }; return []; }
    if ((m = t.match(rx(`^reveal (${N}) cards? from the top of your deck$`)))) { ctx.look = { n: toNum(m[1]), reveal: true }; return []; }
    // round 3: "call up to one card from among them to (RC)", "call it to a (RC) as [Rest]"
    if (ctx.look && (m = t.match(rx(`^call (up to )?${N} (.*?)(?:cards?|units?)? from among them to (?:an? |an open )?\\(rc\\)( as \\[rest\\])?`)))) {
      const L = ctx.look; const e = { type: "move", from: "deckTop", look: L.n, ...(L.count ? { lookCount: L.count } : {}), n: toNum(m[2]), upTo: !!m[1], to: "RC", filter: { ...(L.filter || {}), ...(filt(m[3] || "") || {}) }, rest: "shuffle", ...(m[4] ? { asRest: true } : {}) };
      ctx.lookMove = e; return [e];
    }
    if (ctx.look && /^(you may )?call (it|that card|them) to (?:a |an open )?(back|front) row \(rc\)$/i.test(t)) {
      const L = ctx.look; const e = { type: "move", from: "deckTop", look: L.n, ...(L.count ? { lookCount: L.count } : {}), n: L.pick || 1, upTo: L.upTo !== false, to: /back/i.test(t) ? "RCback" : "RCfront", filter: L.filter, rest: "shuffle" };
      ctx.lookMove = e; return [e];
    }
    if (ctx.pick && /^call (it|them) to (?:a |an open )?(back|front) row \(rc\)$/i.test(t)) { const P = ctx.pick; ctx.pick = null; return [{ type: "move", from: P.from, to: /back/i.test(t) ? "RCback" : "RCfront", n: P.n, upTo: P.upTo, filter: P.filter }]; }
    if (ctx.look && /^(you may )?call (it|that card|them) to (a |an open |an? )?\(rc\)( as \[rest\])?$/i.test(t)) {
      const L = ctx.look; const e = { type: "move", from: "deckTop", look: L.n, ...(L.count ? { lookCount: L.count } : {}), n: L.pick || 1, upTo: true, to: "RC", filter: L.filter, rest: "top", ...(/\[rest\]/i.test(t) ? { asRest: true } : {}) };
      ctx.lookMove = e; return [e];
    }
    if (ctx.look && /^(you may )?call (it|that card|them) to( an open)? \(rc\)$/i.test(t)) { const L = ctx.look; const e = { type: "move", from: "deckTop", look: L.n, ...(L.count ? { lookCount: L.count } : {}), n: L.pick || 1, upTo: true, to: "RC", filter: L.filter, rest: "top" }; ctx.lookMove = e; return [e]; }
    if (ctx.look && (m = t.match(rx(`^(?:choose|reveal|search for) (up to )?${N} (.*?)(?:cards?|units?|orders?)? from among (?:them|it)`)))) { ctx.look.pick = toNum(m[2]); ctx.look.upTo = !!m[1]; ctx.look.filter = filt(m[3]); return []; }
    if (ctx.look && /^(reveal (it|them),? and )?(put (it|them) into (your )?hand|call (it|them) to( an open)? \(rc\)|put (it|them) into (your )?soul|put (it|them) into (your )?drop|put (it|them) on the (top|bottom) of (your|the) deck)/i.test(t)) {
      const to = /hand/i.test(t) ? "hand" : /\(rc\)/i.test(t) ? "RC" : /soul/i.test(t) ? "soul" : /drop/i.test(t) ? "drop" : /bottom/i.test(t) ? "deckBottom" : "deckTop";
      const L = ctx.look;
      const e = { type: "move", from: "deckTop", look: L.n, ...(L.count ? { lookCount: L.count } : {}), n: L.pick || 1, upTo: L.upTo !== false, to, filter: L.filter, reveal: /reveal/i.test(t), rest: "shuffle" };
      ctx.lookMove = e;
      return [e];
    }
    if (ctx.pick && /^put (it|them) on the top or bottom of (your|the) deck/i.test(t)) { const P = ctx.pick; ctx.pick = null; return [{ type: "move", from: P.from, to: "deckBottom", n: P.n, upTo: P.upTo, filter: P.filter }]; }
    if (ctx.look && (m = t.match(rx(`^put (up to )?${N} (.*?)cards? from among them (into (your )?(hand|soul|drop)|on the (top|bottom) of (your|the) deck)`)))) {
      const L = ctx.look;
      const to = /hand/i.test(m[4]) ? "hand" : /soul/i.test(m[4]) ? "soul" : /drop/i.test(m[4]) ? "drop" : /bottom/i.test(m[4]) ? "deckBottom" : "deckTop";
      const e = { type: "move", from: "deckTop", look: L.n, ...(L.count ? { lookCount: L.count } : {}), n: toNum(m[2]), upTo: !!m[1], to, filter: filt(m[3]), rest: "shuffle" };
      ctx.lookMove = e;
      return [e];
    }
    if (ctx.lookMove && /^discard the rest$/i.test(t)) { ctx.lookMove.rest = "drop"; return []; }
    if (ctx.look && ctx.look.pick && /^discard (it|them)$/i.test(t)) { const L = ctx.look; const e = { type: "move", from: "deckTop", look: L.n, ...(L.count ? { lookCount: L.count } : {}), n: L.pick, upTo: L.upTo !== false, to: "drop", filter: L.filter, rest: "shuffle" }; ctx.lookMove = e; return [e]; }
    if (ctx.look && (m = t.match(rx(`^search for (up to )?${N} (.*?)(?:cards?|units?)?(?: with (?:"[^"]+"(?:,? or )?)+ in (?:its|their) card names?)?$`)))) {
      ctx.look.pick = toNum(m[2]); ctx.look.upTo = !!m[1]; ctx.look.filter = filt(t.replace(/^search for (up to )?\S+ /i, "")); return [];
    }
    if (ctx.lookMove && /^discard the rest of the revealed cards$/i.test(t)) { ctx.lookMove.rest = "drop"; return []; }
    if (ctx.lookMove && /^put the rest of the revealed cards (into (your )?(soul|drop|hand)|on the (top|bottom) of (your|the) deck)$/i.test(t)) { ctx.lookMove.rest = /soul/i.test(t) ? "soul" : /drop/i.test(t) ? "drop" : /bottom/i.test(t) ? "bottom" : /top/i.test(t) ? "top" : "shuffle"; return []; }
    // "reveal them, choose a card from among the revealed cards" / "choose up to one of the revealed cards"
    if (ctx.look && /^reveal them$/i.test(t)) { ctx.look.reveal = true; return []; }
    if (ctx.look && (m = t.match(rx(`^choose (up to )?${N} (.*?)(?:cards? )?(?:from among the revealed cards|of the revealed cards)$`)))) { ctx.look.pick = toNum(m[2]); ctx.look.upTo = !!m[1]; ctx.look.filter = filt(m[3] || ""); return []; }
    if (ctx.lookMove && /^put the rest (on the (top or )?(bottom|top) of (your|the) deck|into (your )?(drop|soul))/i.test(t)) {
      ctx.lookMove.rest = /bottom/i.test(t) ? "bottom" : /top/i.test(t) ? "top" : /drop/i.test(t) ? "drop" : "soul";
      return [];
    }
    if (/^shuffle (your|the) deck$/i.test(t)) return [];
    if (ctx.last && /^(put|return) (it|them|that unit|those units) (into (your |his or her |their )?(soul|hand|drop)|to (your |his or her |their |its owner'?s )?hand|on the (top|bottom) of (your|his or her|their|the) deck)/i.test(t)) {
      const L = ctx.last, opp = /Opp/.test(L.target || "");
      const to = /soul/i.test(t) ? "soul" : /hand/i.test(t) ? "hand" : /drop/i.test(t) ? "drop" : /bottom/i.test(t) ? "deckBottom" : "deckTop";
      return [{ type: "move", from: opp ? (/Front/.test(L.target) ? "oppFrontRC" : "oppRC") : /Front/.test(L.target || "") ? "myFrontRC" : /Back/.test(L.target || "") ? "myBackRC" : "myRC", to, n: L.all ? 1 : L.n || 1, all: !!L.all, upTo: !!L.upTo, filter: L.filter, ...(L.nCount ? { nCount: L.nCount } : {}) }];
    }
    if (/^reveal it(,| and)?$|^reveal it to your opponent$/i.test(t)) return [];
    // search the deck
    if ((m = t.match(rx(`^search (your deck |your deck and drop |your deck or drop (?:zone )?|your deck and drop zone |your deck or hand |your hand or deck )for (up to )?${N} ((?:"[^"]*"|[^"])*?)(?:cards?|units?|orders?)?(?: from your deck)?(?:,|$)`)))) { ctx.search = { n: toNum(m[3]), upTo: !!m[2], filter: filt(m[4]), from: /hand/i.test(m[1]) ? "deck|hand" : /drop/i.test(m[1]) ? "deck|drop" : "deck" }; return []; }
    if (ctx.search && /^discard (it|them)$/i.test(t)) { const S2 = ctx.search; ctx.search = null; return [{ type: "move", from: "deck", to: "drop", n: S2.n, upTo: true, filter: S2.filter }]; }
    if (ctx.search && /^(reveal (it|them)(,| and| to your opponent,? and)? )?(put (it|them) into (your )?hand|call (it|them) to( an open| separate| separate open| open)? \(rc\)|put (it|them) into (your )?soul)/i.test(t)) {
      const s = ctx.search; ctx.search = null;
      return [{ type: "move", from: s.from || "deck", to: /hand/i.test(t) ? "hand" : /\(rc\)/i.test(t) ? "RC" : "soul", n: s.n, upTo: true, filter: s.filter, reveal: /reveal/i.test(t) }];
    }
    // round 8: "choose a card from your hand or drop", "choose up to five cards in total from your hand and drop zone"
    if ((m = t.match(rx(`^choose (up to )?(?:a total of )?${N} (.*?)(?:cards?|units?)?(?: in total)? from your (${ZL})`)))) {
      let tail = t.slice(m[0].length);
      const after = tail.match(/^\s*(with (?:"[^"]+"(?:,? or )?)+ in (?:its|their) card names?|named "[^"]+"|with the \[[A-Za-z !']+\] ability(?: other than "[^"]+")?|with (?:a )?grade (?:less than or equal to|lower than|less than|equal to) (?:your|the) vanguard(?:'?s grade)?|with only <[^>]+> for its clans?|with a different card name from this (?:unit|card)(?: and (?:a )?grade less than or equal to your vanguard)?)/i);
      if (after) tail = tail.slice(after[0].length);
      ctx.pick = { from: zonesOf(m[4]), n: toNum(m[2]), upTo: !!m[1], filter: { ...(filt(m[3]) || {}), ...(after ? filt(after[1]) || {} : {}) } };
      if (!tail.trim()) return [];
      return effectOf(tail.replace(/^,?\s*(and )?/, ""), ctx);
    }
    if ((m = t.match(/^choose any number of (.*?)(?:cards?|units?)? from your (soul|drop(?: zone)?|hand|damage zone|bind zone)$/i))) { ctx.pick = { from: { soul: "soul", drop: "drop", "drop zone": "drop", hand: "hand", "damage zone": "damage", "bind zone": "bind" }[m[2].toLowerCase()], n: 99, upTo: true, filter: filt(m[1] || "") }; return []; }
    // choose … from your drop / soul / damage zone / hand → hand / RC / soul / deck
    if ((m = t.match(rx(`^choose (up to )?${N} (.*?)(?:cards?|units?)? from (your |your opponent'?s |)(drop( zone)?|soul|damage zone|hand|bind zone|ride deck)`)))) {
      const zone = m[5].toLowerCase() === "ride deck" ? "rideDeck" : m[5].toLowerCase().replace(" zone", "");
      let tail = t.slice(m[0].length);
      // the filter may come after the zone: "from your soul with "Silver Thorn" in its card name"
      const after = tail.match(/^\s*(with (?:"[^"]+"(?:,? or )?)+ in (?:its|their) card names?|named "[^"]+"|with the \[[A-Za-z !']+\] ability(?: other than "[^"]+")?|with (?:a )?grade (?:less than or equal to|lower than|less than|equal to) (?:your|the) vanguard(?:'?s grade)?|with only <[^>]+> for its clans?|with a different card name from this (?:unit|card)(?: and (?:a )?grade less than or equal to your vanguard)?)/i);
      if (after) tail = tail.slice(after[0].length);
      ctx.pick = { from: (/opponent/i.test(m[4]) ? "opp" + zone[0].toUpperCase() + zone.slice(1) : zone).replace(/^oppDrop$/, "oppDrop"), n: toNum(m[2]), upTo: !!m[1], filter: { ...(filt(m[3]) || {}), ...(after ? filt(after[1]) || {} : {}) } };
      if (!tail.trim()) return [];
      return effectOf(tail.replace(/^,?\s*(and )?/, ""), ctx);
    }
    if (ctx.pick && /^arm (it|them) to (?:your vanguard|this unit|one of your vanguards)$/i.test(t)) { const P = ctx.pick; ctx.pick = null; return [{ type: "move", from: P.from, to: "arms", n: P.n, upTo: P.upTo, filter: { ...P.filter, arms: true } }]; }
    // "arm one to your vanguard from among them, and put the rest into soul"
    if (ctx.pick && /^arm one to your vanguard from among them$/i.test(t)) { const P = ctx.pick; ctx.pick = null; const e = { type: "move", from: P.from, to: "arms", n: P.n, upTo: P.upTo, filter: { ...P.filter, arms: true }, armOne: "drop" }; ctx.armMove = e; return [e]; }
    if (ctx.armMove && /^put the rest into (?:your )?(soul|drop|hand)$/i.test(t)) { ctx.armMove.armOne = t.match(/(soul|drop|hand)$/i)[1].toLowerCase(); ctx.armMove = null; return []; }
    if (ctx.pick && /^return (it|them) to (your )?hand$/i.test(t)) { const P = ctx.pick; ctx.pick = null; return [{ type: "move", from: P.from, to: "hand", n: P.n, upTo: P.upTo, filter: P.filter, ...(P.fromLast ? { fromLast: true } : {}) }]; }
    if (ctx.pick && /^(reveal it,? and )?(put (it|them) into (your |the )?(hand|soul|drop)|call (it|them) to( an open| separate open| separate| open| an?)? \(rc\)|put (it|them) on the (top|bottom) of (your|the) deck|bind (it|them)|put (it|them) into (your |the )?damage zone|put (it|them) into (your |the )?order zone)/i.test(t)) {
      const P = ctx.pick; ctx.pick = null;
      const to = /order zone/i.test(t) ? "orderZone" : /hand/i.test(t) ? "hand" : /\(rc\)/i.test(t) ? "RC" : /soul/i.test(t) ? "soul" : /bottom/i.test(t) ? "deckBottom" : /top/i.test(t) ? "deckTop" : /bind/i.test(t) ? "bind" : /damage/i.test(t) ? "damageUp" : "drop";
      return [{ type: "move", from: P.from, to, n: P.n, upTo: P.upTo, filter: P.filter, ...(P.fromLast ? { fromLast: true } : {}), ...(P.eventCard ? { eventCard: true } : {}), ...(P.eventCards ? { eventCards: true } : {}) }];
    }
    if (ctx.pick && /^(?:put (it|them) (?:into|in) (?:your |the )?order zone|call (it|them) to \(gc\)( as \[rest\])?)$/i.test(t)) { const P = ctx.pick; ctx.pick = null; return [{ type: "move", from: P.from, to: /\(gc\)/i.test(t) ? "GC" : "orderZone", n: P.n, upTo: P.upTo, filter: P.filter, ...(P.fromLast ? { fromLast: true } : {}) }]; }
    if (ctx.look && /^(?:put (it|them) (?:into|in) (?:your |the )?order zone|call (it|them) to \(gc\))$/i.test(t)) { const L = ctx.look; const e = { type: "move", from: "deckTop", look: L.n, ...(L.count ? { lookCount: L.count } : {}), n: L.pick || 1, upTo: L.upTo !== false, to: /\(gc\)/i.test(t) ? "GC" : "orderZone", filter: L.filter, rest: "shuffle" }; ctx.lookMove = e; return [e]; }
    if (ctx.search && /^(?:reveal (it|them),? and )?put (it|them) (?:into|in) (?:your |the )?order zone$/i.test(t)) { const s2 = ctx.search; ctx.search = null; return [{ type: "move", from: s2.from || "deck", to: "orderZone", n: s2.n, upTo: true, filter: s2.filter }]; }
    if (/^imprisons? (it|them|that unit|those units) in your prison$/i.test(t) && (ctx.pick || ctx.last)) {
      if (ctx.pick) { const P = ctx.pick; ctx.pick = null; return [{ type: "move", from: P.from, to: "prison", n: P.n, upTo: P.upTo, filter: P.filter }]; }
      const L = ctx.last; return [{ type: "move", from: /Front/.test(L.target || "") ? "oppFrontRC" : "oppRC", to: "prison", n: L.n || 1, upTo: !!L.upTo, filter: L.filter }];
    }
    if (/^(?:you )?activate persona ride$/i.test(t)) return [{ type: "personaRide" }];
    if (ctx.pick && /^(heal (it|them))$/i.test(t)) { const P = ctx.pick; ctx.pick = null; return [{ type: "move", from: "damage", to: "drop", n: P.n }]; }
    if (ctx.pick && /^discard (it|them)$/i.test(t)) { const P = ctx.pick; ctx.pick = null; return [{ type: "move", from: P.from, to: "drop", n: P.n, upTo: P.upTo, filter: P.filter }]; }
    if (ctx.pick && /^put (it|them) into (your )?drop$/i.test(t)) { const P = ctx.pick; ctx.pick = null; return [{ type: "move", from: P.from, to: "drop", n: P.n, upTo: P.upTo, filter: P.filter }]; }
    if ((m = t.match(rx(`^discard ${N} (.*?)cards? from your hand`)))) return [{ type: "move", from: "hand", to: "drop", n: toNum(m[1]), filter: filt(m[2]) }];
    if (/^bind (it|them)$/i.test(t) && ctx.pick) { const P = ctx.pick; ctx.pick = null; return [{ type: "move", from: P.from, to: "bind", n: P.n, upTo: P.upTo, filter: P.filter }]; }
    if ((m = t.match(/^call this card to (a |an |your )?(back row |front row )?(open )?\(rc\)( as \[rest\])?/i))) return [{ type: "move", from: "self", to: "RC", ...(m[4] ? { asRest: true } : {}) }];
    if ((m = t.match(rx(`^your opponent chooses (up to )?${N} (.*?)cards? from (his or her|their) (hand|drop|soul|damage zone)$`)))) { ctx.pick = { from: "opp" + m[5][0].toUpperCase() + m[5].slice(1).replace(" zone", ""), n: toNum(m[2]), upTo: !!m[1], filter: filt(m[3]), chooser: "opp" }; return []; }
    if ((m = t.match(rx(`^your opponent chooses (up to )?${N} of (his or her|their) (.*?)rear-guards?$`)))) { ctx.pick = { from: "oppRC", n: toNum(m[2]), upTo: !!m[1], filter: filt(m[4]), chooser: "opp" }; return []; }
    if (ctx.pick && ctx.pick.chooser === "opp" && /^(discards?|retires?|puts?|binds?) (it|them)( into (his or her|their) (soul|drop|hand))?/i.test(t)) {
      const P = ctx.pick; ctx.pick = null;
      return [{ type: "move", from: P.from, to: /soul/i.test(t) ? "soul" : /hand/i.test(t) ? "hand" : /bind/i.test(t) ? "bind" : "drop", n: P.n, upTo: P.upTo, filter: P.filter, chooser: "opp" }];
    }
    // call from hand
    if ((m = t.match(rx(`^call (up to )?${N} (.*?)(?:cards?|units?)? from (your )?hand to \\(rc\\)`)))) return [{ type: "callFromHand", n: toNum(m[2]), filter: filt(m[3]) }];
    // top of the deck → soul / damage / drop
    if ((m = t.match(rx(`^put the top (${N} )?cards? of your deck into (your |the )?(soul|drop zone|drop|damage zone)`)))) return [{ type: "move", from: "deckTop", look: m[2] ? toNum(m[2]) : 1, n: m[2] ? toNum(m[2]) : 1, all: true, to: /soul/i.test(m[4]) ? "soul" : /drop/i.test(m[4]) ? "drop" : "damageUp" }];
    if (/^put this (unit|card) on the bottom of (your |the )?deck/i.test(t)) return [{ type: "move", from: "self", to: "deckBottom" }];
    if ((m = t.match(rx(`^put (this unit|this card) into (your )?(soul|hand|drop)`)))) return [{ type: "move", from: "self", to: m[3].toLowerCase() }];
    if ((m = t.match(/^return (this unit|this card) to (your )?hand/i))) return [{ type: "move", from: "self", to: "hand" }];
    if ((m = t.match(/^put (it|them|that unit) on the (top|bottom) of (your|the|his or her|their) deck/i)) && ctx.last) return [{ type: "move", from: ctx.last.target && ctx.last.target.includes("Opp") ? "oppRC" : "myRC", to: m[2].toLowerCase() === "top" ? "deckTop" : "deckBottom", n: ctx.last.n || 1, filter: ctx.last.filter }];
    // restrictions / rules
    if (/cannot be hit/i.test(t)) return [{ type: "cantBeHit" }];
    if ((m = t.match(/^your opponent cannot call (.*?)(?:cards?|units?) (from (his or her |their )?hand )?to \(gc\)/i))) return [{ type: "playerRule", who: "opp", what: "cantGuard", dur, filter: filt(m[1]) }];
    if (/^your opponent cannot intercept/i.test(t)) return [{ type: "playerRule", who: "opp", what: "cantIntercept", dur }];
    if (/^(?:your opponent )?cannot play blitz orders$/i.test(t)) return [{ type: "playerRule", who: "opp", what: "cantBlitz", dur }]; // "…, your opponent cannot intercept, and cannot play blitz orders"
    // "choose one of your vanguard's [AUTO] abilities, and reduce its next [Counter-Blast] cost you pay by ①"
    if ((m = t.match(/^reduce its next \[counter-blast\] cost you pay by ([①②③]|\d)/i)) && (ctx.vcAbility || (ctx.last && ctx.last.target === "vc"))) return [{ type: "cbDiscount", n: { "①": 1, "②": 2, "③": 3 }[m[1]] || +m[1] || 1, forCard: "vc" }];
    if (/^choose one of your vanguard'?s \[auto\] abil(?:ity|ities|ties)$/i.test(t)) { ctx.vcAbility = true; return []; }
    // "during the ride phase of your next turn, when you would ride from ride deck, you can ride without discarding a card from hand"
    if ((m = t.match(/^you can ride with "?\[soul-blast (\d+)\]"? instead of "?choose a card from hand,? and discard it"?$/i))) return [{ type: "rideAltSB", n: +m[1] }]; // [CONT](VC)
    if (/^you also perform drive checks for the battles your rear-guards attack$/i.test(t)) return [{ type: "rgDrive" }];
    // round H
    if (/^when this unit would attack a rear-guard, this unit battles all of your opponent'?s rear-guards in the same column as that unit$/i.test(t) || /^this unit battles all of your opponent'?s rear-guards in the same column as that unit$/i.test(t)) return [{ type: "columnBattle" }];
    if (/^when this unit would attack a rear-guard$/i.test(t)) return []; // (the next clause says what happens)
    if (/^call this card to (?:the |a )?back row \(RC\) in the same column as that unit$/i.test(t)) return [{ type: "move", from: "self", to: "RCcolBack", colOfEvent: true }];
    if (ctx.pick && /^call them each to an? \(RC\) in the same column$/i.test(t)) { const P2 = ctx.pick; ctx.pick = null; return [{ type: "move", from: P2.from, to: "RCpairCol", n: P2.n, upTo: P2.upTo, filter: P2.filter }]; }
    if (/^put all of the called units into (?:your )?soul$/i.test(t)) return [{ type: "move", from: "myRC", fromLast: true, all: true, to: "soul" }];
    if (/^when your opponent'?s drive check would next reveal a <critical>$/i.test(t)) { ctx.nullify = true; return []; }
    if (ctx.nullify && /^choose one of those trigger effects$/i.test(t)) return [];
    if (ctx.nullify && /^nullify it$/i.test(t)) { ctx.nullify = false; return [{ type: "nullifyCrit" }]; }
    if (/^choose a card from among the discarded cards$/i.test(t)) { ctx.pick = { from: "drop", n: 1, upTo: true, eventCards: true }; return []; }
    if (ctx.pick && ctx.pick.eventCards && /^put it on the bottom of (?:the|your) deck$/i.test(t)) { ctx.pick = null; return [{ type: "move", from: "drop", eventCards: true, to: "deckBottom", n: 1, upTo: true }]; }
    if ((m = t.match(/^nullifygive "([^"]+)"$/i))) return [{ type: "nullifyGive", filter: { name: m[1] } }];
    if ((m = t.match(/^bindtier "([^"]+)" (\d+) (\d+) (\d+)$/i))) { // +A to the front row with 1+ such cards in the bind zone, +B instead with N+
      const f = { clan: m[1] }, n = +m[3];
      return [{ type: "power", amount: +m[2], dur: "turn", target: "allFront", ifCond: { type: "all", of: [{ type: "count", what: "myBind", op: "ge", n: 1, filter: f }, { type: "count", what: "myBind", op: "lt", n, filter: f }] } },
        { type: "power", amount: +m[4], dur: "turn", target: "allFront", ifCond: { type: "count", what: "myBind", op: "ge", n, filter: f } }];
    }
    if ((m = t.match(rx(`^reveal up to one of the top ${N} cards of your deck$`)))) return [{ type: "revealLook", look: toNum(m[1]) }];
    if (/^shuffle (?:the|your) deck$/i.test(t) && ctx.revealedLook) return [{ type: "shuffleDeck" }];
    if ((m = t.match(/^choose an? ([A-Z][\w ]*?) from your order zone with a different card name from cards put into soul from the order zone this turn$/))) { ctx.pick = { from: "orderZone", n: 1, upTo: false, filter: { clan: m[1], notOzSouled: true } }; return []; }
    if (ctx.pick && ctx.pick.from === "orderZone" && /^put it into (?:your )?soul$/i.test(t)) { const P2 = ctx.pick; ctx.pick = null; return [{ type: "move", from: "orderZone", to: "soul", n: P2.n, upTo: P2.upTo, filter: P2.filter }]; }
    if ((m = t.match(/^reduce the next number of cards you remove for the cost of that unit'?s abilit(?:y|ies) by (one|two|\d)/i))) return [{ type: "removeDiscount", n: toNum(m[1]) }];
    if (/^double the \[power\] and \[critical\] of all of your front row units/i.test(t)) return [{ type: "double", target: "allFront" }];
    if (/^this unit cannot be boosted$/i.test(t)) return [{ type: "restrict", what: "cantBeBoosted", target: "self", dur }];
    if (/^(?:you may )?call that retired card to \(RC\)$/i.test(t)) return [{ type: "move", from: "drop", eventCard: true, to: "RC", n: 1, upTo: /may/i.test(c) }];
    if (/^you can ride without discarding a card from hand$/i.test(t) && ctx.nextRidePhase) return [{ type: "freeRide" }];
    if (/^during the ride phase of your next turn$|^when you would ride from (?:your )?ride deck$/i.test(t)) { ctx.nextRidePhase = true; return []; }
    if ((m = t.match(/(this unit|it|they) cannot (attack|boost|intercept|be attacked|stand)/i))) return [{ type: "restrict", what: { attack: "cantAttack", boost: "cantBoost", intercept: "cantIntercept", "be attacked": "cantBeAttacked", stand: "cantStand" }[m[2].toLowerCase()], dur, ...(/this unit/i.test(m[1]) ? { target: "self" } : it()) }];
    if (/gets? \[resist\]/i.test(t)) return [{ type: "restrict", what: "resist", dur, ...it({ target: "self" }) }];
    // tokens / tickets / states / ride / misc
    if ((m = t.match(rx(`^call (up to )?${N} "?([^"]+?)"? tokens? to (an open |your )?\\(rc\\)`)))) return [{ type: "token", name: m[3].trim(), n: toNum(m[2]), where: m[4] && /open/i.test(m[4]) ? "empty" : "any" }];
    if ((m = t.match(rx(`^call (up to )?${N} "?([^"]+?)"? tokens? to (?:a |your )?back row center \\(rc\\)`)))) return [{ type: "token", name: m[3].trim(), n: toNum(m[2]), where: "bc" }];
    // "This unit cannot be affected by your opponent's cards": can't be chosen or retired by them (the closest the engine has)
    if (/^this unit cannot be affected by your opponent'?s cards?$/i.test(t)) return [{ type: "restrict", what: "resist", target: "self" }, { type: "restrict", what: "cantBeRetired", target: "self" }];
    // Plant gauge (Estacion): an order puts itself under your Blast token
    if (/^put this card face up as your blast token'?s plant gauge$/i.test(t)) return [{ type: "plantGauge", from: "self" }];
    if ((m = t.match(rx(`^put (an?|${N}) "?([^"]+?)"? tokens? (?:in|into) (?:your )?order zone$`)))) return [{ type: "token", name: m[m.length - 1].trim(), n: /^an?$/i.test(m[1]) ? 1 : toNum(m[1]), where: "orderZone" }];
    if ((m = t.match(/^put an? "?([^"]+?)"? ticket into (your )?hand/i))) return [{ type: "ticket", name: m[1].trim(), n: 1, who: "me" }];
    if ((m = t.match(/(?:it|they|this unit) becomes? (?:in )?(?:the )?\[([^\]]+)\] state/i))) return [{ type: "setState", name: m[1], dur, ...it({ target: "self" }) }];
    if ((m = t.match(/^ride (it|this card) as \[(stand|rest)\]/i))) { const P = ctx.pick; ctx.pick = null; return [{ type: "rideBy", from: P ? P.from : "self", stand: /stand/i.test(m[2]), ...(P && P.filter && Object.keys(P.filter).length ? { filter: P.filter } : {}) }]; }
    if (ctx.pick && /^ride (it|that card)$/i.test(t)) { const P = ctx.pick; ctx.pick = null; return [{ type: "rideBy", from: P.from, ...(P.filter && Object.keys(P.filter).length ? { filter: P.filter } : {}) }]; }
    if (/^heal$/i.test(t)) return [{ type: "heal", n: 1 }];
    return null; // not read
  }

  // split an ability body into clauses: ", and", ", then", ". ", "," but not inside quotes or brackets
  // the clauses in front of an option / tier list: "if …" before the first sentence end are the ability's conditions (read elsewhere); after it they belong to the steps
  function keepLaterIfs(cl) {
    let stop = false;
    return cl.filter((c) => { if (c === "§") { if (stop) return true; stop = true; return false; } return stop || !/^(if|during)\b/i.test(c); });
  }
  function clauses(s) {
    const out = [];
    let depth = 0, q = false, cur = "";
    for (let i = 0; i < s.length; i++) {
      const ch = s[i];
      // a quoted ability ("…gets "[AUTO](RC):… with "X" in its card name, …" until end of turn") may hold quotes of its own:
      // it ends at the quote that is followed by "until", "and", a full stop, a comma or the end
      if (ch === '"' && !q && s[i + 1] === "[" && /^\[(AUTO|ACT|CONT)\]/i.test(s.slice(i + 1, i + 7))) {
        let inner = 0, end = -1;
        for (let j = i + 1; j < s.length; j++) {
          if (s[j] !== '"') continue;
          if (inner % 2 === 0 && /^\s*(?:until\b|and\b|,|\.|$)/i.test(s.slice(j + 1))) { end = j; break; }
          inner++;
        }
        if (end > 0) { cur += s.slice(i, end + 1); i = end; continue; }
      }
      if (ch === '"') q = !q;
      if (!q && (ch === "[" || ch === "(")) depth++;
      if (!q && (ch === "]" || ch === ")")) depth = Math.max(0, depth - 1);
      if (!q && depth === 0 && ch === ",") { out.push(cur); cur = ""; continue; }
      if (!q && depth === 0 && (ch === "." || ch === "!") && (s[i + 1] === " " || i === s.length - 1)) { out.push(cur, "§"); cur = ""; continue; }
      cur += ch;
    }
    out.push(cur);
    // "if A, or B": the "or" part belongs to the condition before it
    const merged = [];
    for (const x of out.map((y) => y.trim()).filter(Boolean)) {
      if (/^or (you|your|if|this|there|it)\b/i.test(x) && merged.length && /^(and )?if\b/i.test(merged[merged.length - 1])) merged[merged.length - 1] += ", " + x;
      else merged.push(x);
    }
    return merged;
  }

  // ---------- one ability ----------
  const ZONES = { vc: "VC", rc: "RC", "vc/rc": "VC/RC", gc: "GC", "vc/rc/gc": "VC/RC", hand: "hand", drop: "drop", "drop zone": "drop", soul: "soul", "damage zone": "damage", damage: "damage", "bind zone": "bind", "g zone": "G", "order zone": "OZ", "crest zone": "crest" };
  function ability(raw, kindHint, extraAbs) {
    if (/^\s*\[Stride\]\s*[-‐－]\s*Stride Step\s*[-‐－]/i.test(norm(raw))) return { kind: "CONT", zone: "G", once: "", conds: [], costs: [], effects: [], keyword: "Stride", strideRule: true };
    // orders: "Play this with [COST][Counter-Blast 1]!" is the cost of playing the order
    let playCosts = [];
    // "If you have a Blast token, when a Plant token would be placed on (RC) by this effect, put it face up as your Blast token's plant gauge instead."
    // "If you rode this unit from hand, this cost is lost. / reduce this [Soul-Blast] cost by ①." in front of the timing
    let costIf = null;
    raw = String(raw).replace(/if you rode this unit from hand, (this cost is lost|reduce this \[(soul-blast|counter-blast|energy-blast)\] cost by ([①②③]|\d+))\.\s*/i, (x, what, kind, k) => {
      costIf = { cond: { type: "rodeFromHand" }, ...(/lost/i.test(what) ? { lose: true } : { reduce: { type: { "soul-blast": "SB", "counter-blast": "CB", "energy-blast": "EB" }[kind.toLowerCase()], n: { "①": 1, "②": 2, "③": 3 }[k] || +k || 1 } }) };
      return "";
    });
    // "You cannot bind cards with the same card name as this card from drop until end of turn." = a once-a-turn limit per name
    let nameTurn = false;
    raw = String(raw).replace(/\s*you cannot (?:bind|use|call) cards with the same card name as this card from (?:your )?drop until end of turn\.?/i, () => { nameTurn = true; return ""; });
    // "If that unit was placed by the ability of your vanguard with "X" in its card name, this cost is reduced by [Counter-Blast 1]."
    raw = String(raw).replace(/\s*if that unit was placed by the ability of your vanguard with "([^"]+)" in its card name, this cost is reduced by \[(counter-blast|soul-blast|energy-blast) (\d+)\]\.?/i, (x, nm, kind, k) => {
      costIf = { cond: { type: "placedBy", filter: { name: nm } }, reduce: { type: { "soul-blast": "SB", "counter-blast": "CB", "energy-blast": "EB" }[kind.toLowerCase()], n: +k } };
      return "";
    });
    // "At the beginning of your next turn, you get "Your grade 3 or greater vanguard with "X" … gets the trigger effect that you nullified …" until end of turn."
    raw = String(raw).replace(/at the beginning of your next turn, you get "your grade 3 or greater vanguard with "([^"]+)" in its card name gets the trigger effect that you nullified[^"]*" until end of turn\.?/i, (x, nm) => `nullifygive "${nm}".`);
    // "Look at the top five cards of your deck, choose up to one card from among them, and reveal it. If you did not reveal a card, shuffle the deck, and draw a card.
    //  If you revealed a card, perform one of the following, and shuffle the deck. ・If the revealed card is A, call it to (RC). ・If the revealed card is B, put it into hand."
    let revealOpts = null;
    raw = String(raw).replace(/look at the top (\w+) cards of your deck, choose up to one card from among them, and reveal it\. if you did not reveal a card, shuffle the deck, and draw a card\. if you revealed a card, perform one of the following, and shuffle the deck\.\s*・\s*if the revealed card is (.+?), (call it to \(RC\)|put it into (?:your )?hand)\.\s*・\s*if the revealed card is (.+?), (call it to \(RC\)|put it into (?:your )?hand)\.?/i, (x, n, a, toA, b, toB) => {
      const kind = (w) => { const f = { ...(filt(w) || {}) }; if (/\bunit card\b/i.test(w)) f.ctype = "anyunit"; if (!Object.keys(f).length) { const mm = w.match(/^an? ([A-Z][\w ]*?) card$/); if (mm) f.clan = mm[1]; } return f; };
      revealOpts = [{ filter: kind(a), to: /\(RC\)/i.test(toA) ? "RC" : "hand" }, { filter: kind(b), to: /\(RC\)/i.test(toB) ? "RC" : "hand" }];
      return `Reveal up to one of the top ${n} cards of your deck.`;
    });
    // "choose an arms card from your drop or a card with … from your drop": one choice of either kind
    raw = String(raw).replace(/choose an arms card from your drop or a card (with the \[[^\]]+\] ability(?: or \[[^\]]+\] ability)*) from your drop/i, (x, w) => "choose one card " + w.replace(/or \[/g, "or the [") + " or arms card from your drop");
    // "up to two Arms cards with different card names"
    let diffNames = false;
    raw = String(raw).replace(/(\barms cards) with different card names/i, (x, a) => { diffNames = true; return a; });
    // "If you chose a card with "X" …, you may [overDress] it on a "Y" on your (RC) instead of calling it."
    let dressAlt = null;
    raw = String(raw).replace(/\s*if you chose a card with "([^"]+)" in its card name, you may \[overDress\] it on a "([^"]+)" on your \(RC\) instead of calling it\.?/i, (x, a, b) => { dressAlt = { filter: { name: a }, on: { name: b } }; return ""; });
    // "perform one of the following, and shuffle the deck. If you went second, perform all of the following instead of one."
    let allIf = null;
    raw = String(raw).replace(/(perform one of the following), and shuffle the deck\.\s*if you went (second|first), perform all of the following instead of one\./i, (x, a, w) => { allIf = { type: w.toLowerCase() === "second" ? "wentSecond" : "wentFirst" }; return a + "."; });
    raw = String(raw).replace(/, or up to one "/gi, ' or up to one "'); // "… from this card, or up to one "X" from among them": one choice
    // a looked-at card goes to (RC) or hand by what it is: the step reads as "… put it into hand" + toIf
    let toIf = null, restDOB = false;
    // "Search your deck or drop for up to a total of two grade 3 or 4 unit cards with different card names and reveal them,
    //  call all revealed grade 3 cards to (RC), and put all revealed grade 4 cards into hand": one search, each card goes by its grade
    raw = String(raw).replace(/search your deck or drop for up to a total of (\w+) grade (\d) or (\d) unit cards(?: with different card names)? and reveal them, call all revealed grade (\d) cards to \(RC\), and put all revealed grade (\d) cards into (?:your )?hand/i,
      (x, n, a, b, toRC) => { toIf = { filter: { gmin: +toRC, gmax: +toRC }, to: "RC" }; return `search your deck or drop for up to ${n} grade ${Math.min(+a, +b)} or greater unit cards, reveal them and put them into hand`; });
    // 'You get "If your bind zone has one or more X cards, all of your front row units get [Power]+5000. If it has three or more X cards, they get [Power]+10000 instead of +5000." until end of turn.'
    raw = String(raw).replace(/you get "if your bind zone has one or more ([\w ]+?) cards, all of your front row units get \[power\]\s*\+\s*(\d+)\. if it has (\w+) or more \1 cards, they get \[power\]\s*\+\s*(\d+) instead of \+\s*\2\.?" until end of turn\.?/i,
      (x, kind, a, n, b) => `bindtier "${kind}" ${a} ${toNum(n)} ${b}.`);
    raw = String(raw)
      .replace(/choose and reveal (up to one .+? from among them), call it to \(RC\) if it is a unit card, and put it into hand if it is a normal order/i, (x, what) => { toIf = { filter: { ctype: "anyunit" }, to: "RC" }; return `choose ${what}, reveal it and put it into hand`; })
      .replace(/reveal it, put it into hand if it is a card with "([^"]+)" in its card name, and call it to \(RC\) if it is not/i, (x, nm) => { toIf = { filter: { nameNot: nm }, to: "RC" }; return "reveal it and put it into hand"; })
      .replace(/\s*you may discard all of the remaining cards\. if you did not discard them, put them on the bottom of the deck in any order\.?/i, () => { restDOB = true; return ""; });
    let plantInstead = false;
    raw = String(raw).replace(/if you have an? blast token, when an? plant token would be placed on \(RC\) by this effect, put it face up as your blast token'?s plant gauge instead\.\s*/i, () => { plantInstead = true; return ""; });
    const text = norm(raw).replace(/play this with \[COST\]\s*\[((?:[^\[\]]|\[[^\]]*\])*)\]\s*!\s*/i, (m0, inner) => { const r = costsIn(inner); if (r.costs.length && !r.unread.length) { playCosts = r.costs; return ""; } return m0; });
    const head = text.match(/^\[(AUTO|ACT|CONT)\]\s*(?:\(([^)]*)\)|\[(soul|hand|drop|drop zone|damage zone|bind zone|g zone)\]|([A-Za-z ]+zone)(?=:))?/i);
    const kind = head ? head[1].toUpperCase() : kindHint || "AUTO";
    const zw = head && (head[2] || head[3] || head[4]);
    const zone = zw ? ZONES[zw.toLowerCase().trim()] : null;
    let rest = head ? text.slice(head[0].length) : text;
    const ab = { kind, zone: zone || (kind === "ORDER" || kind === "BLITZ" ? undefined : "VC"), once: "", conds: [], costs: [...playCosts], effects: [] };
    if (kind === "ORDER" || kind === "BLITZ") delete ab.zone;
    // "[CONT]Back Row (RC):…", "[AUTO]Front Row (RC):…", "Back Row Center (RC):": a rear-guard circle in that row
    const rowM = rest.match(/^\s*(Back Row Center|Back Row|Front Row) \(RC\)\s*:?\s*/i);
    if (rowM) { ab.zone = "RC"; ab.conds.push({ type: "inRow", row: /center/i.test(rowM[1]) ? "bc" : /back/i.test(rowM[1]) ? "back" : "front" }); rest = rest.slice(rowM[0].length); }
    const unread = [];
    if (/this ability may only be used by a card with the same (card )?name once a turn/i.test(rest)) { ab.once = "nameTurn"; rest = rest.replace(/,?\s*this ability may only be used by a card with the same (card )?name once a turn\.?/i, ""); }
    if (/this ability cannot be used for the rest of (that|the) turn/i.test(rest)) { ab.once = "turn"; rest = rest.replace(/,?\s*this ability cannot be used for the rest of (that|the) turn\.?/i, ""); }
    // "(This effect is mandatory)": no "you may"
    if (/\(this (effect|ability) is mandatory\)/i.test(rest)) { ab.forceMandatory = true; rest = rest.replace(/\s*\(this (effect|ability) is mandatory\)\.?/gi, ""); }
    // limits and labels before the colon: [1/Turn] [Limit Break 4] [Generation Break 2] [Divine Skill] …
    const pre = rest.match(/^((?:\s*\[[^\]]*\])*)\s*:?/);
    if (pre) {
      const tags = pre[1];
      if (/\[1\/turn\]/i.test(tags)) ab.once = "turn";
      if (/\[1\/fight\]|\[1\/game\]/i.test(tags)) ab.once = "game";
      if (/\[divine skill\]/i.test(tags)) ab.once = "divine";
      if (/\[unique skill\]/i.test(tags)) ab.once = "unique";
      ab.conds.push(...condsIn(tags).conds);
      rest = rest.slice(pre[0].length).trim();
    }
    rest = rest.replace(/^:\s*/, "");
    // old style cost right after the colon: "[Counter-Blast 1] When this unit attacks, you may pay the cost. If you do, …"
    let m = rest.match(/^\[((?:[^\[\]]|\[[^\]]*\])*)\]\s*/);
    if (m && !/(blast|discard|retire|rest|soul|bind|put|reveal|choose|turn)/i.test(m[1])) m = null;
    if (m) { const r = costsIn(m[1]); ab.costs.push(...r.costs); unread.push(...r.unread); rest = rest.slice(m[0].length); }
    // "[Counter-Blast 1]-card with "X" in its card name]": only cards with that name may be paid (the blast cost gets a filter)
    const named = rest.match(/^[-‐–]\s*cards? with "([^"]+)" in (?:its|their) card names?\]\s*/i);
    if (named) {
      const blast = [...ab.costs].reverse().find((c) => c.type === "CB" || c.type === "SB");
      if (blast) blast.filter = { name: named[1] }; else unread.push(`the cards paid must have "${named[1]}" in their names`);
      rest = rest.slice(named[0].length);
    }
    const vAtt = rest.match(/^during the battle your vanguard attacked,\s*/i);
    if (vAtt) { ab.conds.push({ type: "inBattleAtt" }); rest = rest.slice(vAtt[0].length); }
    // leading "during your (opponent's) turn / main phase / battle phase," before the timing
    const lead = rest.match(/^during your (opponent'?s )?(turn|main phase|battle phase),\s*/i);
    if (lead) { ab.conds.push({ type: lead[1] ? "oppTurn" : /main/i.test(lead[2]) ? "mainPhase" : /battle/i.test(lead[2]) ? "battlePhase" : "myTurn" }); rest = rest.slice(lead[0].length); }
    // timing
    if (kind === "AUTO") {
      const tm = timing(rest);
      if (tm) {
        ab.when = tm.when;
        if (tm.when === "placed") { ab.when = zone === "GC" ? "placedGC" : zone === "VC" ? "placedVC" : zone === "RC" ? "placedRC" : "placed"; if (!zone) ab.zone = "VC/RC"; }
        if (!zone && tm.zoneHint) ab.zone = tm.zoneHint;
        if (tm.whenFrom) ab.whenFrom = tm.whenFrom;
        if (tm.whenFilter) ab.whenFilter = tm.whenFilter;
        for (const k of ["whenColumn", "whenByVC", "whenMin", "whenByCard", "whenRideCost"]) if (tm[k]) ab[k] = tm[k];
        // "when …, during your (opponent's) turn," inside the timing clause
        if (/during your opponent'?s turn/i.test(tm.clause)) ab.conds.push({ type: "oppTurn" });
        else if (/during your turn/i.test(tm.clause)) ab.conds.push({ type: "myTurn" });
        ab.conds.push(...tm.conds);
        rest = tm.rest;
      } else { ab.when = "attack"; unread.push("timing: " + rest.split(",")[0]); }
    }
    rest = rest.replace(/you may pay the cost\.? if you do,?/i, "").replace(/^play this with\s*/i, "").trim();
    // new style cost: [COST][…]
    // a [COST] inside a bullet belongs to that option; one inside a quoted given ability belongs to that ability
    const masked = rest.replace(/"\[(?:AUTO|ACT|CONT)\](?:[^"]|"[^"]*")+?"(?=\s*(?:until\b|and\b|,|\.|$))/gi, (x) => " ".repeat(x.length));
    m = masked.split("・")[0].match(/\[COST\]\s*\[((?:[^\[\]]|\[[^\]]*\])*)\]\s*,?/i);
    if (m) { const at = m.index; m = rest.slice(at).match(/^\[COST\]\s*\[((?:[^\[\]]|\[[^\]]*\])*)\]\s*,?/i); if (m) m.index = at; }
    // "…, and at the end of that battle, [COST][…], and draw a card": the cost is paid then, not when the ability starts
    if (m && /at the end of (?:that|this|the) (?:battle|turn)\s*,?\s*$/i.test(rest.slice(0, m.index))) m = null;
    if (m && /[.!]\s*if you (?:revealed|called|discarded|drew|retired) an? card, or [^.]*$/i.test(rest.slice(0, m.index))) m = null;
    let condText = "";
    if (m) {
      condText = rest.slice(0, m.index);
      const r = costsIn(m[1]);
      rest = rest.slice(m.index + m[0].length);
      // "[COST][Counter-Blast 1] or [Energy-Blast 3]": pay either one
      const alt = rest.match(/^\s*or \[((?:[^\[\]]|\[[^\]]*\])*)\]\s*,?/i);
      const r2 = alt ? costsIn(alt[1]) : null;
      if (alt && r.costs.length && r2.costs.length && !r.unread.length && !r2.unread.length) { ab.costs.push({ type: "oneOf", options: [r.costs, r2.costs] }); rest = rest.slice(alt[0].length); }
      else { ab.costs.push(...r.costs); unread.push(...r.unread.map((u) => "cost: " + u)); }
      // "[COST][Soul-Blast 2] cards with "X" in their card names]" / "[COST][Soul-Blast 1] "X" & reveal …]": the blast only takes those cards (the text's own bracket closes later)
      const blast = [...ab.costs].reverse().find((c) => c.type === "CB" || c.type === "SB");
      const tail = blast && (rest.match(/^\s*[-‐–]?\s*(?:cards?|units?) with "([^"]+)" in (?:its|their) card names?\s*\]\s*,?/i) || rest.match(/^\s*"([^"]+)"\s*(?:&\s*([^\]]+))?\]\s*,?/) || rest.match(/^\s*()&\s*([^\]]+)\]\s*,?/));
      if (tail) {
        if (tail[1]) blast.filter = { name: tail[1] };
        if (tail[2]) { const r3 = costsIn(tail[2]); ab.costs.push(...r3.costs); unread.push(...r3.unread.map((u) => "cost: " + u)); }
        rest = rest.slice(tail[0].length);
      }
    }
    // conditions: only the "if …," clauses that come before the first effect apply to the whole ability
    const cl = clauses(rest.replace(/^\s*[,!.]\s*/, "").replace(/^play this with\s*[,!]?\s*/i, ""));
    const effectClauses = [];
    const isCond0 = (c) => /^(if|during|when|play this (only )?if)\b/i.test(c) && !/^if you (do(?! not)|did(?! not [^,]* this turn)|put|called|retired|drew|revealed|discarded|bound|stood|chose|paid|searched)\b|^if not\b/i.test(c); // "if you did not persona ride / [Counter-Charge] this turn" is a condition
    // "…, and all of your rear-guards have different card names from this card, …": a statement after "and" that reads as a condition
    const stateCond = (c) => !/\b(gets?|draw|call|put|retire|choose|look|search|bind|discard|\[stand\]|\[rest\]|reveal)\b/i.test(c.replace(/\b(was|were) (not )?put\b/gi, "")) && /^(all of your|you (do|did) not|you have|you played|you persona rode|your card|your (opponent'?s )?(vanguard|soul|drop|hand|damage))/i.test(c) && condsIn("if " + c).conds.length > 0;
    const isCond = (c) => isCond0(c) || stateCond(c.replace(/^and\s+/i, ""));
    // text before a [COST] that already does something ("this unit gets +2000, and if …, [COST][…], …"):
    // those effects don't depend on the cost, so they become a separate ability with the same timing
    const preCl = clauses(condText).filter((c) => c !== "§");
    let preEffects = [];
    if (preCl.some((c) => !isCond(c) && !/^(and|then)$/i.test(c) && !/^until end of/i.test(c)) && ab.costs.length) {
      const firstEff = preCl.findIndex((c) => !isCond(c));
      const lastCond = preCl.length - 1 - [...preCl].reverse().findIndex((c) => !isCond(c.replace(/^and\s+/i, "")));
      preEffects = preCl.slice(firstEff, lastCond + 1);
      preCl.splice(firstEff, lastCond + 1 - firstEff);
    }
    let started = false;
    for (const c of [...preCl, ...cl]) {
      if (!started && c === "§") continue;
      const cc = c.replace(/^and\s+/i, "");
      if (!started && isCond(cc)) {
        const r = condsIn(cc);
        if (r.conds.length) { ab.conds.push(...r.conds); continue; }
        if (/^during your turn/i.test(cc)) continue;
      }
      if (c !== "§") started = true;
      effectClauses.push(c);
    }
    if (preEffects.length && extraAbs) {
      const side = { kind, zone: ab.zone, once: "", conds: [], costs: [], effects: [] };
      side.when = ab.when; if (ab.whenFrom) side.whenFrom = ab.whenFrom; if (ab.whenFilter) side.whenFilter = ab.whenFilter;
      side.conds = ab.conds.filter((c) => c.type === "targetVC" || c.type === "limitBreak" || c.type === "genBreak" || c.type === "myTurn");
      side.effects = []; side.costs = []; side.mandatory = true; side.part = true; delete side.unread; // part of the line before (text check pairs it with that line)
      const sctx = {};
      for (const c of preEffects) { const cc = c.replace(/^and\s+/i, ""); if (/^until end of/i.test(cc)) { sctx.dur = durOf(cc); continue; } const es = effectOf(cc, sctx); if (es === null) side.effects.push({ type: "manual", text: c }); else side.effects.push(...es); }
      if (side.effects.length) (ab.siblings = ab.siblings || []).push(side);
    }
    // "choose / perform one of the following ・A ・B": the bullets become options A, B, C…
    const optParts = rest.split(/\s*・\s*/);
    let optClauses = [], tiers = [];
    // "perform all of the following according to the number of cards in your soul. ・5 or more ‐ X ・10 or more ‐ Y": each bullet only when the count is reached
    const tierM = optParts.length > 1 && (optParts[0].match(/perform all of the following according to the number of (?:(.+?) )?(?:cards )?in (your (?:opponent'?s )?(?:soul|drop(?: zone)?|hand|damage zone|bind zone|order zone|g zone))/i) || optParts[0].match(/perform all of the following according to the number of ()(attacks you (?:have )?made this turn)/i) || optParts[0].match(/(?:^|,|\.)\s*(?:and )?perform all of the following()()\.?\s*$/i) || optParts[0].match(/the following effects are active according to the number of (?:(.+?) )?(?:cards )?in (your (?:soul|drop(?: zone)?|hand|damage zone|bind zone|order zone|g zone))/i));
    let tierFilter = null;
    if (tierM && tierM[1] && !/^cards?$/i.test(tierM[1])) tierFilter = filt(tierM[1]) || { clan: tierM[1].replace(/\s*cards?$/i, "").trim() };
    if (tierM) {
      const what = !tierM[2] ? null : /attacks/i.test(tierM[2]) ? "battleNo" : (COUNT_ZONES.find(([re]) => rx(`^${re}$`).test(tierM[2].toLowerCase())) || [])[1] || "mySoul";
      tiers = optParts.slice(1).map((p) => {
        const mm = p.match(/^(\d+|one|two|three|four|five|six|seven|eight|nine|ten)( or more)?(?: [a-z ]+?)?\s*[‐\-–－]\s*([\s\S]*)$/i);
        return mm && what ? { cond: { type: "count", what, op: mm[2] ? "ge" : "eq", n: toNum(mm[1]), ...(tierFilter ? { filter: tierFilter } : {}) }, cl: clauses(mm[3]) } : { cond: null, cl: clauses(p) };
      });
      const before = optParts[0].replace(/,?\s*(?:and\s+)?perform all of the following(?: according to[^.]*)?\.?\s*$/i, "").replace(/,?\s*the following effects are active according to[^.]*\.?\s*$/i, "");
      // "If your order zone only has World cards, the following effects are active …": an "if" in front of the list is the ability's condition
      for (const c of clauses(before)) if (/^if\b/i.test(c)) { const r = condsIn(c); for (const x of r.conds) if (!ab.conds.some((y) => JSON.stringify(y) === JSON.stringify(x))) ab.conds.push(x); }
      effectClauses.splice(0, effectClauses.length, ...keepLaterIfs(clauses(before)));
    }
    if (optParts.length > 1 && /(choose|perform|activate) (one|two|three|\d|up to \w+|any number) of the (following|effects below)/i.test(optParts[0])) {
      const n = toNum((optParts[0].match(/(one|two|three|\d)\s+of the/i) || [])[1] || 1);
      ab.effects.push({ type: "chooseOpts", n });
      optClauses = optParts.slice(1).map((p, i) => ({ letter: "ABCDEF"[i], cl: clauses(p) }));
      // the phrase may be followed by another sentence ("…, and perform one of the following. If your vanguard is grade 3 or greater, …")
      const before = optParts[0].replace(/,?\s*(?:and\s+)?(choose|perform|activate) (one|two|three|\d|up to \w+|any number) of the (following|effects below)[^,.]*(\.\s*|$)/i, (x, a, b, c, end) => (end && end.trim() ? ". " : ""));
      effectClauses.splice(0, effectClauses.length, ...keepLaterIfs(clauses(before)));
    }
    // effects
    const ctx = { unconditional: kind === "CONT" && !ab.conds.length };
    let onlyIf = "", onlyFilter = null;
    let later = "", ifCond = null;
    for (const c of effectClauses) {
      if (c === "§") { ifCond = null; onlyIf = ""; later = ""; continue; }
      let t = c.replace(/^(and then|and|then|also)\s+/i, "");
      if (/^(and|then|and then|also)$/i.test(c)) continue;
      // "at the end of that battle / turn, …": the following steps happen then
      const lt = t.match(/^at the end of (that|this|the) (battle|turn)$/i) || t.match(/^at the (?:beginning|start) of the end phase of (that|this) (turn)$/i);
      if (lt) { later = lt[2].toLowerCase(); continue; }
      // "If the revealed card is a <Royal Paladin>, …": the following steps need the revealed card to match
      const rvl = t.match(/^if (?:the revealed card|the card revealed(?: by this effect)?|that card|it) is (not )?(?:an? )?(.+?)$/i) || t.match(/^if (?:it|that card) (isn'?t)\s*(?:an? )?(.+?)$/i);
      if (rvl && filt(rvl[2]) && Object.keys(filt(rvl[2])).length) { onlyIf = rvl[1] ? "noMatch" : "match"; onlyFilter = filt(rvl[2]); continue; }
      // "…, and if your opponent's vanguard is grade 3 or greater, …": a condition for the following steps
      if (/^if\b/i.test(t) && !/^if you (do|did(?! not [^,]* this turn)|put|called|retired|drew|revealed|discarded|bound|stood|chose|paid|searched|rode|imprisoned|healed)\b/i.test(t)) {
        const r = condsIn(t);
        if (r.conds.length === 1) { ifCond = r.conds[0]; continue; }
      }
      // "until end of turn, this unit gets …": the duration comes first
      if (/^(until end of (turn|that battle|the battle|your opponent'?s (?:next )?turn|your next turn|the fight|this fight))$/i.test(t)) { ctx.dur = durOf(t); continue; }
      if (/^if no (?:units?|cards?) (?:were|was) (?:retired|discarded|bound|called)$/i.test(t)) { onlyIf = "didNot"; continue; }
      const wasM = t.match(/^if an? (.+?) was (?:discarded|retired|revealed|bound|put into [a-z ]+|\[soul-charge\]d?|soul-charged|called)(?: (?:by|with) this effect)?$/i);
      if (wasM && filt(wasM[1]) && Object.keys(filt(wasM[1])).length) { onlyIf = "match"; onlyFilter = filt(wasM[1]); continue; }
      if (/^if you \[stand\] (?:this unit|it)$/i.test(t)) { onlyIf = "did"; continue; }
      // "If you revealed a card, or you have a vanguard with …, …": either the step before did something, or the condition holds
      if (/^if you \w+ an? card, or /i.test(t)) { const r = condsIn(t); if (r.conds.length === 1 && r.conds[0].type === "any") { ifCond = r.conds[0]; continue; } }
      // "…, if your opponent's vanguard is grade 3 or greater, and you did not persona ride this turn, …": both
      if (ifCond && /^and\s/i.test(c) && stateCond(t.replace(/^and\s+/i, ""))) { ifCond = { type: "all", of: [ifCond, ...condsIn("if " + t.replace(/^and\s+/i, "")).conds] }; continue; }
      const iff = t.match(/^if you (do|did|put|called|retired|drew|revealed|discarded|bound|stood|chose|paid|searched|rode|imprisoned|healed)( not)?\b[^,]*?(?=,|$)/i);
      if (iff && /^if you (do|did)( not)?$/i.test(iff[0])) { onlyIf = iff[2] ? "didNot" : "did"; t = t.slice(iff[0].length).replace(/^,?\s*/, ""); if (!t) continue; }
      else if (iff) { onlyIf = iff[2] ? "didNot" : "did"; t = t.slice(iff[0].length).replace(/^,?\s*/, ""); if (!t) continue; }
      // a quoted ability given to units: "… gets "[AUTO](RC):…" until end of turn"
      const q = t.match(/gets? "(\[(AUTO|ACT|CONT)\](?:[^"]|"[^"]*")+?)"(?=\s*(?:until\b|and\b|,|\.|$))/i); // inner "names" allowed
      if (q) {
        const g = ability(q[1], undefined, extraAbs);
        g.granted = true;
        extraAbs.push(g);
        // "…, call it to (RC), and it gets "[ACT]…"": "it" is the called unit
        const prevE = ab.effects[ab.effects.length - 1];
        const calledIt = !ctx.last && /^(?:and )?it gets/i.test(t) && prevE && ((prevE.type === "move" && prevE.to === "RC") || prevE.type === "token");
        const outside = t.replace(q[0], ""); // "this unit" inside the given ability's own text doesn't count
        ab.effects.push({ type: "grant", ability: -extraAbs.length, dur: durOf(t), ...(/this unit/i.test(outside) ? { target: "self" } : calledIt ? { target: "thatUnit" } : ctx.last || { target: "self" }) });
        const powerToo = t.replace(q[0], "");
        const more = /\[(Power|Critical)\]/i.test(powerToo) ? effectOf(powerToo, ctx) : [];
        if (more) ab.effects.push(...more);
        continue;
      }
      const qa = t.match(/^"(\[(AUTO|ACT|CONT)\][\s\S]*)"\.?$/i);
      if (qa) {
        const g = ability(qa[1], undefined, extraAbs);
        g.granted = true;
        extraAbs.push(g);
        ab.effects.push({ type: "grant", ability: -extraAbs.length, dur: ctx.dur || "turn", ...(ctx.last ? { ...ctx.last } : { target: "self" }) });
        continue;
      }
      // orders: "Play this with [COST][Counter-Blast 1]!" is the cost of playing it
      const ptw = t.match(/^play this with \[COST\]\s*\[((?:[^\[\]]|\[[^\]]*\])*)\]\s*!?$/i);
      if (ptw) {
        const r = costsIn(ptw[1]);
        if (r.costs.length && !r.unread.length) { if (!ab.effects.length) ab.costs.push(...r.costs); else ab.effects.push({ type: "payCost", costs: r.costs }); continue; }
      }
      // a second cost in the middle: "If you persona rode this turn, [COST][put a card from hand into soul], until end of turn, …"
      const pcm = t.match(/^\[COST\]\s*\[((?:[^\[\]]|\[[^\]]*\])*)\]\s*,?\s*(?:and\s+)?([\s\S]*)$/i);
      if (pcm) {
        const r = costsIn(pcm[1]);
        // "[COST][Counter-Blast 1] or [Energy-Blast 3], …": either one
        const orM = pcm[2].match(/^or \[((?:[^\[\]]|\[[^\]]*\])*)\]\s*,?\s*(?:and\s+)?([\s\S]*)$/i);
        const r2 = orM ? costsIn(orM[1]) : null;
        if (orM && r.costs.length && r2.costs.length && !r2.unread.length) { r.costs = [{ type: "oneOf", options: [r.costs, r2.costs] }]; pcm[2] = orM[2]; }
        if (r.costs.length && !r.unread.length) {
          const step = { type: "payCost", costs: r.costs };
          if (ifCond) step.ifCond = ifCond;
          if (onlyIf) step.onlyIf = onlyIf;
          if (later) step.later = later;
          ab.effects.push(step);
          onlyIf = "did"; // the rest of the sentence needs the cost paid
          if (!pcm[2].trim()) continue;
          t = pcm[2].trim();
          if (/^(until end of (turn|that battle|the battle|your opponent'?s (?:next )?turn|your next turn))$/i.test(t)) { ctx.dur = durOf(t); continue; }
        }
      }
      // "If you persona rode this turn, choose two instead of one": the earlier choice picks more
      const inst2 = t.match(/^choose (two|three) instead of one$/i);
      const prevPick = inst2 && [...ab.effects].reverse().find((e) => e.type === "chooseColumn");
      if (prevPick) { prevPick.more = { n: toNum(inst2[1]), ...(ifCond ? { cond: ifCond } : {}) }; continue; }
      // "If you have six or more plant gauges, look at the top five cards instead of three cards": the look before sees more (checked when it happens)
      const lookInst = t.match(rx(`^look at the top ${N} cards instead of ${N} cards?$`)) || t.match(rx(`^look at (all) of (?:the|your) deck instead of (?:the top )?${N} cards?$`));
      const prevLook = lookInst && [...ab.effects].reverse().find((e) => e.look);
      if (prevLook) { prevLook.lookMore = { ...(/^all$/i.test(lookInst[1]) ? { all: true } : { n: toNum(lookInst[1]) }), ...(ifCond ? { cond: ifCond } : {}) }; continue; }
      if (/^when you would look at the deck by this ability$/i.test(t)) continue; // the "instead" step that follows says what changes
      // "If your vanguard is grade 2 or greater, …, when you would call, you may call it as [Stand] instead of [Rest]": the rested call before may stand
      if (/^when you would call$/i.test(t)) continue;
      // "search your deck for up to two cards …, call each of them to (RC) in the same column": both into one column
      const pairMove = /^call (?:each of )?them to \(RC\) in the same column$/i.test(t) && [...ab.effects].reverse().find((e) => e.type === "move");
      if (pairMove) { pairMove.to = "RCpairCol"; continue; }
      const restCall = /^(?:you may )?call it as \[stand\] instead of \[rest\]$/i.test(t) && [...ab.effects].reverse().find((e) => e.asRest);
      if (restCall) { restCall.standIf = ifCond || { type: "myTurn" }; continue; }
      const es0 = effectOf(t, ctx);
      if (es0 === null && /\b(is|are|has|have)\b/i.test(t) && !/\b(gets?|draw|call|put|retire|choose|look|search)\b/i.test(t)) {
        const r2 = condsIn("if " + t);
        if (r2.conds.length) { if (!ab.effects.length) ab.conds.push(...r2.conds); else ifCond = r2.conds[0]; continue; }
      }
      const es = es0;
      if (es === null) { ab.effects.push({ type: "manual", text: c.replace(/^and\s+/i, "") }); continue; }
      for (const e of es) { if (onlyIf) e.onlyIf = onlyIf; if ((onlyIf === "match" || onlyIf === "noMatch") && onlyFilter) e.onlyFilter = onlyFilter; if (later) e.later = later; if (ifCond) e.ifCond = ifCond; ab.effects.push(e); }
      if (es.length) onlyIf = onlyIf && /^(and|then)\b/i.test(c) ? onlyIf : onlyIf; // stays for the rest of the sentence
    }
    for (const o of optClauses) {
      const octx = {};
      let oCond = null; // "・If it is your main phase, draw a card": a condition inside one option
      for (const c of o.cl) {
        if (c === "§") { oCond = null; octx.onlyIf = null; continue; }
        const cc = c.replace(/^(and then|and|then)\s+/i, "");
        if (/^if\b/i.test(cc) && !/^if you (do(?! not have)|did)\b/i.test(cc) && !/^if you (called|revealed|drew|retired|discarded|bound) an? card$/i.test(cc)) { const r = condsIn(cc); if (r.conds.length === 1) { oCond = r.conds[0]; continue; } }
        // "・…, you may call this card to (RC). If you called a card, …": the rest of the option needs that step done
        if (/^if you (do|did|called|revealed|drew|retired|discarded|bound) (an? card|it)?$/i.test(cc.trim()) || /^if you (do|did)$/i.test(cc.trim())) { octx.onlyIf = "did"; continue; }
        if (/^if you did not$/i.test(cc.trim())) { octx.onlyIf = "didNot"; continue; }
        // "・[COST][Soul-Blast 1], and call this card to (RC)": choosing this option pays its cost
        const opc = cc.match(/^\[COST\]\s*\[((?:[^\[\]]|\[[^\]]*\])*)\]\s*,?\s*(?:and\s+)?([\s\S]*)$/i);
        if (opc) {
          const r = costsIn(opc[1]);
          if (r.costs.length && !r.unread.length) {
            ab.effects.push({ type: "payCost", costs: r.costs, must: true, opt: o.letter, ...(oCond ? { ifCond: oCond } : {}) });
            if (!opc[2].trim()) continue;
            const es2 = effectOf(opc[2].trim(), octx);
            if (es2 === null) ab.effects.push({ type: "manual", text: opc[2].trim(), opt: o.letter, onlyIf: "did" });
            else es2.forEach((e) => ab.effects.push({ ...e, opt: o.letter, onlyIf: "did", ...(oCond ? { ifCond: oCond } : {}) }));
            continue;
          }
        }
        const es = effectOf(c, octx);
        if (es === null) ab.effects.push({ type: "manual", text: c, opt: o.letter, ...(oCond ? { ifCond: oCond } : {}) });
        else es.forEach((e) => ab.effects.push({ ...e, opt: o.letter, ...(oCond ? { ifCond: oCond } : {}), ...(octx.onlyIf ? { onlyIf: octx.onlyIf } : {}) }));
      }
    }
    for (const tr of tiers) {
      const tctx = {};
      for (const c of tr.cl) {
        if (c === "§") continue;
        let t = c.replace(/^(and then|and|then)\s+/i, "");
        const pc = t.match(/^\[COST\]\s*\[((?:[^\[\]]|\[[^\]]*\])*)\]\s*,?\s*(?:and\s+)?([\s\S]*)$/i);
        if (pc) { const r = costsIn(pc[1]); if (r.costs.length && !r.unread.length) { ab.effects.push({ type: "payCost", costs: r.costs, ...(tr.cond ? { ifCond: tr.cond } : {}) }); t = pc[2].trim(); if (!t) continue; } }
        if (/^until end of/i.test(t)) { tctx.dur = durOf(t); continue; }
        if (/^if\b/i.test(t) && !/^if you (do|did)\b/i.test(t)) { const r = condsIn(t); if (r.conds.length === 1) { tr.cond = tr.cond ? tr.cond : r.conds[0]; continue; } }
        const es = effectOf(t, tctx);
        if (es === null) ab.effects.push({ type: "manual", text: c, ...(tr.cond ? { ifCond: tr.cond } : {}) });
        else es.forEach((e) => ab.effects.push({ ...e, ...(tr.cond ? { ifCond: tr.cond } : {}) }));
      }
    }
    if (kind === "AUTO" && !/\byou may\b|\[COST\]/i.test(text) && !ab.costs.length) ab.mandatory = true;
    if (ab.forceMandatory) { if (kind === "AUTO") ab.mandatory = true; delete ab.forceMandatory; }
    if (kind === "CONT") {
      ab.effects = ab.effects.map((e) => (e.type === "power" || e.type === "crit") ? (({ dur, ...x }) => x)(e) : e);
    }
    ab.effects = ab.effects.filter((e) => !(e.type === "manual" && !String(e.text || "").replace(/[\s,.!、・]/g, ""))); // nothing left to do by hand
    // merge consecutive manual steps into one
    const merged = [];
    for (const e of ab.effects) {
      const prev = merged[merged.length - 1];
      if (e.type === "manual" && prev && prev.type === "manual") prev.text += ", " + e.text; else merged.push(e);
    }
    ab.effects = merged;
    // a set order whose own text is only "Play this if …!" has nothing more to do when played (its abilities are separate lines)
    const onlyPlayIf = (kind === "ORDER" || kind === "BLITZ") && ab.conds.length && /^play this (only )?if\b/i.test(text.trim()) && !/[.!]\s*\S/.test(text.trim().replace(/[.!]\s*$/, ""));
    if (!ab.effects.length && !unread.length && kind !== "CONT" && !onlyPlayIf && !(playCosts.length && !text.replace(/[\s,.!]/g, "")) && !/^\s*<[^<>]+>\s*$/.test(text)) ab.effects.push({ type: "manual", text: text.replace(/^\[[^\]]*\]\s*(\([^)]*\))?:?/, "").slice(0, 200) });
    // never guess a timing: an AUTO whose timing wasn't read becomes a button with the whole text to do by hand
    if (unread.some((u) => u.startsWith("timing:"))) {
      ab.kind = "ACT";
      delete ab.when; delete ab.mandatory;
      ab.costs = []; ab.conds = [];
      ab.effects = [{ type: "manual", text: "Timing not read, do it at the right moment: " + text.replace(/^\[[^\]]*\]\s*(\([^)]*\))?:?/, "").slice(0, 300) }];
    } else if (unread.length) ab.effects.unshift({ type: "manual", text: "Also pay: " + unread.map((u) => u.replace(/^cost: /, "")).join(" & ") });
    if (unread.length) ab.unread = unread;
    if (plantInstead) ab.effects.forEach((e) => { if (e.type === "token") e.toPlant = true; });
    if (costIf) ab.costIf = costIf;
    const lookStep = [...ab.effects].reverse().find((e) => e.type === "move" && e.look);
    const searchStep = !lookStep && [...ab.effects].reverse().find((e) => e.type === "move" && /deck/.test(String(e.from || "")) && e.to === "hand");
    if ((lookStep || searchStep) && toIf) (lookStep || searchStep).toIf = toIf;
    if (lookStep && restDOB) lookStep.rest = "dropOrBottom";
    if (diffNames) { const e = ab.effects.find((x) => x.type === "move" && x.filter && x.filter.arms); if (e) e.diffNames = true; }
    if (dressAlt) { const e = ab.effects.find((x) => x.type === "move" && x.to === "RC"); if (e) e.dressAlt = dressAlt; }
    if (allIf) { const e = ab.effects.find((x) => x.type === "chooseOpts"); if (e) e.allIf = allIf; }
    if (revealOpts) {
      const at = ab.effects.findIndex((e) => e.type === "revealLook");
      const add = [{ type: "chooseOpts", n: 1, onlyIf: "did", keepLast: true },
        ...revealOpts.map((o, i) => ({ type: "move", from: "deck", fromLast: true, to: o.to, n: 1, filter: o.filter, opt: "AB"[i] })),
        { type: "draw", n: 1, onlyIf: "didNot" }, { type: "shuffleDeck" }];
      if (at >= 0) ab.effects.splice(at + 1, 0, ...add);
    }
    if (nameTurn && !ab.once) ab.once = "nameTurn";
    return ab;
  }

  // ---------- split full text into abilities ----------
  // "[AUTO]…draw a card. [CONT](RC):…" on one line → two abilities (never inside quotes: "gets "[AUTO]…"")
  function splitAbilities(l) {
    const out = [];
    let q = false, start = 0;
    for (let i = 0; i < l.length; i++) {
      if (l[i] === '"') q = !q;
      if (!q && i > start && /^\[(AUTO|ACT|CONT)\]/i.test(l.slice(i, i + 6)) && /[.!)\]]\s*$/.test(l.slice(start, i))) { out.push(l.slice(start, i).trim()); start = i; }
    }
    out.push(l.slice(start).trim());
    return out.filter(Boolean);
  }
  const KEYWORD_LINE = /^(\(.*\)|sentinel\b.*|forerunner\b.*|lord\b.*|\[?resist\]?.*|harmony\b.*|boost|intercept|twin drive!*|triple drive!*|persona ride.*|imaginary gift.*|regalis piece.*|ace unit.*|\[?(x)?overdress\]?.*|\[stride\].*|\[g guardian\].*|\[ultimate stride\].*|-$|.*\(this card is a ticket card.*\))$/i;
  function abilities(text, isOrder) {
    text = norm(text);
    // the Energy Generator crest: the game runs it in Standard (energy charge, up to ten, the energy blast draw)
    if (/put this card into the crest zone/i.test(text) && /up to ten energy/i.test(text)) return [];
    const lines = [], labelOf = new Map();
    for (const raw of text.split("\n")) {
      let l = raw.trim();
      if (!l) continue;
      // a keyword label in front of the ability: "Magia-[AUTO](VC)…", "Operate - [AUTO]Order Zone:…", "Powerful－[AUTO]…", "Time Leap-[ACT]…"
      const lab = l.match(/^(\[DressBoost\]|[^\[・•\n]{2,40}?)\s*[-–－]\s*(?=\[(AUTO|ACT|CONT)\])/i);
      if (lab) { l = l.slice(lab[0].length); labelOf.set(l, lab[1].replace(/[\[\]]/g, "").trim()); }
      // "When this card is placed on a (RC) … during your turn, or discarded from hand while riding … during your turn, X": two timings, the same steps
      const two = l.match(/^(\[AUTO\][^:]*:)\s*(when this card is placed on an? \(RC\) [^,]+?), or (discarded from hand [^,]+?), ([\s\S]+)$/i);
      if (two) { lines.push(`${two[1]}${two[2]}, ${two[4]}`, `${two[1]}When this card is ${two[3]}, ${two[4]}`); continue; }
      if (/^[・•]/.test(l) && lines.length) lines[lines.length - 1] += " ・" + l.replace(/^[・•]\s*/, "");
      else lines.push(...splitAbilities(l));
    }
    const extraAbs = [];
    const out = [];
    // over triggers: "Additional Effect - …" happens when revealed in a drive check (event overDrive)
    const ADD_EFF = /^additional effect\s*(?:\([^)]*\))?\s*[-–－]\s*/i;
    for (const l of lines) {
      if (!ADD_EFF.test(l)) continue;
      const a = ability(l.replace(ADD_EFF, ""), "ORDER", extraAbs);
      Object.assign(a, { kind: "AUTO", when: "overDrive", zone: "trigger", mandatory: !/\byou may\b/i.test(l) });
      out.push(a);
    }
    if (isOrder) {
      // trigger orders: "Play Effect (…) - …" is the order's own text
      const body = lines.filter((l) => !KEYWORD_LINE.test(l) && !/^\[(auto|act|cont)\]/i.test(l) && !ADD_EFF.test(l))
        .map((l) => l.replace(/^play effect\s*(?:\([^)]*\))?\s*[-–－]\s*/i, "")
          // the Arms keyword at the start ("Right Deity Arms - "X"", "<Dragon World> Arms - Vanguard") is a card field, not effect text
          .replace(/^(?:<[^>]+>\s*)?(?:(?:right|left) deity )?arms\s*[-–－]\s*(?:"[^"]+"|vanguard)\s*/i, "")).filter((l) => l.trim()).join(" ");
      const blitz = /blitz order/i.test(text);
      if (body) out.push(ability(body, blitz ? "BLITZ" : "ORDER", extraAbs));
    }
    for (const l of lines) {
      if (!/^\[(auto|act|cont)\]/i.test(l)) continue;
      const before = out.length;
      const body = l.replace(/^\[(auto|act|cont)\]\s*(\([^)]*\))?\s*(\[[^\]]*\])*\s*:?\s*/i, "");
      if (/^(sentinel|forerunner|lord|boost|intercept|resist|harmony|restraint)\b\s*\.?\s*$/i.test(body)) continue; // a keyword: card field
      if (/^[A-Z][A-Za-z!'‐-]{2,20}( \d+)?\s*$/.test(body)) continue;
      // Revelation-(VC/RC) (G era), from the cards' own reminder text: "When this unit is placed on the specified circle, look at the top card of your deck,
      // and you may put that card into your soul. If you do, [Rest] one of your rear-guards"
      // Hollow: "When placed on (RC), you may have it become hollowed. If you do, retire it at the end of turn"
      if (/^hollow\s*(\(|$)/i.test(body)) {
        out.push({ kind: "AUTO", zone: "RC", when: "placedRC", once: "", conds: [], costs: [], keyword: "Hollow",
          effects: [{ type: "hollow" }, { type: "retire", target: "self", onlyIf: "did", later: "turn" }] });
        continue;
      }
      const rv = body.match(/^revelation\s*[-–－]\s*\((VC\/RC|VC|RC)\)/i);
      if (rv) {
        const z = rv[1].toUpperCase();
        out.push({ kind: "AUTO", zone: z, when: z === "VC" ? "placedVC" : z === "RC" ? "placedRC" : "placed", once: "", conds: [], costs: [], keyword: "Revelation",
          effects: [{ type: "move", from: "deckTop", look: 1, n: 1, upTo: true, to: "soul", rest: "top" }, { type: "rest", target: "chooseMyRC", n: 1, onlyIf: "did" }] });
        continue;
      }
      // Legion (G era): "[ACT](VC):[Legion 20000]"Seeker, Light Blaze Dragon"" = if your opponent's vanguard is grade 3 or greater, return four
      // cards from your drop to the deck, search for the named mate and Legion (CR 6.4); the mate's name is the Seek Mate text
      const lg = body.match(/^\[legion (\d+)\]\s*"([^"]+)"\s*$/i);
      if (lg) { out.push({ kind: "ACT", zone: "VC", once: "", conds: [{ type: "oppVcGrade", n: 3 }], costs: [{ type: "dropToTop", n: 4 }], effects: [{ type: "seekMate", text: lg[2] }], legionPower: +lg[1] }); continue; }
      if (/^this card'?s \[auto\] ability can be resolved even if you have resolved a \[?regalis piece\]? ability this fight\.?$/i.test(body)) continue; // card field regalisAgain
      if (/^(?:if you have a vanguard with "[^"]+" in its card name, )?while this card is revealed by an? [\w ]+ card'?s ability, this card is regarded as an? [\w ]+ card\.?$/i.test(body)) continue; // card field alsoClan
      if (/^this card cannot be chosen or moved to other zones by any player'?s card abilities\.?$/i.test(body)) continue; // card field bindLocked
      if (/^this card cannot be bound other than for the cost of your <[^>]+> ability\.?$/i.test(body)) continue; // only its own deck's costs bind it: nothing to do
      if (/^the normal ride of this card from a grade 3 card with an? (?:kai|aichi) icon and a different card name[^.]*also becomes a persona ride\.?$/i.test(body)) continue; // card field personaFromKai
      // deck-building rules and card fields, not abilities: "You may only have one … in a deck", "You may have up to ten energy",
      // "This card cannot be ridden", "This card can only be ridden from a grade 3 with "X" in its card name"
      if (/^you may (only )?have (up to )?[^.]*\b(in (a|your) deck|energy)\.?$/i.test(body)) continue;
      if (/^this card (cannot be ridden|can only be ridden from [^.]*)\.?$/i.test(body)) continue;
      if (/^(hand:\s*)?while (you are )?paying the cost (for|of) \[?stride\]?,? this card gets grade \+\d\.?$/i.test(body)) continue; // card field strideGrade // Legion mate name (the Seek Mate ability carries it) // a keyword label only (Engorge, Blaze, Success 20000…): its effect is in other lines
      // "[CONT](RC):This unit cannot be moved to other circles, and if you have a vanguard with "X", it gets all of the following. ・[CONT]… ・[ACT]…":
      // each bullet is its own ability with that condition
      const allF = l.match(/^(\[CONT\][^:]*:)\s*(.*?),?\s*(?:and )?(if [^・]+?),\s*it gets all of the following\.?\s*・\s*([\s\S]+)$/i);
      if (allF) {
        if (allF[2].trim()) out.push(ability(allF[1] + allF[2].trim() + ".", undefined, extraAbs));
        const cc = condsIn(allF[3]).conds;
        for (const b of allF[4].split(/\s*・\s*/).filter(Boolean)) { const ba = ability(b, undefined, extraAbs); ba.conds = [...cc, ...(ba.conds || [])]; out.push(ba); if (ba.siblings) { out.push(...ba.siblings); delete ba.siblings; } }
        continue;
      }
      const a = ability(l, undefined, extraAbs);
      if (labelOf.has(l)) a.keyword = labelOf.get(l); // "Magia", "Operate", "Powerful"…
      out.push(a);
      if (a.siblings) { out.push(...a.siblings); delete a.siblings; }
      void before;
    }
    // granted abilities go after the normal ones; fix the "ability number" of grant steps
    const all = [...out, ...extraAbs];
    for (const ab of out) for (const e of ab.effects) if (e.type === "grant" && e.ability < 0) e.ability = out.length + (-e.ability);
    for (const ab of extraAbs) for (const e of ab.effects) if (e.type === "grant" && e.ability < 0) e.ability = out.length + (-e.ability);
    return all;
  }

  function parse(text, hint = {}) {
    // the pasted page is read from the original text (norm() trims long reminder text such as "(This card is a ticket card…)")
    const sp = splitStats(text);
    const s = Object.assign(stats(norm(sp.rest)), sp.stats);
    const isOrder = s.type === "order" || /order/i.test(hint.type || "");
    if (isOrder) s.type = "order";
    const rest = sp.rest;
    if (s.type === "g" && !s.gKind) s.gKind = /\[G Guardian\]|Generation Guard|-?Guard Step-/i.test(rest) ? "guardian" : "stride";
    const abs = rest ? abilities(rest, isOrder) : [];
    // a blitz order / ticket: its text is played while guarding (the stat line said so; the ability text doesn't)
    if (s.blitz || /blitz/i.test(hint.type || "")) abs.forEach((a) => { if (a.kind === "ORDER") a.kind = "BLITZ"; });
    // a crest's abilities work from the crest zone (they have no zone of their own in the text)
    if (s.type === "crest" || /crest/i.test(hint.type || "")) abs.forEach((a) => { if (!a.zone || a.zone === "VC") a.zone = "crest"; });
    delete s.blitz;
    return { ...s, abilities: abs };
  }
  return { parse, stats, splitStats, abilities, filt, condsIn, costsIn };
})();

// ---------- CSV ----------
function parseCSV(text) {
  const rows = [];
  let row = [], cell = "", q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) {
      if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') q = false;
      else cell += ch;
    } else if (ch === '"') q = true;
    else if (ch === ",") { row.push(cell); cell = ""; }
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(cell); cell = "";
      if (row.some((c) => c.trim() !== "")) rows.push(row);
      row = [];
    } else cell += ch;
  }
  row.push(cell);
  if (row.some((c) => c.trim() !== "")) rows.push(row);
  if (!rows.length) return [];
  const head = rows[0].map((h) => h.trim().toLowerCase());
  return rows.slice(1).map((r) => Object.fromEntries(head.map((h, i) => [h, (r[i] ?? "").trim()])));
}
const CSV_COLUMNS = ["name", "type", "grade", "power", "shield", "critical", "trigger", "sentinel", "persona", "nation", "race", "image", "text"];

// One CSV row → card object (abilities optionally guessed from the text column)
function cardFromRow(r, guessAbilities) {
  const yes = (v) => /^(1|y|yes|true|x)$/i.test(v || "");
  const trig = (r.trigger || "").toLowerCase().replace(/\s*trigger/, "").trim();
  const type = (r.type || "").toLowerCase().startsWith("order") ? "order" : trig ? "trigger" : "unit";
  const card = {
    name: r.name, type,
    grade: +r.grade || 0, power: +(r.power || "0").replace(/,/g, "") || 0, shield: +(r.shield || "0").replace(/,/g, "") || 0,
    crit: +r.critical || 1, trigger: ["crit", "critical", "front", "draw", "heal", "over"].includes(trig) ? (trig === "critical" ? "crit" : trig) : null,
    sentinel: yes(r.sentinel), persona: yes(r.persona), nation: r.nation || "", race: r.race || "", image: r.image || "", text: r.text || "",
    abilities: [],
  };
  if (guessAbilities && card.text) card.abilities = TextParse.abilities(card.text, type === "order");
  if (/\bsentinel\b/i.test(card.text)) card.sentinel = true;
  return card;
}
