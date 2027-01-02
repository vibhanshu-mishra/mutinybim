/**
 * @jest-environment node
 *
 * S-669: it prints clean and shows what it says.
 */
import { sheetProof } from "@permitzip/bim-kernel";
import { withModelStatePacks } from "@permitzip/bim-kernel/packs";
import { buildSheetSceneFor, sceneToSvg } from "@permitzip/bim-kernel";
import { createShowcaseDemoModel } from "../src/seed/showcase";
import { PIECE_HOLES_IDS as IDS } from "../src/seed/showcase-wood-piece-holes";

const model = createShowcaseDemoModel("s669");
const inPack = <T>(work: () => T): T => withModelStatePacks(model, work);

it("S-669 prints clean", () => {
  expect(inPack(() => sheetProof(model, IDS.sheet).findings)).toEqual([]);
});
it("draws holes with their place in words", () => {
  const svg = inPack(() => sceneToSvg(buildSheetSceneFor(model, IDS.sheet, { projectName: "Showcase" })));
  expect(svg.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").toUpperCase()).toContain("FROM THE FIRST");
});
