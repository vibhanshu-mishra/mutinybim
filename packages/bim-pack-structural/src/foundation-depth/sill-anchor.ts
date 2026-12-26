// SPDX-License-Identifier: Apache-2.0
import { z } from "zod";

/**
 * One bolt of a sill plate in concrete: the concrete and the steel to ACI
 * 318-19 chapter 17 on factored loads, the wood plate and its washer to the
 * NDS 2018 on service loads. The two load levels are stated apart and never
 * turned into each other.
 *
 * The bolts of a plate stand in one row and share the load by their spacing,
 * so each keeps the concrete up to half way to its neighbor. For an evenly
 * loaded row that is the group's strength divided by its bolts.
 */

const pos = z.number().finite().positive();
const non = z.number().finite().nonnegative();
const words = z.string().trim().min(3).max(200);
/** On each foot of plate. */
export const sillLoads = z.strictObject({ upliftPlf: non.max(20_000).default(0), alongPlf: non.max(20_000).default(0), acrossPlf: non.max(20_000).default(0), combination: words, source: words });

export const ANCHOR_KINDS = ["headed", "hooked", "expansion", "undercut", "screw", "adhesive"] as const;
/** ACI 318-19 17.10.5.3 (a) to (d): how the tension on an earthquake anchor is limited. */
export const SEISMIC_TENSION_WAYS = ["ductile_anchor", "attachment_yields", "nonyielding_attachment", "overstrength"] as const;
export const SEISMIC_SHEAR_WAYS = ["attachment_yields", "nonyielding_attachment", "overstrength"] as const;

export const sillAnchorDesignSchema = z.strictObject({
  fcPsi: pos.min(2500).max(10_000),
  kind: z.enum(ANCHOR_KINDS),
  /** Specified yield and tensile strength of the bolt. */
  fyPsi: pos.max(150_000), fuPsi: pos.max(200_000),
  /** Ductile by the standard's own test: at least 14 percent elongation and 30 percent reduction of area. */
  ductile: z.boolean(),
  threadsPerIn: pos.max(40).optional(),
  /** Headed: the bearing area of the head or nut and plate, less the bolt's own. */
  headAreaIn2: pos.max(50).optional(),
  /** Hooked: from the inside of the shaft to the tip. */
  hookIn: pos.max(12).optional(),
  /** Post-installed: from the product's evaluation report. */
  report: z.strictObject({ name: words, category: z.enum(["1", "2", "3"]), pulloutLb: pos.optional(), criticalEdgeIn: pos.optional(), seismic: z.boolean() }).optional(),
  /** Only where an analysis shows the concrete stays uncracked at service loads. */
  uncracked: words.optional(),
  lightweight: pos.max(1).default(1),
  /** The top of the wall, footing or slab is taken as unreinforced around the bolt unless this names the bars. */
  supplementary: words.optional(),
  plate: z.strictObject({
    specificGravity: z.number().min(0.3).max(0.75), fcPerpPsi: pos.max(2000), fybPsi: pos.max(150_000).default(45_000), source: words,
    /** Load duration for the lateral check. Wet service and temperature factors for bolts and for bearing. */
    cd: pos.max(1.6), cmLateral: pos.max(1).default(1), cmBearing: pos.max(1).default(1), ct: pos.max(1).default(1),
  }),
  seismic: z.strictObject({
    category: z.enum(["C", "D", "E", "F"]),
    /** Earthquake is more than a fifth of the tension, or of the shear, in the combination stated. */
    tension: z.boolean(), shear: z.boolean(),
    tensionWay: z.strictObject({ way: z.enum(SEISMIC_TENSION_WAYS), source: words }).optional(),
    shearWay: z.strictObject({ way: z.enum(SEISMIC_SHEAR_WAYS), source: words }).optional(),
    /** IBC 2021 1905.1.8 exception 1: wood sill bolts held to the NDS instead. Names the record that adopts it. */
    woodSill: words.optional(),
  }).optional(),
});
export type SillAnchorDesign = z.output<typeof sillAnchorDesignSchema>;
export type SillAnchorDesignInput = z.input<typeof sillAnchorDesignSchema>;
export type SillLoads = z.output<typeof sillLoads>;
export interface SillWasher { readonly widthIn: number; readonly lengthIn: number; readonly holeIn: number }

/** Where one bolt stands. Distances from its center, inches; Infinity where there is no edge or neighbor. */
export interface AnchorPlace {
  readonly diameterIn: number; readonly embedIn: number;
  readonly faceNearIn: number; readonly faceFarIn: number; readonly endLeftIn: number; readonly endRightIn: number;
  readonly spacingLeftIn: number; readonly spacingRightIn: number;
  /** Concrete under the plate, straight down. */
  readonly depthIn: number;
  /** Length of plate this bolt holds. */
  readonly shareFt: number;
  readonly plateThicknessIn: number; readonly plateWidthIn: number;
  /** Bolt center to the nearest end and side of the plate. */
  readonly plateEndIn: number; readonly plateSideIn: number;
}
export interface AnchorItem {
  readonly key: string; readonly label: string; readonly status: "met" | "over" | "not_checked"; readonly demand: number; readonly capacity: number | null; readonly unit: "lb" | "in" | "1";
  /** Demand over capacity. Null for a dimension rule or one not checked. */
  readonly ratio: number | null; readonly clause: string; readonly combination: string; readonly why: string;
}

const ACI = "ACI 318-19 ", NDS = "NDS 2018 ";
const THREADS: Readonly<Record<string, number>> = { "0.5": 13, "0.625": 11, "0.75": 10, "0.875": 9, "1": 8 };
const n0 = (v: number) => Math.round(v).toLocaleString("en-US");
const n2 = (v: number) => (Number.isFinite(v) ? v.toFixed(2) : "none");

/** NDS 2018 12.3.1: a bolt in single shear, wood side member on concrete. `perp`: load across the grain. */
export function sillBoltLateralLb(i: { readonly diameterIn: number; readonly plateThicknessIn: number; readonly embedIn: number; readonly specificGravity: number; readonly fybPsi: number }, perp: boolean): { readonly z: number; readonly mode: string } {
  const d = i.diameterIn, ls = i.plateThicknessIn, lm = i.embedIn, fyb = i.fybPsi;
  const fem = 7500, fes = perp ? (6100 * i.specificGravity ** 1.45) / Math.sqrt(d) : 11_200 * i.specificGravity;
  const re = fem / fes, rt = lm / ls, k = perp ? 1.25 : 1;
  const k1 = (Math.sqrt(re + 2 * re ** 2 * (1 + rt + rt ** 2) + rt ** 2 * re ** 3) - re * (1 + rt)) / (1 + re);
  const k2 = -1 + Math.sqrt(2 * (1 + re) + (2 * fyb * (1 + 2 * re) * d ** 2) / (3 * fem * lm ** 2));
  const k3 = -1 + Math.sqrt((2 * (1 + re)) / re + (2 * fyb * (2 + re) * d ** 2) / (3 * fem * ls ** 2));
  const modes: readonly (readonly [string, number])[] = [
    ["Im", (d * lm * fem) / (4 * k)], ["Is", (d * ls * fes) / (4 * k)], ["II", (k1 * d * ls * fes) / (3.6 * k)],
    ["IIIm", (k2 * d * lm * fem) / ((1 + 2 * re) * 3.2 * k)], ["IIIs", (k3 * d * ls * fem) / ((2 + re) * 3.2 * k)], ["IV", ((d * d) / (3.2 * k)) * Math.sqrt((2 * fem * fyb) / (3 * (1 + re)))],
  ];
  const [mode, z] = modes.reduce((a, b) => (b[1] < a[1] ? b : a));
  return { z, mode };
}

/** ACI 318-19 17.6.2: breakout in tension, nominal, on the concrete this bolt keeps. */
export function tensionBreakoutLb(d: Pick<SillAnchorDesign, "fcPsi" | "kind" | "lightweight" | "uncracked" | "report">, p: AnchorPlace): { readonly lb: number; readonly hef: number; readonly areaIn2: number } {
  const post = d.kind !== "headed" && d.kind !== "hooked";
  const edges = [p.faceNearIn, p.faceFarIn, p.endLeftIn, p.endRightIn];
  const close = edges.filter((c) => c < 1.5 * p.embedIn);
  const widest = Math.max(...[p.spacingLeftIn, p.spacingRightIn].filter(Number.isFinite), 0);
  // 17.6.2.1.2: three or more edges closer than 1.5 hef.
  const hef = close.length >= 3 ? Math.min(p.embedIn, Math.max(Math.max(...close) / 1.5, widest <= 3 * p.embedIn ? widest / 3 : 0)) : p.embedIn;
  const r = 1.5 * hef;
  const side = (end: number, next: number) => Math.min(r, end, next / 2);
  const area = (side(p.endLeftIn, p.spacingLeftIn) + side(p.endRightIn, p.spacingRightIn)) * (Math.min(r, p.faceNearIn) + Math.min(r, p.faceFarIn));
  const least = Math.min(...edges);
  const psiEd = least >= r ? 1 : 0.7 + (0.3 * least) / r;
  const psiC = d.uncracked ? (post ? 1.4 : 1.25) : 1;
  const cac = d.report?.criticalEdgeIn;
  const psiCp = post && d.uncracked && cac !== undefined && least < cac ? Math.max(least, r) / cac : 1;
  const root = d.lightweight * Math.sqrt(d.fcPsi);
  const nb = d.kind === "headed" && hef >= 11 && hef <= 25 ? 16 * root * hef ** (5 / 3) : (post ? 17 : 24) * root * hef ** 1.5;
  return { lb: (area / (9 * hef * hef)) * psiEd * psiC * Math.min(1, psiCp) * nb, hef, areaIn2: area };
}

/** ACI 318-19 17.7.2: breakout in shear toward an edge `ca1` away, nominal. `sides`: the concrete each side of the bolt along that edge. */
export function shearBreakoutLb(d: Pick<SillAnchorDesign, "fcPsi" | "lightweight" | "uncracked">, p: Pick<AnchorPlace, "diameterIn" | "embedIn" | "depthIn">, ca1In: number, sides: readonly [number, number], edges: readonly [number, number], parallel: boolean): number {
  let ca1 = ca1In;
  // 17.7.2.1.2: narrow and thin at once.
  if (Math.max(...edges) < 1.5 * ca1 && p.depthIn < 1.5 * ca1) ca1 = Math.min(ca1, Math.max(Math.max(...edges) / 1.5, p.depthIn / 1.5));
  const r = 1.5 * ca1;
  const area = (Math.min(r, sides[0]) + Math.min(r, sides[1])) * Math.min(r, p.depthIn);
  const least = Math.min(...edges);
  const psiEd = parallel || least >= r ? 1 : 0.7 + (0.3 * least) / r;
  const psiH = p.depthIn < r ? Math.sqrt(r / p.depthIn) : 1;
  const le = Math.min(p.embedIn, 8 * p.diameterIn), root = d.lightweight * Math.sqrt(d.fcPsi) * ca1 ** 1.5;
  const vb = Math.min(7 * (le / p.diameterIn) ** 0.2 * Math.sqrt(p.diameterIn), 9) * root;
  return (parallel ? 2 : 1) * (area / (4.5 * ca1 * ca1)) * psiEd * (d.uncracked ? 1.4 : 1) * psiH * vb;
}

export function checkSillAnchor(d: SillAnchorDesign, p: AnchorPlace, loads: { readonly strength: SillLoads; readonly service: SillLoads }, washer: SillWasher | undefined): readonly AnchorItem[] {
  const items: AnchorItem[] = [];
  const S = loads.strength, A = loads.service, q = d.seismic, post = d.kind !== "headed" && d.kind !== "hooked";
  const open = (key: string, label: string, clause: string, combination: string, why: string, demand = 0, unit: AnchorItem["unit"] = "lb") => { items.push({ key, label, status: "not_checked", demand, capacity: null, unit, ratio: null, clause, combination, why }); };
  const upTo = (key: string, label: string, demand: number, capacity: number, unit: AnchorItem["unit"], clause: string, combination: string, why: string) => { const ratio = demand / capacity; items.push({ key, label, status: ratio <= 1 + 1e-9 ? "met" : "over", demand, capacity, unit, ratio, clause, combination, why }); return ratio; };
  const least = (key: string, label: string, needed: number, there: number, clause: string, why: string) => { items.push({ key, label, status: there >= needed - 1e-6 ? "met" : "over", demand: needed, capacity: there, unit: "in", ratio: null, clause, combination: "dimension", why }); };

  const [nu, vAlong, vAcross] = [S.upliftPlf, S.alongPlf, S.acrossPlf].map((w) => w * p.shareFt) as [number, number, number];
  const vu = Math.hypot(vAlong, vAcross);
  const threads = d.threadsPerIn ?? THREADS[String(p.diameterIn)];
  const ase = threads === undefined ? null : (Math.PI / 4) * (p.diameterIn - 0.9743 / threads) ** 2;
  const fu = Math.min(d.fuPsi, 1.9 * d.fyPsi, 125_000);
  const cat = d.report?.category;
  const phi = !post ? (d.supplementary ? 0.75 : 0.7) : cat === undefined ? null : ({ 1: [0.65, 0.75], 2: [0.55, 0.65], 3: [0.45, 0.55] } as const)[cat][d.supplementary ? 1 : 0];
  const phiPull = !post ? 0.7 : cat === undefined ? null : { 1: 0.65, 2: 0.55, 3: 0.45 }[cat];
  const phiShear = d.supplementary ? 0.75 : 0.7;
  // 17.10.5.4: concrete strengths in tension take 0.75 under earthquake tension.
  const quake = q?.tension ? 0.75 : 1, quakeWords = q?.tension ? " Times 0.75 for earthquake (17.10.5.4)." : "";
  if (post && !d.report) open("report", "Post-installed anchor: evaluation report", `${ACI}17.5.3, 17.6.3.2.1`, S.combination, "State the product's evaluation report. Its category sets the reduction factors, and its pullout strength can't be calculated.");
  if (post && q && d.report && !d.report.seismic) open("report_seismic", "Post-installed anchor: qualified for earthquake", `${ACI}17.10.1`, S.combination, "The report stated isn't one for earthquake use.");

  let rt = 0, rv = 0, unknown = false;
  const tension = (key: string, label: string, cap: number, clause: string, why: string) => { rt = Math.max(rt, upTo(key, label, nu, cap, "lb", clause, S.combination, why)); };
  const shear = (key: string, label: string, demand: number, cap: number, clause: string, why: string) => { rv = Math.max(rv, upTo(key, label, demand, cap, "lb", clause, S.combination, why)); };
  const steelMissing = "State threadsPerIn: the threaded area of this size isn't listed here.";

  // -- tension
  const breakout = tensionBreakoutLb(d, p);
  if (nu > 0) {
    if (ase === null) { unknown = true; open("tension_steel", "Bolt steel in tension", `${ACI}17.6.1.2`, S.combination, steelMissing, nu); }
    else tension("tension_steel", "Bolt steel in tension", (d.ductile ? 0.75 : 0.65) * ase * fu, `${ACI}17.6.1.2`, `Threaded area ${ase.toFixed(3)} in2 at ${n0(fu)} psi.`);
    if (phi === null) { unknown = true; open("tension_breakout", "Concrete breakout in tension", `${ACI}17.6.2`, S.combination, "Waits for the anchor's category.", nu); }
    else tension("tension_breakout", "Concrete breakout in tension", quake * phi * breakout.lb, `${ACI}17.6.2`, `${n0(breakout.areaIn2)} in2 of concrete, effective depth ${n2(breakout.hef)} in.${quakeWords}`);
    const crackedPull = d.uncracked ? 1.4 : 1;
    if (d.kind === "headed") {
      if (d.headAreaIn2 === undefined) { unknown = true; open("tension_pullout", "Pullout", `${ACI}17.6.3.2.2`, S.combination, "State headAreaIn2, the head's bearing area.", nu); }
      else {
        tension("tension_pullout", "Pullout", quake * 0.7 * crackedPull * 8 * d.headAreaIn2 * d.fcPsi, `${ACI}17.6.3.2.2(a)`, `Head bearing on ${n2(d.headAreaIn2)} in2.${quakeWords}`);
        const ca1 = p.faceNearIn;
        if (p.embedIn > 2.5 * ca1) {
          const end = Math.min(p.endLeftIn, p.endRightIn), corner = end < 3 * ca1 ? (1 + Math.min(3, Math.max(1, end / ca1))) / 4 : 1;
          const gaps = [p.spacingLeftIn, p.spacingRightIn].filter(Number.isFinite), next = gaps.length ? Math.min(...gaps) : Infinity;
          const nsb = 160 * ca1 * Math.sqrt(d.headAreaIn2) * d.lightweight * Math.sqrt(d.fcPsi) * corner * Math.min(1, next / (6 * ca1));
          tension("tension_side_face", "Side-face blowout", quake * (phi ?? 0.7) * nsb, `${ACI}17.6.4`, `${n2(ca1)} in to the face.${next < 6 * ca1 ? " Shared with the next bolt." : ""}${quakeWords}`);
        }
      }
    } else if (d.kind === "hooked") {
      const eh = d.hookIn;
      if (eh === undefined) { unknown = true; open("tension_pullout", "Pullout", `${ACI}17.6.3.2.2`, S.combination, "State hookIn, the hook's inside length.", nu); }
      else if (eh < 3 * p.diameterIn - 1e-6) { unknown = true; open("tension_pullout", "Pullout", `${ACI}17.6.3.2.2(b)`, S.combination, `The hook is ${n2(eh)} in, under the 3 diameters the equation covers.`, nu); }
      else tension("tension_pullout", "Pullout", quake * 0.7 * crackedPull * 0.9 * d.fcPsi * Math.min(eh, 4.5 * p.diameterIn) * p.diameterIn, `${ACI}17.6.3.2.2(b)`, `Hook ${n2(Math.min(eh, 4.5 * p.diameterIn))} in counted.${quakeWords}`);
    } else if (d.kind === "adhesive") { unknown = true; open("tension_bond", "Adhesive bond", `${ACI}17.6.5`, S.combination, "Bond isn't covered here. Take it from the product's own design.", nu); }
    else if (phiPull === null || d.report?.pulloutLb === undefined) { unknown = true; open("tension_pullout", "Pullout", `${ACI}17.6.3.2.1`, S.combination, "State report.pulloutLb. It comes from tests and can't be calculated.", nu); }
    else tension("tension_pullout", "Pullout", quake * phiPull * d.report.pulloutLb, `${ACI}17.6.3.2.1`, `${n0(d.report.pulloutLb)} lb in ${d.report.name}.${quakeWords}`);
    if (q?.tension) {
      const w = q.tensionWay;
      if (!w) open("seismic_tension", "Earthquake tension: how it is limited", `${ACI}17.10.5.3`, S.combination, "State tensionWay: a ductile anchor, a yielding or a nonyielding attachment, or loads with overstrength.", nu);
      else if (w.way === "ductile_anchor") open("seismic_tension", "Earthquake tension: how it is limited", `${ACI}17.10.5.3(a)`, S.combination, `Stated as a ductile anchor (${w.source}). Its stretch length and its steel governing by 1.2 aren't checked here.`, nu);
      else items.push({ key: "seismic_tension", label: "Earthquake tension: how it is limited", status: "met", demand: nu, capacity: null, unit: "lb", ratio: null, clause: `${ACI}17.10.5.3`, combination: S.combination, why: `Stated by the engineer: ${w.way.replace(/_/g, " ")} (${w.source}). The load given is taken to be that one.` });
    }
  }

  // -- shear
  const excepted = q?.woodSill !== undefined;
  const exceptionFails: string[] = [];
  if (excepted) {
    if (p.diameterIn > 0.625) exceptionFails.push("the bolt is over 5/8 in");
    if (p.embedIn < 7) exceptionFails.push("it goes in less than 7 in");
    if (p.faceNearIn < 1.75) exceptionFails.push("it is under 1-3/4 in from the face");
    if (Math.min(p.endLeftIn, p.endRightIn) < 15 * p.diameterIn) exceptionFails.push("it is under 15 diameters from the concrete's end");
    if (Math.abs(p.plateThicknessIn - 1.5) > 0.01 && Math.abs(p.plateThicknessIn - 2.5) > 0.01) exceptionFails.push("the plate isn't a 2 in or 3 in nominal one");
  }
  const byNds = excepted && !exceptionFails.length;
  if (vu > 0) {
    if (ase === null) { unknown = true; open("shear_steel", "Bolt steel in shear", `${ACI}17.7.1.2`, S.combination, steelMissing, vu); }
    else shear("shear_steel", "Bolt steel in shear", vu, (d.ductile ? 0.65 : 0.6) * 0.6 * ase * fu, `${ACI}17.7.1.2(b)`, "Threads in the shear plane.");
    const half: readonly [number, number] = [Math.min(p.endLeftIn, p.spacingLeftIn / 2), Math.min(p.endRightIn, p.spacingRightIn / 2)];
    const ends: readonly [number, number] = [p.endLeftIn, p.endRightIn], faces: readonly [number, number] = [p.faceNearIn, p.faceFarIn];
    let alongRatio = 0;
    if (vAlong > 0) {
      if (byNds) items.push({ key: "shear_breakout_along", label: "Concrete breakout, shear along the wall", status: "met", demand: vAlong, capacity: null, unit: "lb", ratio: null, clause: "IBC 2021 1905.1.8 exception 1", combination: S.combination, why: `Need not be computed: every condition is met, and the bolt is held to the NDS below (${q.woodSill}).` });
      else {
        if (exceptionFails.length) items.push({ key: "wood_sill_exception", label: "Wood sill bolt exception", status: "over", demand: 0, capacity: null, unit: "1", ratio: null, clause: "IBC 2021 1905.1.8 exception 1", combination: S.combination, why: `Asked for and doesn't apply: ${exceptionFails.join(", ")}. The concrete is checked instead.` });
        const cap = phiShear * shearBreakoutLb(d, p, p.faceNearIn, half, ends, true);
        alongRatio = vAlong / cap;
        shear("shear_breakout_along", "Concrete breakout, shear along the wall", vAlong, cap, `${ACI}17.7.2.1(c)`, `Twice the strength toward the face ${n2(p.faceNearIn)} in away.`);
        const end = Math.min(...ends);
        if (Number.isFinite(end)) {
          const e = phiShear * shearBreakoutLb(d, p, end, faces, faces, false);
          alongRatio = Math.max(alongRatio, vAlong / e);
          shear("shear_breakout_end", "Concrete breakout, shear toward the wall's end", vAlong, e, `${ACI}17.7.2.1(a)`, `${n2(end)} in to the end.`);
        }
      }
    }
    if (vAcross > 0) {
      const cap = phiShear * shearBreakoutLb(d, p, p.faceNearIn, half, ends, false);
      shear("shear_breakout_across", "Concrete breakout, shear across the wall", vAcross, cap, `${ACI}17.7.2.1(a)`, `${n2(p.faceNearIn)} in to the face.`);
      if (alongRatio > 0) { const both = alongRatio + vAcross / cap; rv = Math.max(rv, both); upTo("shear_breakout_both", "Concrete breakout, shear both ways", both, 1, "1", `${ACI}17.7.2`, S.combination, "The two ratios added. The standard gives no rule for both at once, and adding them is the least favorable reading."); }
    }
    const pry = byNds ? vAcross : vu;
    if (pry > 0) shear("shear_pryout", "Concrete pryout", pry, 0.7 * (p.embedIn < 2.5 ? 1 : 2) * breakout.lb, `${ACI}17.7.3`, "From the breakout strength in tension.");
    if (q?.shear && !byNds) {
      const w = q.shearWay;
      if (w) items.push({ key: "seismic_shear", label: "Earthquake shear: how it is limited", status: "met", demand: vu, capacity: null, unit: "lb", ratio: null, clause: `${ACI}17.10.6.3`, combination: S.combination, why: `Stated by the engineer: ${w.way.replace(/_/g, " ")} (${w.source}). The load given is taken to be that one.` });
      else open("seismic_shear", "Earthquake shear: how it is limited", `${ACI}17.10.6.3`, S.combination, "State shearWay, or the wood sill exception your building code gives.", vu);
    }
  }
  if (nu > 0 && vu > 0) {
    if (unknown) open("interaction", "Tension and shear together", `${ACI}17.8`, S.combination, "Waits for the items not checked.", 0, "1");
    else if (rt <= 0.2 || rv <= 0.2) items.push({ key: "interaction", label: "Tension and shear together", status: rt <= 1 && rv <= 1 ? "met" : "over", demand: Math.max(rt, rv), capacity: 1, unit: "1", ratio: Math.max(rt, rv), clause: `${ACI}17.8.2`, combination: S.combination, why: `One of the two is a fifth or less (${n2(rt)} and ${n2(rv)}), so they need not be added.` });
    else upTo("interaction", "Tension and shear together", rt + rv, 1.2, "1", `${ACI}17.8.3`, S.combination, `${n2(rt)} in tension and ${n2(rv)} in shear, up to 1.2.`);
  }

  // -- dimensions
  const near = Math.min(p.spacingLeftIn, p.spacingRightIn), edge = Math.min(p.faceNearIn, p.faceFarIn, p.endLeftIn, p.endRightIn);
  if (!post) {
    if (Number.isFinite(near)) least("spacing", "Bolt spacing", 4 * p.diameterIn, near, `${ACI}17.9.2`, "Four diameters for a cast-in bolt that isn't torqued.");
    least("edge", "Concrete cover to the bolt", p.diameterIn > 0.625 ? 2 : 1.5, edge - p.diameterIn / 2, `${ACI}17.9.2, 20.5.1.3`, "Formed concrete exposed to earth or weather.");
  } else if (Number.isFinite(near)) least("spacing", "Bolt spacing", d.kind === "screw" ? Math.max(0.6 * p.embedIn, 6 * p.diameterIn) : 6 * p.diameterIn, near, `${ACI}17.9.2`, "Unless the product's own tests allow less.");

  // -- the wood plate, service loads
  const [ta, la, ca] = [A.upliftPlf, A.alongPlf, A.acrossPlf].map((w) => w * p.shareFt) as [number, number, number];
  const wood = d.plate, D = p.diameterIn;
  const cEnd = Math.min(1, p.plateEndIn / (7 * D));
  if (la > 0) {
    const { z, mode } = sillBoltLateralLb({ ...p, specificGravity: wood.specificGravity, fybPsi: wood.fybPsi }, false);
    if (cEnd < 0.5 - 1e-9) open("plate_shear_along", "Plate on the bolt, load along it", `${NDS}12.5.1`, A.combination, `The bolt is ${n2(p.plateEndIn)} in from the plate's end, under 3.5 diameters.`, la);
    else upTo("plate_shear_along", "Plate on the bolt, load along it", la, z * wood.cd * wood.cmLateral * wood.ct * cEnd, "lb", `${NDS}12.3.1`, A.combination, `Yield mode ${mode}, ${n0(z)} lb before factors.`);
  }
  if (ca > 0) {
    const { z, mode } = sillBoltLateralLb({ ...p, specificGravity: wood.specificGravity, fybPsi: wood.fybPsi }, true);
    if (p.plateSideIn < 4 * D - 1e-6) open("plate_shear_across", "Plate on the bolt, load across it", `${NDS}Table 12.5.1C`, A.combination, `The bolt is ${n2(p.plateSideIn)} in from the plate's side and a load across the grain needs 4 diameters, ${n2(4 * D)} in.`, ca);
    else upTo("plate_shear_across", "Plate on the bolt, load across it", ca, z * wood.cd * wood.cmLateral * wood.ct, "lb", `${NDS}12.3.1`, A.combination, `Yield mode ${mode}, ${n0(z)} lb before factors.`);
  }
  if (ta > 0) {
    const w = washer, net = w ? Math.min(w.widthIn, p.plateWidthIn) * w.lengthIn - (Math.PI / 4) * w.holeIn ** 2 : 0;
    if (!w) open("washer_bearing", "Washer bearing on the plate", `${NDS}3.10.2`, A.combination, "State the washer: its size and hole.", ta);
    else if (net <= 0) open("washer_bearing", "Washer bearing on the plate", `${NDS}3.10.2`, A.combination, "The washer is no wider than its hole.", ta);
    else upTo("washer_bearing", "Washer bearing on the plate", ta, net * wood.fcPerpPsi * wood.cmBearing * wood.ct, "lb", `${NDS}3.10.2`, A.combination, `${n2(net)} in2 at ${n0(wood.fcPerpPsi)} psi (${wood.source}).`);
    open("plate_bending", "Plate bending across its grain", "SDPWS 2021 4.3.6.4", A.combination, "Uplift that reaches the plate through sheathing on one side bends it across the grain, and wood has no design value for that. Carry the uplift by a hold-down or strap, or show the plate washers and sheathing meet the shear wall standard.", ta);
  }
  return items;
}
