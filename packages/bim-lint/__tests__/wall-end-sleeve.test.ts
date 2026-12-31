/**
 * @jest-environment node
 *
 * #490 in the checks: a pipe that crosses at an angle beside a wall's corner, through a hole that runs past the wall's
 * end. It is a hole for the pipe, not a misplaced opening. It still says the wall's end is cut, and a second wall the
 * pipe hits is still a clash.
 */
import { withUpgradePolicy, type BimElement, type ModelState } from "@permitzip/bim-kernel";
import { twoLevels } from "../../bim-kernel/__tests__/a13a-fixtures";
import { config, engineFor } from "./fixtures";

type Raw = { readonly type: string } & Readonly<Record<string, unknown>>;
const wall = (elementId: string, end: { x: number; y: number }): Raw => ({
  type: "create_element", elementId, kind: "wall", levelId: "L1", placement: { kind: "line", start: { x: 0, y: 0 }, end }, size: { thicknessMm: 200, heightMm: 2800 },
});
/** A 45 degree pipe whose centre crosses wall w's line `s` from the corner. */
const pipe = (s: number): Raw => ({
  type: "route_run", idPrefix: "p", levelId: "L1", domain: "pipe", size: { shape: "pipe", nominalMm: 101.6, material: "copper" }, elevationMm: 1500,
  system: { id: "cw", kind: "domestic_cold_water", name: "Cold water" }, points: [{ x: s - 900, y: -900 }, { x: s + 900, y: 900 }],
});
const sleeve = (s: number, diameter = 380, values: object = { "opening.past_end": true }, hostId = "w", elementId = "s"): Raw => ({
  type: "create_hosted", elementId, kind: "opening", openingType: "opening", hostId, s, side: 1, mark: elementId.toUpperCase(), size: { widthMm: diameter, heightMm: diameter },
  values: { "opening.sill_mm": 1500 - diameter / 2, "opening.shape": "round", ...values },
});
const model = (...commands: Raw[]): ModelState => withUpgradePolicy(() => true, () => {
  const m = twoLevels("wall-end-490");
  for (const c of [wall("w", { x: 6000, y: 0 }), wall("z", { x: 0, y: 3000 }), ...commands]) m.ok(c);
  return m.head;
});
const found = (m: ModelState) => engineFor(m).check({ config: config(), onlyRules: ["clash-hard", "penetration", "envelope-opening-geometry", "envelope-opening-past-end"] })
  .map((f) => ({ rule: f.rule, severity: f.severity, elementIds: f.elementIds, message: f.message }));

describe("a pipe at an angle beside a corner", () => {
  it("clashes with the wall without a hole", () => {
    expect(found(model(pipe(180)))).toMatchObject([{ rule: "clash-hard", elementIds: expect.arrayContaining(["w"]) }]);
  });

  it("goes through a hole that runs past the end, and the cut end is a warning", () => {
    const out = found(model(pipe(180), sleeve(180)));
    expect(out.map((f) => f.rule).sort()).toEqual(["envelope-opening-past-end", "penetration"]);
    expect(out.find((f) => f.rule === "envelope-opening-past-end")).toMatchObject({ severity: "warning", elementIds: ["s", "w"], message: expect.stringMatching(/runs .* past the start of .*, so that end of the wall is cut through there/) });
  });

  it("still clashes with the wall it meets when it hits that too", () => {
    const out = found(model(pipe(150), sleeve(150))).filter((f) => f.rule === "clash-hard");
    expect(out).toHaveLength(1);
    expect(out[0]?.elementIds).toContain("z");
    // A hole of its own clears it: the pipe crosses that wall's line 150 before its start.
    const both = found(model(pipe(150), sleeve(150), sleeve(-150, 380, { "opening.past_end": true }, "z", "t")));
    expect(both.filter((f) => f.rule === "clash-hard")).toEqual([]);
    expect(both.filter((f) => f.rule === "envelope-opening-past-end")).toHaveLength(2);
  });

  it("still clashes when the hole is too small", () => {
    expect(found(model(pipe(180), sleeve(180, 340))).filter((f) => f.rule === "clash-hard")).toHaveLength(1);
  });

  it("says nothing of the end when an allowed hole stands clear of it", () => {
    expect(found(model(sleeve(3000)))).toEqual([]);
  });

  it("one past the end that never asked for it, or that cuts nothing, is still an error", () => {
    const edited = (change: object, values: object): ModelState => {
      const m = model(sleeve(180));
      const el = m.elements.s as BimElement & { values?: Record<string, unknown> };
      return { ...m, elements: { ...m.elements, s: { ...el, ...change, values: { ...el.values, ...values } } as BimElement } };
    };
    const errors = (m: ModelState) => found(m).filter((f) => f.rule === "envelope-opening-geometry").map((f) => f.message);
    expect(errors(edited({}, { "opening.past_end": undefined }))).toEqual([expect.stringMatching(/extends past .* ends/)]);
    expect(errors(edited({ offset: -400 }, {}))).toEqual([expect.stringMatching(/extends past .* ends/)]);
  });
});
