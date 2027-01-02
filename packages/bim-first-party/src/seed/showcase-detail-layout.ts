// SPDX-License-Identifier: Apache-2.0
import { sheetLayoutCommand, type Command, type ModelState } from "@permitzip/bim-kernel";

/**
 * S-971: the detail sheet arrangement (#621). Five details of unequal heights, placed in a heap and then arranged:
 * 1, 2 and 3 along the bottom from the right, 4 and 5 above them, the title rules of each row on one line.
 * The drawings are plain blocks, not designs.
 */
export const DETAIL_LAYOUT_SHEET = "sheet-s971";

const VIEWS = [
  { name: "WALL FOOTING", discipline: "structure", h: 1900 },
  { name: "TRENCH DRAIN AT THE DOCK APRON", discipline: "civil", h: 900 },
  { name: "LIGHT POLE BASE", discipline: "civil", h: 1400 },
  { name: "SLAB STEP", discipline: "structure", h: 1100 },
  { name: "SIGN POST EMBEDMENT", discipline: "civil", h: 1600 },
] as const;

export function showcaseDetailLayout(): readonly Command[] {
  return [
    { type: "create_sheet", sheetId: DETAIL_LAYOUT_SHEET, number: "S-971", name: "DETAILS FROM THE BOTTOM RIGHT", discipline: "structure", group: "Structural", sortOrder: 971 },
    ...VIEWS.flatMap((d, i): Command[] => {
      const id = `view-s971-${i + 1}`;
      const points = [{ x: 0, y: 0 }, { x: 3400, y: 0 }, { x: 3400, y: d.h }, { x: 0, y: d.h }];
      return [
        { type: "create_view", viewId: id, name: d.name, viewType: "detail", props: { scale: 16, discipline: d.discipline }, crop: { min: { x: -100, y: -100 }, max: { x: 3500, y: d.h + 100 } } },
        { type: "add_drawing_item", itemId: `${id}-block`, ownerId: id, shape: "region", points, fill: { pattern: "concrete" } },
        { type: "place_viewport", viewportId: `vp-${id}`, sheetId: DETAIL_LAYOUT_SHEET, viewId: id, center: { x: 300 + 20 * i, y: 300 } },
      ];
    }),
  ];
}

/** The arrangement itself, made the way the editor's Arrange and `documents.packSheet` make it. */
export function showcaseDetailLayoutArrange(model: ModelState): readonly Command[] {
  const { command } = sheetLayoutCommand(model, DETAIL_LAYOUT_SHEET, { mode: "details" });
  return command ? [command] : [];
}
