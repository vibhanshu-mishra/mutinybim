// SPDX-License-Identifier: Apache-2.0
/** @jest-environment node */
import { buildSheetSceneFor, sceneToSvg, sheetProof } from "@permitzip/bim-kernel";
import { createShowcaseDemoModel, showcaseInUnits } from "../src/seed/showcase";
import { SWITCHGEAR_FEEDERS } from "../src/seed/showcase-switchgear-feeders";

it("E-160 joins two feeders to two connections of one section", () => {
  const model = createShowcaseDemoModel(), gear = model.elements[SWITCHGEAR_FEEDERS.gearId];
  expect(gear?.kind === "part" ? Object.keys(gear.links ?? {}).sort() : null).toEqual(["feeder_1", "feeder_2"]);
  const svg = sceneToSvg(buildSheetSceneFor(model, SWITCHGEAR_FEEDERS.sheetId, { projectName: "Showcase" }));
  if (process.env.WRITE_SHEET) require("node:fs").writeFileSync(process.env.WRITE_SHEET, svg);
  expect(svg).toMatch(/Joined/i);
  for (const units of ["imperial", "metric"] as const) expect(sheetProof(showcaseInUnits(model, units), SWITCHGEAR_FEEDERS.sheetId).findings.filter((f) => f.kind !== "unit_leak" || f.source !== "nominal")).toEqual([]);
});
