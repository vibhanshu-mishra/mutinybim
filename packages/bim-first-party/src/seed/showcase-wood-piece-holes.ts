// SPDX-License-Identifier: Apache-2.0
import type { Command } from "@permitzip/bim-kernel";
import { WOOD_FABRICATION_CATEGORY, WOOD_FABRICATION_CLASS, woodFabricationValues } from "@permitzip/bim-pack-structural";
import { SERVICE_COORDINATION_IDS } from "./showcase-service-coordination";

/** S-669: S-627's joists, drawn with the holes their pipes need. */
export const PIECE_HOLES_IDS = { sheet: "sheet-s669-piece-holes", record: "s669-piece-holes", view: "view-s669-piece-holes", group: "group-s669-piece-holes" } as const;
const ids = PIECE_HOLES_IDS;
const AT = { x: 1_300_000, y: 1_000_000 };

export function showcaseWoodPieceHoles(): readonly Command[] {
  const v = woodFabricationValues({ framing: [SERVICE_COORDINATION_IDS.floors[0]], draw: { roles: ["joist"], widthIn: 15 } });
  if ("refused" in v) throw new Error(`S-669: ${v.refused}`);
  return [
    {
      type: "create_element", elementId: ids.record, levelId: "L1", kind: "component", category: WOOD_FABRICATION_CATEGORY, classId: WOOD_FABRICATION_CLASS,
      placement: { kind: "point", position: AT, rotationDeg: 0 }, size: { widthMm: 300, depthMm: 300 },
      values: Object.fromEntries(Object.entries(v.values).filter(([, s]) => s !== null)),
    } as Command,
    { type: "create_group", groupId: ids.group, name: "S-669 Drilled joists", description: "Piece drawings of synthetic joists; shown only on S-669.", defaultVisibility: "hide" },
    { type: "assign_elements_to_group", groupId: ids.group, ids: [ids.record] },
    {
      type: "create_view", viewId: ids.view, name: "Drilled Joists", viewType: "floor_plan", crop: { min: { x: AT.x - 150, y: AT.y - 11_000 }, max: { x: AT.x + 9_000, y: AT.y + 300 } },
      props: { groupDisplay: { [ids.group]: "show" }, level: "Level 1", discipline: "structure", scale: 24, detailLevel: "medium" },
    } as Command,
    { type: "create_sheet", sheetId: ids.sheet, number: "S-669", name: "HOLES ON JOIST PIECES", discipline: "structure", group: "Structural", sortOrder: 367.9999999969 },
    { type: "place_viewport", viewportId: "vp-s669", sheetId: ids.sheet, viewId: ids.view, center: { x: 224, y: 266 } },
    {
      type: "create_text_note", itemId: "note-s669", ownerId: ids.sheet, at: { x: 420, y: 24 }, width: 260, textSize: 2.1,
      paragraphs: [{ runs: [{ text: "HOW TO READ THIS SHEET", bold: true }] }, ...["1. EACH DIFFERENT HOLE LAYOUT ON A MARK IS DRAWN ONCE, WITH THE JOISTS IT IS FOR.", "2. CHECK A DRAWN POSITION AGAINST THE MODEL BEFORE DRILLING FROM IT.", "MADE-UP LOADS AND VALUES. NOT FOR CONSTRUCTION."].map((text) => ({ runs: [{ text }] }))],
    } as Command,
  ];
}
