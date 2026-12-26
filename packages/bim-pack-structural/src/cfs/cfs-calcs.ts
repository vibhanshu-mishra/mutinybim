// SPDX-License-Identifier: Apache-2.0
import { defineCalc, type CalcOutput } from "@permitzip/bim-pack/runtime";
import type { z } from "zod";
import type { CalcIssue, CalcValue } from "../aci-concrete";
import { cfsMemberSchema, cfsSelectSchema, checkCfsMember, selectCfsSection, type CfsCandidate, type CfsMemberInput, type CfsMemberResult, type CfsSelectInput } from "./cfs-member";

/** The two cold-formed steel calculations: check a member, and rank a stated list of sections. */

const cite = (clause: string): CalcValue["cite"] => {
  if (clause === "-") return [];
  const s240 = clause.startsWith("S240");
  return [{ source: "design_criteria", code: s240 ? "AISI S240" : "AISI S100", edition: s240 ? "2015" : "2016", clause: clause.replace(/^S240-15 /, ""), detail: "", text: s240 ? clause : `AISI S100-16 (reaffirmed 2020) with S2-20, ${clause}` }];
};

export const CFS_REVIEW =
  "A design aid, not a finding of compliance. It checks one simply supported lipped C-section to AISI S100-16 (reaffirmed 2020) with Supplement 2 by the Effective Width Method. Compare the loads, material, bracing and results with the project's own calculations before relying on them.";
export const CFS_NOT_CHECKED =
  "Not checked: weak-axis bending, torsion from load off the shear center, cantilevers and continuous spans, axial load off the centroid, strength gained from cold work, bridging and its anchorage, sheathing-braced design, track in bending, fire, corrosion, seismic design to AISI S400, and connections.";

const NOT_CHECKED_ISSUES: CalcIssue[] = [CFS_REVIEW, CFS_NOT_CHECKED].map((message) => ({ severity: "info", message, cite: [] }));

export function runCfsMember(input: z.output<typeof cfsMemberSchema>): CalcOutput<CfsMemberResult | null> {
  const r = checkCfsMember(input);
  if ("refused" in r) {
    return {
      values: [{ key: "passes", label: "Every check made is within its limit", value: false, unit: null, cite: [] }, { key: "status", label: "Status", value: "not checked", unit: null, cite: [] }],
      steps: [], issues: [...NOT_CHECKED_ISSUES, { severity: "error", message: r.refused, cite: [] }], detail: null,
    };
  }
  const values: CalcValue[] = [
    { key: "passes", label: "Every check that applies is made and within its limit", value: r.passes, unit: null, cite: [] },
    { key: "status", label: "Status", value: r.passes ? "passes" : r.checks.some((c) => c.status === "over") ? "fails" : "incomplete", unit: null, cite: [] },
    { key: "worst", label: "Largest ratio", value: r.worst === null ? "none" : Math.round(r.worst * 1000) / 1000, unit: r.worst === null ? null : "1", cite: [] },
  ];
  for (const c of r.checks) {
    const digits = c.unit === "in" || c.unit === "1" ? 1000 : 1;
    const round = (v: number) => Math.round(v * digits) / digits;
    if (c.demand !== null) values.push({ key: `${c.key}_demand`, label: `${c.label}, demand`, value: round(c.demand), unit: c.unit, cite: [] });
    if (c.capacity !== null) values.push({ key: `${c.key}_capacity`, label: `${c.label}, ${c.unit === "in" ? "limit" : c.unit === "1" ? "limit" : "available strength"}`, value: round(c.capacity), unit: c.unit, cite: cite(c.clause) });
  }
  return {
    values,
    steps: r.checks.map((c) => ({ label: c.label, detail: `${c.ratio === null ? "not checked" : c.ratio.toFixed(3)}. ${c.how}`, cite: cite(c.clause) })),
    issues: [
      ...NOT_CHECKED_ISSUES,
      ...(r.shape.basis.lip === "convention" ? [{ severity: "info" as const, message: "The lip and bend radius are the trade's usual ones for this designation. Compare them with the supplier's.", cite: [] }] : []),
      ...r.checks.flatMap((c): CalcIssue[] => (c.status === "over" ? [{ severity: "error", message: `${c.label} is at ${(c.ratio ?? 0).toFixed(2)}.`, cite: cite(c.clause) }] : c.status === "ok" ? [] : [{ severity: "warning", message: `${c.label} is not checked. ${c.how}`, cite: cite(c.clause) }])),
    ],
    detail: r,
  };
}

const MEMBER_EXAMPLE: CfsMemberInput = {
  designation: "600S162-54", fyKsi: 50, fuKsi: 65, materialSource: "SAMPLE: ASTM A1003 Grade 50",
  method: "ASD", lengthFt: 12, lyIn: 48, ltIn: 48, bracingSource: "SAMPLE: bridging at 48 in",
  axialLb: 1000, uniformPlf: 24, combination: "SAMPLE: D + 0.6W", loadSource: "SAMPLE: 1,000 lb dead, 30 psf wind at 16 in",
  service: { uniformPlf: 16.8, spanOver: 240, source: "SAMPLE: 0.42 of the wind load" },
  end: { kind: "track", thicknessIn: 0.0566, fuKsi: 65 },
};

export const CFS_MEMBER_CALC = defineCalc({
  id: "struct.cfs_member", version: "1.0.0", domain: "struct", title: "Cold-formed steel member (AISI S100-16)",
  summary: "One lipped C-section stud, joist, rafter or header as a simply supported member: compression or tension, strong-axis bending, shear, their combinations, the web at its ends and deflection. Local, distortional and global buckling are each worked out, with or without web punchouts. ASD or LRFD. The engineer states the loads, material and bracing with their sources.",
  codeFamily: null, needsModel: false, input: cfsMemberSchema, example: MEMBER_EXAMPLE, run: (input) => runCfsMember(input),
});

const { designation: _designation, ...SELECT_MEMBER } = MEMBER_EXAMPLE;
const SELECT_EXAMPLE: CfsSelectInput = {
  member: SELECT_MEMBER,
  candidates: [{ designation: "600S162-33", fyKsi: 33 }, { designation: "600S162-43", fyKsi: 33 }, { designation: "600S162-54" }, { designation: "362S162-54" }],
};

export const CFS_SELECT_CALC = defineCalc({
  id: "struct.cfs_select", version: "1.0.0", domain: "struct", title: "Choose a cold-formed steel section (AISI S100-16)",
  summary: "Checks a stated list of lipped C-sections with struct.cfs_member and lists them lightest first, each with its governing check or the reason it was rejected. It proposes. It never changes the model or treats an unverified product as available.",
  codeFamily: null, needsModel: false, input: cfsSelectSchema, example: SELECT_EXAMPLE,
  run: (input): CalcOutput<readonly CfsCandidate[]> => {
    const rows = selectCfsSection(input);
    const best = rows[0]?.verdict === "fits" ? rows[0] : null;
    return {
      values: [
        { key: "lightest", label: "Lightest section that fits", value: best?.designation ?? "none", unit: null, cite: [] },
        { key: "fits", label: "Sections that fit", value: rows.filter((r) => r.verdict === "fits").length, unit: "1", cite: [] },
      ],
      steps: rows.map((r) => ({ label: r.designation, detail: `${r.verdict}${r.worst === null ? "" : `, ${r.worst.toFixed(3)} (${r.governs})`}. ${r.reason}`, cite: [] })),
      issues: [...NOT_CHECKED_ISSUES, ...(best ? [] : [{ severity: "error" as const, message: "No stated section fits.", cite: [] }])],
      detail: rows,
    };
  },
});
