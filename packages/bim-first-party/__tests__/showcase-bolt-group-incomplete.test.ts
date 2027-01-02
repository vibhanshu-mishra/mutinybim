/** @jest-environment node */
// SPDX-License-Identifier: Apache-2.0
import { buildSheetSceneFor, renderFieldBlock, sceneToSvg, sheetProof, type ModelState } from "@permitzip/bim-kernel";
import { createShowcaseDemoModel } from "../src/seed";
import { BOLT_GROUP_SHOWCASE_BLOCK, BOLT_GROUP_SHOWCASE_SHEET } from "../src/seed/showcase-bolt-group-incomplete";

let model: ModelState;
beforeAll(() => {
  model = createShowcaseDemoModel("showcase-bolt-group-incomplete");
}, 300_000);

describe("S-711 bolt group with a check missing", () => {
  it("reads INCOMPLETE though it carries its load", () => {
    const item = model.elements[BOLT_GROUP_SHOWCASE_BLOCK];
    if (item?.kind !== "drawing_item" || item.shape !== "field_block" || !item.block) throw new Error("Missing the S-711 block.");
    const { text } = renderFieldBlock(model, item.block);
    expect(text).toContain("INCOMPLETE");
    expect(text).toContain("INCOMPLETE");
    expect(text).not.toContain("All checks satisfied");
  });

  it("fits the sheet", () => {
    expect(model.elements[BOLT_GROUP_SHOWCASE_SHEET]).toMatchObject({ kind: "sheet", number: "S-711" });
    expect(sheetProof(model, BOLT_GROUP_SHOWCASE_SHEET).findings).toEqual([]);
    expect(sceneToSvg(buildSheetSceneFor(model, BOLT_GROUP_SHOWCASE_SHEET, { projectName: "Showcase" }))).toContain("BOLT GROUP");
  });
});
