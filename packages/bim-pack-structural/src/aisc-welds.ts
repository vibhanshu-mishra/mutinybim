// SPDX-License-Identifier: Apache-2.0
/** AISC 360-22 Section J2, fillet welds: the equations alone. kip, in and ksi. */

/** Effective throat of an equal-leg fillet, as a share of its leg. */
export const FILLET_THROAT = 0.707;

/** 1 + 0.50 sin^1.5 θ of Eq. J2-5, from the sine of the angle between the force and the weld's own axis (never negative). */
export const filletDirectionalFactor = (sinTheta: number): number => 1 + 0.5 * Math.pow(sinTheta, 1.5);
/** Fnw = 0.60 FEXX (1 + 0.50 sin^1.5 θ). The increase does not apply to every joint: the caller decides. */
export const filletStressKsi = (fexxKsi: number, thetaDeg = 0): number =>
  0.6 * fexxKsi * filletDirectionalFactor(Math.abs(Math.sin((thetaDeg * Math.PI) / 180)));

/** Rn of a fillet of leg w over a total length, Eq. J2-4. End-loaded reduction (§J2.2b) is the caller's. */
export const filletNominalKip = (fexxKsi: number, w: number, length: number, thetaDeg = 0): number =>
  filletStressKsi(fexxKsi, thetaDeg) * (FILLET_THROAT * w) * length;

/** Table J2.4, sixteenths of an inch, before the cap at the thinner part's thickness. */
export function tableJ24MinWeldSizeSixteenths(tMinIn: number): number {
  if (tMinIn <= 0.25 + 1e-12) return 2;
  if (tMinIn <= 0.5 + 1e-12) return 3;
  if (tMinIn <= 0.75 + 1e-12) return 4;
  return 5;
}

/** §J2.2b: the largest fillet along the edge of a part. */
export const maxEdgeFilletWeldSizeIn = (tMinIn: number): number => (tMinIn < 0.25 - 1e-12 ? tMinIn : tMinIn - 0.0625);
