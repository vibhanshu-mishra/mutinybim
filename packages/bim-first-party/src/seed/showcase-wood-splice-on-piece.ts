// SPDX-License-Identifier: Apache-2.0
import type { Command, ModelState } from "@permitzip/bim-kernel";
import {
  WOOD_ENGINEERING_CATEGORY, WOOD_ENGINEERING_CLASS, WOOD_FABRICATION_SHEET_ID, WOOD_MEMBER_SPLICE_EXAMPLE, woodEngineeringValues, woodFabricationOf,
} from "@permitzip/bim-pack-structural";
import { WOOD_ENGINEERING_GROUP } from "./showcase-wood-engineering";
import { WOOD_PIECES_IDS } from "./showcase-wood-pieces";

/** S-667: a saved splice check that names one of S-652's hip roof pieces, shown on that piece's line of the list. */
export const SPLICE_ON_PIECE_IDS = { sheet: "sheet-s667-splice-on-piece", check: "s667-splice-on-piece" } as const;
const ids = SPLICE_ON_PIECE_IDS;

/** Run after S-652's pieces and S-643's checks. */
export function showcaseWoodSpliceOnPiece(model: ModelState): readonly Command[] {
  const roof = model.elements[WOOD_PIECES_IDS.roof];
  const where = roof && woodFabricationOf(model.elements, roof)?.pieces[0]?.where[0];
  if (!where) throw new Error("S-667: S-652 has no piece to name");
  const { nds: _n, mark: _m, ...input } = WOOD_MEMBER_SPLICE_EXAMPLE;
  const v = woodEngineeringValues(model.elements, { kind: "member_splice", name: "Rafter lap", revision: "A", member: { framing: where.set, key: where.key }, input });
  if ("refused" in v) throw new Error(`S-667: ${v.refused}`);
  return [
    {
      type: "create_element", elementId: ids.check, levelId: "L1", kind: "component", category: WOOD_ENGINEERING_CATEGORY, classId: WOOD_ENGINEERING_CLASS,
      placement: { kind: "point", position: { x: 1_434_000, y: 815_000 }, rotationDeg: 0 }, size: { widthMm: 300, depthMm: 300 },
      values: Object.fromEntries(Object.entries(v.values).filter(([, s]) => s !== null)),
    } as Command,
    { type: "assign_elements_to_group", groupId: WOOD_ENGINEERING_GROUP, ids: [ids.check] },
    { type: "create_sheet", sheetId: ids.sheet, number: "S-667", name: "SPLICE CHECK ON ITS PIECE", discipline: "structure", group: "Structural", sortOrder: 367.9999999967 },
    { type: "add_field_block", itemId: "calc-s667", sheetId: ids.sheet, at: { x: 24, y: 24 }, textSize: 1.8, block: { template: "PIECES AND THEIR SPLICE CHECKS (SYNTHETIC)", subjectId: WOOD_PIECES_IDS.roof, title: "PIECES AND THEIR SPLICE CHECKS (SYNTHETIC)", calc: { template: WOOD_FABRICATION_SHEET_ID, options: { show: "list" } } } } as Command,
    {
      type: "create_text_note", itemId: "note-s667", ownerId: ids.sheet, at: { x: 420, y: 24 }, width: 260, textSize: 2.1,
      paragraphs: [{ runs: [{ text: "HOW TO READ THIS SHEET", bold: true }] }, ...["1. THE CHECK NAMES ONE MEMBER. THE PIECE LIST SHOWS IT, WITH TODAY'S ANSWER, ON THAT MEMBER'S MARK.", "2. THE SPLICE'S FORCES ARE STATED. THE MODEL ONLY SAYS WHICH MEMBER IT IS IN.", "MADE-UP LOADS AND VALUES. NOT FOR CONSTRUCTION."].map((text) => ({ runs: [{ text }] }))],
    } as Command,
  ];
}
