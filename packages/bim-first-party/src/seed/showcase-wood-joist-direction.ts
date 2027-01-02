// SPDX-License-Identifier: Apache-2.0
import type { Command } from "@permitzip/bim-kernel";
import { WALL_BRACING_CATEGORY, WALL_BRACING_CLASS, WALL_BRACING_SHEET_ID, wallBracingValues } from "@permitzip/bim-pack-structural";
import { FLOOR_FRAMING_IDS } from "./showcase-floor-framing";

/**
 * S-670: S-609's west wall as a braced line whose stated connection to the floor
 * over it says the joists run along the wall. The framing drawn there runs
 * across it, so the panel does not count.
 */
export const JOIST_DIRECTION_IDS = { sheet: "sheet-s670-joist-direction", bracing: "s670-joist-direction", group: "group-s670-joist-direction" } as const;
const ids = JOIST_DIRECTION_IDS;
const SYN = "Synthetic Showcase value";

export function showcaseWoodJoistDirection(): readonly Command[] {
  const r = wallBracingValues({
    basis: { dwelling: { kind: "detached", source: SYN }, wind: { mph: 115, exposure: "B", source: SYN }, seismic: { sdc: "B", source: SYN }, veneer: { kind: "none", source: SYN }, upliftPath: { text: "roof ties at each rafter", source: SYN } },
    stories: [{ level: "L1", supports: "roof", heightFt: 11.5, eaveToRidgeFt: 6, source: SYN }],
    lines: [{ id: "W", direction: "y", walls: [{ wall: FLOOR_FRAMING_IDS.walls[0], method: "WSP", connection: { top: { to: "floor", joists: "parallel", member: "rim_or_band", platesByTable: true }, source: SYN } }], wind: { ft: 4, spacingFt: 16, source: SYN }, gypsumInside: true, blocked: true }],
    constructions: [],
  });
  if ("refused" in r) throw new Error(`S-670: ${r.refused}`);
  return [
    { type: "create_element", elementId: ids.bracing, levelId: "L1", kind: "component", category: WALL_BRACING_CATEGORY, classId: WALL_BRACING_CLASS, placement: { kind: "point", position: { x: 1_460_000, y: 815_000 }, rotationDeg: 0 }, size: { widthMm: 300, depthMm: 300 }, values: Object.fromEntries(Object.entries(r.values).filter(([, v]) => v !== null)) } as Command,
    { type: "create_group", groupId: ids.group, name: "S-670 Joist direction", description: "A synthetic braced line on S-609's wall; shown only on S-670.", defaultVisibility: "hide" },
    { type: "assign_elements_to_group", groupId: ids.group, ids: [ids.bracing] },
    { type: "create_sheet", sheetId: ids.sheet, number: "S-670", name: "JOISTS AGAINST A STATED CONNECTION", discipline: "structure", group: "Structural", sortOrder: 367.999999997 },
    { type: "add_field_block", itemId: "calc-s670", sheetId: ids.sheet, at: { x: 24, y: 24 }, textSize: 1.6, block: { template: "Braced wall lines (IRC 2021 R602.10)", subjectId: ids.bracing, title: "ONE BRACED LINE (SYNTHETIC)", calc: { template: WALL_BRACING_SHEET_ID } } } as Command,
    {
      type: "create_text_note", itemId: "note-s670", ownerId: ids.sheet, at: { x: 420, y: 24 }, width: 260, textSize: 2.1,
      paragraphs: [{ runs: [{ text: "HOW TO READ THIS SHEET", bold: true }] }, ...["1. THE STATED CONNECTION SAYS THE JOISTS RUN ALONG THE WALL. S-609 FRAMES THEM ACROSS IT.", "2. ONLY DIRECTION IS READ FROM THE FRAMING. RIM, BLOCKING AND NAILING ARE AS STATED.", "3. ONE LINE ALONE IS SHOWN, SO THE SCHEDULE ALSO SAYS A STORY NEEDS MORE.", "MADE-UP LOADS AND VALUES. NOT FOR CONSTRUCTION."].map((text) => ({ runs: [{ text }] }))],
    } as Command,
  ];
}
