// SPDX-License-Identifier: Apache-2.0
import { z } from "zod";
import { cfsWebIn, parseCfsDesignation, type CfsParse } from "./cfs-section";

/**
 * What a project knows about who rolls a section. The generic designations need
 * no maker. A maker's own product or roll former is typed in with its document,
 * and stays unverified until someone says they checked it. An unknown answer is
 * "unknown", not "no" and not "yes".
 */

const words = z.string().trim().min(2).max(200);
const inches = z.number().finite().positive().max(24);

/** A maker's own geometry, where it differs from the generic designation. */
export const cfsDimensionsSchema = z.strictObject({ webIn: inches.optional(), flangeIn: inches.optional(), lipIn: inches.optional(), radiusIn: inches.optional(), thicknessIn: inches.optional() });

export const cfsProductSchema = z.strictObject({
  designation: z.string().trim().min(6).max(20),
  maker: words,
  productId: words.optional(),
  fyKsi: z.number().finite().min(25).max(80),
  coating: words.optional(),
  /** The document, and which issue of it. */
  source: words,
  revision: words.optional(),
  status: z.enum(["verified", "unverified"]),
  dimensions: cfsDimensionsSchema.optional(),
  fuKsi: z.number().finite().min(30).max(100).optional(),
  /** This is the product to be bought: its geometry and strength are what is drawn, checked and weighed. */
  selected: z.boolean().default(false),
});
export type CfsProduct = z.output<typeof cfsProductSchema>;

const range = z.tuple([z.number().finite().nonnegative().max(24), inches]);
/** What a machine makes. A field its document doesn't give is left out, and then nothing is known about it. */
export const cfsRollFormerSchema = z.strictObject({
  machine: words,
  kinds: z.array(z.enum(["stud", "track", "channel"])).min(1),
  /** Webs as a range, or as the list of webs it is tooled for. */
  depthsIn: range.optional(),
  websIn: z.array(inches).min(1).max(24).optional(),
  flangesIn: z.array(inches).min(1).max(12).optional(),
  flangeRangeIn: range.optional(),
  lipIn: inches.optional(),
  mils: z.array(z.number().int().positive()).min(1).max(12).optional(),
  /** Base steel, inches. */
  thicknessIn: range.optional(),
  maxFyKsi: z.number().finite().positive().optional(),
  source: words,
  revision: words.optional(),
  status: z.enum(["verified", "unverified"]),
});
export type CfsRollFormer = z.infer<typeof cfsRollFormerSchema>;

/** The product that stands for a designation in this wall, if one was selected. */
export const selectedProduct = (products: readonly CfsProduct[], designation: string): CfsProduct | undefined =>
  products.find((p) => p.selected && p.designation.trim().toUpperCase() === designation.trim().toUpperCase());

/** A designation read with the selected product's own dimensions, or the generic ones. */
export const sectionFor = (products: readonly CfsProduct[], designation: string): CfsParse => parseCfsDesignation(designation, selectedProduct(products, designation)?.dimensions ?? {});

export type CfsRolling = { answer: "can" | "cannot" | "unverified" | "unknown"; reasons: string[] };

/** Makers print rounded webs and flanges (89 mm for 3-1/2 in), so a match is within half a millimetre. */
const ROUND = 0.5 / 25.4 + 1e-6;

/**
 * Whether a stated machine makes a section. One fact that rules it out is a
 * no. Otherwise a fact nobody gave, the steel's yield strength included, makes
 * the answer unknown. An unverified record never gives more than "unverified".
 */
export function canRoll(designation: string, fyKsi: number | undefined, machine: CfsRollFormer | undefined, products: readonly CfsProduct[] = []): CfsRolling {
  const p = sectionFor(products, designation);
  if (!p.ok) return { answer: "unknown", reasons: [p.reason] };
  if (!machine) return { answer: "unknown", reasons: ["No roll former is recorded."] };
  const s = p.shape;
  const depth = cfsWebIn(s);
  const no: string[] = [];
  const open: string[] = [];
  const within = (v: number, [lo, hi]: readonly [number, number]) => v >= lo - ROUND && v <= hi + ROUND;
  if (!(machine.kinds as readonly string[]).includes(s.kind)) no.push(`it rolls no ${s.kind}`);
  if (machine.websIn) { if (!machine.websIn.some((w) => Math.abs(w - depth) <= ROUND)) no.push(`no ${depth.toFixed(2)} in web`); }
  else if (machine.depthsIn) { if (!within(depth, machine.depthsIn)) no.push(`depth is outside ${machine.depthsIn.map((v) => +v.toFixed(2)).join(" to ")} in`); }
  else open.push("its webs are not stated");
  if (machine.flangesIn) { if (!machine.flangesIn.some((f) => Math.abs(f - s.flangeIn) <= ROUND)) no.push(`no ${+s.flangeIn.toFixed(3)} in flange`); }
  else if (machine.flangeRangeIn) { if (!within(s.flangeIn, machine.flangeRangeIn)) no.push(`flange is outside ${machine.flangeRangeIn.map((v) => +v.toFixed(2)).join(" to ")} in`); }
  else open.push("its flanges are not stated");
  if (s.kind === "stud") {
    if (machine.lipIn === undefined) open.push("its lip is not stated");
    else if (Math.abs(machine.lipIn - s.lipIn) > ROUND) no.push(`its lip is ${machine.lipIn.toFixed(2)} in, not ${s.lipIn.toFixed(2)} in`);
  }
  // The least base steel a designation names is its mils.
  if (machine.mils) { if (!machine.mils.includes(s.mils)) no.push(`no ${s.mils} mil steel`); }
  else if (machine.thicknessIn) { if (s.mils / 1000 < machine.thicknessIn[0] - 1e-4 || s.mils / 1000 > machine.thicknessIn[1] + 1e-4) no.push(`${s.mils} mil is outside its steel thickness`); }
  else open.push("its steel thickness is not stated");
  const fy = selectedProduct(products, designation)?.fyKsi ?? fyKsi;
  if (fy === undefined) open.push("the steel's yield strength is not stated");
  else if (machine.maxFyKsi === undefined) open.push("its yield strength limit is not stated");
  else if (fy > machine.maxFyKsi) no.push(`${fy} ksi is over its ${machine.maxFyKsi} ksi`);
  if (machine.status === "unverified") return { answer: "unverified", reasons: [`${machine.source} has not been verified`, ...no, ...open] };
  return no.length ? { answer: "cannot", reasons: no } : open.length ? { answer: "unknown", reasons: open } : { answer: "can", reasons: [] };
}
