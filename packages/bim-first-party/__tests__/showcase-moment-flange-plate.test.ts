/** @jest-environment node */
// SPDX-License-Identifier: Apache-2.0
import { buildSheetSceneFor, renderFieldBlock, sceneToSvg, sheetProof, type ModelState } from "@permitzip/bim-kernel";
import { createShowcaseDemoModel } from "../src/seed";
import { MOMENT_SHOWCASE_BLOCK, MOMENT_SHOWCASE_SHEET } from "../src/seed/showcase-moment-flange-plate";

let model: ModelState;
beforeAll(() => {
  model = createShowcaseDemoModel("showcase-moment-flange-plate");
}, 300_000);

describe("S-709 flange plate moment connection", () => {
  it("takes the flange force over the beam depth plus the plate", () => {
    const item = model.elements[MOMENT_SHOWCASE_BLOCK];
    if (item?.kind !== "drawing_item" || item.shape !== "field_block" || !item.block) throw new Error("Missing the S-709 block.");
    const { text } = renderFieldBlock(model, item.block);
    // 12 x 280 / (18 + 0.75) = 179.2 kip.
    expect(text).toContain("db + tp");
    expect(text).toContain("179.2");
  });

  it("fits the sheet", () => {
    expect(model.elements[MOMENT_SHOWCASE_SHEET]).toMatchObject({ kind: "sheet", number: "S-709" });
    expect(sheetProof(model, MOMENT_SHOWCASE_SHEET).findings).toEqual([]);
    expect(sceneToSvg(buildSheetSceneFor(model, MOMENT_SHOWCASE_SHEET, { projectName: "Showcase" }))).toContain("FLANGE PLATE MOMENT");
  });
});
