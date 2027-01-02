// SPDX-License-Identifier: Apache-2.0
import type { Command, ModelState } from "@permitzip/bim-kernel";
import {
  WOOD_TRUSS_ANALYSIS_EXAMPLE, WOOD_ENGINEERING_CATEGORY, WOOD_ENGINEERING_CLASS, WOOD_ENGINEERING_SHEET_ID, woodEngineeringValues,
} from "@permitzip/bim-pack-structural";
import { WOOD_ENGINEERING_GROUP } from "./showcase-wood-engineering";

/** S-666: bearing at truss supports, as a check saved in the model. Every load and value is invented. */
export const TRUSS_BEARING_IDS = { sheet: "sheet-s666-truss-bearing", check: "s666-truss-bearing" } as const;
const ids = TRUSS_BEARING_IDS;
const SYN = "Synthetic Showcase value";

/** Run after S-643's checks: the record goes in their hidden group. */
export function showcaseWoodTrussBearing(model: ModelState): readonly Command[] {
  const { nds: _n, mark: _m, ...sample } = WOOD_TRUSS_ANALYSIS_EXAMPLE;
  const input = { ...sample, supports: sample.supports.map((s) => ({ ...s, bearing_length_in: 5.5 })) };
  const v = woodEngineeringValues(model.elements, { kind: "truss_analysis", name: "Truss bearing at its supports", revision: "A", input });
  if ("refused" in v) throw new Error(`S-666: ${v.refused} (${SYN})`);
  return [
    {
      type: "create_element", elementId: ids.check, levelId: "L1", kind: "component", category: WOOD_ENGINEERING_CATEGORY, classId: WOOD_ENGINEERING_CLASS,
      placement: { kind: "point", position: { x: 1426000, y: 815_000 }, rotationDeg: 0 }, size: { widthMm: 300, depthMm: 300 },
      values: Object.fromEntries(Object.entries(v.values).filter(([, s]) => s !== null)),
    } as Command,
    { type: "assign_elements_to_group", groupId: WOOD_ENGINEERING_GROUP, ids: [ids.check] },
    { type: "create_sheet", sheetId: ids.sheet, number: "S-666", name: "BEARING AT TRUSS SUPPORTS", discipline: "structure", group: "Structural", sortOrder: 367.9999999966 },
    { type: "add_field_block", itemId: "calc-s666", sheetId: ids.sheet, at: { x: 24, y: 24 }, textSize: 1.8, block: { template: "BEARING AT TRUSS SUPPORTS (SYNTHETIC)", subjectId: ids.check, title: "BEARING AT TRUSS SUPPORTS (SYNTHETIC)", calc: { template: WOOD_ENGINEERING_SHEET_ID } } } as Command,
    {
      type: "create_text_note", itemId: "note-s666", ownerId: ids.sheet, at: { x: 420, y: 24 }, width: 260, textSize: 2.1,
      paragraphs: [{ runs: [{ text: "HOW TO READ THIS SHEET", bold: true }] }, ...["1. EACH SUPPORT'S LARGEST REACTION IS COMPARED WITH THE CHORD'S BEARING ACROSS THE GRAIN ON THE STATED LENGTH.", "2. FLAT SEATS ONLY. A SUPPORT WITH NO STATED LENGTH IS NOT CHECKED.", "THE RESULT READS INCOMPLETE BECAUSE NO PLATE VALUES ARE STATED, SO NO JOINT IS CHECKED.", "MADE-UP LOADS AND VALUES. NOT FOR CONSTRUCTION."].map((text) => ({ runs: [{ text }] }))],
    } as Command,
  ];
}
