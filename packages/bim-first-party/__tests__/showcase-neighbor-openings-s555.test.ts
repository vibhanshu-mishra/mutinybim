// SPDX-License-Identifier: Apache-2.0
/** @jest-environment node */
import { installFirstPartyAddOns } from "@permitzip/bim-first-party";
import { withModelStatePacks } from "@permitzip/bim-kernel/packs";
import { cfsDeckOf } from "@permitzip/bim-pack-structural";
import { createShowcaseDemoModel } from "../src/seed/showcase";
import { NEIGHBOR_OPENING_FLOORS } from "../src/seed/showcase-neighbor-openings";

installFirstPartyAddOns();

it("frames both floors on S-555 with nothing through an opening", () => {
  const model = createShowcaseDemoModel("neighbor-openings");
  withModelStatePacks(model, () => {
    const [hung, shared] = NEIGHBOR_OPENING_FLOORS.map((f) => { const el = model.elements[f.set]; return el ? cfsDeckOf(model.elements, el) : null; });
    expect([hung?.complete, shared?.complete]).toEqual([true, true]);
    const carriers = (r: typeof hung) => [...new Set((r?.members ?? []).filter((m) => m.role === "trimmer").flatMap((m) => m.supports.map((s) => s.id)))].sort();
    expect(carriers(hung)).toEqual(["H-hole2", "s555-hung-e", "s555-hung-w"]);
    expect(carriers(shared)).toEqual(["H-hole2", "s555-shared-e", "s555-shared-w"]);
    // Two plies each: the shared line, the small opening's far side in two pieces, and the large one's far side.
    expect((shared?.members ?? []).filter((m) => m.role === "trimmer")).toHaveLength(8);
  });
});
