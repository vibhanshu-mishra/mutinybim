/**
 * @jest-environment node
 *
 * S-665: it prints clean and its saved check is current.
 */
import { sheetProof } from "@permitzip/bim-kernel";
import { withModelStatePacks } from "@permitzip/bim-kernel/packs";
import { woodEngineeringOf } from "@permitzip/bim-pack-structural";
import { createShowcaseDemoModel } from "../src/seed/showcase";
import { TRUSS_CREEP_IDS as IDS } from "../src/seed/showcase-wood-truss-creep";

const model = createShowcaseDemoModel("s665");
const inPack = <T>(work: () => T): T => withModelStatePacks(model, work);
const read = () => { const el = model.elements[IDS.check]; const r = el && inPack(() => woodEngineeringOf(model.elements, el)); if (!r) throw new Error("no check"); return r; };

it("S-665 prints clean", () => {
  expect(inPack(() => sheetProof(model, IDS.sheet).findings)).toEqual([]);
});
it("S-665 shows what it says", () => {
  expect(JSON.stringify(read())).toMatch(/for creep/);
});
