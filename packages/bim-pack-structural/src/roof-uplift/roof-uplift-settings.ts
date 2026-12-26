// SPDX-License-Identifier: Apache-2.0
import { elementsOfKind, type BimElement } from "@permitzip/bim-kernel";
import type { PackParameterSet } from "@permitzip/bim-pack/runtime";
import { z } from "zod";
import { jsonParameters, readJson, writeJson, type JsonField } from "../json-parts";

/**
 * What a roof uplift set stores: the wind uplift the engineer states on each
 * framed roof, the dead load they allow against it, the walls' own weight,
 * and which truss roofs bring the supplier's uplift. It works out no wind
 * pressure. The forces down the load path are worked out on every read and
 * never stored.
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
    roofs: z.array(z.strictObject({
      framing: id, psf, source,
      /** Only these members (a corner or edge zone); a later entry goes over an earlier one. */
      members: z.array(z.string().trim().min(1).max(80)).min(1).max(60).optional(),
    })).min(1).max(20),
  })).max(6).default([]).refine((l) => new Set(l.map((c) => c.name)).size === l.length, "names a case twice"),
  /** Dead load that is surely there, by framing set. It is not the gravity design's dead load, which is rounded up. */
  resistingDead: z.array(z.strictObject({ framing: id, psf, source })).max(20).default([]).refine((l) => new Set(l.map((d) => d.framing)).size === l.length, "names a framing set twice"),
  /** A wall's own weight for each foot of its solid length. Openings count for nothing. */
  wallWeight: z.array(z.strictObject({ wall: id, plf: z.number().finite().nonnegative().max(5000), source })).max(40).default([]).refine((l) => new Set(l.map((w) => w.wall)).size === l.length, "names a wall twice"),
  /** Roofs of trusses: the net uplift each truss's own drawing states at its bearings, and the basis the supplier gives it on. */
  trusses: z.strictObject({ framing: z.array(id).min(1).max(20), basis: z.enum(["asd", "strength"]), source }).optional(),
}).refine((s) => s.cases.length > 0 || s.trusses !== undefined, "states no wind case and no trusses");
export type RoofUpliftSettings = z.output<typeof settings>;
export type RoofUpliftInput = z.input<typeof settings>;

const FIELD: JsonField<RoofUpliftSettings> = {
  key: "struct.roof_uplift", max: 6400, label: "Roof uplift", property: "RoofUplift", schema: settings,
  description: "JSON: { gravityTransfer, basis (asd | strength), cases: [{ name, roofs: [{ framing, members?, psf, source }] }], resistingDead?, wallWeight?, trusses? }. Every pressure and weight is typed by the engineer with its source; no wind pressure is worked out here.",
};
export const roofUpliftParameters = (): PackParameterSet["parameters"] => jsonParameters([FIELD], { classId: ROOF_UPLIFT_CLASS, group: "Roof uplift", pset: "MutinyBIM_RoofUplift" });

export const isRoofUplift = (el: BimElement | undefined): boolean => el?.kind === "component" && el.classId === ROOF_UPLIFT_CLASS;
export const roofUpliftSets = (elements: Readonly<Record<string, BimElement>>): BimElement[] => elementsOfKind(elements, "component").filter(isRoofUplift).sort((a, b) => a.id.localeCompare(b.id));

const memo = new WeakMap<BimElement, { settings: RoofUpliftSettings | null; problems: readonly string[] }>();
export function readRoofUpliftSettings(el: BimElement): { readonly settings: RoofUpliftSettings | null; readonly problems: readonly string[] } {
  const hit = memo.get(el);
  if (hit) return hit;
  const problems: string[] = [];
  const out = { settings: readJson(el, FIELD, problems) ?? null, problems };
  memo.set(el, out);
  return out;
}

export function roofUpliftValues(input: RoofUpliftInput): { readonly values: Record<string, string | null> } | { readonly refused: string } {
  const r = settings.safeParse(input);
  if (!r.success) return { refused: r.error.issues.slice(0, 2).map((i) => `${i.path.join(".") || "value"} ${i.message}`).join("; ") };
  const values: Record<string, string | null> = {};
  const refused = writeJson(FIELD, r.data, values);
  return refused ? { refused } : { values };
}
