// SPDX-License-Identifier: Apache-2.0
import type { Command } from "@permitzip/bim-kernel";
import { STEEL_MOMENT_CONNECTION_SHEET_ID } from "@permitzip/bim-pack-structural";

/** S-709: synthetic inputs that describe no building drawn in this model. */

export const MOMENT_SHOWCASE_SHEET = "sheet-s709-moment-flange-plate";
export const MOMENT_SHOWCASE_NOTE = "note-s709-moment-flange-plate";
export const MOMENT_SHOWCASE_BLOCK = "calc-s709-moment-flange-plate";

export const MOMENT_SHOWCASE_OPTIONS = {
  mark: "Synthetic flange plate joint", beam_section: "W18X50", column_section: "W14X132",
  fy_beam_ksi: 50, fy_column_ksi: 50, story_height_ft: 14, pu_column_kip: 250, mu_kip_ft: 280,
  flange_plate_thickness_in: 0.75,
} as const;

export function showcaseMomentFlangePlateSheet(): readonly Command[] {
  return [
    { type: "create_sheet", sheetId: MOMENT_SHOWCASE_SHEET, number: "S-709", name: "MOMENT FLANGE PLATE", discipline: "structure", group: "Structural", sortOrder: 379.965, titleBlock: "ansi_b_mutinybim" },
    {
      type: "create_text_note", itemId: MOMENT_SHOWCASE_NOTE, ownerId: MOMENT_SHOWCASE_SHEET, at: { x: 19, y: 20 }, width: 112, textSize: 2.4,
      paragraphs: [
        { runs: [{ text: "SHOWCASE: WHERE A FLANGE PLATE PUTS THE FORCE", bold: true }] },
        { runs: [{ text: "A flange plate acts outside the beam flange. The flange force is the moment over the beam depth plus the plate thickness, and the plate thickness sets the bearing length." }] },
        { runs: [{ text: "SYNTHETIC CASE: every size, strength and force is typed on the block. They describe no building drawn in this model.", bold: true }] },
        { runs: [{ text: "Not checked here: the flange plate, its bolts or welds." }] },
        { runs: [{ text: "Run it: structural.steelMomentConnection gives the same answer, and structural.steelMomentConnectionBlock with documents.placeCalcBlock puts this block on a sheet." }] },
      ],
    },
    {
      type: "add_field_block", itemId: MOMENT_SHOWCASE_BLOCK, sheetId: MOMENT_SHOWCASE_SHEET, at: { x: 138, y: 20 }, textSize: 1.6,
      block: { template: "Steel moment connection column checks (AISC 360-22 J10)", title: "FLANGE PLATE MOMENT CHECK (SYNTHETIC CASE)", calc: { template: STEEL_MOMENT_CONNECTION_SHEET_ID, options: { ...MOMENT_SHOWCASE_OPTIONS } } },
    },
  ];
}
