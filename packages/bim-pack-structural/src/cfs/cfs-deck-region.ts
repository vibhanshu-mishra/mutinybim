// SPDX-License-Identifier: Apache-2.0
import { areaConvexPieces, areaRingsProblem, areaText, convexIntersectionArea, lengthText, signedPolygonArea, type BimElement, type UnitSystem, type Vec2 } from "@permitzip/bim-kernel";
import { cfsDeckIndex, readCfsDeckSettings } from "./cfs-deck-settings";

/**
 * The part of a floor one steel framing set frames. The slab stays whole: a
 * region only says where the joists are. Its new edges, where the slab goes on
 * past it, are edges of the framing and nothing more. They hold nothing up, and
 * what the slab beyond brings to them is not counted.
 *
 * Several sets can share a floor side by side. Where two overlap, the first in
 * id order frames and the other frames nothing, so no joist and no load is
 * counted twice.
 */

type Elements = Readonly<Record<string, BimElement>>;
type Slab = Extract<BimElement, { kind: "slab" }>;
/** Two edges this close are one edge. */
const EDGE_MM = 1;
/** Shared area under this for each mm of edge is rounding. */
const SLIVER_MM = 0.02;

const at = (ring: readonly Vec2[], i: number): Vec2 => ring[i % ring.length] as Vec2;
const perimeter = (ring: readonly Vec2[]): number => ring.reduce((sum, p, i) => sum + Math.hypot(at(ring, i + 1).x - p.x, at(ring, i + 1).y - p.y), 0);
const area = (ring: readonly Vec2[]): number => Math.abs(signedPolygonArea(ring));
/** Area two simple rings share. */
export function sharedAreaMm2(a: readonly Vec2[], b: readonly Vec2[]): number {
  const other = areaConvexPieces(b);
  return areaConvexPieces(a).reduce((sum, p) => sum + other.reduce((s, q) => s + convexIntersectionArea(p, q), 0), 0);
}
const rounding = (a: readonly Vec2[], b: readonly Vec2[]): number => SLIVER_MM * Math.min(perimeter(a), perimeter(b));
const toSegment = (p: Vec2, a: Vec2, b: Vec2): number => {
  const [dx, dy] = [b.x - a.x, b.y - a.y];
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy);
};
const onRing = (p: Vec2, ring: readonly Vec2[]): boolean => ring.some((a, i) => toSegment(p, a, at(ring, i + 1)) <= EDGE_MM);

/** Why this outline can't be a region of this floor, or null. */
export function floorRegionProblem(slab: Slab, region: readonly Vec2[], units?: UnitSystem): string | null {
  const drawn = areaRingsProblem(region);
  if (drawn) return `The region is not a simple outline: ${drawn}.`;
  const out = area(region) - sharedAreaMm2(region, slab.outline);
  if (out > EDGE_MM * perimeter(region)) return `The region runs ${areaText(out, units)} past the edge of floor ${slab.id}. Keep it on the floor: regions stay where they are when a floor is moved or its outline changes.`;
  return null;
}

export interface FloorRegion {
  /** Counterclockwise. */
  readonly outline: readonly Vec2[];
  readonly areaMm2: number;
  readonly floorMm2: number;
  /** Of the floor, not framed by this set or any other steel set. */
  readonly unframedMm2: number;
  /** Lengths of its edge where the slab goes on past it, in order round it. */
  readonly inner: readonly { readonly a: Vec2; readonly b: Vec2 }[];
  readonly innerMm: number;
  /** The slab's openings inside it, by the slab's own numbering, and those outside. */
  readonly holes: readonly number[];
  readonly outside: readonly number[];
  /** Openings it cuts across. */
  readonly crossed: readonly number[];
}

/** A region on its floor: which openings are in it, and where its edge is not the slab's. */
export function floorRegionOn(elements: Elements, slab: Slab, setId: string, ring: readonly Vec2[], holes: readonly (readonly Vec2[])[]): FloorRegion {
  const outline = signedPolygonArea(ring) < 0 ? [...ring].reverse() : [...ring];
  const [inside, outside, crossed]: number[][] = [[], [], []];
  holes.forEach((h, i) => {
    const shared = sharedAreaMm2(h, outline);
    const eps = rounding(h, outline);
    (shared <= eps ? outside : shared >= area(h) - eps ? inside : crossed)?.push(i);
  });
  // An opening beside the region ends the slab there, as its own edge does.
  const ends = [slab.outline, ...(outside ?? []).map((i) => holes[i] ?? [])];
  const inner: { a: Vec2; b: Vec2 }[] = [];
  outline.forEach((a, i) => {
    const b = at(outline, i + 1);
    const long = Math.hypot(b.x - a.x, b.y - a.y);
    if (long < EDGE_MM) return;
    const d = { x: (b.x - a.x) / long, y: (b.y - a.y) / long };
    const marks = [0, long];
    for (const r of ends) for (const p of r) if (toSegment(p, a, b) <= EDGE_MM) marks.push(Math.max(0, Math.min(long, (p.x - a.x) * d.x + (p.y - a.y) * d.y)));
    marks.sort((x, y) => x - y);
    const point = (t: number): Vec2 => ({ x: a.x + d.x * t, y: a.y + d.y * t });
    for (let k = 1; k < marks.length; k++) {
      const [t0, t1] = [marks[k - 1] ?? 0, marks[k] ?? 0];
      if (t1 - t0 > EDGE_MM && !ends.some((r) => onRing(point((t0 + t1) / 2), r))) inner.push({ a: point(t0), b: point(t1) });
    }
  });
  const solid = (r: readonly Vec2[], of: readonly number[]) => area(r) - of.reduce((s, i) => s + area(holes[i] ?? []), 0);
  const floorMm2 = area(slab.outline) - holes.reduce((s, h) => s + area(h), 0);
  const areaMm2 = solid(outline, inside ?? []);
  const others = cfsFloorShares(elements, slab.id).filter((s) => s.id !== setId && !s.blocked && s.region);
  const framed = others.reduce((s, o) => s + area(o.region ?? []) - holes.reduce((t, h) => t + sharedAreaMm2(h, o.region ?? []), 0), areaMm2);
  return { outline, areaMm2, floorMm2, unframedMm2: Math.max(0, floorMm2 - framed), inner, innerMm: inner.reduce((s, e) => s + Math.hypot(e.b.x - e.a.x, e.b.y - e.a.y), 0), holes: inside ?? [], outside: outside ?? [], crossed: crossed ?? [] };
}

export interface CfsFloorShare {
  readonly id: string;
  /** Null frames the whole floor. */
  readonly region: readonly Vec2[] | null;
  /** The set already framing some of the same floor, and how much. Null area: all of it. */
  readonly blocked: { readonly by: string; readonly sharedMm2: number | null } | null;
}

/** Every steel set on a floor or roof, in id order, and which of them frame. */
export function cfsFloorShares(elements: Elements, hostId: string): readonly CfsFloorShare[] {
  const out: CfsFloorShare[] = [];
  for (const id of cfsDeckIndex(elements).get(hostId) ?? []) {
    const el = elements[id];
    const ring = el ? readCfsDeckSettings(el).settings.floor?.region : undefined;
    const region = ring ?? null;
    out.push({ id, region, blocked: overlapWith(region, out) });
  }
  return out;
}

/** The first framing set this region (or the whole floor, null) shares floor with. */
export function overlapWith(region: readonly Vec2[] | null, sets: readonly CfsFloorShare[]): CfsFloorShare["blocked"] {
  for (const s of sets) {
    if (s.blocked) continue;
    if (!region || !s.region) return { by: s.id, sharedMm2: region || s.region ? area(region ?? s.region ?? []) : null };
    const shared = sharedAreaMm2(region, s.region);
    if (shared > rounding(region, s.region)) return { by: s.id, sharedMm2: shared };
  }
  return null;
}

/** Why a set frames nothing, in words. */
export const overlapWords = (hostId: string, region: readonly Vec2[] | null, blocked: NonNullable<CfsFloorShare["blocked"]>, units?: UnitSystem): string =>
  blocked.sharedMm2 === null ? `The floor ${hostId} is already framed by ${blocked.by}. This set frames nothing: delete it.`
    : `${region ? "This region" : "This set frames the whole floor, and"} shares ${areaText(blocked.sharedMm2, units)} of floor ${hostId} with ${blocked.by}, which frames it already. This set frames nothing: ${region ? "move its region clear of that one" : "give it a region clear of that one"}, or delete it.`;

/** What a region is of its floor, in words. */
export const regionWords = (r: FloorRegion, units?: UnitSystem): string =>
  `${areaText(r.areaMm2, units)} of the floor's ${areaText(r.floorMm2, units)}. ${r.unframedMm2 > SLIVER_MM * perimeter(r.outline) ? `${areaText(r.unframedMm2, units)} has no steel framing` : "Other regions frame the rest"}`;

/** How far the slab goes on past a region's edge, for a finding and a schedule. */
export const regionEdgeWords = (r: FloorRegion, units?: UnitSystem): string =>
  `The slab goes on past ${lengthText(r.innerMm, units)} of this region's edge. The track there closes the joists and holds nothing up, and nothing is counted from the slab beyond it`;
