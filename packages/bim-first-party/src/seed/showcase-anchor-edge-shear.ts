// SPDX-License-Identifier: Apache-2.0
import type { Command } from "@permitzip/bim-kernel";
import { ACI_ANCHOR_BOLT_SHEET_ID } from "@permitzip/bim-pack-structural";

/**
 * S-706: one anchor 3 in from a side edge, with the shear running along that
 * edge. ACI 318-19 17.7.2.1(c) governs, far below the edge the shear points at.
 * The inputs are synthetic and describe no building drawn in this model.
 */

export const ANCHOR_EDGE_SHOWCASE_SHEET = "sheet-s706-anchor-edge-shear";
export const ANCHOR_EDGE_SHOWCASE_BLOCK = "calc-s706-anchor-edge-shear";
export const ANCHOR_EDGE_SHOWCASE_NOTE = "note-s706-anchor-edge-shear";

export const ANCHOR_EDGE_SHOWCASE_OPTIONS = {
  mark: "Synthetic anchor by a slab edge",
  steel_grade: "F1554-36", d_a_in: 0.75, h_ef_in: 8, h_a_in: 24,
  c_a1_in: 24, c_a2_in: 3, fc_psi: 4000, n_ua_kip: 0, v_ua_kip: 6,
} as const;

export function showcaseAnchorEdgeShearSheet(): readonly Command[] {
  return [
    { type: "create_sheet", sheetId: ANCHOR_EDGE_SHOWCASE_SHEET, number: "S-706", name: "ANCHOR SHEAR AT A SIDE EDGE", discipline: "structure", group: "Structural", sortOrder: 379.95, titleBlock: "ansi_b_mutinybim" },
    {
      type: "create_text_note", itemId: ANCHOR_EDGE_SHOWCASE_NOTE, ownerId: ANCHOR_EDGE_SHOWCASE_SHEET, at: { x: 19, y: 20 }, width: 112, textSize: 2.4,
      paragraphs: [
        { runs: [{ text: "SHOWCASE: SHEAR ALONG A NEAR EDGE", bold: true }] },
        { runs: [{ text: "One anchor sits 24 in from the edge the shear points at and 3 in from the edge it runs along. ACI 318-19 17.7.2.1(c) checks that side edge too, and it governs: the anchor fails." }] },
        { runs: [{ text: "SYNTHETIC CASE: every size, strength and force is typed on the block. They describe no building drawn in this model.", bold: true }] },
        { runs: [{ text: "Change c_a2_in to 12. The side edge stops governing and the anchor passes." }] },
        { runs: [{ text: "Run it: structural.aciAnchorBoltCheck gives the same answer, and structural.aciAnchorBoltBlock with documents.placeCalcBlock puts this block on a sheet." }] },
      ],
    },
    {
      type: "add_field_block", itemId: ANCHOR_EDGE_SHOWCASE_BLOCK, sheetId: ANCHOR_EDGE_SHOWCASE_SHEET, at: { x: 138, y: 20 }, textSize: 1.8,
      block: { template: "Concrete anchor bolt (ACI 318-19)", title: "ANCHOR BOLT AT A SIDE EDGE (SYNTHETIC CASE)", calc: { template: ACI_ANCHOR_BOLT_SHEET_ID, options: { ...ANCHOR_EDGE_SHOWCASE_OPTIONS } } },
    },
  ];
}
