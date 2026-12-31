/** @jest-environment node */
// SPDX-License-Identifier: Apache-2.0
/** Showcase S-547 (#446): marked beams tagged, unmarked walls left alone and named. */
import { tagLines, validateModel, type ModelState } from "@permitzip/bim-kernel";
import { createShowcaseDemoModel } from "../src/seed";
import { MISSING_MARKS_SHOWCASE_PLANS, showcaseMissingMarksRun } from "../src/seed/showcase-missing-marks";

const model: ModelState = createShowcaseDemoModel("showcase-s547");

it("tags the marked beams, names the unmarked walls and prints no question mark", () => {
  const tags = Object.values(model.elements).flatMap((e) => (e.kind === "drawing_item" && e.tag && e.ownerId.startsWith("view-s547-") ? [e.tag] : []));
  expect(tags.map((t) => tagLines(model, t)?.join(" ")).sort()).toEqual(["DT-1", "IT-1", "IT-2"]);
  expect(showcaseMissingMarksRun(model, "bare").report).toMatchObject({ outcome: "none_tagged", missingMarks: { length: 4 } });
  // The tags are there now, so a second run adds none.
  expect(showcaseMissingMarksRun(model, "marked")).toMatchObject({ commands: [], report: { outcome: "all_tagged", alreadyTagged: MISSING_MARKS_SHOWCASE_PLANS[0].ids.length } });
  expect(validateModel(model).filter((i) => i.elementIds?.some((id) => id.includes("s547")))).toEqual([]);
});
