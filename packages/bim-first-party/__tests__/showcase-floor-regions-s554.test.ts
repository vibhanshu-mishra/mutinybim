/** @jest-environment node */
import { installFirstPartyAddOns } from "@permitzip/bim-first-party";
import { planHostHoles } from "@permitzip/bim-kernel";
import { withModelStatePacks } from "@permitzip/bim-kernel/packs";
import { cfsDeckOf } from "@permitzip/bim-pack-structural";
import { createShowcaseDemoModel } from "../src/seed/showcase";
import { FLOOR_REGION_SETS, FLOOR_REGIONS_SLAB } from "../src/seed/showcase-floor-regions";

installFirstPartyAddOns();

it("frames two bays of the slab on S-554 and leaves the third, and its opening, alone", () => {
  const model = createShowcaseDemoModel("floor-regions");
  withModelStatePacks(model, () => {
    const [one, two] = FLOOR_REGION_SETS.map((id) => { const el = model.elements[id]; return el ? cfsDeckOf(model.elements, el) : null; });
    expect([one?.complete, two?.complete]).toEqual([true, true]);
    expect([one?.region?.holes, two?.region?.holes]).toEqual([[0], []]);
    // 16 ft x 18 ft less a 4 ft square opening.
    expect(Math.round((one?.region?.unframedMm2 ?? 0) / 304.8 ** 2)).toBe(272);
    const slab = model.elements[FLOOR_REGIONS_SLAB];
    expect(slab?.kind === "slab" && planHostHoles(model.elements, slab)).toHaveLength(2);
  });
});
