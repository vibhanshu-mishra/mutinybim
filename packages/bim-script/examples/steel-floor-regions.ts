// SPDX-License-Identifier: Apache-2.0
/**
 * Frame part of a floor in cold-formed steel, and leave the rest of the slab as it is.
 *
 * 1. `layout.region` outlines the part to frame, in mm on plan. The slab stays one element. Its openings inside the
 *    region are framed, and those outside are left alone.
 * 2. A second region beside the first is a second set on the same slab. Regions can meet at an edge.
 * 3. A region that overlaps another is refused, and so is one that ends where nothing holds the joists up: a new edge
 *    is not a support.
 *
 * Run it: `npm run example -- steel-floor-regions`.
 */
import { building, defineScript, structural, units, type SteelFloorSpec } from "@permitzip/bim-script";

const { ft, in: inch } = units;
const FT = 304.8;
// Away from anything else, so it also runs on a model that already has a building.
const [X0, Y0] = [2600, -600];
const DEPTH = 18;

export default defineScript({
  kind: "layout",
  reads: { levels: true, kinds: ["wall", "opening", "slab", "beam", "component", "part", "determination"] },
  parameters: {},
  notes: { publicNote: "Frame two of a slab's three bays in cold-formed steel, each as its own region, and leave the third unframed." },
  run(ctx) {
    const l1 = building.level(ctx, { name: "Regions Level 1", elevation: ft(0) });
    const l2 = building.level(ctx, { name: "Regions Level 2", elevation: ft(10) });
    const at = (x: number, y: number) => ({ x: ft(X0 + x), y: ft(Y0 + y) });
    /** Settings take plain mm. */
    const region = (x0: number, x1: number) => [[x0, 0], [x1, 0], [x1, DEPTH], [x0, DEPTH]].map(([x = 0, y = 0]) => ({ x: (X0 + x) * FT, y: (Y0 + y) * FT }));
    const walls = [0.25, 16, 32, 47.75].map((x) => building.wall(ctx, { level: l1, from: at(x, 0), to: at(x, DEPTH), thickness: inch(6), height: inch(120 - 10.75) }));
    const [w1 = "", w2 = "", w3 = ""] = walls;
    const hole = (x: number) => [at(x, 7), at(x, 11), at(x + 4, 11), at(x + 4, 7)];
    const slab = building.floor(ctx, { level: l2, thickness: inch(0.75), points: [at(0, 0), at(48, 0), at(48, DEPTH), at(0, DEPTH)], holes: [hole(6), hole(38)] });
    const layout = (x0: number, x1: number, supports: string[]): SteelFloorSpec["layout"] => ({ joist: "1000S162-54", rim: "1000T200-54", spacingMm: 16 * 25.4, directionDeg: 0, headerPlies: 2, trimmerPlies: 2, supports, region: region(x0, x1) });

    const first = structural.steelFloor(ctx, { floor: slab, layout: layout(0, 16, [w1, w2]) });
    const second = structural.steelFloor(ctx, { floor: slab, layout: layout(16, 32, [w2, w3]) });
    for (const id of [first, second]) {
      const read = structural.steelFloorOf(ctx, id);
      const sqft = (mm2 = 0) => Math.round(mm2 / FT ** 2);
      ctx.report(`Region ${id}`, { framed: read.complete, pieces: read.members.length, framedSqFt: sqft(read.region?.areaMm2), leftUnframedSqFt: sqft(read.region?.unframedMm2), openingsFramed: read.openings.map((o) => o.id), openingsOutside: read.region?.openingsOutside, edgesInsideTheSlab: read.region?.innerEdges.length });
    }

    let overlap = "";
    try { structural.steelFloor(ctx, { floor: slab, layout: layout(30, 48, walls.slice(2)) }); } catch (e) { overlap = String(e).replace(/^\w*Error: /, ""); }
    // Pulled back 4 ft from the wall that holds it up, then put back.
    structural.steelFloor(ctx, { floor: slab, id: second, layout: layout(16, 28, [w2, w3]) });
    const short = structural.steelFloorOf(ctx, second);
    structural.steelFloor(ctx, { floor: slab, id: second, layout: layout(16, 32, [w2, w3]) });
    ctx.report("Refused, and reported", { overlap, edgeWithNoSupport: { framed: short.complete, why: short.findings.find((f) => f.severity === "error")?.message } });
  },
});
