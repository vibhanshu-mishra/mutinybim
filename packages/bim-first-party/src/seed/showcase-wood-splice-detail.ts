// SPDX-License-Identifier: Apache-2.0
import type { Command, ModelState } from "@permitzip/bim-kernel";
import {
  WOOD_ENGINEERING_CATEGORY, WOOD_ENGINEERING_CLASS, WOOD_MEMBER_SPLICE_EXAMPLE, woodEngineeringValues,
} from "@permitzip/bim-pack-structural";
import { WOOD_ENGINEERING_GROUP } from "./showcase-wood-engineering";

/** S-668: a saved splice check set to draw, with its stated fasteners at their true spacing. */
export const SPLICE_DETAIL_IDS = { sheet: "sheet-s668-splice-detail", check: "s668-splice-detail", view: "view-s668-splice-detail" } as const;
const ids = SPLICE_DETAIL_IDS;
const AT = { x: 1_440_000, y: 815_000 };

/** Run after S-643's checks: the record goes in their hidden group. */
export function showcaseWoodSpliceDetail(model: ModelState): readonly Command[] {
  const { nds: _n, mark: _m, ...input } = WOOD_MEMBER_SPLICE_EXAMPLE;
  const v = woodEngineeringValues(model.elements, { kind: "member_splice", name: "Lap detail", revision: "A", draw: true, input });
  if ("refused" in v) throw new Error(`S-668: ${v.refused}`);
  return [
    {
      type: "create_element", elementId: ids.check, levelId: "L1", kind: "component", category: WOOD_ENGINEERING_CATEGORY, classId: WOOD_ENGINEERING_CLASS,
      placement: { kind: "point", position: AT, rotationDeg: 0 }, size: { widthMm: 300, depthMm: 300 },
      values: Object.fromEntries(Object.entries(v.values).filter(([, s]) => s !== null)),
    } as Command,
    { type: "assign_elements_to_group", groupId: WOOD_ENGINEERING_GROUP, ids: [ids.check] },
    {
      type: "create_view", viewId: ids.view, name: "Splice Detail", viewType: "floor_plan", crop: { min: { x: AT.x - 150, y: AT.y - 150 }, max: { x: AT.x + 400, y: AT.y + 150 } },
      props: { groupDisplay: { [WOOD_ENGINEERING_GROUP]: "show" }, level: "Level 1", discipline: "structure", scale: 4, detailLevel: "medium" },
    } as Command,
    { type: "create_sheet", sheetId: ids.sheet, number: "S-668", name: "SPLICE FASTENER DETAIL", discipline: "structure", group: "Structural", sortOrder: 367.9999999968 },
    { type: "place_viewport", viewportId: "vp-s668", sheetId: ids.sheet, viewId: ids.view, center: { x: 200, y: 140 } },
    {
      type: "create_text_note", itemId: "note-s668", ownerId: ids.sheet, at: { x: 420, y: 24 }, width: 260, textSize: 2.1,
      paragraphs: [{ runs: [{ text: "HOW TO READ THIS SHEET", bold: true }] }, ...["1. EACH CIRCLE IS ONE STATED FASTENER AT ITS STATED SPACING.", "2. THE JOINT LINE AND THE OTHER MEMBER ARE NOT DRAWN.", "MADE-UP LOADS AND VALUES. NOT FOR CONSTRUCTION."].map((text) => ({ runs: [{ text }] }))],
    } as Command,
  ];
}
