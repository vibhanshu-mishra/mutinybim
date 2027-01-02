// SPDX-License-Identifier: Apache-2.0
/**
 * Prying on a tee flange or angle leg with its bolts in tension: the Fu-based
 * method of the AISC Manual Part 9, read in the 15th Edition (Eq. 9-17 to
 * 9-28). Not checked against the 16th. For a load delivered symmetrically:
 * a tee, or a pair of back-to-back angles. Per bolt, kip and in.
 */
import type { DesignBasis } from "./aisc-bolts";

export interface PryingGeometry {
  /** Bolt centre to the face of the tee stem, or to the centre of the angle leg. */
  readonly b: number;
  /** Bolt centre to the edge of the fitting. */
  readonly a: number;
  readonly db: number;
  /** Hole width along the fitting. */
  readonly dHole: number;
  /** Length of fitting that serves one bolt: at most the bolt spacing. */
  readonly p: number;
  readonly t: number;
  readonly fuKsi: number;
  /** Available tension per bolt (already φrn or rn/Ω), with any shear taken out. */
  readonly boltAvailableKip: number;
  readonly basis: DesignBasis;
}

export interface PryingResult {
  readonly bPrime: number;
  readonly aPrime: number;
  readonly rho: number;
  readonly delta: number;
  /** Thickness at which the bolt develops its strength with no prying. */
  readonly tc: number;
  readonly alphaPrime: number;
  readonly q: number;
  /** Tc = Bc·Q: what one bolt can take from the applied load. */
  readonly availableKip: number;
}

// φ = 0.90, Ω = 1.67.
const factor = (basis: DesignBasis): number => (basis === "lrfd" ? 4 / 0.9 : 4 * 1.67);

function positive(values: Record<string, number>): void {
  for (const [name, v] of Object.entries(values)) if (!(v > 0) || !Number.isFinite(v)) throw new RangeError(`Prying needs ${name} to be a positive number.`);
}

function shape(g: Pick<PryingGeometry, "a" | "b" | "db" | "dHole" | "p" | "fuKsi" | "boltAvailableKip">) {
  positive({ a: g.a, b: g.b, db: g.db, dHole: g.dHole, p: g.p, fuKsi: g.fuKsi, boltAvailableKip: g.boltAvailableKip });
  const bPrime = g.b - g.db / 2;
  const aPrime = Math.min(g.a, 1.25 * g.b) + g.db / 2;
  const delta = 1 - g.dHole / g.p;
  if (!(bPrime > 0) || !(delta > 0)) throw new RangeError("Prying needs the bolt clear of the stem (b > db/2) and a tributary length wider than the hole.");
  return { bPrime, aPrime, rho: bPrime / aPrime, delta };
}

/** Available tension per bolt in a fitting of known thickness, Eq. 9-26 to 9-28. */
export function pryingStrength(g: PryingGeometry): PryingResult {
  positive({ t: g.t });
  const { bPrime, aPrime, rho, delta } = shape(g);
  const tc = Math.sqrt((factor(g.basis) * g.boltAvailableKip * bPrime) / (g.p * g.fuKsi));
  const alphaPrime = (1 / (delta * (1 + rho))) * ((tc / g.t) ** 2 - 1);
  const share = (g.t / tc) ** 2;
  const q = alphaPrime < 0 ? 1 : share * (1 + delta * Math.min(alphaPrime, 1));
  return { bPrime, aPrime, rho, delta, tc, alphaPrime, q, availableKip: g.boltAvailableKip * q };
}

/** tmin for a required tension per bolt, Eq. 9-19. null where no thickness helps: the bolt itself is short. */
export function pryingMinThicknessIn(g: Omit<PryingGeometry, "t"> & { readonly requiredKip: number }): number | null {
  const { bPrime, rho, delta } = shape(g);
  if (!Number.isFinite(g.requiredKip)) throw new RangeError("Prying needs a finite required tension.");
  if (g.requiredKip > g.boltAvailableKip) return null;
  if (g.requiredKip <= 0) return 0;
  const beta = (1 / rho) * (g.boltAvailableKip / g.requiredKip - 1);
  const alpha = beta >= 1 ? 1 : Math.min(1, beta / (delta * (1 - beta)));
  return Math.sqrt((factor(g.basis) * g.requiredKip * bPrime) / (g.p * g.fuKsi * (1 + delta * alpha)));
}

/** Thickness at which prying need not be considered, Eq. 9-17. */
export const noPryingThicknessIn = (requiredKip: number, b: number, db: number, p: number, fuKsi: number, basis: DesignBasis): number =>
  Math.sqrt((factor(basis) * requiredKip * (b - db / 2)) / (p * fuKsi));
