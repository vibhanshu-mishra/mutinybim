/** @jest-environment node */
// SPDX-License-Identifier: Apache-2.0
import { buildSheetSceneFor, renderFieldBlock, sceneToSvg, sheetProof, type ModelState } from "@permitzip/bim-kernel";
import { createShowcaseDemoModel } from "../src/seed";
import { WELD_GROUP_SHOWCASE_BLOCK, WELD_GROUP_SHOWCASE_SHEET } from "../src/seed/showcase-weld-group-incomplete";

let model: ModelState;
beforeAll(() => {
  model = createShowcaseDemoModel("showcase-weld-group-incomplete");
}, 300_000);

describe("S-710 weld group with a check missing", () => {
  it("reads INCOMPLETE though it carries its load", () => {
    const item = model.elements[WELD_GROUP_SHOWCASE_BLOCK];
    if (item?.kind !== "drawing_item" || item.shape !== "field_block" || !item.block) throw new Error("Missing the S-710 block.");
    const { text } = renderFieldBlock(model, item.block);
    expect(text).toContain("INCOMPLETE");
    expect(text).toContain("Base metal (Table J2.4");
    expect(text).not.toContain("All checks satisfied");
  });

  it("fits the sheet", () => {
    expect(model.elements[WELD_GROUP_SHOWCASE_SHEET]).toMatchObject({ kind: "sheet", number: "S-710" });
    expect(sheetProof(model, WELD_GROUP_SHOWCASE_SHEET).findings).toEqual([]);
    expect(sceneToSvg(buildSheetSceneFor(model, WELD_GROUP_SHOWCASE_SHEET, { projectName: "Showcase" }))).toContain("WELD GROUP");
  });
});
