/** @jest-environment node */
import { installFirstPartyAddOns } from "@permitzip/bim-first-party";
import { withModelStatePacks } from "@permitzip/bim-kernel/packs";
import { cfsDeckOf } from "@permitzip/bim-pack-structural";
import { createShowcaseDemoModel } from "../src/seed/showcase";
import { MANY_WALLS, MANY_WALLS_SET } from "../src/seed/showcase-many-walls";

installFirstPartyAddOns();

it("frames the floor of S-553 on all 27 of its walls", () => {
  const model = createShowcaseDemoModel("many-walls");
  withModelStatePacks(model, () => {
    const read = cfsDeckOf(model.elements, model.elements[MANY_WALLS_SET]!);
    expect(read?.complete).toBe(true);
    expect(new Set(read?.members.flatMap((m) => m.supports.map((s) => s.id)))).toEqual(new Set(MANY_WALLS));
  });
});
