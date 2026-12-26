/**
 * @jest-environment node
 *
 * Showcase S-625: S-624's footings measured against sloping ground, and its
 * sill bolts. The sheet prints clean and nothing is left unchecked.
 */
import { createShowcaseDemoModel } from "../src/seed/showcase";
import { FOUNDATION_DEPTH_IDS, FOUNDATION_DEPTH_SHEET_ID_S618 } from "../src/seed/showcase-foundation-depth";
import { executeCommand, playCopy, sheetProof, updatePlayCopy, withUpgradePolicy, type Command, type ModelState } from "@permitzip/bim-kernel";
import { withModelStatePacks } from "@permitzip/bim-kernel/packs";
import { DEFAULT_LINT_CONFIG, LintEngine } from "@permitzip/bim-lint";
import { FOUNDATION_BOLTS_DRAWN_KEY, foundationDepthOf, readDrawnBolts } from "@permitzip/bim-pack-structural";

const model = createShowcaseDemoModel("showcase-s618");
const read = withModelStatePacks(model, () => foundationDepthOf(model.elements, model.elements[FOUNDATION_DEPTH_IDS.review]!)!);

describe("Showcase S-625", () => {
  it("prints clean", () => {
    expect(withModelStatePacks(model, () => sheetProof(model, FOUNDATION_DEPTH_SHEET_ID_S618).findings)).toEqual([]);
  });
  it("makes the ground from its own four corners, not the campus grading", () => {
    for (const id of [FOUNDATION_DEPTH_IDS.undisturbed, FOUNDATION_DEPTH_IDS.finished]) expect(model.elements[id]).toMatchObject({ faces: { length: 2 } });
  });
  it("measures the ground at the footing, by hand", () => {
    // The undisturbed ground falls 12 in over 60 ft from x = -8 ft. S617-F1 stops at the garden strip, x = 36 ft: 2 + 44 / 5 = 10.8 in down.
    // Its strip bottom is 32 in down.
    const f1 = read.footings.find((f) => f.id === "s617-f-south")!;
    expect(f1.bottomMm / 25.4).toBeCloseTo(-32, 6);
    expect(-(f1.lowestGradeMm ?? 0) / 25.4).toBeCloseTo(10.8, 1);
    expect((f1.coverMm ?? 0) / 25.4).toBeCloseTo(21.2, 1);
    expect(read.complete).toBe(true);
    expect(read.footings.every((f) => f.frost.status === "met" || f.frost.status === "excepted")).toBe(true);
  });
  it("puts every bolt in the stem wall", () => {
    expect(read.bolts.length).toBeGreaterThan(8);
    expect(read.bolts.every((b) => b.intoId?.startsWith("s617-s-"))).toBe(true);
  });
  it("gives a guest where the bolts are and none of the site's words", () => {
    const guest = withModelStatePacks(model, () => playCopy(model)).model.elements[FOUNDATION_DEPTH_IDS.review]!;
    expect(readDrawnBolts(guest)).toHaveLength(read.bolts.length);
    expect(guest.kind === "component" && Object.keys(guest.values ?? {})).toEqual([FOUNDATION_BOLTS_DRAWN_KEY]);
  });
  it("moves a guest's bolts when a door is cut in the wall", () => {
    withModelStatePacks(model, () => {
      const door: Command = { type: "create_hosted", elementId: "s618-test-door", kind: "opening", openingType: "door", hostId: FOUNDATION_DEPTH_IDS.walls[0], s: 3600, side: 1, size: { widthMm: 1800, heightMm: 2100 } } as Command;
      const done = withUpgradePolicy(() => true, () => executeCommand(model, door));
      if (!done.ok) throw new Error(done.error.message);
      const kept = updatePlayCopy(playCopy(model), done.model, ["s618-test-door"])?.copy;
      const drawn = (m: ModelState) => readDrawnBolts(m.elements[FOUNDATION_DEPTH_IDS.review]!);
      const fresh = drawn(playCopy(done.model).model);
      expect(fresh).not.toEqual(drawn(playCopy(model).model));
      expect(kept && drawn(kept.model)).toEqual(fresh);
    });
  });
  it("has no check against it", () => {
    const alone: ModelState = { ...model, elements: Object.fromEntries(Object.entries(model.elements).filter(([id, e]) => id.startsWith("s617-") || id.startsWith("s618-") || e.kind === "level" || e.kind === "determination")) };
    const found = withModelStatePacks(alone, () => { const e = new LintEngine(); e.build(alone, []); return e.check({ config: DEFAULT_LINT_CONFIG }).filter((f) => f.rule.startsWith("struct.") && f.elementIds.some((id) => id.startsWith("s61"))); });
    expect(found.map((f) => `${f.rule}: ${f.message}`)).toEqual([]);
  });
});
