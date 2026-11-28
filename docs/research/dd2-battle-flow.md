# Dear Days 2: how a fight flows (play notes, 2026-11-28)

Observed by playing a CPU fight (Standard, Hard) with the user's own deck. Only behaviour is noted here: no art, text,
sounds or screens were copied. Vanguard Table keeps its own look; these notes are for matching how a fight *feels*.

## What DD2 does, moment by moment

| Moment | DD2 | Vanguard Table today |
|---|---|---|
| Who goes first | Rock-paper-scissors in the middle of the table; the winner picks 1st or 2nd | Random |
| Start | Big title splash, then both starting vanguards flip face up | FIGHT! scene, then both vanguards flip up (2026-11-29) |
| Mulligan | Hand laid out large across the bottom; pick cards (marked), Confirm | Hand laid out large over a dimmed table (2026-11-29) |
| Turn start | "YOUR TURN / Stand & Draw" across the middle, one moment for both | Turn banner "Your turn n · Stand & Draw" (same idea) |
| Each phase | Its own banner across the middle (~1.5 s): Ride / Main / Battle / End, "YOUR TURN" or "OPPONENT'S TURN" | Only the turn gets a banner; phases change on the rail |
| Ride | Tray at the bottom: Ride deck / Hand tabs, plus a **grade counter** (how many cards of each grade 0–4 you hold); pay the cost from the hand fanned out large ("Select the cost", counter "n cards") | Dock button "Ride X", then pick the discard in the hand |
| Ending a phase | Asks "End the Main Phase? No / Yes" | Ends at once |
| AUTO abilities | Every triggered ability waits for one press ("Select the ability to resolve"), with its text shown, even when there is only one; then a SKILL strip with the card art (~2.5 s) | Mandatory ones resolve by themselves; "you may" ones ask yes/no in the question bar; SKILL strip (same) |
| Call | Pick the hand card → it offers "Call" → circles are marked, the card hovers over the circle under the cursor → green ring when placed | Same (marked circles + preview) |
| Attack | Three steps: pick the attacker → **pick the booster or "No Boost"** → pick the target. The view tilts toward the opponent; the battle box previews ATTACK vs DEFENSE before you confirm | Pick attacker → booster / No Boost → target; the unit under the pointer previews ATTACK vs DEFENSE (2026-11-29) |
| Attack shown | Attacker rests, a column of chevrons runs to the target, booster gets an up-arrow, power **counts up** in big digits | Lunge + a column of chevrons (gold from the booster) + count-up (2026-11-29) |
| Guard | Hand fanned large ("Select cards to use for guarding"); picking a card shows the **new total at once** before confirming; you can add more guardians in rounds; "No Guard" button | Guard from the hand; total shown in the DEFENSE box |
| Drive check | The camera zooms into the trigger check zone (tilted close-up, DRIVE CHECK banners), the card flips there (~2 s), then the camera returns and the card goes to hand | The card is shown large in the middle with a diagonal DRIVE CHECK banner (same idea) |
| Result | Wide shot of the table; a burst at the guardian circle when guarded | HIT! / GUARD bursts |
| No more attackers | Battle phase **ends by itself**, "End Phase" banner, next turn | You press End turn |
| Player info | Corner plates: Damage x/6, deck, hand, soul | Same |
| CPU levels | Hard, Very Hard | Easy, Normal |

## Differences worth building (most noticeable first)
1. A banner for **every phase** (Ride / Main / Battle / End), for both players.
2. **Battle phase ends by itself** when none of your units can attack.
3. **Booster as its own step** ("Boost with … / No Boost") instead of a toggle.
4. **Guard total preview**: picking a guardian shows the new total before confirming; add guardians in rounds.
5. **Rock-paper-scissors** for the first player, winner picks 1st or 2nd.
6. **Grade counter** in the ride step (how many cards of each grade are in your hand).
7. A **Very Hard** bot level (or rename Normal → Hard).
8. Every AUTO waits for one press with its text shown (DD2), versus ours resolving mandatory ones by themselves.
9. "End the phase?" confirmation.

Items 8 and 9 and DD2's ride tray are boxes over the table, which the user asked not to have (2026-11-19 / 2026-11-28).
