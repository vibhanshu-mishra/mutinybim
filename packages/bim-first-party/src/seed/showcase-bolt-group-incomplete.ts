// SPDX-License-Identifier: Apache-2.0
import type { Command } from "@permitzip/bim-kernel";
import { ECCENTRIC_BOLT_GROUP_SHEET_ID, eccentricBoltGroupSheetOptions } from "@permitzip/bim-pack-structural";

/** S-711: synthetic inputs that describe no building drawn in this model. */

export const BOLT_GROUP_SHOWCASE_SHEET = "sheet-s711-bolt-group-incomplete";
export const BOLT_GROUP_SHOWCASE_NOTE = "note-s711-bolt-group-incomplete";
export const BOLT_GROUP_SHOWCASE_BLOCK = "calc-s711-bolt-group-incomplete";

export const BOLT_GROUP_SHOWCASE_INPUTS = {
  mark: "Synthetic bolt group", grid: { rows: 4, cols: 1, pitch_in: 3 }, bolt_diameter_in: 0.75, bolt_grade: "A325-N",
  pu_kips: 10, eccentricity_x_in: 6,
} as const;

const options = (built: { readonly options: Record<string, string | number> } | { readonly refused: string }) => {
  if ("refused" in built) throw new Error(built.refused);
  return built.options;
};

export function showcaseBoltGroupIncompleteSheet(): readonly Command[] {
  return [
    { type: "create_sheet", sheetId: BOLT_GROUP_SHOWCASE_SHEET, number: "S-711", name: "BOLT GROUP INCOMPLETE", discipline: "structure", group: "Structural", sortOrder: 379.975, titleBlock: "ansi_b_mutinybim" },
    {
      type: "create_text_note", itemId: BOLT_GROUP_SHOWCASE_NOTE, ownerId: BOLT_GROUP_SHOWCASE_SHEET, at: { x: 19, y: 20 }, width: 112, textSize: 2.4,
      paragraphs: [
        { runs: [{ text: "SHOWCASE: WITHIN CAPACITY IS NOT A PASS", bold: true }] },
        { runs: [{ text: "This bolt group carries its load, but no plate is given, so bearing and tearout are unchecked and it reads INCOMPLETE." }] },
        { runs: [{ text: "SYNTHETIC CASE: every size, strength and force is typed on the block. They describe no building drawn in this model.", bold: true }] },
        { runs: [{ text: "Run it: structural.eccentricBoltGroupCheck gives the same answer." }] },
      ],
    },
    {
      type: "add_field_block", itemId: BOLT_GROUP_SHOWCASE_BLOCK, sheetId: BOLT_GROUP_SHOWCASE_SHEET, at: { x: 138, y: 20 }, textSize: 1.4,
      block: { template: "Eccentric bolt group (AISC 360-22)", title: "BOLT GROUP WITHOUT A PLATE (SYNTHETIC CASE)", calc: { template: ECCENTRIC_BOLT_GROUP_SHEET_ID, options: options(eccentricBoltGroupSheetOptions(BOLT_GROUP_SHOWCASE_INPUTS)) } },
    },
  ];
}
