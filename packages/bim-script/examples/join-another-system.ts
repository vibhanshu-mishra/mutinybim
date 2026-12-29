// SPDX-License-Identifier: Apache-2.0
/**
 * Join a branch to a trunk when each was drawn on its own system.
 *
 * Runs that meet have to share a system. `routes.changeSystem` puts a whole
 * joined branch on the trunk's system, in place, and `routes.connectInto`
 * then joins it. Shown for a cold water branch and for a sanitary drain. A
 * system that carries something else is refused, and nothing changes.
 *
 * Run it: `npm run example -- join-another-system`.
 */
import { building, defineScript, routes, units } from "@permitzip/bim-script";

const { ft, in: inch } = units;
// Outside the building in the Showcase demo, on their own synthetic systems.
const at = (x: number, y: number) => ({ x: ft(1900 + x), y: ft(1400 + y) });

export default defineScript({
  kind: "route",
  reads: { levels: true, kinds: ["run_segment", "run_fitting", "mep_system"] },
  parameters: {},
  notes: { publicNote: "Put two synthetic branches on their trunks' systems and join them." },
  run(ctx) {
    const level = building.level(ctx, { name: "Level 1", elevation: ft(0) });
    const cases = [
      { id: "join-water", kind: "domestic_cold_water" as const, label: "Cold water", main: routes.pipe(inch(2), "copper"), branch: routes.pipe(inch(1), "copper"), y: 0, high: ft(9), slope: undefined },
      { id: "join-drain", kind: "sanitary" as const, label: "Sanitary", main: routes.pipe(inch(4), "pvc"), branch: routes.pipe(inch(3), "pvc"), y: 30, high: ft(-2), slope: { rise: inch(0.25), per: ft(1) } },
    ];
    for (const c of cases) {
      const trunkSystem = { id: `${c.id}-trunk-system`, kind: c.kind, name: `${c.label} trunk (join demo)` };
      const ownSystem = { id: `${c.id}-own-system`, kind: c.kind, name: `${c.label} branch (join demo)` };
      const slope = c.slope ? { slope: c.slope } : {};
      const trunk = routes.along(ctx, { id: `${c.id}-main`, level, domain: "pipe", size: c.main, system: trunkSystem, height: c.high, ...slope, points: [at(0, c.y), at(24, c.y)] });
      const height = c.slope ? ft(-0.25) : c.high;
      const branch = routes.along(ctx, { id: `${c.id}-branch`, level, domain: "pipe", size: c.branch, system: ownSystem, height, ...slope, points: [at(20, c.y + 14), at(12, c.y + 14), at(12, c.y + 6)] });

      const moved = routes.changeSystem(ctx, { ids: [branch.segment(1)], system: trunkSystem.id, connected: true });
      routes.connectInto(ctx, { id: `${c.id}-tie`, from: [{ elementId: branch.segment(2), port: "end" }], into: trunk.segment(1) });
      const taps = routes.hostedOn(ctx, trunk.segment(1)).map((f) => f.label);
      ctx.report(c.label, { movedPieces: moved.elementIds.length, trunkFittings: taps });
    }
    ctx.label("Join a water branch and a drain to their trunks");
  },
});
