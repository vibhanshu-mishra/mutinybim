/** @jest-environment node */
// SPDX-License-Identifier: Apache-2.0
import { buildSheetSceneFor, renderFieldBlock, sceneToSvg, sheetProof, type ModelState } from "@permitzip/bim-kernel";
import { createShowcaseDemoModel } from "../src/seed";
import { GUSSET_SHOWCASE_BLOCK, GUSSET_SHOWCASE_SHEET } from "../src/seed/showcase-gusset-shear-lag";

let model: ModelState;
beforeAll(() => {
  model = createShowcaseDemoModel("showcase-gusset-shear-lag");
}, 300_000);

describe("S-708 welded brace shear lag", () => {
  it("fails on brace rupture with Table D3.1 Case 4", () => {
    const item = model.elements[GUSSET_SHOWCASE_BLOCK];
    if (item?.kind !== "drawing_item" || item.shape !== "field_block" || !item.block) throw new Error("Missing the S-708 block.");
    const { text } = renderFieldBlock(model, item.block);
    expect(text).toContain("table_d3_1_case_4");
    // U = 3(8)^2/(3(8)^2 + 4^2) x (1 - 0.947/8) = 0.8138; 0.75 x 65 x 0.8138 x 5.36 = 212.7 kip.
    expect(text).toContain("212.65");
    expect(text).toContain("FAIL");
  });

  it("fits the sheet", () => {
    expect(model.elements[GUSSET_SHOWCASE_SHEET]).toMatchObject({ kind: "sheet", number: "S-708" });
    expect(sheetProof(model, GUSSET_SHOWCASE_SHEET).findings).toEqual([]);
    expect(sceneToSvg(buildSheetSceneFor(model, GUSSET_SHOWCASE_SHEET, { projectName: "Showcase" }))).toContain("GUSSET BRACE CHECK");
  });
});
