// SPDX-License-Identifier: Apache-2.0
import { z } from "zod";
import { parseCfsDesignation, cfsGross, type CfsShape } from "./cfs-section";
import {
  axialCompression, axialTension, CFS_E, screwShear, serviceInertia, strongAxisBending, studInTrack, webCrippling, webShear,
  type CfsHole, type CfsMaterial, type CfsStrength,
} from "./cfs-strength";

/**
 * One cold-formed steel member checked against stated loads: a simply
 * supported stud, joist, rafter or header with a uniform load across it and an
 * axial load along it. The demand is worked out here, apart from the strength
 * in cfs-strength, and every load arrives with its source. A check that has no
 * input is reported as not checked. It never counts as passing.
 */

const inches = z.number().finite().positive();
const words = z.string().trim().min(3).max(300);

export const cfsHoleSchema = z.strictObject({ depthIn: inches, lengthIn: inches, spacingIn: inches, endClearIn: inches });

export const cfsMemberSchema = z.strictObject({
  designation: z.string().trim().min(6).max(20),
  /** From the maker's own literature, where they differ from the trade's usual ones. */
  dimensions: z.strictObject({ lipIn: inches.optional(), radiusIn: inches.optional(), thicknessIn: inches.optional(), source: words }).optional(),
  /** Two members side by side, webs carrying their own loads: a box or back-to-back header. */
  count: z.union([z.literal(1), z.literal(2)]).default(1),
  fyKsi: inches.max(80),
  fuKsi: inches.max(100),
  materialSource: words,
  method: z.enum(["ASD", "LRFD"]),
  lengthFt: z.number().finite().positive().max(60),
  /** Between braces against weak-axis buckling, and against twist. */
  lyIn: inches,
  ltIn: inches,
  bracingSource: words,
  /** True only where the compression flange is held along its length for every load here. */
  flangeBraced: z.boolean().default(false),
  /** Rotational restraint of the flange, kip-in per radian per inch. Zero unless there is evidence. */
  kPhi: z.strictObject({ value: z.number().finite().nonnegative(), source: words }).optional(),
  hole: cfsHoleSchema.optional(),
  /** Demands at the stated method's own load combination. Compression is positive. */
  axialLb: z.number().finite(),
  uniformPlf: z.number().finite().nonnegative(),
  combination: words,
  loadSource: words,
  /** Service load for deflection, and the limit as span over this number. */
  service: z.strictObject({ uniformPlf: z.number().finite().nonnegative(), spanOver: z.number().finite().min(60).max(1200), source: words }).optional(),
  /** Net area for a member in tension, square inches. */
  netAreaIn2: inches.optional(),
  /** How each end is held: seated in track with both flanges fastened, bearing on a support, or by a connector. */
  end: z.discriminatedUnion("kind", [
    z.strictObject({ kind: z.literal("track"), thicknessIn: inches, fuKsi: inches, place: z.enum(["interior", "opening_lips", "opening_web"]).default("interior") }),
    z.strictObject({ kind: z.literal("bearing"), lengthIn: inches }),
    z.strictObject({ kind: z.literal("connector"), source: words }),
  ]).optional(),
});
export type CfsMemberInput = z.input<typeof cfsMemberSchema>;
export type CfsMemberParsed = z.output<typeof cfsMemberSchema>;

export type CfsCheckStatus = "ok" | "over" | "not_checked" | "unsupported";
export interface CfsCheck {
  key: string;
  label: string;
  status: CfsCheckStatus;
  demand: number | null;
  capacity: number | null;
  unit: "lbf" | "lbf.ft" | "in" | "1";
  ratio: number | null;
  clause: string;
  how: string;
}
export interface CfsMemberResult {
  shape: CfsShape;
  checks: CfsCheck[];
  /** Every check that applies was made and is within its limit. */
  passes: boolean;
  complete: boolean;
  worst: number | null;
}

/** Strength divided by its safety factor, or times its resistance factor. */
export function availableStrength(s: Extract<CfsStrength, { ok: true }>, method: "ASD" | "LRFD"): number {
  return method === "ASD" ? s.nominal / s.safety : s.nominal * s.phi;
}

const factor = (s: Extract<CfsStrength, { ok: true }>, method: "ASD" | "LRFD"): string =>
  method === "ASD" ? `omega ${s.safety.toFixed(2)}` : `phi ${s.phi.toFixed(2)}`;

export function shapeOf(input: Pick<CfsMemberParsed, "designation" | "dimensions">) {
  const { lipIn, radiusIn, thicknessIn } = input.dimensions ?? {};
  return parseCfsDesignation(input.designation, { lipIn, radiusIn, thicknessIn });
}

export function checkCfsMember(input: CfsMemberParsed): CfsMemberResult | { refused: string } {
  const parsed = shapeOf(input);
  if (!parsed.ok) return { refused: parsed.reason };
  const { shape } = parsed;
  if (shape.kind !== "stud") return { refused: `${shape.designation} is a ${shape.kind}. This checks lipped C-sections only: track strength is not worked out here.` };
  if (input.axialLb === 0 && input.uniformPlf === 0) return { refused: "There is no load to check for strength. A member with no stated load is not a member that passes." };
  if (input.fuKsi < input.fyKsi) return { refused: "Fu is less than Fy." };
  const m: CfsMaterial = { fyKsi: input.fyKsi, fuKsi: input.fuKsi };
  const { method, count } = input;
  const hole: CfsHole | undefined = input.hole;
  const L = input.lengthFt * 12;
  const g = cfsGross(shape);
  const checks: CfsCheck[] = [];
  const kPhi = input.kPhi?.value;

  // Demand on one of the members, kips and inches.
  const w = input.uniformPlf / 12000 / count;
  const axial = input.axialLb / 1000 / count;
  const moment = (w * L ** 2) / 8;
  const shear = (w * L) / 2;

  const add = (
    key: string, label: string, unit: CfsCheck["unit"], demand: number, s: CfsStrength, scale = 1000,
  ): number | null => {
    if (!s.ok) {
      checks.push({ key, label, status: "unsupported", demand: demand * scale * count, capacity: null, unit, ratio: null, clause: s.clause, how: s.reason });
      return null;
    }
    const capacity = availableStrength(s, method);
    const ratio = demand / capacity;
    checks.push({
      key, label, status: ratio <= 1 ? "ok" : "over", demand: demand * scale * count, capacity: capacity * scale * count, unit, ratio, clause: s.clause,
      how: [`${s.mode}, ${factor(s, method)}`, ...s.notes].join(". "),
    });
    return capacity;
  };

  const bending = strongAxisBending(shape, m, { lyIn: input.lyIn, ltIn: input.ltIn }, { hole, kPhi, braced: input.flangeBraced });
  const bracedLocal = strongAxisBending(shape, m, { lyIn: 1, ltIn: 1 }, { hole, kPhi: 1e6, braced: true });
  const shearStrength = webShear(shape, m, hole);
  const ma = w > 0 ? add("bending", "Strong-axis bending", "lbf.ft", moment, bending, 1000 / 12) : null;
  const va = w > 0 ? add("shear", "Shear", "lbf", shear, shearStrength) : null;

  if (axial > 0) {
    const pa = add("compression", "Axial compression", "lbf", axial, axialCompression(shape, m, { lxIn: L, lyIn: input.lyIn, ltIn: input.ltIn }, { hole, kPhi }));
    if (pa !== null && ma !== null) {
      const pe = (Math.PI ** 2 * CFS_E * g.ixIn4) / L ** 2;
      const alpha = method === "ASD" ? 1.6 : 1;
      const left = 1 - (alpha * axial) / pe;
      const grow = left > 0 ? 1 / left : Infinity;
      const ratio = axial / pa + (grow * moment) / ma;
      checks.push({
        key: "axial_bending", label: "Compression with bending", status: ratio <= 1 ? "ok" : "over", demand: ratio, capacity: 1, unit: "1", ratio,
        clause: "H1.2, C1.2.1.1", how: `moment grown by ${Number.isFinite(grow) ? grow.toFixed(3) : "no limit"} for the axial load on the bowed member`,
      });
    }
  } else if (axial < 0) {
    const tension: CfsStrength = input.netAreaIn2 === undefined
      ? { ok: false, clause: "D3", reason: "State the net area at the connection." }
      : axialTension(shape, m, input.netAreaIn2);
    const ta = add("tension", "Axial tension", "lbf", -axial, tension);
    if (ta !== null && ma !== null) {
      const yieldMoment = (g.sxIn3 * m.fyKsi) * (method === "ASD" ? 1 / 1.67 : 0.9);
      const ratio = Math.max(moment / yieldMoment - axial / ta, moment / ma + axial / ta);
      checks.push({ key: "tension_bending", label: "Tension with bending", status: ratio <= 1 ? "ok" : "over", demand: ratio, capacity: 1, unit: "1", ratio, clause: "H1.1", how: "the larger of the tension-side and compression-side sums" });
    }
  }
  if (va !== null && bracedLocal.ok) {
    const mao = availableStrength(bracedLocal, method);
    let worst = 0;
    for (let i = 0; i <= 50; i++) {
      const x = (i / 100) * L;
      worst = Math.max(worst, Math.hypot((w * x * (L - x)) / 2 / mao, (w * (L / 2 - x)) / va));
    }
    checks.push({ key: "bending_shear", label: "Bending with shear", status: worst <= 1 ? "ok" : "over", demand: worst, capacity: 1, unit: "1", ratio: worst, clause: "H2", how: "the worst station along the span" });
  }
  if (w > 0) {
    const label = "End reaction on the web";
    const end = input.end;
    if (!end) checks.push({ key: "end", label, status: "not_checked", demand: shear * 1000 * count, capacity: null, unit: "lbf", ratio: null, clause: "G5", how: "State how the ends are held: in track, on a bearing or by a connector." });
    else if (end.kind === "connector") checks.push({ key: "end", label, status: "not_checked", demand: shear * 1000 * count, capacity: null, unit: "lbf", ratio: null, clause: "-", how: `The reaction leaves through a connector: ${end.source}. Check it there.` });
    else add("end", label, "lbf", shear, end.kind === "track" ? studInTrack(shape, m, end, end.place) : webCrippling(shape, m, end.lengthIn, "end-one-flange"));
  }
  if (input.service && input.service.uniformPlf > 0) {
    const ws = input.service.uniformPlf / 12000 / count;
    const deflection = (5 * ws * L ** 4) / (384 * CFS_E * serviceInertia(shape, (ws * L ** 2) / 8, hole));
    const limit = L / input.service.spanOver;
    checks.push({ key: "deflection", label: "Deflection", status: deflection <= limit ? "ok" : "over", demand: deflection, capacity: limit, unit: "in", ratio: deflection / limit, clause: "L2", how: `span over ${input.service.spanOver}, effective section at the service moment` });
  } else if (w > 0) {
    checks.push({ key: "deflection", label: "Deflection", status: "not_checked", demand: null, capacity: null, unit: "in", ratio: null, clause: "L2", how: "State the service load and the limit." });
  }
  const ratios = checks.flatMap((c) => (c.ratio === null ? [] : [c.ratio]));
  // A connector's own check belongs to the connector: it doesn't hold this member open.
  const complete = checks.every((c) => c.status === "ok" || c.status === "over" || (c.key === "end" && input.end?.kind === "connector"));
  return { shape, checks, complete, passes: complete && checks.every((c) => c.status !== "over"), worst: ratios.length ? Math.max(...ratios) : null };
}

export const cfsSelectSchema = z.strictObject({
  member: cfsMemberSchema.omit({ designation: true, dimensions: true }),
  candidates: z.array(z.strictObject({
    designation: z.string().trim().min(6).max(20),
    /** Whether someone confirmed this product can be had, and from what. */
    availability: z.enum(["verified", "unverified"]).default("unverified"),
    source: words.optional(),
    fyKsi: inches.max(80).optional(),
  })).min(1).max(60),
  /** Leave unverified products out of the choice, and say so. */
  verifiedOnly: z.boolean().default(false),
});
export type CfsSelectInput = z.input<typeof cfsSelectSchema>;

export interface CfsCandidate {
  designation: string;
  weightLbPerFt: number | null;
  worst: number | null;
  governs: string | null;
  verdict: "fits" | "rejected";
  reason: string;
}

/** Every candidate with its verdict, lightest that fits first. A list to choose from: it changes nothing. */
export function selectCfsSection(input: z.output<typeof cfsSelectSchema>): CfsCandidate[] {
  const rows = input.candidates.map((c): CfsCandidate => {
    const blank = { designation: c.designation, weightLbPerFt: null, worst: null, governs: null };
    const r = checkCfsMember({ ...input.member, designation: c.designation, fyKsi: c.fyKsi ?? input.member.fyKsi });
    if ("refused" in r) return { ...blank, verdict: "rejected", reason: r.refused };
    const worst = [...r.checks].sort((a, b) => (b.ratio ?? -1) - (a.ratio ?? -1))[0];
    const row = { ...blank, weightLbPerFt: cfsGross(r.shape).weightLbPerFt, worst: r.worst, governs: worst?.label ?? null };
    const over = r.checks.filter((k) => k.status === "over");
    if (over.length) return { ...row, verdict: "rejected", reason: over.map((k) => `${k.label} at ${(k.ratio ?? 0).toFixed(2)}`).join(", ") };
    const open = r.checks.find((k) => k.status === "unsupported" || k.status === "not_checked");
    if (!r.complete && open) return { ...row, verdict: "rejected", reason: `${open.label} not checked: ${open.how}` };
    if (input.verifiedOnly && c.availability !== "verified") return { ...row, verdict: "rejected", reason: "Its availability is not verified." };
    return { ...row, verdict: "fits", reason: c.availability === "verified" ? `Available per ${c.source ?? "a source not stated"}` : "Works by calculation. Confirm a supplier rolls it." };
  });
  return rows.sort((a, b) =>
    (a.verdict === "fits" ? 0 : 1) - (b.verdict === "fits" ? 0 : 1) ||
    (a.weightLbPerFt ?? Infinity) - (b.weightLbPerFt ?? Infinity) || (a.designation < b.designation ? -1 : 1));
}

export const cfsScrewSchema = z.strictObject({
  /** The member in contact with the screw head. */
  head: z.strictObject({ thicknessIn: inches, fuKsi: inches }),
  far: z.strictObject({ thicknessIn: inches, fuKsi: inches }),
  screw: z.strictObject({ size: z.string().trim().min(1).max(40), diameterIn: inches, nominalShearLb: inches, source: words }),
  count: z.number().int().positive().max(200),
  shearLb: z.number().finite().nonnegative(),
  loadSource: words,
  method: z.enum(["ASD", "LRFD"]),
});

export type CfsScrewInput = z.input<typeof cfsScrewSchema>;

/** A screwed joint in shear. Spacing and edge distance are the detailer's to check. */
export function checkCfsScrews(input: z.output<typeof cfsScrewSchema>): CfsCheck {
  const s = screwShear(input.head, input.far, { diameterIn: input.screw.diameterIn, nominalShearKip: input.screw.nominalShearLb / 1000 });
  const base = { key: "screws", label: "Screws in shear", unit: "lbf" as const, demand: input.shearLb, clause: s.clause };
  if (!s.ok) return { ...base, status: "unsupported", capacity: null, ratio: null, how: s.reason };
  const capacity = availableStrength(s, input.method) * 1000 * input.count;
  const ratio = input.shearLb / capacity;
  return { ...base, status: ratio <= 1 ? "ok" : "over", capacity, ratio, how: `${s.mode}, ${factor(s, input.method)}, ${input.count} screws` };
}
