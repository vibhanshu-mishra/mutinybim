// SPDX-License-Identifier: Apache-2.0
import type { Command, ModelState } from "@permitzip/bim-kernel";
import {
  WOOD_TRUSS_ANALYSIS_EXAMPLE, WOOD_ENGINEERING_CATEGORY, WOOD_ENGINEERING_CLASS, WOOD_ENGINEERING_SHEET_ID, woodEngineeringValues,
} from "@permitzip/bim-pack-structural";
import { WOOD_ENGINEERING_GROUP } from "./showcase-wood-engineering";

/** S-665: truss sag with creep, as a check saved in the model. Every load and value is invented. */
export const TRUSS_CREEP_IDS = { sheet: "sheet-s665-truss-creep", check: "s665-truss-creep" } as const;
const ids = TRUSS_CREEP_IDS;
const SYN = "Synthetic Showcase value";

/** Run after S-643's checks: the record goes in their hidden group. */
export function showcaseWoodTrussCreep(model: ModelState): readonly Command[] {
  const { nds: _n, mark: _m, ...sample } = WOOD_TRUSS_ANALYSIS_EXAMPLE;
  const input = { ...sample, deflection: [{ cases: ["D", "S"], limit_over: 240, creep_factor: 1.5, source: "Synthetic Showcase limit" }] };
  const v = woodEngineeringValues(model.elements, { kind: "truss_analysis", name: "Truss sag with creep", revision: "A", input });
  if ("refused" in v) throw new Error(`S-665: ${v.refused} (${SYN})`);
  return [
    {
      type: "create_element", elementId: ids.check, levelId: "L1", kind: "component", category: WOOD_ENGINEERING_CATEGORY, classId: WOOD_ENGINEERING_CLASS,
      placement: { kind: "point", position: { x: 1424000, y: 815_000 }, rotationDeg: 0 }, size: { widthMm: 300, depthMm: 300 },
      values: Object.fromEntries(Object.entries(v.values).filter(([, s]) => s !== null)),
    } as Command,
    { type: "assign_elements_to_group", groupId: WOOD_ENGINEERING_GROUP, ids: [ids.check] },
    { type: "create_sheet", sheetId: ids.sheet, number: "S-665", name: "TRUSS SAG WITH CREEP", discipline: "structure", group: "Structural", sortOrder: 367.9999999965 },
    { type: "add_field_block", itemId: "calc-s665", sheetId: ids.sheet, at: { x: 24, y: 24 }, textSize: 1.8, block: { template: "TRUSS SAG WITH CREEP (SYNTHETIC)", subjectId: ids.check, title: "TRUSS SAG WITH CREEP (SYNTHETIC)", calc: { template: WOOD_ENGINEERING_SHEET_ID } } } as Command,
    {
      type: "create_text_note", itemId: "note-s665", ownerId: ids.sheet, at: { x: 420, y: 24 }, width: 260, textSize: 2.1,
      paragraphs: [{ runs: [{ text: "HOW TO READ THIS SHEET", bold: true }] }, ...["1. THE DEAD-LOAD SHARE OF THE SAG IS MULTIPLIED BY THE STATED CREEP FACTOR, HERE 1.5.", "2. SLIP IN THE PLATES AND BENDING BETWEEN JOINTS ADD TO THE SAG AND ARE NOT INCLUDED.", "THE RESULT READS INCOMPLETE BECAUSE NO PLATE VALUES ARE STATED, SO NO JOINT IS CHECKED.", "MADE-UP LOADS AND VALUES. NOT FOR CONSTRUCTION."].map((text) => ({ runs: [{ text }] }))],
    } as Command,
  ];
}
