// SPDX-License-Identifier: Apache-2.0
import type { z } from "zod";
import { defineCalc, type CalcOutput } from "@permitzip/bim-pack/runtime";
import type { CalcIssue, CalcValue } from "../aci-concrete";
import {
  checkMasonryLintel, checkMasonryShearWall, checkMasonryWall, masonryLintelSchema, masonryShearWallSchema, masonryWallSchema,
  type MasonryLintelInput, type MasonryResult, type MasonryShearWallInput, type MasonryWallInput,
} from "./masonry-strength";

export const MASONRY_NOT_CHECKED = "Not checked: movement joints, veneer and its ties, a precast lintel's own strength, the ends of its bars in the foundation, unreinforced masonry, allowable stress design, second-order effects in plane, anchor bolts, diaphragm and foundation connections, and construction tolerances.";

/** Any of the three checks as calc output: strength and serviceability first, detailing after. */
function output(r: MasonryResult | { readonly refused: string }): CalcOutput<MasonryResult | null> {
  const cite = (clause: string): CalcValue["cite"] => [{ source: "design_criteria", code: "TMS 402", edition: "2016", clause: clause.replace(/^TMS 402-16 /, ""), detail: "", text: clause }];
  if ("refused" in r) return { values: [{ key: "status", label: "Status", value: "not covered", unit: null, cite: [] }], steps: [], issues: [{ severity: "error", message: r.refused, cite: [] }], detail: null };
  const values: CalcValue[] = [
    { key: "status", label: "Status", value: r.passes ? "passes" : r.checks.some((c) => c.status === "over") ? "fails" : "incomplete", unit: null, cite: [] },
    { key: "worst", label: "Largest ratio", value: r.worst === null ? "none" : Math.round(r.worst * 1000) / 1000, unit: r.worst === null ? null : "1", cite: [] },
  ];
  const round = (n: number, unit: string) => { const k = ["in", "in2", "1"].includes(unit) ? 10_000 : 1; return Math.round(n * k) / k; };
  for (const c of r.checks) {
    if (c.demand !== null) values.push({ key: `${c.key}_demand`, label: `${c.label}, demand`, value: round(c.demand, c.unit), unit: c.unit, cite: [] });
    if (c.capacity !== null) values.push({ key: `${c.key}_capacity`, label: `${c.label}, ${c.group === "strength" ? "design strength" : "limit"}`, value: round(c.capacity, c.unit), unit: c.unit, cite: cite(c.clause) });
  }
  return {
    values,
    steps: r.checks.map((c) => ({ label: c.group === "detailing" ? `Detailing: ${c.label}` : c.label, detail: `${c.ratio === null ? c.status === "over" ? "fails" : "not checked" : c.ratio.toFixed(3)}. ${c.how}`, cite: cite(c.clause) })),
    issues: [
      { severity: "info", message: MASONRY_NOT_CHECKED, cite: [] },
      ...r.checks.flatMap((c): CalcIssue[] => (c.status === "ok" ? [] : [{ severity: c.status === "over" ? "error" : "warning", message: c.status === "over" ? `${c.label} is not met.` : `${c.label} is not checked. ${c.how}`, cite: cite(c.clause) }])),
    ],
    detail: r,
  };
}

const unit = { nominalThicknessIn: 8 as const, faceShellIn: 1.25, webIn: 1, source: "SAMPLE: unit data sheet", status: "unverified" as const };
const material = { fmPsi: 2000, fyPsi: 60_000, ruptureFrPsi: 84, source: "SAMPLE: stated by the engineer" };
const words = { combination: "SAMPLE: 0.9D + 1.0W", loadSource: "SAMPLE: stated by the engineer" };

const WALL_EXAMPLE: MasonryWallInput = {
  unit, material, grout: "partial", bar: 5, spacingIn: 32, lapIn: 24, heightFt: 16, axialPlf: 700, eccentricityIn: 1, wallPsf: 45, transversePsf: 25, ductilityAxialPlf: 1100,
  service: { axialPlf: 700, wallPsf: 50, transversePsf: 15 }, ends: "pinned", ...words,
};
const SHEAR_EXAMPLE: MasonryShearWallInput = {
  unit, material, grout: "partial", lengthIn: 120, heightFt: 10, bars: [4, 28, 60, 92, 116].map((atIn) => ({ atIn, size: 5 })), horizontal: { size: 5, count: 2, spacingIn: 48 },
  axialLb: 9000, shearLb: 9000, momentLbFt: 90_000, ductilityAxialLb: 10_000, type: "ordinary", frictionMu: 0.7, ...words,
};
const LINTEL_EXAMPLE: MasonryLintelInput = {
  unit, material, clearSpanIn: 72, depthIn: 15.625, barDepthIn: 12.5, bar: 5, count: 1, bearingIn: 7.625, uniformPlf: 900, lateralSupportIn: 72, service: { uniformPlf: 620, spanOver: 600 }, ...words,
};

const about = "Strength design of reinforced concrete masonry. The engineer states units, strengths, bars and factored loads with their sources. Detailing limits are listed apart from strength.";
const calc = <S extends z.ZodType>(id: string, title: string, summary: string, input: S, example: z.input<S>, run: (i: z.output<S>) => MasonryResult | { readonly refused: string }) =>
  defineCalc({ id, version: "1.0.0", domain: "struct", title, summary: `${summary} ${about}`, codeFamily: null, needsModel: false, input, example, run: (i) => output(run(i)) });

export const MASONRY_WALL_CALC = calc("struct.masonry_wall", "Reinforced masonry wall out of plane (TMS 402-16)", "One foot of a wall pinned top and bottom: axial load with slenderness, bending with the axial load acting on the deflected shape, shear, most reinforcement and service deflection.", masonryWallSchema, WALL_EXAMPLE, checkMasonryWall);
export const MASONRY_SHEAR_WALL_CALC = calc("struct.masonry_shear_wall", "Reinforced masonry shear wall (TMS 402-16)", "One rectangular segment loaded along its length: bending with axial load over every bar, shear, sliding at the base, most reinforcement, and the prescriptive bars of the wall type declared.", masonryShearWallSchema, SHEAR_EXAMPLE, checkMasonryShearWall);
export const MASONRY_LINTEL_CALC = calc("struct.masonry_lintel", "Reinforced masonry lintel (TMS 402-16)", "A grouted lintel on simple supports: bending, shear without stirrups, bearing, least and most reinforcement, deflection, bearing length and lateral support. No arching is assumed.", masonryLintelSchema, LINTEL_EXAMPLE, checkMasonryLintel);
