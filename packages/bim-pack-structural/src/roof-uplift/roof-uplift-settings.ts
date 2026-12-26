// SPDX-License-Identifier: Apache-2.0
import { elementsOfKind, type BimElement } from "@permitzip/bim-kernel";
import type { PackParameterSet } from "@permitzip/bim-pack/runtime";
import { z } from "zod";
import { jsonParameters, partKeys, readJson, writeJson, type JsonField } from "../json-parts";

/**
 * What a roof uplift set stores: the wind uplift the engineer states on each
 * framed roof, the dead load they allow against it, the walls' own weight,
 * and which truss roofs bring the supplier's uplift. In place of a pressure
 * they can state the site and a pressure coefficient from its licensed
 * figure, and ASCE 7's pressure is worked out from them (wind-pressure.ts).
 *
 * A second value holds what is checked with the uplift: the lateral system it
 * acts with, the members it bends the wrong way, and the footings. The forces
 * down the load path are worked out on every read and never stored.
 */

export const ROOF_UPLIFT_CLASS = "struct.roof_uplift";
export const ROOF_UPLIFT_CATEGORY = "roof_uplift";

const id = z.string().trim().min(1).max(200);
const source = z.string().trim().min(3).max(200);
const name = z.string().trim().min(1).max(40);
const psf = z.number().finite().nonnegative().max(500);

const settings = z.strictObject({
  gravityTransfer: id,
  /** asd: 0.6W less 0.6D. strength: 1.0W less 0.9D. ASCE 7-16 and 7-22, 2.4.1 and 2.3.1. */
  basis: z.enum(["asd", "strength"]),
  /** Each wind case on its own: net uplift pressure, strength level, on the roof's horizontal projection. */
  cases: z.array(z.strictObject({
    name,
    /** `roofs` may be empty where trusses bring the only uplift: the case then names their wind and its method. How its pressures are found. directional or envelope: the main wind system's, which act with the shear walls' forces. components: on one member and what holds it, never added to them. */
    method: z.enum(["directional", "envelope", "components"]).optional(),
    roofs: z.array(z.strictObject({
      framing: id, source,
      /** The pressure as stated, or the coefficient it is worked out from: one of them. */
      psf: psf.optional(),
      /** The external coefficient with G in it (GCp, GCpf or G times Cp) from its figure, negative for suction. `internal` false: an overhang's, which has both faces in it. */
      coefficient: z.strictObject({ value: z.number().finite().min(-10).max(0), zone: z.string().trim().min(1).max(60), internal: z.literal(false).optional() }).optional(),
      /** Only these members (a corner or edge zone); a later entry goes over an earlier one. */
      members: z.array(z.string().trim().min(1).max(80)).min(1).max(60).optional(),
    }).refine((r) => (r.psf === undefined) !== (r.coefficient === undefined), "states a pressure (psf) or a coefficient: one of them")).max(20),
  })).max(6).default([]).refine((l) => new Set(l.map((c) => c.name)).size === l.length, "names a case twice"),
  /** Dead load that is surely there, by framing set. It is not the gravity design's dead load, which is rounded up. */
  resistingDead: z.array(z.strictObject({ framing: id, psf, source })).max(20).default([]).refine((l) => new Set(l.map((d) => d.framing)).size === l.length, "names a framing set twice"),
  /** A wall's own weight for each foot of its solid length. Openings count for nothing. */
  wallWeight: z.array(z.strictObject({ wall: id, plf: z.number().finite().nonnegative().max(5000), source })).max(40).default([]).refine((l) => new Set(l.map((w) => w.wall)).size === l.length, "names a wall twice"),
  /** Roofs of trusses: the net uplift each truss's own drawing states at its bearings, and the basis the supplier gives it on. */
  trusses: z.strictObject({ framing: z.array(id).min(1).max(20), basis: z.enum(["asd", "strength"]), source }).optional(),
}).refine((s) => s.cases.length > 0 || s.trusses !== undefined, "states no wind case and no trusses");

const positive = z.number().finite().positive();
const psi = positive.max(5_000_000);
const factor = positive.max(3);
/** What the pressures are worked out from. V, the risk category's own wind speed, is read from its map or tool by the engineer. */
const site = z.strictObject({
  speedMph: z.number().finite().min(50).max(300), riskCategory: z.enum(["I", "II", "III", "IV"]), exposure: z.enum(["B", "C", "D"]),
  meanRoofHeightFt: positive.max(1000), leastWidthFt: positive.max(5000), enclosure: z.enum(["enclosed", "partially_enclosed", "partially_open", "open"]),
  /** 1 where 26.8 doesn't apply. */
  kzt: z.number().finite().min(1).max(5), elevationFt: z.number().finite().min(-1500).max(15_000).optional(), source,
});
const section = z.strictObject({ /** One ply, dressed. */ thicknessIn: positive.max(24), depthIn: positive.max(60), plies: z.number().int().min(1).max(8).default(1) });
/** Which members a check is for. */
const checkedOn = z.union([
  // members: keys, as in "R1-f0", or "RB1" for every piece of it. role: only that kind, as the framing names it ("rafter", "ridge_beam", "header").
  z.strictObject({ framing: id, members: z.union([z.literal("all"), z.array(z.string().trim().min(1).max(80)).min(1).max(60)]), role: z.string().trim().min(1).max(40).optional() }),
  z.strictObject({ framing: id, posts: z.union([z.literal("all"), z.array(z.string().trim().min(1).max(80)).min(1).max(20)]) }),
  z.strictObject({ walls: z.array(id).min(1).max(20), part: z.enum(["headers", "studs", "jambs", "top_plate"]) }),
]);
const memberCheck = z.strictObject({
  id: z.string().trim().min(1).max(24), on: checkedOn,
  /** Needed for headers, studs, jambs, plates and posts. A framing member's own size is read when it is sawn. */
  section: section.optional(),
  /** Reference design values, psi, for each check wanted, all from `source`. */
  fb: psi.optional(), fv: psi.optional(), ft: psi.optional(), e: psi.optional(), emin: psi.optional(),
  /** Load duration for wind, NDS Table 2.3.2; the size factors on Fb and Ft; repetitive use; flat use; every other factor as one number. */
  cd: z.number().finite().min(0.9).max(1.6), cf: factor.optional(), cft: factor.optional(), cr: factor.optional(), cfu: factor.optional(), other: factor.optional(),
  /** How far apart the bottom edge is held, ft; 0 along its whole length. Sheathing on top does not hold it. */
  bottomBraceFt: z.number().finite().nonnegative().max(200).optional(),
  /** 240 means L/240, up. */
  deflection: z.number().finite().min(60).max(2000).optional(),
  /** What the fasteners between plies carry at one end, lb, at this load duration. */
  pliesLb: positive.optional(),
  /** Studs and plates. */
  studSpacingIn: positive.max(48).optional(), holeIn: z.number().finite().nonnegative().max(12).optional(),
  /** Wind on the wall's face with the uplift, strength level, for its studs' bending. */
  facePsf: z.number().finite().nonnegative().max(500).optional(),
  source,
});
const checks = z.strictObject({
  site: site.optional(),
  /** The shear walls' overturning in the same wind. Each pair is an uplift case with the lateral system's wind in one direction. */
  lateral: z.strictObject({
    system: id,
    pairs: z.array(z.strictObject({ case: name, direction: z.enum(["x", "y"]), /** Which way that wind blows, as the lateral system states its force; left out, both are worked out. */ sense: z.enum(["stated", "reversed"]).optional() })).min(1).max(24),
    /** hold_downs: a segment's panels gather its studs' uplift and the hold-downs take it. ties: straps take each stud line's own uplift straight down, and the hold-downs the overturning. */
    upliftBy: z.enum(["hold_downs", "ties"]), source,
  }).optional(),
  members: z.array(memberCheck).max(24).optional().refine((l) => !l || new Set(l.map((m) => m.id)).size === l.length, "names a member check twice"),
  /** What holds a footing down and still: its own weight and the soil over it, and the soil under it. */
  footings: z.strictObject({
    concretePcf: positive.max(200), soilPcf: positive.max(200).optional(), soilDepthFt: z.number().finite().nonnegative().max(50).optional(),
    allowablePsf: positive.max(100_000).optional(), friction: positive.max(2).optional(), /** The factor sliding must reach. 1 where the 0.6 on dead load is the margin. */ slidingFactor: z.number().finite().min(1).max(10).optional(), source,
  }).optional(),
});
export type UpliftChecks = z.output<typeof checks>;
export type UpliftMemberCheck = z.output<typeof memberCheck>;
export type RoofUpliftSettings = z.output<typeof settings> & UpliftChecks;
export type RoofUpliftInput = z.input<typeof settings> & z.input<typeof checks>;

const FIELD: JsonField<RoofUpliftSettings> = {
  key: "struct.roof_uplift", max: 6400, label: "Roof uplift", property: "RoofUplift", schema: settings,
  description: "JSON: { gravityTransfer, basis (asd | strength), cases: [{ name, method? (directional | envelope | components), roofs: [{ framing, members?, psf or coefficient: { value, zone, internal? }, source }] }], resistingDead?, wallWeight?, trusses? }. Every pressure or coefficient and every weight is typed by the engineer with its source.",
};
const CHECKS: JsonField<UpliftChecks> = {
  key: "struct.roof_uplift_checks", max: 8000, label: "Checked with the uplift", property: "RoofUpliftChecks", schema: checks,
  description: "JSON: { site?: wind speed, risk category, exposure, height, least width, enclosure, kzt, elevationFt?, source; lateral?: { system, pairs: [{ case, direction, sense? }], upliftBy (hold_downs | ties), source }; members?: member checks with stated design values; footings?: weights and soil values with their source }.",
};
export const roofUpliftParameters = (): PackParameterSet["parameters"] => jsonParameters([FIELD, CHECKS], { classId: ROOF_UPLIFT_CLASS, group: "Roof uplift", pset: "MutinyBIM_RoofUplift" });

export const isRoofUplift = (el: BimElement | undefined): boolean => el?.kind === "component" && el.classId === ROOF_UPLIFT_CLASS;
export const roofUpliftSets = (elements: Readonly<Record<string, BimElement>>): BimElement[] => elementsOfKind(elements, "component").filter(isRoofUplift).sort((a, b) => a.id.localeCompare(b.id));

const memo = new WeakMap<BimElement, { settings: RoofUpliftSettings | null; problems: readonly string[] }>();
export function readRoofUpliftSettings(el: BimElement): { readonly settings: RoofUpliftSettings | null; readonly problems: readonly string[] } {
  const hit = memo.get(el);
  if (hit) return hit;
  const problems: string[] = [];
  const path = readJson(el, FIELD, problems), with_ = readJson(el, CHECKS, problems);
  const out = { settings: path ? { ...path, ...with_ } : null, problems };
  memo.set(el, out);
  return out;
}

export function roofUpliftValues(input: RoofUpliftInput): { readonly values: Record<string, string | null> } | { readonly refused: string } {
  const { site: s, lateral, members, footings, ...path } = input;
  const said = { ...(s ? { site: s } : {}), ...(lateral ? { lateral } : {}), ...(members?.length ? { members } : {}), ...(footings ? { footings } : {}) };
  const words = (e: z.ZodError) => ({ refused: e.issues.slice(0, 2).map((i) => `${i.path.join(".") || "value"} ${i.message}`).join("; ") });
  const r = settings.safeParse(path);
  if (!r.success) return words(r.error);
  const c = checks.safeParse(said);
  if (!c.success) return words(c.error);
  const values: Record<string, string | null> = {};
  const refused = writeJson(FIELD, r.data, values) ?? (Object.keys(said).length ? writeJson(CHECKS, c.data, values) : null);
  if (refused) return { refused };
  if (!Object.keys(said).length) for (const k of partKeys(CHECKS)) values[k] = null;
  return { values };
}
