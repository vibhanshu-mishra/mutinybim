// SPDX-License-Identifier: Apache-2.0
import type { Command, Vec2 } from "@permitzip/bim-kernel";
import { CFS_FLOOR_CATEGORY, CFS_FLOOR_CLASS, cfsDeckValues, type CfsFloorSettingsInput } from "@permitzip/bim-pack-structural";

/**
 * S-553: one steel floor on 27 bearing walls. Synthetic, far outside the campus, in its own group shown only on S-553.
 */

const IN = 25.4;
const ROOMS = 26;
const at = (xIn: number, yIn: number): Vec2 => ({ x: 1_180_000 + xIn * IN, y: 1_060_000 + yIn * IN });

export const MANY_WALLS_GROUP = "group-s553-many-walls";
export const MANY_WALLS_SHEET = "sheet-s553";
export const MANY_WALLS_SET = "s553-set";
export const MANY_WALLS = Array.from({ length: ROOMS + 1 }, (_, i) => `s553-w${i + 1}`);

export function showcaseManyWalls(): readonly Command[] {
  const input: CfsFloorSettingsInput = { kind: "floor", hostId: "s553-deck", layout: { joist: "800S162-54", rim: "800T200-54", spacingMm: 16 * IN, directionDeg: 0, supports: [...MANY_WALLS] } };
  const out = cfsDeckValues(input);
  if ("refused" in out) throw new Error(out.refused);
  return [
    ...MANY_WALLS.map((elementId, i): Command => {
      const x = i * 96 + (i === 0 ? 2.75 : i === ROOMS ? -2.75 : 0);
      return { type: "create_element", elementId, levelId: "L1", kind: "wall", placement: { kind: "line", start: at(x, 0), end: at(x, 144) }, size: { heightMm: (144 - 8.75) * IN, thicknessMm: 5.5 * IN }, values: { mark: `P${i + 1}` } } as Command;
    }),
    { type: "create_element", elementId: "s553-deck", levelId: "L2", kind: "slab", placement: { kind: "area", outline: [at(0, 0), at(ROOMS * 96, 0), at(ROOMS * 96, 144), at(0, 144)] }, size: { thicknessMm: 0.75 * IN }, values: { mark: "S553 DECK" } } as Command,
    {
      type: "create_element", elementId: MANY_WALLS_SET, levelId: "L2", kind: "component", category: CFS_FLOOR_CATEGORY, classId: CFS_FLOOR_CLASS, placement: { kind: "point", position: at(ROOMS * 48, 72), rotationDeg: 0 },
      size: { widthMm: 300, depthMm: 300 }, values: Object.fromEntries(Object.entries(out.values).filter(([, v]) => v !== null)),
    } as Command,
    { type: "create_group", groupId: MANY_WALLS_GROUP, name: "S-553 Floor on 27 walls", description: "One steel floor on 27 bearing walls, shown only on S-553.", defaultVisibility: "hide" },
    { type: "assign_elements_to_group", ids: [...MANY_WALLS, "s553-deck", MANY_WALLS_SET], groupId: MANY_WALLS_GROUP },
    { type: "create_view", viewId: "view-s553-plan", name: "One floor on 27 walls", viewType: "floor_plan", crop: { min: at(-24, -24), max: at(ROOMS * 96 + 24, 168) }, props: { level: "Level 2", scale: 96, discipline: "structure", detailLevel: "fine", groupDisplay: { [MANY_WALLS_GROUP]: "show" } } } as Command,
    {
      type: "create_view", viewId: "view-s553-section", name: "Section along the joists, 27 walls below", viewType: "section", crop: { min: { x: 0, y: -12 * IN }, max: { x: (ROOMS * 96 + 48) * IN, y: 156 * IN } },
      props: { scale: 96, discipline: "structure", groupDisplay: { [MANY_WALLS_GROUP]: "show" }, section: { start: at(-24, 72), end: at(ROOMS * 96 + 24, 72), depthMm: 36 * IN, direction: 1, showInDisciplines: [] } },
    },
    { type: "create_sheet", sheetId: MANY_WALLS_SHEET, number: "S-553", name: "STEEL FLOOR ON 27 WALLS", discipline: "structure", group: "Structural", sortOrder: 553 },
    { type: "place_viewport", viewportId: "vp-s553-plan", sheetId: MANY_WALLS_SHEET, viewId: "view-s553-plan", center: { x: 390, y: 180 } },
    { type: "place_viewport", viewportId: "vp-s553-section", sheetId: MANY_WALLS_SHEET, viewId: "view-s553-section", center: { x: 390, y: 270 } },
    {
      type: "create_text_note", itemId: "note-s553-basis", ownerId: MANY_WALLS_SHEET, at: { x: 60, y: 330 }, width: 280, textSize: 2.3,
      paragraphs: [
        { runs: [{ text: "ONE FLOOR, 27 BEARING WALLS", bold: true }] },
        { runs: [{ text: `1. 26 ROOMS AT 8 FT. THE JOISTS ARE CUT AT EVERY WALL, AND EVERY WALL IS LISTED IN ONE FRAMING SET.` }] },
        { runs: [{ text: "2. ONE SET LISTS UP TO 100 WALLS AND BEAMS." }] },
        { runs: [{ text: "SYNTHETIC. NO LOADS ARE STATED, SO NOTHING IS CHECKED." }] },
      ],
    },
  ];
}
