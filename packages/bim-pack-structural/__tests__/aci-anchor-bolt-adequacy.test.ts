// SPDX-License-Identifier: Apache-2.0
/** Cases `struct.anchor_bolt_aci318` reported adequate that ACI 318-19 Chapter 17 does not. */
import { ACI_ANCHOR_BOLT_EXAMPLE, aciAnchorBolt, aciAnchorBoltInputSchema, type AciAnchorBoltInput } from "../src/aci-anchor-bolt";

const single: AciAnchorBoltInput = { steel_grade: "F1554-36", d_a_in: 0.75, h_ef_in: 8, h_a_in: 24, c_a1_in: 24, c_a2_in: 24, fc_psi: 4000, n_ua_kip: 0, v_ua_kip: 1 };
const solve = (i: AciAnchorBoltInput) => aciAnchorBolt(aciAnchorBoltInputSchema.parse(i));

describe("anchor bolt check does not pass what it has not verified", () => {
  it("checks shear along a near side edge (§17.7.2.1(c))", () => {
    const r = solve({ ...single, c_a2_in: 3, v_ua_kip: 6 });
    // V_b = 9 sqrt(4000) 3^1.5 = 2958 lb, A_Vc = A_Vco; 2 x 0.70 x 2958 = 4141 lb.
    expect(r.phiVCbgParallelKip).toBeCloseTo(4.141, 2);
    expect([r.status, r.shearBreakoutDirection, r.governingShearMode]).toEqual(["FAIL", "parallel", "concrete_breakout_shear"]);
    expect(solve({ ...single, c_a2_in: 12, v_ua_kip: 6 }).status).toBe("PASS");
  });

  it("does not group side-edge prisms further apart than 3 c_a1", () => {
    // c = 4: prisms of 72 and 45 in2 on A_Vco 72, V_b 4554 lb: 2 x 0.7 x (117/72) x 4554 = 10.36 kip as a union;
    // as separate anchors the 1.5 in end governs, 2 x 2 x 0.7 x (45/72) x 4554 = 7.97 kip.
    const r = solve({ ...single, nx: 2, sx_in: 30, c_a2_in: 4, c_a1_neg_in: 1.5, v_ua_kip: 11 });
    expect(r.phiVCbgParallelKip).toBeCloseTo(7.97, 2);
    expect(r.status).toBe("FAIL");
  });

  it("does not group front anchors further apart than 3 c_a1", () => {
    // c = 4, V_b 4554 lb: the 1.5 in end anchor
    // has A_Vc = (1.5 + 6) x 6 = 45 of 72 and psi_ed = 0.775: 2 x 0.70 x 0.625 x 0.775 x 4554 = 3.09 kip.
    const r = solve({ ...single, ny: 2, sy_in: 30, c_a1_in: 4, c_a2_in: 24, c_a2_neg_in: 1.5, v_ua_kip: 4 });
    expect(r.phiVCbgKip).toBeCloseTo(3.09, 2);
    expect(r.status).toBe("FAIL");
  });

  it("accepts a stud's rounded gross area", () => {
    expect(aciAnchorBoltInputSchema.safeParse({ ...single, a_se_n_in2: 0.4418 }).success).toBe(true);
  });

  it("puts eccentric shear on the most stressed anchor's steel", () => {
    const r = solve({ ...single, ny: 2, sy_in: 8, e_vy_in: 4, v_ua_kip: 13 });
    expect(r.shearPeakFactor).toBeCloseTo(2, 6);
    expect(r.phiVSaKip).toBeCloseTo(7.57, 2);
    expect(r.status).toBe("FAIL");
  });

  it("keeps the deep-embedment N_b for single anchors (§17.6.2.2.3)", () => {
    const deep: AciAnchorBoltInput = { ...single, h_ef_in: 20, h_a_in: 30, c_a1_in: 40, c_a2_in: 40 };
    expect(solve(deep).deepEmbedmentEqUsed).toBe(true);
    const group = solve({ ...deep, nx: 2, ny: 2, sx_in: 8, sy_in: 8 });
    expect(group.deepEmbedmentEqUsed).toBe(false);
    expect(group.nBKip).toBeCloseTo((24 * Math.sqrt(4000) * 20 ** 1.5) / 1000, 3);
  });

  it.each([
    ["a missing shear", { v_ua_kip: undefined }],
    ["both demands zero", { v_ua_kip: 0 }],
    ["an edge without cover", { c_a2_neg_in: 1, v_ua_kip: 0.5 }],
    ["an anchor through the far face", { h_a_in: 8.5 }],
    ["a head through the far face", { d_a_in: 2, h_ef_in: 20, h_a_in: 20.75, c_a1_in: 40, c_a2_in: 40 }],
    ["a head without side cover", { d_a_in: 2, c_a2_neg_in: 1.75, v_ua_kip: 0.05 }],
    ["spacing under 4 d_a", { ny: 2, sy_in: 2 }],
    ["eccentric shear on unknown anchors", { ny: 2, sy_in: 8, e_vy_in: 1, n_shear: 1 }],
  ])("reads INCOMPLETE with a reason for %s", (_name, change) => {
    const r = solve({ ...single, ...change });
    expect([r.status, r.passes]).toEqual(["INCOMPLETE", false]);
    expect(r.unverified.length).toBeGreaterThan(0);
  });

  it("takes custom steel as brittle unless ductility is stated", () => {
    const custom: AciAnchorBoltInput = { ...single, steel_grade: undefined, f_uta_ksi: 58, f_ya_ksi: 36 };
    expect([solve(custom).phiSteelTension, solve({ ...custom, ductile: true }).phiSteelTension]).toEqual([0.65, 0.75]);
  });

  it.each<[string, Partial<AciAnchorBoltInput>]>([
    ["a stress area above the gross area", { a_se_n_in2: 2 }],
    ["yield above ultimate", { steel_grade: undefined, f_uta_ksi: 50, f_ya_ksi: 60 }],
    ["a preset strength raised", { f_uta_ksi: 125 }],
    ["A193-B7 above 2.5 in", { steel_grade: "A193-B7", d_a_in: 3, a_se_n_in2: 5 }],
    ["an anchor outside the concrete", { c_a2_in: 0.3 }],
    ["overlapping anchors", { ny: 2, sy_in: 0.1 }],
  ])("refuses %s", (_name, change) => {
    expect(aciAnchorBoltInputSchema.safeParse({ ...single, ...change }).success).toBe(false);
  });

  it("still passes the worked example", () => {
    expect(solve(ACI_ANCHOR_BOLT_EXAMPLE).status).toBe("PASS");
  });
});
