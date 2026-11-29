// Rules engine. All game state lives in S. No DOM access here.
// Actions are async because abilities can stop and ask a player to choose (Game.answer resumes).

const Game = (() => {
  const FRONT = ["fl", "vc", "fr"], BACK = ["bl", "bc", "br"], RC = ["fl", "fr", "bl", "bc", "br"];
  const UNITS = ["vc", ...RC];
  const BACK_OF = { fl: "bl", vc: "bc", fr: "br" };
  const PARTNER = { fl: "bl", bl: "fl", fr: "br", br: "fr" };
  const SLOT_NAME = { vc: "VC", fl: "front-left RC", fr: "front-right RC", bl: "back-left RC", bc: "back-center RC", br: "back-right RC" };
  const slotName = (k) => SLOT_NAME[k] || "accel circle";
  // Each player's circles: the 6 standard ones + accel circles from Accel gifts (front row, rear-guard)
  const accelKeys = (pi) => ((S && S.players[pi].accel) || []).map((a) => a.key);
  const frontOf = (pi) => [...FRONT, ...accelKeys(pi)];
  const rcOf = (pi) => [...RC, ...accelKeys(pi)];
  const unitsOf = (pi) => [...UNITS, ...accelKeys(pi)];

  let S = null, uidN = 0, resume = null;
  let onChange = () => {};
  // Optional pause for the screen (ui.js): drive / damage checks and battle results wait a moment so players can see them.
  // No pace = no waiting (headless tests, Node).
  let pace = null;
  // S.beat = the moment showing right now (display only: the guest's screen gets it in the snapshot)
  async function beat(kind) { if (!pace) return; S.beat = kind; onChange(); try { await pace(kind); } catch { /* never block the game */ } finally { S.beat = null; } }

  // S.scene = the big moment showing now (dress / legion): the screen plays its cutscene when n changes
  function sceneOf(pi, kind, card, mate) { S.scene = { pi, kind, uid: card.uid, mate: mate ? mate.uid : undefined, n: ((S.scene && S.scene.n) || 0) + 1 }; }
  const OK = { ok: true };
  const err = (msg) => ({ ok: false, msg });
  const inst = (def) => ({ ...JSON.parse(JSON.stringify(def)), uid: ++uidN, down: false });
  const shuffle = (a) => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  const slot = (card) => ({ card, rest: false, pow: 0, crit: 0, powB: 0, critB: 0 });
  const P = (i) => S.players[i];
  const over = () => S.winner !== null;
  // Skill icons (CR 2.17, 14.3–14.5). Cards made before these fields existed fall back to the usual
  // values for their grade: Twin Drive on grade 3+, Boost on grade 0–1, Intercept on grade 2.
  const flag = (v, dflt) => (v === true || v === "1" ? true : v === false || v === "0" ? false : dflt);
  const driveOf = (c) => +c.drive || (c.type === "g" ? 3 : c.grade >= 3 ? 2 : 1);
  const canBoostIcon = (c) => c.type !== "order" && flag(c.boost, c.grade <= 1);
  const canInterceptIcon = (c) => c.type !== "order" && flag(c.intercept, c.grade === 2);
  // Trigger power is the number printed on the icon (CR 11.10.5): 10000 on V/D cards, 5000 on old ones
  const trigPower = (c) => +c.trigPower || (c.trigger === "over" ? 100000000 : 10000);
  const log = (m) => { S.log.unshift(m); S.logN = (S.logN || 0) + 1; if (S.log.length > 120) S.log.pop(); }; // logN: lines written so far (the screen plays effects for new lines)

  // ---------- setup ----------
  // deck: {name, format, energy, ride:[G0..G3 cards] (ride-deck formats), starter (other formats), main:[50]}
  function makePlayer(name, deck) {
    const hasRideDeck = !!(deck.ride && deck.ride.length);
    const main = deck.main.map(inst);
    let ride = [], first;
    if (hasRideDeck) {
      ride = deck.ride.map(inst).sort((a, b) => a.grade - b.grade);
      ride.forEach((c) => (c.wasRideDeck = true)); // "cards that were in the ride deck"
      first = ride.shift(); // the ride deck's grade 0 is the first vanguard
    } else {
      // no ride deck (V Premium / Premium): the first vanguard is a grade 0 taken from the main deck (CR 8.2.1.2)
      let i = deck.starter ? main.findIndex((c) => c.id === deck.starter.id) : -1;
      if (i < 0) i = main.findIndex((c) => c.grade === 0 && c.type !== "order");
      first = i >= 0 ? main.splice(i, 1)[0] : main.shift();
    }
    const p = {
      name, deckName: deck.name, format: deck.format || "standard", hasRideDeck, sleeve: deck.sleeve || "",
      useEnergy: !!deck.energy, energy: 0, egPlaced: false, // Energy Generator: in the crest zone after your first ride
      deck: shuffle(main), ride,
      hand: [], soul: [], damage: [], drop: [], bind: [], removed: [],
      gDeck: (deck.g || []).map(inst), gUp: [], vcGradeAtStart: 0, // G zone: face down / face up (CR 4.14)
      giftType: "", giftVariant: {}, marks: {}, accel: [], legionUsed: [], // imaginary gifts, Legion
      orderZone: [], world: "", regalisUsed: 0, divineUsed: false, uniqueUsed: false, // D era: set orders, World, once-per-game skills
      automod: [], // AutoMOD gauge (DZ): face-up cards
      crest: [], // crest zone (CR 4.18): crests from effects (Chronojet Dragon…); Energy Generator stays as useEnergy
      slots: { vc: slot(first), fl: null, fr: null, bl: null, bc: null, br: null },
      driveBonus: 0, ordersThisTurn: 0, personaThisTurn: false, personaFront: false,
      orderTurn: -1, egTurn: -1, // turn number of the last order played / Energy Generator draw (1 each per turn)
    };
    for (let i = 0; i < 5; i++) p.hand.push(p.deck.pop());
    return p;
  }
  // opts.first: 0 / 1 = that player goes first; anything else = random (CR 8.2.1.6)
  // opts.extras: token / ticket / crest cards from the library (effects create copies of them by name)
  function newGame(names, decks, opts = {}) {
    uidN = 0;
    resume = null;
    const first = opts.first === 0 || opts.first === 1 ? opts.first : Math.floor(Math.random() * 2);
    S = {
      players: [makePlayer(names[0], decks[0]), makePlayer(names[1], decks[1])],
      first, active: first, controller: first, turn: 1, phase: "mulligan",
      rode: false, battle: null, winner: null, pending: null, busy: false,
      log: [], reveal: [], used: new Set(), usedGame: new Set(),
      queue: [], loss: [null, null], // waiting AUTO abilities; pending losses (decided at check timing)
      extras: Object.fromEntries((opts.extras || []).map((c) => [String(c.name).toLowerCase(), c])),
    };
    // boss events: advantages for the boss seat only (a normal game has none)
    S.players.forEach((p) => (p.maxDamage = 6));
    if (opts.boss) {
      const b = opts.boss, bp = S.players[b.seat];
      if (+b.maxDamage > 6) bp.maxDamage = +b.maxDamage;
      S.boss = { seat: b.seat, vcPower: +b.vcPower || 0 };
      if (+b.extraDraw > 0) for (let i = 0; i < +b.extraDraw && bp.deck.length; i++) bp.hand.push(bp.deck.pop());
    }
    depth = 0; inCheck = false; qN = 0;
    if (opts.rps && !(opts.first === 0 || opts.first === 1)) { S.phase = "rps"; rpsFlow(); return S; } // Dear Days 2: rock-paper-scissors, the winner picks 1st or 2nd
    log(`Game start! ${P(first).name} goes first (draws on turn 1 but can't attack)`);
    // Energy Generator: the player who went second Energy-Charges 3 when it is placed in the crest zone
    const second = P(1 - first);
    // (Energy Generator charges when it is put into the crest zone at your first ride, see placeEnergyGenerator)
    return S;
  }

  // who goes first: both pick rock / paper / scissors (a tie goes again), the winner chooses to go first or second
  async function rpsFlow() {
    const game = S;
    const opts = [{ id: "rock", label: "✊ Rock" }, { id: "paper", label: "✋ Paper" }, { id: "scissors", label: "✌ Scissors" }];
    const beats = { rock: "scissors", paper: "rock", scissors: "paper" };
    let w = null;
    for (let round = 0; w === null && round < 20; round++) {
      const [a] = await choose(0, "Determining who is going first: rock, paper or scissors?", opts, 1, 1, true);
      if (S !== game) return;
      const [b] = await choose(1, "Determining who is going first: rock, paper or scissors?", opts, 1, 1, true);
      if (S !== game) return;
      log(`${P(0).name}: ${a} · ${P(1).name}: ${b}`);
      if (a !== b) w = beats[a] === b ? 0 : 1;
      else log("A tie: again");
      S.rpsShow = { picks: [a, b], winner: w, round: round + 1 }; // both screens show who threw what and who won
      onChange();
      await beat("rpsShow");
      if (S !== game) return;
    }
    if (w === null) w = Math.floor(Math.random() * 2);
    const [f] = await choose(w, "You won! Choose either to go first or go second.", [{ id: "1st", label: "Go first" }, { id: "2nd", label: "Go second" }], 1, 1, true);
    if (S !== game) return;
    const first = f === "2nd" ? 1 - w : w;
    Object.assign(S, { first, active: first, controller: first, phase: "mulligan", rpsShow: null });
    log(`Game start! ${P(first).name} goes first (draws on turn 1 but can't attack)`);
    onChange();
  }
  // Wrap every player action: one at a time, redraw after.
  // Dear Days 2 style flow (Game.setFlow): autoEnd = the battle phase ends by itself when no unit can attack;
  // confirmAuto = every AUTO waits for "Activate" (its text shown), even a mandatory one
  let FLOW = { autoEnd: false, confirmAuto: false };
  function setFlow(o) { FLOW = { ...FLOW, ...(o || {}) }; }
  const anyAttacker = () => unitsOf(S.active).some((k) => canAttack(k));
  async function run(fn) {
    if (!S) return err("No game");
    if (S.busy) return err("Finish the current choice first");
    if (over()) return err("Game over");
    S.busy = true;
    try { return (await fn()) || OK; }
    catch (e) { console.error(e); return err(e.message); }
    finally { ruleActions(); S.busy = false; onChange(); }
  }

  // ---------- choices ----------
  // options: [{id, label, card?}] → resolves to array of chosen ids
  function choose(pi, prompt, options, min = 1, max = 1, force = false) {
    if (!options.length) return Promise.resolve([]);
    max = Math.min(max, options.length);
    min = Math.min(min, max);
    if (min === options.length && !force) return Promise.resolve(options.map((o) => o.id)); // no real choice
    return new Promise((res) => {
      const prev = S.controller;
      S.pending = { player: pi, prompt, options, min, max };
      S.controller = pi;
      resume = (ids) => { S.pending = null; S.controller = prev; resume = null; res(ids); };
      onChange();
    });
  }
  function answer(ids) {
    const p = S && S.pending;
    if (!p || !resume) return err("Nothing to answer");
    if (ids.length < p.min || ids.length > p.max) return err(`Choose ${p.min === p.max ? p.min : p.min + "–" + p.max}`);
    resume(ids);
    return OK;
  }
  async function yesNo(pi, prompt) {
    const r = await choose(pi, prompt, [{ id: "yes", label: "Yes" }, { id: "no", label: "No" }], 1, 1);
    return r[0] === "yes";
  }
  const cardOpts = (cards) => cards.map((c) => ({ id: c.uid, label: c.name, card: c }));
  async function chooseCards(pi, prompt, cards, min, max) {
    const ids = await choose(pi, prompt, cardOpts(cards), min, max);
    return ids.map((id) => cards.find((c) => c.uid === id));
  }
  async function chooseUnits(pi, prompt, units, n, exact = true) {
    units = units.filter((u) => u.pi === pi || !(restricted(u.pi, u.key, "resist") || restricted(u.pi, u.key, "cantBeChosen")));
    const opts = units.map((u) => ({ id: u.pi + ":" + u.key, label: `${u.pi === pi ? "Your" : "Opponent's"} ${slotName(u.key)}: ${P(u.pi).slots[u.key].card.name}`, card: P(u.pi).slots[u.key].card }));
    const ids = await choose(pi, prompt, opts, exact ? n : 0, n);
    return ids.map((id) => ({ pi: +id.split(":")[0], key: id.split(":")[1] }));
  }

  // ---------- basic helpers ----------
  // A loss condition is noted here and decided at the next check timing (CR 13.1.2, 13.2)
  function lose(pi, why) { if (!over() && !S.loss[pi]) S.loss[pi] = why; }
  // Rule actions: 6+ damage loses; pending losses are decided; both at once = draw game (CR 13.2–13.3)
  function ruleActions() {
    if (!S || over()) return;
    // the Protect gift card only exists in the hand or on the guardian circle (CR 15.3)
    S.players.forEach((p) => ["drop", "soul", "bind", "damage", "removed", "deck"].forEach((z) => { if (p[z].some((c) => c.protect)) p[z] = p[z].filter((c) => !c.protect); }));
    // tokens only exist on circles, tickets only in the hand / order zone (CR 15.4, 15.5): anywhere else they cease to exist
    S.players.forEach((p) => {
      ["drop", "soul", "bind", "damage", "removed", "deck", "hand", "orderZone", "gUp"].forEach((z) => { if ((p[z] || []).some((c) => c.token && !(z === "orderZone" && c.ozToken))) p[z] = p[z].filter((c) => !c.token || (z === "orderZone" && c.ozToken)); });
      ["drop", "soul", "bind", "damage", "removed", "deck"].forEach((z) => { if (p[z].some((c) => c.ticket)) p[z] = p[z].filter((c) => !c.ticket); });
    });
    S.players.forEach((p, pi) => { const lim = p.maxDamage || 6; if (p.damage.length >= lim && !S.loss[pi]) S.loss[pi] = `${lim} damage`; });
    const [a, b] = S.loss;
    if (!a && !b) return;
    if (S.battle) { // the game ends mid-battle: guardians still go to the drop (G guardians to the G zone) so the final table shows every card
      const d = P(1 - S.active);
      for (const c of S.battle.guards || []) { if (c.type === "g") d.gUp.push(c); else if (!c.protect) d.drop.push(c); }
      S.battle.guards = [];
    }
    S.battle = null;
    S.queue = [];
    if (a && b) { S.winner = -1; log(`🤝 Draw game! (${P(0).name}: ${a} · ${P(1).name}: ${b})`); return; }
    const pi = a ? 0 : 1;
    S.winner = 1 - pi;
    log(`🏆 ${P(S.winner).name} wins! (${P(pi).name}: ${S.loss[pi]})`);
  }
  function draw(pi, n = 1) {
    const p = P(pi);
    for (let i = 0; i < n; i++) {
      if (!p.deck.length) return lose(pi, "deck is empty");
      p.hand.push(p.deck.pop());
      collectAll(pi, "drew", { subject: p.hand[p.hand.length - 1] }); // "when you draw a card"
    }
  }
  const faceUp = (p) => p.damage.filter((c) => !c.down).length;
  // Card filter (Ability Language v2). env = {pi, ctx} enables the fields that compare with your vanguard / this card.
  // Arms (CR 17.7): which side the card arms ("left" / "right" Deity Arms, "" = plain Arms)
  const armsSideOf = (c) => { const m = c && String(c.text || "").match(/(left|right) deity arms\s*[-–－]/i); return m ? m[1].toLowerCase() : ""; };
  // the vanguard can arm it when its name (or "also regarded as" name) holds the Arms card's name
  function canArm(pi, card) {
    const vs = P(pi).slots.vc;
    if (!vs || !card || !card.arms) return false;
    const need = String(card.armsName || "").toLowerCase();
    return !need || [vs.card, vs.heart, vs.mate].filter(Boolean).some((c) => [c.name, ...(c.alias || [])].some((n) => String(n).toLowerCase().includes(need)));
  }
  // attach it: one Arms of each side (and of each name) stays, the older one goes to the drop
  function armCard(pi, card) {
    const p = P(pi), vs = p.slots.vc, side = armsSideOf(card);
    vs.arms = vs.arms || [];
    for (const old of vs.arms.filter((a) => a.name === card.name || (side && armsSideOf(a) === side))) { vs.arms.splice(vs.arms.indexOf(old), 1); p.drop.push(old); }
    vs.arms.push(card);
    log(`${card.name} is attached to ${vs.card.name} (Arms)`);
    collect(pi, null, "armed", { card, zone: "VC", subject: card });
    collectAll(pi, "vcArmed", { subject: card }); // "when your vanguard is armed" / "when this unit is armed"
  }
  function match(c, f, env = {}) {
    if (!f || !c) return !!c || !f;
    if (f.anyOf) return f.anyOf.some((x) => match(c, x, env)); // either kind of card
    if (f.gmin !== undefined && f.gmin !== "" && c.grade < +f.gmin) return false;
    if (f.gmax !== undefined && f.gmax !== "" && c.grade > +f.gmax) return false;
    const names = [c.name, ...(c.alias || [])].map((x) => String(x).toLowerCase());
    if (f.name && !names.some((x) => x.includes(f.name.toLowerCase()))) return false;
    const t = f.ctype || "any";
    if (t === "unit" && c.type !== "unit") return false;
    if (t === "trigger" && c.type !== "trigger") return false;
    if (t === "anyunit" && c.type === "order") return false;
    if (t === "order" && c.type !== "order") return false;
    if (t === "g" && c.type !== "g") return false;
    if (f.nameExact && !names.includes(String(f.nameExact).toLowerCase())) return false;
    if (Array.isArray(f.names) && f.names.length && !f.names.some((n) => names.includes(String(n).toLowerCase()))) return false; // one of these exact names
    if (Array.isArray(f.nameAny) && f.nameAny.length && !f.nameAny.some((n) => names.some((x) => x.includes(String(n).toLowerCase())))) return false; // "A" or "B" in its name
    if (f.clan && !c.allClans) { const w = String(f.clan).toLowerCase(); if (![c.nation, c.clan, c.race, ...(c.alsoClan || [])].some((x) => x && String(x).toLowerCase().includes(w))) return false; }
    if (f.trig && f.trig !== "") {
      if (f.trig === "none" ? !!c.trigger : f.trig === "any" ? !c.trigger : c.trigger !== f.trig) return false;
    }
    if (f.kai && !c.kai) return false; // "with a Kai icon"
    if (f.aichi && !c.aichi) return false; // "with an Aichi icon"
    if (f.notName && names.includes(String(f.notName).toLowerCase())) return false; // "other than "X""
    if (f.clanNot && [c.nation, c.clan, c.race].some((x) => x && String(x).toLowerCase().includes(String(f.clanNot).toLowerCase()))) return false; // not a <World>…
    if (f.notOzSouled && env.pi !== undefined) { const L = P(env.pi).ozSouled; if (L && L.turn === S.turn && L.names.includes(c.name)) return false; } // "with a different card name from cards put into soul from the order zone this turn"
    if (f.nameNot && names.some((x) => x.includes(String(f.nameNot).toLowerCase()))) return false; // "without "X" in its card name"
    if (f.wasRideDeck && !c.wasRideDeck) return false;
    if (f.driveMin && driveOf(c) < +f.driveMin) return false; // "has "Triple Drive"" / "Twin Drive"
    if (f.gradeAsPaid) { const paid = (env.ctx && env.ctx.paid) || []; const g = f.gradeAsPaid === "sum" ? paid.reduce((t, x) => t + (+x.grade || 0), 0) : paid[0] ? +paid[0].grade : -1; if (+c.grade !== g) return false; }
    if (Array.isArray(f.notTrig) && c.trigger && f.notTrig.includes(c.trigger)) return false; // "other than [Heal] trigger and [Over] trigger" // "that were in the ride deck"
    if (f.gKind && c.gKind !== f.gKind) return false; // "[G Guardian]" / "[Stride]" G units
    if (f.skill) { // "with the [overDress] ability": the card field, or the keyword written in its text
      const k = String(f.skill).toLowerCase();
      const has = k === "overdress" ? !!(c.overDress || c.xoverDress || c.dress) : k === "xoverdress" ? !!c.xoverDress : k === "persona ride" ? !!c.persona : String(c.text || "").toLowerCase().includes("[" + k + "]");
      if (!has) return false;
    }
    if (f.arms && !c.arms) return false; // "an Arms card"
    if (f.armsSide && armsSideOf(c) !== f.armsSide) return false; // "a card with the Left Deity Arms ability"
    if (f.sentinel === "yes" && !c.sentinel) return false;
    if (f.sentinel === "no" && c.sentinel) return false;
    if (env.pi !== undefined && S) {
      const vc = P(env.pi).slots.vc && P(env.pi).slots.vc.card;
      if (f.sameNameVC && (!vc || c.name !== vc.name)) return false;
      if (f.diffNameVC && vc && c.name === vc.name) return false; // "a unit with a different card name from your vanguard"
      if (f.gradeVC && vc) {
        const g = vc.grade, x = c.grade;
        if (!({ lt: x < g, le: x <= g, eq: x === g, ge: x >= g, gt: x > g, plus1: x === g + 1 })[f.gradeVC]) return false;
      }
      if (f.other && env.ctx && env.ctx.card && c.uid === env.ctx.card.uid) return false;
      if (f.sameNameSelf && !(env.ctx && env.ctx.card && c.name === env.ctx.card.name)) return false; // "with the same card name as this unit"
      if (f.diffNameSelf && env.ctx && env.ctx.card && c.name === env.ctx.card.name) return false; // "with a different card name from this unit"
    }
    return true;
  }
  // ---------- counts (for "for each…", "if the number of…") ----------
  function countOf(pi, what, f, ctx = {}) {
    const p = P(pi), o = P(1 - pi), env = { pi, ctx };
    const m = (list) => (list || []).filter((c) => match(c, f, env)).length;
    const units = (q, keys) => keys.filter((k) => q.slots[k] && !q.slots[k].locked && match(q.slots[k].card, f, env) && slotOK(q === p ? pi : 1 - pi, k, f)).length;
    const col = ctx.key ? COL[ctx.key] : null;
    switch (what) {
      case "myHand": return m(p.hand);
      case "myOrderZoneNames": return new Set((p.orderZone || []).filter((c) => !c.faceDown && match(c, f, env)).map((c) => c.name)).size; // "the number of different Research cards in your order zone"
      case "myBC": return p.slots.bc && !p.slots.bc.locked && match(p.slots.bc.card, f, env) ? 1 : 0; // "another unit in your middle column"
      case "oppGUp": return m(o.gUp || []);
      case "myRCToSoulTurn": return S.rcSoulTurn && S.rcSoulTurn.turn === S.turn ? S.rcSoulTurn.n[pi] : 0;
      case "oppOpenRC": return rcOf(1 - pi).filter((k) => !o.slots[k]).length;
      case "myOpenRC": return rcOf(pi).filter((k) => !p.slots[k]).length;
      case "oppGZone": return m([...(o.gUp || []), ...(o.gDeck || [])]);
      case "myGZone": return m([...(p.gUp || []), ...(p.gDeck || [])]);
      case "mySoul": return m(p.soul);
      case "myDrop": return m(p.drop);
      case "myDamage": return m(p.damage);
      case "myDamageUp": return m(p.damage.filter((d) => !d.down));
      case "myDamageDown": return m(p.damage.filter((d) => d.down));
      case "myBind": return m(p.bind);
      case "myDeck": return m(p.deck);
      case "myGUp": return m(p.gUp) + (p.slots.vc.card.type === "g" && match(p.slots.vc.card, f, env) ? 1 : 0);
      case "myOrderZone": return m(p.orderZone);
      case "myRC": return units(p, rcOf(pi));
      case "myFrontRC": return units(p, frontOf(pi).filter((k) => k !== "vc"));
      case "myBackRC": return units(p, BACK);
      case "myUnits": return units(p, unitsOf(pi));
      case "myRested": return rcOf(pi).filter((k) => p.slots[k] && p.slots[k].rest && match(p.slots[k].card, f, env)).length;
      case "myEnergy": return p.energy || 0;
      case "oppHand": return m(o.hand);
      case "oppSoul": return m(o.soul);
      case "oppDrop": return m(o.drop);
      case "oppDamage": return m(o.damage);
      case "oppBind": return m(o.bind);
      case "oppRC": return units(o, rcOf(1 - pi));
      case "oppUnits": return units(o, unitsOf(1 - pi));
      case "battleNo": return S.battleNo || 0;
      case "myVCAttacks": return P(pi).vcAttacks && P(pi).vcAttacks.turn === S.turn ? P(pi).vcAttacks.n : 0; // "if your vanguard attacked two or more times this turn"
      case "myColumn": return col ? units(p, unitsOf(pi).filter((k) => COL[k] === col && k !== ctx.key)) : 0;
      case "oppColumn": return col ? units(o, unitsOf(1 - pi).filter((k) => COL[k] === MIRROR[col])) : 0;
      case "imprisoned": return m((p.orderZone || []).filter((c) => c.imprisoned !== undefined));
      case "myCrest": return m(p.crest);
      case "myLocked": return rcOf(pi).filter((k) => p.slots[k] && p.slots[k].locked).length;
      case "anyLocked": return [0, 1].reduce((t, q) => t + rcOf(q).filter((k) => P(q).slots[k] && P(q).slots[k].locked).length, 0);
      case "myArms": return m(p.slots.vc.arms || []); // Arms attached to your vanguard
      case "myAutoMOD": return m(p.automod || []);
      case "myOrderZoneDown": return m((p.orderZone || []).filter((c) => c.faceDown));
      case "myOrderZoneUp": return m((p.orderZone || []).filter((c) => !c.faceDown));
      case "oppLocked": return rcOf(1 - pi).filter((k) => o.slots[k] && o.slots[k].locked).length;
      case "oppFrontRC": return units(o, frontOf(1 - pi).filter((k) => k !== "vc"));
      case "lastCount": return ctx.last ? ctx.last.count : 0;
      case "paidCount": return m(ctx.paid); // "the number of cards [Soul-Blast] / discarded for this cost"
      case "myOZGradeSum": return (p.orderZone || []).filter((c) => !c.faceDown && match(c, f, env)).reduce((t, c) => t + (+c.grade || 0), 0); // "the sum of the grades of set orders in your order zone"
      case "lastMatch": return (ctx.last && ctx.last.cards ? ctx.last.cards : []).filter((c) => match(c, f, env)).length;
      case "myPlantGauge": return plantCards(pi).length; // "if you have six or more plant gauges"
      default: return 0;
    }
  }
  const times = (pi, e, ctx) => (e.per ? Math.floor(countOf(pi, e.per, e.perFilter, ctx) / Math.max(1, +e.perDiv || 1)) : 1); // "for each …" / "for every three …"
  // Plant gauge (Estacion): face-up cards under your Blast token (slot.gauge, card.plant)
  const blastKeys = (pi) => rcOf(pi).filter((k) => P(pi).slots[k] && P(pi).slots[k].card.token && /^blast$/i.test(P(pi).slots[k].card.name));
  const plantCards = (pi) => unitsOf(pi).flatMap((k) => (P(pi).slots[k] && P(pi).slots[k].gauge ? P(pi).slots[k].gauge.filter((c) => c.plant) : []));
  async function putPlant(pi, card) { // "put it face up as your Blast token's plant gauge"
    const ks = blastKeys(pi);
    if (!ks.length) return false;
    const [k] = ks.length === 1 ? ks : (await chooseUnits(pi, "Put the plant gauge under which Blast token?", ks.map((key) => ({ pi, key })), 1)).map((u) => u.key);
    const sl = P(pi).slots[k || ks[0]];
    card.down = false; card.plant = true;
    (sl.gauge = sl.gauge || []).push(card);
    log(`🌱 ${card.name} becomes a plant gauge (${plantCards(pi).length})`);
    collectAll(pi, "plantGauged", { subject: card });
    return true;
  }
  const inGauge = (pi, card) => unitsOf(pi).some((k) => P(pi).slots[k] && (P(pi).slots[k].gauge || []).includes(card));
  const cmp = (a, op, b) => (op === "le" ? a <= b : op === "eq" ? a === b : op === "lt" ? a < b : op === "gt" ? a > b : a >= b);
  const zoneOf = (key) => (key === "vc" ? "VC" : "RC");
  const zoneOK = (abZone, zone) => !abZone || abZone === "any" || abZone === zone || (abZone === "VC/RC" && (zone === "VC" || zone === "RC"));
  // card zones that hold abilities of their own (CR 11.1.4): [AUTO](Hand), [ACT](Drop), [CONT](G zone)…
  const CARD_ZONES = { hand: "hand", drop: "drop", soul: "soul", damage: "damage", bind: "bind", G: "gUp", crest: "crest" };
  // card zones whose cards have abilities: the G zone has face up (gUp) and face down (gDeck) cards; both answer to "G Zone" abilities
  const ZONE_LISTS = [...Object.entries(CARD_ZONES), ["G", "gDeck"]];
  // column of a circle; the opponent's facing column is mirrored (your left faces their right)
  const COL = { fl: "L", bl: "L", vc: "C", bc: "C", fr: "R", br: "R" };
  const MIRROR = { L: "R", C: "C", R: "L" };
  // named states on units ("in harmony", "[Mental Pollution] state"…): slot.mods {stat: "state", name}
  // a named state: given by an effect (slot.mods) or written in the unit's own [CONT] ("this card is in the SweetLink state")
  let stateDepth = 0;
  const hasState = (pi, key, name) => {
    if (!name) return false;
    const want = String(name).toLowerCase();
    if (((P(pi).slots[key] || {}).mods || []).some((m) => m.stat === "state" && m.name.toLowerCase() === want)) return true;
    if (stateDepth > 2 || !P(pi).slots[key]) return false;
    stateDepth++;
    try {
      const given = (k, targets) => P(pi).slots[k] && !P(pi).slots[k].locked && abilitiesAt(pi, k).some(({ ab, card }) => ab.kind === "CONT" && zoneOK(ab.zone, zoneOf(k)) && (ab.effects || []).some((x) => x.type === "setState" && String(x.name || "").toLowerCase() === want && targets.includes(x.target || "self"))
        && (ab.conds || []).every((c) => condOK(pi, c, { key: k, card })));
      if (given(key, ["self", "selfAndColumn"])) return true;
      // another unit in this unit's column that makes both of them "Friends"
      return unitsOf(pi).some((k) => k !== key && COL[k] && COL[k] === COL[key] && given(k, ["selfAndColumn"]));
    } finally { stateDepth--; }
  };
  // unit-only filter parts: state, rested / standing
  function slotOK(pi, key, f) {
    const sl = P(pi).slots[key];
    if (!sl || !f) return !!sl;
    if (f.state && !hasState(pi, key, f.state)) return false;
    if (f.restState === "rest" && !sl.rest) return false;
    if (f.restState === "stand" && sl.rest) return false;
    return true;
  }
  // locked cards are not units with information (CR 7.30), so effects never pick them as units
  const unitsAt = (pi, keys, f, env = {}) => keys.filter((k) => P(pi).slots[k] && !P(pi).slots[k].locked && match(P(pi).slots[k].card, f, env) && slotOK(pi, k, f)).map((key) => ({ pi, key }));

  // ---------- power (incl. CONT abilities) ----------
  function contTargets(pi, t, k) {
    return { self: [k], vc: ["vc"], allFront: frontOf(pi), allFrontRC: frontOf(pi).filter((x) => x !== "vc"), allMyRC: rcOf(pi), allMyUnits: unitsOf(pi) }[t || "self"] || [];
  }
  // Cards whose abilities work from a circle: the unit, plus arms attached to the vanguard (CR 17.7)
  // locked or deleted cards have no text (CR 7.30, 7.32)
  const sourcesAt = (p, k) => (p.slots[k] && !p.slots[k].locked && !p.slots[k].deleted ? [p.slots[k].card, ...(k === "vc" ? p.slots.vc.arms || [] : [])] : []);
  // Every ability working on a circle: the cards' own abilities (except "granted only" ones, which only exist when an
  // effect gives them) + abilities granted to the unit for a while (slot.extra). Items: {card, ab, i, src}
  function abilitiesAt(pi, k) {
    const p = P(pi), out = [];
    sourcesAt(p, k).forEach((card, src) => (card.abilities || []).forEach((ab, i) => { if (!ab.granted) out.push({ card, ab, i, src }); }));
    const sl = p.slots[k];
    if (sl && !sl.locked && !sl.deleted) (sl.extra || []).forEach((x, j) => out.push({ card: sl.card, ab: x.ab, i: "x" + j, src: 0 }));
    return out;
  }
  const ownAbilities = (card) => (card.abilities || []).map((ab, i) => ({ card, ab, i, src: 0 })).filter((x) => !x.ab.granted);
  function cont(pi, key, stat) {
    const p = P(pi);
    let sum = 0;
    const add = (card, k, zone, list) => {
      for (const { ab } of list) {
        if (ab.kind !== "CONT" || !zoneOK(ab.zone, zone)) continue;
        if (!(ab.conds || []).every((c) => condOK(pi, c, { key: k, card }))) continue;
        for (const e of ab.effects || []) {
          if (e.type === stat && contTargets(pi, e.target, k).includes(key) && match(p.slots[key].card, e.filter, { pi, ctx: { key: k, card } })) sum += (+e.amount || 0) * times(pi, e, { key: k, card });
        }
      }
    };
    for (const k of unitsOf(pi)) for (const x of abilitiesAt(pi, k)) add(x.card, k, zoneOf(k), [x]);
    for (const card of (p.orderZone || []).filter((c) => !c.faceDown)) add(card, null, "OZ", ownAbilities(card)); // set orders in the order zone (CR 4.17)
    for (const [zone, z] of Object.entries(CARD_ZONES)) for (const card of p[z] || []) { // [CONT](G zone) / (Drop)… (face up G zone cards only)
      if (!(card.down && zone === "damage") && (card.abilities || []).some((ab) => ab.kind === "CONT" && ab.zone === zone)) add(card, null, zone, ownAbilities(card).filter((x) => x.ab.zone === zone));
    }
    return sum + mods(pi, key, stat);
  }
  // ---------- timed modifiers, restrictions, player rules (Ability Language v2 step 4) ----------
  // slot.mods: {stat: "power"|"crit"|"no", what?, amount?, until: turn number it ends after, battle: ends with the battle}
  const mods = (pi, key, stat) => ((P(pi).slots[key] || {}).mods || []).filter((m) => m.stat === stat).reduce((n, m) => n + (+m.amount || 0), 0);
  // the turn number whose end a duration reaches ("until end of your opponent's turn" = the next opponent turn's end)
  function untilOf(pi, d) {
    if (d === "oppTurn") return S.active === pi ? S.turn + 1 : S.turn;
    if (d === "nextTurn") return S.active === pi ? S.turn + 2 : S.turn + 1;
    if (d === "game") return Infinity;
    return S.turn;
  }
  const LONG = new Set(["oppTurn", "nextTurn", "game"]);
  function addMod(pi, key, m) { const sl = P(pi).slots[key]; if (sl) (sl.mods = sl.mods || []).push(m); }
  // a unit-level restriction: timed (slot.mods "no"), from CONT abilities ("restrict" effects), or a card keyword (resist)
  function restricted(pi, key, what) {
    const sl = P(pi).slots[key];
    if (!sl) return false;
    if (what === "resist" && sl.card.resist) return true;
    if ((sl.mods || []).some((m) => m.stat === "no" && m.what === what)) return true;
    const p = P(pi);
    const hit = (k, zone, list) => list.some(({ ab, card }) => ab.kind === "CONT" && zoneOK(ab.zone, zone)
      && (ab.conds || []).every((c) => condOK(pi, c, { key: k, card }))
      && (ab.effects || []).some((e) => e.type === "restrict" && e.what === what && contTargets(pi, e.target, k).includes(key) && match(sl.card, e.filter, { pi, ctx: { key: k, card } })));
    for (const k of unitsOf(pi)) if (hit(k, zoneOf(k), abilitiesAt(pi, k))) return true;
    for (const card of (p.orderZone || []).filter((c) => !c.faceDown)) if (hit(null, "OZ", ownAbilities(card))) return true;
    return false;
  }
  // player rules: S.rules (timed) + CONT "playerRule" effects. {pi: the player it binds, what, filter}
  // a [CONT] effect of this type on the unit (its conditions met)
  function contHas(pi, key, type) {
    if (!P(pi).slots[key]) return false;
    return abilitiesAt(pi, key).some(({ ab, card }) => ab.kind === "CONT" && zoneOK(ab.zone, zoneOf(key)) && (ab.effects || []).some((x) => x.type === type) && (ab.conds || []).every((c) => condOK(pi, c, { key, card })));
  }
  // "[CONT](VC):When you would ride from ride deck, you can ride with [Soul-Blast 1] instead of discarding": the vanguard's CONT rideAltSB {n}
  const rideAltSB = (pi) => { const ab = abilitiesAt(pi, "vc").find(({ ab }) => ab.kind === "CONT" && (ab.effects || []).some((e) => e.type === "rideAltSB") && (ab.conds || []).every((c) => condOK(pi, c, { key: "vc", card: P(pi).slots.vc.card }))); return ab ? +(ab.ab.effects.find((e) => e.type === "rideAltSB").n || 1) : 0; };
  function ozNote(pi, card, byAbility) { const p = P(pi); if (!p.ozLog || p.ozLog.turn !== S.turn) p.ozLog = { turn: S.turn, list: [] }; p.ozLog.list.push({ card, byAbility }); }
  function ruleOn(pi, what, card) {
    const ok = (r) => r.pi === pi && r.what === what && (!card || match(card, r.filter));
    if ((S.rules || []).some(ok)) return true;
    for (const owner of [0, 1]) {
      const p = P(owner);
      const lists = [...unitsOf(owner).map((k) => [k, zoneOf(k), abilitiesAt(owner, k)]), ...(p.orderZone || []).filter((c) => !c.faceDown).map((c) => [null, "OZ", ownAbilities(c)]), ...(p.crest || []).map((c) => [null, "crest", ownAbilities(c)])]; // crests too ("cannot ride …")
      for (const [k, zone, list] of lists) for (const { ab, card: src } of list) {
        if (ab.kind !== "CONT" || !zoneOK(ab.zone, zone) || !(ab.conds || []).every((c) => condOK(owner, c, { key: k, card: src }))) continue;
        for (const e of ab.effects || []) if (e.type === "playerRule" && ok({ pi: e.who === "me" ? owner : 1 - owner, what: e.what, filter: e.filter })) return true;
      }
    }
    return false;
  }
  // end of a battle / turn: timed things run out
  function expire(battleOnly) {
    const keep = (m) => (battleOnly ? !m.battle : !m.battle && m.until > S.turn);
    S.players.forEach((pl) => Object.values(pl.slots).forEach((sl) => { if (sl) { if (sl.mods) sl.mods = sl.mods.filter(keep); if (sl.extra) sl.extra = sl.extra.filter(keep); } }));
    if (S.rules) S.rules = S.rules.filter(keep);
  }
  // a card's original power: printed, unless a crest / order zone [CONT] sets it ("The original [Power] of your grade 3 cards with "Chronojet" in their card names become 13000")
  function origPower(pi, card) {
    const p = P(pi);
    let v = +card.power || 0;
    const srcs = [...(p.crest || []).map((c) => [c, "crest"]), ...(p.orderZone || []).filter((c) => !c.faceDown).map((c) => [c, "OZ"])];
    for (const [src, zone] of srcs) for (const ab of src.abilities || []) {
      if (ab.kind !== "CONT" || (ab.zone && !zoneOK(ab.zone, zone) && ab.zone !== "crest")) continue;
      for (const x of ab.effects || []) if (x.type === "setBasePower" && match(card, x.filter, { pi })) v = +x.value || v;
    }
    return v;
  }
  // a [CONT] "your persona ride also increases the [Power] of your back row units" on any of your units / order zone cards
  function personaBack(pi) {
    const p = P(pi);
    const has = (list, k) => list.some(({ ab, card }) => ab.kind === "CONT" && (ab.effects || []).some((x) => x.type === "personaBack") && (ab.conds || []).every((c) => condOK(pi, c, { key: k, card })));
    return unitsOf(pi).some((k) => p.slots[k] && !p.slots[k].locked && has(abilitiesAt(pi, k), k)) || (p.orderZone || []).filter((c) => !c.faceDown).some((c) => has((c.abilities || []).map((ab) => ({ ab, card: c })), null));
  }
  function power(pi, key) {
    const p = P(pi), s = p.slots[key];
    if (!s || s.locked) return 0;
    // Persona Ride: units on your front-row circles get +10000 until end of turn (CR 7.15.1.4).
    // It belongs to the circles, so units called there later this turn get it too.
    const persona = p.personaFront && (frontOf(pi).includes(key) || (BACK.includes(key) && personaBack(pi))) ? 10000 : 0;
    const heart = s.heart ? origPower(pi, s.heart) + (s.heartMate ? origPower(pi, s.heartMate) : 0) : 0; // stride: the heart's power is added (CR 6.5.2)
    const mate = s.mate ? origPower(pi, s.mate) : 0; // legion: the mate's power is added (CR 6.4)
    const base = s.deleted ? 0 : origPower(pi, s.card); // Delete: power drops by its printed power (CR 7.32)
    const boss = S.boss && S.boss.seat === pi && key === "vc" && S.active !== pi ? S.boss.vcPower : 0; // boss event: vanguard power on the opponent's turns
    return Math.max(0, base + heart + mate + s.pow + s.powB + persona + boss + giftPower(pi, key) + cont(pi, key, "power"));
  }
  function crit(pi, key) {
    const s = P(pi).slots[key];
    if (!s) return 0;
    const m = P(pi).marks[key];
    const base = m && m.forceII ? 2 : s.card.crit || 1; // Force II: the unit on that circle has original critical 2
    return Math.max(0, base + s.crit + s.critB + cont(pi, key, "crit"));
  }
  // Named markers on circles (Dragontree, Treasure, Cradle…), kept in p.marks[circle][name] next to the gift markers.
  // "force" counts Force I + II markers, "protect" counts Protect II markers; "" = any marker.
  const markKey = (name) => String(name || "").toLowerCase().replace(/s$/, "").trim();
  function markersOn(pi, key, name) {
    const m = (P(pi).marks || {})[key] || {}, k = markKey(name);
    if (!k) return Object.values(m).reduce((a, b) => a + (+b || 0), 0);
    if (k === "force") return (+m.forceI || 0) + (+m.forceII || 0);
    if (k === "protect") return +m.protectII || 0;
    return +m[k] || 0;
  }
  const markerTotal = (pi, name, keys) => (keys || [...unitsOf(pi), ...Object.keys(P(pi).marks || {})].filter((k, i, a) => a.indexOf(k) === i)).reduce((n, k) => n + markersOn(pi, k, name), 0);
  // Gift bonuses during your turn: Force I +10000 per marker; accel circle +10000 (I) / +5000 (II) (CR 16.3)
  function giftPower(pi, key) {
    if (!S || S.active !== pi) return 0;
    const p = P(pi), m = p.marks[key];
    let n = m && m.forceI ? 10000 * m.forceI : 0;
    const a = p.accel.find((x) => x.key === key);
    if (a) n += a.variant === "II" ? 5000 : 10000;
    return n;
  }

  // ---------- conditions & costs ----------
  const SELF_NOT = new Set(["operatedThisTurn", "battlePhase"]); // conditions that read c.not themselves
  function condOK(pi, c, ctx) {
    const p = P(pi), o = P(1 - pi), n = +c.n || 0;
    if (c.not && !SELF_NOT.has(c.type)) return !condOK(pi, { ...c, not: false }, ctx); // "if you did not …"
    switch (c.type) {
      case "any": return (c.of || []).some((x) => condOK(pi, x, ctx)); // "if A, or B"
      case "all": return (c.of || []).every((x) => condOK(pi, x, ctx));
      case "myTurn": return S.active === pi;
      case "oppTurn": return S.active !== pi;
      case "legion": return !!p.slots.vc.mate;
      case "dressed": return !!(ctx.key && p.slots[ctx.key] && p.slots[ctx.key].under && p.slots[ctx.key].under.length); // in overDress state
      case "world": { const names = String(c.text || "").toLowerCase().split("|").map((x) => x.trim()); if (names.includes(worldOf(pi).toLowerCase())) return true; return names.includes((p.world || "").toLowerCase()) || names.some((n) => p.states && p.states[n] === S.turn); } // "Dark Night|Abyssal Dark Night"
      case "onVC": return ctx.key === "vc";
      case "vcPlacedByKw": { const vs = p.slots.vc; return vs.rodeTurn === S.turn && String(vs.placedKw || "").toLowerCase().includes(String(c.kw || "").toLowerCase()); } // "if your vanguard was placed by the <DrægDress> ability this turn"
      case "wasHollowed": return !!(ctx.card && ctx.card.wasHollowed);
      case "ccThisTurn": return p.ccTurn === S.turn; // "if you [Counter-Charge]d this turn" (with not: "you did not")
      case "eventSubject": return !!ctx.subject && match(ctx.subject, c.filter, { pi, ctx }); // "If it was rode upon by a grade 3 … with "X""
      case "rodeFromHand": return ctx.key === "vc" && ctx.from === "hand"; // "If you rode this unit from hand"
      case "placedBy": return !!ctx.byCard && match(ctx.byCard, c.filter, { pi }); // "If this unit was placed by the ability of "X""
      case "lastDid": return !!(ctx.last && ctx.last.count > 0); // "If you revealed a card, or …"
      case "ozPutThisTurn": { // "if your Strategy card was put into the order zone this turn" / "your card was not put in your order zone by a card's ability this turn"
        const log = p.ozLog && p.ozLog.turn === S.turn ? p.ozLog.list : [];
        return log.some((x) => (!c.byAbility || x.byAbility) && match(x.card, c.filter, { pi }));
      }
      case "sungThisTurn": return p.sungTurn === S.turn; // "if your vanguard sung a Song this turn"
      case "operatedThisTurn": return (p.operatedTurn === S.turn) === (c.not ? false : true); // "if you (did not) operate a Product this turn"
      case "markers": { // "if this unit is on a (RC) with a Dragontree marker", "if you have three or more Dragontree markers"
        const keys = c.where === "self" ? (ctx.key ? [ctx.key] : []) : c.where === "vc" ? ["vc"] : c.where === "rc" ? rcOf(pi) : null;
        return cmp(markerTotal(pi, c.name, keys), c.op || "ge", +c.n || 1);
      }
      case "rodeFrom": { const vs = p.slots.vc; return vs.rodeTurn === S.turn && !!vs.rodeFrom && match(vs.rodeFrom, c.filter, { pi }); } // your vanguard was placed this turn by riding from …
      case "onRC": return !!ctx.key && ctx.key !== "vc" && rcOf(pi).includes(ctx.key);
      case "gradeVs": { const a = +p.slots.vc.card.grade, b = +P(1 - pi).slots.vc.card.grade; return ({ lt: a < b, le: a <= b, eq: a === b, ge: a >= b, gt: a > b })[c.op || "lt"]; }
      case "orderZone": return (p.orderZone || []).length >= n;
      case "vcName": return [p.slots.vc.card, p.slots.vc.heart, p.slots.vc.mate].some((x) => x && [x.name, ...(x.alias || [])].some((nm) => String(nm).toLowerCase().includes((c.text || "").toLowerCase())));
      case "inBattleAtt": return !!S.battle && S.battle.att === ctx.key && S.active === pi; // "during the battle this unit attacked"
      case "inBattleBoost": return !!S.battle && S.battle.boostKey === ctx.key && S.active === pi; // "during the battle this unit boosted"
      case "boosted": return !!S.battle && !!S.battle.boostKey && S.battle.att === ctx.key && S.active === pi; // "if this unit is boosted"
      case "countVs": return cmp(countOf(pi, c.what || "myDamage", c.filter, ctx), c.op || "gt", countOf(pi, c.vs || "oppDamage", c.filter, ctx)); // "more … than your opponent"
      case "genBreak": return gFaceUp(p) >= n;   // Generation Break N (CR 14.14)
      case "limitBreak": return p.damage.length >= n; // Limit Break N (CR 14.7)
      case "vcGrade": return p.slots.vc.card.grade >= n;
      case "oppVcGrade": return o.slots.vc.card.grade >= n;
      case "myDamage": return p.damage.length >= n;
      case "oppDamage": return o.damage.length >= n;
      case "rearCount": return rcOf(pi).filter((k) => p.slots[k]).length >= n;
      case "soul": return p.soul.length >= n;
      case "drop": return p.drop.length >= n;
      case "hand": return p.hand.length >= n;
      case "persona": return p.personaThisTurn;
      case "playedOrder": return c.filter ? (p.playedLog && p.playedLog.turn === S.turn ? p.playedLog.cards : []).some((x) => match(x, c.filter, { pi })) : p.ordersThisTurn > 0;
      case "targetVC": return !!S.battle && S.battle.tgt === "vc";
      case "targetRC": return !!S.battle && S.battle.tgt !== "vc";
      case "selfFront": return frontOf(pi).includes(ctx.key);
      case "selfBack": return BACK.includes(ctx.key);
      case "count": return cmp(countOf(pi, c.what || "mySoul", c.filter, ctx), c.op || "ge", n);
      case "unit": { // a unit (your vanguard, this unit, the opponent's vanguard, the attacker / attacked unit) matches a filter
        const at = (q, k) => (q && q.slots[k] ? q.slots[k].card : null);
        const where = { vc: [pi, "vc"], self: [pi, ctx.key], oppVc: [1 - pi, "vc"], attacker: S.battle ? [S.active, S.battle.att] : null, attacked: S.battle ? [1 - S.active, S.battle.tgt] : null }[c.who || "vc"];
        const card = where && where[1] ? at(P(where[0]), where[1]) : c.who === "self" ? ctx.card : null;
        return !!card && match(card, c.filter, { pi, ctx }) && (!where || !where[1] || slotOK(where[0], where[1], c.filter));
      }
      case "power": { // "if this unit's / your vanguard's [Power] is N or greater", "if you have a rear-guard with 20000+" (Success)
        const keys = { self: ctx.key ? [ctx.key] : [], vc: ["vc"], anyRC: rcOf(pi), anyUnit: unitsOf(pi), oppVc: null }[c.who || "self"];
        if (c.who === "oppVc") return cmp(power(1 - pi, "vc"), c.op || "ge", n);
        return (keys || []).some((k) => p.slots[k] && cmp(power(pi, k), c.op || "ge", n));
      }
      case "wentFirst": return S.first === pi;
      case "heart": { const h = p.slots.vc.heart; return !!h && match(h, c.filter, { pi, ctx }); } // "if you have a heart card with …"
      case "ritual": return p.drop.filter((x) => x.grade === 1 && x.type !== "order").length >= n; // Ritual N (CR 14.37)
      case "byOpp": return ctx.by !== undefined && ctx.by !== null && ctx.by !== pi; // retired by the opponent's card
      case "byMe": return ctx.by === pi; // by your own card's ability
      case "mainPhase": return S.active === pi && S.phase === "main" && !S.battle;
      case "inRow": return !!ctx && !!ctx.key && (c.row === "back" ? BACK.includes(ctx.key) : c.row === "bc" ? ctx.key === "bc" : frontOf(pi).includes(ctx.key)); // "Back Row (RC):"
      case "eventFrom": return String(ctx.from || "").toLowerCase() === String(c.from || "").toLowerCase(); // "if this unit was placed from hand"
      case "placedFromThisTurn": { const pf = S.placedFrom && S.placedFrom.turn === S.turn ? S.placedFrom.from[pi] : {}; return (pf[c.from] || 0) >= (+c.n || 1); }
      case "playedFrom": return !!ctx && ctx.zone === c.zone; // "if you played this card from drop"
      case "attackNoHit": return !!S.lastHit && S.lastHit.turn === S.turn && !S.lastHit.hit; // the last battle's attack did not hit
      case "damageThisTurn": return S.dmgTurn === S.turn; // "if a new card was put into any player's damage zone this turn"
      case "noOrderThisTurn": return P(pi).orderTurn !== S.turn;
      case "retiredThisTurn": { const r = S.retiredTurn && S.retiredTurn.turn === S.turn ? S.retiredTurn.n : [0, 0]; return r[c.who === "me" ? pi : 1 - pi] >= (+c.n || 1); }
      case "battlePhase": return (S.active === pi && (S.phase === "battle" || !!S.battle)) !== !!c.not; // not: "other than during battle phase"
      case "wentSecond": return S.first !== pi;
      default: return true;
    }
  }
  const selfThere = (pi, ctx) => ctx.key && P(pi).slots[ctx.key] && P(pi).slots[ctx.key].card.uid === ctx.card.uid;
  // the Counter-Blast actually needed after a discount for this card ("reduce the next [Counter-Blast] … by ①")
  function cbNeed(pi, n, ctx) {
    const d = P(pi).cbDisc;
    if (!d || d.turn !== S.turn || (d.uid != null && !(ctx && ctx.card && ctx.card.uid === d.uid))) return n;
    return Math.max(0, n - d.n);
  }
  let worldDepth = 0;
  function worldOf(pi) {
    const p = P(pi);
    if (worldDepth) return p.world || "";
    worldDepth++;
    try {
      let w = p.world || "";
      for (const card of (p.orderZone || []).filter((x) => !x.faceDown)) for (const ab of card.abilities || []) {
        if (ab.kind !== "CONT" || !(ab.conds || []).every((x) => condOK(pi, x, { card }))) continue;
        for (const x of ab.effects || []) if (x.type === "setWorld" && !x.dur && (!x.ifCond || condOK(pi, x.ifCond, { card }))) w = x.text || w;
      }
      return w;
    } finally { worldDepth--; }
  }
  function canPay(pi, c, ctx) {
    const p = P(pi), n = +c.n || 1;
    switch (c.type) {
      case "CB": { const need = cbNeed(pi, n, ctx); return c.filter ? p.damage.filter((d) => !d.down && match(d, c.filter, { pi, ctx })).length >= need : faceUp(p) >= need; }
      case "SB": return (c.filter ? p.soul.filter((x) => match(x, c.filter, { pi, ctx })) : p.soul).length >= n;
      case "restRC": return rcOf(pi).filter((k) => p.slots[k] && !p.slots[k].rest && match(p.slots[k].card, c.filter, { pi, ctx: { ...ctx, card: ctx.card } }) && !(c.filter && c.filter.other && k === ctx.key)).length >= n;
      case "EB": return p.energy >= n;
      case "reveal": return c.from === "self" ? !!ctx.card : (p[ZONE_OF[c.from] || c.from] || []).filter((x) => match(x, c.filter, { pi, ctx })).length >= n;
      case "lockRC": return rcOf(pi).filter((k) => p.slots[k] && !p.slots[k].locked && match(p.slots[k].card, c.filter, { pi, ctx })).length >= n;
      case "discardPlant": return plantCards(pi).length >= n; // "discard two plant gauges"
      case "rcToPlant": return blastKeys(pi).length > 0 && rcOf(pi).filter((k) => p.slots[k] && k !== ctx.key && !p.slots[k].locked).length >= (+c.min || n || 1);
      case "payGauge": { const own = ctx.key && p.slots[ctx.key] && p.slots[ctx.key].gauge ? p.slots[ctx.key].gauge.length : 0; return own >= n || unitsOf(pi).reduce((t, k) => t + ((p.slots[k] && p.slots[k].gauge) || []).length, 0) >= n; }
      case "discard": return p.hand.filter((x) => match(x, c.filter, { pi, ctx })).length >= n;
      case "move": { const need = c.to === "removed" && p.removeDisc && p.removeDisc.turn === S.turn ? Math.max(0, n - p.removeDisc.n) : n; return need === 0 || moveCandidates(pi, c, ctx).length >= (c.from === "self" ? 1 : need); }
      case "gFaceUp": return (p.gDeck || []).filter((x) => match(x, c.filter, { pi, ctx })).length >= n; // turn face-down G zone cards face up
      case "restSelf": return selfThere(pi, ctx) && !P(pi).slots[ctx.key].rest;
      case "retireSelf": case "selfToSoul": return selfThere(pi, ctx) && ctx.key !== "vc";
      case "retireRC": return rcOf(pi).filter((k) => p.slots[k] && k !== ctx.key && match(p.slots[k].card, c.filter, { pi, ctx })).length >= n;
      case "discardGrades": return handGrades(p.hand) >= n; // discard cards whose grades total N or more
      case "oneOf": return (c.options || []).some((opt) => opt.every((x) => canPay(pi, x, ctx))); // "[Counter-Blast 1] or [Energy-Blast 3]"
      case "dropToTop": { const max = c.maxTrig === "" || c.maxTrig === undefined ? n : +c.maxTrig; return p.drop.length >= n && p.drop.filter((x) => !x.trigger).length + Math.min(max, p.drop.filter((x) => x.trigger).length) >= n; }
      default: return true;
    }
  }
  async function pay(pi, c, ctx) {
    const p = P(pi), n = +c.n || 1;
    switch (c.type) {
      case "lockRC": { // "[COST][lock a rear-guard]"
        const ks = rcOf(pi).filter((k) => p.slots[k] && !p.slots[k].locked && match(p.slots[k].card, c.filter, { pi, ctx }));
        const us = await chooseUnits(pi, `Lock ${n} of your rear-guards`, ks.map((k) => ({ pi, key: k })), n);
        for (const u of us) { p.slots[u.key].locked = true; p.slots[u.key].rest = false; log(`🔒 ${p.slots[u.key].card.name} is locked`); }
        break;
      }
      case "reveal": { // "reveal a grade 3 card with "X" from hand / ride deck": shown, stays where it is
        if (c.from === "self") { log(`${p.name} reveals ${ctx.card ? ctx.card.name : "this card"}`); ctx.revealed = ctx.card ? [ctx.card] : []; break; }
        const zone = p[ZONE_OF[c.from] || c.from] || [];
        const shown = await chooseCards(pi, `Reveal ${n} for the cost`, zone.filter((x) => match(x, c.filter, { pi, ctx })), n, n);
        log(`${p.name} reveals ${shown.map((x) => x.name).join(", ")}`);
        ctx.revealed = shown;
        break;
      }
      case "discardPlant": { // "[COST][discard two plant gauges]"
        const all = plantCards(pi);
        const picked = all.length <= n ? all : await chooseCards(pi, `Discard ${n} plant gauge${n > 1 ? "s" : ""}`, all, n, n);
        for (const c of picked) {
          for (const k of unitsOf(pi)) { const g = p.slots[k] && p.slots[k].gauge; if (g && g.includes(c)) g.splice(g.indexOf(c), 1); }
          c.plant = false; p.drop.push(c);
          collect(pi, null, "plantDiscarded", { card: c, zone: "drop", subject: c });
        }
        (ctx.paid = ctx.paid || []).push(...picked);
        log(`${p.name} discards ${picked.length} plant gauge${picked.length > 1 ? "s" : ""}`);
        break;
      }
      case "rcToPlant": { // "[COST][Put two or more, up to three other rear-guards face up as this unit's plant gauge]"
        const ks = rcOf(pi).filter((k) => p.slots[k] && k !== ctx.key && !p.slots[k].locked);
        const lo = +c.min || n || 1, hi = Math.max(lo, +c.max || lo);
        const ids = await choose(pi, `Put ${lo}${hi > lo ? "–" + hi : ""} rear-guards into the plant gauge`, ks.map((key) => ({ id: key, label: `${slotName(key)}: ${p.slots[key].card.name}`, card: p.slots[key].card })), lo, Math.min(hi, ks.length));
        const us = ids.map((key) => ({ pi, key }));
        for (const u of us) { const sl = p.slots[u.key]; if (!sl) continue; const card = sl.card; leaveCircle(pi, u.key, "drop"); p.drop.splice(p.drop.indexOf(card), 1); await putPlant(pi, card); }
        break;
      }
      case "payGauge": { // the gauge of this unit first, else choose a unit with gauge
        let left = n;
        const take = (k) => { const g = p.slots[k] && p.slots[k].gauge; while (left > 0 && g && g.length) { const x = g.pop(); x.down = false; p.drop.push(x); left--; } };
        if (ctx.key) take(ctx.key);
        while (left > 0) {
          const ks = unitsOf(pi).filter((k) => p.slots[k] && p.slots[k].gauge && p.slots[k].gauge.length);
          if (!ks.length) break;
          const [u] = await chooseUnits(pi, "Pay a gauge: choose a unit with equip gauge", ks.map((k) => ({ pi, key: k })), 1);
          take(u ? u.key : ks[0]);
        }
        log(`${p.name} pays ${n} gauge`);
        break;
      }
      case "CB": {
        const n0 = n; const need = cbNeed(pi, n0, ctx);
        if (need < n0) { p.cbDisc = null; log(`Counter-Blast reduced by ${n0 - need}`); }
        const up = p.damage.filter((d) => !d.down && match(d, c.filter, { pi, ctx }));
        const picked = c.filter && up.length > need ? await chooseCards(pi, `Counter-Blast ${need}: choose face-up damage cards`, up, need, need) : up.slice(0, need);
        picked.forEach((d) => (d.down = true));
        break;
      }
      case "oneOf": {
        const ok = (c.options || []).filter((opt) => opt.every((x) => canPay(pi, x, ctx)));
        let pick = ok[0];
        if (ok.length > 1) { const [id] = await choose(pi, "Pay which cost?", ok.map((opt, i) => ({ id: "c" + i, label: opt.map((x) => (SCHEMA.costs[x.type] ? SCHEMA.costs[x.type].text(x) : x.type)).join(" & ") })), 1, 1); pick = ok[+String(id).slice(1)] || ok[0]; }
        for (const x of pick || []) await pay(pi, x, ctx);
        break;
      }
      case "discardGrades": {
        for (let tries = 0; tries < 5; tries++) {
          const picked = await chooseCards(pi, `Discard cards from your hand whose grades total ${n} or more`, p.hand, 1, p.hand.length);
          if (handGrades(picked) < n) { log(`Those cards total grade ${handGrades(picked)}; you need ${n} or more. Choose again.`); continue; }
          picked.forEach((x) => { p.hand.splice(p.hand.indexOf(x), 1); p.drop.push(x); discarded(pi, x); });
          break;
        }
        break;
      }
      case "restRC": {
        const keys = rcOf(pi).filter((k) => p.slots[k] && !p.slots[k].rest && match(p.slots[k].card, c.filter, { pi, ctx }) && !(c.filter && c.filter.other && k === ctx.key));
        const us = await chooseUnits(pi, `Rest ${n} of your rear-guards`, keys.map((k) => ({ pi, key: k })), n);
        us.forEach((u) => { if (p.slots[u.key]) p.slots[u.key].rest = true; });
        break;
      }
      case "SB": {
        const picked = await chooseCards(pi, `Soul-Blast ${n}: choose cards from soul`, c.filter ? p.soul.filter((x) => match(x, c.filter, { pi, ctx })) : p.soul, n, n);
        picked.forEach((x) => { p.soul.splice(p.soul.indexOf(x), 1); p.drop.push(x); collect(pi, null, "soulToDrop", { card: x, zone: "soul", subject: x }); });
        ctx.paid = [...(ctx.paid || []), ...picked];
        collectAll(pi, "soulBlasted", { n: picked.length, byKey: ctx.key, byPi: pi }); // "when you Soul-Blast 4 or more at the same time for the cost of your vanguard's ability"
        break;
      }
      case "EB": p.energy -= n; break;
      case "discard": {
        const picked = await chooseCards(pi, `Discard ${n} card(s)`, p.hand.filter((x) => match(x, c.filter, { pi, ctx })), n, n);
        ctx.paid = [...(ctx.paid || []), ...picked];
        picked.forEach((x) => { p.hand.splice(p.hand.indexOf(x), 1); p.drop.push(x); discarded(pi, x); });
        break;
      }
      case "restSelf": p.slots[ctx.key].rest = true; break;
      case "retireSelf": retireBy(pi, ctx.key, pi); break;
      case "selfToSoul": { const c0 = p.slots[ctx.key].card; p.soul.push(c0); p.slots[ctx.key] = null; collect(pi, null, "rcToSoul", { card: c0, zone: "RC", subject: c0 }); soulEvent(pi, c0, "RC"); break; }
      case "dropToTop": {
        // choose N drop cards (at most maxTrig trigger units) and put them on top of the deck (CR 14.11)
        const max = c.maxTrig === "" || c.maxTrig === undefined ? n : +c.maxTrig;
        let picked = [];
        for (let tries = 0; tries < 5; tries++) {
          picked = await chooseCards(pi, `Return ${n} cards from your drop to the top of your deck${max < n ? ` (at most ${max} trigger units)` : ""}`, p.drop, n, n);
          if (picked.filter((x) => x.trigger).length <= max) break;
          log(`At most ${max} trigger units. Choose again.`);
        }
        picked.forEach((x) => { p.drop.splice(p.drop.indexOf(x), 1); p.deck.push(x); });
        break;
      }
      case "move": { if (c.to === "removed" && p.removeDisc && p.removeDisc.turn === S.turn) { const left = Math.max(0, (+c.n || 1) - p.removeDisc.n); log(`${p.name} removes ${p.removeDisc.n} card(s) less for this cost`); p.removeDisc = null; if (!left) break; c = { ...c, n: left }; } // "reduce the next number of cards you remove for the cost … by one"
        const r = await moveCards(pi, { ...c, upTo: false }, ctx); if (r && r.cards && r.cards.length) { ctx.revealed = r.cards; ctx.paid = [...(ctx.paid || []), ...r.cards]; } break; }
      case "gFaceUp": {
        const picked = await chooseCards(pi, `Turn ${n} face-down card(s) in your G zone face up`, p.gDeck.filter((x) => match(x, c.filter, { pi, ctx })), n, n);
        picked.forEach((x) => { p.gDeck.splice(p.gDeck.indexOf(x), 1); p.gUp.push(x); });
        log(`${p.name} turns ${picked.map((x) => x.name).join(", ")} face up in the G zone`);
        break;
      }
      case "retireRC": {
        const us = await chooseUnits(pi, `Retire ${n} of your rear-guards`, unitsAt(pi, rcOf(pi)).filter((u) => u.key !== ctx.key && match(P(pi).slots[u.key].card, c.filter, { pi, ctx })), n);
        us.forEach((u) => retireBy(u.pi, u.key, pi));
        break;
      }
    }
  }

  // ---------- resolving abilities ----------
  const usedKey = (card, i) => `${card.uid}:${i}`;
  const gameKey = (pi, card, i) => `${pi}:${card.name}:${i}`;
  function costsOf(pi, ab, ctx) {
    const cs = ab.costs || [];
    const ci = ab.costIf;
    if (!ci || !condOK(pi, ci.cond, ctx)) return cs;
    if (ci.lose) return [];
    if (ci.reduce) return cs.map((c) => (c.type === ci.reduce.type ? { ...c, n: Math.max(0, (+c.n || 1) - (+ci.reduce.n || 1)) } : c)).filter((c) => !(c.type === ci.reduce.type && c.n === 0));
    return cs;
  }
  function ready(pi, card, ab, i, ctx) {
    const pl = P(pi);
    if (card.regalis && pl.regalisUsed >= 1 && !card.regalisAgain) return false; // card.regalisAgain: "can be resolved even if you have resolved a Regalis Piece ability this fight"       // Regalis Piece: once per game (CR 14.51)
    if (ab.once === "divine" && pl.divineUsed) return false;     // Divine Skill: one per game across all your cards (CR 12.3.3)
    if (ab.once === "unique" && pl.uniqueUsed) return false;     // Unique Skill: same, separate icon
    if (ab.once === "turn" && S.used.has(usedKey(card, i))) return false;
    if (ab.once === "nameTurn" && S.used.has(`${pi}:name:${card.name}:${i}`)) return false; // "may only be used by a card with the same name once a turn"
    if (ab.once === "game" && S.usedGame.has(gameKey(pi, card, i))) return false;
    if ((ab.effects || []).length && ab.effects.every((e) => e.type === "manual") && !(ab.costs || []).length) return false; // nothing the game can do
    if (!(ab.conds || []).every((c) => condOK(pi, c, ctx))) return false;
    // Seek Mate needs a vanguard that has never been in legion (CR 14.11)
    if ((ab.effects || []).some((e) => e.type === "seekMate")) {
      const vs = P(pi).slots.vc;
      if (vs.mate || vs.card.type === "g" || P(pi).legionUsed.includes(vs.card.uid)) return false;
    }
    return costsOf(pi, ab, ctx).every((c) => canPay(pi, c, ctx));
  }
  async function resolve(pi, card, ab, i, ctx, ask) {
    if (!ready(pi, card, ab, i, ctx)) return false;
    if (ask && !(await yesNo(pi, `Use ability of ${card.name}?\n${describeAbility(ab)}`))) return false;
    if (!ready(pi, card, ab, i, ctx)) return false;
    if (ab.once === "turn") S.used.add(usedKey(card, i));
    if (ab.once === "nameTurn") S.used.add(`${pi}:name:${card.name}:${i}`);
    if (ab.once === "game") S.usedGame.add(gameKey(pi, card, i));
    if (ab.once === "divine") P(pi).divineUsed = true;
    if (ab.once === "unique") P(pi).uniqueUsed = true;
    if (card.regalis) P(pi).regalisUsed++;
    log(`✦ ${card.name}: ${describeAbility(ab)}`);
    // the big skills get a cutscene of their own (the screen shows S.resolving.special during the "skill" beat)
    const special = ab.once === "divine" ? "DIVINE SKILL" : ab.once === "unique" ? "UNIQUE SKILL" : card.regalis ? "REGALIS PIECE" : "";
    S.resolving = { pi, uid: card.uid, kind: ab.kind, i, n: ((S.resolving && S.resolving.n) || 0) + 1, ...(special ? { special } : {}) }; // the screen plays a cut-in when n changes
    if (special) await beat("skill");
    depth++; // abilities triggered while this resolves wait for the next check timing
    try {
      for (const c of costsOf(pi, ab, ctx)) await pay(pi, c, ctx);
      const prevCause = S.cause;
      S.cause = { pi, card, ab }; // "placed by the ability of X" / "by the <DrægDress> ability"
      try { await runEffects(pi, ab.effects || [], { ...ctx, card }); } finally { S.cause = prevCause; }
    } finally { depth--; }
    await settle();
    return true;
  }
  // ---------- check timing (CR 11.6) ----------
  // AUTO abilities don't resolve on the spot: they wait in S.queue. At a check timing rule actions
  // come first, then the turn player resolves their waiting abilities one by one in the order they
  // choose, then the other player; abilities triggered meanwhile join the queue.
  let depth = 0, inCheck = false, qN = 0;
  // events about a card that just changed place: its printed zone is where it was, so the zone isn't checked
  const ZONE_FREE = new Set(["overDrive", "leftGC", "soulToDrop", "rcToSoul", "returnedHand", "originalDress", "armed", "boundFromRC", "rcToDeck", "replacedBy", "ozToDrop", "plantDiscarded"]);
  function collect(pi, key, event, extra = {}) {
    if (over()) return;
    const list = extra.card ? ownAbilities(extra.card) : key ? abilitiesAt(pi, key) : [];
    const zone = extra.zone || zoneOf(key);
    for (const { card, ab, i } of list) {
      if (ab.kind !== "AUTO" || ab.when !== event || (!ZONE_FREE.has(event) && !zoneOK(ab.zone, zone))) continue;
      if (!whenOK(pi, ab, extra, card, key)) continue;
      S.queue.push({ id: ++qN, pi, i, ab, card, ctx: { key, zone, ...extra, card } });
    }
  }
  // AUTO event details: extra.subject = the card the event is about (placed / retired / revealed / discarded…), extra.from = where it came from,
  // extra.subjectKey = its circle, extra.byKey / byPi = the circle and player whose ability caused it, extra.n = how many (Soul-Blast N at once)
  function whenOK(pi, ab, extra, card, key) {
    if (ab.whenFilter && Object.keys(ab.whenFilter).length && !(extra.subject && match(extra.subject, ab.whenFilter, { pi, ctx: { card, key } }))) return false;
    // "in the same column as this unit"
    const sk = extra.subjectKey || extra.placedKey;
    if (ab.whenColumn && !(key && sk && sk !== key && COL[key] && COL[key] === COL[sk])) return false;
    // "by the ability of your vanguard (with "X" in its card name)"
    if (ab.whenByVC && !(extra.byKey === "vc" && extra.byPi === pi && (typeof ab.whenByVC !== "object" || match(P(pi).slots.vc.card, ab.whenByVC, { pi })))) return false;
    if (ab.whenMin && !((+extra.n || 0) >= +ab.whenMin)) return false;
    // "by the ability of your grade 3 or greater card with "X" in its card name"
    if (ab.whenByCard && !(extra.byPi === pi && extra.byCard && match(extra.byCard, ab.whenByCard, { pi }))) return false;
    if (ab.whenRideCost && !extra.rideCost) return false; // "discarded from hand while riding from the ride deck"
    if (ab.whenFrom) {
      const from = extra.from || "";
      if (ab.whenFrom === "notHand" ? from === "hand" : from !== ab.whenFrom) return false;
    }
    return true;
  }
  function collectAll(pi, event, extra = {}) {
    for (const k of unitsOf(pi)) if (P(pi).slots[k]) collect(pi, k, event, extra);
    for (const card of (P(pi).orderZone || []).filter((c) => !c.faceDown)) collect(pi, null, event, { ...extra, card, zone: "OZ" });
    collectZones(pi, event, extra);
  }
  // abilities on cards in the hand, drop, soul, damage zone, bind zone or G zone (face up) that listen to this event
  function collectZones(pi, event, extra = {}) {
    const p = P(pi);
    for (const [zone, z] of ZONE_LISTS) for (const card of p[z] || []) {
      if (card.down && zone === "damage") continue; // face-down cards have no abilities
      if (card === extra.card) continue; // already collected as the event's own card
      if ((card.abilities || []).some((ab) => ab.kind === "AUTO" && ab.when === event && ab.zone === zone)) collect(pi, null, event, { ...extra, card, zone });
    }
  }
  async function settle() { if (depth === 0 && !inCheck) await checkTiming(); }
  async function fire(pi, key, event, extra = {}) { collect(pi, key, event, extra); await settle(); }
  async function fireAll(pi, event, extra = {}) { collectAll(pi, event, extra); await settle(); }
  async function checkTiming() {
    inCheck = true;
    try {
      for (;;) {
        ruleActions();
        if (over()) return;
        let mine = S.queue.filter((q) => q.pi === S.active);
        if (!mine.length) mine = S.queue.filter((q) => q.pi !== S.active);
        if (!mine.length) return;
        let item = mine[0];
        if (FLOW.confirmAuto) {
          // every waiting ability is shown with its text and waits for a press ("you may" ones can be left unused)
          const usable = mine.filter((q) => { const a = q.ab || q.card.abilities[q.i]; return a && ready(q.pi, q.card, a, q.i, q.ctx); });
          if (!usable.length) { mine.forEach((q) => S.queue.splice(S.queue.indexOf(q), 1)); continue; }
          const opts = [];
          for (const q of usable) {
            const a = q.ab || q.card.abilities[q.i];
            opts.push({ id: "q" + q.id, label: `Activate · ${q.card.name}: ${describeAbility(a)}`, uid: q.card.uid, abi: a === (q.card.abilities || [])[q.i] ? q.i : null });
            if (!a.mandatory) opts.push({ id: "x" + q.id, label: `Don't use · ${q.card.name}`, uid: q.card.uid });
          }
          const [pick] = await choose(item.pi, "Select the ability to resolve", opts, 1, 1, true);
          const skip = String(pick || "").startsWith("x");
          item = usable.find((q) => (skip ? "x" : "q") + q.id === pick) || usable[0];
          S.queue.splice(S.queue.indexOf(item), 1);
          if (skip) { log(`${item.card.name}: not used`); continue; }
          const ab2 = item.ab || item.card.abilities[item.i];
          if (ab2) await resolve(item.pi, item.card, ab2, item.i, item.ctx, false); // picking it is the yes
          continue;
        }
        if (mine.length > 1) {
          const opts = mine.map((q) => ({ id: "q" + q.id, label: `${q.card.name}: ${describeAbility(q.ab || q.card.abilities[q.i])}`, card: q.card }));
          const [pick] = await choose(item.pi, "Choose which of your abilities resolves next", opts, 1, 1);
          item = mine.find((q) => "q" + q.id === pick) || item;
        }
        S.queue.splice(S.queue.indexOf(item), 1);
        const ab = item.ab || item.card.abilities[item.i];
        if (ab) await resolve(item.pi, item.card, ab, item.i, item.ctx, !ab.mandatory); // mandatory = no "you may"
      }
    } finally { inCheck = false; }
  }

  // ---------- moving cards ----------
  // ---------- G zone ----------
  const gFaceUp = (p) => p.gUp.length + (p.slots.vc && p.slots.vc.card.type === "g" ? 1 : 0);
  function toGZone(p, g) {
    if (g.ultimate) { // Ultimate Stride: when it returns, the whole G zone is removed from the game (CR 14.13)
      p.removed.push(g, ...p.gUp, ...p.gDeck);
      p.gUp = []; p.gDeck = [];
      log(`${g.name} returns: the G zone of ${p.name} is removed from the game`);
    } else p.gUp.push(g);
  }
  // A card leaving a circle: G units go face up to the G zone; a strided vanguard's heart becomes the vanguard again
  function leaveCircle(pi, key, dest) {
    const p = P(pi), s = p.slots[key];
    if (!s) return;
    if (s.card.type === "g") {
      toGZone(p, s.card);
      if (key === "vc" && s.heart) { s.card = s.heart; s.heart = null; s.mate = s.heartMate || null; s.heartMate = null; return; }
    } else p[dest].push(s.card);
    if (s.under && s.under.length) p.drop.push(...s.under); // the originalDress separates (CR 6.7)
    if (s.gauge && s.gauge.length) { s.gauge.forEach((g) => (g.down = false)); p.drop.push(...s.gauge); s.gauge = []; } // equip gauge goes with the unit
    p.slots[key] = null;
  }
  function retire(pi, key) { leaveCircle(pi, key, "drop"); }
  function bindUnit(pi, key, byPi = null, byKey = null) {
    const c = P(pi).slots[key] && P(pi).slots[key].card;
    leaveCircle(pi, key, "bind");
    if (!c || key === "vc") return;
    collect(pi, null, "boundFromRC", { card: c, zone: "RC", subject: c, byPi, byKey });
    collectAll(1 - pi, "oppBound", { subject: c, byPi, byKey });
  }
  // from = where the card came from ("hand", "deck", "drop", "soul", "bind", "damage"…), for "when placed from hand" etc.
  async function place(pi, card, key, from = "", opts = {}) {
    const p = P(pi);
    if (p.slots[key]) { const oldC = p.slots[key].card; collect(pi, null, "replacedBy", { card: oldC, zone: "RC", subject: card, placedKey: key }); log(`${oldC.name} was replaced and retired`); retireBy(pi, key, null); }
    p.slots[key] = slot(card);
    if (from) { const pf = (S.placedFrom = S.placedFrom && S.placedFrom.turn === S.turn ? S.placedFrom : { turn: S.turn, from: [{}, {}] }); pf.from[pi][from] = (pf.from[pi][from] || 0) + 1; } // "if your unit was placed on (RC) from soul this turn"
    log(`${p.name} calls ${card.name}${from === "token" ? " (token)" : from && from !== "hand" ? " from the " + from : ""}`);
    // Harmony (CR 14.33): when your other unit is placed in the same column as a Harmony unit, both are in harmony until end of turn
    for (const k of unitsOf(pi)) {
      const sl = p.slots[k];
      if (k !== key && sl && COL[k] && COL[k] === COL[key] && sl.card.harmony) {
        for (const kk of [k, key]) if (!hasState(pi, kk, "harmony")) { addMod(pi, kk, { stat: "state", name: "harmony", until: S.turn }); collect(pi, kk, "harmonized"); }
        log(`♪ ${sl.card.name} and ${card.name} are in harmony`);
      }
    }
    collect(pi, key, "placedRC", { from, subject: card, ...(S.cause ? { byCard: S.cause.card, byPi: S.cause.pi } : {}) });
    collect(pi, key, "placed", { from, subject: card }); // "when placed" (VC or RC)
    const byC = S.cause ? { byCard: S.cause.card, byPi: S.cause.pi } : {};
    for (const k of unitsOf(pi)) if (k !== key && p.slots[k]) collect(pi, k, "allyPlacedRC", { placedKey: key, from, subject: card, ...byC });
    collectZones(pi, "allyPlacedRC", { placedKey: key, from, subject: card, ...byC });
    collectAll(1 - pi, "oppPlacedRC", { from, subject: card });
    if (opts.beat) await beat(opts.beat); // the screen shows the call before the unit's abilities resolve
    await settle();
  }
  async function callAnywhere(pi, card, from = "", row = "") {
    if (card.cantBeCalled) { log(`${card.name} can't be called; it goes to the drop`); P(pi).drop.push(card); return; }
    const keys = row === "back" ? rcOf(pi).filter((k) => BACK.includes(k)) : row === "front" ? frontOf(pi).filter((k) => k !== "vc") : row && row.startsWith("colback:") ? rcOf(pi).filter((k) => BACK.includes(k) && COL[k] && COL[k] === COL[row.slice(8)]) : row && row.startsWith("col:") ? rcOf(pi).filter((k) => COL[k] && COL[k] === COL[row.slice(4)]) : row && row.startsWith("key:") ? rcOf(pi).filter((k) => k === row.slice(4)) : rcOf(pi); // "call it to a back row (RC)" / "in the same column as this unit"
    const usable = keys.filter((k) => !(k === "bc" && ruleOn(pi, "noBC", card)));
    if (!usable.length) { log(`No circle ${card.name} can be called to; it goes to the drop`); P(pi).drop.push(card); return; }
    const opts = usable.map((k) => ({ id: k, label: `${slotName(k)}${P(pi).slots[k] ? " (replace " + P(pi).slots[k].card.name + ")" : " (empty)"}` }));
    const [key] = await choose(pi, `Call ${card.name} to which circle?`, opts, 1, 1);
    await place(pi, card, key, from);
  }
  // a rear-guard is retired: its "when retired" abilities (it is in the drop now), "when your other rear-guard is retired",
  // and the opponent's "when your opponent's rear-guard is retired" (CR 11.2.1: look-back triggers)
  function retireBy(pi, key, byPi) {
    const sl = P(pi).slots[key];
    if (!sl) return;
    const card = sl.card, wasLocked = sl.locked;
    card.wasHollowed = hasState(pi, key, "hollowed"); // "When this hollowed unit is retired"
    retire(pi, key);
    if (wasLocked || key === "vc") return;
    (S.retiredTurn = S.retiredTurn && S.retiredTurn.turn === S.turn ? S.retiredTurn : { turn: S.turn, n: [0, 0] }).n[pi]++; // "if your opponent's rear-guard was retired this turn"
    collect(pi, null, "retired", { card, zone: "RC", subject: card, by: byPi });
    collectAll(pi, "allyRetired", { subject: card, by: byPi });
    collectAll(1 - pi, "oppRetired", { subject: card, by: byPi });
  }
  // Replacement abilities (kind "REPL", CR 11.4): "If this unit would be retired, … instead". Before the event happens,
  // a matching REPL ability may run (optional ones ask; costs must be paid); then the card goes to ab.insteadTo
  // ("stay" = it stays where it is) and the event doesn't happen. Returns the destination, or null when nothing replaced it.
  async function replaceFor(pi, card, events, ctx) {
    const list = ctx.key ? abilitiesAt(pi, ctx.key) : ownAbilities(card);
    for (const { card: c, ab, i } of list) {
      if (ab.kind !== "REPL" || !events.includes(ab.when)) continue;
      if (ab.zone && ab.zone !== "any" && !zoneOK(ab.zone, ctx.zone)) continue;
      if (!ready(pi, c, ab, i, ctx)) continue;
      if (!ab.mandatory && !(await yesNo(pi, `${c.name}: replace it?\n${describeAbility(ab)}`))) continue;
      if (await resolve(pi, c, ab, i, ctx, false)) return ab.insteadTo || "stay";
    }
    return null;
  }
  const PLACE_NAME = { stay: "stays", soul: "goes to the soul", hand: "goes to the hand", deckTop: "goes on top of the deck", deckBottom: "goes to the bottom of the deck", bind: "is bound", removed: "is removed" };
  // retire a rear-guard, unless a replacement ability says otherwise. Returns true when it was retired.
  async function retireUnit(pi, key, byPi) {
    const sl = P(pi).slots[key];
    if (!sl || key === "vc") return false;
    const events = ["wouldBeRetired", ...(byPi !== null && byPi !== undefined && byPi !== pi ? ["wouldBeRetiredByOpp"] : [])];
    const to = sl.locked ? null : await replaceFor(pi, sl.card, events, { key, zone: zoneOf(key), card: sl.card, by: byPi });
    if (!to) { retireBy(pi, key, byPi); return true; }
    const c = sl.card;
    if (to !== "stay" && P(pi).slots[key] && P(pi).slots[key].card === c && takeAnywhere(pi, c)) await putCard(pi, c, to, pi);
    log(`↺ ${c.name} ${PLACE_NAME[to] || "goes to " + to} instead of being retired`);
    return false;
  }
  // a card goes from the hand to the drop by a cost or an effect (discarding)
  function discarded(pi, card, extra = {}) { collect(pi, null, "discarded", { card, zone: "hand", subject: card, ...extra }); collectAll(pi, "allyDiscarded", { subject: card, ...extra }); }
  // any card put into a player's soul ("when a card is put into your soul"); from = "RC" when a rear-guard went there
  function soulEvent(pi, card, from = "") {
    if (from === "RC") (S.rcSoulTurn = S.rcSoulTurn && S.rcSoulTurn.turn === S.turn ? S.rcSoulTurn : { turn: S.turn, n: [0, 0] }).n[pi]++; // "if two or more of your cards were put from (RC) into your soul this turn"
    collectAll(pi, "cardToSoul", { subject: card, from });
  }
  async function sendTo(pi, card, dest, from = "deck") {
    const p = P(pi);
    if (dest === "RC" && card.type !== "order") return callAnywhere(pi, card, from);
    if (dest === "soul") p.soul.push(card);
    else p.hand.push(card);
  }

  // ---------- effects ----------
  // Effects run in order. Each step's result {count, cards} is "the step before" for the next one:
  // e.onlyIf: "did" / "didNot" / "match" (its cards include e.onlyFilter) / "noMatch" → "if you did…", "if a grade 3 was revealed…".
  // A "chooseOpts" step asks which option letters (e.opt = "A".."D" on the following steps) to perform.
  async function runEffects(pi, effs, ctx) {
    let last = ctx.laterLast || null, opts = null;
    const laterBatch = {}; // the steps for "the end of that battle / turn" run together then (so "if you paid" sees the cost)
    for (const e of effs) {
      if (over()) break;
      if (e.type === "chooseOpts") {
        if (e.onlyIf === "did" && !(last && last.count > 0)) { opts = new Set(); continue; } // "If you revealed a card, perform one of the following"
        // an option whose own cost can't be paid can't be chosen; one that moves "the revealed card" needs it to match
        const lastCards = (last && last.cards) || [];
        const letters = [...new Set(effs.filter((x) => x.opt).map((x) => x.opt))].sort()
          .filter((L) => !effs.some((x) => x.opt === L && x.type === "payCost" && !(x.costs || []).every((c) => canPay(pi, c, ctx))))
          .filter((L) => !effs.some((x) => x.opt === L && x.type === "move" && x.fromLast && !lastCards.some((c) => match(c, x.filter, { pi, ctx }))));
        if (!letters.length) { opts = new Set(); last = { count: 0, cards: [] }; continue; }
        const opt = letters.map((L) => ({ id: L, label: `${L}: ${effs.filter((x) => x.opt === L).map((x) => SCHEMA.effects[x.type] ? SCHEMA.effects[x.type].text(x) : x.type).join(", then ")}` }));
        const k = Math.max(1, +e.n || 1);
        if (e.allIf && condOK(pi, e.allIf, ctx)) { opts = new Set(letters); if (!e.keepLast) last = { count: opts.size, cards: [] }; continue; }
        opts = new Set(await choose(pi, `Choose ${k} of the following`, opt, Math.min(k, opt.length), Math.min(k, opt.length)));
        if (!e.keepLast) last = { count: opts.size, cards: [] }; // keepLast: the options act on the card the step before handled
        continue;
      }
      if (e.opt && !(opts && opts.has(e.opt))) continue;
      if (e.later) {
        if (!laterBatch[e.later]) (S.later = S.later || []).push(laterBatch[e.later] = { pi, effs: [], ctx: { ...ctx, last, laterLast: last }, at: e.later, turn: S.turn });
        laterBatch[e.later].effs.push({ ...e, later: "" });
        continue;
      }
      if (e.ifCond && !condOK(pi, e.ifCond, { ...ctx, last })) continue; // "…, and if X, Y" (a later step checks it when it runs) // "at the end of that battle / turn, …"
      if (e.onlyIf) {
        const L = last || { count: 0, cards: [] };
        const hit = (L.cards || []).some((c) => match(c, e.onlyFilter, { pi, ctx }));
        const ok = { did: L.count > 0, didNot: L.count === 0, match: hit, noMatch: !hit }[e.onlyIf];
        if (ok === false) continue;
      }
      let step = e;
      if (e.lookMore && (!e.lookMore.cond || condOK(pi, e.lookMore.cond, ctx))) step = { ...step, look: e.lookMore.all ? Math.max(1, P(pi).deck.length) : +e.lookMore.n };
      if (e.nCount) { const k = countOf(pi, e.nCount.what, e.nCount.filter, { ...ctx, last }); if (k <= 0) { last = { count: 0, cards: [] }; continue; } step = { ...e, n: k }; }
      const r = await effect(pi, step, { ...ctx, last });
      last = r && typeof r === "object" ? { count: r.count || 0, cards: r.cards || [] } : { count: 1, cards: [] };
    }
    return last;
  }
  // steps an ability left for "the end of that battle / turn"
  async function runLater(at) {
    const due = (S.later || []).filter((x) => x.at === at || (at === "turn" && x.at === "battle"));
    if (!due.length) return;
    S.later = (S.later || []).filter((x) => !due.includes(x));
    for (const x of due) { if (over()) break; if (x.effs) { log(`⏰ ${x.ctx.card ? x.ctx.card.name + ": " : ""}${x.effs.map((e) => (SCHEMA.effects[e.type] ? SCHEMA.effects[e.type].text(e) : e.type)).join(", then ")}`); depth++; try { await runEffects(x.pi, x.effs, x.ctx); } finally { depth--; } continue; } if (x.e.ifCond && !condOK(x.pi, x.e.ifCond, x.ctx)) continue; log(`⏰ ${x.ctx.card ? x.ctx.card.name + ": " : ""}${SCHEMA.effects[x.e.type] ? SCHEMA.effects[x.e.type].text(x.e) : x.e.type}`); depth++; try { await effect(x.pi, x.e, x.ctx); } finally { depth--; } }
    await settle();
  }
  // ---------- Move cards (Ability Language v2): any zone → any zone ----------
  // e = {from, to, n, upTo, all, random, look (deck top: how many to look at), rest (where the rest go), filter, chooser: "me"|"opp", reveal}
  const ZONE_OF = { automod: "automod", rideDeck: "ride", hand: "hand", deck: "deck", deckTop: "deck", drop: "drop", soul: "soul", damage: "damage", bind: "bind", gzone: "gUp", orderZone: "orderZone",
    oppHand: "hand", oppDeckTop: "deck", oppDrop: "drop", oppSoul: "soul", oppDamage: "damage", oppBind: "bind" };
  const FIELD_FROM = { myRC: "rc", myUnits: "units", myFrontRC: "front", myBackRC: "back", oppRC: "rc", oppUnits: "units", oppFrontRC: "front", myColumnRC: "column" };
  const sideOf = (pi, from) => (String(from).startsWith("opp") ? 1 - pi : pi);
  function moveCandidates(pi, e, ctx) {
    const side = sideOf(pi, e.from), q = P(side), env = { pi, ctx };
    if (/bind/i.test(String(e.from || ""))) return moveCandidatesRaw(pi, e, ctx).filter((c) => !(c.bindLocked && q.bind.includes(c)));
    return moveCandidatesRaw(pi, e, ctx);
  }
  function moveCandidatesRaw(pi, e, ctx) {
    const side = sideOf(pi, e.from), q = P(side), env = { pi, ctx };
    if (e.from === "self") return ctx.card ? [ctx.card] : [];
    if (e.fromPaid) { const z = q[ZONE_OF[e.from] || e.from] || []; return ((ctx.paid) || []).filter((c) => z.includes(c) && match(c, e.filter, env)); }
    if (e.eventCards) { const z = q[ZONE_OF[e.from] || e.from] || []; return (ctx.eventCards || []).filter((c) => z.includes(c) && match(c, e.filter, env)); } // "one of the discarded cards" (all of them)
    if (e.eventCard) { const z = q[ZONE_OF[e.from] || e.from] || []; return ctx.subject && z.includes(ctx.subject) && match(ctx.subject, e.filter, env) ? [ctx.subject] : []; } // "one of the discarded cards": the card the timing is about
    if (e.fromLast && FIELD_FROM[e.from]) {
      const keys = { rc: rcOf(side), units: unitsOf(side), front: frontOf(side).filter((k) => k !== "vc"), back: BACK, column: rcOf(side).filter((k) => ctx.key && k !== ctx.key && COL[k] && COL[k] === COL[ctx.key]) }[FIELD_FROM[e.from]];
      const cards = (ctx.last && ctx.last.cards) || [];
      return unitsAt(side, keys, e.filter, env).filter((u) => q.slots[u.key] && cards.includes(q.slots[u.key].card));
    }
    if (e.fromLast) { const z = q[ZONE_OF[e.from] || e.from] || []; return ((ctx.last && ctx.last.cards) || []).filter((c) => z.includes(c) && match(c, e.filter, env)); }
    if (FIELD_FROM[e.from]) {
      const keys = { rc: rcOf(side), units: unitsOf(side), front: frontOf(side).filter((k) => k !== "vc"), back: BACK, column: rcOf(side).filter((k) => ctx.key && k !== ctx.key && COL[k] && COL[k] === COL[ctx.key]) }[FIELD_FROM[e.from]];
      return unitsAt(side, keys, e.filter, env).filter((u) => !(e.filter && e.filter.other && ctx.key === u.key && side === pi));
    }
    if (e.from === "deckTop" || e.from === "oppDeckTop") return q.deck.slice(-Math.max(1, +e.look || +e.n || 1)).filter((c) => match(c, e.filter, env));
    if (String(e.from).includes("|")) return String(e.from).split("|").flatMap((z) => q[ZONE_OF[z] || z] || []).filter((c) => match(c, e.filter, env)); // "from your hand or drop"
    return (q[ZONE_OF[e.from] || "drop"] || []).filter((c) => match(c, e.filter, env));
  }
  // take a card off wherever it is (zones or a circle). Returns false for G units (they go to the G zone instead)
  function takeAnywhere(side, card) {
    const q = P(side);
    for (const z of ["hand", "deck", "drop", "soul", "damage", "bind", "gUp", "orderZone", "removed"]) {
      const i = (q[z] || []).indexOf(card);
      if (i >= 0) { q[z].splice(i, 1); return true; }
    }
    const armed = q.slots.vc && q.slots.vc.arms;
    if (armed && armed.includes(card)) { armed.splice(armed.indexOf(card), 1); return true; }
    for (const k of unitsOf(side)) {
      if (q.slots[k] && q.slots[k].card === card) {
        if (k === "vc") return false; // the vanguard only leaves by riding
        leaveCircle(side, k, "drop");
        const i = q.drop.indexOf(card);
        if (i < 0) return false;
        q.drop.splice(i, 1);
        return true;
      }
    }
    return false;
  }
  async function putCard(side, c, to, actor, from = "") {
    const q = P(side);
    switch (to) {
      case "hand": q.hand.push(c); break;
      case "deckTop": q.deck.push(c); break;
      case "deckBottom": q.deck.unshift(c); break;
      case "deck": q.deck.push(c); shuffle(q.deck); break; // "return it to your deck" (then shuffled)
      case "soul": q.soul.push(c); break;
      case "bind": q.bind.push(c); break;
      case "removed": q.removed.push(c); break;
      case "damageUp": c.down = false; q.damage.push(c); break;
      case "damageDown": c.down = true; q.damage.push(c); break;
      case "orderZone": q.orderZone.push(c); ozNote(side, c, true); break;
      case "arms": if (canArm(side, c)) armCard(side, c); else q.drop.push(c); break;
      case "rideDeck": q.ride.push(c); break;
      case "gUp": c.down = false; q.gUp.push(c); break; // "put this unit into your G zone face up"
      case "automod": c.down = false; q.automod.push(c); log(`⚙ ${c.name} becomes an AutoMOD gauge`); break;
      case "prison": c.imprisoned = side; P(actor).orderZone.push(c); log(`⛓ ${c.name} is imprisoned`); break;
      case "RC": if (c.type === "order") q.drop.push(c); else await callAnywhere(side, c, from); break;
      case "GC":
        if (S.battle && side === 1 - S.active) { S.battle.guards.push(c); log(`${q.name} calls ${c.name} to (GC)${c.shield ? " (shield " + (+c.shield).toLocaleString() + ")" : ""}`); collect(side, null, "placedGC", { card: c, zone: "GC", subject: c, from }); }
        else { q.drop.push(c); log(`${c.name} can't be called to (GC) now; it goes to the drop`); }
        break;
      case "RCback": if (c.type === "order") q.drop.push(c); else await callAnywhere(side, c, from, "back"); break;
      case "RCbc": if (c.type === "order") q.drop.push(c); else await callAnywhere(side, c, from, "key:bc"); break; // "call it to your back row center (RC)"
      case "RCcolBack": if (c.type === "order") q.drop.push(c); else await callAnywhere(side, c, from, colKey ? "colback:" + colKey : "back"); break; // "call it to a back row (RC) in the same column as this unit"
      case "RCcol": if (c.type === "order") q.drop.push(c); else await callAnywhere(side, c, from, colKey ? "col:" + colKey : ""); break;
      case "RCfront": if (c.type === "order") q.drop.push(c); else await callAnywhere(side, c, from, "front"); break;
      default: q.drop.push(c);
    }
  }
  const ZONE_NAME = { arms: "vanguard (Arms)", hand: "hand", deck: "deck", deckTop: "top of the deck", drop: "drop", soul: "soul", damage: "damage zone", bind: "bind zone", gzone: "G zone", orderZone: "order zone",
    deckBottom: "bottom of the deck", damageUp: "damage zone", damageDown: "damage zone (face down)", RC: "RC", removed: "removed zone",
    myRC: "rear-guards", myUnits: "units", myFrontRC: "front row rear-guards", myBackRC: "back row rear-guards", self: "this card" };
  let colKey = null; // the circle of the card whose ability moves cards ("in the same column as this unit")
  async function moveCards(pi, e, ctx) {
    colKey = e.colOfEvent && ctx && ctx.placedKey ? ctx.placedKey : ctx && ctx.key ? ctx.key : null; // colOfEvent: "in the same column as that unit" (the placed unit)
    const side = sideOf(pi, e.from), q = P(side), env = { pi, ctx };
    const chooser = e.chooser === "opp" ? 1 - pi : pi;
    const n = Math.max(1, +e.n || 1);
    const zn1 = (z) => ZONE_NAME[String(z).replace(/^opp/, "").replace(/^[A-Z]/, (m) => m.toLowerCase())] || ZONE_NAME[z] || z;
    const zn = (z) => String(z).split("|").map(zn1).join(" or ");
    let picked = [];
    // from the field: choose units, then they leave their circles
    if (FIELD_FROM[e.from]) {
      const units = moveCandidates(pi, e, ctx);
      const us = e.all ? units : await chooseUnits(chooser, `Choose ${e.upTo ? "up to " : ""}${n} unit(s): to ${zn(e.to)}`, units, Math.min(n, units.length), !e.upTo);
      for (const u of us) {
        if (u.pi !== pi && e.to === "drop" && restricted(u.pi, u.key, "cantBeRetired")) { log(`${P(u.pi).slots[u.key].card.name} can't be retired`); continue; }
        const c = P(u.pi).slots[u.key] && P(u.pi).slots[u.key].card;
        if (c && e.to === "drop") { if (await retireUnit(u.pi, u.key, pi)) { const q2 = P(u.pi), di = q2.drop.indexOf(c); if (di >= 0) { q2.drop.splice(di, 1); picked.push(c); } } continue; }
        if (c && takeAnywhere(u.pi, c)) picked.push(c);
      }
    } else if (e.from === "self") {
      if (ctx.card && takeAnywhere(pi, ctx.card)) picked = [ctx.card];
    } else {
      const deckTop = e.from === "deckTop" || e.from === "oppDeckTop";
      // "look at the same number of cards … as the number of your opponent's open (RC)": the look size is a count
      const lookN = e.lookCount ? countOf(pi, e.lookCount.what, e.lookCount.filter, ctx) : +e.look || n;
      if (e.lookCount && lookN <= 0) { log("Nothing to look at"); return { count: 0, cards: [] }; }
      const look = deckTop ? q.deck.splice(Math.max(0, q.deck.length - Math.max(1, lookN))) : null;
      // several zones ("hand|drop"): one list to choose from; each card leaves its own zone
      const zonesOf = String(e.from).includes("|") ? String(e.from).split("|").map((z) => q[ZONE_OF[z] || z] || []) : null;
      const pool = look || (zonesOf ? zonesOf.flat() : q[ZONE_OF[e.from] || "drop"]);
      const only = e.fromPaid ? ctx.paid || [] : e.fromLast ? (ctx.last && ctx.last.cards) || [] : e.eventCard ? (ctx.subject ? [ctx.subject] : []) : null; // "the cards the step before handled" / "the card the timing is about"
      const cands = pool.filter((c) => match(c, e.filter, env) && (!only || only.includes(c)) && (e.to !== "arms" || (e.armOne ? c.arms : canArm(pi, c))));
      if (look && e.reveal) log(`${q.name} reveals ${look.map((c) => c.name).join(", ") || "nothing"}`);
      if (e.all) picked = cands.slice();
      else if (e.random) { const tmp = cands.slice(); shuffle(tmp); picked = tmp.slice(0, n); }
      else if (deckTop && !e.look) picked = cands.slice(-n); // "put the top N cards into …": no choice
      else if (e.diffNames) { // "up to two … with different card names": one at a time
        while (picked.length < n) {
          const left = cands.filter((c) => !picked.some((x) => x.name === c.name));
          const [c] = left.length ? await chooseCards(chooser, `${zn(e.from)}: choose up to ${n} with different names (${picked.length} picked)`, left, e.upTo ? 0 : 1, 1) : [];
          if (!c) break;
          picked.push(c);
        }
      }
      else picked = await chooseCards(chooser, `${look ? `Top ${look.length} cards` : `${chooser !== side ? "Opponent's " : ""}${zn(e.from)}`}: choose ${e.upTo ? "up to " : ""}${n} → ${zn(e.to)}`, cands, e.upTo ? 0 : Math.min(n, cands.length), Math.min(n, cands.length));
      for (const c of picked) { if (zonesOf) { const z = zonesOf.find((arr) => arr.includes(c)); if (z) z.splice(z.indexOf(c), 1); } else pool.splice(pool.indexOf(c), 1); }
      if (look) {
        const rest = look.filter((c) => !picked.includes(c));
        let r = e.rest || "shuffle";
        if (r === "dropOrBottom") r = rest.length && (await yesNo(pi, `Discard the other ${rest.length} card${rest.length > 1 ? "s" : ""}? (No: bottom of the deck)`)) ? "drop" : "bottom";
        if (r === "bottom") q.deck.unshift(...rest);
        else if (r === "top") q.deck.push(...rest);
        else if (r === "drop") q.drop.push(...rest);
        else if (r === "soul") q.soul.push(...rest);
        else { q.deck.push(...rest); shuffle(q.deck); }
      }
      if (e.from === "deck" || e.from === "oppDeck") shuffle(q.deck); // searching the deck shuffles it
    }
    // a deck search into the hand stays secret unless the card says "reveal"
    const secret = (e.from === "deck" || e.from === "deckTop") && e.to === "hand" && !e.reveal;
    if (picked.length) log(`${q.name}: ${secret ? picked.length + " card(s)" : picked.map((c) => c.name).join(", ")} → ${zn(e.to)}`);
    const fromName = { deckTop: "deck", oppDeckTop: "deck", gzone: "G zone" }[e.from] || String(e.from || "").replace(/^opp/, "").toLowerCase();
    // "call each of them to (RC) in the same column": one column, front and back
    let pairKeys = null;
    if (e.to === "RCpairCol" && picked.length) { const [col] = await choose(pi, "Call them to which column?", [{ id: "L", label: "Left column" }, { id: "R", label: "Right column" }], 1, 1); pairKeys = col === "R" ? ["fr", "br"] : ["fl", "bl"]; }
    let armIt = null;
    if (e.armOne && picked.length) { const able = picked.filter((c) => canArm(pi, c)); [armIt] = able.length ? await chooseCards(pi, "Arm one of them to your vanguard", able, 1, 1) : [null]; }
    for (const c of picked) {
      const to = e.armOne ? (c === armIt ? "arms" : e.armOne) : e.toIf && match(c, e.toIf.filter, env) ? e.toIf.to : e.to; // "call it to (RC) if it is a unit card, and put it into hand if it is a normal order"
      // "you may [overDress] it on a "X" on your (RC) instead of calling it"
      if (to === "RC" && e.dressAlt && match(c, e.dressAlt.filter, env)) {
        const keys = rcOf(side).filter((k) => P(side).slots[k] && match(P(side).slots[k].card, e.dressAlt.on, env));
        if (keys.length && (await yesNo(pi, `overDress ${c.name} on your rear-guard instead of calling it?`))) {
          const [k] = await choose(pi, "overDress onto which rear-guard?", keys.map((k) => ({ id: k, label: `${slotName(k)}: ${P(side).slots[k].card.name}`, card: P(side).slots[k].card })), 1, 1);
          const sl = P(side).slots[k];
          await dressOnto(side, c, k, [sl.card, ...(sl.under || [])]);
          continue;
        }
      }
      if (pairKeys) await callAnywhere(side, c, fromName, "key:" + pairKeys[Math.min(1, picked.indexOf(c))]);
      else await putCard(side, c, to, pi, fromName);
      if (to === "RC" && e.asRest && !(e.standIf && condOK(pi, e.standIf, ctx))) for (const k of rcOf(side)) if (P(side).slots[k] && P(side).slots[k].card.uid === c.uid) P(side).slots[k].rest = true; // "call it as [Rest]"
      if (e.to === "soul") collect(side, null, "toSoul", { card: c, zone: "soul", subject: c });
      if (e.to === "soul" && fromName.replace(/s/g, "") === "orderzone") { const qq = P(side); if (!qq.ozSouled || qq.ozSouled.turn !== S.turn) qq.ozSouled = { turn: S.turn, names: [] }; qq.ozSouled.names.push(c.name); }
      if (e.to === "drop" && fromName.replace(/s/g, "") === "orderzone") collect(side, null, "ozToDrop", { card: c, zone: "drop", subject: c }); // "when this card is put into your drop from the Order Zone"
      const fromRC = e.from === "self" ? !!(ctx.key && ctx.key !== "vc" && rcOf(side).includes(ctx.key)) : /^(my|opp)?(front|back)?RC$/i.test(String(e.from || ""));
      if (fromRC && e.to === "soul") collect(side, null, "rcToSoul", { card: c, zone: "RC", subject: c });
      if (fromRC && e.to === "hand") { collect(side, null, "returnedHand", { card: c, zone: "RC", subject: c }); collectAll(side, "allyReturnedHand", { subject: c, byPi: pi, byKey: ctx.key }); }
      if (fromRC && e.to === "soul") soulEvent(side, c, "RC");
      else if (e.to === "soul") soulEvent(side, c, fromName);
      if (fromRC && (e.to === "deckTop" || e.to === "deckBottom")) { collect(side, null, "rcToDeck", { card: c, zone: "RC", subject: c }); if (side !== pi) collectAll(pi, "oppToDeck", { subject: c, byPi: pi, byKey: ctx.key, byCard: ctx.card }); }
      if (fromRC && e.to === "bind") { collect(side, null, "boundFromRC", { card: c, zone: "RC", subject: c, byPi: pi, byKey: ctx.key }); collectAll(1 - side, "oppBound", { subject: c, byPi: pi, byKey: ctx.key }); }
      if (e.from === "soul" && e.to === "drop") collect(side, null, "soulToDrop", { card: c, zone: "soul", subject: c });
      if (e.to === "drop" && (e.from === "hand" || e.from === "oppHand")) discarded(side, c);
    }
    if (!picked.length) log(`Move: no card (${zn(e.from)} → ${zn(e.to)})`);
    // "When three or more of your cards are discarded from deck at the same time by your vanguard's ability"
    if (picked.length && e.to === "drop" && /^(opp)?deck(top)?$/i.test(String(e.from || ""))) collectAll(side, "deckDiscarded", { n: picked.length, eventCards: picked.slice(), byPi: pi, byKey: ctx.key, subject: picked[0] });
    return { count: picked.length, cards: picked };
  }
  // units chosen by an effect also fire "when this unit is chosen by the ability of …" (event chosenBy)
  async function pickUnits(pi, e, ctx) {
    const us = await pickUnitsRaw(pi, e, ctx);
    if (/^choose/.test(e.target || "")) for (const u of us) { const sl = P(u.pi).slots[u.key]; if (sl) collect(u.pi, u.key, "chosenBy", { byPi: pi, byKey: ctx.key, byCard: ctx.card, subject: sl.card }); }
    return us;
  }
  async function pickUnitsRaw(pi, e, ctx) {
    const n = +e.n || 1, f = e.filter, o = 1 - pi, env = { pi, ctx };
    // an ability used from a zone may have called this card itself ("call this card to (RC), and it gets …"): find its circle
    const calledTo = !ctx.key && ctx.card ? unitsOf(pi).find((k) => P(pi).slots[k] && P(pi).slots[k].card.uid === ctx.card.uid) : null;
    const self = selfThere(pi, ctx) ? [{ pi, key: ctx.key }] : calledTo ? [{ pi, key: calledTo }] : [];
    const label = `${SCHEMA.effects[e.type].label}${e.amount ? " " + e.amount : ""}: ${TARGETS[e.target] || ""}`;
    switch (e.target || "self") {
      case "self": return self;
      case "vc": return [{ pi, key: "vc" }];
      case "placed": return ctx.placedKey && P(pi).slots[ctx.placedKey] ? [{ pi, key: ctx.placedKey }] : [];
      case "attacker": return S.battle ? [{ pi: S.active, key: S.battle.att }] : [];
      case "allFront": return unitsAt(pi, frontOf(pi), f, env);
      case "allFrontRC": return unitsAt(pi, ["fl", "fr"], f, env);
      case "allMyRC": return unitsAt(pi, rcOf(pi), f, env);
      case "allMyUnits": return unitsAt(pi, unitsOf(pi), f, env);
      case "chooseMy": return chooseUnits(pi, label, unitsAt(pi, unitsOf(pi), f, env), n);
      case "chooseMyRC": return chooseUnits(pi, label, unitsAt(pi, rcOf(pi), f, env), n);
      case "chooseMyFrontRC": return chooseUnits(pi, label, unitsAt(pi, ["fl", "fr"], f, env), n);
      case "chooseMyBackRC": return chooseUnits(pi, label, unitsAt(pi, BACK, f, env), n);
      case "chooseOppRC": return chooseUnits(pi, label, unitsAt(o, rcOf(o), f, env), n);
      case "chooseOppFrontRC": return chooseUnits(pi, label, unitsAt(o, ["fl", "fr"], f, env), n);
      case "chooseOppUnit": return chooseUnits(pi, label, unitsAt(o, unitsOf(o), f, env), n);
      case "attacked": return S.battle && P(1 - S.active).slots[S.battle.tgt] ? [{ pi: 1 - S.active, key: S.battle.tgt }] : [];
      case "eventUnit": { // the unit the triggering event was about ("that placed unit", "the unit that [Stand]", "that attacking unit")
        const uid = ctx.subject && ctx.subject.uid;
        for (const side of [pi, o]) for (const k of unitsOf(side)) if (uid && P(side).slots[k] && P(side).slots[k].card.uid === uid) return [{ pi: side, key: k }];
        return [];
      }
      case "thatUnit": { // the unit(s) the step before chose ("…, and retire that unit")
        const uids = new Set(((ctx.last && ctx.last.cards) || []).map((c) => c.uid));
        const out = [];
        for (const side of [pi, o]) for (const k of unitsOf(side)) if (P(side).slots[k] && uids.has(P(side).slots[k].card.uid)) out.push({ pi: side, key: k });
        return out;
      }
      case "myColumn": return ctx.key ? unitsAt(pi, unitsOf(pi).filter((k) => COL[k] === COL[ctx.key] && k !== ctx.key), f, env) : [];
      case "oppColumn": return ctx.key ? unitsAt(o, unitsOf(o).filter((k) => COL[k] === MIRROR[COL[ctx.key]]), f, env) : [];
      case "chooseOppColumn": return ctx.key ? chooseUnits(pi, label, unitsAt(o, unitsOf(o).filter((k) => COL[k] === MIRROR[COL[ctx.key]]), f, env), n) : [];
      case "chooseMyState": return chooseUnits(pi, label, unitsAt(pi, unitsOf(pi), f, env), n);
      default: return [];
    }
  }
  async function effect(pi, e, ctx) {
    const k = times(pi, e, ctx); // "for each …"
    const p = P(pi), n = (+e.n || 1) * (["draw", "CC", "SC", "EC", "heal"].includes(e.type) ? k : 1), amt = (+e.amount || 0) * k;
    const battle = e.dur === "battle" && S.battle;
    switch (e.type) {
      case "move": return moveCards(pi, e, ctx);
      case "chooseOpts": return { count: 1 }; // handled in runEffects
      case "token": { // call token units (CR 15.4.3): copies of a token card from the library
        const def = S.extras[String(e.name || "").toLowerCase()];
        if (!def) { log(`Token "${e.name}" isn't in the card library (make a card with Token ticked)`); return { count: 0 }; }
        const out = [];
        const cnt = Math.max(1, +e.n || 1);
        if (e.where === "orderZone") { // "put a Forge token in your order zone": it stays there
          for (let i = 0; i < cnt; i++) { const t = { ...inst(def), token: true, ozToken: true }; p.orderZone.push(t); out.push(t); }
          log(`${p.name} puts ${cnt > 1 ? cnt + " " : "a "}${def.name} token${cnt > 1 ? "s" : ""} into the order zone`);
          return { count: out.length, cards: out };
        }
        if (e.toPlant && blastKeys(pi).length) { // "when a Plant token would be placed on (RC) by this effect, put it face up as your Blast token's plant gauge instead"
          for (let i = 0; i < cnt; i++) { const t = { ...inst(def), token: true }; await putPlant(pi, t); out.push(t); }
          return { count: out.length, cards: out };
        }
        for (let i = 0; i < cnt; i++) {
          const t = { ...inst(def), token: true };
          const keys = e.where === "empty" ? rcOf(pi).filter((k) => !p.slots[k]) : e.where === "bc" ? ["bc"] : rcOf(pi);
          if (!keys.length) break;
          const [k] = keys.length === 1 ? keys : await choose(pi, `Call ${t.name} (token) to which circle?`, keys.map((k) => ({ id: k, label: `${slotName(k)}${p.slots[k] ? " (replace " + p.slots[k].card.name + ")" : " (empty)"}` })), 1, 1);
          await place(pi, t, k, "token");
          out.push(t);
        }
        return { count: out.length, cards: out };
      }
      case "ticket": { // put ticket cards into the hand (CR 15.5): Quick Shield, Persona Shield…
        const def = S.extras[String(e.name || "").toLowerCase()];
        if (!def) { log(`Ticket "${e.name}" isn't in the card library (make a card with Ticket ticked)`); return { count: 0 }; }
        const who = e.who === "opp" ? P(1 - pi) : p, out = [];
        for (let i = 0; i < Math.max(1, +e.n || 1); i++) { const t = { ...inst(def), ticket: true }; who.hand.push(t); out.push(t); }
        log(`🎫 ${who.name} gets ${out.length} × ${def.name}`);
        return { count: out.length, cards: out };
      }
      case "crest": { // put a crest into the crest zone (CR 15.7): its abilities work there (zone "crest")
        const def = S.extras[String(e.name || "").toLowerCase()];
        if (!def) { log(`Crest "${e.name}" isn't in the card library (make a card with type Crest)`); return { count: 0 }; }
        if (p.crest.some((c) => c.name === def.name)) return { count: 0 };
        const c = inst(def);
        p.crest.push(c);
        log(`🔰 ${p.name} gets the crest ${c.name}`);
        return { count: 1, cards: [c] };
      }
      case "hollow": { // Hollow: this unit becomes hollowed (a state while it stays on its circle)
        const k = ctx.key, q = P(pi);
        if (!k || k === "vc" || !q.slots[k] || q.slots[k].card !== ctx.card || hasState(pi, k, "hollowed")) return { count: 0 };
        addMod(pi, k, { stat: "state", name: "hollowed", until: untilOf(pi, "game") });
        log(`◆ ${ctx.card.name}: hollowed`);
        collect(pi, k, "hollowed");
        return { count: 1, cards: [ctx.card] };
      }
      case "plantGauge": { // "Put this card face up as your Blast token's plant gauge"
        const card = e.from === "self" ? ctx.card : null;
        if (!card || !(await putPlant(pi, card))) return { count: 0, cards: [] };
        return { count: 1, cards: [card] };
      }
      case "shuffleDeck": shuffle(p.deck); log(`${p.name} shuffles the deck`); return { count: 1 };
      case "revealLook": { // "Look at the top five cards of your deck, choose up to one card from among them, and reveal it" (it stays in the deck)
        const top = p.deck.slice(-Math.max(1, +e.look || 1));
        const cand = top.filter((c) => match(c, e.filter, { pi, ctx }));
        const got = cand.length ? await chooseCards(pi, `Top ${top.length} cards: reveal up to one`, cand, 0, 1) : [];
        if (got.length) log(`${p.name} reveals ${got.map((c) => c.name).join(", ")}`);
        return { count: got.length, cards: got };
      }
      case "nullifyCrit": p.nullifyCrit = { until: S.turn + 1 }; log(`${p.name} will nullify one effect of the opponent's next drive check Critical trigger`); return { count: 1 };
      case "nullifyGive": p.nullifyGive = { filter: e.filter || {} }; return { count: 1 };
      case "removeDiscount": p.removeDisc = { turn: S.turn, n: +e.n || 1 }; log(`${p.name}'s next remove cost this turn is one card less`); return { count: 1 };
      case "double": { // "Double the [Power] and [Critical] of all of your front row units until end of turn"
        const us = await pickUnits(pi, e, ctx);
        for (const u of us) { const sl = P(u.pi).slots[u.key]; if (!sl) continue; const pw = power(u.pi, u.key), cr = crit(u.pi, u.key); sl.pow += pw; sl.crit += cr; log(`${sl.card.name}: [Power] and [Critical] doubled`); }
        return { count: us.length, cards: us.map((u) => P(u.pi).slots[u.key] && P(u.pi).slots[u.key].card).filter(Boolean) };
      }
      case "rgDrive": p.rgDriveTurn = S.turn; log(`${p.name}'s rear-guards also drive check this turn`); return { count: 1 }; // "you also perform drive checks for the battles your rear-guards attack"
      case "revealPick": { // "choose a grade 3 card … from your ride deck, and you may reveal it" (it stays there)
        const zone = p[ZONE_OF[e.from] || e.from] || [];
        const cand = zone.filter((c) => match(c, e.filter, { pi, ctx }));
        if (!cand.length) return { count: 0, cards: [] };
        const got = await chooseCards(pi, `Reveal a card from your ${e.from === "rideDeck" ? "ride deck" : e.from}${e.upTo ? " (or none)" : ""}`, cand, e.upTo ? 0 : 1, 1);
        if (got.length) log(`${p.name} reveals ${got.map((c) => c.name).join(", ")}`);
        return { count: got.length, cards: got };
      }
      case "freeRide": { // "during the ride phase of your next turn, when you would ride from ride deck, you can ride without discarding a card from hand"
        p.freeRideTurn = S.turn + 2;
        log(`${p.name} can ride from the ride deck without discarding next turn`);
        return { count: 1 };
      }
      case "chooseColumn": { // "choose a column" → that column's rear-guards are "them" for the next steps; e.more {n, cond}: "If …, choose two instead of one"
        const k = e.more && (!e.more.cond || condOK(pi, e.more.cond, ctx)) ? +e.more.n || 2 : Math.max(1, +e.n || 1);
        const opt = [["L", "Left column"], ["C", "Center column"], ["R", "Right column"]].map(([id, label]) => ({ id, label }));
        const cols = new Set(await choose(pi, k > 1 ? `Choose ${k} columns` : "Choose a column", opt, k, k));
        const cards = rcOf(pi).filter((key) => cols.has(COL[key]) && p.slots[key] && !p.slots[key].locked).map((key) => p.slots[key].card);
        log(`${p.name} chooses the ${[...cols].map((c) => ({ L: "left", C: "center", R: "right" })[c]).join(" and ")} column${cols.size > 1 ? "s" : ""}`);
        return { count: cols.size, cards };
      }
      case "setState": { // "they become [X] state", "in harmony", "engorged"…
        const us = await pickUnits(pi, e, ctx);
        for (const u of us) addMod(u.pi, u.key, { stat: "state", name: e.name || "?", until: untilOf(pi, e.dur || "turn"), battle: e.dur === "battle" && !!S.battle });
        if (us.length) log(`◆ ${us.map((u) => P(u.pi).slots[u.key].card.name).join(", ")}: ${e.name} state`);
        return { count: us.length };
      }
      case "rideBy": { // Superior Ride: ride a card from hand / deck / drop / soul / ride deck / this card, by an effect
        let src = e.from || "deck";
        let only = null;
        if (src === "revealed") { // "ride the card revealed for this cost": the card shown when paying, wherever it is (hand / ride deck)
          only = ctx.revealed || [];
          const at = only[0];
          src = !at ? "hand" : p.ride.includes(at) ? "rideDeck" : ["hand", "bind", "soul", "drop", "deck"].find((z) => p[z].includes(at)) || "hand";
        }
        const zone0 = src === "rideDeck" ? p.ride : src === "self" ? null : p[src];
        const zone = zone0;
        const pool = src === "self" ? (ctx.card ? [ctx.card] : []) : (zone || []).filter((c) => c.type !== "order" && c.type !== "g" && match(c, e.filter, { pi, ctx }) && (!only || only.includes(c)));
        const [c] = src === "self" ? pool : await chooseCards(pi, `Ride by effect: choose a card from your ${src === "rideDeck" ? "ride deck" : src}`, pool, e.upTo ? 0 : Math.min(1, pool.length), 1);
        if (src === "deck") shuffle(p.deck);
        if (!c) return { count: 0 };
        if (src === "self") { if (!takeAnywhere(pi, c)) return { count: 0 }; } else zone.splice(zone.indexOf(c), 1);
        if (src === "deck") shuffle(p.deck);
        await doRide(pi, c, false, { effect: true, from: src, stand: !!e.stand });
        return { count: 1, cards: [c] };
      }
      case "restrict": { // "cannot attack / boost / intercept / be chosen / be retired / stand / be attacked", Resist
        const us = await pickUnits(pi, e, ctx);
        for (const u of us) addMod(u.pi, u.key, { stat: "no", what: e.what, until: untilOf(pi, e.dur || "turn"), battle: e.dur === "battle" && !!S.battle });
        if (us.length) log(`🚫 ${us.map((u) => P(u.pi).slots[u.key].card.name).join(", ")}: ${SCHEMA.paramOptions.restrict[e.what] || e.what}`);
        return { count: us.length };
      }
      case "playerRule": { // "your opponent cannot call grade 1+ from hand to GC", "cannot intercept", "must guard with 2+"…
        const who = e.who === "me" ? pi : 1 - pi;
        (S.rules = S.rules || []).push({ pi: who, what: e.what, filter: e.filter, until: untilOf(pi, e.dur || "turn"), battle: e.dur === "battle" && !!S.battle });
        log(`🚫 ${P(who).name}: ${SCHEMA.paramOptions.prule[e.what] || e.what}`);
        return { count: 1 };
      }
      case "grant": { // "this unit gets "[AUTO]…" until end of turn": gives ability number N of this card (marked "granted only")
        const src = ctx.card && (ctx.card.abilities || [])[(+e.ability || 1) - 1];
        if (!src) { log("Grant: no such ability on this card"); return { count: 0 }; }
        const us = await pickUnits(pi, e, ctx);
        for (const u of us) { const sl = P(u.pi).slots[u.key]; if (sl) (sl.extra = sl.extra || []).push({ ab: src, until: untilOf(pi, e.dur || "turn"), battle: e.dur === "battle" && !!S.battle }); }
        if (us.length) log(`✨ ${us.map((u) => P(u.pi).slots[u.key].card.name).join(", ")} gain(s): ${describeAbility(src)}`);
        return { count: us.length };
      }
      case "power": case "crit": {
        const us = await pickUnits(pi, e, ctx);
        for (const u of us) {
          const s = P(u.pi).slots[u.key];
          if (!s) continue;
          const amtFor = (x) => (e.perGrade ? amt * (+x.card.grade || 0) : amt); // "for each grade of that unit"
          if (LONG.has(e.dur)) { addMod(u.pi, u.key, { stat: e.type, amount: amtFor(s), until: untilOf(pi, e.dur) }); continue; }
          if (e.type === "power") s[battle ? "powB" : "pow"] += amtFor(s);
          else s[battle ? "critB" : "crit"] += amtFor(s);
        }
        return { count: us.length, cards: us.map((u) => P(u.pi).slots[u.key] && P(u.pi).slots[u.key].card).filter(Boolean) };
      }
      case "stand": { const us = await pickUnits(pi, e, ctx); for (const u of us) { const sl = P(u.pi).slots[u.key]; if (sl && !restricted(u.pi, u.key, "cantStand")) { const was = sl.rest; sl.rest = false; if (was) { collect(u.pi, u.key, "stood", { by: pi, byPi: pi, byKey: ctx.key, byCard: ctx.card }); collectAll(u.pi, "allyStood", { subject: sl.card, subjectKey: u.key, by: pi, byPi: pi, byKey: ctx.key, byCard: ctx.card }); } } } return { count: us.length, cards: us.map((u) => P(u.pi).slots[u.key] && P(u.pi).slots[u.key].card).filter(Boolean) }; }
      case "rest": for (const u of await pickUnits(pi, e, ctx)) if (P(u.pi).slots[u.key]) P(u.pi).slots[u.key].rest = true; break;
      case "retire": { const out = []; for (const u of await pickUnits(pi, e, ctx)) { if (u.pi !== pi && restricted(u.pi, u.key, "cantBeRetired")) { log(`${P(u.pi).slots[u.key].card.name} can't be retired`); continue; } if (u.key !== "vc" && P(u.pi).slots[u.key]) { const c = P(u.pi).slots[u.key].card; if (await retireUnit(u.pi, u.key, pi)) { log(`${c.name} is retired`); out.push(c); } } } return { count: out.length, cards: out }; }
      case "bind": for (const u of await pickUnits(pi, e, ctx)) { if (u.key !== "vc") { log(`${P(u.pi).slots[u.key].card.name} is bound`); bindUnit(u.pi, u.key, pi, ctx.key); } } break;
      case "drive": p.driveBonus += amt; break;
      case "draw": draw(pi, n); await beat("draw"); return { count: n };
      case "CC": p.damage.filter((d) => d.down).slice(0, n).forEach((d) => (d.down = false)); p.ccTurn = S.turn; break;
      case "SC": { const got = []; for (let i = 0; i < n && p.deck.length; i++) { const c = p.deck.pop(); p.soul.push(c); got.push(c); collect(pi, null, "toSoul", { card: c, zone: "soul", subject: c }); collectAll(pi, "soulCharged", { subject: c }); soulEvent(pi, c, "deck"); } return { count: got.length, cards: got }; }
      // Equip gauge (D-VS02…): "put the top card of your deck face down as an equip gauge for this unit"
      case "cbDiscount": { // "reduce the next [Counter-Blast] cost you pay (for that card's abilities) by ①"
        const uid = e.forCard === "vc" ? p.slots.vc.card.uid : e.forCard === "last" ? ((ctx.last && ctx.last.cards && ctx.last.cards[0]) || {}).uid : e.forCard === "self" ? ctx.card && ctx.card.uid : null;
        p.cbDisc = { turn: S.turn, n: +e.n || 1, uid: uid == null ? null : uid };
        log(`${p.name}'s next Counter-Blast this turn is reduced by ${+e.n || 1}`);
        return { count: 1 };
      }
      case "extraOrder": { p.extraOrders = p.extraOrders && p.extraOrders.turn === S.turn ? { turn: S.turn, n: p.extraOrders.n + 1 } : { turn: S.turn, n: 1 }; log(`${p.name} can play an additional order this turn`); return { count: 1 }; }
      case "swap": { // "choose two of your rear-guards, swap their positions" / "swap that unit's position with this unit"
        let keys = [];
        if (e.with === "self" && ctx.key) { const us = await pickUnits(pi, { ...e, n: 1 }, ctx); if (us[0] && us[0].pi === pi) keys = [us[0].key, ctx.key]; }
        else { const us = await pickUnits(pi, { ...e, n: 2 }, ctx); keys = us.filter((u) => u.pi === pi).map((u) => u.key); }
        if (keys.length !== 2 || keys[0] === keys[1] || keys.includes("vc")) return { count: 0 };
        [p.slots[keys[0]], p.slots[keys[1]]] = [p.slots[keys[1]], p.slots[keys[0]]];
        log(`${p.name} swaps ${[p.slots[keys[0]], p.slots[keys[1]]].filter(Boolean).map((s) => s.card.name).join(" and ")}`);
        return { count: 2, cards: keys.map((k) => p.slots[k] && p.slots[k].card).filter(Boolean) };
      }
      case "strideSelf": { // "[Stride] this card on your (VC) from face down" (an ability of a G unit in your G zone)
        const g = ctx.card;
        const i = g ? p.gDeck.indexOf(g) : -1;
        if (i < 0) { log("That G unit isn't face down in your G zone"); return { count: 0 }; }
        p.gDeck.splice(i, 1);
        const vs = p.slots.vc;
        if (vs.card.type === "g") toGZone(p, vs.card); // a G unit already on (VC) goes face up to the G zone; the heart stays
        else { vs.heart = vs.card; vs.heartMate = vs.mate || null; vs.mate = null; }
        vs.card = g;
        log(`⇧ ${p.name} strides ${g.name} (heart: ${vs.heart ? vs.heart.name : "-"})`);
        collect(pi, "vc", "onStride");
        collectAll(pi, "allyPlacedVC", { from: "G", subject: g });
        return { count: 1, cards: [g] };
      }
      case "personaRide": { // "you activate persona ride" (CR 7.15.1.4): front row +10000 this turn, draw a card
        p.personaFront = true; p.personaThisTurn = true; draw(pi, 1);
        log(`✨ ${p.name} activates Persona Ride! Draw 1, front row +10000 this turn`);
        return { count: 1 };
      }
      case "gauge": {
        const sl = ctx.key && p.slots[ctx.key];
        if (!sl) return { count: 0, cards: [] };
        const got = [];
        for (let i = 0; i < n && p.deck.length; i++) { const c = p.deck.pop(); c.down = true; (sl.gauge = sl.gauge || []).push(c); got.push(c); }
        if (got.length) log(`🔧 ${sl.card.name} gets ${got.length} equip gauge (${sl.gauge.length})`);
        return { count: got.length, cards: got };
      }
      case "EC": p.energy = Math.min(10, p.energy + n); break;
      case "heal": { // the player chooses which damage to heal (CR 11.10.2.5)
        const hs = await chooseCards(pi, `Heal: choose ${Math.min(n, p.damage.length)} damage`, p.damage, Math.min(n, p.damage.length), Math.min(n, p.damage.length));
        for (const h of hs) { p.damage.splice(p.damage.indexOf(h), 1); p.drop.push(h); log(`♥ ${p.name} heals ${h.name}`); }
        break;
      }
      case "shield": if (S.battle) S.battle.shieldBonus += amt; break;
      case "cantBeHit": if (S.battle) { S.battle.perfect = true; log("🛡 The attacked unit cannot be hit"); } break;
      case "search": {
        const zone = p[e.from || "deck"];
        const picked = await chooseCards(pi, `Search ${e.from || "deck"}: choose up to ${n}`, zone.filter((c) => match(c, e.filter, { pi, ctx })), 0, n);
        for (const c of picked) { zone.splice(zone.indexOf(c), 1); await sendTo(pi, c, e.dest, e.from || "deck"); }
        if ((e.from || "deck") === "deck") shuffle(p.deck);
        return { count: picked.length, cards: picked };
      }
      case "lookTop": {
        const top = p.deck.splice(Math.max(0, p.deck.length - n));
        const picked = await chooseCards(pi, `Top ${top.length} cards: choose up to ${+e.pick || 1}`, top.filter((c) => match(c, e.filter, { pi, ctx })), 0, +e.pick || 1);
        const rest = top.filter((c) => !picked.includes(c));
        if (e.rest === "bottom") p.deck.unshift(...rest); else { p.deck.push(...rest); shuffle(p.deck); }
        for (const c of picked) await sendTo(pi, c, e.dest);
        return { count: picked.length, cards: picked };
      }
      case "gift": await giveGift(pi, e.kind || "force", false); break;
      case "lock": // Lock (CR 7.30): face down, standing; the circle is a lock circle until unlocked
        for (const u of await pickUnits(pi, e, ctx)) {
          const sl = P(u.pi).slots[u.key];
          if (!sl || u.key === "vc") continue;
          if (sl.card.type === "g") { leaveCircle(u.pi, u.key, "drop"); continue; } // a locked G unit goes to the G zone
          Object.assign(sl, { locked: true, rest: false, pow: 0, crit: 0, powB: 0, critB: 0 });
          log(`🔒 ${sl.card.name} is locked`);
          if (u.pi !== pi) collectAll(pi, "oppLocked", { subject: sl.card, byPi: pi, byKey: ctx.key });
        }
        break;
      case "unlock": {
        const keys = rcOf(pi).filter((k) => p.slots[k] && p.slots[k].locked);
        const picked = await choose(pi, `Unlock up to ${n} of your locked cards`, keys.map((k) => ({ id: k, label: slotName(k) })), 0, n);
        for (const k of picked) unlockAt(pi, k);
        break;
      }
      case "delete": // Delete (CR 7.32): the opponent's vanguard turns face down, loses its printed power and text
        for (const u of await pickUnits(pi, e, ctx)) {
          if (u.key !== "vc") continue;
          const sl = P(u.pi).slots.vc;
          if (!sl.deleted) { sl.deleted = true; log(`⛔ ${sl.card.name} is deleted`); }
        }
        break;
      case "timeLeap": { // Time Leap (CR 7.33): bind, call a unit 1 grade higher from the deck, swap back at end of turn
        const us = await pickUnits(pi, e, ctx);
        const calls = [];
        for (const u of us) {
          if (u.pi !== pi || u.key === "vc") continue;
          const old = p.slots[u.key].card;
          bindUnit(pi, u.key);
          const opts = p.deck.filter((c) => c.type !== "order" && c.grade === old.grade + 1);
          const [c] = await chooseCards(pi, `Time Leap ${old.name}: choose a grade ${old.grade + 1} unit from your deck`, opts, 0, 1);
          if (c) { p.deck.splice(p.deck.indexOf(c), 1); calls.push({ key: u.key, card: c, back: old.uid }); }
        }
        shuffle(p.deck);
        for (const x of calls) { await place(pi, x.card, x.key, "deck"); p.slots[x.key].timeLeap = x.back; } // called all at once
        break;
      }
      case "manual": await manualEffect(pi, ctx, e.text); break;
      case "marker": { // "choose one of your (RC) without any Dragontree markers, put a Dragontree marker"
        const k = markKey(e.name);
        if (e.target) { // "choose one of your opponent's rear-guards, put a Cradle marker on it"
          const us = await pickUnits(pi, e, ctx);
          for (const u of us) { const q = P(u.pi); q.marks[u.key] = q.marks[u.key] || {}; q.marks[u.key][k] = (q.marks[u.key][k] || 0) + 1; log(`◆ a ${e.name} marker on ${q.name}'s ${slotName(u.key)}`); }
          return { count: us.length, cards: [] };
        }
        let keys = e.where === "self" ? (ctx.key ? [ctx.key] : []) : e.where === "vc" ? ["vc"] : e.where === "units" ? unitsOf(pi) : rcOf(pi);
        if (e.without) keys = keys.filter((x) => markersOn(pi, x, e.name) === 0);
        if (e.where === "last" && ctx.last && ctx.last.cards) { keys = []; for (const side of [pi, 1 - pi]) for (const x of unitsOf(side)) if (P(side).slots[x] && ctx.last.cards.some((c) => c.uid === P(side).slots[x].card.uid)) keys.push(side + ":" + x); }
        const count = Math.min(+e.n || 1, keys.length);
        const picked = e.where === "last" || keys.length <= count ? keys.slice(0, count) : await choose(pi, `Put a ${e.name} marker on which circle?`, keys.map((x) => ({ id: x, label: `${slotName(x)}${P(pi).slots[x] ? ": " + P(pi).slots[x].card.name : " (empty)"}` })), count, count);
        for (const id of picked) {
          const [side, key] = String(id).includes(":") ? [+id.split(":")[0], id.split(":")[1]] : [pi, id];
          const q = P(side); q.marks[key] = q.marks[key] || {}; q.marks[key][k] = (q.marks[key][k] || 0) + 1;
          log(`◆ ${q.name}: a ${e.name} marker on ${slotName(key)}`);
        }
        return { count: picked.length, cards: [] };
      }
      case "sing": { // "choose a face up Song from your Order Zone, and sing it" (its "When this Song is sung" ability, then it turns face down)
        const songs = (p.orderZone || []).filter((c) => !c.faceDown && (c.abilities || []).some((a) => a.when === "sung") && match(c, e.filter, { pi, ctx }));
        const [song] = await chooseCards(pi, "Sing which Song?", songs, songs.length ? 1 : 0, 1);
        if (!song) { log("No face up Song to sing"); return { count: 0, cards: [] }; }
        log(`🎵 ${p.name} sings ${song.name}`);
        p.sungTurn = S.turn;
        collect(pi, null, "sung", { card: song, zone: "OZ", subject: song });
        await settle();
        song.faceDown = true;
        return { count: 1, cards: [song] };
      }
      case "operate": { // "choose a Product from your order zone, and operate it" (activate its Operate ability)
        const products = (p.orderZone || []).filter((c) => !c.faceDown && (c.abilities || []).some((a) => a.when === "operated") && match(c, e.filter, { pi, ctx }));
        const [pr] = await chooseCards(pi, "Operate which Product?", products, products.length ? 1 : 0, 1);
        if (!pr) { log("No Product to operate"); return { count: 0, cards: [] }; }
        log(`⚙ ${p.name} operates ${pr.name}`);
        p.operatedTurn = S.turn;
        collect(pi, null, "operated", { card: pr, zone: "OZ", subject: pr });
        collectAll(pi, "operatedAny", { subject: pr }); // "When you operate a Product"
        await settle();
        return { count: 1, cards: [pr] };
      }
      case "flipOZ": { // "choose a face down card in your Order Zone, and you may turn it face up"
        const want = e.up !== false;
        const list = (p.orderZone || []).filter((c) => !!c.faceDown === want);
        const picked = await chooseCards(pi, `Turn ${n} card(s) in your order zone face ${want ? "up" : "down"}`, list, e.upTo ? 0 : Math.min(n, list.length), Math.min(n, list.length));
        picked.forEach((c) => (c.faceDown = !want));
        return { count: picked.length, cards: picked };
      }
      case "dealDamage": await dealDamage(e.who === "me" ? pi : 1 - pi, n); break; // "choose one of your opponent's vanguards, and deal one damage"
      case "payCost": { // a second cost in the middle of an ability: "If X, [COST][…], Y" (the next steps need it paid)
        const costs = e.costs || [];
        if (!costs.length || !costs.every((c) => canPay(pi, c, ctx))) { log(`${ctx.card ? ctx.card.name + ": " : ""}can't pay ${SCHEMA.effects.payCost.text(e)}`); return { count: 0, cards: [] }; }
        if (!e.must && !(await yesNo(pi, `${ctx.card ? ctx.card.name + ": " : ""}pay ${costs.map((c) => (SCHEMA.costs[c.type] ? SCHEMA.costs[c.type].text(c) : c.type)).join(" & ")}?`))) return { count: 0, cards: [] };
        for (const c of costs) await pay(pi, c, ctx);
        return { count: 1, cards: [] };
      }
      case "setWorld":
        if (e.dur === "turn") { (p.states = p.states || {})[String(e.text || "").toLowerCase()] = S.turn; log(`✦ ${p.name} is in "${e.text}" this turn`); break; } // "until end of turn, you "Final Rush""
        p.world = e.text || ""; log(`🌐 ${p.name}'s World is now ${p.world || "(none)"}`); break;
      case "seekMate": {
        // Seek Mate (CR 6.4, 14.11): legion with a named card from the deck; a unit only legions once
        const vs = p.slots.vc;
        if (vs.mate || vs.card.type === "g") { log("Already in legion"); break; }
        if (p.legionUsed.includes(vs.card.uid)) { log(`${vs.card.name} has already been in legion`); break; }
        const want = (e.text || "").toLowerCase();
        const found = p.deck.filter((c) => c.type !== "order" && (!want || c.name.toLowerCase().includes(want)));
        const [m] = await chooseCards(pi, `Seek Mate: choose ${e.text || "a card"} from your deck to legion with`, found, found.length ? 1 : 0, 1);
        shuffle(p.deck);
        if (!m) { log("Seek Mate: no mate found (deck shuffled)"); break; }
        p.deck.splice(p.deck.indexOf(m), 1);
        vs.mate = m;
        p.legionUsed.push(vs.card.uid, m.uid);
        log(`⚭ ${p.name}: ${vs.card.name} and ${m.name} form a Legion`);
        sceneOf(pi, "legion", vs.card, m);
        await beat("legion");
        collectAll(pi, "legion", { subject: vs.card });
        break;
      }
      case "callFromHand": {
        const picked = await chooseCards(pi, `Call up to ${n} from hand`, p.hand.filter((c) => c.type !== "order" && match(c, e.filter, { pi, ctx })), 0, n);
        for (const c of picked) { p.hand.splice(p.hand.indexOf(c), 1); await callAnywhere(pi, c, "hand"); }
        return { count: picked.length, cards: picked };
      }
    }
  }

  // ---------- Imaginary gifts (CR 6.3.7, 16) ----------
  const GIFT = { force: "Force", accel: "Accel", protect: "Protect" };
  const GIFT_OPTS = {
    force: [["I", "Force I: marker on a circle, +10000 during your turn (stacks)"], ["II", "Force II: marker on a circle, the unit there has critical 2"]],
    accel: [["I", "Accel I: a new front-row rear-guard circle, +10000 during your turn"], ["II", "Accel II: a new front-row rear-guard circle, +5000 during your turn, draw 1"]],
    protect: [["I", "Protect I: a Protect card in your hand (guard: discard 1, can't be hit)"], ["II", "Protect II: marker on a rear-guard circle, Shield +10000 when it intercepts"]],
  };
  async function giveGift(pi, kind, fromRide) {
    const p = P(pi);
    if (!GIFT[kind] || p.format === "extreme") return; // no gifts in Extreme Fight
    if (fromRide) { if (p.giftType && p.giftType !== kind) return; p.giftType = kind; } // one gift type from rides
    let v = p.giftVariant[kind];
    if (!v) { // the first I/II choice for a type is kept for the whole game (CR 16.3.1.3)
      const [pick] = await choose(pi, `Imaginary Gift: ${GIFT[kind]}. Choose I or II (kept for the whole game)`, GIFT_OPTS[kind].map(([id, label]) => ({ id, label })), 1, 1);
      v = p.giftVariant[kind] = pick || "I";
    }
    const circle = async (keys, prompt) => {
      const [k] = await choose(pi, prompt, keys.map((k) => ({ id: k, label: `${slotName(k)}${p.slots[k] ? ": " + p.slots[k].card.name : " (empty)"}` })), 1, 1);
      return k;
    };
    const mark = (k, name) => { p.marks[k] = p.marks[k] || {}; p.marks[k][name] = (p.marks[k][name] || 0) + 1; };
    if (kind === "force") mark(await circle(unitsOf(pi), `Force ${v}: put the marker on which circle?`), "force" + v);
    if (kind === "accel") { // circles are added left, right, left… of the front row (CR 16.3.1.5)
      const n = p.accel.length, key = "x" + (n + 1);
      p.accel.push({ key, variant: v, side: n % 2 === 0 ? "L" : "R", idx: Math.floor(n / 2) });
      p.slots[key] = null;
      if (v === "II") draw(pi, 1);
    }
    if (kind === "protect") {
      if (v === "I") p.hand.push({ uid: ++uidN, id: "gift-protect", name: "Protect", type: "unit", grade: 0, power: 0, shield: 0, crit: 0, sentinel: true, protect: true, abilities: [], text: "Imaginary gift. Put it on your guardian circle: discard a card, one of your units can't be hit this battle. Only exists in your hand or on the guardian circle." });
      else mark(await circle(rcOf(pi), "Protect II: put the marker on which rear-guard circle?"), "protectII");
    }
    log(`🎁 ${p.name} gets Imaginary Gift: ${GIFT[kind]} ${v}`);
  }

  // ---------- triggers ----------
  // check: "drive" | "damage". The checked card is in the trigger zone while this runs (CR 11.10).
  async function trigger(pi, c, check) {
    const t = c.trigger;
    if (!t || !TRIG[t]) return;
    const p = P(pi), o = P(1 - pi);
    const mine = unitsAt(pi, unitsOf(pi)), amt = trigPower(c);
    log(`${TRIG[t].icon} ${TRIG[t].name} trigger!`);
    const shown = S.checking && S.checking.card === c ? (S.checking.trig = { type: t, power: amt, crit: 0, to: [] }) : { to: [] }; // what the screen shows for this trigger
    if (t === "front") { unitsAt(pi, frontOf(pi)).forEach((u) => { p.slots[u.key].pow += amt; shown.to.push(u.key); }); return; }
    if (t === "over") draw(pi, 1);
    // "Until end of your opponent's next turn, when your opponent's drive check would next reveal a <Critical>, choose one of those trigger effects, and nullify it"
    let skip = null;
    if (t === "crit" && check === "drive" && o.nullifyCrit && o.nullifyCrit.until >= S.turn) {
      const [w] = await choose(1 - pi, `${c.name}: nullify which effect of this Critical trigger?`, [{ id: "power", label: `Its [Power] +${amt.toLocaleString()}` }, { id: "crit", label: "Its [Critical] +1" }], 1, 1);
      skip = w || "crit"; o.nullifyCrit = null; o.nullified = { type: skip, amount: amt, turn: S.turn };
      log(`${o.name} nullifies the ${skip === "power" ? "[Power]" : "[Critical]"} of ${c.name}`);
    }
    const [pu] = skip === "power" ? [] : await chooseUnits(pi, `${TRIG[t].name} trigger: power +${amt.toLocaleString()} to which unit?`, mine, 1);
    if (pu) { p.slots[pu.key].pow += amt; shown.to.push(pu.key); }
    if (t === "crit" && skip !== "crit") {
      const [cu] = await chooseUnits(pi, "Critical trigger: critical +1 to which unit?", mine, 1);
      if (cu) { p.slots[cu.key].crit += 1; shown.crit = 1; if (!shown.to.includes(cu.key)) shown.to.push(cu.key); }
    }
    if (t === "draw") draw(pi, 1);
    if (t === "stand") { // Premium: stand one of your rear-guards
      const rested = unitsAt(pi, rcOf(pi)).filter((u) => p.slots[u.key].rest);
      const [su] = await chooseUnits(pi, "Stand trigger: stand which rear-guard?", rested, 1);
      if (su) { const was = p.slots[su.key].rest; p.slots[su.key].rest = false; log(`${p.slots[su.key].card.name} stands`); if (was) collect(pi, su.key, "stood", { by: pi }); }
    }
    if (t === "heal") {
      // Only if your damage ≥ opponent's; the checked card isn't in the damage zone yet, so it doesn't count
      if (p.damage.length && p.damage.length >= o.damage.length) {
        const [h] = await chooseCards(pi, "Heal trigger: choose 1 damage to heal", p.damage, 1, 1);
        if (h) { p.damage.splice(p.damage.indexOf(h), 1); p.drop.push(h); log(`♥ ${p.name} heals ${h.name}`); }
      } else log("Heal trigger: no heal (your damage is less than your opponent's)");
    }
    // Over trigger on a drive check: the card's own "over trigger" text (AUTO "When revealed as an over trigger in your drive check")
    if (t === "over" && check === "drive") await fire(pi, null, "overDrive", { card: c, zone: "trigger" });
  }

  // ---------- turn flow ----------
  // Stand phase → draw phase (both players draw every turn, CR 9.4.2) → ride phase
  async function startTurn() {
    const pi = S.active, p = P(pi);
    p.vcGradeAtStart = p.slots.vc.card.grade;
    if (p.nullifyGive && p.nullified && p.nullified.turn === S.turn - 1 && p.slots.vc && +p.slots.vc.card.grade >= 3 && match(p.slots.vc.card, p.nullifyGive.filter, { pi })) {
      const vs = p.slots.vc; if (p.nullified.type === "power") vs.pow += p.nullified.amount; else vs.crit += 1;
      log(`${vs.card.name} gets the nullified ${p.nullified.type === "power" ? "[Power]" : "[Critical]"} this turn`);
    }
    if (p.nullifyGive && (!p.nullified || p.nullified.turn < S.turn - 1)) p.nullifyGive = null;
    (p.orderZone || []).forEach((c) => (c.rest = false));
    for (const k of unitsOf(pi)) { const sl = p.slots[k]; if (sl && !restricted(pi, k, "cantStand")) { const was = sl.rest; sl.rest = false; if (was) collect(pi, k, "stood"); } }
    S.used = new Set();
    S.battleNo = 0;
    Object.assign(p, { driveBonus: 0, ordersThisTurn: 0, personaThisTurn: false, personaFront: false });
    S.rode = false;
    S.reveal = [];
    log(`— Turn ${S.turn}: ${p.name} —`);
    draw(pi, 1);
    await beat("draw");
    ruleActions();
    if (over()) return;
    S.phase = "ride";
    await gAssist(pi);
    // Energy Generator: Energy-Charge 3 at the beginning of your ride phase, max 10
    if (p.useEnergy && p.egPlaced) { p.energy = Math.min(10, p.energy + 3); log(`${p.name}: Energy Generator, Energy-Charge 3 (${p.energy})`); } // "At the beginning of your ride phase, [Energy-Charge 3]"
    collectAll(pi, "turnStart");
    collectAll(1 - pi, "oppTurnStart");
    await settle();
  }
  // G assist step (CR 9.5), only for players without a ride deck: vanguard below grade 3 and no unit
  // of the next grade in hand → may reveal the hand, look at the top 5, take up to 1 unit of the next
  // grade; if you take one, remove 2 cards from your hand from the game. Then shuffle.
  async function gAssist(pi) {
    const p = P(pi), g = p.slots.vc.card.grade;
    if (p.hasRideDeck || g >= 3 || !p.deck.length) return;
    if (p.hand.some((c) => c.type !== "order" && c.grade === g + 1)) return;
    if (!(await yesNo(pi, `G assist: you have no grade ${g + 1} unit in hand. Reveal your hand and look at the top 5 cards of your deck for one?`))) return;
    log(`${p.name} uses G assist. Hand: ${p.hand.map((c) => c.name).join(", ") || "(empty)"}`);
    const top = p.deck.slice(-5);
    const picks = top.filter((c) => c.type !== "order" && c.grade === g + 1);
    const [c] = await chooseCards(pi, `G assist: take up to 1 grade ${g + 1} unit from the top 5`, picks, 0, 1);
    if (c) {
      p.deck.splice(p.deck.indexOf(c), 1);
      p.hand.push(c);
      log(`${p.name} reveals ${c.name} and puts it into hand`);
      const k = Math.min(2, p.hand.length);
      const gone = await chooseCards(pi, "G assist: remove 2 cards from your hand from the game", p.hand, k, k);
      gone.forEach((x) => { p.hand.splice(p.hand.indexOf(x), 1); p.removed.push(x); });
      if (gone.length) log(`${p.name} removes ${gone.map((x) => x.name).join(", ")} from the game`);
    } else log(`${p.name} finds no grade ${g + 1}`);
    shuffle(p.deck);
  }
  async function enterMain() {
    if (S.phase === "ride" && canStride(S.active)) { S.phase = "stride"; return; } // stride step (CR 9.8)
    S.phase = "main";
    await fireAll(S.active, "mainStart");
  }
  // ---------- Stride (CR 6.5, 9.8, 14.12) ----------
  const strideUnits = (p) => p.gDeck.filter((c) => c.gKind !== "guardian" && (!c.ultimate || p.gUp.length >= 3));
  // "While you are paying the cost for [Stride], this card gets grade +2": card.strideGrade
  // "it may be discarded as a grade 3": card.discardAs (the best grade it can count as)
  const strideGradeOf = (c) => Math.max((+c.grade || 0) + (+c.strideGrade || 0), +c.discardAs || 0);
  const handGrades = (cards) => cards.reduce((n, c) => n + strideGradeOf(c), 0);
  // the G unit's printed stride cost (card.strideCost): default = discard cards whose grades total 3+;
  // {sum: N} = total N+; {name, grade} = discard one grade-N card with that name; {sameNameVC} = one card named like your vanguard
  function strideCostOf(pi, g) {
    const p = P(pi), sc = { ...(g.strideCost || {}) };
    if (sc.grade === "" || sc.grade === undefined) sc.grade = null;
    if (sc.name) {
      const ok = (c) => String(c.name || "").toLowerCase().includes(sc.name.toLowerCase()) && (sc.grade == null || strideGradeOf(c) === sc.grade || +c.grade === sc.grade);
      return { one: true, cards: p.hand.filter(ok), text: `discard a ${sc.grade != null ? "grade " + sc.grade + " " : ""}card with "${sc.name}" in its name` };
    }
    if (sc.sameNameVC) {
      const vs = p.slots.vc, names = [vs.card, vs.heart, vs.mate].filter(Boolean).flatMap((x) => [x.name, ...(x.alias || [])]).map((n) => String(n).toLowerCase());
      return { one: true, cards: p.hand.filter((c) => names.includes(String(c.name || "").toLowerCase())), text: "discard a card with the same name as your vanguard" };
    }
    const sum = sc.sum || 3;
    return { sum, cards: p.hand, text: `discard cards from your hand whose grades total ${sum} or more` };
  }
  const canPayStride = (pi, g) => { const c = strideCostOf(pi, g); return c.one ? c.cards.length > 0 : handGrades(c.cards) >= c.sum; };
  function canStride(pi) {
    const p = P(pi), o = P(1 - pi);
    if (!strideUnits(p).length || p.slots.vc.card.type === "g") return false;
    const ok = (p.slots.vc.card.grade >= 3 && o.slots.vc.card.grade >= 3) || p.vcGradeAtStart >= 3;
    return ok && strideUnits(p).some((g) => canPayStride(pi, g));
  }
  const stride = () => run(async () => {
    if (S.phase !== "stride") return err("Stride in the stride step, right after the ride step");
    const pi = S.active, p = P(pi);
    if (!canStride(pi)) return err("You can't stride now");
    const [g] = await chooseCards(pi, "Stride: choose a G unit from your G zone", strideUnits(p).filter((x) => canPayStride(pi, x)), 1, 1);
    if (!g) return err("No G unit chosen");
    const cost = strideCostOf(pi, g);
    const picked = await chooseCards(pi, `Stride ${g.name}: ${cost.text}`, cost.cards, 1, cost.one ? 1 : cost.cards.length);
    const total = handGrades(picked);
    if (cost.one ? picked.length !== 1 : total < cost.sum) return err(cost.one ? "Choose one card" : `Those cards total grade ${total}; you need ${cost.sum} or more`);
    picked.forEach((x) => { p.hand.splice(p.hand.indexOf(x), 1); p.drop.push(x); });
    p.gDeck.splice(p.gDeck.indexOf(g), 1);
    const vs = p.slots.vc;
    vs.heart = vs.card; // the old vanguard becomes the heart (not a ride: no ride abilities, no gifts)
    vs.heartMate = vs.mate || null; vs.mate = null; // a legion stays a legion as the heart
    vs.card = g;
    log(`⇧ ${p.name} strides ${g.name} (heart: ${vs.heart.name}) · discarded total grade ${total}`);
    await beat("stride");
    collect(pi, "vc", "onStride");
    collectAll(pi, "allyPlacedVC", { from: "G", subject: g });
    await settle();
    S.phase = "main";
    await fireAll(pi, "mainStart");
  });
  const skipStride = () => run(async () => {
    if (S.phase !== "stride") return err("Not in the stride step");
    S.phase = "main";
    await fireAll(S.active, "mainStart");
  });
  // End phase (CR 9.11.1): G units on the field go face up to the G zone; hearts become vanguards again
  function returnGUnits() {
    S.players.forEach((p, pi) => { for (const k of unitsOf(pi)) if (p.slots[k] && p.slots[k].card.type === "g") leaveCircle(pi, k, "drop"); });
  }
  // ---------- G guardian (CR 10.5.1.2.3, 14.16) ----------
  function canGGuard(di) {
    const d = P(di);
    if (!S.battle || di === S.active) return false;
    if (S.players.some((pl) => pl.slots.vc.card.grade < 3)) return false;
    if (d.gUp.filter((c) => c.gKind === "guardian").length > 3) return false;
    return d.gDeck.some((c) => c.gKind === "guardian") && d.hand.some((c) => c.type !== "order" && c.grade >= 1);
  }
  const gGuard = () => run(async () => {
    const b = S.battle, di = 1 - S.active, d = P(di);
    if (!b) return err("No attack");
    if (!canGGuard(di)) return err("You can't call a G guardian now");
    const [g] = await chooseCards(di, "G guardian: choose one to call to the guardian circle", d.gDeck.filter((c) => c.gKind === "guardian"), 1, 1);
    if (!g) return err("No G guardian chosen");
    // default cost: discard a grade 1 or greater card (card-specific costs can be added as abilities)
    const [x] = await chooseCards(di, `${g.name}: discard a grade 1 or greater card`, d.hand.filter((c) => c.type !== "order" && c.grade >= 1), 1, 1);
    if (!x) return err("No card discarded");
    d.hand.splice(d.hand.indexOf(x), 1);
    d.drop.push(x);
    d.gDeck.splice(d.gDeck.indexOf(g), 1);
    b.guards.push(g);
    log(`${d.name} calls G guardian ${g.name} (shield ${(g.shield || 0).toLocaleString()})`);
    collect(di, null, "placedGC", { card: g, zone: "GC" });
    await settle();
  });
  // the in-fight menu (Dear Days 2): Concede ends the game at once (not through run(), so it works during a choice too);
  // Final Turn is a call-out the turn player makes once a turn (beat "finalTurn", both screens play it)
  function concede(pi) {
    if (!S) return err("No game");
    if (over()) return err("Game over");
    log(`🏳 ${P(pi).name} concedes`);
    lose(pi, "concede");
    ruleActions();
    onChange();
    return OK;
  }
  const finalTurn = (pi) => run(async () => {
    if (S.phase === "mulligan" || S.phase === "rps") return err("The fight hasn't started");
    if (S.active !== pi) return err("Only on your own turn");
    if (S.finalTurn && S.finalTurn.turn === S.turn) return err("Already declared this turn");
    S.finalTurn = { pi, turn: S.turn };
    log(`🔥 ${P(pi).name} declares the FINAL TURN!`);
    await beat("finalTurn");
  });
  const mulligan = (uids) => run(async () => {
    if (S.phase !== "mulligan") return err("Not in mulligan");
    const p = P(S.controller);
    // CR 8.2.1.8: returned cards go to the bottom, draw that many, then shuffle (deck top = end of the array)
    const back = p.hand.filter((c) => uids.includes(c.uid));
    p.hand = p.hand.filter((c) => !uids.includes(c.uid));
    p.deck.unshift(...back);
    for (let i = 0; i < back.length; i++) p.hand.push(p.deck.pop());
    shuffle(p.deck);
    log(`${p.name} redraws ${back.length} card(s)`);
    if (S.controller === S.first) { S.controller = 1 - S.first; return; }
    S.controller = S.first;
    log("Fight start!");
    await beat("fightStart"); // both screens show the fight-start scene and the vanguards flip up (Dear Days 2)
    await startTurn();
  });

  // opts: {effect: true (ride by a card's effect: no persona, no "rode this turn", stays in this phase), from, stand}
  async function doRide(pi, card, fromHand, opts = {}) {
    const p = P(pi), vs = p.slots.vc;
    let old = vs.card;
    if (vs.heart) { toGZone(p, old); old = vs.heart; vs.heart = null; if (vs.heartMate) { p.soul.push(vs.heartMate); vs.heartMate = null; } }
    if (vs.mate) { p.soul.push(vs.mate); vs.mate = null; } // riding on a legion puts both into the soul (CR 6.4)
    if (vs.arms && vs.arms.length && card.name !== old.name) { p.drop.push(...vs.arms); vs.arms = []; } // arms follow only a same-name ride (CR 17.7)
    p.soul.push(old);
    p.slots.vc.card = card;
    vs.rodeFrom = old; vs.rodeTurn = S.turn;
    vs.placedKw = opts.effect && S.cause && S.cause.ab && S.cause.ab.keyword ? String(S.cause.ab.keyword) : ""; // "placed on (VC) by the <DrægDress> ability" // "if this unit was placed by riding from "X" this turn"
    if (!opts.effect) S.rode = true;
    if (opts.effect) vs.rest = opts.stand ? false : vs.rest; // "ride it as [Stand]"
    log(`${p.name} rides ${card.name} (G${card.grade})${opts.effect ? " by an effect" : ""}`);
    // Energy Generator: "When you ride, put this card into the crest zone, and if you went second, [Energy-Charge 3]"
    if (p.useEnergy && !p.egPlaced) {
      p.egPlaced = true;
      if (S.first !== pi) { p.energy = Math.min(10, p.energy + 3); log(`${p.name}: Energy Generator goes to the crest zone; went second: Energy-Charge 3`); }
      else log(`${p.name}: Energy Generator goes to the crest zone`);
    }
    // Persona Ride (CR 6.3.8): a normal ride from hand onto a vanguard with the same name, both with the icon
    // card.personaFromKai: "the normal ride of this card from a grade 3 card with a Kai icon and a different card name also becomes a persona ride"
    const kaiPersona = (card.personaFromKai && old.kai && +old.grade === 3 && old.name !== card.name)
      || (card.personaFromAichi && old.aichi && +old.grade === 3 && old.name !== card.name)
      || (old.personaFromName && old.name !== card.name && String(card.name).toLowerCase().includes(String(old.personaFromName).toLowerCase())); // "… a unit with "Thegrea" … on this unit also becomes a Persona Ride"
    let personaNow = false;
    if (!opts.effect && fromHand && card.persona && ((old.persona && old.name === card.name) || kaiPersona)) {
      personaNow = true;
      p.personaFront = true;
      p.personaThisTurn = true;
      draw(pi, 1);
      log("✨ Persona Ride! Draw 1, your front row gets +10000 this turn");
    }
    if (card.gift) await giveGift(pi, card.gift, true); // gifts resolve before AUTOs (CR 11.6.1)
    const from = opts.from || (fromHand ? "hand" : "rideDeck");
    // Forerunner (CR 14.6): when a unit of the same clan rides this unit, you may call it from the soul to RC
    const clanKey = (x) => String(x.clan || x.nation || "").trim().toLowerCase();
    if (old.forerunner && !old.token && (!clanKey(old) || clanKey(old) === clanKey(card)) && p.soul.includes(old)
      && await yesNo(pi, `Forerunner: call ${old.name} from your soul to (RC)?`)) {
      p.soul.splice(p.soul.indexOf(old), 1);
      await callAnywhere(pi, old, "soul");
    }
    await beat(personaNow ? "personaRide" : +card.grade >= 3 || card.type === "g" ? "keyRide" : "ride"); // persona / grade 3 rides get a cutscene
    collect(pi, null, "riddenUpon", { card: old, zone: "VC", riderKey: "vc", subject: card, from });
    collect(pi, null, "replacedBy", { card: old, zone: "VC", subject: card, placedKey: "vc" }); // "when your other unit is placed on this unit's circle"
    collect(pi, "vc", "placedVC", { from, subject: card });
    collect(pi, "vc", "placed", { from, subject: card });
    collectAll(pi, "allyPlacedVC", { from, subject: card }); // "when your (grade 3) vanguard is placed"
    await settle();
    if (!opts.effect) await enterMain();
  }
  const nextRide = (pi) => P(pi).ride.find((c) => c.grade === P(pi).slots.vc.card.grade + 1) || null;
  const rideFromDeck = (discardUid) => run(async () => {
    if (S.phase !== "ride") return err("You can only ride in the ride phase");
    const pi = S.active, p = P(pi), next = nextRide(pi);
    if (!next) return err("No next grade in ride deck");
    let free = p.freeRideTurn === S.turn && !discardUid;
    const alt = !free && !discardUid && rideAltSB(pi) && p.soul.length >= rideAltSB(pi);
    if (alt) { const n = rideAltSB(pi); p.drop.push(...p.soul.splice(-n)); log(`${p.name} pays Soul-Blast ${n} instead of discarding`); free = true; }
    const hi = p.hand.findIndex((c) => c.uid === discardUid);
    if (hi < 0 && !free) return err("Choose a card in hand to discard");
    const ok = rideAllowed(pi, next);
    if (ok !== true) return err(ok);
    if (!free) { const dc = p.hand.splice(hi, 1)[0]; p.drop.push(dc); discarded(pi, dc, { rideCost: true }); } else log(`${p.name} rides from the ride deck without discarding`);
    p.ride.splice(p.ride.indexOf(next), 1);
    next.wasRideDeck = true;
    await doRide(pi, next, false);
  });
  // card.cantBeRidden ("This card cannot be ridden"), card.rideFrom (filter: "can only be ridden from a grade 3 with "X" in its card name")
  function rideAllowed(pi, card) {
    if (ruleOn(pi, "cantRide", card)) return `You can't ride ${card.name}`;
    if (card.cantBeRidden) return `${card.name} cannot be ridden`;
    if (card.rideFrom && !match(P(pi).slots.vc.card, card.rideFrom, { pi })) return `${card.name} can only be ridden from ${flt(card.rideFrom)}`;
    return true;
  }
  const rideFromHand = (uid) => run(async () => {
    if (S.phase !== "ride") return err("You can only ride in the ride phase");
    const pi = S.active, p = P(pi);
    const card = p.hand.find((c) => c.uid === uid);
    if (!card || card.type === "order" || card.protect) return err("That card can't ride");
    const g = p.slots.vc.card.grade;
    if (card.grade !== g && card.grade !== g + 1) return err(`Ride grade ${g} or ${g + 1} only`);
    const ok = rideAllowed(pi, card);
    if (ok !== true) return err(ok);
    p.hand.splice(p.hand.indexOf(card), 1);
    await doRide(pi, card, true);
  });
  const skipRide = () => run(async () => {
    if (S.phase !== "ride") return err("Not in ride phase");
    log(`${P(S.active).name} does not ride`);
    await enterMain();
  });

  const call = (uid, key) => run(async () => {
    if (S.phase !== "main") return err("Call units in the main phase");
    if (!rcOf(S.active).includes(key)) return err("Rear-guard circles only");
    if (P(S.active).slots[key] && P(S.active).slots[key].locked) return err("That circle is locked");
    const pi = S.active, p = P(pi);
    const card = p.hand.find((c) => c.uid === uid);
    if (!card) return err("Card not in hand");
    if (card.type === "order") return err("Orders are played with the Play button");
    if (card.protect) return err("Protect can only be put on the guardian circle");
    if (card.grade > p.slots.vc.card.grade) return err("Grade must be ≤ your vanguard");
    if (card.cantBeCalled || card.noNormalCall) return err(`${card.name} can't be called from hand`);
    if (ruleOn(pi, "cantCall", card)) return err(`${card.name} can't be called now`);
    if (key === "bc" && ruleOn(pi, "noBC", card)) return err("You can't put a unit card on the back row center (RC)");
    p.hand.splice(p.hand.indexOf(card), 1);
    await place(pi, card, key, "hand", { beat: "call" });
  });
  const move = (a, b) => run(async () => {
    if (S.phase !== "main") return err("Move units in the main phase");
    if (PARTNER[a] !== b) return err("Units move front/back in the same column only");
    const p = P(S.active);
    if (!p.slots[a] && !p.slots[b]) return err("No unit to move");
    if ((p.slots[a] && p.slots[a].locked) || (p.slots[b] && p.slots[b].locked)) return err("Locked cards can't move"); // CR 7.30
    if ((p.slots[a] && restricted(S.active, a, "cantMove")) || (p.slots[b] && restricted(S.active, b, "cantMove"))) return err("That unit can't move to another circle now");
    [p.slots[a], p.slots[b]] = [p.slots[b], p.slots[a]];
    log(`${p.name} moves ${[p.slots[a], p.slots[b]].filter(Boolean).map((s) => s.card.name).join(" and ")}`);
  });

  // ACT abilities of units on the field
  // src: 0 = the unit, 1.. = arms attached to the vanguard
  function actList(pi, key) {
    const out = [];
    abilitiesAt(pi, key).forEach(({ card, ab, i, src }) => {
      if (ab.kind === "ACT" && zoneOK(ab.zone, zoneOf(key)))
        out.push({ i, src, text: (src ? card.name + ": " : "") + (typeof i === "string" ? "(granted) " : "") + describeAbility(ab), ready: ready(pi, card, ab, i, { key, card }) });
    });
    return out;
  }
  const activate = (key, i, src = 0) => run(async () => {
    if (S.phase !== "main" || S.battle) return err("Use ACT abilities in your main phase");
    const pi = S.active;
    const x = abilitiesAt(pi, key).find((y) => String(y.i) === String(i) && y.src === +src);
    if (!x) return err("No unit there");
    const card = x.card, ab = x.ab;
    if (!ab || ab.kind !== "ACT") return err("No such ability");
    if (!(await resolve(pi, card, ab, i, { key, zone: zoneOf(key), card }, false))) return err("Conditions or costs not met");
  });
  // Set orders in the order zone with ACT abilities (zone "Order zone")
  function orderZoneActs(pi) {
    const out = [];
    (P(pi).orderZone || []).forEach((card) => (card.abilities || []).forEach((ab, i) => {
      if (ab.kind === "ACT" && zoneOK(ab.zone, "OZ")) out.push({ uid: card.uid, i, text: card.name + ": " + describeAbility(ab), ready: ready(pi, card, ab, i, { key: null, zone: "OZ", card }) });
    }));
    return out;
  }
  // ACT abilities of cards in your hand / drop / soul / damage / bind / G zone ([ACT](Drop) etc.)
  function zoneActs(pi) {
    const p = P(pi), out = [];
    for (const [zone, z] of ZONE_LISTS) for (const card of p[z] || []) {
      if (card.down && zone === "damage") continue;
      (card.abilities || []).forEach((ab, i) => {
        if (ab.kind === "ACT" && ab.zone === zone && !ab.granted)
          out.push({ uid: card.uid, i, zone, text: `${card.name} (${zone}): ${describeAbility(ab)}`, ready: ready(pi, card, ab, i, { key: null, zone, card }) });
      });
    }
    return out;
  }
  const activateZone = (uid, i) => run(async () => {
    const pi = S.battle && S.controller !== S.active ? S.controller : S.active, p = P(pi);
    for (const [zone, z] of ZONE_LISTS) {
      const card = (p[z] || []).find((c) => c.uid === uid);
      if (!card) continue;
      const ab = (card.abilities || [])[i];
      if (!ab || ab.kind !== "ACT" || ab.zone !== zone) return err("No such ability");
      if (!S.battle && S.phase !== "main") return err("Use ACT abilities in your main phase");
      if (!(await resolve(pi, card, ab, i, { key: null, zone, card }, false))) return err("Conditions or costs not met");
      return;
    }
    return err("Card not found");
  });
  const activateOrderZone = (uid, i) => run(async () => {
    if (S.phase !== "main" || S.battle) return err("Use ACT abilities in your main phase");
    const pi = S.active, card = (P(pi).orderZone || []).find((c) => c.uid === uid);
    const ab = card && (card.abilities || [])[i];
    if (!ab || ab.kind !== "ACT") return err("No such ability");
    if (!(await resolve(pi, card, ab, i, { key: null, zone: "OZ", card }, false))) return err("Conditions or costs not met");
  });

  // Orders from hand
  function orderAbility(card, kind) { return (card.abilities || []).map((ab, i) => ({ ab, i })).find(({ ab }) => ab.kind === kind); }
  const playOrder = (uid) => run(async () => {
    const guarding = S.battle && S.controller !== S.active;
    const pi = guarding ? 1 - S.active : S.active, p = P(pi);
    let card = p.hand.find((c) => c.uid === uid), src = p.hand;
    if (!card) { const d = p.drop.find((c) => c.uid === uid && c.playFromDrop); if (d) { card = d; src = p.drop; } } // "This card can be played from drop"
    if (!card || card.type !== "order") return err("Not an order card");
    if (card.cantPlay) return err(`${card.name} can't be played`);
    const kind = guarding ? "BLITZ" : "ORDER";
    if (!guarding && (S.phase !== "main" || S.battle)) return err("Normal orders: your main phase only");
    if (card.grade > p.slots.vc.card.grade && !card.ignoreGrade) return err("An order's grade must be ≤ your vanguard's"); // "this ability can be played while ignoring grade"
    const orderLimit = 1 + (p.extraOrders && p.extraOrders.turn === S.turn ? p.extraOrders.n : 0);
    if (p.orderTurn === S.turn && p.ordersThisTurn >= orderLimit) return err(`Only ${orderLimit} order${orderLimit > 1 ? "s" : ""} this turn (blitz orders count too)`);
    const found = orderAbility(card, kind);
    if (!found) return err(guarding ? "This is not a blitz order" : "This is not a normal order");
    const ctx = { key: null, zone: src === p.drop ? "drop" : "hand", card };
    if (guarding && ruleOn(pi, "cantBlitz", card)) return err("You can't play blitz orders now");
    src.splice(src.indexOf(card), 1);
    if (!p.playedLog || p.playedLog.turn !== S.turn) p.playedLog = { turn: S.turn, cards: [] };
    p.playedLog.cards.push(card);
    p.ordersThisTurn++;
    p.orderTurn = S.turn;
    // A second Regalis Piece goes to the drop without resolving (CR 14.51.2.2.1)
    if (card.regalis && p.regalisUsed >= 1 && !card.regalisAgain) { log(`${p.name} plays ${card.name}: Regalis Piece already used this game, it goes to the drop`); p.drop.push(card); return; }
    let ab = found.ab;
    // Alchemagic (CR 7.44): also designate a normal order in your drop; its conditions, costs and effects are added after this one's
    if (!guarding && card.alchemagic) {
      // (a used Regalis Piece can't come back this way: it resolves once per game)
      const others = p.drop.filter((c) => c.type === "order" && c.name !== card.name && orderAbility(c, "ORDER") && !(c.regalis && p.regalisUsed >= 1));
      if (others.length && await yesNo(pi, `Alchemagic: also use a normal order from your drop with ${card.name}?`)) {
        const [b] = await chooseCards(pi, "Alchemagic: choose the order from your drop", others, 1, 1);
        const bab = b && orderAbility(b, "ORDER").ab;
        if (bab) {
          ab = { ...ab, conds: [...(ab.conds || []), ...(bab.conds || [])], costs: [...(ab.costs || []), ...(bab.costs || [])], effects: [...(ab.effects || []), ...(bab.effects || [])] };
          if (b.regalis) p.regalisUsed++; // resolving a Regalis Piece's text uses the once-per-game limit
          log(`⚗ Alchemagic: ${card.name} + ${b.name}`);
        }
      }
    }
    if (!ready(pi, card, ab, found.i, ctx)) { p.ordersThisTurn--; p.orderTurn = -1; src.push(card); return err("Conditions or costs not met"); }
    log(`${p.name} plays ${card.name}`);
    await resolve(pi, card, ab, found.i, ctx, false);
    await fireAll(pi, "orderPlayed", { subject: card });
    if (card.arms) {
      if (canArm(pi, card)) { armCard(pi, card); await settle(); return; }
      log(`${card.name}: no vanguard named "${card.armsName}", it goes to the drop`);
    }
    if (inGauge(pi, card)) return; // it became a plant gauge
    if (card.setOrder) { p.orderZone.push(card); ozNote(pi, card, false); log(`${card.name} goes to the order zone`); collect(pi, null, "toOrderZone", { card, zone: "OZ", subject: card }); collectAll(pi, "cardToOrderZone", { subject: card }); await settle(); return; } // set order (CR 4.17)
    p.drop.push(card);
  });

  // Energy Generator crest: ACT [1/Turn] Energy-Blast 7 → draw 1 (main phase)
  const energyDraw = () => run(async () => {
    const pi = S.active, p = P(pi);
    if (!p.useEnergy) return err("No Energy Generator");
    if (!p.egPlaced) return err("Energy Generator is not in your crest zone yet (it goes there when you ride)");
    if (S.phase !== "main" || S.battle) return err("Use it in your main phase");
    if (p.egTurn === S.turn) return err("Once per turn");
    if (p.energy < 7) return err("Needs 7 energy");
    p.energy -= 7;
    p.egTurn = S.turn;
    draw(pi, 1);
    log(`${p.name}: Energy Generator, Energy-Blast 7 → draw 1`);
  });

  // ---------- overDress (CR 6.7) / XoverDress (CR 6.8) ----------
  // card.dress: has overDress; card.overDress: name the rear-guard must contain ("" = any). card.xoverDress: required names "A | B".
  const dressTargets = (pi, card) => rcOf(pi).filter((k) => {
    const s = P(pi).slots[k];
    return s && (!card.overDress || [s.card, ...(s.under || [])].some((c) => c.name.toLowerCase().includes(String(card.overDress).toLowerCase())));
  });
  async function dressOnto(pi, card, key, under) {
    const p = P(pi);
    const hi = p.hand.indexOf(card), from = hi >= 0 ? "hand" : "drop";
    if (hi >= 0) p.hand.splice(hi, 1);
    const old = p.slots[key];
    p.slots[key] = { ...slot(card), rest: old ? old.rest : false, under };
    log(`👗 ${p.name}: ${card.name} ${card.xoverDress ? "XoverDress" : "overDress"} onto ${under.map((c) => c.name).join(" + ")}`);
    sceneOf(pi, card.xoverDress ? "XoverDress" : "overDress", card);
    await beat("dress"); // both screens play the dress scene
    collect(pi, key, "dressed");
    collect(pi, key, "placedRC", { from, subject: card });
    for (const u of under) collect(pi, null, "originalDress", { card: u, zone: "RC", subject: u });
    for (const k of unitsOf(pi)) if (k !== key && p.slots[k]) collect(pi, k, "allyPlacedRC", { placedKey: key });
    await settle();
  }
  const overDress = (uid, key) => run(async () => {
    if (S.phase !== "main" || S.battle) return err("overDress in your main phase");
    const pi = S.active, p = P(pi), card = p.hand.find((c) => c.uid === uid);
    if (!card || !card.dress || card.xoverDress) return err("That card has no overDress");
    if (card.grade > p.slots.vc.card.grade) return err("Grade must be ≤ your vanguard");
    if (!dressTargets(pi, card).includes(key)) return err(card.overDress ? `overDress onto a rear-guard named "${card.overDress}"` : "overDress onto one of your rear-guards");
    const s = p.slots[key];
    await dressOnto(pi, card, key, [s.card, ...(s.under || [])]); // the old unit becomes the originalDress (not a call)
  });
  const xoverDress = (uid) => run(async () => {
    if (S.phase !== "main" || S.battle) return err("XoverDress in your main phase");
    const pi = S.active, p = P(pi), card = p.hand.find((c) => c.uid === uid);
    if (!card || !card.xoverDress) return err("That card has no XoverDress");
    if (card.grade > p.slots.vc.card.grade) return err("Grade must be ≤ your vanguard");
    const needs = String(card.xoverDress).split("|").map((x) => x.trim().toLowerCase()).filter(Boolean);
    const keys = [];
    for (const nm of needs) {
      const opts = rcOf(pi).filter((k) => p.slots[k] && !keys.includes(k) && p.slots[k].card.name.toLowerCase().includes(nm));
      if (!opts.length) return err(`XoverDress needs a rear-guard named "${nm}"`);
      const [k] = await choose(pi, `XoverDress ${card.name}: choose the rear-guard "${nm}"`, opts.map((k) => ({ id: k, label: `${slotName(k)}: ${p.slots[k].card.name}`, card: p.slots[k].card })), 1, 1);
      keys.push(k);
    }
    const [dest] = keys.length > 1 ? await choose(pi, "XoverDress: put it on which of those circles?", keys.map((k) => ({ id: k, label: slotName(k) })), 1, 1) : keys;
    const under = keys.flatMap((k) => [p.slots[k].card, ...(p.slots[k].under || [])]);
    keys.forEach((k) => { if (k !== dest) p.slots[k] = null; });
    await dressOnto(pi, card, dest, under);
  });

  function unlockAt(pi, k) {
    const sl = P(pi).slots[k];
    if (!sl || !sl.locked) return;
    sl.locked = false; sl.rest = false; // turned face up in the stand position (CR 7.31)
    log(`🔓 ${sl.card.name} is unlocked`);
    collect(pi, k, "unlocked");
    collectAll(1 - pi, "oppUnlocked", { subject: sl.card, subjectKey: k });
  }
  // End phase (CR 9.11): the turn player's locked and deleted cards return; Time Leap units swap back
  function endPhaseReturns(pi) {
    const p = P(pi);
    for (const k of unitsOf(pi)) {
      const sl = p.slots[k];
      if (!sl) continue;
      if (sl.locked) unlockAt(pi, k);
      if (sl.deleted) { sl.deleted = false; log(`${sl.card.name} is no longer deleted`); }
      if (sl.timeLeap) {
        const back = p.bind.find((c) => c.uid === sl.timeLeap);
        p.deck.unshift(sl.card); // the leaped unit goes to the bottom of the deck
        if (sl.under && sl.under.length) p.drop.push(...sl.under);
        p.slots[k] = back ? slot(back) : null;
        if (back) p.bind.splice(p.bind.indexOf(back), 1);
        log(`⏱ Time Leap ends: ${back ? back.name + " returns" : "the circle is empty"}`);
      }
    }
  }
  // ---------- steps the game can't do yet ----------
  // No pause and no panel (the user, 2026-11-20: no manual steps): the step is skipped and the log says so.
  // judgeOp() below stays for the test table's own tools.
  async function manualEffect(pi, ctx, text) {
    log(`⚠ ${ctx.card ? ctx.card.name + ": " : ""}not automated yet, skipped (${String(text || "").slice(0, 120)})`);
  }
  const ZONES = ["hand", "deck", "drop", "soul", "damage", "bind", "removed", "orderZone", "automod", "gUp", "gDeck"];
  function judgeOp(op) {
    if (!S || over()) return err("No game");
    const p = P(op.pi);
    if (!p) return err("No such player");
    const findCard = () => {
      for (const z of ZONES) { const i = (p[z] || []).findIndex((c) => c.uid === op.uid); if (i >= 0) return { z, i, card: p[z][i] }; }
      for (const k of unitsOf(op.pi)) if (p.slots[k] && p.slots[k].card.uid === op.uid) return { k, card: p.slots[k].card };
      return null;
    };
    switch (op.op) {
      case "move": {
        const at = findCard();
        if (!at) return err("Card not found");
        if (at.z) p[at.z].splice(at.i, 1);
        else { const sl = p.slots[at.k]; if (at.k === "vc") return err("Ride or stride to change the vanguard"); p.slots[at.k] = null; if (sl.under) p.drop.push(...sl.under); }
        const c = at.card;
        if (op.to === "deckTop") p.deck.push(c);
        else if (op.to === "deckBottom") p.deck.unshift(c);
        else if (op.to === "damageDown") { c.down = true; p.damage.push(c); }
        else if (op.to === "damage") { c.down = false; p.damage.push(c); }
        else if (ZONES.includes(op.to)) p[op.to].push(c);
        else if (rcOf(op.pi).includes(op.to)) { if (p.slots[op.to]) p.drop.push(p.slots[op.to].card); p.slots[op.to] = slot(c); }
        else return err("Unknown destination");
        log(`⚖ ${p.name}: ${c.name} → ${op.to}`);
        break;
      }
      case "power": { const sl = p.slots[op.key]; if (!sl) return err("No unit"); sl.pow += +op.amount || 0; log(`⚖ ${sl.card.name} power ${op.amount > 0 ? "+" : ""}${op.amount}`); break; }
      case "crit": { const sl = p.slots[op.key]; if (!sl) return err("No unit"); sl.crit += +op.amount || 0; log(`⚖ ${sl.card.name} critical ${op.amount > 0 ? "+" : ""}${op.amount}`); break; }
      case "rest": { const sl = p.slots[op.key]; if (!sl) return err("No unit"); sl.rest = !!op.value; log(`⚖ ${sl.card.name} ${sl.rest ? "rests" : "stands"}`); break; }
      case "lock": { const sl = p.slots[op.key]; if (!sl || op.key === "vc") return err("Rear-guards only"); sl.locked = !sl.locked; log(`⚖ ${sl.card.name} ${sl.locked ? "locked" : "unlocked"}`); break; }
      case "flip": { const c = p.damage.find((x) => x.uid === op.uid); if (!c) return err("Not in damage"); c.down = !c.down; log(`⚖ ${c.name} turned face ${c.down ? "down" : "up"}`); break; }
      case "energy": p.energy = Math.max(0, Math.min(10, p.energy + (+op.amount || 0))); log(`⚖ ${p.name} energy ${p.energy}`); break;
      case "shuffle": shuffle(p.deck); log(`⚖ ${p.name} shuffles the deck`); break;
      case "draw": draw(op.pi, 1); log(`⚖ ${p.name} draws 1`); break;
      default: return err("Unknown judge action");
    }
    ruleActions();
    onChange();
    return OK;
  }

  // ---------- test table (index.html?test=<card id>): put a card anywhere and fire its events ----------
  // ops: ride {uid} · call {uid, key} · fire {key, event} · fill {zone, n} (top deck cards → soul/drop/damage/hand/bind, gUp from the G deck)
  const testOp = (op) => run(async () => {
    const pi = op.pi ?? 0, p = P(pi);
    const take = (uid) => {
      for (const z of ZONES) { const i = (p[z] || []).findIndex((c) => c.uid === uid); if (i >= 0) return p[z].splice(i, 1)[0]; }
      return null;
    };
    switch (op.op) {
      case "ride": {
        const card = take(op.uid);
        if (!card) return err("Card not found");
        log(`🧪 test ride`);
        await doRide(pi, card, false, { effect: true, from: "test", stand: true }); // the real ride (Forerunner, gifts, ride abilities)
        break;
      }
      case "call": {
        if (!rcOf(pi).includes(op.key)) return err("Pick a rear-guard circle");
        const card = take(op.uid);
        if (!card) return err("Card not found");
        log(`🧪 test call`);
        await place(pi, card, op.key);
        break;
      }
      case "fire": {
        if (!p.slots[op.key]) return err("No unit on that circle");
        log(`🧪 event “${op.event}” on ${p.slots[op.key].card.name}`);
        collect(pi, op.key, op.event);
        await settle();
        break;
      }
      case "fill": {
        const n = Math.max(1, +op.n || 1);
        for (let i = 0; i < n; i++) {
          if (op.zone === "gUp") { if (!p.gDeck.length) break; p.gUp.push(p.gDeck.pop()); continue; }
          const c = p.deck.pop();
          if (!c) break;
          if (op.zone === "damage") { c.down = false; p.damage.push(c); } else p[op.zone].push(c);
        }
        log(`🧪 ${p.name}: +${n} ${op.zone === "gUp" ? "face-up G card" : op.zone}`);
        break;
      }
      default: return err("Unknown test action");
    }
  });

  // ---------- battle ----------
  const toBattle = () => run(async () => {
    if (S.phase !== "main") return err("Not in main phase");
    S.phase = "battle";
    log("⚔ Battle phase");
    await fireAll(S.active, "battleStart");
    await autoEndBattle();
  });
  function canAttack(key) {
    const s = S.players[S.active].slots[key];
    // the first player can't attack on their first turn (CR 10.3.2)
    return S.phase === "battle" && S.turn > 1 && !S.battle && (frontOf(S.active).includes(key) || (BACK.includes(key) && !!s && restricted(S.active, key, "canAttackBack"))) && !!s && !s.rest && !s.locked
      && !restricted(S.active, key, "cantAttack") && !lordBlocks(S.active, key);
  }
  // Lord: this unit can't attack while you have a unit of another clan / nation
  function lordBlocks(pi, key) {
    const c = P(pi).slots[key].card;
    if (!c.lord) return false;
    const clan = (x) => String(x.clan || x.nation || "").trim().toLowerCase();
    const mine = clan(c);
    return !!mine && unitsOf(pi).some((k) => P(pi).slots[k] && !P(pi).slots[k].locked && clan(P(pi).slots[k].card) && clan(P(pi).slots[k].card) !== mine);
  }
  function boosterFor(pi, key) {
    if (restricted(pi, key, "cantBeBoosted")) return null; // "this unit cannot be boosted"
    const bk = BACK_OF[key], b = bk && P(pi).slots[bk];
    return b && !b.rest && !b.locked && (canBoostIcon(b.card) || restricted(pi, bk, "canBoost")) && !restricted(pi, bk, "cantBoost") ? bk : null;
  }
  const attack = (att, useBoost, tgt) => run(async () => {
    if (!canAttack(att)) return err("That unit can't attack");
    const ai = S.active, di = 1 - ai, p = P(ai);
    if (!frontOf(di).includes(tgt) || !P(di).slots[tgt] || P(di).slots[tgt].locked) return err("Attack an opponent's front row unit");
    if (restricted(di, tgt, "cantBeAttacked")) return err("That unit can't be attacked");
    p.slots[att].rest = true;
    const bk = useBoost ? boosterFor(ai, att) : null;
    if (bk) p.slots[bk].rest = true;
    S.battle = { att, tgt, boostKey: bk, guards: [], perfect: false, shieldBonus: 0 };
    // "when this unit would attack a rear-guard, this unit battles all of your opponent's rear-guards in the same column as that unit"
    if (tgt !== "vc" && contHas(ai, att, "columnBattle")) S.battle.also = rcOf(di).filter((k) => k !== tgt && COL[k] && COL[k] === COL[tgt] && P(di).slots[k] && !P(di).slots[k].locked);
    S.battleNo = (S.battleNo || 0) + 1; // "the Nth battle of that turn"
    if (att === "vc") p.vcAttacks = p.vcAttacks && p.vcAttacks.turn === S.turn ? { turn: S.turn, n: p.vcAttacks.n + 1 } : { turn: S.turn, n: 1 };
    S.reveal = [];
    log(`${p.slots[att].card.name}${bk ? " (boosted)" : ""} attacks ${P(di).slots[tgt].card.name}`);
    collectAll(ai, "attackStep"); // "at the beginning of your attack step" (resolves with the attack's abilities)
    collect(ai, att, "attack");
    if (bk) { collect(ai, bk, "boost"); collect(ai, att, "boosted", { subject: p.slots[bk].card }); }
    collect(di, tgt, "attacked");
    collectAll(di, "allyAttacked", { subject: P(di).slots[tgt].card, tgtKey: tgt }); // "when your (grade 3) vanguard is attacked" (also from hand)
    collectAll(ai, "allyAttacks", { subject: p.slots[att].card, attKey: att });
    collectZones(di, "oppAttacks", { subject: p.slots[att].card });
    await beat("attack"); // the screen shows the attacker, the target and the powers
    await settle();
    if (!S.battle) return;
    if (!P(ai).slots[att] || !P(di).slots[tgt]) { log("A unit left the field; the battle ends"); await endBattle(); return; }
    // guard step begins (CR 10.4.3)
    await fireAll(di, "guardStart", { subject: p.slots[att].card });
    if (!S.battle) return;
    S.controller = di;
  });
  function attackPower() {
    const b = S.battle;
    return power(S.active, b.att) + (b.boostKey && P(S.active).slots[b.boostKey] ? power(S.active, b.boostKey) : 0);
  }
  function defensePower() {
    const b = S.battle;
    return power(1 - S.active, b.tgt) + b.guards.reduce((n, c) => n + (c.shield || 0), 0) + b.shieldBonus;
  }
  const guard = (uid) => run(async () => {
    const b = S.battle, di = 1 - S.active, d = P(di);
    if (!b) return err("No attack to guard");
    const card = d.hand.find((c) => c.uid === uid);
    if (!card) return err("Card not in hand");
    if (card.type === "order" && !card.gcShield) return err("Orders can't guard. Blitz orders use the Play button");
    if (card.gcShield) { card.shield = +card.gcShield; card.grade = 0; } // it becomes a Grade 0 guardian with that shield
    if (ruleOn(di, "cantGuard", card)) return err(`${card.name} can't be called to the guardian circle now`);
    d.hand.splice(d.hand.indexOf(card), 1);
    b.guards.push(card);
    b.handGuards = (b.handGuards || 0) + 1;
    await fire(di, null, "placedGC", { card, zone: "GC" });
    // Built-in sentinel only when the card doesn't already describe its own guard ability
    const ownGuardAbility = (card.abilities || []).some((a) => a.kind === "AUTO" && a.when === "placedGC");
    if (card.sentinel && !ownGuardAbility) {
      if (!d.hand.length) { log("No card to discard; sentinel has no effect"); return; }
      const [x] = await chooseCards(di, `${card.name}: discard 1 card to make the attacked unit impossible to hit`, d.hand, 1, 1);
      d.hand.splice(d.hand.indexOf(x), 1);
      d.drop.push(x);
      b.perfect = true;
      log("🛡 Perfect guard!");
    }
  });
  const intercept = (key) => run(async () => {
    const b = S.battle, di = 1 - S.active, d = P(di), s = d.slots[key];
    if (!b) return err("No attack");
    if (!s || !(["fl", "fr"].includes(key) || (rcOf(di).includes(key) && restricted(di, key, "canInterceptBack")))) return err("Only front row rear-guards can intercept");
    if (s.locked) return err("A locked card can't intercept");
    if (!canInterceptIcon(s.card) && !restricted(di, key, "canIntercept")) return err("This unit has no Intercept skill");
    if (key === b.tgt) return err("The attacked unit can't intercept");
    if (restricted(di, key, "cantIntercept") || ruleOn(di, "cantIntercept")) return err("This unit can't intercept now");
    b.guards.push(s.card);
    (b.intercepted = b.intercepted || []).push(s.card.uid); // display: "INTERCEPT" tag on the guardian circle
    const pm = d.marks[key];
    if (pm && pm.protectII) { b.shieldBonus += 10000 * pm.protectII; log(`Protect II: Shield +${(10000 * pm.protectII).toLocaleString()}`); }
    d.slots[key] = null;
    log(`${s.card.name} intercepts`);
    collect(di, null, "intercepts", { card: s.card, zone: "RC", subject: s.card });
    await settle();
  });
  const confirmGuard = () => run(async () => {
    const b = S.battle;
    if (!b) return err("No attack");
    const ai = S.active, di = 1 - ai, p = P(ai), d = P(di);
    if (b.handGuards === 1 && ruleOn(di, "mustGuard2")) return err("You must call two or more cards from your hand to guard (or none)");
    if (b.handGuards > 0 && b.handGuards < 3 && ruleOn(di, "mustGuard3")) return err("You must call three or more cards from your hand to guard (or none)");
    S.controller = ai;
    await beat("guardTotal"); // ATTACK vs DEFENSE, before any check
    if (b.att === "vc" || (p.rgDriveTurn === S.turn && p.slots[b.att])) {
      const n = b.att === "vc" ? driveOf(p.slots.vc.card) + p.driveBonus : driveOf(p.slots[b.att].card);
      for (let i = 0; i < n && !over(); i++) {
        if (!p.deck.length) { lose(ai, "deck is empty"); ruleActions(); return; }
        const c = p.deck.pop();
        S.reveal.push({ type: "Drive", card: c, pi: ai });
        S.checking = { pi: ai, card: c, type: "Drive", n: i + 1, of: n, stage: "shown", trig: null }; // the card in the trigger check zone
        log(`Drive check: ${c.name}`);
        await beat("checkShow");
        collectAll(ai, "driveReveal", { subject: c });
        collect(ai, null, "revealedDrive", { card: c, zone: "deck", subject: c });
        await trigger(ai, c, "drive");
        if (S.checking && S.checking.trig) { S.checking.stage = "trigger"; await beat("checkTrigger"); }
        if (c.trigger === "over") { p.removed.push(c); log(`${c.name} is removed from the game`); } else p.hand.push(c);
        S.checking = null;
        await beat("checkMove");
      }
    }
    if (over()) return;
    const atk = attackPower(), def = defensePower();
    const hit = !b.perfect && atk >= def;
    b.hit = hit; S.lastHit = { turn: S.turn, battle: S.battleNo || 0, hit }; // "if the attack did not hit during that battle"
    log(`${atk.toLocaleString()} vs ${def.toLocaleString()} → ${hit ? "HIT!" : "guarded"}`);
    b.alsoHit = (b.also || []).filter((k) => d.slots[k] && atk >= power(di, k)).map((k) => ({ key: k, uid: d.slots[k].card.uid })); // the other units in that column (no guard on them)
    for (const x of b.alsoHit) log(`${atk.toLocaleString()} vs ${power(di, x.key).toLocaleString()} (${d.slots[x.key].card.name}) → HIT!`);
    await beat("result");
    if (hit) {
      if (b.tgt === "vc") {
        await dealDamage(di, crit(ai, b.att));
      } else b.hitUid = d.slots[b.tgt].card.uid;
      if (!over()) {
        collect(ai, b.att, "attackHit");
        if (b.boostKey && P(ai).slots[b.boostKey]) collect(ai, b.boostKey, "boostHit"); // "when the attack this unit boosted hits"
        collect(ai, b.att, "hitOrBoost"); // "when its attack or the attack it boosted hits"
        if (b.boostKey && P(ai).slots[b.boostKey]) collect(ai, b.boostKey, "hitOrBoost");
        collectAll(ai, "allyHit", { subject: P(ai).slots[b.att] && P(ai).slots[b.att].card }); // "when your vanguard's attack hits"
        await settle();
      }
    } else if (!over() && P(ai).slots[b.att]) {
      if (contHas(ai, b.att, "hitsAnyway")) { collect(ai, b.att, "attackHit"); log(`${P(ai).slots[b.att].card.name}'s "when attack hits" abilities activate anyway`); }
      await fire(ai, b.att, "attackNoHit");
    }
    await endBattle();
    await autoEndBattle();
  });
  // N damage checks for player di (from an attack, or "deal one damage" by an effect)
  async function dealDamage(di, n) {
    const d = P(di);
    for (let i = 0; i < n && !over(); i++) {
      if (!d.deck.length) { lose(di, "deck is empty"); ruleActions(); break; }
      const c = d.deck.pop();
      S.reveal.push({ type: "Damage", card: c, pi: di });
      S.checking = { pi: di, card: c, type: "Damage", n: i + 1, of: n, stage: "shown", trig: null };
      log(`Damage check: ${c.name}`);
      await beat("checkShow");
      collectAll(di, "damageReveal", { subject: c });
      collect(di, null, "revealedDamage", { card: c, zone: "deck", subject: c });
      await trigger(di, c, "damage");
      if (S.checking && S.checking.trig) { S.checking.stage = "trigger"; await beat("checkTrigger"); }
      S.checking = null;
      if (c.trigger === "over") { d.removed.push(c); log(`${c.name} is removed from the game`); } else { d.damage.push(c); S.dmgTurn = S.turn; collectAll(di, "toDamage", { subject: c }); }
      await beat("checkMove");
      if (d.damage.length >= (d.maxDamage || 6)) await beat("finish"); // the last damage: hold a moment before the game ends
      ruleActions(); // 6 damage is a rule action, checked after each damage check
    }
  }
  async function endBattle() {
    const b = S.battle;
    if (!b) return;
    const ai = S.active;
    const d = P(1 - ai);
    b.guards.filter((c) => c.type === "g").forEach((g) => toGZone(d, g));
    for (const c of b.guards.filter((x) => x.type !== "g")) { // "if this card would be put into the drop from (GC), … instead"
      const to = c.protect ? null : await replaceFor(1 - ai, c, ["wouldLeaveGC"], { key: null, zone: "GC", card: c });
      if (to && to !== "stay") { await putCard(1 - ai, c, to, 1 - ai); log(`↺ ${c.name} ${PLACE_NAME[to] || "goes to " + to} instead of the drop`); }
      else { d.drop.push(c); if (!c.protect) collect(1 - ai, null, "leftGC", { card: c, zone: "GC", subject: c }); }
    }
    b.guards = [];
    if (b.hitUid && d.slots[b.tgt] && d.slots[b.tgt].card.uid === b.hitUid) { const hc = d.slots[b.tgt].card; if (await retireUnit(1 - ai, b.tgt, ai)) log(`${hc.name} is retired`); }
    for (const x of b.alsoHit || []) if (d.slots[x.key] && d.slots[x.key].card.uid === x.uid) { const hc = d.slots[x.key].card; if (await retireUnit(1 - ai, x.key, ai)) log(`${hc.name} is retired`); }
    if (!over() && b.att === "vc" && P(ai).slots.vc) collectAll(ai, "vcBattleEnd", { subject: P(ai).slots.vc.card }); // "at the end of the battle your vanguard attacked"
    if (!over()) await fire(ai, b.att, "battleEnd");
    S.players.forEach((pl) => Object.values(pl.slots).forEach((s) => s && (s.powB = 0, s.critB = 0)));
    expire(true);
    await runLater("battle");
    S.battle = null;
    S.controller = ai;
  }

  const endTurn = () => run(() => doEndTurn());
  async function doEndTurn() {
    if (S.battle) return err("Finish the battle first");
    if (S.phase === "mulligan") return err("Still in mulligan");
    await runLater("turn");
    returnGUnits();
    endPhaseReturns(S.active);
    // Music set orders go to the drop at the end of the turn
    S.players.forEach((pl) => { const music = (pl.orderZone || []).filter((c) => c.music); if (music.length) { pl.orderZone = pl.orderZone.filter((c) => !c.music); pl.drop.push(...music); music.forEach((c) => collect(S.players.indexOf(pl), null, "ozToDrop", { card: c, zone: "drop", subject: c })); } });
    collectAll(S.active, "endTurn");
    collectAll(1 - S.active, "oppTurnEnd");
    collectAll(S.active, "eachTurnEnd"); collectAll(1 - S.active, "eachTurnEnd");
    await settle();
    if (over()) return;
    P(S.active).personaFront = false;
    S.players.forEach((pl) => Object.values(pl.slots).forEach((s) => s && Object.assign(s, { pow: 0, crit: 0, powB: 0, critB: 0 })));
    expire(false);
    S.active = 1 - S.active;
    S.controller = S.active;
    S.turn++;
    await startTurn(false);
  }
  // "no unit can attack": the battle phase ends by itself (Dear Days 2 flow)
  async function autoEndBattle() {
    if (!FLOW.autoEnd || over() || S.phase !== "battle" || S.battle || S.pending || anyAttacker()) return;
    log("No unit can attack: the battle phase ends");
    await doEndTurn();
  }

  // ---------- online sync ----------
  // Plain JSON copy of the state. With a seat, hides what that player may not see:
  // the opponent's hand and ride deck, both decks' order, and the opponent's choice options.
  // Card images are left out (sent once at game start) to keep messages small.
  function snapshot(seat = null) {
    const s = JSON.parse(JSON.stringify({ ...S, used: [...S.used], usedGame: [...S.usedGame] }, (k, v) => (k === "image" || (seat !== null && k === "sleeve") ? undefined : v))); // sleeves go to the guest once, at the start (net.js)
    if (seat === null) return s;
    let fake = 0;
    const hide = (cards) => cards.map(() => ({ uid: -(++fake), name: "?", hidden: true, type: "unit", grade: 0, power: 0 }));
    s.players.forEach((p, i) => {
      p.deck = hide(p.deck);
      if (i !== seat) {
        p.hand = hide(p.hand); p.ride = hide(p.ride); p.gDeck = hide(p.gDeck || []);
        Object.values(p.slots).forEach((sl) => { if (sl && sl.locked) sl.card = hide([sl.card])[0]; });
      }
    });
    if (s.pending && s.pending.player !== seat) s.pending.options = [];
    return s;
  }
  // Show a received snapshot (guest side). Pure helpers (power, actList…) then work on it.
  function load(state) {
    S = { ...state, used: new Set(state.used), usedGame: new Set(state.usedGame) };
    resume = null;
    onChange();
  }

  return {
    FRONT, RC, UNITS, BACK_OF, frontOf, rcOf, unitsOf,
    newGame, state: () => S, setOnChange: (f) => (onChange = f), setPace: (f) => (pace = f), snapshot, load, checkTiming,
    power, crit, faceUp, nextRide, rideFree: (pi) => P(pi).freeRideTurn === S.turn, rideAlt: (pi) => (rideAltSB(pi) && P(pi).soul.length >= rideAltSB(pi) ? rideAltSB(pi) : 0), boosterFor, canAttack, actList, attackPower, defensePower,
    setFlow, answer, mulligan, concede, finalTurn, rideFromDeck, rideFromHand, skipRide, call, move, activate, playOrder,
    toBattle, attack, guard, intercept, confirmGuard, endTurn, energyDraw, judgeOp, testOp, zoneActs, activateZone, overDress, xoverDress, dressTargets, orderZoneActs, activateOrderZone, stride, skipStride, gGuard, canStride, canGGuard, gFaceUp,
    driveOf, canBoostIcon, canInterceptIcon, trigPower, giftPower, worldOf,
  };
})();
