// SPDX-License-Identifier: Apache-2.0
import type { Command, Vec2 } from "@permitzip/bim-kernel";
import { CFS_DECK_SHEET_ID, CFS_FLOOR_CATEGORY, CFS_FLOOR_CLASS, cfsDeckValues, type CfsFloorSettingsInput } from "@permitzip/bim-pack-structural";

/**
 * S-556: a steel floor on walls all round, with openings against its edges. Synthetic, far outside the campus, in its own
 * group shown only on S-556.
 */

const IN = 25.4;
const at = (xIn: number, yIn: number): Vec2 => ({ x: 1_180_000 + xIn * IN, y: 1_180_000 + yIn * IN });
const box = (x0: number, y0: number, x1: number, y1: number): Vec2[] => [at(x0, y0), at(x1, y0), at(x1, y1), at(x0, y1)];
const [LONG, WIDE] = [384, 240];

export const EDGE_OPENINGS_GROUP = "group-s556-edge-openings";
export const EDGE_OPENINGS_SHEET = "sheet-s556";
export const EDGE_OPENINGS_SET = "s556-floor";
export const EDGE_OPENINGS_SLAB = "s556-slab";
export const EDGE_OPENINGS_WALLS = ["s556-w-west", "s556-w-east", "s556-w-south", "s556-w-north", "s556-w-middle"] as const;
/** In a corner, against the side along the joists, against the end across them, and one well inside. */
const HOLES = [box(2.5, 2.5, 50, 62), box(90, 2.5, 146, 44), box(321.5, 90, 381.5, 142), box(250, 176, 298, 212)];

export function showcaseEdgeOpenings(): readonly Command[] {
  const input: CfsFloorSettingsInput = { kind: "floor", hostId: EDGE_OPENINGS_SLAB, layout: { joist: "1000S162-54", rim: "1000T200-54", spacingMm: 16 * IN, directionDeg: 0, supports: [...EDGE_OPENINGS_WALLS], headerPlies: 2, trimmerPlies: 2, blockingAtSupports: true } };
  const out = cfsDeckValues(input);
  if ("refused" in out) throw new Error(out.refused);
  const walls: readonly (readonly [Vec2, Vec2])[] = [
    [at(2.75, 0), at(2.75, WIDE)], [at(LONG - 2.75, 0), at(LONG - 2.75, WIDE)], [at(5.5, 2.75), at(LONG - 5.5, 2.75)], [at(5.5, WIDE - 2.75), at(LONG - 5.5, WIDE - 2.75)], [at(192, 5.5), at(192, WIDE - 5.5)],
  ];
  return [
    ...EDGE_OPENINGS_WALLS.map((elementId, i): Command => ({ type: "create_element", elementId, levelId: "L1", kind: "wall", placement: { kind: "line", start: walls[i]?.[0], end: walls[i]?.[1] }, size: { heightMm: (144 - 10.75) * IN, thicknessMm: 5.5 * IN }, values: { mark: `E${i + 1}` } }) as Command),
    {
      type: "create_element", elementId: EDGE_OPENINGS_SLAB, levelId: "L2", kind: "slab",
      placement: { kind: "area", outline: box(0, 0, LONG, WIDE), holes: HOLES.map((h) => [...h].reverse()) }, size: { thicknessMm: 0.75 * IN }, values: { mark: "S556 DECK" },
    } as Command,
    {
      type: "create_element", elementId: EDGE_OPENINGS_SET, levelId: "L2", kind: "component", category: CFS_FLOOR_CATEGORY, classId: CFS_FLOOR_CLASS, placement: { kind: "point", position: at(LONG / 2, WIDE / 2), rotationDeg: 0 },
      size: { widthMm: 300, depthMm: 300 }, values: Object.fromEntries(Object.entries(out.values).filter(([, v]) => v !== null)),
    } as Command,
    { type: "create_group", groupId: EDGE_OPENINGS_GROUP, name: "S-556 Openings at the floor's edge", description: "A steel floor with openings against its edges, shown only on S-556.", defaultVisibility: "hide" },
    { type: "assign_elements_to_group", ids: [...EDGE_OPENINGS_WALLS, EDGE_OPENINGS_SLAB, EDGE_OPENINGS_SET], groupId: EDGE_OPENINGS_GROUP },
    { type: "create_view", viewId: "view-s556-plan", name: "Openings at the floor's edge", viewType: "floor_plan", crop: { min: at(-24, -24), max: at(LONG + 24, WIDE + 24) }, props: { level: "Level 2", scale: 48, discipline: "structure", detailLevel: "fine", groupDisplay: { [EDGE_OPENINGS_GROUP]: "show" } } } as Command,
    { type: "create_sheet", sheetId: EDGE_OPENINGS_SHEET, number: "S-556", name: "STEEL FLOOR OPENINGS AT THE EDGE", discipline: "structure", group: "Structural", sortOrder: 556 },
    { type: "place_viewport", viewportId: "vp-s556-plan", sheetId: EDGE_OPENINGS_SHEET, viewId: "view-s556-plan", center: { x: 210, y: 190 } },
    { type: "add_field_block", itemId: "calc-s556", sheetId: EDGE_OPENINGS_SHEET, at: { x: 440, y: 40 }, textSize: 1.4, block: { template: "Steel floor or roof framing schedule and checks", subjectId: EDGE_OPENINGS_SET, title: "THE FLOOR", calc: { template: CFS_DECK_SHEET_ID } } } as Command,
    {
      type: "create_text_note", itemId: "note-s556-basis", ownerId: EDGE_OPENINGS_SHEET, at: { x: 40, y: 330 }, width: 330, textSize: 2.3,
      paragraphs: [
        { runs: [{ text: "OPENINGS AT THE FLOOR'S EDGE", bold: true }] },
        { runs: [{ text: "1. BESIDE THE SOUTH WALL THERE IS NO ROOM FOR TRIMMERS. THE HEADERS RUN ON AND BEAR ON THE WALL." }] },
        { runs: [{ text: "2. AT THE EAST WALL THERE IS NO ROOM FOR HEADERS. THE STRIP OF FLOOR THERE LIES ON THE WALL, AND NO JOIST ENDS IN IT." }] },
        { runs: [{ text: "3. THE CORNER OPENING HAS BOTH. THE INSIDE ONE HAS HEADERS AND TRIMMERS ON EVERY SIDE." }] },
        { runs: [{ text: "4. THE RIM AND BAND TRACK CARRY NOTHING. WITH NO WALL LISTED UNDER THAT EDGE, THESE OPENINGS ARE NOT FRAMED." }] },
        { runs: [{ text: "SYNTHETIC. NO LOADS ARE STATED, SO NOTHING IS CHECKED." }] },
      ],
    },
  ];
}
