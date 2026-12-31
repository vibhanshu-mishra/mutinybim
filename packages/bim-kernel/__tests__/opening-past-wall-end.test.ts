/**
 * @jest-environment node
 *
 * #490: a hole meant to run past the end of its wall, for a pipe that crosses at an angle beside a corner.
 *
 * It was refused: an opening had to stand whole between its wall's ends. Now a plain opening may say so with
 * `opening.past_end`. Its size and place stay as asked, and only its own wall is cut. Everything that doesn't say so is
 * refused as before, and so is a hole that would cut none of its wall.
 */
import { canonicalJson, hostSolidBlocks, hostVoidsOf, measuredValue, type ModelState, type Opening, type Wall } from "../src";
import { element, twoLevels, type Log } from "./a13a-fixtures";

const LONG = 6000, HIGH = 2800, THICK = 200;
const END = "opening.past_end", TOP = "opening.past_top", JOIN = "opening.combine", SILL = "opening.sill_mm";

const wallFrom = (id: string, from: { x: number; y: number }, to: { x: number; y: number }) => ({
  type: "create_element", elementId: id, kind: "wall", levelId: "L1", placement: { kind: "line", start: from, end: to }, size: { thicknessMm: THICK, heightMm: HIGH },
});
/** A wall `LONG` at `deg` from east, alone unless `corner` adds one square to its start. */
function wall(deg = 0, corner = false): Log {
  const m = twoLevels("past-end-490");
  const a = (deg * Math.PI) / 180;
  const at = (s: number, off = 0) => ({ x: s * Math.cos(a) - off * Math.sin(a), y: s * Math.sin(a) + off * Math.cos(a) });
  m.ok(wallFrom("w", at(0), at(LONG)));
  if (corner) m.ok(wallFrom("c", at(0), at(0, 3000)));
  return m;
}
const hole = (id: string, s: number, widthMm: number, values: Record<string, unknown> = {}, openingType = "opening") => ({
  type: "create_hosted", elementId: id, kind: "opening", openingType, hostId: "w", s, side: 1, mark: id.toUpperCase(), size: { widthMm, heightMm: 400 }, values: { [SILL]: 1000, ...values },
});
const past = (id: string, s: number, widthMm = 400) => hole(id, s, widthMm, { [END]: true });
const setValues = (id: string, values: Record<string, unknown>) => ({ type: "set_element_values", elementIds: [id], values });
const cutM2 = (m: ModelState): number => (LONG * HIGH) / 1e6 - (measuredValue(m.elements, "w", "qto.area_net") as number);
const opening = (m: Log, id = "h"): Opening => element(m.head, id) as Opening;
/** The wall's solid, m³, joined corner and all. */
const solidM3 = (m: ModelState, id: string): number => (hostSolidBlocks(m.elements, element(m, id) as Wall, HIGH) ?? []).reduce((sum, b) => {
  const area = b.outline.reduce((twice, p, i) => { const q = b.outline[(i + 1) % b.outline.length] ?? p; return twice + p.x * q.y - q.x * p.y; }, 0) / 2;
  return sum + (Math.abs(area) * (b.z1 - b.z0)) / 1e9;
}, 0);
/** Nothing landed: the refusal's words. */
const refusedWhole = (m: Log, command: Parameters<Log["ok"]>[0]): string => {
  const was = canonicalJson(m.head);
  const why = m.refused(command);
  expect(canonicalJson(m.head)).toBe(was);
  return why;
};

describe("a hole past the end of its wall", () => {
  it("is refused without the word for it, as before", () => {
    expect(refusedWhole(wall(), hole("h", 100, 400))).toMatch(/doesn't fit there/);
    expect(refusedWhole(wall(), hole("h", 100, 400, { [END]: false }))).toMatch(/doesn't fit there/);
    expect(refusedWhole(wall(), hole("h", LONG - 100, 400))).toMatch(/doesn't fit there/);
    expect(refusedWhole(wall(), hole("h", 100, 400, { [TOP]: true }))).toMatch(/doesn't fit there/);
  });

  for (const deg of [0, 30, 45, 90, 137]) {
    it(`at either end of a wall at ${deg} degrees: whole in the record, and only the wall is cut`, () => {
      const m = wall(deg);
      m.ok(past("h", 100));
      m.ok(past("k", LONG - 100));
      expect(opening(m)).toMatchObject({ offset: 100, width: 400, hostId: "w", values: { [END]: true } });
      expect(opening(m, "k")).toMatchObject({ offset: LONG - 100, width: 400 });
      const xs = hostVoidsOf(m.head.elements, "w").map((v) => v.profile.map((p) => p.x));
      expect(Math.min(...xs.flat())).toBeCloseTo(-100, 6);
      expect(Math.max(...xs.flat())).toBeCloseTo(LONG + 100, 6);
      // 300 mm of each is in the wall.
      expect(cutM2(m.head)).toBeCloseTo((2 * 300 * 400) / 1e6, 5);
      expect(LONG * HIGH * THICK / 1e9 - solidM3(m.head, "w")).toBeCloseTo((2 * 300 * 400 * THICK) / 1e9, 5);
    });
  }

  it("may have its centre past the end, and has to cut some wall", () => {
    wall().ok(past("h", -150));
    wall().ok(past("h", LONG + 199));
    expect(refusedWhole(wall(), hole("h", -150, 400))).toMatch(/doesn't fit there/);
    expect(refusedWhole(wall(), hole("h", -150, 900, {}, "door"))).toMatch(/doesn't fit there/);
    for (const s of [-200, -199.6, -500, LONG + 200, LONG + 900]) {
      expect(refusedWhole(wall(), past("h", s))).toMatch(/wholly past the end of its wall .*would cut no wall/);
    }
  });

  it("may run past both ends of a short wall", () => {
    const m = wall();
    m.ok(past("h", LONG / 2, LONG + 200));
    expect(cutM2(m.head)).toBeCloseTo((LONG * 400) / 1e6, 9);
  });

  it("cuts its own wall at a corner, joined end and all, and never the wall it meets", () => {
    const plain = wall(0, true), m = wall(0, true);
    m.ok(past("h", 100, 600));
    expect(element(m.head, "c")).toEqual(element(plain.head, "c"));
    expect(solidM3(m.head, "c")).toBeCloseTo(solidM3(plain.head, "c"), 9);
    expect(hostVoidsOf(m.head.elements, "c")).toEqual([]);
    // From the outer corner, 100 past the line's end, no wall is left beside the hole at its height.
    const beside = (hostSolidBlocks(m.head.elements, element(m.head, "w") as Wall, HIGH) ?? [])
      .filter((b) => b.z0 < 1200 && b.z1 > 1200 && Math.min(...b.outline.map((p) => p.x)) < 399);
    expect(beside).toEqual([]);
  });

  it("is for a plain opening only, and is true or false", () => {
    for (const type of ["door", "window", "cased_opening"]) {
      expect(refusedWhole(wall(), hole("h", 3000, 900, { [END]: true }, type))).toMatch(/Only a plain opening may run past the wall's end/);
    }
    expect(refusedWhole(wall(), hole("h", 3000, 400, { [END]: "yes" }))).toMatch(/is true or false/);
  });

  it("still keeps clear of a door, and of openings that share no name", () => {
    const m = wall();
    m.ok(hole("d", 600, 900, { [SILL]: 0 }, "door"));
    expect(refusedWhole(m, hole("h", 100, 400, { [END]: true, [SILL]: 200 }))).toMatch(/door/);
    const n = wall();
    n.ok(hole("a", 400, 400));
    expect(refusedWhole(n, past("h", 100))).toMatch(/would overlap opening A/);
    n.ok(setValues("a", { [JOIN]: "pair" }));
    n.ok(hole("h", 100, 400, { [END]: true, [JOIN]: "pair" }));
  });

  it("goes with the word for the wall's top", () => {
    const m = wall();
    m.ok(hole("h", 100, 400, { [END]: true, [TOP]: true, [SILL]: HIGH - 200 }));
    expect(cutM2(m.head)).toBeCloseTo((300 * 200) / 1e6, 9);
  });
});

describe("editing one", () => {
  const made = (s = 100): Log => { const m = wall(); m.ok(past("h", s)); return m; };

  it("moves where it is asked, in and out of the wall, and not off it", () => {
    const m = made();
    m.ok({ type: "move_elements", ids: ["h"], delta: { x: -150, y: 0 } });
    expect(opening(m).offset).toBe(-50);
    m.ok({ type: "move_elements", ids: ["h"], delta: { x: 1050, y: 0 } });
    expect(opening(m).offset).toBe(1000);
    expect(refusedWhole(m, { type: "move_elements", ids: ["h"], delta: { x: -1300, y: 0 } })).toMatch(/would cut no wall; move it less far/);
  });

  it("resizes about its place, and not off the wall", () => {
    const m = made(-50);
    m.ok({ type: "set_opening_size", elementIds: ["h"], widthMm: 600, heightMm: 500 });
    expect(opening(m)).toMatchObject({ offset: -50, width: 600, height: 500 });
    refusedWhole(m, { type: "set_opening_size", elementIds: ["h"], widthMm: 100, heightMm: 500 });
  });

  it("can't take the word back while it is past the end, and can once it is clear", () => {
    const m = made();
    expect(refusedWhole(m, setValues("h", { [END]: null }))).toMatch(/hole.*end|end of/i);
    m.ok({ type: "move_elements", ids: ["h"], delta: { x: 900, y: 0 } });
    m.ok(setValues("h", { [END]: null }));
  });

  it("can be told it may, and then moved past the end", () => {
    const m = wall();
    m.ok(hole("h", 200, 400));
    m.ok(setValues("h", { [END]: true }));
    m.ok({ type: "move_elements", ids: ["h"], delta: { x: -100, y: 0 } });
    expect(opening(m).offset).toBe(100);
  });

  it("goes with its wall, and stays put when the wall's far end moves", () => {
    const m = made();
    m.ok({ type: "move_elements", ids: ["w"], delta: { x: 500, y: 300 } });
    expect(opening(m)).toMatchObject({ offset: 100, position: { x: 600, y: 300 } });
  });
});
