// SPDX-License-Identifier: Apache-2.0
import { z } from "zod";
import { parseCfsDesignation, cfsGross, type CfsShape } from "./cfs-section";
import {
  axialCompression, axialTension, CFS_E, endBearing, screwShear, screwTension, serviceInertia, strongAxisBending, studEndInTrack, studInSlipTrack, webCrippling, webShear,
  type CfsHole, type CfsMaterial, type CfsStrength,
} from "./cfs-strength";

/**
 * One cold-formed steel member checked against stated loads: a simply
 * supported stud, joist, rafter or header with a uniform load across it and an
 * axial load along it. The demand is worked out here, apart from the strength
 * in cfs-strength, and every load arrives with its source. A check that has no
 * input is reported as not checked. It never counts as passing.
 *
 * A pass is the member's own. How its load leaves each end is checked where a
 * rule covers it and named where it belongs to something else.
 */

const inches = z.number().finite().positive();
const words = z.string().trim().min(3).max(300);

/** How one end is held, and what takes its load. */
export const cfsEndSchema = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("track"), thicknessIn: inches, fuKsi: inches, place: z.enum(["interior", "opening_lips", "opening_web"]).default("interior"),
    /** Under an axial load: the largest gap allowed between the stud's cut end and the track's web, and where that is specified. */
    seat: z.strictObject({ gapIn: z.number().finite().nonnegative().max(0.5), source: words }).optional(),
  }),
  z.strictObject({ kind: z.literal("slip_track"), thicknessIn: inches, fyKsi: inches.max(80), legIn: inches, gapIn: inches, studSpacingIn: inches }),
  z.strictObject({ kind: z.literal("bearing"), lengthIn: inches }),
  z.strictObject({ kind: z.literal("connector"), source: words }),
]);
export type CfsEnd = z.output<typeof cfsEndSchema>;

export const cfsHoleSchema = z.strictObject({ depthIn: inches, lengthIn: inches, spacingIn: inches, endClearIn: inches });

export const cfsMemberSchema = z.strictObject({
  designation: z.string().trim().min(6).max(20),
  /** From the maker's own literature, where they differ from the trade's usual ones. */
  dimensions: z.strictObject({ webIn: inches.optional(), flangeIn: inches.optional(), lipIn: inches.optional(), radiusIn: inches.optional(), thicknessIn: inches.optional(), source: words }).optional(),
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
  /** A moment held along the member besides the uniform load's, such as an axial load off the centroid. */
  momentLbFt: z.number().finite().nonnegative().default(0),
  /** The largest load that arrives at one place on the flange, such as a cripple's on a header, and the length it bears over. Its bending is already in the uniform load. */
  concentrated: z.strictObject({ loadLb: z.number().finite().positive(), lengthIn: inches }).optional(),
  /** How each end is held, or the bottom one where the top differs. */
  end: cfsEndSchema.optional(),
  top: cfsEndSchema.optional(),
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
  /** End loads that leave through something checked elsewhere. A pass does not cover these. */
  external: string[];
}

/** Strength divided by its safety factor, or times its resistance factor. */
export function availableStrength(s: Extract<CfsStrength, { ok: true }>, method: "ASD" | "LRFD"): number {
  return method === "ASD" ? s.nominal / s.safety : s.nominal * s.phi;
}

const factor = (s: Extract<CfsStrength, { ok: true }>, method: "ASD" | "LRFD"): string =>
  method === "ASD" ? `omega ${s.safety.toFixed(2)}` : `phi ${s.phi.toFixed(2)}`;

export function shapeOf(input: Pick<CfsMemberParsed, "designation" | "dimensions">) {
  const { source: _source, ...entered } = input.dimensions ?? { source: "" };
  return parseCfsDesignation(input.designation, entered);
}

export function checkCfsMember(input: CfsMemberParsed): CfsMemberResult | { refused: string } {
  const parsed = shapeOf(input);
  if (!parsed.ok) return { refused: parsed.reason };
  const { shape } = parsed;
  if (shape.kind !== "stud") return { refused: `${shape.designation} is a ${shape.kind}. This checks lipped C-sections only: track strength is not worked out here.` };
  if (input.axialLb === 0 && input.uniformPlf === 0 && input.momentLbFt === 0) return { refused: "There is no load to check for strength. A member with no stated load is not a member that passes." };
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
  const steady = (input.momentLbFt * 12) / 1000 / count;
  const moment = (w * L ** 2) / 8 + steady;
  const shear = (w * L) / 2 + steady / L;
  const external: string[] = [];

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
  const ma = moment > 0 ? add("bending", "Strong-axis bending", "lbf.ft", moment, bending, 1000 / 12) : null;
  const va = shear > 0 ? add("shear", "Shear", "lbf", shear, shearStrength) : null;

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
      worst = Math.max(worst, Math.hypot(((w * x * (L - x)) / 2 + steady) / mao, (w * (L / 2 - x) + steady / L) / va));
    }
    checks.push({ key: "bending_shear", label: "Bending with shear", status: worst <= 1 ? "ok" : "over", demand: worst, capacity: 1, unit: "1", ratio: worst, clause: "H2", how: "the worst station along the span" });
  }
  if (input.concentrated) {
    const P = input.concentrated.loadLb / 1000 / count;
    const web = webCrippling(shape, m, input.concentrated.lengthIn, "interior-one-flange");
    add("concentrated", "Load at one place on the web", "lbf", P, web);
    if (web.ok && bracedLocal.ok && moment > 0) {
      const sum = (0.91 * P) / web.nominal + moment / bracedLocal.nominal;
      const most = method === "ASD" ? 1.33 / 1.7 : 1.33 * 0.9;
      checks.push({ key: "bending_crippling", label: "Bending with web crippling", status: sum <= most ? "ok" : "over", demand: sum, capacity: most, unit: "1", ratio: sum / most, clause: "H3", how: "the load taken at the place of largest moment" });
    }
  }
  const ends: [string, string, CfsEnd | undefined][] = input.top ? [["end", "bottom end", input.end], ["top", "top end", input.top]] : [["end", "each end", input.end]];
  for (const [key, where, end] of ends) {
    const open = (suffix: string, label: string, demand: number, clause: string, how: string) =>
      checks.push({ key: `${key}${suffix}`, label, status: "not_checked", demand: demand * 1000 * count, capacity: null, unit: "lbf", ratio: null, clause, how });
    if (shear > 0) {
      const label = `Reaction on the web, ${where}`;
      if (!end) open("", label, shear, "G5", "State how the ends are held: in track, on a bearing or by a connector.");
      else if (end.kind === "connector") { external.push(`${label}: ${end.source}`); open("", label, shear, "-", `The reaction leaves through a connector: ${end.source}. Check it there.`); }
      else if (end.kind === "track") add(key, label, "lbf", shear, studEndInTrack(shape, m, end, end.place, Math.max(0, axial), hole));
      else if (end.kind === "slip_track") add(key, label, "lbf", shear, studInSlipTrack(shape, m, end, Math.max(0, axial)));
      else add(key, label, "lbf", shear, webCrippling(shape, m, end.lengthIn, "end-one-flange", { hole }));
    }
    if (axial !== 0) {
      const label = `Axial load through the ${where}`;
      const suffix = "_axial";
      if (!end) open(suffix, label, Math.abs(axial), "S240-15 C3.4.3", "State how the axial load leaves the ends.");
      else if (end.kind === "connector") { external.push(`${label}: ${end.source}`); open(suffix, label, Math.abs(axial), "-", `The load leaves through a connector: ${end.source}. Check it there.`); }
      else if (axial < 0) open(suffix, label, -axial, "J4", "Uplift leaves a track through its screws and anchors. Give the end as a connector, with where it is checked.");
      else if (end.kind === "slip_track") add(`${key}${suffix}`, label, "lbf", axial, studInSlipTrack(shape, m, end, axial));
      else if (end.kind === "bearing") open(suffix, label, axial, "-", "An axial load does not leave through a web bearing. Say what takes it.");
      else if (!end.seat) open(suffix, label, axial, "S240-15 C3.4.3", "State the largest gap allowed between the stud and the track's web, and where it is specified.");
      else if (shape.mils <= 54 && end.seat.gapIn > 0.125 + 1e-9) checks.push({ key: `${key}${suffix}`, label, status: "over", demand: end.seat.gapIn, capacity: 0.125, unit: "in", ratio: end.seat.gapIn / 0.125, clause: "S240-15 C3.4.3", how: "the gap at the seat is more than the 1/8 in an axially loaded stud may have" });
      else add(`${key}${suffix}`, label, "lbf", axial, endBearing(shape, m));
    }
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
  // A connector's own check belongs to the connector: it doesn't hold this member open, and `external` names it.
  const elsewhere = (c: CfsCheck) => c.status === "not_checked" && ends.some(([key, , end]) => end?.kind === "connector" && (c.key === key || c.key === `${key}_axial`));
  const complete = checks.every((c) => c.status === "ok" || c.status === "over" || elsewhere(c));
  return { shape, checks, complete, passes: complete && checks.every((c) => c.status !== "over"), worst: ratios.length ? Math.max(...ratios) : null, external };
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

const sheet = z.strictObject({ thicknessIn: inches, fyKsi: inches.optional(), fuKsi: inches });
export const cfsScrewSchema = z.strictObject({
  /** The member in contact with the screw head. */
  head: sheet,
  far: sheet,
  screw: z.strictObject({
    size: z.string().trim().min(1).max(40), diameterIn: inches, nominalShearLb: inches, source: words,
    /** For tension: the head or washer across, and the screw's own strength from its maker. */
    headIn: inches.optional(), nominalTensionLb: inches.optional(),
  }),
  count: z.number().int().positive().max(200),
  shearLb: z.number().finite().nonnegative(),
  tensionLb: z.number().finite().nonnegative().default(0),
  /** Center to center, and center to the nearest edge or end, as detailed. */
  spacingIn: inches.optional(),
  edgeIn: inches.optional(),
  loadSource: words,
  method: z.enum(["ASD", "LRFD"]),
});

export type CfsScrewInput = z.input<typeof cfsScrewSchema>;

/** The shear check, with every other check the joint needs beside it. */
export interface CfsScrewResult extends CfsCheck {
  readonly joint: readonly CfsCheck[];
  /** Every check the joint needs was made. Shear alone is not a joint. */
  readonly complete: boolean;
  readonly passes: boolean;
}

/** A screwed joint, AISI S100-16 J4: shear, tension, the two together, spacing and edge distance. What has no input is named and left open. */
export function checkCfsScrews(input: z.output<typeof cfsScrewSchema>): CfsScrewResult {
  const { head, far, screw, count, method } = input;
  const joint: CfsCheck[] = [];
  const add = (key: string, label: string, demand: number, s: CfsStrength): CfsCheck => {
    const base = { key, label, unit: "lbf" as const, demand, clause: s.clause };
    let c: CfsCheck;
    if (!s.ok) c = { ...base, status: "unsupported", capacity: null, ratio: null, how: s.reason };
    else {
      const capacity = availableStrength(s, method) * 1000 * count;
      c = { ...base, status: demand <= capacity ? "ok" : "over", capacity, ratio: demand / capacity, how: `${s.mode}, ${factor(s, method)}, ${count} screws` };
    }
    joint.push(c);
    return c;
  };
  const v = screwShear(head, far, { diameterIn: screw.diameterIn, nominalShearKip: screw.nominalShearLb / 1000 });
  const shear = add("screws", "Screws in shear", input.shearLb, v);
  const T = input.tensionLb;
  if (T > 0) {
    const pull = screwTension(head, far, { diameterIn: screw.diameterIn, headIn: screw.headIn ?? 0, nominalTensionKip: (screw.nominalTensionLb ?? 0) / 1000 });
    add("pull_out", "Pull-out", T, pull.pullOut);
    add("pull_over", "Pull-over", T, pull.pullOver);
    add("screw_tension", "Screws in tension", T, pull.screw);
    if (input.shearLb > 0) {
      const [V1, T1] = [input.shearLb / 1000 / count, T / 1000 / count];
      const both = (key: string, label: string, clause: string, sum: number, most: number, limit: string | null) =>
        joint.push(limit
          ? { key, label, status: "unsupported", demand: null, capacity: null, unit: "1", ratio: null, clause, how: limit }
          : { key, label, status: sum <= most ? "ok" : "over", demand: sum, capacity: most, unit: "1", ratio: sum / most, clause, how: "shear and tension together" });
      const pick = (asd: number, lrfd: number, k: number) => (method === "ASD" ? k / asd : k * lrfd);
      const size = Number(/(\d+)/.exec(screw.size)?.[1] ?? 0);
      const [t1, t2] = [head.thicknessIn, far.thicknessIn];
      const wide = Math.min(screw.headIn ?? 0, 0.75);
      const over = !(t1 >= 0.0285 && t1 <= 0.0445 && [12, 14].includes(size) && head.fuKsi <= 70 && t2 / t1 >= 2.5 && (screw.headIn ?? 0) <= 0.75) ? "Outside J4.5.1's tested range: a 0.0285 to 0.0445 in sheet under a No. 12 or 14 screw head, on steel at least 2.5 times as thick." : null;
      both("shear_pull_over", "Shear with pull-over", "J4.5.1", V1 / (2.7 * t1 * screw.diameterIn * head.fuKsi) + (0.71 * T1) / (1.5 * t1 * wide * head.fuKsi), pick(2.35, 0.65, 1.1), pull.pullOver.ok ? over : pull.pullOver.reason);
      const grade = far.fyKsi === undefined ? null : far.fuKsi / far.fyKsi;
      const out = grade === null ? "State the far sheet's Fy." : !(t2 >= 0.0297 && t2 <= 0.0724 && [8, 10, 12, 14].includes(size) && far.fuKsi <= 121 && grade >= 1 && grade <= 1.62) ? "Outside J4.5.2's tested range: a 0.0297 to 0.0724 in far sheet, No. 8 to 14 screws, Fu over Fy from 1 to 1.62." : null;
      both("shear_pull_out", "Shear with pull-out", "J4.5.2", V1 / (4.2 * Math.sqrt(t2 ** 3 * screw.diameterIn) * far.fuKsi) + T1 / (0.85 * t2 * screw.diameterIn * far.fuKsi), pick(2.55, 0.6, 1.15), out);
      both("shear_tension", "Shear with tension in the screw", "J4.5.3", V1 / (screw.nominalShearLb / 1000) + T1 / ((screw.nominalTensionLb ?? 0) / 1000), pick(3, 0.5, 1.3), pull.screw.ok ? null : pull.screw.reason);
    }
  }
  const room = (key: string, label: string, have: number | undefined, times: number, clause: string) => {
    const least = times * screw.diameterIn;
    joint.push(have === undefined
      ? { key, label, status: "not_checked", demand: null, capacity: least, unit: "in", ratio: null, clause, how: `State it: at least ${least.toFixed(2)} in.` }
      : { key, label, status: have >= least - 1e-9 ? "ok" : "over", demand: have, capacity: least, unit: "in", ratio: least / have, clause, how: `at least ${times} screw diameters` });
  };
  if (count > 1) room("spacing", "Screw spacing", input.spacingIn, 3, "J4.1");
  room("edge", "Edge distance", input.edgeIn, 1.5, "J4.2");
  const complete = joint.every((c) => c.status === "ok" || c.status === "over");
  return { ...shear, joint, complete, passes: complete && joint.every((c) => c.status === "ok") };
}
