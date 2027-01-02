// SPDX-License-Identifier: Apache-2.0
import type { Command } from "@permitzip/bim-kernel";

/**
 * S-970: the numbered detail title (#622). Five details of structural and civil work, with no text style and no
 * graphics profile, so each takes the default: its number in a circle, the name beside it, a rule under the name and
 * the scale under the rule. The drawings are plain blocks of different sizes, not designs.
 */
export const DETAIL_TITLES_SHEET = "sheet-s970";

const IN = 25.4;
const pt = (x: number, y: number) => ({ x: x * IN, y: y * IN });

export const DETAIL_TITLE_VIEWS = [
  { id: "view-s970-1", name: "PAD FOOTING", discipline: "structure", w: 96, h: 60 },
  { id: "view-s970-2", name: "SLAB EDGE THICKENING", discipline: "structure", w: 120, h: 48 },
  { id: "view-s970-3", name: "PIPE BOLLARD BASE", discipline: "civil", w: 60, h: 84 },
  { id: "view-s970-4", name: "CURB AND GUTTER AT THE ENTRY DRIVE, WITH A LONG NAME", discipline: "civil", w: 96, h: 40 },
  { id: "view-s970-5", name: "ANCHOR ROD SETTING", discipline: "structure", w: 60, h: 60 },
] as const;

/** Where each detail is put by hand: three along the bottom from the right, two above them. */
const SPOTS = [{ x: 680, y: 450 }, { x: 440, y: 450 }, { x: 200, y: 450 }, { x: 680, y: 290 }, { x: 440, y: 290 }] as const;

export function showcaseDetailTitles(): readonly Command[] {
  return [
    { type: "create_sheet", sheetId: DETAIL_TITLES_SHEET, number: "S-970", name: "NUMBERED DETAIL TITLES", discipline: "structure", group: "Structural", sortOrder: 970 },
    ...DETAIL_TITLE_VIEWS.flatMap((d, i): Command[] => [
      { type: "create_view", viewId: d.id, name: d.name, viewType: "detail", props: { scale: 16, discipline: d.discipline }, crop: { min: pt(-d.w / 2 - 4, -4), max: pt(d.w / 2 + 4, d.h + 4) } },
      { type: "add_drawing_item", itemId: `${d.id}-block`, ownerId: d.id, shape: "region", points: [pt(-d.w / 2, 0), pt(d.w / 2, 0), pt(d.w / 2, d.h), pt(-d.w / 2, d.h)], fill: { pattern: "concrete" } },
      { type: "place_viewport", viewportId: `vp-${d.id}`, sheetId: DETAIL_TITLES_SHEET, viewId: d.id, center: SPOTS[i] ?? SPOTS[0] },
    ]),
  ];
}
