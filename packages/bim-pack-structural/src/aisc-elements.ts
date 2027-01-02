// SPDX-License-Identifier: Apache-2.0
/**
 * AISC 360-22 limit states of plates and connected elements (Chapters D, F11
 * and J4): the equations alone. Nominal strengths in kip and in.
 */

export const STEEL_E_KSI = 29000;

/** Eq. D2-1 / J4-1 (φ 0.90). */
export const tensileYieldNominalKip = (fyKsi: number, ag: number): number => fyKsi * ag;
/** Eq. D2-2 / J4-2 (φ 0.75). */
export const tensileRuptureNominalKip = (fuKsi: number, ae: number): number => fuKsi * ae;
/** Eq. J4-3 (φ 1.00). */
export const shearYieldNominalKip = (fyKsi: number, agv: number): number => 0.6 * fyKsi * agv;
/** Eq. J4-4 (φ 0.75). */
export const shearRuptureNominalKip = (fuKsi: number, anv: number): number => 0.6 * fuKsi * anv;

/**
 * Block shear, Eq. J4-5 (φ 0.75). `ubs` is 1.0 where tension is uniform on its
 * face, 0.5 where it is not (a coped beam end with two lines of bolts). The
 * caller chooses: nothing here can see the stress.
 */
export function blockShear(s: { readonly fyKsi: number; readonly fuKsi: number; readonly agv: number; readonly anv: number; readonly ant: number; readonly ubs: number }): { readonly rupturePathKip: number; readonly yieldPathKip: number; readonly nominalKip: number } {
  const rupturePathKip = 0.6 * s.fuKsi * s.anv + s.ubs * s.fuKsi * s.ant;
  const yieldPathKip = 0.6 * s.fyKsi * s.agv + s.ubs * s.fuKsi * s.ant;
  return { rupturePathKip, yieldPathKip, nominalKip: Math.min(rupturePathKip, yieldPathKip) };
}

export interface BoltBlock {
  /** Bolts along the force, and lines of them across it. */
  readonly rows: number;
  readonly lines: number;
  readonly pitch: number;
  /** Between lines; unused for one line. */
  readonly gage?: number;
  /** End distance along the force, to the edge the block tears from. */
  readonly endDist: number;
  /** Side distance across the force. */
  readonly edgeDist: number;
  /** Hole width for net area: the hole plus 1/16 in. */
  readonly holeEff: number;
  readonly t: number;
  /** "L": one shear plane and the tension face out to one side edge. "U": two shear planes, and the weaker of the middle piece or the two sides in tension. */
  readonly pattern: "L" | "U";
  readonly plies?: number;
}

/**
 * Block shear areas of a rectangular bolt pattern, any number of lines. Staggered
 * holes are not covered. A U on one line has no tension face, so Ant is 0. `fits`
 * is false when holes overlap each other or an edge: do not use those areas.
 */
export function boltBlockShearAreas(b: BoltBlock): { readonly agv: number; readonly anv: number; readonly ant: number; readonly fits: boolean } {
  if (b.lines >= 2 && b.gage === undefined) throw new RangeError("Two or more lines of bolts need the gage between them.");
  const plies = b.plies ?? 1;
  const planes = b.pattern === "U" ? 2 : 1;
  const lgv = (b.rows - 1) * b.pitch + b.endDist;
  const lnv = lgv - (b.rows - 0.5) * b.holeEff;
  const gage = b.gage ?? 0;
  let lnt: number;
  if (b.pattern === "L") lnt = b.edgeDist + (b.lines - 1) * gage - (b.lines - 0.5) * b.holeEff;
  else lnt = b.lines < 2 ? 0 : Math.min((b.lines - 1) * (gage - b.holeEff), 2 * (b.edgeDist - 0.5 * b.holeEff));
  return { agv: plies * planes * lgv * b.t, anv: plies * planes * lnv * b.t, ant: plies * lnt * b.t, fits: lnv > 0 && lnt >= 0 };
}

/** Whitmore width: the gage the load enters over, spread at 30° each side along the connection. */
export const whitmoreWidthIn = (gageSpan: number, length: number): number => gageSpan + 2 * length * Math.tan(Math.PI / 6);

/** Table D3.1 Case 2: U = 1 − x̄/l. */
export const shearLagCase2 = (xBar: number, l: number): number => 1 - xBar / l;
/** Table D3.1 Case 4, longitudinal welds of length l spaced w apart: U = 3l²/(3l² + w²) · (1 − x̄/l). */
export const shearLagCase4 = (xBar: number, l: number, w: number): number => ((3 * l * l) / (3 * l * l + w * w)) * (1 - xBar / l);

/** Plate bent about its strong axis, Eq. F11-1: Mn = min(Fy Z, 1.5 Fy S), kip-in. Lateral-torsional buckling is not in here. */
export const plateFlexuralYieldNominalKipIn = (fyKsi: number, t: number, depth: number): number =>
  Math.min(fyKsi * ((t * depth * depth) / 4), 1.5 * fyKsi * ((t * depth * depth) / 6));

/** Net plastic modulus of a plate bent in its plane with a line of `holes` equal holes at `pitch`, centred. */
export function netPlasticModulus(t: number, depth: number, holes: number, pitch: number, holeEff: number): number {
  let deducted = 0;
  for (let k = 0; k < holes; k++) {
    const y = (k - (holes - 1) / 2) * pitch;
    // A hole on the axis is cut in two by it: each half is centred holeEff/4 out.
    deducted += t * holeEff * Math.max(Math.abs(y), holeEff / 4);
  }
  return (t * depth * depth) / 4 - deducted;
}
/** Flexural rupture of a plate, Manual Part 9: Mn = Fu Znet (φ 0.75), kip-in. */
export const plateFlexuralRuptureNominalKipIn = (fuKsi: number, zNet: number): number => fuKsi * zNet;

/** Critical stress of an element in compression, §J4.4 and §E3: Fy to KL/r 25, then the column curve. */
export function compressionCriticalStressKsi(fyKsi: number, klr: number): number {
  if (klr <= 25) return fyKsi;
  const fe = (Math.PI * Math.PI * STEEL_E_KSI) / (klr * klr);
  return klr <= 4.71 * Math.sqrt(STEEL_E_KSI / fyKsi) ? Math.pow(0.658, fyKsi / fe) * fyKsi : 0.877 * fe;
}
