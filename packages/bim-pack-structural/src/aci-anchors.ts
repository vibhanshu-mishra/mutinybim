// SPDX-License-Identifier: Apache-2.0

/**
 * ACI 318-19 Chapter 17: the equations alone, one
 * home for every calc that anchors to concrete (`struct.pad_footing_assembly`,
 * `struct.wood_anchorage`). Pounds, inches and psi. What each was read in, and
 * how far it was confirmed, is in `pad-assembly-basis.ts` under the method's
 * id. Nominal strengths: the caller applies phi.
 */

/** 17.5.3: ductile steel, and concrete modes with no supplementary reinforcement. */
export const PHI_STEEL_TENSION = 0.75;
export const PHI_STEEL_SHEAR = 0.65;
export const PHI_CONCRETE = 0.7;
/** Steel that isn't a ductile element. */
export const PHI_BRITTLE_TENSION = 0.65;
export const PHI_BRITTLE_SHEAR = 0.6;
/** Post-installed anchors in tension (breakout, pullout, bond), by the category their qualification gives. */
export const PHI_POST_INSTALLED: Readonly<Record<1 | 2 | 3, number>> = { 1: 0.65, 2: 0.55, 3: 0.45 };
/** 17.10.5.4: concrete modes in tension under earthquake loads. */
export const SEISMIC_TENSION = 0.75;
/** The cast-in breakout equations stop here. */
export const HEF_LIMIT_IN = 25;

export interface AnchorConcrete {
  readonly fcPsi: number;
  readonly lambda: number;
  readonly cracked: boolean;
}
/** f'c a cast-in anchor may count on, 17.3.1. */
export const castInFc = (c: Pick<AnchorConcrete, "fcPsi">): number => Math.min(c.fcPsi, 10_000);
const rootFc = (c: AnchorConcrete) => Math.sqrt(castInFc(c));

/** The steel strength a design may count on, 17.6.1.2. */
export const anchorFuta = (fuPsi: number, fyPsi: number): number => Math.min(fuPsi, 1.9 * fyPsi, 125_000);

/** 17.6.2.1.2: near three or more edges closer than 1.5hef, a smaller hef. `spacing` is the group's largest. */
export function effectiveEmbedment(hef: number, edges: readonly number[], spacing: number): number {
  const close = edges.filter((c) => c < 1.5 * hef);
  return close.length >= 3 ? Math.min(hef, Math.max(Math.max(...close) / 1.5, spacing / 3)) : hef;
}

/** Nb = 24 λ √f'c hef^1.5 for cast-in, Eq. 17.6.2.2.1, lb. */
export const breakoutBasicShallow = (c: AnchorConcrete, hef: number): number => 24 * c.lambda * rootFc(c) * hef ** 1.5;
/** Nb = 16 λ √f'c hef^(5/3), Eq. 17.6.2.2.3: permitted for a single cast-in headed anchor with 11 ≤ hef ≤ 25 in. */
export const breakoutBasicDeep = (c: AnchorConcrete, hef: number): number => 16 * c.lambda * rootFc(c) * hef ** (5 / 3);
/** Nb for a group or an anchor whose number is not known: never above the shallow form, which 17.6.2.2.1 always allows. */
export function basicBreakoutTension(c: AnchorConcrete, hef: number): number {
  const nb = breakoutBasicShallow(c, hef);
  return hef >= 11 ? Math.min(nb, breakoutBasicDeep(c, hef)) : nb;
}
/** ψed: 1 at or past `limit` from the edge, else 0.7 + 0.3 c/limit (17.6.2.4, 17.6.5.4, 17.7.2.4). */
export const edgeFactor = (cmin: number, limit: number): number => (cmin < limit ? 0.7 + (0.3 * cmin) / limit : 1);
/** A rectangular group no further apart than 3hef, at the edges given: Ncbg, 17.6.2, concentric. */
export function breakoutTension(c: AnchorConcrete, g: { readonly hef: number; readonly edgesX: readonly [number, number]; readonly edgesY: readonly [number, number]; readonly spreadX: number; readonly spreadY: number; readonly count: number }, o: { readonly kc?: number; readonly cac?: number } = {}): { readonly ncbg: number; readonly anc: number; readonly anco: number; readonly psiEd: number } {
  const span = (e: number) => Math.min(e, 1.5 * g.hef);
  const anco = 9 * g.hef * g.hef;
  const anc = Math.min((span(g.edgesX[0]) + span(g.edgesX[1]) + g.spreadX) * (span(g.edgesY[0]) + span(g.edgesY[1]) + g.spreadY), g.count * anco);
  const cmin = Math.min(...g.edgesX, ...g.edgesY);
  const psiEd = edgeFactor(cmin, 1.5 * g.hef);
  // A post-installed anchor takes the k of its own evaluation report, for the concrete it is in, and its critical edge distance against splitting.
  const basic = o.kc === undefined ? (c.cracked ? 1 : 1.25) * basicBreakoutTension(c, g.hef) : o.kc * c.lambda * rootFc(c) * g.hef ** 1.5;
  const split = c.cracked || o.cac === undefined || cmin >= o.cac ? 1 : Math.max(cmin, 1.5 * g.hef) / o.cac;
  return { ncbg: (anc / anco) * psiEd * Math.min(1, split) * basic, anc, anco, psiEd };
}

/** Npn of one headed anchor, 17.6.3. */
export const pulloutHeaded = (c: AnchorConcrete, abrg: number): number => (c.cracked ? 1 : 1.4) * 8 * abrg * castInFc(c);

/** Np of a hooked bolt, 17.6.3.2.2(b): `hook` is eh, 3 to 4.5 diameters. */
export const pulloutHooked = (c: AnchorConcrete, hook: number, da: number): number => (c.cracked ? 1 : 1.4) * 0.9 * castInFc(c) * hook * da;

/** 17.6.2.3 and 17.7.2.3: a load off the middle by `e`, over 1.5 hef in tension or 1.5 ca1 in shear; over cNa for bond. */
export const eccentricityFactor = (e: number, over: number): number => 1 / (1 + Math.abs(e) / over);

/** Nag of an adhesive group, 17.6.5, before any eccentricity. `tau` is for the concrete the anchors are in. */
export function bondStrength(c: AnchorConcrete, g: { readonly tau: number; readonly tauUncracked: number; readonly da: number; readonly hef: number; readonly edgesX: readonly [number, number]; readonly edgesY: readonly [number, number]; readonly spreadX: number; readonly spreadY: number; readonly count: number; readonly cac: number }): { readonly nag: number; readonly nba: number; readonly cna: number } {
  const cna = 10 * g.da * Math.sqrt(g.tauUncracked / 1100);
  const span = (e: number) => Math.min(e, cna);
  const anao = (2 * cna) ** 2;
  const ana = Math.min((span(g.edgesX[0]) + span(g.edgesX[1]) + g.spreadX) * (span(g.edgesY[0]) + span(g.edgesY[1]) + g.spreadY), g.count * anao);
  const cmin = Math.min(...g.edgesX, ...g.edgesY);
  const edge = edgeFactor(cmin, cna);
  const split = c.cracked || cmin >= g.cac ? 1 : Math.min(1, Math.max(cmin, cna) / g.cac);
  const nba = c.lambda * g.tau * Math.PI * g.da * g.hef;
  return { nag: (ana / anao) * edge * split * nba, nba, cna };
}

/** Nsb of one headed anchor before any corner or group factor, 17.6.4.1. It applies where hef > 2.5 ca1. */
export const sideFaceBasic = (c: AnchorConcrete, ca1: number, abrg: number): number => 160 * ca1 * Math.sqrt(abrg) * c.lambda * rootFc(c);
/** 17.6.4.1.1: near a corner. */
export const sideFaceCorner = (ca1: number, ca2: number): number => (ca2 < 3 * ca1 ? (1 + Math.min(Math.max(ca2 / ca1, 1), 3)) / 4 : 1);

/** Nsbg = (1 + s / 6ca1) Nsb for headed anchors along an edge closer together than 6ca1, 17.6.4.2. */
export const sideFaceGroupFactor = (sOuter: number, ca1: number): number => 1 + sOuter / (6 * ca1);

/** Vsa = 0.6 Ase futa of one anchor, Eq. 17.7.1.2b (cast-in headed and hooked). A grout pad takes 0.8 of it, which is the caller's. */
export const anchorSteelShear = (aseIn2: number, futa: number): number => 0.6 * aseIn2 * futa;

/** 17.7.2.1.2: ca1 in a member too narrow and thin for it. `far` is the farther side edge, `s` the spacing across. */
export const narrowMemberCa1 = (ca1: number, far: number, ha: number, s: number): number =>
  far < 1.5 * ca1 && ha < 1.5 * ca1 ? Math.min(ca1, Math.max(far / 1.5, ha / 1.5, s / 3)) : ca1;
/** ψh, 17.7.2.6. */
export const thinMemberFactor = (ha: number, ca1: number): number => (ha < 1.5 * ca1 ? Math.sqrt((1.5 * ca1) / ha) : 1);
/** Vb of one cast-in anchor, Eq. 17.7.2.2.1a and b, lb. */
export function breakoutBasicShear(c: AnchorConcrete, a: { readonly ca1: number; readonly da: number; readonly le: number }): number {
  const bearing = 7 * (a.le / a.da) ** 0.2 * Math.sqrt(a.da) * c.lambda * rootFc(c) * a.ca1 ** 1.5;
  return Math.min(bearing, 9 * c.lambda * rootFc(c) * a.ca1 ** 1.5);
}

/** Vcbg toward an edge ca1 away, 17.7.2. `ca2` are the edges to each side and `sPerp` the anchors' spread between them. `parallel`: 17.7.2.1(c), a load along that edge. */
export function breakoutShear(c: AnchorConcrete, g: { readonly ca1: number; readonly ca2: readonly [number, number]; readonly sPerp: number; readonly count: number; readonly ha: number; readonly da: number; readonly hef: number; readonly parallel?: boolean; readonly bearingLength?: number }): { readonly vcbg: number; readonly c1: number; readonly avc: number; readonly avco: number; readonly psiEd: number; readonly psiH: number; readonly vb: number } {
  const near = Math.min(...g.ca2);
  const far = Math.max(...g.ca2);
  // 17.7.2.1.2: a narrow, thin member.
  const c1 = narrowMemberCa1(g.ca1, far, g.ha, g.sPerp);
  const avco = 4.5 * c1 * c1;
  const avc = Math.min((Math.min(1.5 * c1, near) + Math.min(1.5 * c1, far) + g.sPerp) * Math.min(1.5 * c1, g.ha), g.count * avco);
  const psiEd = g.parallel ? 1 : edgeFactor(near, 1.5 * c1);
  const psiH = thinMemberFactor(g.ha, c1);
  const le = Math.min(g.bearingLength ?? g.hef, 8 * g.da);
  const vb = breakoutBasicShear(c, { ca1: c1, da: g.da, le });
  return { vcbg: (g.parallel ? 2 : 1) * (avc / avco) * psiEd * (c.cracked ? 1 : 1.4) * psiH * vb, c1, avc, avco, psiEd, psiH, vb };
}

/** kcp, 17.7.3. */
export const pryoutFactor = (hef: number): number => (hef >= 2.5 ? 2 : 1);

/** 17.8: the use of a tension ratio and a shear ratio acting together. */
export const anchorInteraction = (t: number, v: number): number => (t <= 0.2 ? Math.max(t, v) : v <= 0.2 ? t : Math.max(t, v, (t + v) / 1.2));
