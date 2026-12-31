// SPDX-License-Identifier: Apache-2.0
/** @jest-environment node */
import { frameFloor, type FloorFramingInput, type FloorOpeningInput, type FloorStock } from "../src/wood-floor/floor-framing-members";

/** Issue 498: openings near a floor's edge. The floor is 20 ft along the joists and 15 ft across, in inches here, on 5-1/2 in walls all round. */
const IN = 25.4;
const stock = (label: string, widthIn: number, depthIn: number): FloorStock => ({ label, widthMm: widthIn * IN, depthMm: depthIn * IN, plies: 1, kind: "sawn" });
const x2x10 = stock("2x10", 1.5, 9.25);
const rect = (u0: number, v0: number, u1: number, v1: number) => [[u0, v0], [u1, v0], [u1, v1], [u0, v1]].map(([x = 0, y = 0]) => ({ x: x * IN, y: y * IN }));
const sup = (id: string, u0: number, v0: number, u1: number, v1: number) => ({ id, bears: true, footprint: rect(u0, v0, u1, v1) });
const [W, E, S, N] = [sup("W", 0, 0, 5.5, 180), sup("E", 234.5, 0, 240, 180), sup("S", 0, 0, 240, 5.5), sup("N", 0, 174.5, 240, 180)];
const hole = (u0: number, v0: number, u1: number, v1: number, over: Partial<FloorOpeningInput> = {}, id = "hole1"): FloorOpeningInput => ({ id, u0: u0 * IN, u1: u1 * IN, v0: v0 * IN, v1: v1 * IN, headerPlies: 2, trimmerPlies: 2, ...over });
const frame = (openings: FloorOpeningInput[], supports = [W, E, S, N], over: Partial<FloorFramingInput> = {}) => frameFloor({
  outline: rect(0, 0, 240, 180), joist: x2x10, rim: x2x10, spacingMm: 16 * IN, layoutFrom: "min", supports, girders: [], openings, blockingAtSupports: true, blockingRows: [120 * IN], bridgingRows: [], overrides: {}, ...over,
});
type R = ReturnType<typeof frame>;
const errors = (r: R) => r.findings.filter((f) => f.severity === "error" || f.incomplete).map((f) => f.message);
const inside = (r: R, holes: readonly FloorOpeningInput[]) => r.members.filter((m) => holes.some((o) => m.u0 < o.u1 - 1 && m.u1 > o.u0 + 1 && m.v0 < o.v1 - 1 && m.v1 > o.v0 + 1)).map((m) => m.key);
const doubled = (r: R) => r.members.flatMap((a, i, all) => all.slice(i + 1).filter((b) => a.u0 < b.u1 - 1 && b.u0 < a.u1 - 1 && a.v0 < b.v1 - 1 && b.v0 < a.v1 - 1).map((b) => `${a.key} + ${b.key}`));
const clean = (r: R, holes: readonly FloorOpeningInput[]) => expect([errors(r), inside(r, holes), doubled(r), r.members.filter((m) => m.ends?.includes("none")).map((m) => m.key)]).toEqual([[], [], [], []]);
const keys = (r: R, part: string) => r.members.filter((m) => m.key.includes(part)).map((m) => m.key).sort();

describe("an opening near one edge, over a listed wall", () => {
  // 2.5 in from the edge: 1 in of floor between the rim and the opening, where two 1.5 in plies don't fit.
  it.each([
    ["low end of the joists", hole(2.5, 60, 50, 110), "header-a", "rim", "W"],
    ["high end of the joists", hole(190, 60, 237.5, 110), "header-b", "rim", "E"],
    ["low side", hole(80, 2.5, 130, 50), "trimmer-a", "band", "S"],
    ["high side", hole(80, 130, 130, 177.5), "trimmer-b", "band", "N"],
  ])("%s", (_name, o, gone, closer, wall) => {
    const r = frame([o]);
    clean(r, [o]);
    expect(keys(r, gone)).toEqual([]);
    expect(r.findings.find((f) => f.code === "opening-on-support")?.message).toMatch(new RegExp(`by ${closer}\\d.*${wall}`));
    // The rim or band is there in full.
    expect(r.members.filter((m) => m.role === "rim_joist" || m.role === "band_joist").map((m) => m.key)).toHaveLength(4);
    if (closer === "band") {
      // A header runs on past the opening to the band's face, 1.5 in from the edge, and bears on the wall's other 4 in.
      const h = r.members.filter((m) => m.role === "header");
      expect(h).toHaveLength(4);
      for (const m of h) {
        const at = wall === "S" ? 0 : 1;
        expect([m.bearsOn?.[at], m.ends?.[at], m.ends?.[1 - at]]).toEqual([wall, "seat", "hung"]);
        expect(m.bearingMm?.[at]).toBeCloseTo(4 * IN, 0);
        expect(Math.abs((at ? 180 * IN - m.v1 : m.v0) - 1.5 * IN)).toBeLessThan(0.1);
        // From the middle of the seat, 3.5 in from the edge, to the middle of the trimmers, 1.5 in past the opening.
        expect(m.spanMm).toBeCloseTo((50 + 1.5 - 3.5) * IN, 0);
      }
    } else {
      expect(r.members.filter((m) => m.role === "header")).toHaveLength(2);
      expect(r.members.filter((m) => m.role === "trimmer" && m.bearsOn?.join() === "W,E")).toHaveLength(4);
    }
  });

  it.each([["low, low", hole(2.5, 2.5, 50, 50)], ["high, low", hole(190, 2.5, 237.5, 50)], ["low, high", hole(2.5, 130, 50, 177.5)], ["high, high", hole(190, 130, 237.5, 177.5)]])("in a corner, %s: one pair of headers, on the wall and one pair of trimmers", (_n, o) => {
    // The walls meet at the corners without overlapping, as they do in a model.
    const r = frame([o], [W, E, sup("S", 5.5, 0, 234.5, 5.5), sup("N", 5.5, 174.5, 234.5, 180)]);
    clean(r, [o]);
    expect([r.members.filter((m) => m.role === "header").length, r.members.filter((m) => m.role === "trimmer").length]).toEqual([2, 2]);
  });

  it("the opening's edge right at the rim's face", () => { const o = hole(1.5, 60, 50, 110); clean(frame([o]), [o]); });

  it("two along one wall, and one on that wall beside one inside whose trimmer it cuts", () => {
    const row = [hole(40, 2.5, 80, 50), hole(140, 2.5, 180, 50, {}, "hole2")];
    const r = frame(row);
    clean(r, row);
    // Their far edges are on one line: one trimmer.
    expect(keys(r, "hole2-trimmer")).toEqual([]);
    // hole2's low trimmer, 12 to 15 in, runs into hole1.
    const cut = [hole(40, 2.5, 80, 50), hole(140, 15, 180, 60, {}, "hole2")];
    const s = frame(cut, [W, E, S, N, sup("M", 107, 0, 112.5, 180)]);
    clean(s, cut);
    expect(s.members.find((m) => m.key.startsWith("hole2-trimmer-a1:W"))?.bearsOn).toEqual(["W", "H-hole1"]);
  });
});

describe("what isn't framed says why", () => {
  it.each([
    ["no wall listed under that side", hole(80, 2.5, 130, 50), [W, E], /its trimmers need 0'-3", there is 0'-1" between it and band\d at the floor's edge, and listed supports don't lie under all of that strip\. A rim or band is not counted as carrying it\. List the wall under that edge, move the opening 0'-2" in\./],
    ["a wall that stops short of the opening's far end", hole(80, 2.5, 130, 50), [W, E, sup("S", 0, 0, 120, 5.5)], /listed supports don't lie under all of that strip/],
    ["one ply would fit", hole(80, 3.5, 130, 50), [W, E], /or state 1 for its trimmers, which fits/],
    ["through the rim", hole(1, 60, 50, 110), [W, E, S, N], /it cuts through the floor's edge at rim\d, so nothing closes the floor there\. Draw the floor's outline around it/],
    ["past the edge", hole(-5, 60, 50, 110), [W, E, S, N], /it cuts through the floor's edge at rim\d/],
    ["through a corner", hole(-5, -5, 50, 50), [W, E, S, N], /at rim\d and band\d|at band\d and rim\d/],
    ["off the floor", hole(300, 60, 350, 110), [W, E, S, N], /not wholly inside the floor/],
    ["to be followed at an angle", hole(80, 2.5, 130, 50, { ring: rect(80, 2.5, 130, 50) }), [W, E, S, N], /too close to band\d to follow its angled edges/],
  ])("%s", (_name, o, supports, why) => {
    const r = frame([o], supports);
    const own = r.findings.filter((f) => f.openingId === "hole1");
    expect(own).toHaveLength(1);
    expect(own[0]).toMatchObject({ code: "invalid-opening", severity: "error", incomplete: true, message: expect.stringMatching(why) });
    expect(r.members.filter((m) => m.openingId)).toEqual([]);
  });

  it("frames it once the plies it says fit are stated", () => { const o = hole(80, 3.5, 130, 50, { trimmerPlies: 1 }); const r = frame([o], [W, E]); clean(r, [o]); });
});

it("leaves an opening with room for its framing as it was, wall or no wall", () => {
  const o = hole(80, 4.6, 130, 50);
  for (const supports of [[W, E], [W, E, S, N]]) { const r = frame([o], supports); clean(r, [o]); expect(keys(r, "trimmer")).toHaveLength(4); expect(r.findings.some((f) => f.code === "opening-on-support")).toBe(false); }
});
