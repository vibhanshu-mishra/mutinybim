// SPDX-License-Identifier: Apache-2.0
import type { Command } from "@permitzip/bim-kernel";
import { ECCENTRIC_WELD_GROUP_SHEET_ID, eccentricWeldGroupSheetOptions } from "@permitzip/bim-pack-structural";

/** S-710: synthetic inputs that describe no building drawn in this model. */

export const WELD_GROUP_SHOWCASE_SHEET = "sheet-s710-weld-group-incomplete";
export const WELD_GROUP_SHOWCASE_NOTE = "note-s710-weld-group-incomplete";
export const WELD_GROUP_SHOWCASE_BLOCK = "calc-s710-weld-group-incomplete";

export const WELD_GROUP_SHOWCASE_INPUTS = {
  mark: "Synthetic weld group", shape: "single_vertical", l_in: 12, weld_size_sixteenths: 5, electrode: "E70XX",
  pu_kips: 10, eccentricity_x_in: 6,
} as const;

const options = (built: { readonly options: Record<string, string | number> } | { readonly refused: string }) => {
  if ("refused" in built) throw new Error(built.refused);
  return built.options;
};

export function showcaseWeldGroupIncompleteSheet(): readonly Command[] {
  return [
    { type: "create_sheet", sheetId: WELD_GROUP_SHOWCASE_SHEET, number: "S-710", name: "WELD GROUP INCOMPLETE", discipline: "structure", group: "Structural", sortOrder: 379.97, titleBlock: "ansi_b_mutinybim" },
    {
      type: "create_text_note", itemId: WELD_GROUP_SHOWCASE_NOTE, ownerId: WELD_GROUP_SHOWCASE_SHEET, at: { x: 19, y: 20 }, width: 112, textSize: 2.4,
      paragraphs: [
        { runs: [{ text: "SHOWCASE: WITHIN CAPACITY IS NOT A PASS", bold: true }] },
        { runs: [{ text: "This weld group carries its load, but no base metal is given, so the check is not complete and reads INCOMPLETE." }] },
        { runs: [{ text: "SYNTHETIC CASE: every size, strength and force is typed on the block. They describe no building drawn in this model.", bold: true }] },
        { runs: [{ text: "Run it: structural.eccentricWeldGroupCheck gives the same answer." }] },
      ],
    },
    {
      type: "add_field_block", itemId: WELD_GROUP_SHOWCASE_BLOCK, sheetId: WELD_GROUP_SHOWCASE_SHEET, at: { x: 138, y: 20 }, textSize: 1.4,
      block: { template: "Eccentric weld group (AISC 360-22)", title: "WELD GROUP WITHOUT BASE METAL (SYNTHETIC CASE)", calc: { template: ECCENTRIC_WELD_GROUP_SHEET_ID, options: options(eccentricWeldGroupSheetOptions(WELD_GROUP_SHOWCASE_INPUTS)) } },
    },
  ];
}
