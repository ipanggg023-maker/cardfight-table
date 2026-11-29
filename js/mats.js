// The game table (v6, 2026-11-19): no playmat picture. One player's half is a box of aspect 1150 : 415, laid out from the
// user's sketch: Order / Damage on the left, the six circles in a framed field, Trigger check + Energy generator on top right,
// Deck / Drop and Ride deck / G zone on the right. The opponent's half uses the same numbers mirrored (100 − x, 100 − y),
// so the field sits at the centre of the box and the two fields line up across the guardian circle.
// slots = circle centres [x, y]; boxes = [left, top, right, bottom], all in % of the half-table box.
const MAT_LAYOUT = {
  // v14 (2026-11-29): every card zone is exactly one card (width 11.33% of the mat = --ch × 0.73, height 43% = --ch),
  // on the same two rows as the circles; the damage zone holds full cards sideways (width = card height), overlapping.
  slots: { fl: [36, 25.5], vc: [50, 25.5], fr: [64, 25.5], bl: [36, 72.5], bc: [50, 72.5], br: [64, 72.5] },
  field: [28.35, 1.2, 71.65, 97.5],      // the frame around the six circles
  damage: [0.37, 4, 15.89, 96],         // DAMAGE ZONE: six sideways cards stacked down the box
  dmgSlots: [0, 1, 2, 3, 4, 5].map((i) => [i * 13.18, i * 13.18 + 34.1]), // [top, bottom] in % of the damage box; each card goes over the one before
  order: [16.78, 4, 28.11, 47],         // ORDER ZONE (set orders, Songs face down)
  crest: [16.78, 51, 28.11, 94],        // crest zone: Energy Generator + energy
  trigger: [72.55, 4, 83.88, 47],       // TRIGGER CHECK ZONE (the card being checked)
  drop: [72.55, 51, 83.88, 94],         // DROP ZONE
  ride: [84.6, 4, 95.93, 47],           // RIDE DECK
  gzone: [84.6, 4, 95.93, 47],          // G ZONE (Stride) shares the ride deck's place (formats with a G zone have no ride deck)
  deck: [84.6, 51, 95.93, 94],          // DECK
  plate: [0, 0, 10, 10],                // the player plate lives in the screen corner (position fixed); this box is unused
};
