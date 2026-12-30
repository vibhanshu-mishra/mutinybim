/** @jest-environment node */
// SPDX-License-Identifier: Apache-2.0
/** Showcase S-546 (#445): tags that ask for mark and size print the grid mark over the size; a column with none keeps its size key. */
import { buildSheetSceneFor, tagLines, validateModel, type ModelState } from "@permitzip/bim-kernel";
import { createShowcaseDemoModel } from "../src/seed";
import { COLUMN_TAG_SHOWCASE_PLANS, COLUMN_TAG_SHOWCASE_SHEET, COLUMN_TAG_SHOWCASE_STYLE } from "../src/seed/showcase-column-tag-size";

const model: ModelState = createShowcaseDemoModel("showcase-s546");

it("names each tagged column from the grid, whatever mark is stored on it", () => {
  const read = COLUMN_TAG_SHOWCASE_PLANS.flatMap((p) => p.ids).map((elementId) => tagLines(model, { elementId, template: "auto", leader: false, styleId: COLUMN_TAG_SHOWCASE_STYLE })?.join(" "));
  expect(read).toEqual(["C1A W10x33", "C1B W10x33", "C1C W10x33", "C2A W10x33", "C2C W10x33", "CX2XA 16x16", "CX3XA 16x16", "CX3XB 16x16"]);
  expect(validateModel(model).filter((i) => i.elementIds?.some((id) => id.includes("s546")))).toEqual([]);
});

it("draws them on the sheet, and the untagged column by its size", () => {
  const scene = buildSheetSceneFor(model, COLUMN_TAG_SHOWCASE_SHEET, { projectName: "Showcase" });
  const words = scene.primitives.flatMap((p) => (p.kind === "text" ? [p.text.toUpperCase()] : []));
  expect(words).toEqual(expect.arrayContaining(["C1A", "C2C", "CX3XB", "16X16"]));
  expect(words.filter((w) => w === "W10X33")).toHaveLength(6);
  expect(words).not.toContain("C2B");
});
