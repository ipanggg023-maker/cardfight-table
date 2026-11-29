# Dear Days 2: a closer look at the fight (play notes, 2026-11-29)

Observed by playing a CPU fight (Standard, Hard) with keyboard and mouse. Only behaviour and layout are noted; no art, text,
sounds or screens were copied. Vanguard Table keeps its own look. Earlier notes: `dd2-battle-flow.md`, `dd2-menus.md`.

## Before the fight
- Fight menu: World Fight (online), CPU Fight, **Fighter Log** (your match history).
- CPU Fight setup is one screen: a grid of opponent tiles (portrait + nation flag) on the left; on the right a Player slot
  ("Choose a deck" → the deck list, only decks of the chosen format, illegal ones greyed with a red ⊘), a big FIGHT button,
  an Opponent slot (portrait, deck, difficulty Hard / Very Hard). Format switch top right.
- **VS screen**: both fighters' portraits split by a diagonal line, a big "VS", names and deck boxes. Then the table.
- Rock-paper-scissors: a hexagon panel over the table, opponent's three hands on top, yours below (big coloured tiles).
  The winner picks between two big plates "1st" / "2nd".
- Starting vanguards lie face down until both mulligans are done, then flip.

## The table
- Seen in perspective (a camera looking across the table); every zone has a printed label with its count
  (DROP ZONE 2, DAMAGE 1, ORDER 0, DECK 41, RIDE DECK 2, TRIGGER CHECK ZONE). Energy shows as small orange orbs.
- Player plates: a round portrait in the corner and a slim bar "DAMAGE 1/6 · deck 41 · hand 5". The opponent's hand
  shows as a row of card backs along the top edge during your attacks.
- **Stats outside the card**: above each unit "★1 ⚔12000" in big gold digits (critical, sword, power), the grade in a
  badge at its side, the vanguard's soul count in a small red bubble. A hovered hand card shows its power / shield under it.
- The hand: large on the lower right when you need it; after you act it shrinks to a thin strip along the bottom.
- **Key hints** bottom right for the current step: Z Select, X Cancel / End the Phase, V Confirm / Ride / No Boost /
  No Guard, C Detail, S Soul, B menu. The whole fight can be played from the keyboard.

## Turn steps
- An "INFORMATION" strip across the top says what to do ("Select the cost.", "Select a circle to call to.",
  "Select an attack target.", "Select cards to use for guarding.", "Select a unit to gain power."); a counter at its right
  end when a number is needed ("Remain: 1 cards").
- Playable hand cards carry a small marker above them; picking one slides out an action tab beside it ("Call").
  Calling: the hand drops away, every circle you can use gets the same marker, the card hovers over the circle in a gold
  frame; placed → a gold light burst on the circle, then the circle glows green for a moment.
- Ability prompts show only that ability's printed line (green AUTO tag, inline icons) next to the card picture.
- A card the opponent reveals is shown to you and waits for you to acknowledge it.
- Phase banner: "Ride Phase" big italic, "OPPONENT'S TURN" under it, on red streaks. Battle phase shows "Number of Battles".
- Skill: the card's character art in a round crop in its owner's corner with "SKILL".

## Attacking
- Attacker → booster ("No Boost") → target. On the target step the camera tilts toward the opponent, gold chevrons run
  from the booster and from the attacker to the target.
- A **battle panel on the right edge**: the defender's power with a shield icon on top, the attacker's with a sword below,
  drive and critical under it. When the boost lands, "+4000" pops above the attacker and its own power counts up on the
  unit (8000 → 12000).
- Drive / damage check: the camera swoops low onto the trigger check zone, "DRIVE CHECK" letters type out then snap
  together on gold-edged diagonal bands, the card flips in the zone, the camera pulls back, the card goes to hand.

## Guarding
- Battle panel: the attacker on top, you below; blue chevrons from the attacker to your unit.
- Pick guardians (the marker over a picked card turns red), Confirm; a big blue shield emblem flashes over the guardian
  circle as each guardian lands; you may add more guardians.
- **"Take the attack?"** — when your guard does not cover the attack, it asks before going on.

## In-fight menu (B)
- **Trigger information**: for you and the opponent, each trigger type seen so far out of the deck's total
  (Critical 1/8, Draw 0/0, Front 0/3, Heal 1/4, Over 1/1, sentinels 1/4; the opponent's totals are "?").
- Toggles: cut-ins, visual effects (attack effects), character voice, vibration, confirmation windows; Concede.
- "Final Turn": declare that this turn will finish the fight (a big call-out).

## Worth building (most useful first)
1. Stats outside the card: "★1 ⚔12000" gold over each unit, a +power pop when it changes.
2. In-fight menu: trigger counts for both players; toggles (cutscenes, effects, confirmations, sound); Concede; Final Turn.
3. "Take the attack?" when the guard does not cover (off with the confirmations toggle).
4. Keyboard play with a key-hint bar (Z / X / V / C / B / S).
5. A VS screen before the fight (names, colours, key cards).
6. Call effect: a light burst and a ring on the circle.
7. Markers above hand cards you can play now.
8. Fighter Log for players (their matches), a CPU-fight setup screen of tiles.

Built 2026-11-29: 1–7, and the camera swoop onto the trigger zone for checks. Not yet: 8.
