// SPDX-License-Identifier: Apache-2.0
import { z } from "zod";
import type { CalcCitation, CalcIssueRow, CalcValueRow } from "./calc-inputs";
import { printableCalcText } from "./calc-words";

/**
 * What the connection calcs agree on: one status vocabulary, and an optional
 * record of where the demand came from. A calc can only check the numbers it is
 * given, so the record is how a service load typed as a strength demand can be
 * caught, and how a result can be traced back to its combination.
 */

export const CALC_STATUSES = ["PASS", "FAIL", "INCOMPLETE", "OUTSIDE LIMITS"] as const;
export type CalcStatus = (typeof CALC_STATUSES)[number];

/** A failure outranks a broken limit, which outranks a check that was not made. */
export function calcStatus(of: { readonly failed: boolean; readonly incomplete: boolean }): Exclude<CalcStatus, "OUTSIDE LIMITS">;
export function calcStatus(of: { readonly failed: boolean; readonly outsideLimits: boolean; readonly incomplete: boolean }): CalcStatus;
export function calcStatus(of: { readonly failed: boolean; readonly outsideLimits?: boolean; readonly incomplete: boolean }): CalcStatus {
  if (of.failed) return "FAIL";
  if (of.outsideLimits) return "OUTSIDE LIMITS";
  return of.incomplete ? "INCOMPLETE" : "PASS";
}

const line = z.string().trim().min(1).max(200);

/** Spread into a calc's input object. Flat, so a sheet block can hold them. */
export const demandRecordShape = {
  /** The design basis the demand was combined for. Must match the calc's. */
  demand_basis: z.enum(["lrfd", "asd"]).optional(),
  /** The load combination: "1.2D + 1.6L", "D + L". */
  demand_combination: line.optional(),
  /** Where the force came from: an analysis run, a calc, a drawing. */
  demand_source: line.optional(),
  /** The model element the demand belongs to. */
  demand_element_id: line.optional(),
};

export const DEMAND_RECORD_KEYS = ["demand_basis", "demand_combination", "demand_source", "demand_element_id"] as const;

export interface DemandRecordInput {
  readonly demand_basis?: "lrfd" | "asd" | undefined;
  readonly demand_combination?: string | undefined;
  readonly demand_source?: string | undefined;
  readonly demand_element_id?: string | undefined;
}

/** For a schema's `superRefine`: the record is whole or absent, and matches the calc's basis. */
export function refineDemandRecord(i: DemandRecordInput, calcBasis: "lrfd" | "asd", ctx: z.RefinementCtx): void {
  if (DEMAND_RECORD_KEYS.every((key) => i[key] === undefined)) return;
  for (const key of ["demand_basis", "demand_combination", "demand_source"] as const) {
    if (i[key] === undefined) ctx.addIssue({ code: "custom", path: [key], message: "Give demand_basis, demand_combination and demand_source together." });
  }
  if (i.demand_basis !== undefined && i.demand_basis !== calcBasis) {
    ctx.addIssue({
      code: "custom",
      path: ["demand_basis"],
      message: `This check is ${calcBasis.toUpperCase()} but the demand is ${i.demand_basis.toUpperCase()}. Give a demand combined for ${calcBasis.toUpperCase()}.`,
    });
  }
}

/** The output row and note for the record, or for its absence. */
export function demandRecordOutput(i: DemandRecordInput): { readonly values: CalcValueRow[]; readonly issues: CalcIssueRow[] } {
  if (i.demand_basis === undefined) {
    return {
      values: [],
      issues: [{ severity: "info", message: "Demand basis and load combination not stated: check that the force entered is a factored (LRFD) or allowable-stress (ASD) demand, as this check expects.", cite: [] }],
    };
  }
  const element = i.demand_element_id === undefined ? "" : `, element ${i.demand_element_id}`;
  const cite: CalcCitation = { source: "design_criteria", code: "Given with the inputs", edition: null, clause: "demand record", detail: i.demand_combination, text: `Demand record, as given (source: ${i.demand_source})` };
  return {
    values: [{ key: "demand", label: "Demand record", value: `${i.demand_basis.toUpperCase()}, ${i.demand_combination}, from ${i.demand_source}${element}`, unit: null, cite: [cite] }],
    issues: [],
  };
}

/** The record as a block's table; nothing when it was not given. */
export function demandRecordSections(i: DemandRecordInput): Array<{ readonly title: string; readonly headers: readonly string[]; readonly rows: ReadonlyArray<readonly string[]> }> {
  if (i.demand_basis === undefined) return [];
  const cell = (v: string) => printableCalcText(v).replace(/\|/g, "/").replace(/\s+/g, " ");
  const rows = [["Basis", i.demand_basis.toUpperCase()], ["Load combination", cell(i.demand_combination ?? "")], ["Source", cell(i.demand_source ?? "")]];
  if (i.demand_element_id !== undefined) rows.push(["Model element", cell(i.demand_element_id)]);
  return [{ title: "Demand record", headers: ["Item", "Value"], rows }];
}
