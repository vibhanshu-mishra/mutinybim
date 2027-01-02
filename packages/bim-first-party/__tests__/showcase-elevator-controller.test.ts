// SPDX-License-Identifier: Apache-2.0
/** @jest-environment node */
import { buildSheetSceneFor, sceneToSvg, sheetProof } from "@permitzip/bim-kernel";
import { createShowcaseDemoModel, showcaseInUnits } from "../src/seed/showcase";
import { ELEVATOR_CONTROLLER as E161 } from "../src/seed/showcase-elevator-controller";

it("E-161 feeds the elevator through a controller joined on both sides", () => {
  const model = createShowcaseDemoModel(), part = model.elements[E161.controller];
  expect(part?.kind === "part" ? Object.keys(part.links ?? {}).sort() : null).toEqual(["line", "load"]);
  expect(part?.kind === "part" ? part.served : null).toEqual({ line: "e161-c1" });
  const svg = sceneToSvg(buildSheetSceneFor(model, E161.sheetId, { projectName: "Showcase" }));
  if (process.env.WRITE_SHEET) require("node:fs").writeFileSync(process.env.WRITE_SHEET, svg);
  expect(svg).toMatch(/Joined/i);
  for (const units of ["imperial", "metric"] as const) expect(sheetProof(showcaseInUnits(model, units), E161.sheetId).findings.filter((f) => f.kind !== "unit_leak" || f.source !== "nominal")).toEqual([]);
});
