// SPDX-License-Identifier: Apache-2.0
import type { Command } from "@permitzip/bim-kernel";

/**
 * S-549: metal decks and the slabs over them. One roof modeled twice, one slab on metal deck, and a slab apart.
 *
 * Three bays, each a deck and a slab. In bay A the slab takes up the deck's own space, and the model check names the two. In bay B the slab lies on the deck and is stated to be a composite slab. In bay C
 * the slab stands a foot above, which only the plan shows as an overlap. Each bay is cut in section. Synthetic, far
 * outside the campus, in its own group shown only on S-549.
 */

const FT = 304.8;
const IN = 25.4;
const TOP = Math.round(12 * FT);
const X0 = 1_020_000;
const Y0 = 1_060_000;
const at = (x: number, y: number) => ({ x: X0 + x * FT, y: Y0 + y * FT });

export const DECK_OVER_SLAB_GROUP = "group-s549-deck-over-slab";
export const DECK_OVER_SLAB_SHEET = "sheet-s549";
export const DECK_OVER_SLAB_VIEWS = { plan: "view-s549-plan", A: "view-s549-a", B: "view-s549-b", C: "view-s549-c" } as const;
/** Each bay's deck is `s549-deck-A` and its slab `s549-slab-A`. The slab's top is above the deck's by `topIn`. */
const BAYS = [
  { bay: "A", x: 0, topIn: 1, thickIn: 4, title: "Bay A: one roof modeled twice" },
  { bay: "B", x: 26, topIn: 3.5, thickIn: 3.5, title: "Bay B: slab on metal deck" },
  { bay: "C", x: 52, topIn: 16, thickIn: 4, title: "Bay C: a slab apart" },
] as const;

export function showcaseDeckOverSlab(): readonly Command[] {
  const ids: string[] = [];
  const members: Command[] = [];
  const views: Command[] = [];
  const show = { [DECK_OVER_SLAB_GROUP]: "show" as const };
  for (const [i, { bay, x, topIn, thickIn, title }] of BAYS.entries()) {
    const outline = [at(x, 0), at(x + 20, 0), at(x + 20, 16), at(x, 16)];
    ids.push(`s549-deck-${bay}`, `s549-slab-${bay}`);
    members.push(
      { type: "create_element", elementId: `s549-deck-${bay}`, levelId: "L2", kind: "slab", classId: "struct.metal_deck", placement: { kind: "area", outline, spanDirectionDeg: 0 }, size: { thicknessMm: 1.5 * IN }, values: { mark: `DECK ${bay}`, "struct.deck_profile": "1.5B", "struct.deck_gauge": "22", ...(bay === "B" ? { "struct.deck_slabs": JSON.stringify({ "s549-slab-B": "composite" }) } : {}) } },
      { type: "create_element", elementId: `s549-slab-${bay}`, levelId: "L2", kind: "slab", material: "concrete", placement: { kind: "area", outline }, baseOffsetMm: topIn * IN, size: { thicknessMm: thickIn * IN }, values: { mark: `SLAB ${bay}` } },
    );
    const viewId = DECK_OVER_SLAB_VIEWS[bay];
    views.push(
      { type: "create_view", viewId, name: title, viewType: "section", crop: { min: { x: 0, y: TOP - 1.25 * FT }, max: { x: 5 * FT, y: TOP + 1.75 * FT } }, props: { scale: 16, discipline: "structure", groupDisplay: show, section: { start: at(x + 7.5, 8), end: at(x + 12.5, 8), depthMm: 0.5 * FT, direction: 1, showInDisciplines: ["documentation"] } } },
      { type: "place_viewport", viewportId: `vp-s549-${bay.toLowerCase()}`, sheetId: DECK_OVER_SLAB_SHEET, viewId, center: { x: 110 + i * 165, y: 360 } },
    );
  }
  return [
    ...members,
    { type: "create_group", groupId: DECK_OVER_SLAB_GROUP, name: "S-549 Decks and slabs", description: "Metal decks and the slabs over them, shown only on S-549.", defaultVisibility: "hide" },
    { type: "assign_elements_to_group", ids, groupId: DECK_OVER_SLAB_GROUP },
    { type: "create_view", viewId: DECK_OVER_SLAB_VIEWS.plan, name: "Decks and slabs plan", viewType: "floor_plan", crop: { min: at(-4, -4), max: at(76, 20) }, props: { level: "Level 2", scale: 64, discipline: "structure", groupDisplay: show } },
    { type: "create_sheet", sheetId: DECK_OVER_SLAB_SHEET, number: "S-549", name: "METAL DECK OVER A SLAB", discipline: "structure", group: "Structural", sortOrder: 549 },
    { type: "place_viewport", viewportId: "vp-s549-plan", sheetId: DECK_OVER_SLAB_SHEET, viewId: DECK_OVER_SLAB_VIEWS.plan, center: { x: 275, y: 150 } },
    ...views,
    {
      type: "create_text_note", itemId: "note-s549-basis", ownerId: DECK_OVER_SLAB_SHEET, at: { x: 560, y: 440 }, width: 180, textSize: 2.3,
      paragraphs: [
        { runs: [{ text: "DECKS AND SLABS OVER ONE ANOTHER", bold: true }] },
        { runs: [{ text: "1. BAY A: THE SLAB TAKES UP THE DECK'S SPACE. THE MODEL CHECK NAMES BOTH, HOW DEEP AND OVER HOW MUCH PLAN." }] },
        { runs: [{ text: "2. BAY B: THE SLAB LIES ON THE DECK AND IS STATED TO BE COMPOSITE. NO FINDING. WITHOUT THE STATEMENT THE CHECK SAYS THE MODEL LEAVES IT OPEN." }] },
        { runs: [{ text: "3. BAY C: THE SLAB IS 1 FT ABOVE. ONLY THE PLAN OVERLAPS. NO FINDING." }] },
        { runs: [{ text: "4. NOTHING IS DELETED, AND NO COMPOSITE STRENGTH IS WORKED OUT. VALUES ARE SYNTHETIC." }] },
      ],
    },
  ];
}
