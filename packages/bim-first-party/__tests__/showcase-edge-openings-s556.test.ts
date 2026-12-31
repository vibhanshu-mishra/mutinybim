// SPDX-License-Identifier: Apache-2.0
/** @jest-environment node */
import { installFirstPartyAddOns } from "@permitzip/bim-first-party";
import { withModelStatePacks } from "@permitzip/bim-kernel/packs";
import { cfsDeckOf } from "@permitzip/bim-pack-structural";
import { createShowcaseDemoModel } from "../src/seed/showcase";
import { EDGE_OPENINGS_SET } from "../src/seed/showcase-edge-openings";

installFirstPartyAddOns();

it("frames the four openings on S-556, three of them against an edge", () => {
  const model = createShowcaseDemoModel("edge-openings");
  withModelStatePacks(model, () => {
    const el = model.elements[EDGE_OPENINGS_SET];
    const r = el ? cfsDeckOf(model.elements, el) : null;
    expect(r?.complete).toBe(true);
    expect(r?.openings).toHaveLength(4);
    const on = (id: string) => [...new Set((r?.members ?? []).filter((m) => m.role === "header" && m.openingId === id).flatMap((m) => m.supports.map((s) => s.id)))].sort();
    expect([on("hole1"), on("hole2"), on("hole4")]).toEqual([["hole1-trimmer-b", "s556-w-south"], ["hole2-trimmer-b", "s556-w-south"], ["hole4-trimmer-a", "hole4-trimmer-b"]]);
    expect(r?.findings.filter((f) => f.code === "opening-on-support")).toHaveLength(4);
  });
});
