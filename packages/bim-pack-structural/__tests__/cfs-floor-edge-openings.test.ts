// SPDX-License-Identifier: Apache-2.0
/**
 * @jest-environment node
 *
 * Issue 498 on a steel floor in a model: 20 ft along the joists, 15 ft across, on walls under all four edges.
 */
import type { ModelState } from "@permitzip/bim-kernel";
import { structural, units, type SteelFloorSpec } from "@permitzip/bim-script";
import { cfsDeckSheet } from "../src/cfs/cfs-deck-views";
import { edit, errorsOf as allErrors, floor, HOLE, IN, keysOf, read, wall } from "./fixtures/steel-deck";

type Pt = readonly [number, number];
type Turn = (p: Pt) => [number, number];
const still: Turn = ([x, y]) => [x, y];
const by30: Turn = ([x, y]) => [x * Math.cos(Math.PI / 6) - y * Math.sin(Math.PI / 6), x * Math.sin(Math.PI / 6) + y * Math.cos(Math.PI / 6)];
const OUT = [[0, 0], [20, 0], [20, 15], [0, 15]] as const;
const ALL = ["wW-1", "wE-1", "wS-1", "wN-1"];
/** Openings in inches. The rim track's legs are 2 in, so one 2.5 in from the edge leaves half an inch of floor. */
const at = (x0: number, y0: number, x1: number, y1: number) => HOLE(x0 / 12, y0 / 12, x1 / 12, y1 / 12);
const make = (holes: ReturnType<typeof HOLE>[], supports = ALL, turn = still, layout: Partial<SteelFloorSpec["layout"]> = {}): Promise<ModelState> => floor({
  outline: OUT.map(turn), layout: { supports, directionDeg: turn === still ? 0 : 30, ...layout },
  holes: holes.map((h) => h.map((p) => { const [x, y] = turn([units.in_(p.x, "ft"), units.in_(p.y, "ft")]); return { x: units.ft(x), y: units.ft(y) }; })),
  walls: (ctx) => {
    wall(ctx, "wW", turn([2.75, 0]), turn([2.75, 180])); wall(ctx, "wE", turn([237.25, 0]), turn([237.25, 180]));
    wall(ctx, "wS", turn([5.5, 2.75]), turn([234.5, 2.75])); wall(ctx, "wN", turn([5.5, 177.25]), turn([234.5, 177.25]));
  },
});
// Over its strength on this span or not, the arrangement is what is asked here.
const errorsOf = (r: ReturnType<typeof read>) => allErrors(r).filter((e) => !e.startsWith("design-over"));
const steady = (r: ReturnType<typeof read>, id?: string) => r.supportLoads.filter((w) => !id || w.id === id).reduce((sum, w) => sum + (w.steadyLb ?? 0), 0);

describe("a steel floor with an opening near its edge", () => {
  it.each([
    ["the west wall", at(2.5, 60, 50, 110), "wW-1"], ["the east wall", at(190, 60, 237.5, 110), "wE-1"],
    ["the south wall", at(80, 2.5, 130, 50), "wS-1"], ["the north wall", at(80, 130, 130, 177.5), "wN-1"], ["the southwest corner", at(2.5, 2.5, 50, 50), "wS-1"],
  ])("frames it over %s, and the load arrives", async (_name, hole, id) => {
    const r = read(await make([hole]), "SF");
    expect(errorsOf(r)).toEqual([]);
    expect(r.complete).toBe(true);
    const area = 300 - (units.in_(hole[2]!.x, "ft") - units.in_(hole[0]!.x, "ft")) * (units.in_(hole[2]!.y, "ft") - units.in_(hole[0]!.y, "ft"));
    // Each opening counts a strip over its headers twice, as it did before.
    expect(steady(r) / (15 * area)).toBeCloseTo(1, 1);
    expect(steady(r)).toBeGreaterThanOrEqual(15 * area * 0.995);
    expect(steady(r, id)).toBeGreaterThan(0);
  });

  it("checks the header on the wall it bears on, its web over that seat, and lists the wall's load", async () => {
    const r = read(await make([at(80, 2.5, 130, 50)]), "SF");
    const headers = r.members.filter((m) => m.role === "header");
    expect(headers).toHaveLength(4);
    for (const h of headers) expect(h.supports.map((s) => [s.id, s.end])).toEqual([["wS-1", "seat"], ["hole1-trimmer-b", "hung"]]);
    // The wall is 5.5 in, less the track's web.
    expect((headers[0]?.supports[0]?.bearingMm ?? 0) / IN).toBeCloseTo(5.5, 0);
    const rows = r.rows.filter((d) => d.members.some((k) => k.startsWith("hole1-header")));
    expect(rows.flatMap((d) => d.reactions.map((x) => x.id))).toContain("wS-1");
    expect(rows.flatMap((d) => d.checks.map((c) => c.key))).toContain("support_1");
  });

  it("without the wall in the list: not framed, and it says what is missing", async () => {
    const r = read(await make([at(80, 2.5, 130, 50)], ["wW-1", "wE-1"]), "SF");
    expect(r.complete).toBe(false);
    expect(errorsOf(r)).toEqual([expect.stringMatching(/^invalid-opening: Floor opening hole1 is not framed: its trimmers need .* between it and band\d at the floor's edge, and listed supports don't lie under all of that strip\. A rim or band is not counted as carrying it\./)]);
    expect(r.unresolved.some((x) => x.includes("hole1"))).toBe(true);
  });

  it("through the edge: told apart from near it", async () => {
    const r = read(await make([at(80, 1, 130, 50)]), "SF");
    expect(errorsOf(r)).toEqual([expect.stringMatching(/it cuts through the floor's edge at band\d/)]);
  });

  it("frames it the same turned 30 degrees, reopened, and saved as parts, and prints the wall on its schedule", async () => {
    const holes = [at(80, 2.5, 130, 50), at(2.5, 90, 50, 120)];
    const [straight, turned] = await Promise.all([make(holes), make(holes, ALL, by30)]);
    const shape = (m: ModelState) => read(m, "SF").members.map((x) => [x.key, Math.round(x.lengthMm)]);
    expect(errorsOf(read(turned, "SF"))).toEqual([]);
    expect(shape(turned)).toEqual(shape(straight));
    expect(keysOf(read(JSON.parse(JSON.stringify(straight)) as ModelState, "SF"))).toEqual(keysOf(read(straight, "SF")));
    const saved = read(await edit(straight, (ctx) => void structural.saveSteelFloor(ctx, "SF")), "SF");
    expect([saved.saved, saved.stale]).toEqual([true, false]);
    const sheet = cfsDeckSheet(straight, { subjectId: "SF" } as never);
    if ("refused" in sheet) throw new Error(sheet.refused);
    expect(JSON.stringify(sheet.sections)).toContain("wS-1");
  });

  it("leaves an opening well inside as it was, whether the side walls are listed or not", async () => {
    const [with4, with2] = [read(await make([at(80, 60, 130, 110)]), "SF"), read(await make([at(80, 60, 130, 110)], ["wW-1", "wE-1"]), "SF")];
    expect([errorsOf(with4), errorsOf(with2)]).toEqual([[], []]);
    expect(with4.members.map((m) => [m.key, m.lengthMm])).toEqual(with2.members.map((m) => [m.key, m.lengthMm]));
  });
});
