// SPDX-License-Identifier: Apache-2.0
import { elementsOfKind, type BimElement } from "@permitzip/bim-kernel";
import type { PackParameterSet } from "@permitzip/bim-pack/runtime";
import { z } from "zod";
import { jsonParameters, partKeys, readJson, readJsonValues, writeJson, type JsonField } from "../json-parts";
import { cfsProductSchema, cfsRollFormerSchema, sectionFor, type CfsProduct, type CfsRollFormer } from "./cfs-catalog";
import { parseCfsDesignation } from "./cfs-section";

/**
 * What a cold-formed steel wall framing set stores: the wall it frames, the
 * layout an engineer chose, the loads they state for its design, and the
 * products and roll former they have recorded. Members and results are worked
 * out on every read and never stored.
 */

export const CFS_WALL_CLASS = "struct.cfs_wall_framing";
export const CFS_WALL_CATEGORY = "cfs_wall_framing";
export const CFS_WALL_ID_KEY = "struct.cfs_wall_id";

const code = z.string().trim().min(6).max(20);
const mm = z.number().finite().positive();
const inches = z.number().finite().positive().max(60);
const words = z.string().trim().min(3).max(200);

const layout = z.strictObject({
  stud: code,
  track: code,
  spacingMm: mm.min(100).max(1220),
  layoutFrom: z.enum(["start", "end"]).default("start"),
  /** The engineer's own classification. Never worked out from the model. */
  bearing: z.enum(["bearing", "non_bearing"]),
  slipGapMm: z.number().finite().nonnegative().max(60).default(0),
  header: code.optional(),
  jacks: z.number().int().min(1).max(4).optional(),
  kings: z.number().int().min(1).max(4).default(1),
  coating: z.string().trim().max(40).optional(),
  punchouts: z.strictObject({ widthIn: inches.max(2.5), lengthIn: inches.max(4.5), spacingIn: inches.min(24), firstIn: inches, endClearIn: inches.min(10) }).optional(),
  bridging: z.strictObject({
    kind: z.enum(["channel", "strap"]), designation: code.optional(), widthIn: inches.max(12).optional(), mils: z.number().int().min(27).max(118).optional(),
    /** The furthest apart, or `rule: "height"`: one row at mid-height to 8 ft, two at third points to 10 ft. */
    maxSpacingMm: mm.min(300).optional(), rule: z.literal("height").optional(),
  }).refine((b) => (b.maxSpacingMm === undefined) !== (b.rule === undefined), "state either maxSpacingMm or rule").optional(),
  openings: z.record(z.string(), z.strictObject({ header: code.optional(), jacks: z.number().int().min(1).max(4).optional(), kings: z.number().int().min(1).max(4).optional(), skip: z.boolean().optional() })).default({}),
});
export type CfsStoredLayout = z.output<typeof layout>;

const design = z.strictObject({
  method: z.enum(["ASD", "LRFD"]),
  combination: words,
  loadSource: words,
  fyKsi: z.number().finite().min(25).max(80),
  fuKsi: z.number().finite().min(30).max(100),
  trackFuKsi: z.number().finite().min(30).max(100),
  materialSource: words,
  /** On each common stud. */
  studAxialLb: z.number().finite().nonnegative(),
  transversePsf: z.number().finite().nonnegative(),
  servicePsf: z.number().finite().nonnegative().optional(),
  spanOver: z.number().finite().min(60).max(1200).optional(),
  /** Vertical load along the wall over an opening, by opening id, or for all of them as "*". */
  headerPlf: z.record(z.string(), z.number().finite().nonnegative()).default({}),
  headerServicePlf: z.record(z.string(), z.number().finite().nonnegative()).default({}),
  trackFyKsi: z.number().finite().min(25).max(80).optional(),
  /** The largest gap allowed under an axially loaded stud in its track, and where it is specified. */
  seat: z.strictObject({ gapIn: z.number().finite().nonnegative().max(0.5), source: words }).optional(),
  /**
   * What makes the drawn bridging a brace: available strength at each stud and
   * at the anchorage, stiffness at a stud, and the pieces whose anchorage
   * someone detailed ("*" for every piece). Without it no bridging counts.
   */
  bracing: z.strictObject({
    perStudLb: z.number().finite().positive(), anchorLb: z.number().finite().positive(), stiffnessLbPerIn: z.number().finite().positive(),
    anchored: z.array(z.string().trim().min(1).max(80)).min(1).max(40), studsPerAnchor: z.number().int().positive().max(200).optional(), source: words,
  }).optional(),
  /** Loads on one member that the wall's own don't describe, by member key. */
  members: z.record(z.string(), z.strictObject({
    axialLb: z.number().finite(), uniformPlf: z.number().finite().nonnegative(), servicePlf: z.number().finite().nonnegative().optional(), momentLbFt: z.number().finite().nonnegative().optional(), netAreaIn2: inches.optional(), source: words,
  })).default({}),
  /** Where each thing this doesn't work out is worked out instead. */
  separately: z.partialRecord(z.enum(["connections", "anchorage", "top_track", "opening_track", "header_ends", "uplift", "lateral"]), words).default({}),
  /** The sizes accepted for these loads, as the digest at the time, and the reason given if anything was open. */
  acceptedFor: z.string().max(16).optional(),
  acceptedDespite: z.string().trim().min(10).max(300).optional(),
});
export type CfsWallDesign = z.output<typeof design>;

const screw = z.strictObject({ size: z.string().trim().min(2).max(40), source: words });
const fasteners = z.strictObject({
  /** Screws at each end of each upright, both flanges together. */
  studToTrack: screw.extend({ perEnd: z.number().int().min(1).max(12) }).optional(),
  /** Each layer of board on a face, laid from the wall's start and base in whole sheets. */
  layers: z.array(z.strictObject({
    face: z.enum(["left", "right"]), board: words, screw, sheetWidthIn: inches.min(12), sheetHeightIn: z.number().finite().min(24).max(240), edgeIn: inches.min(1).max(24), fieldIn: inches.min(1).max(24),
  })).max(6).default([]),
  /** Added to the net count when ordering. */
  wastePercent: z.number().finite().nonnegative().max(50).optional(),
});
export type CfsWallFasteners = z.output<typeof fasteners>;

const LAYOUT: JsonField<CfsStoredLayout> = {
  key: "struct.cfs_layout", max: 2400, label: "Steel framing layout", property: "Layout", schema: layout,
  description: "JSON: { stud, track, spacingMm, bearing (bearing | non_bearing), layoutFrom?, slipGapMm?, header?, jacks?, kings?, coating?, punchouts?: { widthIn, lengthIn, spacingIn, firstIn, endClearIn }, bridging?: { kind (channel | strap), designation?, widthIn?, mils?, maxSpacingMm? | rule? (height) }, openings?: { [id]: { header?, jacks?, kings?, skip? } } }. The engineer states every size.",
};
const DESIGN: JsonField<CfsWallDesign> = {
  key: "struct.cfs_design", max: 4800, label: "Steel framing loads", property: "DesignLoads", schema: design,
  description: "JSON: the method, material and loads the wall is checked for, each with its source: seat, bracing evidence, loads on single members, and where the rest is worked out (separately). Anything left out is reported as not checked.",
};
const PRODUCTS: JsonField<CfsProduct[]> = {
  key: "struct.cfs_products", max: 3200, label: "Steel framing products", property: "Products", schema: z.array(cfsProductSchema).max(20),
  description: "JSON list of makers' products, typed from their own documents: { designation, maker, productId?, fyKsi, coating?, source, revision?, status (verified | unverified), dimensions?, fuKsi?, selected? }. A selected product's geometry and strength are used throughout.",
};
const MACHINE: JsonField<CfsRollFormer> = {
  key: "struct.cfs_roll_former", max: 1200, label: "Roll former", property: "RollFormer", schema: cfsRollFormerSchema,
  description: "JSON: what a stated roll forming machine makes, from its own document: { machine, kinds, depthsIn? | websIn?, flangesIn? | flangeRangeIn?, lipIn?, mils? | thicknessIn?, maxFyKsi?, source, revision?, status }. Leave out what it doesn't say.",
};
const FASTENERS: JsonField<CfsWallFasteners> = {
  key: "struct.cfs_fasteners", max: 2000, label: "Steel framing screws", property: "Fasteners", schema: fasteners,
  description: "JSON for counting screws: { studToTrack?: { size, perEnd, source }, layers?: [{ face, board, screw, sheetWidthIn, sheetHeightIn, edgeIn, fieldIn }], wastePercent? }. A count, not a connection check.",
};

export function cfsWallParameters(): PackParameterSet["parameters"] {
  const at = { classId: CFS_WALL_CLASS, group: "Steel wall framing", pset: "MutinyBIM_SteelWallFraming" };
  return [
    { key: CFS_WALL_ID_KEY, label: "Framed wall", classes: [CFS_WALL_CLASS], valueType: "text", maxLength: 80, group: at.group, description: "Element id of the wall this framing frames.", ifc: { pset: at.pset, property: "FramedWall" }, copyReference: "elementId" },
    ...jsonParameters([LAYOUT, DESIGN, PRODUCTS, MACHINE, FASTENERS], at),
  ];
}

export const isCfsWall = (el: BimElement | undefined): boolean => el?.kind === "component" && el.classId === CFS_WALL_CLASS;

export interface CfsWallSettings {
  readonly wallId: string | null;
  readonly layout: CfsStoredLayout | null;
  readonly design: CfsWallDesign | null;
  readonly products: readonly CfsProduct[];
  readonly rollFormer: CfsRollFormer | null;
  readonly fasteners: CfsWallFasteners | null;
}

const settingsMemo = new WeakMap<BimElement, { settings: CfsWallSettings; problems: readonly string[] }>();

export function readCfsWallSettings(el: BimElement): { readonly settings: CfsWallSettings; readonly problems: readonly string[] } {
  const hit = settingsMemo.get(el);
  if (hit) return hit;
  const problems: string[] = [];
  const raw = el.kind === "component" ? el.values?.[CFS_WALL_ID_KEY] : undefined;
  const out = {
    settings: {
      wallId: typeof raw === "string" && raw.trim() ? raw.trim() : null,
      layout: readJson(el, LAYOUT, problems) ?? null, design: readJson(el, DESIGN, problems) ?? null,
      products: readJson(el, PRODUCTS, problems) ?? [], rollFormer: readJson(el, MACHINE, problems) ?? null, fasteners: readJson(el, FASTENERS, problems) ?? null,
    },
    problems,
  };
  settingsMemo.set(el, out);
  return out;
}

export interface CfsWallSettingsInput {
  wallId: string;
  layout: z.input<typeof layout>;
  design?: z.input<typeof design>;
  products?: readonly z.input<typeof cfsProductSchema>[];
  rollFormer?: z.input<typeof cfsRollFormerSchema>;
  fasteners?: z.input<typeof fasteners>;
}

/** The values to store, checked, or why not. */
export function cfsWallValues(s: CfsWallSettingsInput): { readonly values: Record<string, string | null> } | { readonly refused: string } {
  const values: Record<string, string | null> = { [CFS_WALL_ID_KEY]: s.wallId };
  const empty = <T>(f: JsonField<T>) => { for (let i = 0; i < Math.ceil(f.max / 400); i++) values[i ? `${f.key}_${i + 1}` : f.key] = null; return null; };
  const refused = writeJson(LAYOUT, s.layout as CfsStoredLayout, values)
    ?? (s.design ? writeJson(DESIGN, s.design as CfsWallDesign, values) : empty(DESIGN))
    ?? (s.products?.length ? writeJson(PRODUCTS, [...s.products] as CfsProduct[], values) : empty(PRODUCTS))
    ?? (s.rollFormer ? writeJson(MACHINE, s.rollFormer as CfsRollFormer, values) : empty(MACHINE))
    ?? (s.fasteners ? writeJson(FASTENERS, s.fasteners as CfsWallFasteners, values) : empty(FASTENERS));
  return refused ? { refused } : { values };
}

/** The same settings as they would read back, without storing them: for trying an option. */
export function trialCfsWallSettings(s: CfsWallSettingsInput): CfsWallSettings | { readonly refused: string } {
  const encoded = cfsWallValues(s);
  if ("refused" in encoded) return encoded;
  const problems: string[] = [];
  const out = {
    wallId: s.wallId, layout: readJsonValues(encoded.values, LAYOUT, problems) ?? null, design: readJsonValues(encoded.values, DESIGN, problems) ?? null, products: readJsonValues(encoded.values, PRODUCTS, problems) ?? [],
    rollFormer: readJsonValues(encoded.values, MACHINE, problems) ?? null, fasteners: readJsonValues(encoded.values, FASTENERS, problems) ?? null,
  };
  return problems[0] ? { refused: problems[0] } : out;
}

/** What a guest's copy keeps: the wall and the layout its members are laid from, and nothing stated about either. */
export const CFS_GUEST_KEYS: readonly string[] = [CFS_WALL_ID_KEY, ...partKeys(LAYOUT)];
export function cfsGuestValues(el: BimElement, elements: Readonly<Record<string, BimElement>>): Record<string, string> {
  if (!isCfsWall(el)) return {};
  const { wallId, layout: l } = readCfsWallSettings(el).settings;
  const wall = wallId ? elements[wallId] : undefined;
  if (!l || wall?.kind !== "wall") return {};
  const { coating: _, openings, ...rest } = l;
  const mine = Object.entries(openings).filter(([id]) => { const o = elements[id]; return o?.kind === "opening" && o.hostId === wall.id; });
  // A code is free text until it parses: words typed where a size goes stay behind, and lay nothing.
  const codes = [l.stud, l.track, l.header, l.bridging?.designation, ...mine.map(([, o]) => o.header)];
  if (codes.some((c) => c !== undefined && !parseCfsDesignation(c).ok)) return {};
  const out: Record<string, string | null> = { [CFS_WALL_ID_KEY]: wall.id };
  if (writeJson(LAYOUT, { ...rest, openings: Object.fromEntries(mine) }, out)) return {};
  return Object.fromEntries(Object.entries(out).flatMap(([k, v]) => (v === null ? [] : [[k, v]])));
}

interface CfsFramed { readonly setIds: readonly string[]; readonly depthMm: number | null }
const index = new WeakMap<object, ReadonlyMap<string, CfsFramed>>();

/** Every wall with a steel framing set: its sets in id order, and how deep the framing is over its tracks. */
export function cfsWallFramingIndex(elements: Readonly<Record<string, BimElement>>): ReadonlyMap<string, CfsFramed> {
  const hit = index.get(elements);
  if (hit) return hit;
  const sets = new Map<string, BimElement[]>();
  for (const el of elementsOfKind(elements, "component")) {
    if (!isCfsWall(el)) continue;
    const { wallId } = readCfsWallSettings(el).settings;
    if (wallId) sets.set(wallId, [...(sets.get(wallId) ?? []), el]);
  }
  const out = new Map<string, CfsFramed>();
  for (const [wallId, list] of sets) {
    list.sort((a, b) => (a.id < b.id ? -1 : 1));
    const first = list[0] && readCfsWallSettings(list[0]).settings;
    const l = first?.layout;
    const stud = l ? sectionFor(first.products, l.stud) : null;
    const track = l ? sectionFor(first.products, l.track) : null;
    const depthMm = stud?.ok && track?.ok ? (stud.shape.depthIn + 2 * track.shape.thicknessIn) * 25.4 : null;
    out.set(wallId, { setIds: list.map((e) => e.id), depthMm });
  }
  index.set(elements, out);
  return out;
}
