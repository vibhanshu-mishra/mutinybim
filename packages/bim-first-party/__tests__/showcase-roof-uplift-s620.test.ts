/**
 * @jest-environment node
 *
 * Showcase S-620: stated wind uplift on S-611's house carried to its footings,
 * and the connectors checked for it. The sheet prints clean.
 */
import { createShowcaseDemoModel } from "../src/seed/showcase";
import { ROOF_UPLIFT_IDS as IDS, ROOF_UPLIFT_SHEET_S620 } from "../src/seed/showcase-roof-uplift";
import { playCopy, sheetProof } from "@permitzip/bim-kernel";
import { withModelStatePacks } from "@permitzip/bim-kernel/packs";
import { connectorSetOf, roofUpliftOf } from "@permitzip/bim-pack-structural";

const model = createShowcaseDemoModel("showcase-s620");
const inPack = <T>(f: () => T): T => withModelStatePacks(model, f);

describe("Showcase S-620", () => {
  it("prints clean", () => {
    expect(inPack(() => sheetProof(model, ROOF_UPLIFT_SHEET_S620).findings)).toEqual([]);
  });
  it("carries every pound to a footing", () => {
    const r = inPack(() => roofUpliftOf(model.elements, model.elements[IDS.uplift]!)!);
    expect(r.complete).toBe(true);
    for (const b of r.balance) expect(b.rows[1]!.wind).toBeCloseTo(b.rows[0]!.wind, 2);
    expect(new Set(r.findings.map((f) => f.code))).toEqual(new Set(["footing-lifts"]));
  });
  it("has every connection chosen and passing", () => {
    const c = inPack(() => connectorSetOf(model.elements, model.elements[IDS.set]!)!);
    expect(c.connections.map((x) => [x.id, x.status, x.choice])).toEqual([["UP1", "ok", "current"], ["UP2", "ok", "current"], ["UP3", "ok", "current"], ["UP4", "ok", "current"]]);
    expect(c.findings.filter((f) => f.severity === "error")).toEqual([]);
  });
  it("gives a guest none of the stated loads or products", () => {
    const guest = inPack(() => playCopy(model)).model.elements;
    expect(JSON.stringify([guest[IDS.uplift] ?? null, guest[IDS.set] ?? null])).not.toMatch(/SYN-|Synthetic|capacit|psf/);
  });
});
