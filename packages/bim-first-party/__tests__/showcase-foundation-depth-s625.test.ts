/**
 * @jest-environment node
 *
 * Showcase S-625: S-624's footings measured against sloping ground, and its
 * sill bolts. The sheet prints clean and nothing is left unchecked.
 */
import { createShowcaseDemoModel } from "../src/seed/showcase";
import { FOUNDATION_DEPTH_IDS, FOUNDATION_DEPTH_SHEET_ID_S618 } from "../src/seed/showcase-foundation-depth";
import { buildSheetBaseScene, executeCommand, playCopy, sheetProof, updatePlayCopy, withUpgradePolicy, type Command, type ModelState } from "@permitzip/bim-kernel";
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
    for (const id of [FOUNDATION_DEPTH_IDS.undisturbed, FOUNDATION_DEPTH_IDS.finished]) expect(model.elements[id]).toMatchObject({ faces: { length: 18 } });
  });
  it("measures the ground at the footing, by hand", () => {
    // The undisturbed ground falls 12 in over 60 ft from x = -8 ft. S624-F1 stops at the garden strip, x = 36 ft: 44 / 5 = 8.8 in down.
    // Its strip bottom is 32 in down.
    const f1 = read.footings.find((f) => f.id === "s617-f-south")!;
    expect(f1.bottomMm / 25.4).toBeCloseTo(-32, 6);
    expect(-(f1.lowestGradeMm ?? 0) / 25.4).toBeCloseTo(8.8, 1);
    expect((f1.coverMm ?? 0) / 25.4).toBeCloseTo(23.2, 1);
    expect(read.complete).toBe(true);
    expect(read.footings.every((f) => f.frost.status === "met" || f.frost.status === "excepted")).toBe(true);
  });
  it("sees the bank to the south, and that every footing is far enough from it", () => {
    // 3 ft high: a third is 12 in. Level with S624-F4's bottom, 26 in below the finished ground, the bank is 30 ft + 26 / 6 out from y = 0.
    // F4 starts at y = 8 in, where F1 runs through under it.
    const f4 = read.footings.find((f) => f.id === "s617-f-west")!;
    expect(f4.slope.worst).toMatchObject({ kind: "descending", open: false });
    expect(f4.slope.worst!.requiredMm / 25.4).toBeCloseTo(12, 6);
    expect(f4.slope.worst!.distanceMm / 304.8).toBeGreaterThan(30 + 26 / 6 - 0.67 - 0.05);
    expect(read.footings.filter((f) => f.place === "exterior").every((f) => f.slope.status === "met")).toBe(true);
    expect(read.unreviewed).toEqual([]);
  });
  it("draws the ground and the measured depth in the section", () => {
    const scene = JSON.stringify(withModelStatePacks(model, () => buildSheetBaseScene(model, FOUNDATION_DEPTH_SHEET_ID_S618, { projectName: "Showcase" })));
    // At the cut, y = 6 ft, the east strip's outside face is 36 ft 8 in along: 32 - 44.667 / 5 = 23.07 in.
    expect(scene).toContain("1'-11 1/16");
  });
  it("passes every bolt under its stated load", () => {
    expect(read.bolts.every((b) => b.checks.length > 0 && b.checks.every((c) => c.status === "met"))).toBe(true);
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
  it("has no check against it but the framing at the bay and the wing wall, which meet a corner at an angle", () => {
    const alone: ModelState = { ...model, elements: Object.fromEntries(Object.entries(model.elements).filter(([id, e]) => id.startsWith("s617-") || id.startsWith("s618-") || e.kind === "level" || e.kind === "determination")) };
    const found = withModelStatePacks(alone, () => { const e = new LintEngine(); e.build(alone, []); return e.check({ config: DEFAULT_LINT_CONFIG }).filter((f) => f.rule.startsWith("struct.") && f.elementIds.some((id) => id.startsWith("s61"))); });
    expect(found.filter((f) => !(f.rule === "struct.wall_framing_review" && f.message.includes("with no corner or tee assembly"))).map((f) => `${f.rule}: ${f.message}`)).toEqual([]);
    expect(found).toHaveLength(3);
  });
});
