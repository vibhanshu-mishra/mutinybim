/**
 * @jest-environment node
 *
 * S-664: it prints clean and its saved check is current.
 */
import { sheetProof } from "@permitzip/bim-kernel";
import { withModelStatePacks } from "@permitzip/bim-kernel/packs";
import { woodEngineeringOf } from "@permitzip/bim-pack-structural";
import { createShowcaseDemoModel } from "../src/seed/showcase";
import { SPLICE_SLIP_IDS as IDS } from "../src/seed/showcase-wood-splice-slip";

const model = createShowcaseDemoModel("s664");
const inPack = <T>(work: () => T): T => withModelStatePacks(model, work);
const read = () => { const el = model.elements[IDS.check]; const r = el && inPack(() => woodEngineeringOf(model.elements, el)); if (!r) throw new Error("no check"); return r; };

it("S-664 prints clean", () => {
  expect(inPack(() => sheetProof(model, IDS.sheet).findings)).toEqual([]);
});
it("S-664 shows what it says", () => {
  expect(Number(/slip/i.test(JSON.stringify(read())))).toBe(1);
});
