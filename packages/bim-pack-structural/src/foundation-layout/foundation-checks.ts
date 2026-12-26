// SPDX-License-Identifier: Apache-2.0
import { z } from "zod";
import type { CalcOutput } from "@permitzip/bim-pack/runtime";
import { bar, barSizeSchema, developmentLength, flexureCapacity, oneWayShearVc, PHI_BEARING, PHI_SHEAR, slabMinSteelRatio, type BarSize } from "../aci-concrete";
import { runSpreadFooting, spreadFootingInputSchema } from "../spread-footing";
import { runWallFooting, wallFootingInputSchema } from "../wall-footing";
import { bearingStrength, lineOfColumns, plainDepth, plainMoment, plainPunching, plainShear, punchingStrength, punchingStress, rigidPressure, rigidPressureTwoWay, settlement, stripOnSprings, type SoilLayer, type SoilPressure } from "./footing-engine";
import type { FoundationPlan, PlannedPad, PlannedPedestal, PlannedStrip } from "./foundation-plan";
import { casesIn, combinations, combine, FOOTING_CASES, type CaseValues, type LoadCombination, type LoadingEdition } from "./load-cases";

/**
 * A planned foundation checked against stated soil, concrete, bars and loads.
 * Soil and stability use allowable stress combinations, concrete uses
 * strength ones, each worked through whole. A dead and live load straight
 * down goes to the two footing calculations the project already has; a moment
 * is brought to them as the greatest pressure held over the whole footing,
 * which no section can exceed. What isn't stated is named, never assumed.
 */

const num = z.number().finite();
const non = num.nonnegative();
const source = z.string().trim().min(3).max(200);
const caseShape = { dead: num, live: num.default(0), roofLive: num.optional(), snow: num.optional(), wind: num.optional(), windAcross: num.optional(), seismic: num.optional(), seismicVertical: num.optional() };
const someCases = z.strictObject({ ...caseShape, dead: num.optional(), live: num.optional() });
const barsSchema = z.strictObject({ size: barSizeSchema, count: z.number().int().min(2).max(200) });
const pointSchema = z.strictObject({ ...caseShape, atFt: non, /** The loaded area's size along the strip, in. */ alongIn: num.positive().optional(), source: source.optional() });
const loads = z.strictObject({
  ...caseShape, dead: non, live: non.default(0),
  /** Level force at the top of the footing: across a strip, along a pad's width. */
  lateral: someCases.optional(),
  /** Moment at the top of the footing, lb-ft, the same way round. */
  moment: someCases.optional(),
  /** The same along a pad's depth. */
  lateralAcross: someCases.optional(), momentAcross: someCases.optional(),
  /** Concentrated loads on a strip, by distance from the start of its wall. */
  points: z.array(pointSchema).max(200).optional(),
  source: source.optional(),
});
const layer = z.union([
  z.strictObject({ fromFt: non, toFt: num.positive(), modulusKsf: num.positive() }),
  z.strictObject({ fromFt: non, toFt: num.positive(), cc: num.positive().max(5), cr: num.positive().max(5).optional(), e0: num.positive().max(10), initialPsf: num.positive(), pastPsf: num.positive().optional() }),
]).refine((l) => l.toFt > l.fromFt, "a layer's toFt must be below its fromFt");
export const foundationDesignSchema = z.strictObject({
  allowableBearingPsf: num.positive().max(100_000),
  soilSource: source,
  loadSource: source,
  /** Soil over the footings. */
  soilDepthFt: non.max(50).default(0),
  /** ASCE 7 combinations, needed for anything but dead and live load. */
  loading: z.strictObject({ edition: z.enum(["2016", "2022"]), source }).optional(),
  /** A strength-level bearing resistance from the same report, checked beside the allowable pressure and never in its place. */
  bearingStrength: z.strictObject({ nominalPsf: num.positive(), phi: num.positive().max(1), source }).optional(),
  /** For sliding and overturning: friction under the footing, passive resistance over its side if any, and the safety factor both must reach. */
  stability: z.strictObject({ friction: num.positive().max(2).optional(), passivePsf: non.optional(), factor: num.min(1).max(10), source }).optional(),
  /** Modulus of subgrade reaction, lb/in3, for concentrated loads on a strip. */
  subgrade: z.strictObject({ pci: num.positive(), source }).optional(),
  settlement: z.strictObject({ layers: z.array(layer).min(1).max(30), source, limitIn: num.positive().optional(), differentialIn: num.positive().optional() }).optional(),
  fcPsi: num.positive().optional(),
  fyPsi: num.positive().optional(),
  /** Plain concrete, where no bars are stated. Give the seismic design category: D to F limit it. */
  plain: z.strictObject({ seismicCategory: z.enum(["A", "B", "C", "D", "E", "F"]), /** ACI 318-19 14.1.4 (b): a detached one- or two-family house of stud bearing walls, three stories at most. */ studHouse: z.boolean().default(false) }).optional(),
  strip: z.strictObject({ transverse: z.strictObject({ size: z.string(), spacingIn: num.positive() }), longitudinal: z.strictObject({ size: z.string(), count: z.number().int().min(2).max(200) }).optional() }).optional(),
  pad: barsSchema.optional(),
  /** A pad under several columns: bars along it at the bottom and top, and across it. */
  combined: z.strictObject({ bottom: barsSchema, top: barsSchema, across: z.strictObject({ size: barSizeSchema, spacingIn: num.positive() }) }).optional(),
  /** Bars from footing to pedestal. */
  dowels: barsSchema.optional(),
  /** Service loads on the top of each footing, stem wall or pedestal included: pounds a foot along a wall, pounds under a column. By id. */
  loads: z.record(z.string(), loads).default({}),
});
export type FoundationDesign = z.input<typeof foundationDesignSchema>;
type Design = z.output<typeof foundationDesignSchema>;
type Loads = Design["loads"][string];

export interface FoundationCheckItem { readonly key: string; readonly label: string; readonly status: "ok" | "over" | "not_checked"; /** Demand over capacity. */ readonly ratio: number | null; /** The combination that governs. */ readonly combination: string | null; readonly words: string; readonly basis: string }
export interface FoundationCheck {
  readonly hostId: string;
  readonly kind: "strip" | "pad" | "combined";
  /** Everything together: over when anything made is not met, not_checked when a part was not made. */
  readonly status: "ok" | "over" | "not_checked";
  /** What fails, or what is missing. */
  readonly why: string;
  /** Greatest service pressure on the soil, footing and soil over it included, against the stated allowable. Needs no bars. */
  readonly bearingPsf: number | null;
  readonly bearingRatio: number | null;
  /** The least share of the footing in contact with the soil in any combination. */
  readonly contact: number | null;
  /** The footing's own concrete and bars: the worst demand over capacity. */
  readonly concrete: "ok" | "over" | "not_checked";
  readonly concreteRatio: number | null;
  readonly settlementIn: number | null;
  /** Every check made, with the combination that governs it. */
  readonly items: readonly FoundationCheckItem[];
  /** What this footing's loads or details raise and nothing here checks. */
  readonly open: readonly string[];
}

const CONCRETE_PCF = 150;
const SOIL_PCF = 120;
const ACI = "ACI 318-19";
const n0 = (v: number) => Math.round(v).toLocaleString("en-US");
const n2 = (v: number) => v.toFixed(2);
const own = (v: Loads): CaseValues => Object.fromEntries(FOOTING_CASES.flatMap((c) => (v[c] ? [[c, v[c]]] : [])));
const plus = (a: CaseValues, b: CaseValues | undefined, k = 1): CaseValues => Object.fromEntries(FOOTING_CASES.map((c) => [c, (a[c] ?? 0) + k * (b?.[c] ?? 0)] as const).filter(([, v]) => v !== 0));

interface Worst { ratio: number; combination: string; words: string }
/** The worst of one check over its combinations. */
class Tally {
  readonly items = new Map<string, { label: string; basis: string; worst: Worst }>();
  readonly missing: FoundationCheckItem[] = [];
  put(key: string, label: string, basis: string, ratio: number, combination: string, words: string) {
    const had = this.items.get(key);
    if (!had || ratio > had.worst.ratio) this.items.set(key, { label, basis, worst: { ratio, combination, words } });
  }
  skip(key: string, label: string, words: string) { if (!this.missing.some((m) => m.key === key)) this.missing.push({ key, label, status: "not_checked", ratio: null, combination: null, words, basis: "" }); }
  list(): FoundationCheckItem[] {
    return [...[...this.items].map(([key, v]): FoundationCheckItem => ({ key, label: v.label, basis: v.basis, status: v.worst.ratio > 1 + 1e-9 ? "over" : "ok", ratio: v.worst.ratio, combination: v.worst.combination, words: v.worst.words })), ...this.missing.filter((m) => !this.items.has(m.key))];
  }
}

export function checkFoundation(plan: FoundationPlan, design: Design | null, wallKind: (hostId: string) => "concrete" | "masonry" | null): FoundationCheck[] {
  const none = (hostId: string, kind: FoundationCheck["kind"], why: string): FoundationCheck => ({ hostId, kind, status: "not_checked", why, bearingPsf: null, bearingRatio: null, contact: null, concrete: "not_checked", concreteRatio: null, settlementIn: null, items: [], open: [] });
  const invalid = (e: z.ZodError): string => { const i = e.issues[0]; return `${i?.path.map(String).join(".") || "input"}: ${i?.message ?? "not covered"}`; };
  const NO_DESIGN = "State the soil's allowable bearing pressure, the bars and the loads.";
  const NO_LOAD = "State the load on this footing.";
  const d = design;
  const material = { ...(d?.fcPsi ? { fc_psi: d.fcPsi } : {}), ...(d?.fyPsi ? { fy_psi: d.fyPsi } : {}) };
  const fc = d?.fcPsi ?? 4000, fy = d?.fyPsi ?? 60_000;

  /** The combinations at both levels, or why there are none. */
  const combosFor = (...all: (CaseValues | undefined)[]): { readonly allowable: LoadCombination[]; readonly strength: LoadCombination[] } | string => {
    const present = casesIn(...all);
    present.add("dead");
    const extra = [...present].some((c) => c !== "dead" && c !== "live");
    if (extra && !d?.loading) return "State the ASCE 7 edition the roof, wind or seismic loads are combined by.";
    const edition: LoadingEdition = d?.loading?.edition ?? "2022";
    return { allowable: combinations(edition, "allowable", present), strength: combinations(edition, "strength", present) };
  };
  /** Concrete lines of one of the two footing calculations, into the tally. */
  const take = (t: Tally, out: CalcOutput<unknown>, combination: string) => {
    for (const v of out.values) {
      if (!v.key.startsWith("utilisation_") || v.key === "utilisation_bearing" || typeof v.value !== "number") continue;
      const label = v.label.replace(/: demand ÷ capacity$/, ""), fail = out.issues.find((i) => i.severity === "error" && i.message.includes(label));
      t.put(`c:${v.key.slice(12)}`, label, v.cite.map((c) => c.text).join("; "), v.value, combination, fail?.message ?? `${label} is met`);
    }
    for (const i of out.issues) if (i.severity === "error" && /too thin/.test(i.message)) t.put("c:depth", "Depth for flexure", ACI, 9.99, combination, i.message);
  };
  const plainAllowed = (): string | null => {
    if (!d?.plain) return "no bars are stated, and it isn't said to be plain concrete";
    if (/[DEF]/.test(d.plain.seismicCategory) && !d.plain.studHouse) return `plain concrete isn't allowed in Seismic Design Category ${d.plain.seismicCategory} outside the house exception (${ACI} 14.1.4)`;
    if (fc < 2500) return `${n0(fc)} psi concrete is under the 2,500 psi least (${ACI} 19.2.1.1)`;
    return null;
  };
  const settle = (netPsf: number, widthFt: number, lengthFt: number): number | null => {
    if (!d?.settlement) return null;
    const layers = d.settlement.layers.map((l): SoilLayer => ("modulusKsf" in l ? { fromFt: l.fromFt, toFt: l.toFt, how: { kind: "modulus", ksf: l.modulusKsf } } : { fromFt: l.fromFt, toFt: l.toFt, how: { kind: "consolidation", cc: l.cc, e0: l.e0, initialPsf: l.initialPsf, ...(l.cr ? { cr: l.cr } : {}), ...(l.pastPsf ? { pastPsf: l.pastPsf } : {}) } }));
    return settlement(netPsf, Math.min(widthFt, lengthFt), Math.max(widthFt, lengthFt), layers).totalIn;
  };
  const finish = (hostId: string, kind: FoundationCheck["kind"], t: Tally, contact: number, bearingPsf: number, settlementIn: number | null, concreteNote: string | null, open: readonly string[]): FoundationCheck => {
    if (settlementIn !== null && d?.settlement?.limitIn) t.put("settlement", "Settlement", `${d.settlement.source}; pressure spread 2 down to 1 across`, settlementIn / d.settlement.limitIn, "D + L", `Settles ${n2(settlementIn)} in against ${n2(d.settlement.limitIn)} in`);
    const items = t.list(), soil = t.items.get("bearing"), over = items.filter((i) => i.status === "over"), skipped = items.filter((i) => i.status === "not_checked");
    const ofConcrete = items.filter((i) => i.key.startsWith("c:") && i.status !== "not_checked");
    const concrete = concreteNote || !ofConcrete.length ? "not_checked" : ofConcrete.some((i) => i.status === "over") ? "over" : "ok";
    const status = over.length ? "over" : concrete === "not_checked" || skipped.length ? "not_checked" : "ok";
    const said = [...over.map((i) => i.words), ...(concreteNote ? [...(over.length ? [] : ["Soil pressure is met"]), `Concrete not checked: ${concreteNote}`] : []), ...skipped.map((i) => i.words)];
    return { hostId, kind, status, why: said.join(". ") || "Every check made is met", bearingPsf: Number.isFinite(bearingPsf) ? Math.round(bearingPsf) : null, bearingRatio: soil?.worst.ratio ?? null, contact, concrete, concreteRatio: ofConcrete.length ? Math.max(...ofConcrete.map((i) => i.ratio ?? 0)) : null, settlementIn, items, open };
  };

  /** Soil pressure, uplift, sliding and overturning over the allowable stress combinations. Pressure in psf, sizes in feet. */
  const soil = (t: Tally, combos: readonly LoadCombination[], v: { readonly vertical: CaseValues; readonly weight: number; readonly push: CaseValues; readonly turn: CaseValues; readonly pushAcross: CaseValues; readonly turnAcross: CaseValues; /** False when the only moment is loads standing off center: soil pressure covers that. */ readonly tipped?: boolean; readonly along: number; readonly across: number; readonly thickness: number }) => {
    if (!d) return { contact: 1, max: 0 };
    let contact = 1, max = 0;
    const pushed = casesIn(v.push, v.pushAcross).size > 0, turned = v.tipped ?? (pushed || casesIn(v.turn, v.turnAcross).size > 0);
    for (const { name, factors } of combos) {
      const load = combine(v.vertical, factors) + (factors.dead ?? 0) * v.weight;
      const [hx, hy] = [combine(v.push, factors), combine(v.pushAcross, factors)];
      const [mx, my] = [combine(v.turn, factors) + hx * v.thickness, combine(v.turnAcross, factors) + hy * v.thickness];
      if (load <= 0) { t.put("uplift", "Uplift", "ASCE 7 2.4", 1 + (1 - load / Math.max(1, v.weight)), name, `The footing lifts under ${name}: ${n0(-load)} lb more upward than down, its own weight counted`); contact = 0; continue; }
      const p: SoilPressure | null = rigidPressureTwoWay(load, mx, my, v.along, v.across);
      if (!p) { t.skip("bearing_two_way", "Soil pressure, bent both ways", `Under ${name} the footing lifts at a corner while bent both ways, which this doesn't work out`); contact = 0; continue; }
      if (!p.stands) { t.put("bearing", "Soil pressure", d.soilSource, 9.99, name, `Under ${name} the load falls outside the footing`); contact = 0; continue; }
      contact = Math.min(contact, p.contact); max = Math.max(max, p.max);
      t.put("bearing", "Soil pressure", d.soilSource, p.max / d.allowableBearingPsf, name, `Soil pressure is ${n0(p.max)} psf against ${d.allowableBearingPsf} psf`);
      if (casesIn(v.vertical).size && Object.values(v.vertical).some((x) => (x ?? 0) < 0)) {
        const up = FOOTING_CASES.reduce((n, c) => n + Math.max(0, -((v.vertical[c] ?? 0) * (factors[c] ?? 0))), 0);
        if (up > 0) t.put("uplift", "Uplift", "ASCE 7 2.4", up / (load + up), name, `${n0(up)} lb up against ${n0(load + up)} lb down`);
      }
      const h = Math.hypot(hx, hy);
      if (h > 0 && d.stability?.friction) { const hold = d.stability.friction * load + (d.stability.passivePsf ?? 0) * v.thickness * (hy === 0 ? v.across : hx === 0 ? v.along : 0); t.put("sliding", "Sliding", d.stability.source, (d.stability.factor * h) / hold, name, `Sliding: ${n0(h)} lb against ${n0(hold)} lb, ${n2(hold / h)} against a factor of ${n2(d.stability.factor)}`); }
      if (d.stability) for (const [m, len] of [[mx, v.along], [my, v.across]] as const) if (m) t.put("overturning", "Overturning", d.stability.source, (d.stability.factor * Math.abs(m)) / ((load * len) / 2), name, `Overturning: ${n0(Math.abs(m))} lb-ft against ${n0((load * len) / 2)} lb-ft`);
    }
    if (d.bearingStrength) {
      const strength = combosFor(v.vertical, v.push, v.turn, v.pushAcross, v.turnAcross), limit = d.bearingStrength.phi * d.bearingStrength.nominalPsf;
      if (typeof strength !== "string") for (const { name, factors } of strength.strength) {
        const load = combine(v.vertical, factors) + (factors.dead ?? 0) * v.weight, p = rigidPressureTwoWay(load, combine(v.turn, factors) + combine(v.push, factors) * v.thickness, combine(v.turnAcross, factors) + combine(v.pushAcross, factors) * v.thickness, v.along, v.across);
        if (p?.stands) t.put("bearing_strength", "Soil resistance, strength level", d.bearingStrength.source, p.max / limit, name, `Factored soil pressure is ${n0(p.max)} psf against ${n0(limit)} psf`);
      }
    }
    if (pushed && !d.stability?.friction) t.skip("sliding", "Sliding", "Sliding not checked: state the friction and safety factor");
    if (turned && !d.stability) t.skip("overturning", "Overturning", "Overturning not checked: state the safety factor");
    return { contact, max };
  };

  /** Where a footing lifts, its overhang hangs from the wall: tension at the top, carried by plain concrete, as only bottom bars are stated. */
  const hangs = (t: Tally, name: string, overhangIn: number, weightPsf: number, thicknessIn: number, dead: number) => {
    const mu = ((1.2 * weightPsf) / 144) * 12 * (overhangIn ** 2 / 2), cap = plainMoment(12, plainDepth(thicknessIn), fc);
    if (dead > 0) t.put("c:top", "Top tension where it lifts", `${ACI} 14.5.2.1, 14.5.1.7`, mu / cap, name, `The lifted overhang's weight puts ${n0(mu / 12)} lb-ft/ft at the top against ${n0(cap / 12)}`);
  };

  const strips = plan.strips.map((s) => {
    const load = d?.loads[s.hostId];
    if (!d || !load) return none(s.hostId, "strip", d ? NO_LOAD : NO_DESIGN);
    const t = new Tally(), open: string[] = [];
    const stem = plan.stems.find((x) => x.hostId === s.hostId), type = stem ? "concrete" : wallKind(s.hostId), wallMm = stem?.thicknessMm ?? s.wallThicknessMm;
    const [b, h, wall] = [s.widthMm / 304.8, s.thicknessMm / 304.8, wallMm / 304.8], overPsf = d.soilDepthFt * SOIL_PCF, weight = b * h * CONCRETE_PCF + (b - wall) * overPsf;
    const vertical = own(load), push = load.lateral ?? {}, turn = load.moment ?? {};
    const points = [
      ...(load.points ?? []).map((p) => ({ atIn: (p.atFt * 304.8 + (s.lengthMm - Math.hypot(s.end.x - s.start.x, s.end.y - s.start.y)) / 2) / 25.4, cases: own({ ...p, dead: p.dead, live: p.live } as Loads), alongIn: p.alongIn ?? null })),
      ...plan.onStrips.filter((x) => x.stripId === s.hostId).flatMap((x) => { const c = d.loads[x.columnId], ped = plan.pedestals.find((q) => q.hostId === x.columnId); return c ? [{ atIn: x.atMm / 25.4, cases: own(c), alongIn: ped ? Math.min(ped.widthMm, ped.depthMm) / 25.4 : null }] : []; }),
    ];
    for (const x of plan.onStrips) if (x.stripId === s.hostId && !d.loads[x.columnId]) t.skip("points", "Concentrated loads", "The column on this strip has no stated load");
    const combos = combosFor(vertical, push, turn, ...points.map((p) => p.cases));
    if (typeof combos === "string") return none(s.hostId, "strip", combos);
    const ground = soil(t, combos.allowable, { vertical, weight, push, turn, pushAcross: {}, turnAcross: {}, along: b, across: 1, thickness: h });

    // Concentrated loads spread along the strip as it bends on the soil.
    const lengthIn = s.lengthMm / 25.4, [bIn, hIn] = [b * 12, h * 12], ei = 57_000 * Math.sqrt(fc) * ((bIn * hIn ** 3) / 12);
    let max = ground.max;
    /** Greatest factored net pressure under a concentrated load, psi, by combination. */
    const local = new Map<string, number>();
    if (points.length && !d.subgrade) t.skip("points", "Concentrated loads", "Concentrated loads on the strip not checked: state the soil's modulus of subgrade reaction");
    else if (points.length && s.arc) t.skip("points", "Concentrated loads", "Concentrated loads on a curved strip aren't worked out here");
    else if (points.length && d.subgrade) {
      if (casesIn(push, turn).size) open.push("The concentrated loads are spread along the strip with its uniform load centered; the moment across it is checked for the uniform load only.");
      const run = (c: LoadCombination, withWeight: boolean) => stripOnSprings(lengthIn, bIn, ei, d.subgrade?.pci ?? 1, (combine(vertical, c.factors) + (withWeight ? (c.factors.dead ?? 0) * weight : 0)) / 12, points.map((p) => ({ at: p.atIn, load: combine(p.cases, c.factors) })));
      for (const c of combos.allowable) {
        const r = run(c, true), psf = r.maxPressure * 144;
        max = Math.max(max, psf);
        t.put("bearing", "Soil pressure", d.soilSource, psf / d.allowableBearingPsf, c.name, `Soil pressure under a concentrated load is ${n0(psf)} psf against ${d.allowableBearingPsf} psf`);
        if (r.minPressure < -1e-6) t.skip("points_lift", "Concentrated loads", `Under ${c.name} part of the strip lifts off the soil, which the spring model doesn't cover`);
      }
      const lon = d.strip?.longitudinal ? barSizeSchema.safeParse(d.strip.longitudinal.size) : null, count = d.strip?.longitudinal?.count ?? 0;
      for (const c of combos.strength) {
        const r = run(c, false);
        local.set(c.name, r.maxPressure);
        const plainCap = plainMoment(bIn, plainDepth(hIn), fc);
        if (lon?.success) {
          const { db, area } = bar(lon.data), depth = hIn - 3 - (d.strip ? (bar(barSizeSchema.catch("#4").parse(d.strip.transverse.size)).db) : 0) - db / 2, steel = area * count, cap = flexureCapacity(steel, bIn, depth, fc, fy).phiMn;
          t.put("c:along_bottom", "Bending along the strip, bottom", `${ACI} 22.2; strip on soil springs`, r.sag.moment / cap, c.name, `Along the strip Mu = ${n0(r.sag.moment / 12)} lb-ft against ${n0(cap / 12)}`);
          t.put("c:along_shear", "Shear along the strip", `${ACI} 22.5.5.1; strip on soil springs`, r.maxShear / (PHI_SHEAR * oneWayShearVc(bIn, depth, steel, fc, 1, 1).vc), c.name, `Along the strip Vu = ${n0(r.maxShear)} lb`);
        } else if (d.plain) {
          t.put("c:along_bottom", "Bending along the strip, bottom", `${ACI} 14.5.2.1; strip on soil springs`, r.sag.moment / plainCap, c.name, `Along the strip Mu = ${n0(r.sag.moment / 12)} lb-ft against ${n0(plainCap / 12)} of plain concrete`);
          t.put("c:along_shear", "Shear along the strip", `${ACI} 14.5.5.1; strip on soil springs`, r.maxShear / plainShear(bIn, plainDepth(hIn), fc), c.name, `Along the strip Vu = ${n0(r.maxShear)} lb`);
        } else t.skip("c:along_bottom", "Bending along the strip", "Bending along the strip not checked: state its longitudinal bars");
        t.put("c:along_top", "Bending along the strip, top", `${ACI} 14.5.2.1; strip on soil springs, no top bars stated`, -r.hog.moment / plainCap, c.name, `Along the strip Mu = ${n0(-r.hog.moment / 12)} lb-ft at the top against ${n0(plainCap / 12)} of plain concrete`);
      }
    }

    // Across the strip, a foot at a time.
    let note: string | null = null;
    const bars = d.strip, simple = combos.strength.every((c) => Object.keys(c.factors).every((k) => k === "dead" || k === "live")) && !casesIn(push, turn).size && !local.size;
    const framed = !type, wallIn = framed ? 0.1 : wallMm / 25.4;
    const strip = (pu: number | null, name: string): string | null => {
      if (bars) {
        const input = wallFootingInputSchema.safeParse({
          width_ft: b, thickness_in: hIn, wall_thickness_in: wallIn, wall_type: type ?? "concrete", dead_klf: load.dead / 1000, live_klf: Math.max(0, load.live) / 1000, ...(pu === null ? {} : { pu_klf: pu / 1000 }),
          allowable_bearing_psf: d.allowableBearingPsf, soil_depth_ft: d.soilDepthFt, ...material, transverse_bars: { size: bars.transverse.size, spacing_in: bars.transverse.spacingIn }, ...(bars.longitudinal ? { longitudinal_bars: bars.longitudinal } : {}),
        });
        if (!input.success) return invalid(input.error);
        take(t, runWallFooting(input.data), name);
        return null;
      }
      const why = plainAllowed();
      if (why) return why;
      const q = (pu ?? Math.max(1.4 * load.dead, 1.2 * load.dead + 1.6 * load.live)) / (bIn * 12), deep = plainDepth(hIn), arm = (bIn - (type === "masonry" ? wallIn / 2 : wallIn)) / 2, shear = Math.max(0, arm - deep);
      const [mu, cap, vu, vcap] = [(q * 12 * arm ** 2) / 2, plainMoment(12, deep, fc), q * 12 * shear, plainShear(12, deep, fc)];
      t.put("c:plain_flexure", "Bending across, plain concrete", `${ACI} 14.4.3.2.1, 14.5.2.1, 14.5.1.7`, mu / cap, name, `Across the strip Mu = ${n0(mu / 12)} lb-ft/ft against ${n0(cap / 12)} of plain concrete`);
      t.put("c:plain_shear", "Shear across, plain concrete", `${ACI} 14.4.3.3.1, 14.5.5.1`, vu / vcap, name, `Across the strip Vu = ${n0(vu)} lb/ft against ${n0(vcap)}`);
      t.put("c:plain_thickness", "Least thickness, plain concrete", `${ACI} 14.3.2.1`, 8 / hIn, name, `${n2(hIn)} in thick against 8 in least`);
      return null;
    };
    if (simple) note = strip(null, "1.2D + 1.6L");
    else for (const c of combos.strength) {
      const pu = combine(vertical, c.factors), mu = combine(turn, c.factors) + combine(push, c.factors) * h, p = rigidPressure(pu, mu, b, 1), gross = rigidPressure(pu + (c.factors.dead ?? 0) * weight, mu, b, 1);
      if (!gross.stands || gross.contact < 1) hangs(t, c.name, (bIn - wallIn) / 2, h * CONCRETE_PCF + overPsf, hIn, load.dead);
      // Net pressure at its greatest, held over the whole width. Where the net load alone can't stand, the gross pressure bounds it.
      const q = Math.max(p.stands && Number.isFinite(p.max) ? p.max : gross.stands ? gross.max : 0, (local.get(c.name) ?? 0) * 144);
      if (q > 0 && gross.stands) note = strip(q * b, c.name) ?? note;
    }
    if (framed && !note) open.push("The wall stands on the footing with no concrete between: the code places no critical section for a framed wall, so the wall's center line is used, which asks more than any it does place.");
    if (stem && !note) { const pu = Math.max(...combos.strength.map((c) => combine(vertical, c.factors))); t.put("c:stem_bearing", "Stem wall bearing on the strip", `${ACI} 22.8.3.2`, pu / bearingStrength((wallMm / 25.4) * 12, fc, 1, PHI_BEARING), "strength", `The stem wall bears ${n0(pu)} lb/ft on the strip`); }
    if (stem) open.push(`Bars from the strip into the stem wall (${ACI} 16.3.4.2) and the stem wall itself.`);
    return finish(s.hostId, "strip", t, ground.contact, max, settle((load.dead + load.live) / b, b, s.lengthMm / 304.8), note, open);
  });

  const pads = plan.pads.map((p) => (p.carries.length > 1 ? combinedPad(p) : onePad(p)));
  function onePad(p: PlannedPad): FoundationCheck {
    const load = d?.loads[p.hostId];
    if (!d || !load) return none(p.hostId, "pad", d ? NO_LOAD : NO_DESIGN);
    const t = new Tally(), open: string[] = [], pedestal = plan.pedestals.find((x) => x.hostId === p.hostId);
    const [lx, ly, h] = [p.widthMm / 304.8, p.depthMm / 304.8, p.thicknessMm / 304.8], covered = pedestal ? planArea(pedestal) : 0;
    const weight = lx * ly * h * CONCRETE_PCF + (lx * ly - covered) * d.soilDepthFt * SOIL_PCF;
    const v = { vertical: own(load), push: load.lateral ?? {}, turn: load.moment ?? {}, pushAcross: load.lateralAcross ?? {}, turnAcross: load.momentAcross ?? {} };
    const combos = combosFor(v.vertical, v.push, v.turn, v.pushAcross, v.turnAcross);
    if (typeof combos === "string") return none(p.hostId, "pad", combos);
    const ground = soil(t, combos.allowable, { ...v, weight, along: lx, across: ly, thickness: h });
    const net = (load.dead + load.live) / (lx * ly), settled = settle(net, lx, ly), hIn = h * 12;
    const simple = combos.strength.every((c) => Object.keys(c.factors).every((k) => k === "dead" || k === "live")) && !casesIn(v.push, v.turn, v.pushAcross, v.turnAcross).size;
    let note: string | null = pedestal ? null : "it needs a pedestal. For a base plate, use structural.padFootingAssembly";
    if (pedestal) {
      // A round pedestal is taken as a square of the same area (13.2.7.3, 14.4.3.1.1).
      const side = pedestal.round ? Math.sqrt(planArea(pedestal)) * 12 : 0, [cx, cy] = pedestal.round ? [side, side] : [pedestal.widthMm / 25.4, pedestal.depthMm / 25.4];
      const check = (pu: number | null, name: string): string | null => {
        if (d.pad) {
          const input = spreadFootingInputSchema.safeParse({ width_x_ft: lx, width_y_ft: ly, thickness_in: hIn, column_x_in: cx, column_y_in: cy, column_type: "concrete", dead_kip: load.dead / 1000, live_kip: Math.max(0, load.live) / 1000, ...(pu === null ? {} : { pu_kip: pu / 1000 }), allowable_bearing_psf: d.allowableBearingPsf, soil_depth_ft: d.soilDepthFt, ...material, bars_x: d.pad });
          if (!input.success) return invalid(input.error);
          take(t, runSpreadFooting(input.data), name);
          return null;
        }
        const why = plainAllowed();
        if (why) return why;
        const total = pu ?? Math.max(1.4 * load.dead, 1.2 * load.dead + 1.6 * load.live), q = total / (lx * ly * 144), deep = plainDepth(hIn);
        for (const [len, wide, c, way] of [[lx * 12, ly * 12, cx, "along"], [ly * 12, lx * 12, cy, "across"]] as const) {
          const arm = (len - c) / 2, mu = (q * wide * arm ** 2) / 2, cap = plainMoment(wide, deep, fc), vu = q * wide * Math.max(0, arm - deep);
          t.put("c:plain_flexure", "Bending, plain concrete", `${ACI} 14.4.3.2.1, 14.5.2.1, 14.5.1.7`, mu / cap, name, `Bending ${way} the pad Mu = ${n0(mu / 12)} lb-ft against ${n0(cap / 12)} of plain concrete`);
          t.put("c:plain_shear", "Shear, plain concrete", `${ACI} 14.4.3.3.1, 14.5.5.1`, vu / plainShear(wide, deep, fc), name, `Shear ${way} the pad Vu = ${n0(vu)} lb`);
        }
        t.put("c:plain_thickness", "Least thickness, plain concrete", `${ACI} 14.3.2.1`, 8 / hIn, name, `${n2(hIn)} in thick against 8 in least`);
        return null;
      };
      const punch = (pu: number, mx: number, my: number, q: number, name: string) => {
        const deep = d.pad ? hIn - 3 - bar(d.pad.size).db : plainDepth(hIn), cut = (cx + deep) * (cy + deep);
        if (cut >= lx * ly * 144 || deep <= 0) return;
        const vu = Math.max(0, pu - q * cut), stress = Math.max(punchingStress(vu, mx * 12, cx, cy, deep), punchingStress(vu, my * 12, cy, cx, deep)), beta = Math.max(cx, cy) / Math.min(cx, cy);
        const cap = d.pad ? PHI_SHEAR * punchingStrength(beta, 2 * (cx + cy + 2 * deep), deep, fc) : plainPunching(beta, fc);
        t.put("c:punching_moment", "Punching", d.pad ? `${ACI} 22.6.5.2, 8.4.4.2` : `${ACI} 14.4.3.4.1, 14.5.5.1`, stress / cap, name, `Punching ${stress.toFixed(1)} psi against ${cap.toFixed(1)} psi`);
      };
      if (simple) { note = check(null, "1.2D + 1.6L"); if (!d.pad && !note) { const pu = Math.max(1.4 * load.dead, 1.2 * load.dead + 1.6 * load.live); punch(pu, 0, 0, pu / (lx * ly * 144), "1.2D + 1.6L"); } }
      else for (const c of combos.strength) {
        const pu = combine(v.vertical, c.factors), mx = combine(v.turn, c.factors) + combine(v.push, c.factors) * h, my = combine(v.turnAcross, c.factors) + combine(v.pushAcross, c.factors) * h;
        const netP = rigidPressureTwoWay(pu, mx, my, lx, ly), gross = rigidPressureTwoWay(pu + (c.factors.dead ?? 0) * weight, mx, my, lx, ly);
        if (!gross) { t.skip("c:two_way", "Concrete, bent both ways", `Under ${c.name} the pad lifts at a corner while bent both ways, which this doesn't work out`); continue; }
        if (!gross.stands || gross.contact < 1) hangs(t, c.name, Math.max(lx * 12 - cx, ly * 12 - cy) / 2, h * CONCRETE_PCF + d.soilDepthFt * SOIL_PCF, hIn, load.dead);
        const q = netP?.stands && Number.isFinite(netP.max) ? netP.max : gross.stands ? gross.max : 0;
        if (q > 0) { note = check(q * lx * ly, c.name) ?? note; if (!note) punch(Math.max(pu, 0), mx, my, netP?.stands ? netP.min / 144 : 0, c.name); }
      }
      if (!note) interfaceOf(t, open, pedestal, p, Math.max(...combos.strength.map((c) => combine(v.vertical, c.factors))));
    }
    return finish(p.hostId, "pad", t, ground.contact, ground.max, settled, note, open);
  }

  function interfaceOf(t: Tally, open: string[], pedestal: PlannedPedestal, p: PlannedPad, pu: number) {
    const a1 = planArea(pedestal) * 144, room = Math.min(p.widthMm, p.depthMm) / Math.min(pedestal.widthMm, pedestal.depthMm), rise = 1 + (4 * p.thicknessMm) / Math.min(pedestal.widthMm, pedestal.depthMm);
    t.put("c:pedestal_bearing", "Pedestal bearing on the footing", `${ACI} 22.8.3.2`, pu / bearingStrength(a1, fc, Math.min(room, rise), PHI_BEARING), "strength", `The pedestal bears ${n0(pu)} lb on the footing`);
    if (d?.dowels) { const has = bar(d.dowels.size).area * d.dowels.count, needs = 0.005 * a1; t.put("c:dowels", "Bars from footing to pedestal", `${ACI} 16.3.4.1`, needs / has, "strength", `${n2(has)} in2 of bars into the pedestal against ${n2(needs)} in2`); open.push("Development of the pedestal bars into the footing, and any uplift or shear across that joint."); }
    else open.push(`Bars from the footing into the pedestal: at least ${n2(0.005 * a1)} in2 (${ACI} 16.3.4.1). None are stated.`);
  }

  function combinedPad(p: PlannedPad): FoundationCheck {
    if (!d) return none(p.hostId, "combined", NO_DESIGN);
    const list = p.carries.map((id) => ({ id, load: d.loads[id], pedestal: plan.pedestals.find((x) => x.hostId === id) }));
    const missing = list.find((c) => !c.load);
    if (missing) return none(p.hostId, "combined", "State the load on every column of this combined pad.");
    const t = new Tally(), open: string[] = [], r = (p.rotationDeg * Math.PI) / 180, dir = { x: Math.cos(r), y: Math.sin(r) };
    const [lx, ly, h] = [p.widthMm / 304.8, p.depthMm / 304.8, p.thicknessMm / 304.8], [lIn, wIn, hIn] = [lx * 12, ly * 12, h * 12];
    const at = list.map((c) => { const q = plan.columnsAt[c.id] ?? p.at; return ((q.x - p.at.x) * dir.x + (q.y - p.at.y) * dir.y) / 25.4 + lIn / 2; });
    if (list.some((c) => c.load?.lateralAcross || c.load?.momentAcross)) return none(p.hostId, "combined", "A combined pad is worked out along its length only: a moment or force across it isn't covered.");
    const all = list.map((c) => c.load).filter((x): x is Loads => !!x), combos = combosFor(...all.map(own), ...all.map((x) => x.lateral), ...all.map((x) => x.moment));
    if (typeof combos === "string") return none(p.hostId, "combined", combos);
    const covered = list.reduce((n, c) => n + (c.pedestal ? planArea(c.pedestal) : 0), 0), weight = lx * ly * h * CONCRETE_PCF + (lx * ly - covered) * d.soilDepthFt * SOIL_PCF;
    const vertical = all.reduce<CaseValues>((n, x) => plus(n, own(x)), {}), push = all.reduce<CaseValues>((n, x) => plus(n, x.lateral), {});
    const turn = all.reduce<CaseValues>((n, x, i) => plus(plus(n, x.moment), own(x), ((at[i] ?? 0) - lIn / 2) / 12), {});
    const ground = soil(t, combos.allowable, { vertical, weight, push, turn, tipped: casesIn(push, ...all.map((x) => x.moment)).size > 0, pushAcross: {}, turnAcross: {}, along: lx, across: ly, thickness: h });
    let note: string | null = !d.combined ? "state the combined pad's bars along it, top and bottom, and across it" : list.some((c) => !c.pedestal) ? "every column on it needs a pedestal" : null;
    if (!note && d.combined) {
      const { bottom, top, across } = d.combined, ab = bar(bottom.size), dt = bar(across.size), deep = hIn - 3 - ab.db / 2, deepTop = hIn - 2 - dt.db - bar(top.size).db / 2, asB = ab.area * bottom.count, asT = bar(top.size).area * top.count;
      const [capB, capT] = [flexureCapacity(asB, wIn, deep, fc, fy).phiMn, flexureCapacity(asT, wIn, deepTop, fc, fy).phiMn], cover = slabMinSteelRatio(fy) * wIn * hIn;
      const size = list.map((c) => { const q = c.pedestal; const s = q?.round ? Math.sqrt(planArea(q)) * 12 : 0; return q ? (q.round ? [s, s] : [q.widthMm / 25.4, q.depthMm / 25.4]) as [number, number] : [0, 0] as [number, number]; });
      for (const c of combos.strength) {
        const cols = all.map((x, i) => ({ at: at[i] ?? 0, load: combine(own(x), c.factors), moment: 12 * (combine(x.moment, c.factors) + combine(x.lateral, c.factors) * h) }));
        const total = cols.reduce((n, x) => n + x.load, 0);
        const beam = lineOfColumns(lIn, wIn, cols);
        if (total <= 0 || !beam.pressure.stands) { t.skip("c:along", "Concrete along the pad", `Under ${c.name} the columns' loads alone don't stand on the pad, so its concrete isn't worked out`); continue; }
        t.put("c:along_bottom", "Bending along the pad, bottom", `${ACI} 13.2.6, 22.2; rigid pad`, beam.sag.moment / capB, c.name, `Along the pad Mu = ${n0(beam.sag.moment / 12)} lb-ft against ${n0(capB / 12)} at the bottom`);
        t.put("c:along_top", "Bending along the pad, top", `${ACI} 13.2.6, 22.2; rigid pad`, -beam.hog.moment / capT, c.name, `Along the pad Mu = ${n0(-beam.hog.moment / 12)} lb-ft against ${n0(capT / 12)} at the top`);
        const vc = PHI_SHEAR * oneWayShearVc(wIn, Math.min(deep, deepTop), Math.min(asB, asT), fc, 1, 1).vc;
        cols.forEach((x, i) => {
          const [cx, cy] = size[i] ?? [0, 0], face = cx / 2 + Math.min(deep, deepTop);
          for (const s of [x.at - face, x.at + face]) if (s > 0 && s < lIn && !cols.some((o, j) => j !== i && Math.abs(o.at - s) < (size[j]?.[0] ?? 0) / 2)) { const vu = Math.abs(beam.at(s).shear); t.put("c:along_shear", "Shear along the pad", `${ACI} 13.2.7.2, 22.5.5.1`, vu / vc, c.name, `Along the pad Vu = ${n0(vu)} lb against ${n0(vc)}`); }
          const cut = (cx + deep) * (cy + deep), bo = 2 * (cx + cy + 2 * deep), edge = Math.min(x.at, lIn - x.at) - (cx + deep) / 2, side = (wIn - cy - deep) / 2;
          if (edge < 0 || side < 0) t.skip("c:punching_edge", "Punching near an edge", "Punching not checked at a column whose critical perimeter runs off the pad's edge");
          else { const vu = Math.max(0, x.load - beam.pressure.min * cut), st = punchingStress(vu, x.moment, cx, cy, deep), cap = PHI_SHEAR * punchingStrength(Math.max(cx, cy) / Math.max(1e-6, Math.min(cx, cy)), bo, deep, fc); t.put("c:punching", "Punching", `${ACI} 22.6.5.2, 8.4.4.2`, st / cap, c.name, `Punching ${st.toFixed(1)} psi against ${cap.toFixed(1)} psi`); }
          // Across the pad each column's load is carried by a band its own width and d/2 each side.
          const band = Math.min(cx + deep, 2 * Math.min(x.at, lIn - x.at)), arm = (wIn - cy) / 2, mu = ((Math.max(0, x.load) / wIn) * arm ** 2) / 2, da = deep - ab.db / 2 - dt.db / 2, cap = flexureCapacity((dt.area * band) / across.spacingIn, band, da, fc, fy).phiMn, vAcross = (Math.max(0, x.load) / wIn) * Math.max(0, arm - da);
          t.put("c:across_shear", "Shear across the pad under a column", `${ACI} 13.2.7.2, 22.5.5.1; the column's load over a band d/2 past each face`, vAcross / (PHI_SHEAR * oneWayShearVc(band, da, (dt.area * band) / across.spacingIn, fc, 1, 1).vc), c.name, `Across the pad Vu = ${n0(vAcross)} lb in a ${n2(band)} in band`);
          t.put("c:across", "Bending across the pad under a column", `${ACI} 22.2; the column's load over a band d/2 past each face`, mu / cap, c.name, `Across the pad Mu = ${n0(mu / 12)} lb-ft against ${n0(cap / 12)} in a ${n2(band)} in band`);
        });
      }
      const develop = (s: BarSize, spacing: number, room: number, key: string, label: string) => { const { ld } = developmentLength(s, fy, fc, 1, 3 + bar(s).db / 2, spacing); t.put(key, label, `${ACI} 25.4.2.4`, ld / Math.max(room, 1e-6), "strength", `${label}: ${n2(ld)} in needed, ${n2(room)} in there`); };
      develop(across.size, across.spacingIn, Math.min(...size.map(([, cy]) => (wIn - cy) / 2 - 3)), "c:across_development", "Development across");
      t.put("c:steel_min", "Least bars along the pad", `${ACI} 24.4.3.2`, cover / (asB + asT), "strength", `${n2(asB + asT)} in2 along the pad against ${n2(cover)} in2`);
      open.push("Where the bars along the pad may stop (their development past each moment).");
      list.forEach((c, i) => { const x = all[i]; if (c.pedestal && x) interfaceOf(t, open, c.pedestal, p, Math.max(...combos.strength.map((k) => combine(own(x), k.factors)))); });
    }
    return finish(p.hostId, "combined", t, ground.contact, ground.max, settle(all.reduce((n, x) => n + x.dead + x.live, 0) / (lx * ly), lx, ly), note, [...new Set(open)]);
  }
  return withDifferential([...strips, ...pads]);

  /** Each footing against the one it settles farthest from, when a limit is stated. */
  function withDifferential(checks: FoundationCheck[]): FoundationCheck[] {
    const limit = d?.settlement?.differentialIn;
    if (!limit) return checks;
    const pairs = differentialSettlement(plan, checks);
    return checks.map((c) => {
      const far = pairs.filter((x) => x.between.includes(c.hostId)).reduce<(typeof pairs)[number] | null>((n, x) => (x.inches > (n?.inches ?? -1) ? x : n), null);
      if (!far) return c;
      const over = far.inches > limit * (1 + 1e-9), words = `Settles ${n2(far.inches)} in differently from another footing ${n0(far.overFt)} ft away, against ${n2(limit)} in`;
      const item: FoundationCheckItem = { key: "differential", label: "Differential settlement", status: over ? "over" : "ok", ratio: far.inches / limit, combination: "D + L", words, basis: d?.settlement?.source ?? "" };
      return { ...c, items: [...c.items, item], ...(over ? { status: "over" as const, why: c.status === "over" ? `${words}. ${c.why}` : words } : {}) };
    });
  }
}
const planArea = (p: PlannedPedestal): number => (p.round ? (Math.PI * p.widthMm ** 2) / 4 : p.widthMm * p.depthMm) / 304.8 ** 2;

/** How far apart two footings settle, worst pair first by slope. Nothing until every settlement is known. */
export function differentialSettlement(plan: FoundationPlan, checks: readonly FoundationCheck[]): readonly { readonly between: readonly [string, string]; readonly inches: number; readonly overFt: number }[] {
  const at = new Map<string, { x: number; y: number }>([...plan.pads.map((p) => [p.hostId, p.at] as const), ...plan.strips.map((s: PlannedStrip) => [s.hostId, { x: (s.start.x + s.end.x) / 2, y: (s.start.y + s.end.y) / 2 }] as const)]);
  const known = checks.flatMap((c) => { const p = at.get(c.hostId); return c.settlementIn !== null && p ? [{ id: c.hostId, s: c.settlementIn, p }] : []; });
  return known.flatMap((a, i) => known.slice(i + 1).map((b) => ({ between: [a.id, b.id] as const, inches: Math.abs(a.s - b.s), overFt: Math.hypot(a.p.x - b.p.x, a.p.y - b.p.y) / 304.8 }))).filter((x) => x.overFt > 0).sort((a, b) => b.inches / b.overFt - a.inches / a.overFt);
}
