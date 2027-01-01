// SPDX-License-Identifier: Apache-2.0
import { levelElevationOf, type Command, type ModelState } from "@permitzip/bim-kernel";

// P-174 (#600): a water riser stretched up through two floors stays one piece, and every floor it passes draws it.
const FT = 304.8;
const X0 = 1_700_000;
const Y0 = 1_560_000;
const at = (x: number, y: number) => ({ x: X0 + x * FT, y: Y0 + y * FT });
export const RISER_FLOORS_SYSTEM = "sys-p174-riser";
export const RISER_FLOORS_PIPE = "p174-riser-s1";
const GROUP = "group-p174-riser-floors";
const SHEET = "sheet-p174";
const LEVELS = [["L1", "Level 1"], ["L2", "Level 2"], ["ROOF", "Roof"]] as const;

export function showcaseRiserFloorsRuns(model: ModelState): readonly Command[] {
  const l1 = levelElevationOf(model.elements, "L1");
  const roof = levelElevationOf(model.elements, "ROOF");
  return [
    { type: "route_run", idPrefix: "p174-riser", levelId: "L1", domain: "pipe", size: { shape: "pipe", nominalMm: 101.6, material: "copper" },
      system: { id: RISER_FLOORS_SYSTEM, kind: "domestic_cold_water", name: "Water riser (P-174 demo)" }, elevationMm: FT, points: [{ ...at(0, 0), elevationMm: FT }, { ...at(0, 0), elevationMm: 8 * FT }] },
    // Dragging the top end up makes the one piece taller; it isn't cut at the floors it now passes.
    { type: "drag_run", elementId: RISER_FLOORS_PIPE, grip: "end", delta: { x: 0, y: 0, z: roof - l1 + 3 * FT - 8 * FT } },
  ];
}

export function showcaseRiserFloorsSheet(model: ModelState): readonly Command[] {
  const pieces = Object.values(model.elements).filter((e) => (e.kind === "run_segment" || e.kind === "run_fitting") && e.systemId === RISER_FLOORS_SYSTEM);
  if (pieces.length !== 1) throw new Error(`P-174: the riser should be one piece, not ${pieces.length}`);
  return [
    { type: "create_group", groupId: GROUP, name: "P-174 Water riser Through Three Floors", description: "One synthetic standpipe; shown only on P-174.", defaultVisibility: "hide" },
    { type: "assign_elements_to_group", ids: pieces.map((e) => e.id), groupId: GROUP },
    { type: "create_sheet", sheetId: SHEET, number: "P-174", name: "RISER ON EVERY FLOOR IT PASSES", discipline: "plumbing", group: "Plumbing", sortOrder: 674 },
    ...LEVELS.flatMap(([levelId, level], i): Command[] => [
      { type: "create_view", viewId: `view-p174-${levelId}`, name: `Water riser on ${level}`, viewType: "floor_plan", crop: { min: at(-4, -4), max: at(4, 4) },
        props: { level, discipline: "plumbing", scale: 24, showLineCodes: false, groupDisplay: { [GROUP]: "show" } } },
      { type: "place_viewport", viewportId: `vp-p174-${levelId}`, sheetId: SHEET, viewId: `view-p174-${levelId}`, center: { x: 150 + i * 220, y: 330 }, scale: 24 },
    ]),
    { type: "create_text_note", itemId: "note-p174-riser-floors", ownerId: SHEET, at: { x: 45, y: 55 }, width: 480,
      paragraphs: [
        { runs: [{ text: "ONE RISER PIECE, DRAWN ON EVERY FLOOR IT PASSES", bold: true }] },
        { runs: [{ text: "The water riser was drawn inside Level 1 and its top dragged above the roof, so it is stored once, on Level 1. The Level 1, Level 2 and Roof plans each draw it. Nothing was split or moved to another level." }] },
        { runs: [{ text: "Read which elements a plan draws with documents.planVisibility; the riser-floors script does it for three floors." }] },
      ] },
  ];
}
