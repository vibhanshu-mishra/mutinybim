// SPDX-License-Identifier: Apache-2.0
import { VIEW_CATEGORIES, type Command, type ModelState, type Vec2 } from "@permitzip/bim-kernel";
import { FOUNDATION_ANCHORS_GROUP, FOUNDATION_ANCHORS_IDS } from "./showcase-foundation-anchors";

/**
 * S-546 (#445): a column tag set to show the mark and the size. Steel
 * columns tagged with the built-in "Column mark and size" style beside one left to the plan, which prints its size
 * alone; and concrete columns tagged with it on lines of their own. The mark is the grid intersection the column stands on, never typed.
 */
const SHEET = "sheet-s546-column-tags";
const STYLE = "ts-s546-column";
export const COLUMN_TAG_SHOWCASE_SHEET = SHEET;
export const COLUMN_TAG_SHOWCASE_STYLE = STYLE;

const M = 1_000;
/** The footings, and the members and line right of the five tagged columns. */
const HIDDEN = [...["1a", "1b", "1c", "2a", "2b", "2c", "2s", "25b"].map((k) => `ftg-${k}`), "col-l1-1", "col-l1-2s", "grid-3", ...FOUNDATION_ANCHORS_IDS.footings];
/** The columns, their tags and the grid they are named from are the point: the rest stays off. */
const HIDE = VIEW_CATEGORIES.filter((c) => c !== "structure" && c !== "grids" && c !== "tags" && c !== "explicit_tags");
/** Each plan: the columns tagged the crop round them and where it sits on the sheet. */
export const COLUMN_TAG_SHOWCASE_PLANS = [
  { key: "steel", name: "Steel: asked on five, 2/B left alone", ids: ["1a", "1b", "1c", "2a", "2c"].map((k) => `col-l1-${k}`), min: { x: -1.7 * M, y: -1.6 * M }, max: { x: 8.4 * M, y: 10.3 * M }, center: { x: 85, y: 140 } },
  { key: "concrete", name: "Concrete: asked on every one", ids: ["x-c2", "x-c3", "x-c4"], min: { x: 395.8 * M, y: 427.9 * M }, max: { x: 407.4 * M, y: 439.8 * M }, center: { x: 266, y: 140 } },
] as const satisfies ReadonlyArray<{ key: string; name: string; ids: readonly string[]; min: Vec2; max: Vec2; center: Vec2 }>;
const SCALE = 96;

/** Sheet S-546. Run after the members it tags. */
export function showcaseColumnTagSizeSheet(model: ModelState): Command[] {
  const at = (id: string): Vec2 => {
    const el = model.elements[id];
    if (el?.kind !== "column") throw new Error(`S-546 tags column ${id}, which isn't in the model`);
    return el.position;
  };
  return [
    { type: "create_tag_style", styleId: STYLE, name: "S-546 column mark and size", lines: ["{mark}", "{size}", "{base_plate}"], appliesTo: ["column"], box: "none", leader: true },
    ...COLUMN_TAG_SHOWCASE_PLANS.flatMap((p): Command[] => {
      const viewId = `view-s546-${p.key}`;
      return [
        {
          type: "create_view", viewId, name: p.name, viewType: "floor_plan", crop: { min: { ...p.min }, max: { ...p.max } },
          props: { level: "Level 1", scale: SCALE, discipline: "structure", hiddenCategories: [...HIDE], hiddenElementIds: HIDDEN, groupDisplay: { [FOUNDATION_ANCHORS_GROUP]: "show" as const } },
        },
        ...p.ids.map((id): Command => ({ type: "add_drawing_item", itemId: `tag-s546-${id}`, ownerId: viewId, shape: "tag", points: [{ x: at(id).x + 1_700, y: at(id).y + 1_100 }], tag: { elementId: id, template: "auto", leader: true, styleId: STYLE } })),
      ];
    }),
    { type: "create_sheet", sheetId: SHEET, number: "S-546", name: "COLUMN TAGS WITH MARK AND SIZE", discipline: "structure", group: "Structural", sortOrder: 546, titleBlock: "ansi_b_mutinybim" },
    {
      type: "create_text_note", itemId: "note-s546-column-tags", ownerId: SHEET, at: { x: 19, y: 19 }, width: 318, textSize: 2.4,
      paragraphs: [
        { runs: [{ text: "SHOWCASE: A COLUMN'S MARK PRINTS ONLY WHERE A TAG ASKS FOR IT", bold: true }] },
        { runs: [{ text: "Every plan names a column by its size. A tag set to show the mark and the size prints both, and the plan's own key on that column gives way to it. The mark is where the column stands on the grid: C1A is lines 1 and A. It follows a moved column or a renamed line." }] },
        { runs: [{ text: "Script: documents.tagStyle(ctx, { preset: \"structural.column_mark_size\" }), then documents.autoTag with that styleId." }] },
      ],
    },
    ...COLUMN_TAG_SHOWCASE_PLANS.map((p): Command => ({ type: "place_viewport", viewportId: `vp-s546-${p.key}`, sheetId: SHEET, viewId: `view-s546-${p.key}`, center: { ...p.center }, scale: SCALE, titleOffsetMm: { x: 0, y: 18 }, northArrowOffsetMm: { x: -10, y: 0 } })),
  ];
}
