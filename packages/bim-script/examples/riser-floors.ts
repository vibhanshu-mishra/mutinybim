// SPDX-License-Identifier: Apache-2.0
/**
 * See which floor plans draw a riser.
 *
 * `route_run` cuts a riser at each floor, so each plan draws its own piece. A
 * riser stored as one piece (dragged taller, or imported) is filed on one
 * level; every floor it passes through still draws it. Nothing is split or
 * refiled. `documents.planVisibility` says what a plan draws.
 *
 * Run it: `npm run example -- riser-floors`.
 */
import { building, defineScript, documents, routes, units } from "@permitzip/bim-script";

const ft = units.ft;
// Outside the building in the Showcase demo, on its own synthetic system.
const at = (x: number, y: number) => ({ x: ft(1700 + x), y: ft(1600 + y) });

export default defineScript({
  kind: "route",
  reads: { all: true },
  parameters: {},
  run(ctx) {
    const level = (name: string, height: number) => ctx.model.levels().find((l) => l.name === name)?.id ?? building.level(ctx, { name, elevation: ft(height) });
    const floors = [level("Level 1", 0), level("Level 2", 12), level("Level 3", 24)];
    const system = { id: "riser-floors-cw", kind: "domestic_cold_water" as const, name: "Cold water (riser floors demo)" };
    const run = routes.along(ctx, { id: "riser-floors-run", level: floors[0]!, domain: "pipe", size: routes.pipe(units.in(3), "copper"), system, height: ft(1), points: [at(0, 0), { ...at(0, 0), height: ft(28) }] });

    const plans = floors.map((id, i) => documents.planView(ctx, { id: `riser-floors-plan-${i + 1}`, level: id, name: `Riser on floor ${i + 1}`, scale: 48, crop: { from: at(-5, -5), to: at(5, 5) } }));
    ctx.report("what each floor plan draws", plans.map((plan) => ({ plan, pipes: documents.planVisibility(ctx, plan).elements.filter((e) => e.drawn && e.id.startsWith("riser-floors-run")).map((e) => e.id) })));
    ctx.note({ publicNote: "Drew a synthetic cold water riser through three floors and listed what each floor plan draws." });
    ctx.label(`Riser shown on ${plans.length} floor plans (${run.segment(1)} starts it)`);
  },
});
