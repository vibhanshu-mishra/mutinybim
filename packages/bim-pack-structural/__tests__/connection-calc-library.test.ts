// SPDX-License-Identifier: Apache-2.0
// The shared connection equations against worked numbers from the AISC Design
// Examples (v15.1 and v16.0), named at each test. Only the example's numbers
// are here. The examples round as they go, so these allow their rounding.
import { describe, expect, it } from "@jest/globals";

import { boltShearNominalKip, boltTensionNominalKip, slipNominalKip, slipTensionFactor, tensionStressWithShearKsi, holeStrengthNominalKip } from "../src/aisc-bolts";
import { blockShear, boltBlockShearAreas, compressionCriticalStressKsi, netPlasticModulus, plateFlexuralRuptureNominalKipIn, plateFlexuralYieldNominalKipIn, shearLagCase4, whitmoreWidthIn } from "../src/aisc-elements";
import { noPryingThicknessIn, pryingMinThicknessIn, pryingStrength } from "../src/aisc-prying";
import { filletNominalKip, filletStressKsi } from "../src/aisc-welds";
import { basicBreakoutTension, breakoutBasicDeep, breakoutBasicShallow } from "../src/aci-anchors";
import { bearingConfinement, bearingNominal } from "../src/concrete-bearing";

describe("bolts (J3)", () => {
  it("reduces tension for shear (Example J.3, v16.0)", () => {
    // 3/4 in. Group 120 bolt, threads in the plane, 8 kip LRFD / 5.33 kip ASD shear.
    const lrfd = tensionStressWithShearKsi(90, 54, 8 / 0.442, "lrfd");
    const asd = tensionStressWithShearKsi(90, 54, 5.33 / 0.442, "asd");
    expect(lrfd).toBeCloseTo(76.8, 0);
    expect(asd).toBeCloseTo(76.7, 0);
    expect(0.75 * boltTensionNominalKip(0.75, lrfd)).toBeCloseTo(25.5, 0);
    expect(boltTensionNominalKip(0.75, asd) / 2).toBeCloseTo(17.0, 0);
  });

  it("never gives more than Fnt, or less than 0", () => {
    expect(tensionStressWithShearKsi(90, 54, 0, "lrfd")).toBe(90);
    expect(tensionStressWithShearKsi(90, 54, 200, "lrfd")).toBe(0);
  });

  it("gives slip resistance and its loss to tension (Examples J.4A and J.5, v16.0)", () => {
    expect(slipNominalKip({ mu: 0.3, tbKip: 28, planes: 2 })).toBeCloseTo(19.0, 1);
    expect(slipNominalKip({ mu: 0.3, tbKip: 28, planes: 1 })).toBeCloseTo(9.49, 2);
    expect(slipTensionFactor({ tensionKip: 72, tbKip: 28, bolts: 8, basis: "lrfd" })).toBeCloseTo(0.716, 3);
    expect(slipTensionFactor({ tensionKip: 48, tbKip: 28, bolts: 8, basis: "asd" })).toBeCloseTo(0.716, 3);
    expect(slipTensionFactor({ tensionKip: 1000, tbKip: 28, bolts: 8, basis: "lrfd" })).toBe(0);
  });

  it("takes the lesser of tearout and bearing", () => {
    expect(holeStrengthNominalKip({ lc: 0.5, db: 0.75, t: 0.5, fuKsi: 65 })).toBeCloseTo(1.2 * 0.5 * 0.5 * 65, 9);
    expect(holeStrengthNominalKip({ lc: 5, db: 0.75, t: 0.5, fuKsi: 65 })).toBeCloseTo(2.4 * 0.75 * 0.5 * 65, 9);
    expect(boltShearNominalKip(0.75, 54, 2)).toBeCloseTo(2 * 54 * 0.4418, 2);
  });
});

describe("plates and members (D, J4)", () => {
  // Example II.A-19B (v15.1): 3/4 in. plate, five bolts by two at 3 in., 1-1/8 in. holes.
  const plate = { holeEff: 1.1875, t: 0.75, pitch: 3, gage: 3 };
  const strength = (a: { agv: number; anv: number; ant: number }, ubs: number) => blockShear({ fyKsi: 50, fuKsi: 65, ubs, ...a }).nominalKip;

  it("tears two lines of bolts in an L under shear, Ubs 0.5", () => {
    const a = boltBlockShearAreas({ ...plate, rows: 5, lines: 2, endDist: 1.25, edgeDist: 1.75, pattern: "L" });
    expect(a.agv).toBeCloseTo(9.94, 2);
    expect(a.anv).toBeCloseTo(5.93, 2);
    expect(a.ant).toBeCloseTo(2.23, 2);
    expect(strength(a, 0.5)).toBeCloseTo(304, 0);
  });

  it("tears the same plate in an L and in a U under axial load", () => {
    const l = boltBlockShearAreas({ ...plate, rows: 2, lines: 5, endDist: 1.75, edgeDist: 1.25, pattern: "L" });
    expect(strength(l, 1)).toBeCloseTo(472, 0);
    const u = boltBlockShearAreas({ ...plate, rows: 2, lines: 5, endDist: 1.75, edgeDist: Infinity, pattern: "U" });
    expect(u.anv).toBeCloseTo(4.46, 1);
    expect(u.ant).toBeCloseTo(5.44, 2);
    expect(Math.abs(strength(u, 1) - 528)).toBeLessThan(1); // the example rounds its areas first
  });

  it("gives Whitmore width and Case 4 shear lag (Example II.D-1, v15.1)", () => {
    expect(whitmoreWidthIn(3, 4)).toBeCloseTo(7.62, 2);
    expect(shearLagCase4(0.86, 4, 3)).toBeCloseTo(0.661, 3);
  });

  it("gives a bolted tee stem's flexural rupture (Manual Eq. 9-4, Design Examples v15.1 Part K)", () => {
    const z = netPlasticModulus(0.34, 11.5, 4, 3, 0.875);
    expect(z).toBeCloseTo(7.67, 2);
    expect(plateFlexuralRuptureNominalKipIn(65, z)).toBeCloseTo(499, 0);
  });

  it("caps a plate's plastic moment at 1.5 My (F11-1) and starts buckling above KL/r 25", () => {
    expect(plateFlexuralYieldNominalKipIn(50, 0.5, 10)).toBeCloseTo((50 * 0.5 * 100) / 4, 9);
    expect(compressionCriticalStressKsi(50, 25)).toBe(50);
    expect(compressionCriticalStressKsi(50, 60)).toBeLessThan(50);
  });
});

describe("bad input", () => {
  const block = { rows: 2, pitch: 3, endDist: 1.5, edgeDist: 1.5, holeEff: 0.875, t: 0.5 };

  it("gives a one-line U no tension face, needs the gage, and says when holes do not fit", () => {
    expect(boltBlockShearAreas({ ...block, lines: 1, pattern: "U" })).toMatchObject({ ant: 0, fits: true });
    expect(() => boltBlockShearAreas({ ...block, lines: 2, pattern: "U" })).toThrow(RangeError);
    expect(boltBlockShearAreas({ ...block, lines: 2, gage: 0.5, pattern: "U" }).fits).toBe(false);
    expect(boltBlockShearAreas({ ...block, lines: 1, edgeDist: 0.2, pattern: "L" }).fits).toBe(false);
  });

  it("refuses a fitting that cannot exist, and never lets compression add slip resistance", () => {
    const tee = { b: 1.82, a: 2.04, db: 0.75, dHole: 0.8125, p: 4, fuKsi: 65, boltAvailableKip: 29.8, basis: "lrfd" as const };
    for (const bad of [{ t: -0.3 }, { t: 0 }, { t: 0.5, a: -3 }, { t: Number.NaN }]) expect(() => pryingStrength(Object.assign({ ...tee, t: 0.5 }, bad))).toThrow(RangeError);
    expect(slipTensionFactor({ tensionKip: -72, tbKip: 28, bolts: 8, basis: "lrfd" })).toBe(1);
  });
});

describe("welds (J2)", () => {
  it("gives 1.392 kip/in per sixteenth for E70 (Example II.D-1, v15.1)", () => {
    expect(0.75 * filletNominalKip(70, 0.25, 1)).toBeCloseTo(4 * 1.392, 1);
    expect(filletStressKsi(70, 90)).toBeCloseTo(1.5 * filletStressKsi(70), 9);
  });
});

describe("prying (Manual Part 9, 15th Edition)", () => {
  // Example II.D-1 (v15.1): WT6x25 hanger, four 3/4 in. bolts.
  const tee = { b: 1.82, a: 2.04, db: 0.75, dHole: 0.8125, p: 4, fuKsi: 65, boltAvailableKip: 29.8, basis: "lrfd" as const };

  it("finds the thinnest flange, and the one with no prying", () => {
    expect(pryingMinThicknessIn({ ...tee, requiredKip: 20.1 })).toBeCloseTo(0.527, 2);
    expect(noPryingThicknessIn(20.1, tee.b, tee.db, tee.p, 65, "lrfd")).toBeCloseTo(0.706, 2);
  });

  it("agrees with itself: the thinnest flange carries exactly the load", () => {
    const t = pryingMinThicknessIn({ ...tee, requiredKip: 20.1 })!;
    expect(pryingStrength({ ...tee, t }).availableKip).toBeCloseTo(20.1, 6);
    expect(pryingStrength({ ...tee, t: 0.64 }).availableKip).toBeGreaterThan(20.1);
    expect(pryingStrength({ ...tee, t: 2 }).q).toBe(1);
  });

  it("says no thickness helps a bolt that is short, and refuses a bolt on the stem", () => {
    expect(pryingMinThicknessIn({ ...tee, requiredKip: 30 })).toBeNull();
    expect(() => pryingStrength({ ...tee, b: 0.3, t: 0.5 })).toThrow(RangeError);
  });
});

describe("concrete", () => {
  it("never lets the deeper breakout form raise a group above Eq. 17.6.2.2.1", () => {
    const c = { fcPsi: 4000, lambda: 1, cracked: true };
    for (const hef of [10, 11, 11.2, 12, 25]) expect(basicBreakoutTension(c, hef)).toBeLessThanOrEqual(breakoutBasicShallow(c, hef));
    expect(breakoutBasicDeep(c, 20)).toBeGreaterThan(breakoutBasicShallow(c, 20));
  });

  it("caps confinement at 2", () => {
    expect(bearingConfinement(100, 900)).toBe(2);
    expect(bearingNominal(4, 100, 1)).toBeCloseTo(340, 9);
  });
});
