// SPDX-License-Identifier: Apache-2.0
import type { Command, Vec2 } from "@permitzip/bim-kernel";
import { CFS_DECK_SHEET_ID, CFS_FLOOR_CATEGORY, CFS_FLOOR_CLASS, cfsDeckValues, type CfsFloorSettingsInput } from "@permitzip/bim-pack-structural";

/**
 * S-554: one slab, two of its three bays framed in steel, each by its own set. Synthetic, far outside the campus, in its own
 * group shown only on S-554.
 */

const IN = 25.4;
const at = (xIn: number, yIn: number): Vec2 => ({ x: 1_180_000 + xIn * IN, y: 1_100_000 + yIn * IN });
const box = (x0: number, y0: number, x1: number, y1: number): Vec2[] => [at(x0, y0), at(x1, y0), at(x1, y1), at(x0, y1)];
const BAY = 192;
const DEPTH = 216;

export const FLOOR_REGIONS_GROUP = "group-s554-floor-regions";
export const FLOOR_REGIONS_SHEET = "sheet-s554";
export const FLOOR_REGIONS_SLAB = "s554-slab";
export const FLOOR_REGION_SETS = ["s554-bay-1", "s554-bay-2"] as const;
const WALLS = ["s554-w1", "s554-w2", "s554-w3", "s554-w4"] as const;

export function showcaseFloorRegions(): readonly Command[] {
  const set = (elementId: string, bay: number): Command => {
    const input: CfsFloorSettingsInput = { kind: "floor", hostId: FLOOR_REGIONS_SLAB, layout: {
      joist: "1000S162-54", rim: "1000T200-54", spacingMm: 16 * IN, directionDeg: 0, region: box(bay * BAY, 0, (bay + 1) * BAY, DEPTH), supports: [WALLS[bay] ?? "", WALLS[bay + 1] ?? ""], headerPlies: 2, trimmerPlies: 2, blockingAtSupports: true,
    } };
    const out = cfsDeckValues(input);
    if ("refused" in out) throw new Error(out.refused);
    return {
      type: "create_element", elementId, levelId: "L2", kind: "component", category: CFS_FLOOR_CATEGORY, classId: CFS_FLOOR_CLASS, placement: { kind: "point", position: at((bay + 0.5) * BAY, DEPTH / 2), rotationDeg: 0 },
      size: { widthMm: 300, depthMm: 300 }, values: Object.fromEntries(Object.entries(out.values).filter(([, v]) => v !== null)),
    } as Command;
  };
  return [
    ...WALLS.map((elementId, i): Command => {
      const x = i * BAY + (i === 0 ? 2.75 : i === WALLS.length - 1 ? -2.75 : 0);
      return { type: "create_element", elementId, levelId: "L1", kind: "wall", placement: { kind: "line", start: at(x, 0), end: at(x, DEPTH) }, size: { heightMm: (144 - 10.75) * IN, thicknessMm: 5.5 * IN }, values: { mark: `R${i + 1}` } } as Command;
    }),
    {
      type: "create_element", elementId: FLOOR_REGIONS_SLAB, levelId: "L2", kind: "slab",
      placement: { kind: "area", outline: box(0, 0, 3 * BAY, DEPTH), holes: [box(72, 80, 120, 128).reverse(), box(2 * BAY + 72, 80, 2 * BAY + 120, 128).reverse()] }, size: { thicknessMm: 0.75 * IN }, values: { mark: "S554 DECK" },
    } as Command,
    set(FLOOR_REGION_SETS[0], 0), set(FLOOR_REGION_SETS[1], 1),
    { type: "create_group", groupId: FLOOR_REGIONS_GROUP, name: "S-554 Floor framed in regions", description: "Two bays of one slab framed in steel and one left out, shown only on S-554.", defaultVisibility: "hide" },
    { type: "assign_elements_to_group", ids: [...WALLS, FLOOR_REGIONS_SLAB, ...FLOOR_REGION_SETS], groupId: FLOOR_REGIONS_GROUP },
    { type: "create_view", viewId: "view-s554-plan", name: "One slab, two framed regions", viewType: "floor_plan", crop: { min: at(-24, -24), max: at(3 * BAY + 24, DEPTH + 24) }, props: { level: "Level 2", scale: 48, discipline: "structure", detailLevel: "fine", groupDisplay: { [FLOOR_REGIONS_GROUP]: "show" } } } as Command,
    { type: "create_sheet", sheetId: FLOOR_REGIONS_SHEET, number: "S-554", name: "STEEL FLOOR IN REGIONS", discipline: "structure", group: "Structural", sortOrder: 554 },
    { type: "place_viewport", viewportId: "vp-s554-plan", sheetId: FLOOR_REGIONS_SHEET, viewId: "view-s554-plan", center: { x: 210, y: 190 } },
{ type: "add_field_block", itemId: "calc-s554-bay-1", sheetId: FLOOR_REGIONS_SHEET, at: { x: 440, y: 40 }, textSize: 1.4, block: { template: "Steel floor or roof framing schedule and checks", subjectId: FLOOR_REGION_SETS[0], title: "FIRST BAY", calc: { template: CFS_DECK_SHEET_ID } } } as Command,
    {
      type: "create_text_note", itemId: "note-s554-basis", ownerId: FLOOR_REGIONS_SHEET, at: { x: 40, y: 330 }, width: 330, textSize: 2.3,
      paragraphs: [
        { runs: [{ text: "ONE SLAB, FRAMED IN PART", bold: true }] },
        { runs: [{ text: "1. TWO BAYS ARE FRAMED, EACH BY ITS OWN SET WITH ITS OWN REGION. THE THIRD BAY AND ITS OPENING HAVE NO STEEL. THE SLAB IS ONE ELEMENT THROUGHOUT." }] },
        { runs: [{ text: "2. THE REGIONS MEET OVER THE SECOND WALL. EACH BAY'S JOISTS BEAR ON THEIR OWN HALF OF IT." }] },
        { runs: [{ text: "3. TRACK AT A REGION'S EDGE CLOSES THE JOISTS. IT HOLDS NOTHING UP, AND NOTHING IS COUNTED FROM THE SLAB PAST IT." }] },
        { runs: [{ text: "SYNTHETIC. NO LOADS ARE STATED, SO NOTHING IS CHECKED." }] },
      ],
    },
  ];
}
