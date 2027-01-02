// SPDX-License-Identifier: Apache-2.0
import type { Command, ModelState } from "@permitzip/bim-kernel";
import {
  WOOD_MEMBER_SPLICE_EXAMPLE, WOOD_ENGINEERING_CATEGORY, WOOD_ENGINEERING_CLASS, WOOD_ENGINEERING_SHEET_ID, woodEngineeringValues,
} from "@permitzip/bim-pack-structural";
import { WOOD_ENGINEERING_GROUP } from "./showcase-wood-engineering";

/** S-664: bolt slip in a splice, as a check saved in the model. Every load and value is invented. */
export const SPLICE_SLIP_IDS = { sheet: "sheet-s664-splice-slip", check: "s664-splice-slip" } as const;
const ids = SPLICE_SLIP_IDS;
const SYN = "Synthetic Showcase value";

/** Run after S-643's checks: the record goes in their hidden group. */
export function showcaseWoodSpliceSlip(model: ModelState): readonly Command[] {
  const { nds: _n, mark: _m, ...shared } = WOOD_MEMBER_SPLICE_EXAMPLE;
  const wood = { outline: { start_in: -3, end_in: null, low_in: -5.625, high_in: 5.625 }, across_grain: "none", shear: { fv_adjusted_psi: 180, source: SYN }, e_psi: 1_500_000, gross_area_in2: 16.9 };
  const input = { ...shared, softwood: true, main: { ...shared.main, ...wood }, side: { ...shared.side, ...wood }, fastener: { type: "bolt", diameter_in: 0.5, length_in: 4, bending_yield_psi: 45_000, source: SYN }, fasteners: [{ x_in: 0, y_in: 0 }, { x_in: 4, y_in: 0 }], load_source: SYN };
  const v = woodEngineeringValues(model.elements, { kind: "member_splice", name: "Bolted lap and its slip", revision: "A", input });
  if ("refused" in v) throw new Error(`S-664: ${v.refused} (${SYN})`);
  return [
    {
      type: "create_element", elementId: ids.check, levelId: "L1", kind: "component", category: WOOD_ENGINEERING_CATEGORY, classId: WOOD_ENGINEERING_CLASS,
      placement: { kind: "point", position: { x: 1422000, y: 815_000 }, rotationDeg: 0 }, size: { widthMm: 300, depthMm: 300 },
      values: Object.fromEntries(Object.entries(v.values).filter(([, s]) => s !== null)),
    } as Command,
    { type: "assign_elements_to_group", groupId: WOOD_ENGINEERING_GROUP, ids: [ids.check] },
    { type: "create_sheet", sheetId: ids.sheet, number: "S-664", name: "BOLT SLIP IN A SPLICE", discipline: "structure", group: "Structural", sortOrder: 367.9999999964 },
    { type: "add_field_block", itemId: "calc-s664", sheetId: ids.sheet, at: { x: 24, y: 24 }, textSize: 1.8, block: { template: "BOLT SLIP IN A SPLICE (SYNTHETIC)", subjectId: ids.check, title: "BOLT SLIP IN A SPLICE (SYNTHETIC)", calc: { template: WOOD_ENGINEERING_SHEET_ID } } } as Command,
    {
      type: "create_text_note", itemId: "note-s664", ownerId: ids.sheet, at: { x: 420, y: 24 }, width: 260, textSize: 2.1,
      paragraphs: [{ runs: [{ text: "HOW TO READ THIS SHEET", bold: true }] }, ...["1. THE SLIP IS THE MOST LOADED BOLT'S FORCE OVER ITS SLIP MODULUS. NOTHING IS CHECKED AGAINST IT.", "2. HOLE CLEARANCE, CREEP AND THE SAG THE SLIP ADDS ARE LEFT OUT.", "MADE-UP LOADS AND VALUES. NOT FOR CONSTRUCTION."].map((text) => ({ runs: [{ text }] }))],
    } as Command,
  ];
}
