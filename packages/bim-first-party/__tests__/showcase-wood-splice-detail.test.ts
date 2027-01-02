/**
 * @jest-environment node
 *
 * S-668: it prints clean and shows what it says.
 */
import { sheetProof } from "@permitzip/bim-kernel";
import { withModelStatePacks } from "@permitzip/bim-kernel/packs";
import { buildSheetSceneFor, sceneToSvg } from "@permitzip/bim-kernel";
import { createShowcaseDemoModel } from "../src/seed/showcase";
import { SPLICE_DETAIL_IDS as IDS } from "../src/seed/showcase-wood-splice-detail";

const model = createShowcaseDemoModel("s668");
const inPack = <T>(work: () => T): T => withModelStatePacks(model, work);

it("S-668 prints clean", () => {
  expect(inPack(() => sheetProof(model, IDS.sheet).findings)).toEqual([]);
});
it("draws the fasteners in its viewport", () => {
  const svg = inPack(() => sceneToSvg(buildSheetSceneFor(model, IDS.sheet, { projectName: "Showcase" })));
  expect(svg).toContain("LAP DETAIL: 6 NAIL");
});
