/**
 * @jest-environment node
 *
 * S-667: it prints clean and shows what it says.
 */
import { sheetProof } from "@permitzip/bim-kernel";
import { withModelStatePacks } from "@permitzip/bim-kernel/packs";
import { woodFabricationOf } from "@permitzip/bim-pack-structural";
import { WOOD_PIECES_IDS } from "../src/seed/showcase-wood-pieces";
import { createShowcaseDemoModel } from "../src/seed/showcase";
import { SPLICE_ON_PIECE_IDS as IDS } from "../src/seed/showcase-wood-splice-on-piece";

const model = createShowcaseDemoModel("s667");
const inPack = <T>(work: () => T): T => withModelStatePacks(model, work);

it("S-667 prints clean", () => {
  expect(inPack(() => sheetProof(model, IDS.sheet).findings)).toEqual([]);
});
it("names the check on one mark", () => {
  const roof = model.elements[WOOD_PIECES_IDS.roof]!;
  const pieces = inPack(() => woodFabricationOf(model.elements, roof))!.pieces;
  expect(pieces.flatMap((p) => p.splices)).toEqual([expect.stringMatching(/^Rafter lap in .*: /)]);
});
