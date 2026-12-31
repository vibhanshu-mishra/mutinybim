// SPDX-License-Identifier: Apache-2.0
/**
 * Frame a cold-formed steel floor with openings against its edges.
 *
 * 1. Beside a wall that runs with the joists there is no room for trimmers: the headers run on and bear on that wall. By a
 *    wall across the joists there is no room for headers: the strip of floor there lies on the wall. Both need the wall
 *    listed in layout.supports.
 * 2. Without it nothing is framed there. The finding gives the edge, the room there is and what to change.
 * 3. An opening that cuts the rim or band is told apart: redraw the floor's outline around it. (A hole past the edge itself is
 *    refused when the floor is drawn.)
 *
 * A rim or band is never counted as carrying an opening. An arrangement that frames is not a strength check: state a design
 * for that.
 *
 * Run it: `npm run example -- steel-floor-edge-openings`.
 */
import { building, defineScript, structural, units } from "@permitzip/bim-script";

const { ft, in: inch } = units;
// Away from anything else, so it also runs on a model that already has a building.
const [X0, Y0] = [2900, -600];
const [LONG, WIDE] = [20, 15];

export default defineScript({
  kind: "layout",
  reads: { levels: true, kinds: ["wall", "opening", "slab", "beam", "component", "part", "determination"] },
  parameters: {},
  notes: { publicNote: "Frame cold-formed steel floors with openings against their edges: carried by a listed wall, left unframed where none is listed, and refused where one cuts through the edge." },
  run(ctx) {
    const l1 = building.level(ctx, { name: "Edge Openings Level 1", elevation: ft(0) });
    const l2 = building.level(ctx, { name: "Edge Openings Level 2", elevation: ft(10) });
    /** Holes in inches from the floor's corner. */
    const frame = (bay: number, holes: readonly (readonly [number, number, number, number])[], sideWalls: boolean) => {
      const at = (x: number, y: number) => ({ x: inch((X0 + bay * (LONG + 6)) * 12 + x), y: inch(Y0 * 12 + y) });
      const wall = (x0: number, y0: number, x1: number, y1: number) => building.wall(ctx, { level: l1, from: at(x0, y0), to: at(x1, y1), thickness: inch(5.5), height: inch(120 - 10.75) });
      const [length, width] = [LONG * 12, WIDE * 12];
      const supports = [wall(2.75, 0, 2.75, width), wall(length - 2.75, 0, length - 2.75, width)];
      const sides = [wall(5.5, 2.75, length - 5.5, 2.75), wall(5.5, width - 2.75, length - 5.5, width - 2.75)];
      const floor = building.floor(ctx, { level: l2, thickness: inch(0.75), points: [at(0, 0), at(length, 0), at(length, width), at(0, width)], holes: holes.map(([x0, y0, x1, y1]) => [at(x0, y0), at(x0, y1), at(x1, y1), at(x1, y0)]) });
      const id = structural.steelFloor(ctx, { floor, layout: { joist: "1000S162-54", rim: "1000T200-54", spacingMm: 16 * 25.4, directionDeg: 0, supports: sideWalls ? [...supports, ...sides] : supports, headerPlies: 2, trimmerPlies: 2 } });
      const read = structural.steelFloorOf(ctx, id);
      return {
        framed: read.complete,
        headers: read.members.filter((m) => m.role === "header" && /[ab]1$/.test(m.key)).map((m) => `${m.key}: ${m.supports.map((x) => `${x.end} on ${x.id}`).join(", ")}`),
        said: read.findings.filter((f) => f.code === "opening-on-support" || f.severity === "error").map((f) => f.message),
      };
    };
    ctx.report("1. Over listed walls", frame(0, [[80, 2.5, 130, 50], [2.5, 100, 50, 140]], true));
    ctx.report("2. The side wall isn't listed", frame(1, [[80, 2.5, 130, 50]], false));
    ctx.report("3. Through the edge", frame(2, [[80, 1, 130, 50]], true));
  },
});
