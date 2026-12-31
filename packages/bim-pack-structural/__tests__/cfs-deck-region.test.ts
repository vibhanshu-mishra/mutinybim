/**
 * @jest-environment node
 *
 * Steel framing of part of a floor (#493). The slab stays whole. A region says where the joists are, sets beside each other share the
 * floor, sets that overlap don't, and a new edge inside the slab holds nothing up.
 */
import { planHostHoles, type Command, type ModelState } from "@permitzip/bim-kernel";
import { structural, type SteelFloorSpec } from "@permitzip/bim-script";
import { cfsDeckValues, cfsFloorShares } from "../src";
import { cfsDeckSheet } from "../src/cfs/cfs-deck-views";
import { apply, DESIGN, edit, errorsOf as allErrors, failure, floor, HOLE, IN, keysOf, read, wall } from "./fixtures/steel-deck";

/** Settings are plain mm. */
const ft = (v: number): number => v * 304.8;
type At = readonly (readonly [number, number])[];
const ring = (pts: At) => pts.map(([x, y]) => ({ x: ft(x), y: ft(y) }));
const box = (x0: number, y0: number, x1: number, y1: number) => ring([[x0, y0], [x1, y0], [x1, y1], [x0, y1]]);
const LAYOUT = { joist: "1000S162-54", rim: "1000T200-54", spacingMm: 16 * IN, directionDeg: 0 as const, supports: ["wW-1", "wM-1", "wE-1"], headerPlies: 2 as const, trimmerPlies: 2 as const };
/** 32 ft x 12 ft in two bays: walls on both ends and one under the middle, x = 16 ft. */
const twoBays = (holes: ReturnType<typeof HOLE>[] = []) => floor({
  skipFrame: true, holes, outline: [[0, 0], [32, 0], [32, 12], [0, 12]],
  walls: (ctx) => { wall(ctx, "wW", [2.75, 0], [2.75, 144]); wall(ctx, "wM", [192, 0], [192, 144]); wall(ctx, "wE", [381.25, 0], [381.25, 144]); },
});
const frame = (m: ModelState, id: string, region: ReturnType<typeof ring> | undefined, layout: Partial<SteelFloorSpec["layout"]> = {}) =>
  edit(m, (ctx) => { structural.steelFloor(ctx, { floor: "FL2", id, design: DESIGN, layout: { ...LAYOUT, ...(region ? { region } : {}), ...layout } as SteelFloorSpec["layout"] }); });
/** Points a set at a region the way another client could, past the script's own refusals. */
const setRegion = (m: ModelState, id: string, region: ReturnType<typeof ring>): ModelState => {
  const { floor: layout } = read(m, id).settings;
  if (!layout) throw new Error("no layout");
  const encoded = cfsDeckValues({ kind: "floor", hostId: "FL2", design: DESIGN, layout: { ...layout, region } });
  if ("refused" in encoded) throw new Error(encoded.refused);
  return apply(m, [{ type: "set_element_values", elementIds: [id], values: encoded.values } as Command]);
};
/** What stops the layout. A joist on half a wall can be over its strength there, and is said to be. */
const errorsOf = (r: ReturnType<typeof read>): string[] => allErrors(r).filter((e) => !e.startsWith("design-over"));
const info = (r: ReturnType<typeof read>, code: string) => r.findings.filter((f) => f.code === code);

describe("one region", () => {
  it("frames only the region, and leaves the slab and its other opening as they were", async () => {
    const bare = await twoBays([HOLE(6, 4, 10, 7), HOLE(22, 4, 26, 7)]);
    const m = await frame(bare, "A", box(0, 0, 16, 12));
    const r = read(m, "A");
    expect(errorsOf(r)).toEqual([]);
    expect(r.complete).toBe(true);
    for (const x of r.members) for (const p of x.outline) { expect(p.x).toBeGreaterThan(-1); expect(p.x).toBeLessThan(ft(16) + 1); }
    expect(r.openings.map((o) => o.id)).toEqual(["hole1"]);
    expect(m.elements.FL2).toEqual(bare.elements.FL2);
    const slab = m.elements.FL2; if (slab?.kind !== "slab") throw new Error("no slab");
    expect(planHostHoles(m.elements, slab)).toHaveLength(2);
    // 192 sq ft less a 12 sq ft hole, of 384 less two.
    expect(r.region?.areaMm2).toBeCloseTo(180 * 304.8 ** 2, 0);
    expect(r.region?.unframedMm2).toBeCloseTo(180 * 304.8 ** 2, 0);
    expect(r.region?.outside).toEqual([1]);
  });

  it("frames the same steel as a floor that ends there", async () => {
    const alone = read(await floor({ holes: [], outline: [[0, 0], [16, 0], [16, 12], [0, 12]], walls: (ctx) => { wall(ctx, "wW", [2.75, 0], [2.75, 144]); wall(ctx, "wM", [192, 0], [192, 144]); }, layout: { supports: ["wW-1", "wM-1"] } }), "SF");
    const part = read(await frame(await twoBays(), "A", box(0, 0, 16, 12), { supports: ["wW-1", "wM-1"] }), "A");
    const mm = (p: { readonly x: number; readonly y: number }) => [Math.round(p.x * 100) / 100, Math.round(p.y * 100) / 100];
    const of = (r: typeof part) => r.members.map((x) => [x.key, x.role, mm(x.a), mm(x.b), x.supports]);
    expect(of(part)).toEqual(of(alone));
    expect(part.rows.map((x) => [x.target, x.status, x.checks.map((c) => c.ratio)])).toEqual(alone.rows.map((x) => [x.target, x.status, x.checks.map((c) => c.ratio)]));
    const lb = (r: typeof part) => r.supportLoads.map((x) => [x.id, Math.round((x.mostLb ?? 0) * 1000), Math.round((x.steadyLb ?? 0) * 1000), x.places]);
    expect(lb(part)).toEqual(lb(alone));
  });

  it("says where the slab goes on past it, and leaves what that brings open", async () => {
    const r = read(await frame(await twoBays(), "A", box(0, 0, 16, 12)), "A");
    expect(r.region?.inner).toHaveLength(1);
    expect(r.region?.innerMm).toBeCloseTo(ft(12), 3);
    expect(info(r, "region-edge")[0]?.message).toMatch(/12'-0".*holds nothing up/);
    expect(r.items.find((i) => i.item === "region_edges")?.status).toBe("open");
    expect(r.engineering).not.toBe("complete");
    const stated = await edit(await frame(await twoBays(), "A", box(0, 0, 16, 12)), (ctx) => { structural.steelFloor(ctx, { floor: "FL2", id: "A", design: { ...DESIGN, separately: { region_edges: "Synthetic: the deck stops here" } }, layout: { ...LAYOUT, region: box(0, 0, 16, 12) } }); });
    expect(read(stated, "A").items.find((i) => i.item === "region_edges")?.status).toBe("stated");
  });

  it("doesn't take a new edge as support", async () => {
    // Stops 4 ft short of the middle wall.
    const r = read(await frame(await twoBays(), "A", box(0, 0, 12, 12)), "A");
    expect(r.complete).toBe(false);
    expect(errorsOf(r).join()).toMatch(/support/i);
    expect(r.members.every((x) => x.supports.every((s) => s.id === "wW-1" || x.role !== "joist"))).toBe(true);
  });

  it("frames a region with corners cut in, and one turned 30 degrees", async () => {
    const ell = read(await frame(await twoBays(), "A", ring([[0, 0], [16, 0], [16, 12], [6, 12], [6, 8], [0, 8]])), "A");
    expect(ell.region?.innerMm).toBeCloseTo(ft(12 + 4 + 6), 3);
    expect(ell.members.length).toBeGreaterThan(5);
    const t = Math.PI / 6;
    const turn = ([x, y]: readonly [number, number]) => [x * Math.cos(t) - y * Math.sin(t), x * Math.sin(t) + y * Math.cos(t)] as const;
    const turned = await floor({
      skipFrame: true, holes: [], outline: ([[0, 0], [32, 0], [32, 12], [0, 12]] as const).map(turn),
      walls: (ctx) => { for (const [id, x] of [["wW", 2.75], ["wM", 192], ["wE", 381.25]] as const) wall(ctx, id, turn([x, 0]), turn([x, 144])); },
    });
    const r = read(await frame(turned, "A", ring(([[0, 0], [16, 0], [16, 12], [0, 12]] as const).map(turn)), { directionDeg: 30 }), "A");
    const square = read(await frame(await twoBays(), "A", box(0, 0, 16, 12)), "A");
    expect(errorsOf(r)).toEqual([]);
    expect(keysOf(r)).toEqual(keysOf(square));
    expect(r.members.map((x) => Math.round(x.lengthMm)).sort()).toEqual(square.members.map((x) => Math.round(x.lengthMm)).sort());
    expect(r.region?.innerMm).toBeCloseTo(ft(12), 0);
  });

  it("reads the same drawn clockwise", async () => {
    const m = await twoBays();
    expect(read(await frame(m, "A", [...box(0, 0, 16, 12)].reverse()), "A").members.map((x) => [x.key, x.a, x.b, x.web])).toEqual(read(await frame(m, "A", box(0, 0, 16, 12)), "A").members.map((x) => [x.key, x.a, x.b, x.web]));
  });

  it("ends at an opening beside it without calling that slab", async () => {
    // The hole's west side is the region's edge for 4 of its 12 ft.
    const r = read(await frame(await twoBays([HOLE(16, 4, 20, 8)]), "A", box(0, 0, 16, 12)), "A");
    expect(r.region?.inner.map((e) => Math.round(Math.hypot(e.b.x - e.a.x, e.b.y - e.a.y) / 304.8))).toEqual([4, 4]);
    expect(r.openings).toEqual([]);
  });
});

describe("what it refuses", () => {
  it("a region off the floor, one that cuts an opening, and one that crosses itself", async () => {
    const m = await twoBays([HOLE(14, 4, 18, 7)]);
    expect(await failure(m, (ctx) => { structural.steelFloor(ctx, { floor: "FL2", layout: { ...LAYOUT, region: box(20, 0, 34, 12) } }); })).toMatch(/runs 24.* past the edge of floor FL2/);
    const cut = read(await frame(m, "A", box(0, 0, 16, 12)), "A");
    expect(cut.members).toEqual([]);
    expect(errorsOf(cut).join()).toMatch(/region-cuts-opening: .*crosses floor opening hole1/);
    expect(await failure(m, (ctx) => { structural.steelFloor(ctx, { floor: "FL2", layout: { ...LAYOUT, region: ring([[0, 0], [16, 12], [16, 0], [0, 12]]) } }); })).toMatch(/simple outline/);
  });

  it("a floor that moved out from under its region frames nothing, and says why", async () => {
    const m = await frame(await twoBays(), "A", box(0, 0, 16, 12));
    const slab = m.elements.FL2; if (slab?.kind !== "slab") throw new Error("no slab");
    const moved = { ...m, elements: { ...m.elements, FL2: { ...slab, outline: slab.outline.map((p) => ({ x: p.x + ft(4), y: p.y })) } } };
    const r = read(moved, "A");
    expect(r.members).toEqual([]);
    expect(errorsOf(r).join()).toMatch(/bad-region: .*past the edge/);
  });
});

describe("several regions", () => {
  const both = async () => frame(await frame(await twoBays([HOLE(6, 4, 10, 7), HOLE(22, 4, 26, 7)]), "A", box(0, 0, 16, 12)), "B", box(16, 0, 32, 12));

  it("side by side, each frames its own part once", async () => {
    const m = await both();
    const [a, b] = [read(m, "A"), read(m, "B")];
    expect([...errorsOf(a), ...errorsOf(b)]).toEqual([]);
    expect([a.openings.map((o) => o.id), b.openings.map((o) => o.id)]).toEqual([["hole1"], ["hole2"]]);
    expect(a.region?.unframedMm2).toBeLessThan(1);
    expect(new Set([...a.members, ...b.members].map((x) => x.id)).size).toBe(a.members.length + b.members.length);
    for (const x of a.members) for (const p of x.outline) expect(p.x).toBeLessThan(ft(16) + 1);
    for (const x of b.members) for (const p of x.outline) expect(p.x).toBeGreaterThan(ft(16) - 1);
    // Each bears on its own half of the shared wall.
    const seat = (r: typeof a) => r.members.find((x) => x.role === "joist")?.supports.find((s) => s.id === "wM-1")?.bearingMm;
    expect(seat(a)).toBeLessThanOrEqual(2.75 * IN + 0.1);
    expect(seat(b)).toBeCloseTo(seat(a) ?? 0, 1);
  });

  it("brings each square foot to the walls once", async () => {
    const bare = await twoBays();
    const m = await frame(await frame(bare, "A", box(0, 0, 16, 12)), "B", box(16, 0, 32, 12));
    const total = (r: ReturnType<typeof read>) => r.rows.flatMap((x) => (/^Joists/.test(x.target) ? [x.members.length] : [])).reduce((p, n) => p + n, 0);
    // Two bays of joists, each its own, beside one floor's worth cut at the middle wall.
    const whole = read(await frame(bare, "W", undefined), "W");
    const joists = (r: ReturnType<typeof read>) => r.members.filter((x) => x.role === "joist").length;
    expect(joists(read(m, "A")) + joists(read(m, "B"))).toBe(joists(whole));
    expect(total(read(m, "A"))).toBe(total(read(m, "B")));
  });

  it("refuses an overlap in the script, and frames it once where another client makes one", async () => {
    const m = await frame(await twoBays(), "A", box(0, 0, 16, 12));
    expect(await failure(m, (ctx) => { structural.steelFloor(ctx, { floor: "FL2", layout: { ...LAYOUT, region: box(12, 0, 32, 12) } }); })).toMatch(/shares 48.* with what A frames/);
    expect(await failure(m, (ctx) => { structural.steelFloor(ctx, { floor: "FL2", id: "W", layout: { ...LAYOUT } }); })).toMatch(/the whole of floor FL2 shares/);
    const clash = setRegion(await frame(m, "B", box(16, 0, 32, 12)), "B", box(12, 0, 32, 12));
    expect(read(clash, "A").members.length).toBeGreaterThan(0);
    expect(read(clash, "A").findings.find((f) => f.code === "framed-twice")?.message).toMatch(/B, which frame nothing/);
    const b = read(clash, "B");
    expect(b.members).toEqual([]);
    expect(b.duplicateOf).toBe("A");
    expect(errorsOf(b).join()).toMatch(/shares 48.*with A.*move its region clear/);
  });

  it("a set that frames nothing blocks nothing", async () => {
    let m = await frame(await frame(await twoBays(), "A", box(0, 0, 8, 12)), "B", box(8, 0, 16, 12));
    m = await frame(m, "C", box(16, 0, 32, 12));
    m = setRegion(m, "B", box(6, 0, 20, 12));
    expect(cfsFloorShares(m.elements, "FL2").map((s) => [s.id, s.blocked?.by ?? null])).toEqual([["A", null], ["B", "A"], ["C", null]]);
  });

  it("asks which set, where the floor's id could mean either", async () => {
    const m = await both();
    expect(await failure(m, (ctx) => { structural.steelFloorOf(ctx, "FL2"); })).toMatch(/framed in regions by A, B. Name one/);
    expect(await failure(m, (ctx) => { structural.steelFloor(ctx, { floor: "FL2", layout: { ...LAYOUT } }); })).toMatch(/framed in regions by A, B/);
  });

  it("run again, rewrites the same set", async () => {
    const m = await frame(await twoBays(), "A", box(0, 0, 16, 12));
    const again = await edit(m, (ctx) => { expect(structural.steelFloor(ctx, { floor: "FL2", layout: { ...LAYOUT, spacingMm: 24 * IN, region: box(0, 0, 16, 12) } })).toBe("A"); });
    expect(cfsFloorShares(again.elements, "FL2")).toHaveLength(1);
    expect(read(again, "A").settings.floor?.spacingMm).toBe(24 * IN);
  });
});

describe("kept with the model", () => {
  it("reads the same after saving and reopening, and saves its own parts only", async () => {
    let m = await frame(await frame(await twoBays(), "A", box(0, 0, 16, 12)), "B", box(16, 0, 32, 12));
    const open = JSON.parse(JSON.stringify(m)) as ModelState;
    expect(read(open, "A").members).toEqual(read(m, "A").members);
    m = await edit(m, (ctx) => { structural.saveSteelFloor(ctx, "A"); });
    expect(Object.values(m.elements).filter((e) => e.kind === "part")).toHaveLength(read(m, "A").members.length);
    expect(read(m, "A").stale).toBe(false);
    m = await edit(m, (ctx) => { structural.saveSteelFloor(ctx, "B"); structural.unsaveSteelFloor(ctx, "A"); });
    expect(Object.values(m.elements).filter((e) => e.kind === "part")).toHaveLength(read(m, "B").members.length);
  });

  it("takes a region and a girder 2 km from the model's origin", () => {
    const far = box(0, 0, 16, 12).map((p) => ({ x: p.x + 2_000_000, y: p.y - 2_000_000 }));
    const girders = [{ id: "G1", x: 2_002_000, y: -1_999_000, size: "1000S250-97", plies: 2 as const, postsMm: [100, 3000], post: "600S200-68", postPlies: 2 as const, postBaseMm: 0 }];
    expect(cfsDeckValues({ kind: "floor", hostId: "FL2", layout: { ...LAYOUT, supports: [...LAYOUT.supports], region: far, girders } })).not.toHaveProperty("refused");
  });

  it("prints the region on its schedule", async () => {
    const m = await frame(await twoBays([HOLE(22, 4, 26, 7)]), "A", box(0, 0, 16, 12));
    const sheet = cfsDeckSheet(m, { subjectId: "A" } as never);
    if ("refused" in sheet) throw new Error(sheet.refused);
    const rows = sheet.sections?.find((s) => s.title === "Framing")?.rows.map((r) => r.join(": "));
    expect(sheet.title).toMatch(/part of floor FL2/);
    expect(rows).toContainEqual(expect.stringMatching(/^Region: 192.*of the floor's 372.*180.* no steel framing\. Openings outside it, not framed here: hole1$/));
  });

  it("a whole floor reads, checks and accepts as it did", async () => {
    const r = read(await floor(), "SF");
    expect(r.region).toBeNull();
    expect(r.items.some((i) => i.item === "region_edges")).toBe(false);
    expect(r.findings.some((f) => f.code.startsWith("region"))).toBe(false);
  });
});
