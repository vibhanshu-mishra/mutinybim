// SPDX-License-Identifier: Apache-2.0
/** @jest-environment node */
import { buildSheetSceneFor, sceneToSvg, sheetProof } from "@permitzip/bim-kernel";
import { createShowcaseDemoModel, showcaseInUnits } from "../src/seed/showcase";
import { CONDENSATE_SLOPE as M412 } from "../src/seed/showcase-condensate-slope";

it("M-412 draws condensate at 1 percent beside the usual 2", () => {
  const model = createShowcaseDemoModel();
  const scene = buildSheetSceneFor(model, M412.sheetId, { projectName: "Showcase", traceSources: true }), svg = sceneToSvg(scene);
  // Both pipes draw: a plumbing view would leave condensate out.
  expect(scene.primitives.some((p) => String(p.source?.elementId).startsWith(M412.least))).toBe(true);
  expect(scene.primitives.some((p) => String(p.source?.elementId).startsWith(M412.usual))).toBe(true);
  if (process.env.WRITE_SHEET) require("node:fs").writeFileSync(process.env.WRITE_SHEET, svg);
  expect(svg).toMatch(/2\.1 percent/i);
  for (const units of ["imperial", "metric"] as const) expect(sheetProof(showcaseInUnits(model, units), M412.sheetId).findings.filter((f) => f.kind !== "unit_leak" || f.source !== "nominal")).toEqual([]);
});
