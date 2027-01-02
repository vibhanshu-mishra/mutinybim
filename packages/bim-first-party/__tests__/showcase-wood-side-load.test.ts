/**
 * @jest-environment node
 *
 * S-663: it prints clean and its saved check is current.
 */
import { sheetProof } from "@permitzip/bim-kernel";
import { withModelStatePacks } from "@permitzip/bim-kernel/packs";
import { woodEngineeringOf } from "@permitzip/bim-pack-structural";
import { createShowcaseDemoModel } from "../src/seed/showcase";
import { SIDE_LOAD_IDS as IDS } from "../src/seed/showcase-wood-side-load";

const model = createShowcaseDemoModel("s663");
const inPack = <T>(work: () => T): T => withModelStatePacks(model, work);
const read = () => { const el = model.elements[IDS.check]; const r = el && inPack(() => woodEngineeringOf(model.elements, el)); if (!r) throw new Error("no check"); return r; };

it("S-663 prints clean", () => {
  expect(inPack(() => sheetProof(model, IDS.sheet).findings)).toEqual([]);
});
it("S-663 shows what it says", () => {
  expect(read()).toMatchObject({ status: "passes", stale: false });
});
