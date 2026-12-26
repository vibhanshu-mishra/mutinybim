// SPDX-License-Identifier: Apache-2.0
import { beamStabilityFactor, effectiveLength } from "../wood-beam";

/**
 * Wood members pulled the wrong way: a rafter, joist, ridge or header bent up
 * instead of down, a stud or post in tension, a plate bent between studs, and
 * the plies of a built-up member. Allowable stress, 2018 NDS. Pure: pounds,
 * inches and psi, and every design value stated.
 *
 * Bent up, a member's bottom edge is in compression. Roof or floor sheathing
 * holds the top edge, not that one, so its bracing is asked for on its own.
 */

/** A simple span with an even load and point loads, up positive; `overhang` is the even load's cantilever past the start. */
export interface UpSpan {
  readonly lengthIn: number;
  readonly pli: number;
  readonly points: readonly { readonly atIn: number; readonly lb: number }[];
  readonly overhangIn?: number;
}
export interface UpActions {
  /** Greatest moment that bends the span up, lb-in; 0 when nothing does. */
  readonly moment: number;
  /** The overhang's moment at the support, lb-in. */
  readonly overhangMoment: number;
  readonly shear: number;
  /** Deflection up times EI, lb-in3. */
  readonly deflectionEI: number;
}
/** Statics of the span. The overhang's relief is not taken: the span is worked out as if it were not there. */
export function upActions(s: UpSpan): UpActions {
  const L = s.lengthIn, pts = s.points.map((p) => ({ x: Math.min(L, Math.max(0, p.atIn)), p: p.lb }));
  const r0 = (s.pli * L) / 2 + pts.reduce((t, q) => t + (q.p * (L - q.x)) / L, 0);
  const total = s.pli * L + pts.reduce((t, q) => t + q.p, 0);
  const at = (x: number) => r0 * x - (s.pli * x * x) / 2 - pts.reduce((t, q) => t + (x > q.x ? q.p * (x - q.x) : 0), 0);
  // Moment peaks at a point load or where the shear passes zero between two.
  const stops = [0, ...pts.map((q) => q.x), L].sort((a, b) => a - b), xs = [...stops];
  if (s.pli) for (let i = 0; i + 1 < stops.length; i++) {
    const [a = 0, b = 0] = [stops[i], stops[i + 1]], x = (r0 - pts.reduce((t, q) => t + (q.x <= a + 1e-9 ? q.p : 0), 0)) / s.pli;
    if (x > a && x < b) xs.push(x);
  }
  // Conjugate beam by Simpson's rule.
  const n = 400, dx = L / n;
  let area = 0, first = 0;
  const weigh = (i: number) => (i === 0 || i === n ? 1 : i % 2 ? 4 : 2);
  for (let i = 0; i <= n; i++) { const m = at(i * dx); area += (weigh(i) * m * dx) / 3; first += (weigh(i) * m * i * dx * dx) / 3; }
  const slope = area - first / L;
  let best = 0, theta = slope, y = 0;
  for (let i = 0; i < n; i++) { const mid = at((i + 0.5) * dx); y += theta * dx - (mid * dx * dx) / 2; theta -= mid * dx; best = Math.max(best, y); }
  const oh = s.overhangIn ?? 0;
  return { moment: Math.max(0, ...xs.map(at)), overhangMoment: Math.max(0, (s.pli * oh * oh) / 2), shear: Math.max(Math.abs(r0), Math.abs(total - r0), Math.abs(s.pli * oh)), deflectionEI: best };
}

export interface UpSection { /** One ply. */ readonly thicknessIn: number; readonly depthIn: number; readonly plies: number }
export interface UpValues {
  /** Reference design values, psi. Each is asked for only by the check that uses it. */
  readonly fb?: number | undefined; readonly fv?: number | undefined; readonly ft?: number | undefined; readonly e?: number | undefined; readonly emin?: number | undefined;
  readonly cd: number;
  /** Size factor on Fb, and on Ft; repetitive use; flat use; and every other factor (wet service, temperature, incising) as one number. */
  readonly cf?: number | undefined; readonly cft?: number | undefined; readonly cr?: number | undefined; readonly cfu?: number | undefined; readonly other?: number | undefined;
}
export interface UpCheck { readonly what: "bending_up" | "overhang" | "shear" | "deflection_up" | "tension" | "tension_and_bending" | "plate_bending" | "plate_shear" | "plies" | "section" | "held_down" | "stands" | "soil" | "sliding"; readonly label: string; readonly demand: number; readonly capacity: number | null; readonly unit: "psi" | "psf" | "in" | "lb" | "ratio"; readonly ratio: number | null; readonly basis: string; /** What is missing, when it could not be made. */ readonly why?: string }
export const made = (what: UpCheck["what"], label: string, demand: number, capacity: number, unit: UpCheck["unit"], basis: string): UpCheck => ({ what, label, demand, capacity, unit, ratio: demand / capacity, basis });
export const missing = (what: UpCheck["what"], label: string, basis: string, why: string): UpCheck => ({ what, label, demand: 0, capacity: null, unit: "ratio", ratio: null, basis, why });

/** CL with the bottom edge in compression (3.3.3), one ply's breadth; null past a slenderness of 50. `braceIn` 0: held along its whole length. */
export function upStability(sec: UpSection, braceIn: number, spanIn: number, emin: number, fbStar: number): number | null {
  if (braceIn <= 0 || sec.depthIn <= sec.thicknessIn) return 1;
  const le = effectiveLength(braceIn, sec.depthIn, braceIn >= spanIn - 1e-6 ? "uniform" : "other"), rb = Math.sqrt((le * sec.depthIn) / sec.thicknessIn ** 2);
  return rb > 50 ? null : beamStabilityFactor((1.2 * emin) / rb ** 2, fbStar);
}

/** Bending up, shear and deflection of a member on edge. `limit` 240 means L/240. */
export function upBending(a: UpActions, spanIn: number, sec: UpSection, v: UpValues, braceIn: number | undefined, limit: number | undefined): UpCheck[] {
  const b = sec.thicknessIn * sec.plies, d = sec.depthIn, sx = (b * d * d) / 6, other = v.other ?? 1, out: UpCheck[] = [];
  const bend = "NDS 2018 3.3, bottom edge in compression";
  if (v.fb === undefined) out.push(missing("bending_up", "Bending up", bend, "state Fb"));
  else if (braceIn === undefined) out.push(missing("bending_up", "Bending up", bend, "state how the bottom edge is braced: sheathing on top does not hold it"));
  else if (braceIn > 0 && d > sec.thicknessIn && v.emin === undefined) out.push(missing("bending_up", "Bending up", bend, "state Emin"));
  else {
    const star = v.fb * v.cd * (v.cf ?? 1) * (v.cr ?? 1) * other, cl = upStability(sec, Math.min(braceIn, spanIn), spanIn, (v.emin ?? 0) * other, star);
    if (cl === null) out.push(missing("bending_up", "Bending up", bend, "the bottom edge is too slender (over 50, NDS 3.3.3.7): brace it closer"));
    else {
      out.push(made("bending_up", "Bending up", a.moment / sx, star * cl, "psi", `${bend}, CL ${cl.toFixed(2)}`));
      // The tail is short and its bottom edge is free: braced only at the support.
      if (a.overhangMoment > 0) out.push(made("overhang", "Bending up of the overhang", a.overhangMoment / sx, star * cl, "psi", bend));
    }
  }
  out.push(v.fv === undefined ? missing("shear", "Shear", "NDS 2018 3.4", "state Fv") : made("shear", "Shear", (1.5 * a.shear) / (b * d), v.fv * v.cd * other, "psi", "NDS 2018 3.4, at the support"));
  if (limit !== undefined) out.push(v.e === undefined ? missing("deflection_up", "Deflection up", "NDS 2018 3.5", "state E") : made("deflection_up", "Deflection up", a.deflectionEI / (v.e * other * ((b * d ** 3) / 12)), spanIn / limit, "in", `NDS 2018 3.5, against L/${limit} as stated`));
  return out;
}

/** A stud or post pulled along its grain, with bending from wind on its face where stated (3.8, 3.9.1). `holeIn` is taken off its depth. */
export function upTension(lb: number, lengthIn: number, sec: UpSection, v: UpValues, facePli: number, holeIn = 0): UpCheck[] {
  const b = sec.thicknessIn * sec.plies, d = sec.depthIn, net = b * (d - holeIn), other = v.other ?? 1, how = "NDS 2018 3.8.1";
  if (v.ft === undefined) return [missing("tension", "Tension along the grain", how, "state Ft")];
  if (net <= 0) return [missing("tension", "Tension along the grain", how, "the stated hole leaves no section")];
  const ft = lb / net, ftA = v.ft * v.cd * (v.cft ?? 1) * other, out = [made("tension", "Tension along the grain", ft, ftA, "psi", how)];
  if (facePli > 0) {
    const bend = "NDS 2018 3.9.1";
    if (v.fb === undefined) return [...out, missing("tension_and_bending", "Tension with bending", bend, "state Fb")];
    const fb = (facePli * lengthIn ** 2) / 8 / ((b * d * d) / 6), star = v.fb * v.cd * (v.cf ?? 1) * (v.cr ?? 1) * other;
    // Eq. 3.9-1; 3.9-2 (net compression on the edge) with CL = 1: sheathing holds both edges of a wall stud, and is asked for.
    out.push(made("tension_and_bending", "Tension with bending", Math.max(ft / ftA + fb / star, (fb - ft) / star), 1, "ratio", bend));
  }
  return out;
}

/** A top plate bent flat by a pull midway between two studs, one simple span: the worst place it can land. */
export function upPlate(lb: number, studSpacingIn: number, sec: UpSection, v: UpValues): UpCheck[] {
  // Plies lie flat, one on another, and are not taken as acting together.
  const area = sec.depthIn * sec.thicknessIn * sec.plies, s = (sec.plies * sec.depthIn * sec.thicknessIn ** 2) / 6, other = v.other ?? 1;
  return [
    v.fb === undefined ? missing("plate_bending", "Plate bent between studs", "NDS 2018 3.3, flatwise", "state Fb") : made("plate_bending", "Plate bent between studs", (lb * studSpacingIn) / 4 / s, v.fb * v.cd * (v.cf ?? 1) * (v.cfu ?? 1) * other, "psi", "NDS 2018 3.3, flatwise, plies apart"),
    v.fv === undefined ? missing("plate_shear", "Plate shear", "NDS 2018 3.4", "state Fv") : made("plate_shear", "Plate shear", (1.5 * lb) / area, v.fv * v.cd * other, "psi", "NDS 2018 3.4, the pull beside a stud"),
  ];
}

/** What the fasteners between plies carry when the pull is on one ply only: every other ply's share crosses to it. */
export const upPlies = (lb: number, plies: number, capacityLb: number | undefined): UpCheck =>
  capacityLb === undefined ? missing("plies", "Between plies", "statics", "state what the fasteners between its plies carry: a tie on one face holds one ply")
    : made("plies", "Between plies", (lb * (plies - 1)) / plies, capacityLb, "lb", "statics: a tie on one ply, equal plies");
