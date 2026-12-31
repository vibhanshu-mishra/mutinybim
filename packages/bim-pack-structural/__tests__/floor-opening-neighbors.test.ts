// SPDX-License-Identifier: Apache-2.0
/** @jest-environment node */
import { frameFloor, type FloorFramingInput, type FloorMember, type FloorOpeningInput, type FloorStock } from "../src/wood-floor/floor-framing-members";

/** Issue 497: a trimmer that would run through another opening. The floor is 40 ft along the joists and 20 ft across, in inches here. */
const IN = 25.4;
const stock = (label: string, widthIn: number, depthIn: number): FloorStock => ({ label, widthMm: widthIn * IN, depthMm: depthIn * IN, plies: 1, kind: "sawn" });
const x2x10 = stock("2x10", 1.5, 9.25);
const wall = (id: string, u0: number, u1: number) => ({ id, bears: true, footprint: [[u0, 0], [u1, 0], [u1, 240], [u0, 240]].map(([x = 0, y = 0]) => ({ x: x * IN, y: y * IN })) });
const hole = (id: string, u0: number, u1: number, v0: number, v1: number, plies = 2): FloorOpeningInput => ({ id, u0: u0 * IN, u1: u1 * IN, v0: v0 * IN, v1: v1 * IN, headerPlies: 2, trimmerPlies: plies });
const ENDS = [wall("W", 0, 5.5), wall("E", 474.5, 480)];
const frame = (openings: FloorOpeningInput[], over: Partial<FloorFramingInput> = {}) => frameFloor({
  outline: [[0, 0], [480, 0], [480, 240], [0, 240]].map(([x = 0, y = 0]) => ({ x: x * IN, y: y * IN })),
  joist: x2x10, rim: x2x10, spacingMm: 16 * IN, layoutFrom: "min", supports: ENDS, girders: [], openings, blockingAtSupports: false, blockingRows: [], bridgingRows: [], overrides: {}, ...over,
});
const errors = (r: ReturnType<typeof frame>) => r.findings.filter((f) => f.severity === "error" || f.incomplete);
/** Members whose body is inside an opening. A header touches its edge and is not in it. */
const inside = (r: ReturnType<typeof frame>, holes: readonly FloorOpeningInput[]) => r.members.filter((m) => m.role !== "post" && holes.some((o) => m.u0 < o.u1 - 1 && m.u1 > o.u0 + 1 && m.v0 < o.v1 - 1 && m.v1 > o.v0 + 1)).map((m) => m.key);
/** Pairs in one place. A steel rim track wraps the joist ends, so rims are left out. */
const doubled = (r: ReturnType<typeof frame>) => r.members.filter((m) => m.role !== "rim_joist").flatMap((a, i, all) => all.slice(i + 1).filter((b) => a.u0 < b.u1 - 1 && b.u0 < a.u1 - 1 && a.v0 < b.v1 - 1 && b.v0 < a.v1 - 1 && a.z0 < b.z1 - 1 && b.z0 < a.z1 - 1).map((b) => `${a.key} + ${b.key}`));
const trimmers = (r: ReturnType<typeof frame>, id: string): FloorMember[] => r.members.filter((m) => m.role === "trimmer" && m.openingId === id);
const near = (a: number, b: number) => expect(Math.abs(a - b)).toBeLessThan(0.11);

describe("trimmers beside more than one opening", () => {
  it("hangs a trimmer on the header of the opening in its way, and goes on from the far one", () => {
    // B is wider than A on both sides, so both of A's trimmers would run through it.
    const [a, b] = [hole("A", 80, 120, 100, 140), hole("B", 240, 300, 60, 180)];
    const r = frame([a, b]);
    expect([errors(r), inside(r, [a, b]), doubled(r)]).toEqual([[], [], []]);
    const [t0, t1] = trimmers(r, "A").filter((m) => m.key.startsWith("A-trimmer-a1"));
    // B's headers are two 1.5 in plies: 237 to 240 and 300 to 303 in. The rims are 1.5 in.
    expect([t0?.bearsOn, t0?.ends, t1?.bearsOn, t1?.ends]).toEqual([["W", "H-B"], ["seat", "hung"], ["H-B", "E"], ["hung", "seat"]]);
    near(t0?.u1 ?? 0, 237 * IN); near(t1?.u0 ?? 0, 303 * IN); near(t1?.u1 ?? 0, 478.5 * IN);
    // Both plies of each of the two, cut in two.
    expect(trimmers(r, "A")).toHaveLength(8);
    // B's own trimmers clear A and run the full length.
    expect(trimmers(r, "B").map((m) => m.bearsOn)).toEqual(Array.from({ length: 4 }, () => ["W", "E"]));
    // Nothing is held up by an end that hangs on nothing.
    expect(r.members.filter((m) => m.ends?.includes("none"))).toEqual([]);
  });

  it("lays one trimmer where two openings have an edge on one line, and both openings' headers hang on it", () => {
    const [a, b] = [hole("A", 80, 120, 100, 140), hole("B", 240, 300, 100, 180)];
    const r = frame([a, b]);
    expect([errors(r), inside(r, [a, b]), doubled(r)]).toEqual([[], [], []]);
    expect(trimmers(r, "B").filter((m) => m.key.includes("trimmer-a"))).toEqual([]);
    expect(r.members.filter((m) => m.role === "header" && m.openingId === "B").map((m) => m.bearsOn)).toEqual(Array.from({ length: 4 }, () => ["A-trimmer-a", "B-trimmer-b"]));
  });

  it.each([[1, 2], [2, 1], [3, 2]])("shares the one with more plies: %i beside %i", (pa, pb) => {
    const r = frame([hole("A", 80, 120, 100, 140, pa), hole("B", 240, 300, 100, 140, pb)]);
    expect([errors(r), doubled(r)]).toEqual([[], []]);
    expect(trimmers(r, pa >= pb ? "B" : "A")).toEqual([]);
    expect(trimmers(r, pa >= pb ? "A" : "B")).toHaveLength(2 * Math.max(pa, pb));
  });

  it("doesn't let staggered openings hang on each other in a ring, and says which members would", () => {
    const [a, b] = [hole("A", 80, 120, 60, 120), hole("B", 240, 300, 90, 180)];
    const r = frame([a, b]);
    expect(inside(r, [a, b])).toEqual([]);
    expect(errors(r)).toHaveLength(1);
    expect(errors(r)[0]).toMatchObject({ code: "trimmer-loop", incomplete: true, message: expect.stringMatching(/^Openings A and B can't be framed this way: .*A-trimmer-b1:W>H-B.*B-trimmer-a1:H-A>E.*Put a listed support between the openings/) });
  });

  it("frames the same staggered openings with a wall between them", () => {
    const [a, b] = [hole("A", 80, 120, 60, 120), hole("B", 240, 300, 90, 180)];
    const r = frame([a, b], { supports: [...ENDS, wall("M", 177.25, 182.75)] });
    expect([errors(r), inside(r, [a, b]), doubled(r)]).toEqual([[], [], []]);
    expect(trimmers(r, "A").filter((m) => m.key.startsWith("A-trimmer-b1")).map((m) => m.bearsOn)).toEqual([["W", "M"], ["M", "H-B"], ["H-B", "E"]]);
  });

  it("refuses two trimmers in one place, draws neither, and names them", () => {
    // A's upper edge is 1 in below B's, so their double trimmers overlap by 2 in.
    const [a, b] = [hole("A", 80, 120, 60, 120), hole("B", 240, 300, 40, 121)];
    const r = frame([a, b]);
    expect([inside(r, [a, b]), doubled(r)]).toEqual([[], []]);
    expect(errors(r)).toEqual([expect.objectContaining({ code: "trimmer-clash", message: expect.stringMatching(/^Openings A and B can't both be framed here: A-trimmer-b and B-trimmer-b would take the same place, 0'-1" out of line\. Neither is drawn there\. Line the two edges up/) })]);
  });

  it("frames those two with a wall between them: past it each opening's own trimmer stands", () => {
    const [a, b] = [hole("A", 80, 120, 60, 120), hole("B", 240, 300, 40, 121)];
    for (const steel of [undefined, { rimWebMm: 1, rimRiseMm: 1, continuous: true, girderSupports: {} }]) {
      const r = frame([a, b], { supports: [...ENDS, wall("M", 177.25, 182.75)], ...(steel ? { steel } : {}) });
      expect([errors(r), inside(r, [a, b]), doubled(r)]).toEqual([[], [], []]);
      const upper = (id: string) => trimmers(r, id).filter((m) => m.key.startsWith(`${id}-trimmer-b1`)).map((m) => m.bearsOn);
      expect([upper("A"), upper("B")]).toEqual([[["W", "M"]], [["M", "E"]]]);
    }
  });

  it("takes three openings in a row, the middle one the widest", () => {
    const holes = [hole("A", 60, 100, 100, 140), hole("B", 200, 260, 60, 180), hole("C", 360, 400, 104, 136)];
    const r = frame(holes);
    expect([inside(r, holes), doubled(r)]).toEqual([[], []]);
    // A's and C's edges are 4 in apart, more than two plies, so their trimmers stand side by side.
    expect(errors(r)).toEqual([]);
  });

  it("leaves a single opening, and two well clear of each other, as they were", () => {
    const one = frame([hole("A", 80, 120, 100, 140)]);
    expect([errors(one), trimmers(one, "A").map((m) => m.key)]).toEqual([[], ["A-trimmer-a1:W>E", "A-trimmer-a2:W>E", "A-trimmer-b1:W>E", "A-trimmer-b2:W>E"]]);
    const two = frame([hole("A", 80, 120, 40, 80), hole("B", 240, 300, 140, 200)]);
    expect([errors(two), trimmers(two, "A").length, trimmers(two, "B").length, trimmers(two, "B").every((m) => m.bearsOn?.join() === "W,E")]).toEqual([[], 4, 4, true]);
  });
});
