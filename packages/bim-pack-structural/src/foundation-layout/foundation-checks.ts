// SPDX-License-Identifier: Apache-2.0
import { z } from "zod";
import type { CalcOutput } from "@permitzip/bim-pack/runtime";
import { runSpreadFooting, spreadFootingInputSchema } from "../spread-footing";
import { runWallFooting, wallFootingInputSchema } from "../wall-footing";
import type { FoundationPlan } from "./foundation-plan";

/**
 * The strength of a planned foundation, through the two footing calculations
 * the project already has. Soil, concrete, bars and loads are stated with a
 * source; a footing with any of them missing is not checked, and says which.
 */

const non = z.number().finite().nonnegative();
const bars = z.strictObject({ size: z.string(), count: z.number().int().min(2).max(200) });
const loads = z.strictObject({ dead: non, live: non.default(0) });
export const foundationDesignSchema = z.strictObject({
  allowableBearingPsf: z.number().finite().positive().max(100_000),
  soilSource: z.string().trim().min(3).max(200),
  loadSource: z.string().trim().min(3).max(200),
  /** Soil over the footings. */
  soilDepthFt: non.max(50).default(0),
  fcPsi: z.number().finite().positive().optional(),
  fyPsi: z.number().finite().positive().optional(),
  strip: z.strictObject({ transverse: z.strictObject({ size: z.string(), spacingIn: z.number().finite().positive() }), longitudinal: bars.optional() }).optional(),
  pad: bars.optional(),
  /** Service loads on the top of each footing, stem wall or pedestal included: pounds a foot under a wall, pounds under a column. By id. */
  loads: z.record(z.string(), loads),
});
export type FoundationDesign = z.input<typeof foundationDesignSchema>;

export interface FoundationCheck {
  readonly hostId: string;
  readonly kind: "strip" | "pad";
  /** Everything together: over when anything made is not met, not_checked when a part was not made. */
  readonly status: "ok" | "over" | "not_checked";
  /** What fails, or what is missing. */
  readonly why: string;
  /** Service pressure on the soil, footing and soil over it included, against the stated allowable. Needs no bars. */
  readonly bearingPsf: number | null;
  readonly bearingRatio: number | null;
  /** The footing's own concrete and bars, by struct.wall_footing or struct.spread_footing: the worst demand over capacity. */
  readonly concrete: "ok" | "over" | "not_checked";
  readonly concreteRatio: number | null;
}

const CONCRETE_PCF = 150;
const SOIL_PCF = 120;

export function checkFoundation(plan: FoundationPlan, design: z.output<typeof foundationDesignSchema> | null, wallKind: (hostId: string) => "concrete" | "masonry" | null): FoundationCheck[] {
  const none = (hostId: string, kind: "strip" | "pad", why: string): FoundationCheck => ({ hostId, kind, status: "not_checked", why, bearingPsf: null, bearingRatio: null, concrete: "not_checked", concreteRatio: null });
  /** Soil first: load over area, the footing's weight, and the soil on what the wall or pedestal leaves uncovered. */
  const check = (hostId: string, kind: "strip" | "pad", d: z.output<typeof foundationDesignSchema>, load: number, areaFt2: number, coveredFt2: number, thicknessMm: number, concrete: string | (() => CalcOutput<unknown> | string)): FoundationCheck => {
    const psf = load / areaFt2 + (thicknessMm / 304.8) * CONCRETE_PCF + (1 - coveredFt2 / areaFt2) * d.soilDepthFt * SOIL_PCF;
    const bearingRatio = psf / d.allowableBearingPsf;
    const soil = bearingRatio > 1 + 1e-9 ? `Soil pressure is ${Math.round(psf)} psf against ${d.allowableBearingPsf} psf` : null;
    const base = { hostId, kind, bearingPsf: Math.round(psf), bearingRatio };
    const out = typeof concrete === "string" ? concrete : concrete();
    if (typeof out === "string") return { ...base, status: soil ? "over" : "not_checked", why: `${soil ?? "Soil pressure is met"}. Concrete not checked: ${out}`, concrete: "not_checked", concreteRatio: null };
    // The calculation's own soil line is left to the one above, which is the same sum.
    const ratios = out.values.flatMap((v) => (v.key.startsWith("utilisation_") && v.key !== "utilisation_bearing" && typeof v.value === "number" ? [v.value] : []));
    const failed = out.issues.filter((i) => i.severity === "error" && !/bearing \(service\)|soil pressure/i.test(i.message)).map((i) => i.message);
    const over = failed.length > 0;
    return { ...base, status: soil || over ? "over" : "ok", why: [soil, ...failed].filter((x) => x !== null).join(". ") || "Every check made is met", concrete: over ? "over" : "ok", concreteRatio: ratios.length ? Math.max(...ratios) : null };
  };
  const invalid = (e: z.ZodError): string => { const i = e.issues[0]; return `${i?.path.map(String).join(".") || "input"}: ${i?.message ?? "not covered"}`; };
  const material = { ...(design?.fcPsi ? { fc_psi: design.fcPsi } : {}), ...(design?.fyPsi ? { fy_psi: design.fyPsi } : {}) };
  const NO_DESIGN = "State the soil's allowable bearing pressure, the bars and the loads.";
  const NO_LOAD = "State the load on this footing.";
  const strips = plan.strips.map((s) => {
    const load = design?.loads[s.hostId];
    if (!design || !load) return none(s.hostId, "strip", design ? NO_LOAD : NO_DESIGN);
    const stem = plan.stems.find((x) => x.hostId === s.hostId);
    const type = stem ? "concrete" : wallKind(s.hostId);
    const wallMm = stem?.thicknessMm ?? s.wallThicknessMm;
    const bars = design.strip;
    const concrete = !bars ? "no bars are stated. A plain concrete footing is outside the calculation used here" : !type ? "the strip calculation covers a concrete or masonry wall, and this one is neither" : () => {
      const input = wallFootingInputSchema.safeParse({
        width_ft: s.widthMm / 304.8, thickness_in: s.thicknessMm / 25.4, wall_thickness_in: wallMm / 25.4, wall_type: type, dead_klf: load.dead / 1000, live_klf: load.live / 1000,
        allowable_bearing_psf: design.allowableBearingPsf, soil_depth_ft: design.soilDepthFt, ...material, transverse_bars: { size: bars.transverse.size, spacing_in: bars.transverse.spacingIn }, ...(bars.longitudinal ? { longitudinal_bars: bars.longitudinal } : {}),
      });
      return input.success ? runWallFooting(input.data) : invalid(input.error);
    };
    return check(s.hostId, "strip", design, load.dead + load.live, s.widthMm / 304.8, wallMm / 304.8, s.thicknessMm, concrete);
  });
  const pads = plan.pads.map((p) => {
    const load = design?.loads[p.hostId];
    if (!design || !load) return none(p.hostId, "pad", design ? NO_LOAD : NO_DESIGN);
    const pedestal = plan.pedestals.find((x) => x.hostId === p.hostId);
    const bars = design.pad;
    const concrete = !bars ? "no bars are stated. A plain concrete footing is outside the calculation used here" : !pedestal || pedestal.round ? "it needs a rectangular pedestal. For a base plate, use structural.padFootingAssembly" : () => {
      const input = spreadFootingInputSchema.safeParse({
        width_x_ft: p.widthMm / 304.8, width_y_ft: p.depthMm / 304.8, thickness_in: p.thicknessMm / 25.4, column_x_in: pedestal.widthMm / 25.4, column_y_in: pedestal.depthMm / 25.4, column_type: "concrete",
        dead_kip: load.dead / 1000, live_kip: load.live / 1000, allowable_bearing_psf: design.allowableBearingPsf, soil_depth_ft: design.soilDepthFt, ...material, bars_x: bars,
      });
      return input.success ? runSpreadFooting(input.data) : invalid(input.error);
    };
    const covered = pedestal ? (pedestal.round ? (Math.PI * pedestal.widthMm ** 2) / 4 : pedestal.widthMm * pedestal.depthMm) : 0;
    return check(p.hostId, "pad", design, load.dead + load.live, (p.widthMm * p.depthMm) / 304.8 ** 2, covered / 304.8 ** 2, p.thicknessMm, concrete);
  });
  return [...strips, ...pads];
}
