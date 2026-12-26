// SPDX-License-Identifier: Apache-2.0
import { z } from "zod";

/**
 * Whether a building is inside the limits AISI S230-19 sets for using its
 * tables, and whether the thicknesses someone read from those tables are met.
 * The tables themselves are not here: the thickness a table calls for is typed
 * in with the table it came from. Being inside the limits is not a design. One
 * value outside them, and the wall takes an engineered design.
 */

const n = z.number().finite();
const plus = n.positive();
const words = z.string().trim().min(3).max(200);

export const cfsPrescriptiveSchema = z.strictObject({
  stories: z.number().int().positive().max(20).optional(),
  storyHeightFt: plus.optional(),
  studLengthFt: plus.optional(),
  meanRoofHeightFt: plus.optional(),
  wind: z.strictObject({ mph: plus, exposure: z.enum(["B", "C", "D"]) }).optional(),
  groundSnowPsf: n.nonnegative().optional(),
  seismicCategory: z.enum(["A", "B", "C", "D0", "D1", "D2", "E", "F"]).optional(),
  floorDeadPsf: n.nonnegative().optional(),
  floorLivePsf: n.nonnegative().optional(),
  roofDeadPsf: n.nonnegative().optional(),
  wallDeadPsf: n.nonnegative().optional(),
  roofSlopePer12: n.nonnegative().optional(),
  cantileverIn: n.nonnegative().optional(),
  /** Thicknesses read from the standard's tables, against what is framed. */
  members: z.array(z.strictObject({ member: words, requiredMils: z.number().int().positive(), providedMils: z.number().int().positive(), source: words })).max(40).default([]),
  /** Framing the tables assume, each stated with where it is detailed. */
  details: z.partialRecord(z.enum(["stud_bracing", "track", "headers", "head_and_sill", "braced_walls", "hold_downs", "in_line_framing"]), words).default({}),
});
export type CfsPrescriptiveInput = z.input<typeof cfsPrescriptiveSchema>;

export interface CfsPrescriptiveRow { readonly item: string; readonly status: "inside" | "outside" | "not_stated"; readonly why: string; readonly clause: string }
export interface CfsPrescriptive { readonly rows: readonly CfsPrescriptiveRow[]; readonly verdict: "inside the limits" | "engineered design" | "not settled" }

const DETAILS = {
  stud_bracing: ["Stud bracing", "E4"], track: ["Track no thinner than the studs", "E3"], headers: ["Headers from the standard's tables", "E7"], head_and_sill: ["Head and sill track", "E7"],
  braced_walls: ["Braced walls and their length", "E8, E11 to E13"], hold_downs: ["Hold-downs and anchors", "E8, E11 to E13"], in_line_framing: ["Studs, joists and rafters in line", "C1"],
} as const;

export function checkCfsPrescriptive(i: z.output<typeof cfsPrescriptiveSchema>): CfsPrescriptive {
  const rows: CfsPrescriptiveRow[] = [];
  const at = "A1-1";
  const most = (item: string, v: number | undefined, limit: number, unit: string) =>
    rows.push(v === undefined ? { item, status: "not_stated", why: "State it.", clause: at } : { item, status: v <= limit + 1e-9 ? "inside" : "outside", why: `${+v.toFixed(2)} against ${+limit.toFixed(2)} ${unit}`, clause: at });
  const highSeismic = i.seismicCategory !== undefined && ["D0", "D1", "D2", "E"].includes(i.seismicCategory);
  most("Stories above grade", i.stories, 3, "stories");
  most("Story height", i.storyHeightFt, 11 + 7 / 12, "ft");
  most("Wall stud length", i.studLengthFt, 10, "ft");
  most("Mean roof height", i.meanRoofHeightFt, 33, "ft");
  most(`Wind speed, Exposure ${i.wind?.exposure ?? "not stated"}`, i.wind?.mph, i.wind?.exposure === "D" ? 166 : 180, "mph");
  most("Ground snow", i.groundSnowPsf, 70, "psf");
  rows.push(i.seismicCategory === undefined ? { item: "Seismic Design Category", status: "not_stated", why: "State it.", clause: at }
    : i.seismicCategory === "F" ? { item: "Seismic Design Category", status: "outside", why: "F is not covered", clause: at }
    : { item: "Seismic Design Category", status: "inside", why: highSeismic ? `${i.seismicCategory}: the standard's further limits for high seismic areas (A1-2) also apply and are not checked here` : i.seismicCategory, clause: at });
  most("Floor dead load", i.floorDeadPsf, 10, "psf");
  most("Floor live load", i.floorLivePsf, 40, "psf");
  most("Roof dead load", i.roofDeadPsf, 12, "psf");
  most("Wall dead load", i.wallDeadPsf, 10, "psf");
  if (i.cantileverIn !== undefined) most("Floor cantilever", i.cantileverIn, 24, "in");
  rows.push(i.roofSlopePer12 === undefined ? { item: "Roof slope", status: "not_stated", why: "State it.", clause: at } : { item: "Roof slope", status: i.roofSlopePer12 >= 3 && i.roofSlopePer12 <= 12 ? "inside" : "outside", why: `${i.roofSlopePer12} in 12 against 3 to 12 in 12`, clause: at });
  if (!i.members.length) rows.push({ item: "Member thicknesses", status: "not_stated", why: "Enter what the standard's tables call for, with the table.", clause: "E3" });
  for (const m of i.members) rows.push({ item: m.member, status: m.providedMils >= m.requiredMils ? "inside" : "outside", why: `${m.providedMils} mil against ${m.requiredMils} mil from ${m.source}`, clause: "as entered" });
  for (const key of Object.keys(DETAILS) as (keyof typeof DETAILS)[]) {
    const where = i.details[key];
    rows.push({ item: DETAILS[key][0], status: where ? "inside" : "not_stated", why: where ?? "State where it is detailed.", clause: DETAILS[key][1] });
  }
  // High seismic areas have limits this doesn't check, so they can't be settled here.
  const verdict = rows.some((r) => r.status === "outside") ? "engineered design" : highSeismic || rows.some((r) => r.status === "not_stated") ? "not settled" : "inside the limits";
  return { rows, verdict };
}
