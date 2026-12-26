// SPDX-License-Identifier: Apache-2.0
import { elementsOfKind, type BimElement } from "@permitzip/bim-kernel";
import type { PackParameterSet } from "@permitzip/bim-pack/runtime";
import { z } from "zod";
import { jsonParameters, partKeys, readJson, writeJson, type JsonField } from "../json-parts";
import { masonryMaterialSchema } from "./masonry-strength";
import { barSizeSchema, masonryUnitSchema } from "./masonry-units";

/**
 * What a masonry wall set stores: the wall it builds, the units, bond beams,
 * lintels and bars the engineer states, what the wall stands on and carries,
 * and the factored loads it is checked for. Blocks, bars, quantities and
 * results are worked out on every read and never stored.
 */

export const MASONRY_WALL_CLASS = "struct.masonry_wall";
export const MASONRY_WALL_CATEGORY = "masonry_wall";
export const MASONRY_WALL_ID_KEY = "struct.masonry_wall_id";

const inches = z.number().finite().positive().max(480);
const non = z.number().finite().nonnegative();
const words = z.string().trim().min(3).max(200);
const bars = (most: number) => z.strictObject({ size: barSizeSchema, count: z.number().int().min(1).max(most) });
const lintel = z.strictObject({ courses: z.number().int().min(1).max(12), bearingIn: inches.max(48), bars: bars(3), barDepthIn: inches.optional() });

const layout = z.strictObject({
  unit: masonryUnitSchema,
  jointIn: z.number().finite().min(0.25).max(0.5).default(0.375),
  /** The one bond this lays. Another bond is refused, not approximated. */
  bond: z.literal("running").default("running"),
  /** The engineer's own classification. Never worked out from the model. */
  bearing: z.enum(["bearing", "non_bearing"]),
  grout: z.enum(["solid", "partial"]),
  vertical: z.strictObject({ size: barSizeSchema, spacingIn: inches.min(8).max(120), coverIn: inches.max(6).default(2) }).optional(),
  jambCells: z.number().int().min(0).max(4).default(1),
  bondBeams: z.array(z.strictObject({ at: z.union([z.literal("top"), inches]), bars: bars(2) })).max(12).default([]),
  lintel: lintel.optional(),
  openings: z.record(z.string(), z.strictObject({ lintel: lintel.optional(), skip: z.boolean().optional() })).default({}),
  /** What it stands on: a footing or a wall, by id. */
  supportId: z.string().trim().min(1).max(80).optional(),
  dowels: z.strictObject({ size: barSizeSchema, embedIn: inches.max(60), projectIn: inches.max(120) }).optional(),
  /** The framed wall above, by id, and the bolts for its plate. */
  aboveId: z.string().trim().min(1).max(80).optional(),
  anchors: z.strictObject({ diameterIn: inches.max(1.5), spacingIn: inches.max(144), embedIn: inches.max(36), projectIn: inches.max(12), endIn: inches.max(24), source: words }).optional(),
  /** Laps and stock: the engineer's lap, and the longest bar bought. */
  lapIn: inches.max(120).optional(),
  longestBarFt: z.number().finite().min(4).max(60).optional(),
  groutPcf: z.number().finite().min(90).max(160).optional(),
  /** Added to quantities to order, percent. */
  wastePct: z.strictObject({ units: non.max(50), mortar: non.max(100), grout: non.max(100), bars: non.max(50) }).optional(),
});
export type MasonryStoredLayout = z.output<typeof layout>;

const perOpening = z.strictObject({ uniformPlf: z.number().finite().positive(), lateralSupportIn: inches.optional(), service: z.strictObject({ uniformPlf: z.number().finite().positive(), spanOver: z.number().finite().min(100).max(2000) }).optional() });
const design = z.strictObject({
  method: z.literal("strength"),
  combination: words,
  loadSource: words,
  material: masonryMaterialSchema,
  /** Each foot of wall, out of plane. Factored. */
  wall: z.strictObject({
    axialPlf: non, eccentricityIn: non.default(0), wallPsf: non, transversePsf: non, ductilityAxialPlf: non.optional(),
    service: z.strictObject({ axialPlf: non, wallPsf: non, transversePsf: non }).optional(), ends: z.literal("pinned"),
  }).optional(),
  /** Lengths of wall between openings taking load along the wall. From the wall's first face. Factored. */
  segments: z.array(z.strictObject({
    name: z.string().trim().min(1).max(40), fromIn: non, toIn: z.number().finite().positive(), axialLb: non, shearLb: z.number().finite().positive(), momentLbFt: non,
    ductilityAxialLb: non.optional(), type: z.enum(["ordinary", "intermediate", "special"]), frictionMu: z.number().finite().positive().max(1).optional(),
  })).max(12).default([]),
  /** By opening id, or "*" for every opening. Factored, with the masonry over the opening. */
  lintels: z.record(z.string(), perOpening).default({}),
  /** Who accepted this design for these loads, as the digest at the time. */
  acceptedFor: z.string().max(16).optional(),
});
export type MasonryWallDesign = z.output<typeof design>;

const LAYOUT: JsonField<MasonryStoredLayout> = {
  key: "struct.masonry_layout", max: 3200, label: "Masonry layout", property: "Layout", schema: layout,
  description: "JSON: { unit: { nominalThicknessIn, faceShellIn, webIn, densityPcf?, maker?, source, status }, bearing (bearing | non_bearing), grout (solid | partial), vertical?, jambCells?, bondBeams?, lintel?, openings?, supportId?, dowels?, aboveId?, anchors?, lapIn?, longestBarFt?, groutPcf?, wastePct? }. The engineer states every size.",
};
const DESIGN: JsonField<MasonryWallDesign> = {
  key: "struct.masonry_design", max: 3200, label: "Masonry loads", property: "DesignLoads", schema: design,
  description: "JSON: the material strengths and factored loads the wall is checked for, each with its source. A load left out is reported as not checked.",
};

export function masonryWallParameters(): PackParameterSet["parameters"] {
  const at = { classId: MASONRY_WALL_CLASS, group: "Masonry wall", pset: "MutinyBIM_MasonryWall" };
  return [
    { key: MASONRY_WALL_ID_KEY, label: "Wall built in masonry", classes: [MASONRY_WALL_CLASS], valueType: "text", maxLength: 80, group: at.group, description: "Element id of the wall this masonry builds.", ifc: { pset: at.pset, property: "BuiltWall" }, copyReference: "elementId" },
    ...jsonParameters([LAYOUT, DESIGN], at),
  ];
}

export const isMasonryWall = (el: BimElement | undefined): boolean => el?.kind === "component" && el.classId === MASONRY_WALL_CLASS;

export interface MasonryWallSettings { readonly wallId: string | null; readonly layout: MasonryStoredLayout | null; readonly design: MasonryWallDesign | null }

const memo = new WeakMap<BimElement, { settings: MasonryWallSettings; problems: readonly string[] }>();
export function readMasonryWallSettings(el: BimElement): { readonly settings: MasonryWallSettings; readonly problems: readonly string[] } {
  const hit = memo.get(el);
  if (hit) return hit;
  const problems: string[] = [];
  const raw = el.kind === "component" ? el.values?.[MASONRY_WALL_ID_KEY] : undefined;
  const out = { settings: { wallId: typeof raw === "string" && raw.trim() ? raw.trim() : null, layout: readJson(el, LAYOUT, problems) ?? null, design: readJson(el, DESIGN, problems) ?? null }, problems };
  memo.set(el, out);
  return out;
}

export interface MasonryWallSettingsInput { wallId: string; layout: z.input<typeof layout>; design?: z.input<typeof design> }

/** The values to store, checked, or why not. */
export function masonryWallValues(s: MasonryWallSettingsInput): { readonly values: Record<string, string | null> } | { readonly refused: string } {
  const values: Record<string, string | null> = { [MASONRY_WALL_ID_KEY]: s.wallId };
  const l = layout.safeParse(s.layout);
  if (!l.success) return { refused: `Masonry layout: ${l.error.issues.slice(0, 2).map((i) => `${i.path.join(".") || "value"} ${i.message}`).join("; ")}` };
  let refused = writeJson(LAYOUT, l.data, values);
  if (!refused && s.design) {
    const d = design.safeParse(s.design);
    refused = d.success ? writeJson(DESIGN, d.data, values) : `Masonry loads: ${d.error.issues.slice(0, 2).map((i) => `${i.path.join(".") || "value"} ${i.message}`).join("; ")}`;
  } else if (!refused) for (const k of partKeys(DESIGN)) values[k] = null;
  return refused ? { refused } : { values };
}

/** What a guest's copy keeps: the wall and the layout its units, grout and bars are laid from, and nothing stated about either. */
export const MASONRY_GUEST_KEYS: readonly string[] = [MASONRY_WALL_ID_KEY, ...partKeys(LAYOUT)];
const UNSHARED = "not shared";
export function masonryGuestValues(el: BimElement, elements: Readonly<Record<string, BimElement>>): Record<string, string> {
  if (!isMasonryWall(el)) return {};
  const { wallId, layout: l } = readMasonryWallSettings(el).settings;
  const wall = wallId ? elements[wallId] : undefined;
  if (!l || wall?.kind !== "wall") return {};
  const { unit: { maker: _m, productId: _p, revision: _r, densityPcf: _d, ...unit }, anchors, supportId, aboveId, openings, groutPcf: _g, wastePct: _w, ...rest } = l;
  // Ids only of records that are there: a stored one could hold any words.
  const known = (id: string | undefined) => id !== undefined && elements[id] !== undefined;
  const mine = Object.entries(openings).filter(([id]) => { const o = elements[id]; return o?.kind === "opening" && o.hostId === wall.id; });
  const out: Record<string, string | null> = { [MASONRY_WALL_ID_KEY]: wall.id };
  const refused = writeJson(LAYOUT, {
    ...rest, unit: { ...unit, source: UNSHARED }, openings: Object.fromEntries(mine),
    ...(anchors ? { anchors: { ...anchors, source: UNSHARED } } : {}), ...(known(supportId) ? { supportId } : {}), ...(known(aboveId) ? { aboveId } : {}),
  }, out);
  return refused ? {} : Object.fromEntries(Object.entries(out).flatMap(([k, v]) => (v === null ? [] : [[k, v]])));
}

const index = new WeakMap<object, ReadonlyMap<string, readonly BimElement[]>>();
/** Every wall built in masonry, with its sets in id order. The first one builds it. */
export function masonryWallIndex(elements: Readonly<Record<string, BimElement>>): ReadonlyMap<string, readonly BimElement[]> {
  const hit = index.get(elements);
  if (hit) return hit;
  const out = new Map<string, BimElement[]>();
  for (const el of elementsOfKind(elements, "component")) {
    if (!isMasonryWall(el)) continue;
    const { wallId } = readMasonryWallSettings(el).settings;
    if (wallId) out.set(wallId, [...(out.get(wallId) ?? []), el]);
  }
  for (const list of out.values()) list.sort((a, b) => (a.id < b.id ? -1 : 1));
  index.set(elements, out);
  return out;
}
