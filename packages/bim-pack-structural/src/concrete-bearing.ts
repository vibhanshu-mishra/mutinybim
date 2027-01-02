// SPDX-License-Identifier: Apache-2.0
/** Bearing on concrete, AISC 360-22 §J8 and ACI 318-19 §22.8.3: the equation alone. */

export const PHI_BEARING = 0.65;
export const OMEGA_BEARING = 2.31;

/** sqrt(A2/A1), never more than 2. */
export const bearingConfinement = (a1: number, a2: number): number => Math.min(Math.sqrt(a2 / a1), 2.0);
/** Pp = 0.85 f'c A1 √(A2/A1). Any consistent stress and area units. */
export const bearingNominal = (fc: number, a1: number, confinement: number): number => 0.85 * fc * a1 * confinement;
