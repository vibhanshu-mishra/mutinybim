/** @jest-environment node */
// SPDX-License-Identifier: Apache-2.0
import { buildSheetSceneFor, renderFieldBlock, sceneToSvg, sheetProof, type ModelState } from "@permitzip/bim-kernel";
import { createShowcaseDemoModel } from "../src/seed";
import { ANCHOR_EDGE_SHOWCASE_BLOCK, ANCHOR_EDGE_SHOWCASE_SHEET } from "../src/seed/showcase-anchor-edge-shear";

let model: ModelState;
beforeAll(() => {
  model = createShowcaseDemoModel("showcase-anchor-edge-shear");
}, 300_000);

describe("S-706 anchor shear at a side edge", () => {
  it("fails on the edge the shear runs along", () => {
    const item = model.elements[ANCHOR_EDGE_SHOWCASE_BLOCK];
    if (item?.kind !== "drawing_item" || item.shape !== "field_block" || !item.block) throw new Error("Missing the S-706 block.");
    const { text } = renderFieldBlock(model, item.block);
    expect(text).toContain("parallel to side edge");
    // 2 x 0.70 x 9 sqrt(4,000) x 3^1.5 = 4.14 kip.
    expect(text).toContain("4.14");
    expect(text).toContain("FAIL");
  });

  it("fits the sheet", () => {
    expect(model.elements[ANCHOR_EDGE_SHOWCASE_SHEET]).toMatchObject({ kind: "sheet", number: "S-706" });
    expect(sheetProof(model, ANCHOR_EDGE_SHOWCASE_SHEET).findings).toEqual([]);
    expect(sceneToSvg(buildSheetSceneFor(model, ANCHOR_EDGE_SHOWCASE_SHEET, { projectName: "Showcase" })).toUpperCase()).toContain("SIDE EDGE");
  });
});
