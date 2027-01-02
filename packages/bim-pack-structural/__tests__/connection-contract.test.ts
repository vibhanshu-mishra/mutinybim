import { aciAnchorBoltInputSchema, runAciAnchorBolt } from "../src/aci-anchor-bolt";
import { calcStatus } from "../src/calc-contract";
import { eccentricBoltGroupInputSchema } from "../src/eccentric-bolt-group";
import { eccentricWeldGroupInputSchema, runEccentricWeldGroup } from "../src/eccentric-weld-group";
import { eccentricWeldGroupSheetOptions, eccentricWeldGroupSheetSpec } from "../src/eccentric-weld-group-sheet";
import { runSteelShearTab, steelShearTabInputSchema } from "../src/steel-shear-tab";
import { runSteelTensionGusset, steelTensionGussetInputSchema } from "../src/steel-tension-gusset";
import { steelTensionGussetSheetOptions, steelTensionGussetSheetSpec } from "../src/steel-tension-gusset-sheet";

const record = { demand_basis: "lrfd", demand_combination: "1.2D + 1.6L", demand_source: "Synthetic frame analysis, run 3", demand_element_id: "bm-1" } as const;

const weld = { shape: "single_vertical", l_in: 12, weld_size_sixteenths: 5, electrode: "E70XX", pu_kips: 10, eccentricity_x_in: 6, base_metal: { t_min_in: 0.5, fu_ksi: 65, fy_ksi: 50 } } as const;
const gusset = { connection_type: "welded", tu_kip: 100, ag_in2: 5.36, t_brace_in: 0.375, x_bar_in: 0.947, fy_brace_ksi: 50, fu_brace_ksi: 65, t_gusset_in: 0.5, fy_gusset_ksi: 50, fu_gusset_ksi: 65, weld_size_in: 0.3125, fexx_ksi: 70, weld_length_in: 8, n_weld_lines: 4, weld_width_in: 4, weld_sides: 2 } as const;
const value = (out: { values: ReadonlyArray<{ key: string; value: unknown }> }, key: string) => out.values.find((v) => v.key === key)?.value;

describe("connection calc contract: status", () => {
  it("ranks a failure over a broken limit over a check not made", () => {
    expect(calcStatus({ failed: true, outsideLimits: true, incomplete: true })).toBe("FAIL");
    expect(calcStatus({ failed: false, outsideLimits: true, incomplete: true })).toBe("OUTSIDE LIMITS");
    expect(calcStatus({ failed: false, incomplete: true })).toBe("INCOMPLETE");
    expect(calcStatus({ failed: false, incomplete: false })).toBe("PASS");
  });

  it("a gusset with compression left out is INCOMPLETE, and 0 says tension only", () => {
    const run = (extra: object) => runSteelTensionGusset(steelTensionGussetInputSchema.parse({ ...gusset, ...extra })).detail;
    expect(run({})).toMatchObject({ passes: true, status: "INCOMPLETE" });
    expect(run({ pu_comp_kip: 0 })).toMatchObject({ passes: true, status: "PASS" });
    expect(run({ tu_kip: 900 })).toMatchObject({ passes: false, status: "FAIL" });
  });

  it("a zero demand never passes", () => {
    expect(runEccentricWeldGroup(eccentricWeldGroupInputSchema.parse(weld)).detail.status).toBe("pass");
    expect(runEccentricWeldGroup(eccentricWeldGroupInputSchema.parse({ ...weld, pu_kips: 0 })).detail.status).toBe("incomplete");
    const tab = { shear_kip: 0, bolt_count: 3, bolt_diameter_in: 0.75, bolt_fnv_ksi: { value: 54, source: "Synthetic" }, bolt_spacing_in: 3, edge_vertical_in: 1.5, edge_horizontal_in: 1.5, beam_edge_horizontal_in: 1.5, eccentricity_in: 3, plate_thickness_in: 0.375, plate_length_in: 9, plate_fy_ksi: { value: 36, source: "Synthetic" }, plate_fu_ksi: { value: 58, source: "Synthetic" }, weld_size_in: 0.25, weld_fexx_ksi: { value: 70, source: "Synthetic" }, beam_web_thickness_in: 0.355, beam_fu_ksi: { value: 65, source: "Synthetic" } };
    expect(runSteelShearTab(steelShearTabInputSchema.parse(tab)).detail.status).toBe("INCOMPLETE");
    expect(runSteelShearTab(steelShearTabInputSchema.parse({ ...tab, shear_kip: 10 })).detail.status).toBe("PASS");
    const anchor = { steel_grade: "F1554-36", d_a_in: 0.75, h_ef_in: 8, h_a_in: 24, c_a1_in: 24, c_a2_in: 24, fc_psi: 4000, n_ua_kip: 0, v_ua_kip: 0 };
    expect(runAciAnchorBolt(aciAnchorBoltInputSchema.parse(anchor)).detail.status).toBe("INCOMPLETE");
  });
});

describe("connection calc contract: demand record", () => {
  it("is refused when its basis is not the check's, or when it is partial", () => {
    expect(eccentricWeldGroupInputSchema.safeParse({ ...weld, ...record, design_method: "ASD" }).error?.issues[0]?.message).toMatch(/This check is ASD but the demand is LRFD/);
    expect(steelTensionGussetInputSchema.safeParse({ ...gusset, ...record, demand_basis: "asd" }).success).toBe(false);
    expect(eccentricWeldGroupInputSchema.safeParse({ ...weld, demand_combination: "D + L" }).success).toBe(false);
    const bolts = { grid: { rows: 4, cols: 1, pitch_in: 3 }, bolt_diameter_in: 0.75, bolt_grade: "A325-N", eccentricity_x_in: 6, pu_kips: 10 };
    expect(eccentricBoltGroupInputSchema.safeParse({ ...bolts, ...record }).success).toBe(true);
    expect(eccentricBoltGroupInputSchema.safeParse({ ...bolts, ...record, demand_basis: "asd" }).success).toBe(false);
  });

  it("is reported in the result, and its absence is said", () => {
    const stated = runSteelTensionGusset(steelTensionGussetInputSchema.parse({ ...gusset, ...record }));
    expect(value(stated, "demand")).toBe("LRFD, 1.2D + 1.6L, from Synthetic frame analysis, run 3, element bm-1");
    const silent = runSteelTensionGusset(steelTensionGussetInputSchema.parse(gusset));
    expect(value(silent, "demand")).toBeUndefined();
    expect(silent.issues.some((i) => i.message.startsWith("Demand basis and load combination not stated"))).toBe(true);
  });

  it("survives a sheet block's flat options and prints", () => {
    const tensionOptions = steelTensionGussetSheetOptions(steelTensionGussetInputSchema.parse({ ...gusset, ...record }));
    const tensionSheet = steelTensionGussetSheetSpec({ options: tensionOptions } as never);
    const weldOptions = eccentricWeldGroupSheetOptions({ ...weld, ...record } as never);
    if ("refused" in weldOptions) throw new Error(weldOptions.refused);
    const weldSheet = eccentricWeldGroupSheetSpec({ options: weldOptions.options } as never);
    for (const sheet of [tensionSheet, weldSheet]) {
      if ("refused" in sheet) throw new Error(sheet.refused);
      expect(sheet.sections?.[0]?.title).toBe("Demand record");
    }
  });
});

describe("connection calc contract: review findings", () => {
  it("warns when the gusset's compression is left out, and not when it is 0", () => {
    const issues = (extra: object) => runSteelTensionGusset(steelTensionGussetInputSchema.parse({ ...gusset, ...extra })).issues.filter((i) => i.message.includes("pu_comp_kip"));
    expect(issues({})).toMatchObject([{ severity: "warning" }]);
    expect(issues({ pu_comp_kip: 0 })).toMatchObject([{ severity: "info" }]);
  });

  it("takes a one-letter combination", () => {
    expect(steelTensionGussetInputSchema.safeParse({ ...gusset, ...record, demand_combination: "D" }).success).toBe(true);
  });
});
