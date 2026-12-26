// SPDX-License-Identifier: Apache-2.0
/**
 * A house's footings laid out from the walls and posts you say bear.
 *
 * A 36 ft x 24 ft house on 8 in stem walls: four outside walls, a bearing wall
 * down the middle, a garden wall that carries on from the south wall and steps
 * its footing down 6 in, two posts and one partition. The partition isn't named, so it gets
 * nothing.
 *
 * 1. The walls and posts, 24 in above the footings.
 * 2. The plan (structural.foundationPlan): strips, stem walls, pads and
 *    pedestals, which strip runs through at each junction, the step, concrete
 *    counted once, and strength from the stated soil, bars and loads.
 * 3. A plan it refuses, and why.
 * 4. The plan laid (structural.layFoundation): ordinary footings, stem walls
 *    and pedestals you can edit, tag and schedule like any other.
 *
 * Every size, load and soil value is a SAMPLE number, not a design.
 *
 * Run it: `npm run example -- residential-foundation-layout`.
 */
import { building, defineScript, structural, units, type FoundationSpec } from "@permitzip/bim-script";

const { ft, in: inch } = units;
const X0 = 1500;
const Y0 = -900;
const at = (x: number, y: number) => ({ x: ft(X0 + x), y: ft(Y0 + y) });
const CUBIC_YARD = 914.4 ** 3;

export default defineScript({
  kind: "layout",
  reads: { all: true },
  parameters: {},
  notes: { publicNote: "Lay out strip footings, stem walls, pads and pedestals under the walls and posts named as bearing, for a small house on SAMPLE soil and loads." },
  run(ctx) {
    // 1. The house. Its walls stand on Level 1; the footings are 24 in below.
    const level = building.level(ctx, { name: "Foundation example", elevation: ft(0) });
    const wall = (a: [number, number], b: [number, number]) => building.wall(ctx, { level, from: at(...a), to: at(...b), thickness: inch(5.5), height: ft(9) });
    const south = wall([0, 0], [36, 0]);
    const east = wall([36, 0], [36, 24]);
    const north = wall([36, 24], [0, 24]);
    const west = wall([0, 24], [0, 0]);
    const middle = wall([20, 0], [20, 24]);
    const garden = wall([36, 0], [40, 0]);
    const lower = wall([40, 0], [46, 0]);
    wall([0, 10], [8, 10]);
    const post = (label: string, x: number, y: number) => building.column(ctx, { level, at: at(x, y), width: inch(5.5), depth: inch(5.5), height: ft(9), material: "wood", mark: label });
    const inner = post("Inside post", 28, 12);
    const porch = post("Porch post", 10, -8);

    const NAMES: Readonly<Record<string, string>> = { [south]: "south wall", [east]: "east wall", [north]: "north wall", [west]: "west wall", [middle]: "middle wall", [garden]: "garden wall", [lower]: "lower garden wall", [inner]: "inside post", [porch]: "porch post" };
    const name = (id: string) => NAMES[id] ?? id;

    // 2. What bears, and every size, stated.
    const strip = { width: inch(16), thickness: inch(8), top: inch(-24) };
    const stem = { thickness: inch(8), fc: units.of("stress", 3000, "psi") };
    const pad = { width: inch(48), thickness: inch(12), top: inch(-24) };
    const pedestal = { width: inch(12) };
    const spec: FoundationSpec = {
      level,
      walls: [
        ...[south, east, north, west, middle, garden].map((w, i) => ({ wall: w, name: name(w), strip: { ...strip, mark: `XF${i + 1}` }, stem: { ...stem, mark: `XS${i + 1}` } })),
        { wall: lower, name: name(lower), strip: { ...strip, top: inch(-30), mark: "XF7" }, stem: { ...stem, mark: "XS7" } },
      ],
      columns: [{ column: inner, name: name(inner), pad: { ...pad, mark: "XP1" }, pedestal: { ...pedestal, mark: "XD1" } }, { column: porch, name: name(porch), pad: { ...pad, mark: "XP2" }, pedestal: { ...pedestal, mark: "XD2" } }],
      design: {
        allowableBearingPsf: 2000, soilSource: "SAMPLE: replace with the soil report", loadSource: "SAMPLE: loads on top of each footing, stem or pedestal included", soilDepthFt: 1, fcPsi: 3000,
        // No bars are given for the strips and they aren't said to be plain concrete: their soil pressure is checked and their concrete isn't.
        pad: { size: "#4", count: 6 },
        // The garden walls' loads aren't known yet, so they aren't given.
        loads: { [south]: { dead: 900, live: 600 }, [north]: { dead: 900, live: 600 }, [east]: { dead: 700 }, [west]: { dead: 700 }, [middle]: { dead: 800, live: 1100 }, [inner]: { dead: 3000, live: 4000 }, [porch]: { dead: 1200, live: 1800 } },
      },
    };
    const plan = structural.foundationPlan(ctx, spec);
    const yards = (mm3: number) => `${(mm3 / CUBIC_YARD).toFixed(2)} cu yd`;
    ctx.report("2. The plan", {
      canBeLaid: plan.complete,
      strips: plan.strips.map((s) => `${name(s.wall)}: ${(s.lengthMm / 304.8).toFixed(2)} ft${s.buttsTo.length ? `, butts to ${s.buttsTo.map(name).join(" and ")}` : ", runs through"}`),
      concrete: { strips: yards(plan.concreteMm3.strips), stemWalls: yards(plan.concreteMm3.stems), pads: yards(plan.concreteMm3.pads), pedestals: yards(plan.concreteMm3.pedestals), total: yards(plan.concreteMm3.total) },
      strength: plan.checks.map((c) => `${name(c.hostId)}: ${c.status}${c.bearingPsf === null ? "" : `, soil ${c.bearingPsf} psf`}${c.concreteRatio === null ? "" : `, concrete ${c.concreteRatio.toFixed(2)}`}. ${c.why}`),
      findings: plan.findings.map((f) => `${f.severity}: ${f.message}`),
    });

    // 3. Footing tops that don't match at a corner are refused, not averaged.
    const wrong = structural.foundationPlan(ctx, { level, walls: [{ wall: south, name: name(south), strip, stem }, { wall: east, name: name(east), strip: { ...strip, top: inch(-28) }, stem }] });
    ctx.report("3. A plan it refuses", { canBeLaid: wrong.complete, why: wrong.findings.map((f) => f.message) });

    // 4. Laid as ordinary elements.
    const laid = structural.layFoundation(ctx, spec);
    ctx.report("4. Laid", { strips: Object.keys(laid.made.strips).length, stemWalls: Object.keys(laid.made.stems).length, pads: Object.keys(laid.made.pads).length, pedestals: Object.keys(laid.made.pedestals).length, southStem: building.wallSupport(ctx, laid.made.stems[south] ?? "").state });
    ctx.label(`Foundation: ${plan.strips.length} strips and ${plan.pads.length} pads, ${yards(plan.concreteMm3.total)}. SAMPLE values, not for construction.`);
  },
});
