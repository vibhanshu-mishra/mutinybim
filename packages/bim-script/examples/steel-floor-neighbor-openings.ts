// SPDX-License-Identifier: Apache-2.0
/**
 * Frame steel floors whose openings stand close enough that the framing of one meets the other.
 *
 * 1. A small opening beside a wide one: its trimmers would run through the wide one, so they stop at its headers, hang on
 *    them, and go on from the far header to the wall.
 * 2. Two openings with an edge on one line share one trimmer there.
 * 3. Staggered openings, where each would hang on the other: reported, with the members in the ring, and framed once a
 *    wall between them is listed.
 * 4. Two edges an inch out of line, whose trimmers would take one place: reported, and neither is drawn there.
 *
 * Read `bears` for what each trimmer rests or hangs on. An arrangement that frames is not a strength check: state a
 * design for that.
 *
 * Run it: `npm run example -- steel-floor-neighbor-openings`.
 */
import { building, defineScript, structural, units, type SteelFloorSpec } from "@permitzip/bim-script";

const { ft, in: inch } = units;
// Away from anything else, so it also runs on a model that already has a building.
const [X0, Y0] = [2700, -600];
const [LONG, WIDE] = [24, 16];
type Box = readonly [x0: number, y0: number, x1: number, y1: number];

export default defineScript({
  kind: "layout",
  reads: { levels: true, kinds: ["wall", "opening", "slab", "beam", "component", "part", "determination"] },
  parameters: {},
  notes: { publicNote: "Frame cold-formed steel floors with two openings beside each other: one hung on the other's headers, one shared trimmer, and two arrangements that are reported." },
  run(ctx) {
    const l1 = building.level(ctx, { name: "Neighbor Openings Level 1", elevation: ft(0) });
    const l2 = building.level(ctx, { name: "Neighbor Openings Level 2", elevation: ft(10) });
    const frame = (bay: number, holes: readonly Box[], middleWall = false) => {
      const at = (x: number, y: number) => ({ x: ft(X0 + bay * (LONG + 6) + x), y: ft(Y0 + y) });
      const wall = (x: number) => building.wall(ctx, { level: l1, from: at(x, 0), to: at(x, WIDE), thickness: inch(6), height: inch(120 - 12.75) });
      const supports = [wall(0.25), wall(LONG - 0.25), ...(middleWall ? [wall(10.5)] : [])];
      const floor = building.floor(ctx, { level: l2, thickness: inch(0.75), points: [at(0, 0), at(LONG, 0), at(LONG, WIDE), at(0, WIDE)], holes: holes.map(([x0, y0, x1, y1]) => [at(x0, y0), at(x0, y1), at(x1, y1), at(x1, y0)]) });
      const layout: SteelFloorSpec["layout"] = { joist: "1200S200-68", rim: "1200T200-68", spacingMm: 16 * 25.4, directionDeg: 0, supports, headerPlies: 2, trimmerPlies: 2 };
      const read = structural.steelFloorOf(ctx, structural.steelFloor(ctx, { floor, layout }));
      return {
        framed: read.complete,
        // One line for each trimmer, whatever its plies.
        bears: [...new Map(read.members.filter((m) => m.role === "trimmer").map((m) => [m.beam, `${m.beam}: ${m.supports.map((x) => `${x.end} on ${x.id}`).join(", ")}`])).values()],
        problems: read.findings.filter((f) => f.severity === "error").map((f) => f.message),
      };
    };
    const small: Box = [5, 6.5, 8, 9.5];
    ctx.report("1. One hung on the other's headers", frame(0, [small, [13, 4.5, 18, 11.5]]));
    ctx.report("2. One trimmer for both", frame(1, [small, [13, 6.5, 18, 11.5]]));
    const staggered: Box[] = [small, [13, 8, 18, 12]];
    ctx.report("3. Each would hang on the other", { asDrawn: frame(2, staggered), withAWallBetween: frame(3, staggered, true) });
    ctx.report("4. An inch out of line", frame(4, [small, [13, 6.5 + 1 / 12, 18, 11.5]]));
  },
});
