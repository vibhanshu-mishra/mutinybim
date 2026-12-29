// SPDX-License-Identifier: Apache-2.0
/**
 * A 1 in. condensate drain at 1/8 in. per ft, beside one drawn at the usual 1/4.
 *
 * IPC 314.2.1 and IMC 307.2.1 (2021) ask condensate piping to fall at least 1 percent, 1/8 in. per ft, at any size.
 * Sanitary drains of that size still need 1/4. The run is refused where the project asks for more: slopes typed in
 * `plumbing.configureCodeRules`, or the system's own (`plumbing.setSystemDesign`). Check the locally adopted code.
 *
 * Run it: `npm run example -- condensate-least-slope`.
 */
import { building, defineScript, routes, units } from "@permitzip/bim-script";

const ft = units.ft;

export default defineScript({
  kind: "route",
  reads: { levels: true, kinds: ["run_segment"] },
  parameters: {},
  run(ctx) {
    ctx.note({ publicNote: "Two 1 in. condensate drains side by side: one at the 1/8 in. per ft minimum, one at the usual 1/4." });
    const level = ctx.model.levels()[0]?.id ?? building.level(ctx, { name: "Level 1", elevation: ft(0) });
    const drain = (y: number, slope?: { rise: ReturnType<typeof units.in>; per: ReturnType<typeof units.ft> }) =>
      routes.along(ctx, {
        level, domain: "pipe", size: routes.pipe(units.in(1), "pvc"),
        system: { id: "condensate-slope-demo", kind: "condensate", name: "Condensate slope demo" },
        points: [{ x: ft(720), y: ft(y) }, { x: ft(740), y: ft(y) }],
        height: ft(9), flow: "with_points", ...(slope ? { slope } : {}),
      });
    const fallMm = (id: string) => {
      const pipe = ctx.model.get(id);
      return pipe?.kind === "run_segment" ? Math.round((pipe.start.z - pipe.end.z) * 10) / 10 : null;
    };
    const least = drain(720, { rise: units.in(0.125), per: ft(1) });
    const usual = drain(724);
    ctx.report("Fall over 20 ft", { atMinimumMm: fallMm(least.segment(1)), atUsualSlopeMm: fallMm(usual.segment(1)) });
  },
});
