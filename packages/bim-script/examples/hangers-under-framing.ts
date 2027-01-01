// SPDX-License-Identifier: Apache-2.0
/**
 * Hang a pipe under the rafters of a framed wood roof.
 *
 * A framed roof has no deck slab over its framing, so `routes.placeHanger` with
 * `rods: "to_structure"` runs the rod to the underside of the modeled rafter
 * over it, and centers it on that rafter. Between two rafters it refuses and
 * places nothing. Cold-formed steel roof framing counts the same way, and so
 * does either one under bare metal deck.
 *
 * Geometry only: no anchor, fastener, panel point or capacity is checked.
 *
 * Run it: `npm run example -- hangers-under-framing`.
 */
import { building, defineScript, routes, structural, units } from "@permitzip/bim-script";

const { ft, in: inch } = units;
// Outside the building in the Showcase demo.
const X0 = 1800 * 12;
const Y0 = 1600 * 12;

export default defineScript({
  kind: "route",
  reads: { all: true },
  parameters: {},
  run(ctx) {
    const at = (x: number, y: number) => ({ x: inch(X0 + x), y: inch(Y0 + y) });
    const level = ctx.model.levels().find((l) => l.name === "Level 1")?.id ?? building.level(ctx, { name: "Level 1", elevation: ft(0) });
    const underside = 96 + 7.25 * Math.sqrt(1.25) - 8;
    building.wall(ctx, { id: "huf-south", level, from: at(0, 2.75), to: at(360, 2.75), thickness: inch(5.5), height: inch(96) });
    building.wall(ctx, { id: "huf-north", level, from: at(0, 285.25), to: at(360, 285.25), thickness: inch(5.5), height: inch(96) });
    building.roof(ctx, { id: "huf-roof", level, points: [at(0, -12), at(360, -12), at(360, 300), at(0, 300)], form: "gable", slopeDirectionDeg: 90, slopeRise: 0.5, thickness: inch(1), baseOffset: inch(underside) });
    structural.frameRoof(ctx, { roof: "huf-roof", rafterSize: "2x8", spacing: inch(16), supports: ["huf-south-1", "huf-north-1"], id: "huf-framing", ridge: { kind: "beam", size: "3-2x12", posts: [inch(2.75), ft(15), inch(357.25)], postSize: "6x6", postBase: ft(0) } });

    // The seventh rafter is centered 96.75 in. along; the pipe runs across the rafters.
    const pipe = routes.along(ctx, { id: "huf-pipe", level, domain: "pipe", size: routes.pipe(inch(2), "copper"), system: { id: "huf-cw", kind: "domestic_cold_water", name: "Cold water (framing hanger demo)" }, height: inch(60), points: [at(24, 72), at(336, 72)] }).segment(1);
    const hanger = routes.placeHanger(ctx, { segment: pipe, at: inch(96.75 - 24), rods: "to_structure", id: "huf-hanger" });
    ctx.report("hanger under a rafter", { rodLengthMm: hanger.rodLengthMm, movedToCenter: hanger.centered ?? null });
    ctx.note({ publicNote: "Framed a synthetic wood gable roof and hung a pipe under one of its rafters." });
    ctx.label("Hang a pipe under a roof rafter");
  },
});
