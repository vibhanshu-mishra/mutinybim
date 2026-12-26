// SPDX-License-Identifier: Apache-2.0
import type { Command } from "@permitzip/bim-kernel";
import {
  FIRE_BLOCKING_CATEGORY, FIRE_BLOCKING_CLASS, FIRE_BLOCKING_SHEET_ID, fireBlockingValues, FLOOR_FRAMING_CATEGORY, FLOOR_FRAMING_CLASS, floorSettingValues, FRAMING_KEYS, WALL_FRAMING_CATEGORY, WALL_FRAMING_CLASS, type ConcealedSpace,
} from "@permitzip/bim-pack-structural";

/**
 * S-623: concealed spaces the model doesn't draw, stated by the engineer and
 * measured against the framing by IRC 2021 R302.11: a kitchen soffit, a
 * stair's stringers, a masonry chimney and a duct chase, in one framed bay of
 * a wood house. The statements are synthetic.
 */
const FT = 304.8;
const IN = 25.4;
const X0 = 1_000_000;
const Y0 = 820_000;
const W = 28;
const D = 16;
const at = (xFt: number, yFt: number) => ({ x: X0 + xFt * FT, y: Y0 + yFt * FT });
type Corner = readonly [number, number];
const corners = (x0: number, y0: number, x1: number, y1: number): Corner[] => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
const box = (...r: [number, number, number, number]) => corners(...r).map((p) => at(...p));
const stated = (...r: [number, number, number, number]): [number, number][] => box(...r).map((p) => [Math.round(p.x * 10) / 10, Math.round(p.y * 10) / 10]);
const half = (sideIn: number) => sideIn / 24;
const SYN = "Synthetic Showcase value";

export const CONCEALED_SPACES_SHEET = "sheet-s623-concealed-spaces";
export const CONCEALED_SPACES_GROUP = "group-s623-concealed-spaces";
export const CONCEALED_SPACES_IDS = {
  floor: "s623-floor", walls: { south: "s623-south", north: "s623-north" }, stair: "s623-stair", wallFraming: ["s623-framing-south", "s623-framing-north"], floorFraming: "s623-floor-framing",
  fireBlocking: "s623-fire-blocking", plan: "view-s623-plan", section: "view-s623-section",
} as const;
const ids = CONCEALED_SPACES_IDS;
/** The chimney's opening is 28 in. square, so a 24 in. chimney is 2 in. clear. */
const [CX, CY] = [24.5, 6];

export const concealedSpaces = (chimneyIn = 24): ConcealedSpace[] => [
  { kind: "soffit", id: "K1", level: "L1", what: "soffit", outline: stated(2, half(5.5) * 2, 12, 2.5), underMm: 7 * FT, source: SYN },
  { kind: "stringers", stair: ids.stair, count: 3, size: "2x12", underside: "closed", source: SYN },
  {
    kind: "chimney", id: "CH1", level: "L1", build: "masonry", stands: "interior", outline: stated(CX - half(chimneyIn), CY - half(chimneyIn), CX + half(chimneyIn), CY + half(chimneyIn)), source: SYN,
    closure: { material: "26 gauge sheet steel", noncombustible: true, fastened: true, support: "metal_strips", source: SYN },
  },
  { kind: "chase", id: "V1", level: "L1", outline: stated(16, 2, 18, 4), source: SYN },
];
export const concealedSpacesValues = (chimneyIn = 24): Record<string, string> => {
  const r = fireBlockingValues({
    scope: { framing: [...ids.wallFraming, ids.floorFraming], dwelling: { kind: "one_family", source: SYN }, material: { kind: "lumber_2x", source: "Synthetic specification: R302.11.1 item 1" }, amendments: { text: "none", source: "Synthetic: no local amendment" } },
    decisions: [
      { at: `${ids.wallFraming[0]}/soffit:K1/underside`, do: "block", source: SYN },
      { at: `chase:V1/${ids.floorFraming}`, do: "block", source: SYN },
    ],
    spaces: concealedSpaces(chimneyIn),
  });
  if ("refused" in r) throw new Error(`S-623: ${r.refused}`);
  return Object.fromEntries(Object.entries(r.values).flatMap(([k, v]) => (v === null ? [] : [[k, v]])));
};

export function showcaseConcealedSpaces(): readonly Command[] {
  const { south, north } = ids.walls;
  const record = (elementId: string, levelId: string, category: string, classId: string, x: number, y: number, values: Record<string, string | number>, size = { widthMm: 300, depthMm: 300 }): Command =>
    ({ type: "create_element", elementId, levelId, kind: "component", category, classId, placement: { kind: "point", position: at(x, y), rotationDeg: 0 }, size, values } as Command);
  const wall = (elementId: string, y: number): Command =>
    ({ type: "create_element", elementId, levelId: "L1", kind: "wall", placement: { kind: "line", start: at(0, y), end: at(W, y) }, size: { thicknessMm: 5.5 * IN }, topSurface: { to: "structure", elementId: ids.floor, offsetMm: -9.25 * IN } } as Command);
  const framing = (elementId: string, wallId: string, y: number): Command => record(elementId, "L1", WALL_FRAMING_CATEGORY, WALL_FRAMING_CLASS, W / 2, y, {
    [FRAMING_KEYS.wall]: wallId, [FRAMING_KEYS.studSize]: "2x6", [FRAMING_KEYS.studSpacing]: 16 * IN, [FRAMING_KEYS.topPlates]: 2, [FRAMING_KEYS.bearing]: "bearing", [FRAMING_KEYS.headerSize]: "2-2x10", [FRAMING_KEYS.jacksPerSide]: 1,
  }, { widthMm: Math.round(W * FT), depthMm: Math.round(5.5 * IN) });
  const floor = floorSettingValues({ floorId: ids.floor, joistSize: "2x10", spacingMm: 16 * IN, directionDeg: 90, supports: [south, north], headerPlies: 2, trimmerPlies: 2, blockingAtSupports: true });
  if ("refused" in floor) throw new Error(`S-623: ${floor.refused}`);
  const h = half(28);
  const wallY = 2.75 / 12;
  const sheetId = CONCEALED_SPACES_SHEET;
  const show = { groupDisplay: { [CONCEALED_SPACES_GROUP]: "show" as const }, discipline: "structure" };
  return [
    { type: "create_element", elementId: ids.floor, levelId: "L2", kind: "slab", placement: { kind: "area", outline: box(0, 0, W, D), holes: [box(CX - h, CY - h, CX + h, CY + h), box(16, 2, 18, 4), box(8, 11, 22, 14.5)] }, size: { thicknessMm: 0.75 * IN }, values: { mark: "S623 DECK" } } as Command,
    wall(south, wallY), wall(north, D - wallY),
    { type: "create_element", kind: "architecture.stair", elementId: ids.stair, levelId: "L1", placement: { kind: "line", start: at(2, 12.75), end: at(21, 12.75) }, size: { widthMm: 3 * FT } } as Command,
    framing(ids.wallFraming[0], south, wallY), framing(ids.wallFraming[1], north, D - wallY),
    record(ids.floorFraming, "L2", FLOOR_FRAMING_CATEGORY, FLOOR_FRAMING_CLASS, W / 2, D / 2, Object.fromEntries(Object.entries(floor.values).flatMap(([k, v]) => (v === null ? [] : [[k, v]]))), { widthMm: Math.round(W * FT), depthMm: Math.round(D * FT) }),
    // On Level 1, whose plan then draws the soffit and its blocks.
    record(ids.fireBlocking, "L1", FIRE_BLOCKING_CATEGORY, FIRE_BLOCKING_CLASS, -3, -3, concealedSpacesValues()),
    { type: "create_group", groupId: CONCEALED_SPACES_GROUP, name: "S-623 Concealed Spaces", description: "One synthetic framed bay with a soffit, a stair, a chimney and a chase; shown only on S-623.", defaultVisibility: "hide" },
    { type: "assign_elements_to_group", groupId: CONCEALED_SPACES_GROUP, ids: [ids.floor, south, north, ids.stair, ...ids.wallFraming, ids.floorFraming, ids.fireBlocking] },
    { type: "create_view", viewId: ids.plan, name: "Concealed Spaces, Level 1", viewType: "floor_plan", crop: { min: at(-3, -3), max: at(W + 3, D + 3) }, props: { ...show, level: "Level 1", scale: 32, detailLevel: "medium" } } as Command,
    { type: "create_view", viewId: ids.section, name: "South Wall, Blocks Behind the Soffit", viewType: "section", crop: { min: { x: -2 * FT, y: -2 * FT }, max: { x: (W + 4) * FT, y: 15 * FT } }, props: { ...show, scale: 32, section: { start: at(-2, 1.2), end: at(W + 2, 1.2), depthMm: 2 * FT, direction: -1, referencingViewId: ids.plan } } } as Command,
    { type: "create_sheet", sheetId, number: "S-623", name: "CONCEALED SPACES", discipline: "structure", group: "Structural", sortOrder: 367.99995 },
    { type: "place_viewport", viewportId: "vp-s623-plan", sheetId, viewId: ids.plan, center: { x: 195, y: 160 } },
    { type: "place_viewport", viewportId: "vp-s623-section", sheetId, viewId: ids.section, center: { x: 195, y: 420 } },
    { type: "add_field_block", itemId: "calc-s623-fire", sheetId, at: { x: 420, y: 24 }, textSize: 2, block: { template: "Fire blocking: places, blocks and what is left to decide", subjectId: ids.fireBlocking, title: "CONCEALED SPACES BY IRC 2021 R302.11 (SYNTHETIC)", calc: { template: FIRE_BLOCKING_SHEET_ID } } } as Command,
    {
      type: "create_text_note", itemId: "note-s623-basis", ownerId: sheetId, at: { x: 420, y: 480 }, width: 300, textSize: 2.1,
      paragraphs: [{ runs: [{ text: "WHAT CLOSES WHAT", bold: true }] }, ...[
        "1. FIREBLOCKING CLOSES THE STUD SPACES BEHIND THE SOFFIT AND THE SPACES BETWEEN THE STRINGERS.",
        "2. THE CHIMNEY TAKES NONCOMBUSTIBLE MATERIAL, NEVER LUMBER. DRAW IT 26 IN. SQUARE AND THE FRAMING INSIDE ITS 2 IN. IS REPORTED.",
        "3. NOTHING HERE IS A FIRE-RESISTANCE RATING OR A LISTED PENETRATION FIRESTOP.",
        "SYNTHETIC. NOT FOR CONSTRUCTION.",
      ].map((text) => ({ runs: [{ text }] }))],
    } as Command,
  ];
}
