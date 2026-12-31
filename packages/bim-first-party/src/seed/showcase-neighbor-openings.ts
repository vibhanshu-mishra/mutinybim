// SPDX-License-Identifier: Apache-2.0
import type { Command, Vec2 } from "@permitzip/bim-kernel";
import { CFS_DECK_SHEET_ID, CFS_FLOOR_CATEGORY, CFS_FLOOR_CLASS, cfsDeckValues, type CfsFloorSettingsInput } from "@permitzip/bim-pack-structural";

/**
 * S-555: two steel floors with openings close enough that the framing of one meets the other. Synthetic, far outside the
 * campus, in its own group shown only on S-555.
 */

const IN = 25.4;
const at = (xIn: number, yIn: number): Vec2 => ({ x: 1_180_000 + xIn * IN, y: 1_140_000 + yIn * IN });
const box = (x0: number, y0: number, x1: number, y1: number): Vec2[] => [at(x0, y0), at(x1, y0), at(x1, y1), at(x0, y1)];
const [LONG, WIDE, NEXT] = [288, 192, 288 + 96];

export const NEIGHBOR_OPENINGS_GROUP = "group-s555-neighbor-openings";
export const NEIGHBOR_OPENINGS_SHEET = "sheet-s555";
export const NEIGHBOR_OPENING_FLOORS = [
  { set: "s555-hung", slab: "s555-hung-slab", walls: ["s555-hung-w", "s555-hung-e"], dx: 0, holes: [box(56, 80, 96, 112), box(160, 56, 224, 136)] },
  { set: "s555-shared", slab: "s555-shared-slab", walls: ["s555-shared-w", "s555-shared-e"], dx: NEXT, holes: [box(NEXT + 56, 56, NEXT + 96, 96), box(NEXT + 160, 56, NEXT + 224, 136)] },
] as const;

export function showcaseNeighborOpenings(): readonly Command[] {
  const floors = NEIGHBOR_OPENING_FLOORS.flatMap((f, i): Command[] => {
    const input: CfsFloorSettingsInput = { kind: "floor", hostId: f.slab, layout: { joist: "1200S200-68", rim: "1200T200-68", spacingMm: 16 * IN, directionDeg: 0, supports: [...f.walls], headerPlies: 2, trimmerPlies: 2, blockingAtSupports: true } };
    const out = cfsDeckValues(input);
    if ("refused" in out) throw new Error(out.refused);
    return [
      ...f.walls.map((elementId, end): Command => {
        const x = f.dx + (end === 0 ? 2.75 : LONG - 2.75);
        return { type: "create_element", elementId, levelId: "L1", kind: "wall", placement: { kind: "line", start: at(x, 0), end: at(x, WIDE) }, size: { heightMm: (144 - 12.75) * IN, thicknessMm: 5.5 * IN }, values: { mark: `N${2 * i + end + 1}` } } as Command;
      }),
      {
        type: "create_element", elementId: f.slab, levelId: "L2", kind: "slab",
        placement: { kind: "area", outline: box(f.dx, 0, f.dx + LONG, WIDE), holes: f.holes.map((h) => [...h].reverse()) }, size: { thicknessMm: 0.75 * IN }, values: { mark: `S555 DECK ${i + 1}` },
      } as Command,
      {
        type: "create_element", elementId: f.set, levelId: "L2", kind: "component", category: CFS_FLOOR_CATEGORY, classId: CFS_FLOOR_CLASS, placement: { kind: "point", position: at(f.dx + LONG / 2, WIDE / 2), rotationDeg: 0 },
        size: { widthMm: 300, depthMm: 300 }, values: Object.fromEntries(Object.entries(out.values).filter(([, v]) => v !== null)),
      } as Command,
    ];
  });
  return [
    ...floors,
    { type: "create_group", groupId: NEIGHBOR_OPENINGS_GROUP, name: "S-555 Openings beside each other", description: "Two steel floors whose openings share the framing between them, shown only on S-555.", defaultVisibility: "hide" },
    { type: "assign_elements_to_group", ids: NEIGHBOR_OPENING_FLOORS.flatMap((f) => [...f.walls, f.slab, f.set]), groupId: NEIGHBOR_OPENINGS_GROUP },
    { type: "create_view", viewId: "view-s555-plan", name: "Openings beside each other", viewType: "floor_plan", crop: { min: at(-24, -24), max: at(NEXT + LONG + 24, WIDE + 24) }, props: { level: "Level 2", scale: 48, discipline: "structure", detailLevel: "fine", groupDisplay: { [NEIGHBOR_OPENINGS_GROUP]: "show" } } } as Command,
    { type: "create_sheet", sheetId: NEIGHBOR_OPENINGS_SHEET, number: "S-555", name: "STEEL FLOOR OPENINGS SIDE BY SIDE", discipline: "structure", group: "Structural", sortOrder: 555 },
    { type: "place_viewport", viewportId: "vp-s555-plan", sheetId: NEIGHBOR_OPENINGS_SHEET, viewId: "view-s555-plan", center: { x: 210, y: 190 } },
    { type: "add_field_block", itemId: "calc-s555-hung", sheetId: NEIGHBOR_OPENINGS_SHEET, at: { x: 440, y: 40 }, textSize: 1.4, block: { template: "Steel floor or roof framing schedule and checks", subjectId: "s555-hung", title: "FIRST FLOOR AREA", calc: { template: CFS_DECK_SHEET_ID } } } as Command,
    {
      type: "create_text_note", itemId: "note-s555-basis", ownerId: NEIGHBOR_OPENINGS_SHEET, at: { x: 40, y: 330 }, width: 330, textSize: 2.3,
      paragraphs: [
        { runs: [{ text: "OPENINGS BESIDE EACH OTHER", bold: true }] },
        { runs: [{ text: "1. LEFT: THE SMALL OPENING'S TRIMMERS STOP AT THE LARGE OPENING'S HEADERS AND HANG ON THEM. THEY GO ON FROM THE FAR HEADER TO THE WALL." }] },
        { runs: [{ text: "2. RIGHT: THE TWO OPENINGS HAVE AN EDGE ON ONE LINE. ONE DOUBLE TRIMMER SERVES BOTH." }] },
        { runs: [{ text: "3. THE TRIMMERS OF THE LARGE OPENING RUN FROM WALL TO WALL AND CARRY THE REST." }] },
        { runs: [{ text: "SYNTHETIC. NO LOADS ARE STATED, SO NOTHING IS CHECKED." }] },
      ],
    },
  ];
}
