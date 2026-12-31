// SPDX-License-Identifier: Apache-2.0
/**
 * Sleeve a pipe that crosses a wall at an angle beside its corner.
 *
 * Two 8 in. walls meet at a corner. A 4 in. pipe crosses one of them at 45
 * degrees, 6 in. along from the corner. At that angle its hole is over a foot
 * wide with the clearance, so it runs past the end of the wall's line. An
 * opening normally has to stand whole in its wall, so that is refused.
 *
 * `pastEnd: true` says it is meant. The hole keeps its size and stays centred
 * on the pipe, and only the wall it is in is cut. This pipe also clips the end of
 * the second wall, and that stays a hard clash until it gets a hole of its own.
 * There the pipe crosses the wall's line before the wall starts.
 *
 * The model check keeps a warning that the end of the wall is cut through.
 * What that end carries, the corner itself and the fire rating aren't checked.
 *
 * Run it: `npm run example -- pipe-past-wall-end`.
 */
import { building, checks, defineScript, routes, units } from "@permitzip/bim-script";

const { ft, in: inch } = units;
/** Far from anything else in the model. */
const at = (xIn: number, yIn: number) => ({ x: inch(38_400 + xIn), y: inch(21_600 + yIn) });

export default defineScript({
  kind: "layout",
  reads: { all: true },
  parameters: {},
  notes: { publicNote: "A pipe through a wall at 45 degrees beside its corner. The cut end of the wall and its fire rating still need a look." },
  run(ctx) {
    const level = building.level(ctx, { name: "Level 1", elevation: ft(0) });
    const size = { thickness: inch(8), height: ft(8) };
    const wall = building.wall(ctx, { level, from: at(0, 0), to: at(240, 0), ...size, values: { mark: "W-1" } });
    const corner = building.wall(ctx, { level, from: at(0, 0), to: at(0, 120), ...size, values: { mark: "W-2" } });
    // At 45 degrees, its centre crosses the wall's line 6 in. from the corner.
    const pipe = routes.along(ctx, {
      level, domain: "pipe", size: routes.pipe(inch(4), "copper"), height: ft(5),
      system: { id: "wall-end-water", kind: "domestic_cold_water", name: "Cold water (wall end demo)" }, points: [at(-30, -36), at(42, 36)],
    }).segment(1);

    const found = () => checks.clashes(ctx, { ids: [pipe], onlyRules: ["clash-hard", "penetration"], scope: "all" }).map((f) => f.rule);
    const before = found();
    let refused = "";
    try {
      building.penetration(ctx, { run: pipe, host: wall, mark: "SL-1" });
    } catch (error) {
      refused = error instanceof Error ? error.message : String(error);
    }
    const hole = (host: string, mark: string) => {
      const cut = building.penetration(ctx, { run: pipe, host, mark, pastEnd: true });
      return { mark, alongIn: Math.round(((cut.alongMm ?? 0) / 25.4) * 100) / 100, diameterIn: Math.round(((cut.diameterMm ?? 0) / 25.4) * 100) / 100, found: found() };
    };

    ctx.report("A pipe past the ends of two walls", { refused, before, holes: [hole(wall, "SL-1"), hole(corner, "SL-2")] });
    ctx.label("Sleeve a pipe beside a wall's corner");
  },
});
