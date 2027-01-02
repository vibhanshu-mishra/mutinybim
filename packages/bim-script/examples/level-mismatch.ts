// SPDX-License-Identifier: Apache-2.0
/**
 * Find pipe and duct filed on the wrong level.
 *
 * A check or view of one level takes a run piece by its level. A branch built on
 * the tenth floor but filed on the sixth is missed there. `run-level-mismatch`
 * names each such piece with the level it is filed on and the one it stands on.
 * `routes.changeLevel` refiles the ones that are wrong, without moving them.
 *
 * A warning is a piece with nothing joined to it on the level it is filed on.
 * A note (severity "info") is one joined to pipe there: `route_run` draws a run
 * that climbs from its own level that way on purpose, so look before changing it.
 *
 * Run it: `npm run example -- level-mismatch`.
 */
import { building, checks, defineScript, routes, units } from "@permitzip/bim-script";

const ft = units.ft;
// Outside the building in the Showcase demo, on its own synthetic system.
const at = (x: number, y: number) => ({ x: ft(1700 + x), y: ft(1500 + y) });

export default defineScript({
  kind: "route",
  reads: { all: true },
  parameters: {},
  run(ctx) {
    const l1 = building.level(ctx, { name: "Level 1", elevation: ft(0) });
    const l2 = ctx.model.levels().find((l) => l.name === "Level 2")?.id ?? building.level(ctx, { name: "Level 2", elevation: ft(12) });
    const system = { id: "level-mismatch-dhw", kind: "domestic_hot_water" as const, name: "Hot water (level mismatch demo)" };

    // Filed on Level 1, hung 20 ft up: it stands on Level 2.
    const run = routes.along(ctx, { id: "level-mismatch-run", level: l1, domain: "pipe", size: routes.pipe(units.in(2), "copper"), system, height: ft(20), points: [at(0, 0), at(10, 0)] });
    const mine = () => checks.clashes(ctx, { onlyRules: ["run-level-mismatch"], minSeverity: "info", idPrefix: "level-mismatch-" });

    const before = mine();
    routes.changeLevel(ctx, { ids: [run.segment(1)], level: l2 });
    ctx.report("run level check", { before: before.map((f) => f.message), after: mine().length });
    ctx.note({ publicNote: "Found a synthetic hot water run filed on the wrong level and refiled it without moving it." });
    ctx.label("Refile a run on the level it stands on");
  },
});
