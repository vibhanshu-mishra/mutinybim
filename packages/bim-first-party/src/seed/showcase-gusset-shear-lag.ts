// SPDX-License-Identifier: Apache-2.0
import type { Command } from "@permitzip/bim-kernel";
import { STEEL_TENSION_GUSSET_SHEET_ID, steelTensionGussetSheetOptions } from "@permitzip/bim-pack-structural";

/** S-708: synthetic inputs that describe no building drawn in this model. */

export const GUSSET_SHOWCASE_SHEET = "sheet-s708-gusset-shear-lag";
export const GUSSET_SHOWCASE_NOTE = "note-s708-gusset-shear-lag";
export const GUSSET_SHOWCASE_BLOCK = "calc-s708-gusset-shear-lag";

export const GUSSET_SHOWCASE_INPUTS = {
  connection_type: "welded", tu_kip: 220, ag_in2: 5.36, t_brace_in: 0.375, x_bar_in: 0.947,
  fy_brace_ksi: 50, fu_brace_ksi: 65, t_gusset_in: 0.5, fy_gusset_ksi: 50, fu_gusset_ksi: 65,
  weld_size_in: 0.3125, fexx_ksi: 70, weld_length_in: 8, n_weld_lines: 4, weld_width_in: 4, weld_sides: 2,
} as const;

export function showcaseGussetShearLagSheet(): readonly Command[] {
  return [
    { type: "create_sheet", sheetId: GUSSET_SHOWCASE_SHEET, number: "S-708", name: "GUSSET BRACE SHEAR LAG", discipline: "structure", group: "Structural", sortOrder: 379.96, titleBlock: "ansi_b_mutinybim" },
    {
      type: "create_text_note", itemId: GUSSET_SHOWCASE_NOTE, ownerId: GUSSET_SHOWCASE_SHEET, at: { x: 19, y: 20 }, width: 112, textSize: 2.4,
      paragraphs: [
        { runs: [{ text: "SHOWCASE: SHEAR LAG IN A WELDED BRACE", bold: true }] },
        { runs: [{ text: "Two angles are welded to a gusset along their length only. AISC 360-22 Table D3.1 Case 4 reduces the net area by the weld spacing as well as the eccentricity, so brace rupture is 212.7 kip and the brace fails 220 kip." }] },
        { runs: [{ text: "SYNTHETIC CASE: every size, strength and force is typed on the block. They describe no building drawn in this model.", bold: true }] },
        { runs: [{ text: "Not checked here: gusset interface forces, minimum and long weld rules." }] },
        { runs: [{ text: "Run it: structural.steelTensionGussetCheck gives the same answer, and structural.steelTensionGussetBlock with documents.placeCalcBlock puts this block on a sheet." }] },
      ],
    },
    {
      type: "add_field_block", itemId: GUSSET_SHOWCASE_BLOCK, sheetId: GUSSET_SHOWCASE_SHEET, at: { x: 138, y: 20 }, textSize: 1.6,
      block: { template: "Steel tension brace and gusset (AISC 360-22)", title: "GUSSET BRACE CHECK (SYNTHETIC CASE)", calc: { template: STEEL_TENSION_GUSSET_SHEET_ID, options: steelTensionGussetSheetOptions(GUSSET_SHOWCASE_INPUTS) } },
    },
  ];
}
