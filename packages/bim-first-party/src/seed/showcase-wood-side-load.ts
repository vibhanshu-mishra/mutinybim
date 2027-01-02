// SPDX-License-Identifier: Apache-2.0
import type { Command, ModelState } from "@permitzip/bim-kernel";
import {
  WOOD_MEMBER_SPLICE_EXAMPLE, WOOD_ENGINEERING_CATEGORY, WOOD_ENGINEERING_CLASS, WOOD_ENGINEERING_SHEET_ID, woodEngineeringValues,
} from "@permitzip/bim-pack-structural";
import { WOOD_ENGINEERING_GROUP } from "./showcase-wood-engineering";

/** S-663: side-loaded built-up beam, as a check saved in the model. Every load and value is invented. */
export const SIDE_LOAD_IDS = { sheet: "sheet-s663-side-load", check: "s663-side-load" } as const;
const ids = SIDE_LOAD_IDS;
const SYN = "Synthetic Showcase value";

/** Run after S-643's checks: the record goes in their hidden group. */
export function showcaseWoodSideLoad(model: ModelState): readonly Command[] {
  const { nds: _n, mark: _m, lap_tension: _l, ...shared } = WOOD_MEMBER_SPLICE_EXAMPLE;
  const wood = { outline: { start_in: -3, end_in: null, low_in: -5.625, high_in: 5.625 }, across_grain: "none", shear: { fv_adjusted_psi: 180, source: SYN } };
  const input = { ...shared, kind: "side_load", main: { ...shared.main, ...wood }, side: { ...shared.side, ...wood }, fasteners: [{ x_in: 0, y_in: -4 }, { x_in: 0, y_in: 4 }], side_load: { plies: 3, plf: 300, spacing_in: 16 }, load_source: SYN };
  const v = woodEngineeringValues(model.elements, { kind: "member_splice", name: "Beam loaded on one face", revision: "A", input });
  if ("refused" in v) throw new Error(`S-663: ${v.refused} (${SYN})`);
  return [
    {
      type: "create_element", elementId: ids.check, levelId: "L1", kind: "component", category: WOOD_ENGINEERING_CATEGORY, classId: WOOD_ENGINEERING_CLASS,
      placement: { kind: "point", position: { x: 1420000, y: 815_000 }, rotationDeg: 0 }, size: { widthMm: 300, depthMm: 300 },
      values: Object.fromEntries(Object.entries(v.values).filter(([, s]) => s !== null)),
    } as Command,
    { type: "assign_elements_to_group", groupId: WOOD_ENGINEERING_GROUP, ids: [ids.check] },
    { type: "create_sheet", sheetId: ids.sheet, number: "S-663", name: "SIDE-LOADED BUILT-UP BEAM", discipline: "structure", group: "Structural", sortOrder: 367.9999999963 },
    { type: "add_field_block", itemId: "calc-s663", sheetId: ids.sheet, at: { x: 24, y: 24 }, textSize: 1.8, block: { template: "SIDE-LOADED BUILT-UP BEAM (SYNTHETIC)", subjectId: ids.check, title: "SIDE-LOADED BUILT-UP BEAM (SYNTHETIC)", calc: { template: WOOD_ENGINEERING_SHEET_ID } } } as Command,
    {
      type: "create_text_note", itemId: "note-s663", ownerId: ids.sheet, at: { x: 420, y: 24 }, width: 260, textSize: 2.1,
      paragraphs: [{ runs: [{ text: "HOW TO READ THIS SHEET", bold: true }] }, ...["1. JOISTS HANG ON ONE FACE OF A THREE-PLY BEAM. THE NAILS HAND TWO THIRDS OF THAT LOAD TO THE OTHER PLIES.", "2. THE TWIST OF THE OFF-CENTRE LOAD, AND WHAT HOLDS THE LOADED PLY TO THE HANGERS, ARE NOT CHECKED.", "MADE-UP LOADS AND VALUES. NOT FOR CONSTRUCTION."].map((text) => ({ runs: [{ text }] }))],
    } as Command,
  ];
}
