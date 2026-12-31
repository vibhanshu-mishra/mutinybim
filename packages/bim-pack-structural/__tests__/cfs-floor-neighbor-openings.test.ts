// SPDX-License-Identifier: Apache-2.0
/**
 * @jest-environment node
 *
 * Issue 497 on a steel floor in a model: 40 ft along the joists, 20 ft across, two openings whose trimmers meet.
 */
import type { ModelState } from "@permitzip/bim-kernel";
import { structural, units, type SteelFloorSpec } from "@permitzip/bim-script";
import { edit, errorsOf as allErrors, floor, HOLE, keysOf, read, wall } from "./fixtures/steel-deck";

// 10 in joists 40 ft long are over their strength, as they should be: this is about the arrangement.
const errorsOf = (r: Parameters<typeof allErrors>[0]) => allErrors(r).filter((e) => !e.startsWith("design-over"));
const OUT = [[0, 0], [40, 0], [40, 20], [0, 20]] as const;
const ends = (ctx: Parameters<typeof wall>[0]) => { wall(ctx, "wW", [2.75, 0], [2.75, 240]); wall(ctx, "wE", [477.25, 0], [477.25, 240]); };
const mid = (ctx: Parameters<typeof wall>[0]) => { ends(ctx); wall(ctx, "wM", [180, 0], [180, 240]); };
const make = (holes: ReturnType<typeof HOLE>[], middle = false, layout: Partial<SteelFloorSpec["layout"]> = {}): Promise<ModelState> =>
  floor({ outline: OUT, holes, walls: middle ? mid : ends, layout: { supports: ["wW-1", "wE-1", ...(middle ? ["wM-1"] : [])], ...layout } });
// A is 5 to 9 ft across; B is wider on both sides. Then B lined up with A along one edge, and B staggered.
const [A, WIDE, ALIGNED, STAGGERED] = [HOLE(6, 8, 10, 12), HOLE(22, 5, 27, 15), HOLE(22, 8, 27, 15), HOLE(22, 10, 27, 15)];
const net = (holes: readonly ReturnType<typeof HOLE>[]) => 800 - holes.reduce((sum, h) => { const [x, y] = [h.map((p) => units.in_(p.x, "ft")), h.map((p) => units.in_(p.y, "ft"))]; return sum + (Math.max(...x) - Math.min(...x)) * (Math.max(...y) - Math.min(...y)); }, 0);

const steadyLb = (r: ReturnType<typeof read>) => r.supportLoads.reduce((sum, w) => sum + (w.steadyLb ?? 0), 0);
/** Lb at the walls past 15 psf on the deck there is. Each opening counts a strip over its headers twice, 0.2 to 0.7 % of this floor, framed alone or not. */
const over = (r: ReturnType<typeof read>, holes: readonly ReturnType<typeof HOLE>[]) => steadyLb(r) - 15 * net(holes);

describe("a steel floor with two openings along one trimmer", () => {
  it.each([["one wider than the other", WIDE], ["with an edge on one line", ALIGNED]])("%s: framed, and all of the floor's load reaches the walls", async (_name, b) => {
    const r = read(await make([A, b]), "SF");
    expect(errorsOf(r)).toEqual([]);
    expect(r.complete).toBe(true);
    // The two walls get all of it: nothing is lost or counted twice where one opening's framing hangs on the other's.
    expect(r.supportLoads.map((w) => w.id).sort()).toEqual(["wE-1", "wW-1"]);
    const apart = await Promise.all([A, b].map(async (h) => over(read(await make([h]), "SF"), [h])));
    expect(Math.abs(over(r, [A, b]) - apart.reduce((x, y) => x + y, 0)) / (15 * net([A, b]))).toBeLessThan(0.0005);
  });

  it("hangs the trimmers of the narrow one on the header of the wide one, checks it with their loads, and asks for that connection", async () => {
    const r = read(await make([A, WIDE]), "SF");
    const [a, b] = r.openings.map((o) => o.id);
    const hung = r.members.filter((m) => m.role === "trimmer" && m.openingId === a);
    expect(hung.map((m) => m.supports.map((s) => [s.id, s.end]))).toEqual(expect.arrayContaining([[["wW-1", "seat"], [`H-${b}`, "hung"]], [[`H-${b}`, "hung"], ["wE-1", "seat"]]]));
    // What A's trimmers bring lands on B's headers, and B's trimmers take it on to the walls.
    const alone = read(await make([WIDE]), "SF");
    const header = (x: typeof r, id: string | undefined) => x.rows.filter((d) => d.members.some((k) => k.startsWith(`${id}-header`))).flatMap((d) => d.reactions.map((q) => q.mostLb));
    expect(Math.min(...header(r, b))).toBeGreaterThan(0);
    expect(header(alone, alone.openings[0]?.id).length).toBeGreaterThan(0);
    expect(r.rows.find((d) => d.target === "Connection: Tail to header")?.members.some((k) => k.includes("trimmer"))).toBe(true);
    expect(r.rows.filter((d) => d.why.includes("not carried at both ends"))).toEqual([]);
  });

  it("says when neither can hold the other up, and frames them once a wall stands between", async () => {
    const r = read(await make([A, STAGGERED]), "SF");
    expect(r.complete).toBe(false);
    expect(errorsOf(r)).toEqual([expect.stringMatching(/^trimmer-loop: Openings .* can't be framed this way: .*Put a listed support between the openings/)]);
    const walled = read(await make([A, STAGGERED], true), "SF");
    expect(errorsOf(walled)).toEqual([]);
    expect(steadyLb(walled) / (15 * net([A, STAGGERED]))).toBeCloseTo(1, 1);
  });

  it("frames it the same turned 30 degrees, on joists the maker sells whole, and read back from saved JSON", async () => {
    const straight = await make([A, WIDE]);
    const turn = ([x, y]: readonly [number, number]): [number, number] => [x * Math.cos(Math.PI / 6) - y * Math.sin(Math.PI / 6), x * Math.sin(Math.PI / 6) + y * Math.cos(Math.PI / 6)];
    const spin = (h: ReturnType<typeof HOLE>) => h.map((p) => { const [x, y] = turn([units.in_(p.x, "ft"), units.in_(p.y, "ft")]); return { x: units.ft(x), y: units.ft(y) }; });
    const turned = await floor({
      outline: OUT.map(turn), holes: [A, WIDE].map(spin), layout: { supports: ["wW-1", "wE-1"], directionDeg: 30 },
      walls: (ctx) => { wall(ctx, "wW", turn([2.75, 0]), turn([2.75, 240])); wall(ctx, "wE", turn([477.25, 0]), turn([477.25, 240])); },
    });
    const shape = (m: ModelState) => read(m, "SF").members.map((x) => [x.key, Math.round(x.lengthMm)]);
    expect(errorsOf(read(turned, "SF"))).toEqual([]);
    expect(shape(turned)).toEqual(shape(straight));
    expect(keysOf(read(JSON.parse(JSON.stringify(straight)) as ModelState, "SF"))).toEqual(keysOf(read(straight, "SF")));
  });

  it("counts and draws them once each when saved as parts", async () => {
    const m = await make([A, ALIGNED]);
    const before = read(m, "SF");
    const saved = read(await edit(m, (ctx) => void structural.saveSteelFloor(ctx, "SF")), "SF");
    expect([saved.saved, saved.stale]).toEqual([true, false]);
    expect(new Set(keysOf(before)).size).toBe(before.members.length);
    // Two plies each: the shared line, A's far side in two pieces hung on B, and B's far side.
    expect(before.members.filter((x) => x.role === "trimmer").map((x) => x.key).sort()).toHaveLength(8);
  });
});
