/**
 * @jest-environment node
 *
 * S-670: it prints clean and shows what it says.
 */
import { sheetProof } from "@permitzip/bim-kernel";
import { withModelStatePacks } from "@permitzip/bim-kernel/packs";
import { buildSheetSceneFor, sceneToSvg } from "@permitzip/bim-kernel";
import { createShowcaseDemoModel } from "../src/seed/showcase";
import { JOIST_DIRECTION_IDS as IDS } from "../src/seed/showcase-wood-joist-direction";

const model = createShowcaseDemoModel("s670");
const inPack = <T>(work: () => T): T => withModelStatePacks(model, work);

it("S-670 prints clean", () => {
  expect(inPack(() => sheetProof(model, IDS.sheet).findings)).toEqual([]);
});
it("says the framing runs the other way", () => {
  const svg = inPack(() => sceneToSvg(buildSheetSceneFor(model, IDS.sheet, { projectName: "Showcase" })));
  expect(svg.toUpperCase()).toContain("STATED PARALLEL, FRAMED");
});
