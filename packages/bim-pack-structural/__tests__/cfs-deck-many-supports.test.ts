/**
 * @jest-environment node
 *
 * A steel floor on more bearing walls than the 24 it used to take. Every listed wall is kept, laid out and checked.
 */
import { type ModelState } from "@permitzip/bim-kernel";
import { structural, type SteelFloorSpec } from "@permitzip/bim-script";
import { cfsDeckValues, MOST_FLOOR_SUPPORTS, readCfsDeckSettings } from "../src/cfs/cfs-deck-settings";
import { edit, failure, floor, IN, read, wall, WALL_TOP } from "./fixtures/steel-deck";

const ids = (n: number) => Array.from({ length: n }, (_, i) => `w${i}-1`);
/** `n` walls 8 ft apart under one floor 4 ft deep. */
const many = (n: number, o: { readonly supports?: readonly string[]; readonly low?: number } = {}): Promise<ModelState> => floor({
  holes: [], outline: [[0, 0], [8 * (n - 1), 0], [8 * (n - 1), 4], [0, 4]],
  walls: (ctx) => { for (let i = 0; i < n; i++) { const x = 96 * i + (i === 0 ? 2.75 : i === n - 1 ? -2.75 : 0); wall(ctx, `w${i}`, [x, 0], [x, 48], i === o.low ? WALL_TOP - 2 : WALL_TOP); } },
  layout: { supports: [...(o.supports ?? ids(n))] },
});
const reached = (m: ModelState) => new Set(read(m, "SF").members.flatMap((x) => x.supports.map((s) => s.id)));
const layout = (supports: string[]): NonNullable<SteelFloorSpec["layout"]> => ({ joist: "1000S162-54", rim: "1000T200-54", spacingMm: 16 * IN, directionDeg: 0, supports });

describe("a steel floor on many walls", () => {
  it.each([24, 25, 100])("lays joists on all %i listed walls and checks them", async (n) => {
    const m = await many(n);
    const r = read(m, "SF");
    expect(readCfsDeckSettings(m.elements.SF!)).toMatchObject({ problems: [], settings: { floor: { supports: ids(n) } } });
    expect(r.complete).toBe(true);
    expect([...reached(m)].sort()).toEqual(ids(n).sort());
    expect(r.supportLoads.map((s) => s.id).sort()).toEqual(ids(n).sort());
    // Two joist lines between the rims, cut at each inner wall.
    expect(r.members.filter((x) => x.role === "joist")).toHaveLength(2 * (n - 1));
    expect(r.rows.map((x) => [x.target, x.status])).toEqual([["Joists", "ok"]]);
    // Saved and opened again: the same framing from the same record.
    const again = JSON.parse(JSON.stringify(m)) as ModelState;
    expect(read(again, "SF").signature).toBe(r.signature);
    expect(reached(again).size).toBe(n);
  }, 60000);

  it("checks each joist the same with 25 walls as with 24", async () => {
    const worst = (m: ModelState) => read(m, "SF").rows.map((x) => [x.target, x.checks, x.status]);
    expect(worst(await many(25))).toEqual(worst(await many(24)));
  });

  it("fits 100 of the ids the script kit makes up, and refuses 101 whole, saying what to do", () => {
    const made = (n: number) => Array.from({ length: n }, (_, i) => `wall-${i.toString(16).padStart(16, "0")}-1`);
    expect(MOST_FLOOR_SUPPORTS).toBe(100);
    expect(cfsDeckValues({ kind: "floor", hostId: "F", layout: layout(made(100)) })).toHaveProperty("values");
    expect(cfsDeckValues({ kind: "floor", hostId: "F", layout: layout(made(101)) })).toEqual({ refused: expect.stringMatching(/lists more than 100 walls and beams\. Draw the floor as two and frame each/) });
  });

  it("leaves the model alone when a script lists too many", async () => {
    const m = await many(25);
    expect(await failure(m, (ctx) => void structural.steelFloor(ctx, { floor: "FL2", layout: layout(ids(101)) }))).toMatch(/lists more than 100/);
  });

  it("keeps naming a wall past the 24th that is missing, low, or listed twice", async () => {
    const m = await many(30);
    const change = (supports: string[]) => edit(m, (ctx) => void structural.steelFloor(ctx, { floor: "FL2", layout: layout(supports) }));
    const gone = read(await change([...ids(30), "nowhere"]), "SF");
    expect(gone.findings.map((f) => f.message).join("\n")).toMatch(/nowhere/);
    const low = await many(30, { low: 27 });
    expect(reached(low).has("w27-1")).toBe(false);
    expect(read(low, "SF").findings.map((f) => f.message).join("\n")).toMatch(/w27-1/);
    const twice = await change([...ids(30), "w29-1"]);
    expect(read(twice, "SF").members.map((x) => x.key)).toEqual(read(m, "SF").members.map((x) => x.key));
  });

  it("leaves a roof's list at 24, which nobody asked to change", () => {
    const roof = (n: number) => cfsDeckValues({ kind: "roof", hostId: "R", layout: { rafter: "800S162-54", spacingMm: 24 * IN, supports: ids(n) } });
    expect(roof(24)).toHaveProperty("values");
    expect(roof(25)).toHaveProperty("refused");
  });
});
