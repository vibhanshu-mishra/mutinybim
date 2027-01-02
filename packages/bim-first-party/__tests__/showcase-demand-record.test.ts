/** @jest-environment node */
// SPDX-License-Identifier: Apache-2.0
import { buildSheetSceneFor, renderFieldBlock, sceneToSvg, sheetProof, type ModelState } from "@permitzip/bim-kernel";
import { createShowcaseDemoModel } from "../src/seed";
import { DEMAND_SHOWCASE_BLOCK, DEMAND_SHOWCASE_SHEET } from "../src/seed/showcase-demand-record";

let model: ModelState;
beforeAll(() => {
  model = createShowcaseDemoModel("showcase-demand-record");
}, 300_000);

describe("S-712 demand record and status", () => {
  it("prints the record and reads INCOMPLETE with compression left out", () => {
    const item = model.elements[DEMAND_SHOWCASE_BLOCK];
    if (item?.kind !== "drawing_item" || item.shape !== "field_block" || !item.block) throw new Error("Missing the S-712 block.");
    const { text } = renderFieldBlock(model, item.block);
    for (const part of ["1.2D + 1.0W", "INCOMPLETE"]) expect(text).toContain(part);
  });

  it("fits the sheet", () => {
    expect(model.elements[DEMAND_SHOWCASE_SHEET]).toMatchObject({ kind: "sheet", number: "S-712" });
    expect(sheetProof(model, DEMAND_SHOWCASE_SHEET).findings).toEqual([]);
    expect(sceneToSvg(buildSheetSceneFor(model, DEMAND_SHOWCASE_SHEET, { projectName: "Showcase" }))).toContain("DEMAND RECORD");
  });
});
