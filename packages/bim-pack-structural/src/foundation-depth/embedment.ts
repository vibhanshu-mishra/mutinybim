// SPDX-License-Identifier: Apache-2.0

/**
 * How deep a foundation bears against the depth it was asked for, and where
 * anchor bolts go along a sill plate. Arithmetic only: every depth, spacing
 * and exception is stated, and a missing one is never read as zero or as met.
 */

export type DepthStatus = "met" | "short" | "excepted" | "not_applicable" | "not_checked";
export interface DepthCheck { readonly status: DepthStatus; readonly requiredMm: number | null; readonly why: string }

/** A reading of the ground right beside a footing. */
export type CoverRead = { readonly ok: true; readonly lowestGradeMm: number; readonly at: { readonly x: number; readonly y: number } } | { readonly ok: false; readonly why: string };

const TOL = 0.05;

export function depthCheck(coverMm: number | null, noCover: string, requiredMm: number | null, noRequired: string, basis: string): DepthCheck {
  if (requiredMm === null) return { status: "not_checked", requiredMm, why: noRequired };
  if (coverMm === null) return { status: "not_checked", requiredMm, why: noCover };
  return { status: coverMm + TOL >= requiredMm ? "met" : "short", requiredMm, why: basis };
}

/** Bolts through one length of sill plate. */
export interface AnchorCriteria {
  readonly diameterIn: number;
  readonly embedIn: number;
  readonly spacingIn: number;
  /** The end bolt sits this far from the end of the plate, center to end. */
  readonly endMinIn: number;
  readonly endMaxIn: number;
  readonly perPiece: number;
  readonly source: string;
}

/** A plate cut into pieces no longer than the lumber it comes in, evenly, end to end from `u0`. */
export function platePieces(u0: number, u1: number, stockMm: number | null): readonly (readonly [number, number])[] {
  const n = stockMm === null ? 1 : Math.max(1, Math.ceil((u1 - u0) / stockMm - 1e-9));
  return Array.from({ length: n }, (_, i) => [u0 + ((u1 - u0) * i) / n, u0 + ((u1 - u0) * (i + 1)) / n] as const);
}

/** IRC 2021 R403.1.6 exceptions, for a short wall joining offset braced panels: no bolt to 12 in, one in the middle third to 24 in. */
export function shortWallBolts(u0: number, u1: number, blocked: readonly Span[]): { readonly at: readonly number[] } | { readonly why: string } | null {
  const l = u1 - u0;
  if (l <= 12 * 25.4 + EPS) return { at: [] };
  if (l > 24 * 25.4 + EPS) return null;
  const at = nearest(clearSpans(u0 + l / 3, u1 - l / 3, blocked), (u0 + u1) / 2);
  return at === null ? { why: "a stud covers the middle third, where its one bolt goes" } : { at: [at] };
}

type Span = readonly [number, number];
const EPS = 1e-6;

/** What is left of [lo, hi] outside every blocked span, in order. */
export function clearSpans(lo: number, hi: number, blocked: readonly Span[]): Span[] {
  const out: Span[] = [];
  let from = lo;
  for (const [a, b] of [...blocked].sort((p, q) => p[0] - q[0] || p[1] - q[1])) {
    if (a > hi) break;
    if (a >= from) out.push([from, a]);
    from = Math.max(from, b);
  }
  if (from <= hi + EPS) out.push([from, Math.max(from, hi)]);
  return out;
}
const nearest = (spans: readonly Span[], at: number): number | null => {
  let best: number | null = null;
  for (const [a, b] of spans) {
    const p = Math.min(b, Math.max(a, at));
    if (best === null || Math.abs(p - at) < Math.abs(best - at) - EPS) best = p;
  }
  return best;
};

/**
 * Bolt centers along a plate from `u0` to `u1`, mm, clear of `blocked` (the
 * studs on it). One bolt sits in each end zone and the rest space out evenly
 * between, moved to the nearest clear spot that keeps every gap within the
 * spacing. It uses the fewest bolts that can do that; if none can, the plate
 * gets none and says why.
 */
export function placeSillBolts(u0: number, u1: number, blocked: readonly Span[], c: AnchorCriteria): { readonly at: readonly number[] } | { readonly why: string } {
  const [min, max, most, dia] = [c.endMinIn * 25.4, c.endMaxIn * 25.4, c.spacingIn * 25.4, c.diameterIn * 25.4];
  const spans = clearSpans(u0 + min, u1 - min, blocked);
  if (!spans.length || u1 - u0 < 2 * min) return { why: "it is too short to hold a bolt the stated distance from both ends" };
  const inZone = (lo: number, hi: number) => spans.flatMap(([a, b]): Span[] => (Math.max(a, lo) <= Math.min(b, hi) + EPS ? [[Math.max(a, lo), Math.min(b, hi)]] : []));
  const first = nearest(inZone(u0 + min, u0 + max), u1 - u0 <= 2 * max ? u0 + min : u0 + max);
  const last = nearest(inZone(u1 - max, u1 - min), u1 - u0 <= 2 * max ? u1 - min : u1 - max);
  if (first === null || last === null) return { why: "a stud covers the whole stretch where an end bolt may go" };
  if (c.perPiece === 1 && last - first < EPS) return { at: [first] };
  // Two bolts closer than four diameters are one bolt in practice: nuts and washers foul.
  if (last - first < 4 * dia - EPS) return { why: "its two end bolts would be closer than four bolt diameters" };
  const start = Math.max(1, c.perPiece - 1, Math.ceil((last - first) / most - EPS));
  for (let n = start; n <= start + 8; n++) {
    // Working back from the last bolt: the earliest each one may stand and still reach the next.
    const least = [last];
    while (least.length < n) {
      const p = inZone((least[0] ?? last) - most, last)[0]?.[0];
      if (p === undefined) break;
      least.unshift(p);
    }
    const at = [first];
    for (let i = 1; i < n; i++) {
      const p = nearest(inZone(least[i - 1] ?? last, (at[i - 1] ?? first) + most), first + ((last - first) * i) / n);
      if (p === null) break;
      at.push(p);
    }
    at.push(last);
    const gaps = at.slice(1).map((p, i) => p - (at[i] ?? p));
    if (at.length === n + 1 && gaps.every((g) => g <= most + EPS && g >= 4 * dia - EPS)) return { at };
  }
  return { why: "the studs leave no bolt pattern within the stated spacing" };
}
