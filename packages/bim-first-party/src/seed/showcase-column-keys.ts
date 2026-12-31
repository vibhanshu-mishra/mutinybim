// SPDX-License-Identifier: Apache-2.0
import type { Command, Vec2 } from "@permitzip/bim-kernel";

/**
 * S-548: every column is labelled the same way, by its size on a leader, whatever it is made of. Three plans of columns
 * already in the model: concrete, wide-flange with special base plates, and a tube. Each carries a mark in its record,
 * and none prints. The words come from the model; nothing on the plans is typed.
 */
const SHEET = "sheet-s548-column-keys";
export const COLUMN_KEYS_SHOWCASE_SHEET = SHEET;

const M = 1_000;
export const COLUMN_KEYS_SHOWCASE_PLANS = [
  { key: "concrete", name: "Concrete columns", group: "group-s601-precast-bay", min: { x: 405 * M, y: 397.5 * M }, max: { x: 412.5 * M, y: 415.5 * M }, scale: 144, center: { x: 49, y: 132 } },
  { key: "wide-flange", name: "Wide-flange columns", group: "group-s509-annotation", min: { x: 325500, y: 452561 }, max: { x: 342801, y: 466582 }, scale: 128, center: { x: 177, y: 130 } },
  { key: "hss", name: "HSS column", group: "group-s529-pad-design", min: { x: 668.7 * M, y: 417 * M }, max: { x: 675.2 * M, y: 423 * M }, scale: 96, center: { x: 290, y: 130 } },
] as const satisfies ReadonlyArray<{ key: string; name: string; group: string; min: Vec2; max: Vec2; scale: number; center: Vec2 }>;

export const columnKeysShowcaseView = (key: (typeof COLUMN_KEYS_SHOWCASE_PLANS)[number]["key"]) => `view-s548-${key}`;

export function showcaseColumnKeysSheet(): Command[] {
  return [
    ...COLUMN_KEYS_SHOWCASE_PLANS.map((p): Command => ({
      type: "create_view", viewId: columnKeysShowcaseView(p.key), name: p.name, viewType: "floor_plan", crop: { min: { ...p.min }, max: { ...p.max } },
      props: { level: "Level 1", scale: p.scale, discipline: "structure", hiddenCategories: ["grids", "doors_windows", "rooms", "space_labels", "part_marks", "equipment"], groupDisplay: { [p.group]: "show" as const } },
    })),
    { type: "create_sheet", sheetId: SHEET, number: "S-548", name: "COLUMN SIZE KEYS", discipline: "structure", group: "Structural", sortOrder: 548, titleBlock: "ansi_b_mutinybim" },
    {
      type: "create_text_note", itemId: "note-s548-column-keys", ownerId: SHEET, at: { x: 19, y: 19 }, width: 318, textSize: 2.4,
      paragraphs: [
        { runs: [{ text: "SHOWCASE: A COLUMN IS NAMED BY ITS SIZE", bold: true }] },
        { runs: [{ text: "Concrete, wide-flange and HSS columns carry the same key: a leader with the size on it. A steel column with a special base plate has the plate's mark under the size, then any grade note typed for it. A column's own mark never prints, even from a tag placed on it. Where keys crowd, the leader turns and its words still read left to right." }] },
        { runs: [{ text: "Script: building.annotateColumn(ctx, column, { basePlate: \"BP1\", gradeNote: \"65 KSI\" }). See the column-size-keys example." }] },
      ],
    },
    ...COLUMN_KEYS_SHOWCASE_PLANS.map((p): Command => ({ type: "place_viewport", viewportId: `vp-s548-${p.key}`, sheetId: SHEET, viewId: columnKeysShowcaseView(p.key), center: { ...p.center }, scale: p.scale, northArrowOffsetMm: { x: -4, y: 0 } })),
  ];
}
