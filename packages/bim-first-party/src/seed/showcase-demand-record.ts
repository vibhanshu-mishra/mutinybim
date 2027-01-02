// SPDX-License-Identifier: Apache-2.0
import type { Command } from "@permitzip/bim-kernel";
import { STEEL_TENSION_GUSSET_SHEET_ID, steelTensionGussetSheetOptions } from "@permitzip/bim-pack-structural";

/** S-712: synthetic inputs that describe no building drawn in this model. */

export const DEMAND_SHOWCASE_SHEET = "sheet-s712-demand-record";
export const DEMAND_SHOWCASE_NOTE = "note-s712-demand-record";
export const DEMAND_SHOWCASE_BLOCK = "calc-s712-demand-record";

export const DEMAND_SHOWCASE_INPUTS = {
  connection_type: "welded", tu_kip: 150, ag_in2: 5.36, t_brace_in: 0.375, x_bar_in: 0.947,
  fy_brace_ksi: 50, fu_brace_ksi: 65, t_gusset_in: 0.5, fy_gusset_ksi: 50, fu_gusset_ksi: 65,
  weld_size_in: 0.3125, fexx_ksi: 70, weld_length_in: 8, n_weld_lines: 4, weld_width_in: 4, weld_sides: 2,
  demand_basis: "lrfd", demand_combination: "1.2D + 1.0W", demand_source: "Synthetic brace force, typed for this sheet",
} as const;

export function showcaseDemandRecordSheet(): readonly Command[] {
  return [
    { type: "create_sheet", sheetId: DEMAND_SHOWCASE_SHEET, number: "S-712", name: "DEMAND RECORD AND STATUS", discipline: "structure", group: "Structural", sortOrder: 379.98, titleBlock: "ansi_b_mutinybim" },
    {
      type: "create_text_note", itemId: DEMAND_SHOWCASE_NOTE, ownerId: DEMAND_SHOWCASE_SHEET, at: { x: 19, y: 20 }, width: 112, textSize: 2.4,
      paragraphs: [
        { runs: [{ text: "SHOWCASE: WHERE THE DEMAND CAME FROM", bold: true }] },
        { runs: [{ text: "The block records the design basis, load combination and source of its force. A basis that differs from the check's is refused." }] },
        { runs: [{ text: "Compression is left out, so the result reads INCOMPLETE although every checked state passes. Give pu_comp_kip: 0 for a brace in tension only." }] },
        { runs: [{ text: "SYNTHETIC CASE: every size, strength and force is typed on the block. They describe no building drawn in this model.", bold: true }] },
        { runs: [{ text: "Run it: structural.steelTensionGussetCheck takes the same demand_ fields." }] },
      ],
    },
    {
      type: "add_field_block", itemId: DEMAND_SHOWCASE_BLOCK, sheetId: DEMAND_SHOWCASE_SHEET, at: { x: 138, y: 20 }, textSize: 1.6,
      block: { template: "Steel tension brace and gusset (AISC 360-22)", title: "DEMAND RECORD (SYNTHETIC CASE)", calc: { template: STEEL_TENSION_GUSSET_SHEET_ID, options: steelTensionGussetSheetOptions(DEMAND_SHOWCASE_INPUTS) } },
    },
  ];
}
