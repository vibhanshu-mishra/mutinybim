// SPDX-License-Identifier: Apache-2.0
/**
 * The order a structural drawing set is read in, as sheet numbers and titles.
 * Sheets already list by number, so the convention lives in the numbers:
 *
 *   S-0xx  general notes, then the overall 3D view of the structure
 *   S-1xx  plans, ten numbers to a level: foundation S-100, next level S-110, and so on up past the roof
 *   S-2xx  frame elevations
 *   S-3xx  foundations (footings, piers, grade beams) and concrete
 *   S-4xx  masonry (CMU), then cold-formed steel
 *   S-5xx  steel: columns and base plates, connections, then framing sections from the lowest level up
 *   S-6xx  wood
 */

export const STRUCTURAL_SHEET_MATERIALS = ["concrete", "cmu", "cfs", "steel", "wood"] as const;
export type StructuralSheetMaterial = (typeof STRUCTURAL_SHEET_MATERIALS)[number];

export type StructuralSheetKind = "general_notes" | "overall_3d" | "plan" | "elevations" | "details";

export interface StructuralSheetPlanEntry {
  readonly number: string;
  readonly name: string;
  readonly kind: StructuralSheetKind;
  /** Plans: the level shown. */
  readonly levelId?: string;
}

export interface StructuralSheetSetInput {
  /** The levels that carry structure, in any order. The lowest is the foundation level. */
  readonly levels: readonly { readonly id: string; readonly name: string; readonly elevationMm: number }[];
  /** Which detail series the building needs. */
  readonly materials: readonly StructuralSheetMaterial[];
  /** How many general notes sheets (notes, symbols, legends, loads, loading and deflection diagrams). */
  readonly generalNotesSheets?: number;
}

/** The most of each that keeps every series inside its hundred numbers. */
export const STRUCTURAL_SHEET_LIMITS = { generalNotesSheets: 9, levelsByTens: 10, framedLevels: 70 } as const;

const sheetNumber = (series: number, index: number): string => `S-${String(series + index).padStart(3, "0")}`;

export function planStructuralSheetSet(input: StructuralSheetSetInput): readonly StructuralSheetPlanEntry[] {
  const notes = input.generalNotesSheets ?? 1;
  if (!Number.isInteger(notes) || notes < 1 || notes > STRUCTURAL_SHEET_LIMITS.generalNotesSheets) throw new Error(`Give 1 to ${STRUCTURAL_SHEET_LIMITS.generalNotesSheets} general notes sheets.`);
  const levels = [...input.levels].sort((a, b) => a.elevationMm - b.elevationMm || a.name.localeCompare(b.name));
  if (levels.length === 0) throw new Error("A structural sheet set needs at least one level with structure on it.");
  const [foundation, ...framed] = levels;
  if (framed.length > STRUCTURAL_SHEET_LIMITS.framedLevels) throw new Error(`${levels.length} levels don't fit in the S-1xx and S-5xx numbers. Plan the set in parts.`);
  const has = (material: StructuralSheetMaterial) => input.materials.includes(material);

  const sheets: StructuralSheetPlanEntry[] = [];
  const add = (number: string, name: string, kind: StructuralSheetKind, levelId?: string) => sheets.push({ number, name, kind, ...(levelId !== undefined ? { levelId } : {}) });

  for (let i = 0; i < notes; i++) add(sheetNumber(1, i), "GENERAL NOTES", "general_notes");
  add(sheetNumber(1, notes), "OVERALL 3D VIEW", "overall_3d");

  // Ten numbers to a level while they fit before the S-2xx elevations; a taller building numbers its plans one after another.
  const step = levels.length <= STRUCTURAL_SHEET_LIMITS.levelsByTens ? 10 : 1;
  levels.forEach((level, i) => add(sheetNumber(100, i * step), level === foundation ? "FOUNDATION PLAN" : `${level.name.trim().toUpperCase()} FRAMING PLAN`, "plan", level.id));

  add("S-201", "FRAME ELEVATIONS", "elevations");

  add("S-301", "TYPICAL FOUNDATION DETAILS", "details");
  add("S-302", "FOUNDATION DETAILS AND SCHEDULES", "details");
  if (has("concrete")) {
    add("S-341", "TYPICAL CONCRETE JOIST AND BEAM DETAILS", "details");
    add("S-351", "CONCRETE BEAM SCHEDULE", "details");
  }

  if (has("cmu")) add("S-401", "TYPICAL CMU DETAILS AND SCHEDULES", "details");
  if (has("cfs")) add("S-421", "TYPICAL COLD-FORMED STEEL DETAILS", "details");

  if (has("steel")) {
    // Bottom of the column upward: base plate, typical connections, then each framed level.
    add("S-501", "STEEL COLUMN DETAILS AND BASE PLATE SCHEDULE", "details");
    add("S-502", "TYPICAL CONNECTION DETAILS", "details");
    framed.forEach((level, i) => add(sheetNumber(521, i), `${level.name.trim().toUpperCase()} FRAMING SECTIONS AND DETAILS`, "details"));
  }

  if (has("wood")) add("S-601", "TYPICAL WOOD FRAMING DETAILS", "details");
  return sheets;
}
