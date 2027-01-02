// SPDX-License-Identifier: Apache-2.0
/**
 * AISC 360-22 Section J3, the equations alone: one home for bolts. Nominal
 * strengths in kip and in; the caller applies phi or Omega (`available`) and
 * decides whether the case is within its scope.
 */

export type DesignBasis = "lrfd" | "asd";
export const available = (nominal: number, phi: number, omega: number, basis: DesignBasis): number =>
  basis === "lrfd" ? phi * nominal : nominal / omega;

/** Table J3.2, ksi, by F3125 grade and thread condition (N: in the shear plane, X: excluded). */
export const BOLT_GRADE_FNV_KSI = { "A325-N": 54, "A325-X": 68, "A490-N": 68, "A490-X": 84 } as const;
export const BOLT_GRADE_FNT_KSI = { "A325-N": 90, "A325-X": 90, "A490-N": 113, "A490-X": 113 } as const;
export type BoltGrade = keyof typeof BOLT_GRADE_FNV_KSI;

export const boltAreaIn2 = (db: number): number => (Math.PI * db * db) / 4;

/** Rn = Fnv·Ab per shear plane, §J3.7. */
export const boltShearNominalKip = (db: number, fnvKsi: number, planes = 1): number => fnvKsi * boltAreaIn2(db) * planes;
/** Rn = Fnt·Ab, §J3.7. Prying adds to the bolt's demand and is not in here. */
export const boltTensionNominalKip = (db: number, fntKsi: number): number => fntKsi * boltAreaIn2(db);

/**
 * F'nt of a bearing-type bolt also in shear, §J3.8, Eq. J3-3a/b: never above
 * Fnt, never below 0. The shear stress must still pass on its own.
 */
export function tensionStressWithShearKsi(fntKsi: number, fnvKsi: number, frvKsi: number, basis: DesignBasis): number {
  const ratio = basis === "lrfd" ? fntKsi / (0.75 * fnvKsi) : (2 * fntKsi) / fnvKsi;
  return Math.max(0, Math.min(fntKsi, 1.3 * fntKsi - ratio * frvKsi));
}

/** §B4.3b: net area counts a hole 1/16 in wider than it is made. */
export const HOLE_DAMAGE_ALLOWANCE_IN = 1 / 16;

/** Table J3.3 standard hole. */
export const standardHoleDiameterIn = (db: number): number => (db < 1 ? db + 1 / 16 : db + 1 / 8);

/** Table J3.4 minimum edge distance for a standard hole, in. */
export function minEdgeDistanceIn(db: number): number {
  const e = 1e-9;
  if (db <= 0.5 + e) return 0.75;
  if (db <= 0.625 + e) return 0.875;
  if (db <= 0.75 + e) return 1.0;
  if (db <= 0.875 + e) return 1.125;
  if (db <= 1.0 + e) return 1.25;
  if (db <= 1.125 + e) return 1.5;
  if (db <= 1.25 + e) return 1.625;
  return 1.25 * db;
}

/** AISC 360-22 J3.11. For an eccentric group, use the transverse long-slot
 * envelope since each bolt has its own reaction direction. */
export function bearingFactors(deformationConsidered: boolean, longSlot = false) {
  const tearout = longSlot ? 1 : deformationConsidered ? 1.2 : 1.5;
  return { tearout, bearing: 2 * tearout };
}

/** Bearing and tearout at one hole, §J3.11. `lc` is the clear distance in the direction of force. */
export function holeStrengthNominalKip(h: { readonly lc: number; readonly db: number; readonly t: number; readonly fuKsi: number; readonly deformationConsidered?: boolean; readonly longSlot?: boolean }): number {
  const f = bearingFactors(h.deformationConsidered ?? true, h.longSlot ?? false);
  return Math.min(f.tearout * h.lc * h.t * h.fuKsi, f.bearing * h.db * h.t * h.fuKsi);
}

/** Table J3.1 minimum pretension Tb, kip. */
export const BOLT_PRETENSION_TB_KIPS = {
  A325: { 0.625: 19, 0.75: 28, 0.875: 39, 1.0: 51, 1.125: 64, 1.25: 81 },
  A490: { 0.625: 24, 0.75: 35, 0.875: 49, 1.0: 64, 1.125: 80, 1.25: 102 },
} as const;

export const SLIP_DU = 1.13;
/** Slip resistance per bolt, Eq. J3-4. */
export const slipNominalKip = (s: { readonly mu: number; readonly tbKip: number; readonly planes: number; readonly du?: number; readonly hf?: number }): number =>
  s.mu * (s.du ?? SLIP_DU) * (s.hf ?? 1) * s.tbKip * s.planes;

/** ksc, Eq. J3-5a/b: what an applied tension leaves of the slip resistance. `tensionKip` is on all `bolts` together. */
export function slipTensionFactor(t: { readonly tensionKip: number; readonly tbKip: number; readonly bolts: number; readonly basis: DesignBasis; readonly du?: number }): number {
  const used = ((t.basis === "lrfd" ? 1 : 1.5) * Math.max(0, t.tensionKip)) / ((t.du ?? SLIP_DU) * t.tbKip * t.bolts);
  return Math.max(0, 1 - used);
}
