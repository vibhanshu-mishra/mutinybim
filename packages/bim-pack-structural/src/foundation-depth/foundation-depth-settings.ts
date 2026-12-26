// SPDX-License-Identifier: Apache-2.0
import { elementsOfKind, type BimElement } from "@permitzip/bim-kernel";
import type { PackParameterSet } from "@permitzip/bim-pack/runtime";
import { z } from "zod";
import { sillAnchorDesignSchema, sillLoads } from "./sill-anchor";
import { jsonParameters, readJson, writeJson, type JsonField } from "../json-parts";

/**
 * What a foundation depth review stores: the frost depth and who says so, the
 * least depth below grade, the ground it is measured from, the footings it
 * looks at, any exception with its source, and the rule for sill bolts. The
 * depths and bolts are worked out on every read and never stored.
 */

export const FOUNDATION_DEPTH_CLASS = "struct.foundation_depth";
export const FOUNDATION_DEPTH_CATEGORY = "foundation_depth";
/** Only in a guest's copy: each sill bolt's x, y, bottom and top over its level, and radius, mm. */
export const FOUNDATION_BOLTS_DRAWN_KEY = "struct.foundation_bolts_drawn";
const drawnBolts = z.array(z.tuple([z.number(), z.number(), z.number(), z.number(), z.number()]));
/** The bolts a guest's copy says to draw, or null when there are none said. */
export function readDrawnBolts(el: BimElement): readonly (readonly [number, number, number, number, number])[] | null {
  const raw = el.kind === "component" ? el.values?.[FOUNDATION_BOLTS_DRAWN_KEY] : undefined;
  if (typeof raw !== "string") return null;
  try { return drawnBolts.safeParse(JSON.parse(raw)).data ?? []; } catch { return []; }
}

const id = z.string().trim().min(1).max(80);
const source = z.string().trim().min(3).max(200);
const depth = z.number().finite().nonnegative().max(240);
const inches = z.number().finite().positive().max(144);

const grade = z.union([
  /** Ground surfaces by id. Two are the finished and the undisturbed ground: the lower one counts. */
  z.strictObject({ surfaces: z.array(id).min(1).max(2) }),
  /** One level elevation for the ground, on the same zero as the model's levels. */
  z.strictObject({ elevationIn: z.number().finite().min(-1e6).max(1e6), source }),
]);
export type FoundationGrade = z.output<typeof grade>;

export const FROST_EXCEPTIONS = ["heated_space", "insulated_shallow", "solid_rock", "permanently_frozen", "accessory_light_frame", "accessory_other", "other"] as const;
const settings = z.strictObject({
  /** Only a confirmed depth is a criterion. An informational one (a state climate table, say) is shown and checks nothing. */
  frost: z.strictObject({ depthIn: depth, status: z.enum(["confirmed", "informational"]), source }).optional(),
  /** Least depth of an exterior footing below grade. Left out: the recorded IRC 2021 rule, or not checked. */
  minimum: z.strictObject({ depthIn: depth, source }).optional(),
  jurisdiction: z.string().trim().min(2).max(120).optional(),
  geotechnical: source.optional(),
  grade: grade.optional(),
  footings: z.array(z.strictObject({
    id, place: z.enum(["exterior", "interior"]), grade: grade.optional(),
    /** Why frost depth doesn't govern this footing, in the engineer's words. */
    exception: z.strictObject({
      kind: z.enum(FROST_EXCEPTIONS), source,
      /** insulated_shallow: the least depth its insulation design gives. The footing is still held to it. */
      depthIn: depth.optional(),
      /** The accessory ones: the building's area and eave height, held to the code's limits. */
      areaFt2: z.number().finite().positive().max(1e5).optional(), eaveFt: z.number().finite().positive().max(100).optional(),
    }).optional(),
    /** A setback from a slope the building official accepted instead (R403.1.7.4), and where that is written. */
    slopeAlternate: source.optional(),
  })).min(1).max(40).refine((l) => new Set(l.map((f) => f.id)).size === l.length, "names a footing twice"),
  /** Footings nearby that this review leaves out on purpose. Any other one nearby is reported as not reviewed. */
  leftOut: z.array(z.strictObject({ id, reason: source })).max(40).optional(),
  anchors: z.strictObject({
    rule: z.union([
      z.literal("irc"),
      z.strictObject({ spacingIn: inches, endMinIn: inches, endMaxIn: inches, perPiece: z.number().int().min(1).max(12), source }).refine((r) => r.endMaxIn >= r.endMinIn, "has a farthest end distance under its nearest"),
    ]),
    diameterIn: inches.max(1.5), embedIn: inches.max(36),
    /** Room each side of a bolt for its nut and washer, center to stud. */
    clearIn: inches.max(6).default(1.5),
    walls: z.array(id).min(1).max(30),
    /** Longest piece of plate, feet. A longer plate is cut into even pieces, each with its own end bolts. */
    stockFt: z.number().finite().min(4).max(60).optional(),
    /** Walls that only join offset braced panels, which the code lets off with one bolt or none. */
    short: z.array(z.strictObject({ wall: id, source })).max(20).optional(),
    washer: z.strictObject({ widthIn: inches.max(12), lengthIn: inches.max(12), thicknessIn: inches.max(2), holeIn: inches.max(3), slotIn: inches.max(6).optional(), cutWasher: z.boolean().optional() }).optional(),
    seismic: z.strictObject({ category: z.enum(["A", "B", "C", "D0", "D1", "D2", "E"]), townhouse: z.boolean().default(false), stories: z.number().int().min(1).max(4), source }).optional(),
    /** A slab poured in one with the footing or wall under it: bolts may go on through. */
    monolithic: source.optional(),
    /** Strength of the bolts and of the plate on them. Without it only the layout is checked. */
    design: sillAnchorDesignSchema.optional(),
    loads: z.array(z.strictObject({ walls: z.array(id).min(1).max(30), strength: sillLoads, service: sillLoads })).max(20).optional(),
  }).optional(),
});
export type FoundationDepthSettings = z.output<typeof settings>;
export type FoundationDepthInput = z.input<typeof settings>;

const FIELD: JsonField<FoundationDepthSettings> = {
  key: "struct.foundation_depth", max: 8000, label: "Foundation depth", property: "FoundationDepth", schema: settings,
  description: "JSON: { frost?: { depthIn, status (confirmed | informational), source }, minimum?, jurisdiction?, geotechnical?, grade?, footings: [{ id, place, grade?, exception?, slopeAlternate? }], leftOut?, anchors? }. Every depth is typed by the engineer with its source.",
};
export const foundationDepthParameters = (): PackParameterSet["parameters"] => jsonParameters([FIELD], { classId: FOUNDATION_DEPTH_CLASS, group: "Foundation depth", pset: "MutinyBIM_FoundationDepth" });

export const isFoundationDepth = (el: BimElement | undefined): boolean => el?.kind === "component" && el.classId === FOUNDATION_DEPTH_CLASS;

const memo = new WeakMap<BimElement, { settings: FoundationDepthSettings | null; problems: readonly string[] }>();
export function readFoundationDepthSettings(el: BimElement): { readonly settings: FoundationDepthSettings | null; readonly problems: readonly string[] } {
  const hit = memo.get(el);
  if (hit) return hit;
  const problems: string[] = [];
  const out = { settings: readJson(el, FIELD, problems) ?? null, problems };
  memo.set(el, out);
  return out;
}

export function foundationDepthValues(input: FoundationDepthInput): { readonly values: Record<string, string | null> } | { readonly refused: string } {
  const r = settings.safeParse(input);
  if (!r.success) return { refused: r.error.issues.slice(0, 2).map((i) => `${i.path.join(".") || "value"} ${i.message}`).join("; ") };
  const values: Record<string, string | null> = {};
  const refused = writeJson(FIELD, r.data, values);
  return refused ? { refused } : { values };
}

export const foundationDepthSets = (elements: Readonly<Record<string, BimElement>>): BimElement[] => elementsOfKind(elements, "component").filter(isFoundationDepth);
