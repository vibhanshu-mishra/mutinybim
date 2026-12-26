// SPDX-License-Identifier: Apache-2.0
import { z } from "zod";
import { cfsWebIn, parseCfsDesignation } from "./cfs-section";

/**
 * What a project knows about who rolls a section. The generic designations need
 * no maker. A maker's own product or roll former is typed in with its document,
 * and stays unverified until someone says they checked it. Nothing here is built
 * in, and an unknown answer is "unknown", not "no".
 */

const words = z.string().trim().min(2).max(200);
const inches = z.number().finite().positive().max(24);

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
  dimensions: z.strictObject({ lipIn: inches.optional(), radiusIn: inches.optional(), thicknessIn: inches.optional() }).optional(),
});
export type CfsProduct = z.infer<typeof cfsProductSchema>;

export const cfsRollFormerSchema = z.strictObject({
  machine: words,
  kinds: z.array(z.enum(["stud", "track", "channel"])).min(1),
  depthsIn: z.tuple([inches, inches]),
  flangesIn: z.array(inches).min(1).max(12),
  mils: z.array(z.number().int().positive()).min(1).max(12),
  maxFyKsi: z.number().finite().positive(),
  source: words,
  status: z.enum(["verified", "unverified"]),
});
export type CfsRollFormer = z.infer<typeof cfsRollFormerSchema>;

export type CfsRolling = { answer: "can" | "cannot" | "unverified" | "unknown"; reasons: string[] };

/** Whether a stated machine makes a section. An unverified record can rule a section out only as unverified. */
export function canRoll(designation: string, fyKsi: number, machine: CfsRollFormer | undefined): CfsRolling {
  const p = parseCfsDesignation(designation);
  if (!p.ok) return { answer: "unknown", reasons: [p.reason] };
  if (!machine) return { answer: "unknown", reasons: ["No roll former is recorded."] };
  const s = p.shape;
  const depth = cfsWebIn(s);
  const reasons: string[] = [];
  if (!(machine.kinds as readonly string[]).includes(s.kind)) reasons.push(`it rolls no ${s.kind}`);
  if (depth < machine.depthsIn[0] - 0.01 || depth > machine.depthsIn[1] + 0.01) reasons.push(`depth is outside ${machine.depthsIn.join(" to ")} in`);
  if (!machine.flangesIn.some((f) => Math.abs(f - s.flangeIn) < 0.01)) reasons.push(`no ${s.flangeIn} in flange`);
  if (!machine.mils.includes(s.mils)) reasons.push(`no ${s.mils} mil steel`);
  if (fyKsi > machine.maxFyKsi) reasons.push(`${fyKsi} ksi is over its ${machine.maxFyKsi} ksi`);
  if (machine.status === "unverified") return { answer: "unverified", reasons: [...reasons, `${machine.source} has not been verified`] };
  return { answer: reasons.length ? "cannot" : "can", reasons };
}
