// SPDX-License-Identifier: Apache-2.0
/**
 * A long floor on many bearing walls, framed in one steel set: a row of 26 rooms, each 8 ft wide, with a wall between.
 *
 * `layout.supports` takes up to 100 walls and beams. Every one is listed by id: a wall that isn't listed carries
 * nothing, however well it is placed. The report counts the walls the joists reached.
 *
 * Run it: `npm run example -- steel-floor-many-walls`.
 */
import { building, defineScript, structural, units } from "@permitzip/bim-script";

const { ft, in: inch } = units;
const ROOMS = 26;
/** Joist underside: a floor at 10 ft, less a 3/4 in deck and an 8 in joist. */
const UNDER = 120 - 8.75;
// Away from anything else, so it also runs on a model that already has a building.
const X0 = -900;
const Y0 = -900;

export default defineScript({
  kind: "layout",
  reads: { levels: true, kinds: ["wall", "slab", "component", "determination"] },
  parameters: {},
  run(ctx) {
    ctx.note({ publicNote: "Frame one steel floor on 27 bearing walls." });
    const low = building.level(ctx, { name: "Rooms level 1", elevation: ft(0) });
    const high = building.level(ctx, { name: "Rooms level 2", elevation: ft(10) });
    const walls = Array.from({ length: ROOMS + 1 }, (_, i) => {
      const x = i * 96 + (i === 0 ? 2.75 : i === ROOMS ? -2.75 : 0);
      const at = (y: number) => ({ x: inch(X0 * 12 + x), y: inch(Y0 * 12 + y) });
      return building.wall(ctx, { level: low, from: at(0), to: at(144), thickness: inch(5.5), height: inch(UNDER) });
    });
    const floor = building.floor(ctx, { level: high, points: ([[0, 0], [ROOMS * 8, 0], [ROOMS * 8, 12], [0, 12]] as const).map(([x, y]) => ({ x: ft(X0 + x), y: ft(Y0 + y) })), thickness: inch(0.75) });
    structural.steelFloor(ctx, { floor, layout: { joist: "800S162-54", rim: "800T200-54", spacingMm: 16 * 25.4, directionDeg: 0, supports: walls } });
    const read = structural.steelFloorOf(ctx, floor);
    const reached = new Set(read?.members.flatMap((m) => m.supports.map((s) => s.id)) ?? []);
    ctx.report("Long floor", { walls: walls.length, wallsCarryingJoists: walls.filter((id) => reached.has(id)).length, framed: read?.complete, joists: read?.members.filter((m) => m.role === "joist").length });
    ctx.label("Frame a long steel floor");
  },
});
