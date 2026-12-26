// SPDX-License-Identifier: Apache-2.0
import type { Command } from "@permitzip/bim-kernel";
import { FRAMING_KEYS, MASONRY_SHEET_ID, MASONRY_WALL_CATEGORY, MASONRY_WALL_CLASS, masonryWallValues, WALL_FRAMING_CATEGORY, WALL_FRAMING_CLASS, type MasonryWallSettingsInput } from "@permitzip/bim-pack-structural";

/**
 * S-616: a small garage in reinforced concrete masonry on strip footings
 * (structural.masonryWall). Units, cuts, lintels, bond beams, grout, bars and
 * dowels come from the walls, a door and a window; the east wall is six
 * courses with a wood-framed wall bolted on top, and the west window has a
 * precast lintel. Bent bars carry the bond beams round the corners. The walls,
 * and the strips beside their openings, are checked to TMS 402-16 from stated
 * loads.
 *
 * 24 ft x 16 ft, far from the campus, beside S-615. Every load, strength and unit dimension is synthetic.
 */
const IN = 25.4;
const FT = 304.8;
const X0 = 950_000;
const Y0 = 820_000;
/** Outside to outside: the module less one joint, and half a wall. */
const W = 287.625;
const D = 191.625;
const T = 7.625 / 2;
const SYN = "Synthetic, stated for this sheet";

export const MASONRY_SHEET = "sheet-s616-masonry";
export const MASONRY_GROUP = "group-s616-masonry";
export const MASONRY_IDS = {
  walls: ["s616-w-south", "s616-w-north", "s616-w-west", "s616-w-east"],
  wood: "s616-w-east-wood",
  openings: ["s616-door", "s616-window", "s616-window-west"],
  footings: ["s616-f1", "s616-f2", "s616-f3", "s616-f4"],
  masonry: ["s616-cmu-south", "s616-cmu-north", "s616-cmu-west", "s616-cmu-east"],
  woodFraming: "s616-wood-east",
  record: "det-code-structural-tms402",
  plan: "view-s616-plan",
  section: "view-s616-section",
} as const;
const ids = MASONRY_IDS;
// Not rounded: masonry closes on its module to the thirty-second of an inch.
const at = (xIn: number, yIn: number) => ({ x: X0 + xIn * IN, y: Y0 + yIn * IN });
type Values = Readonly<Record<string, string | number | null>>;
const ok = (r: { readonly values: Values } | { readonly refused: string }): Record<string, string | number> => {
  if ("refused" in r) throw new Error(`S-616: ${r.refused}`);
  return Object.fromEntries(Object.entries(r.values).flatMap(([k, v]) => (v === null ? [] : [[k, v]])));
};
const component = (elementId: string, category: string, classId: string, x: number, y: number, values: Values, size = { widthMm: 300, depthMm: 300 }, rotationDeg = 0): Command =>
  ({ type: "create_element", elementId, levelId: "L1", kind: "component", category, classId, placement: { kind: "point", position: at(x, y), rotationDeg }, size, values } as Command);

/** The garage, its masonry and the Code of Record it is checked under. */
export function showcaseMasonry(): readonly Command[] {
  const [south, north, west, east] = ids.walls;
  const [f1, f2, f3, f4] = ids.footings;
  const [m1, m2, m3, m4] = ids.masonry;
  const wall = (elementId: string, a: readonly [number, number], b: readonly [number, number], heightIn: number, thicknessIn = 2 * T, baseIn = 0): Command => ({
    type: "create_element", elementId, levelId: "L1", kind: "wall", placement: { kind: "line", start: at(...a), end: at(...b) }, size: { thicknessMm: thicknessIn * IN, heightMm: heightIn * IN }, ...(baseIn ? { baseOffsetMm: baseIn * IN } : {}),
  } as Command);
  const footing = (elementId: string, x: number, y: number, wIn: number, dIn: number, mark: string): Command =>
    component(elementId, "footing", "struct.footing_pad", x, y, { "struct.footing_thickness_mm": Math.round(12 * IN), mark }, { widthMm: Math.round(wIn * IN), depthMm: Math.round(dIn * IN) });
  const layout: MasonryWallSettingsInput["layout"] = {
    unit: { nominalThicknessIn: 8, faceShellIn: 1.25, webIn: 1, densityPcf: 115, source: "Synthetic: unit as stated for this sheet", status: "unverified" },
    bearing: "bearing", grout: "partial", vertical: { size: 5, spacingIn: 32 }, jambCells: 1, bondBeams: [{ at: "top", bars: { size: 5, count: 2 } }], cornerBars: { legIn: 30 },
    lintel: { courses: 2, bearingIn: 7.625, bars: { size: 5, count: 1 }, barDepthIn: 12.5 }, dowels: { size: 5, embedIn: 9, projectIn: 24 }, lapIn: 24, longestBarFt: 20, groutPcf: 140, wastePct: { units: 5, mortar: 10, grout: 10, bars: 5 },
  };
  const design: MasonryWallSettingsInput["design"] = {
    method: "strength", combination: "0.9D + 1.0W with 1.2D + 1.0W + L", loadSource: SYN, material: { fmPsi: 2000, fyPsi: 60_000, ruptureFrPsi: 84, source: "Synthetic: strengths as stated" },
    wall: { axialPlf: 900, eccentricityIn: 1, wallPsf: 55, transversePsf: 25, ductilityAxialPlf: 1200, service: { axialPlf: 700, wallPsf: 46, transversePsf: 15 }, ends: "pinned" },
    strips: { widthIn: 48, source: SYN },
    separately: {
      base: "Synthetic: footing and dowel calculation F-1", top: "Synthetic: roof diaphragm calculation R-2", anchors: "Synthetic: bolt calculation A-1",
      movement_joints: "Synthetic: none in walls this short, note 4 on S-501", lateral: "Synthetic: lateral calculation L-1",
    },
  };
  // The low wall's top beam has none to meet in the tall walls, so how it is tied there is stated.
  const low = { [east]: { how: "tied" as const, detail: "Synthetic: bent dowels lap the low wall's top beam" } };
  const masonry = (elementId: string, x: number, y: number, s: MasonryWallSettingsInput) => component(elementId, MASONRY_WALL_CATEGORY, MASONRY_WALL_CLASS, x, y, ok(masonryWallValues(s)));
  return [
    {
      type: "record_determination", determinationId: ids.record, subject: { kind: "model" }, key: "code_of_record.structural.tms402", title: "Structural Code of Record — TMS 402-16", value: "TMS 402-16",
      inputs: [{ key: "instrument", value: "TMS 402" }, { key: "edition", value: "2016" }, { key: "jurisdiction", value: "US-VA" }, { key: "source_reference", value: "Synthetic Showcase record for S-616; illustrative only" }],
      reasoning: "Illustrative Structural Code of Record fixture; not a verified adoption record.", decidedBy: "Showcase fixture", decidedAt: "2026-12-26T12:00:00Z", edition: "2016", confidence: "high",
    } as Command,
    footing(f1, W / 2, T, W + 16, 24, "S616-F1"), footing(f2, W / 2, D - T, W + 16, 24, "S616-F2"), footing(f3, T, D / 2, 24, D + 16, "S616-F3"), footing(f4, W - T, D / 2, 24, D + 16, "S616-F4"),
    wall(south, [T, T], [W - T, T], 120), wall(north, [T, D - T], [W - T, D - T], 120), wall(west, [T, T], [T, D - T], 120), wall(east, [W - T, T], [W - T, D - T], 48),
    wall(ids.wood, [W - T, 2 * T], [W - T, D - 2 * T], 72, 5.5, 48),
    { type: "create_hosted", elementId: ids.openings[0], kind: "opening", openingType: "door", hostId: south, s: 68 * IN, side: 1, mark: "S616-D1", size: { widthMm: 40.375 * IN, heightMm: 88 * IN } } as Command,
    { type: "create_hosted", elementId: ids.openings[1], kind: "opening", openingType: "window", hostId: south, s: 188 * IN, side: 1, mark: "S616-N1", size: { widthMm: 48.375 * IN, heightMm: 48 * IN }, values: { "opening.sill_mm": 40 * IN } } as Command,
    { type: "create_hosted", elementId: ids.openings[2], kind: "opening", openingType: "window", hostId: west, s: 72 * IN, side: 1, mark: "S616-N2", size: { widthMm: 24.375 * IN, heightMm: 24 * IN }, values: { "opening.sill_mm": 64 * IN } } as Command,
    masonry(m1, W / 2, T, {
      wallId: south, layout: { ...layout, supportId: f1, junctions: low },
      design: {
        ...design, segments: [{ name: "east of S616-N1", fromIn: 216, toIn: 287.625, axialLb: 6000, shearLb: 2500, momentLbFt: 12_000, ductilityAxialLb: 6500, type: "ordinary", frictionMu: 0.7 }],
        lintels: { "*": { uniformPlf: 1100, service: { uniformPlf: 800, spanOver: 600 } } },
      },
    }),
    masonry(m2, W / 2, D - T, { wallId: north, layout: { ...layout, supportId: f2, junctions: low }, design }),
    masonry(m3, T, D / 2, {
      // Solid, with its bars clear of the lintel's bearings: a precast piece can't take a bar through it.
      wallId: west,
      layout: {
        ...layout, grout: "solid", vertical: { size: 5, spacingIn: 48 }, jambCells: 0, supportId: f3,
        openings: { [ids.openings[2]]: { lintel: { type: "precast", courses: 1, bearingIn: 7.625, product: "Synthetic 8 in precast lintel", source: SYN, capacityPlf: 2000, weightPlf: 60 } } },
      },
      design: { ...design, lintels: { "*": { uniformPlf: 1100 } } },
    }),
    masonry(m4, W - T, D / 2, { wallId: east, layout: { ...layout, supportId: f4, aboveId: ids.wood, anchors: { diameterIn: 0.5, spacingIn: 48, embedIn: 7, projectIn: 2.5, endIn: 10, source: SYN } }, design }),
    component(ids.woodFraming, WALL_FRAMING_CATEGORY, WALL_FRAMING_CLASS, W - T, D / 2, {
      [FRAMING_KEYS.wall]: ids.wood, [FRAMING_KEYS.studSize]: "2x6", [FRAMING_KEYS.studSpacing]: 16 * IN, [FRAMING_KEYS.topPlates]: 2, [FRAMING_KEYS.bearing]: "bearing", [FRAMING_KEYS.headerSize]: "2-2x10", [FRAMING_KEYS.jacksPerSide]: 1,
    }),
  ];
}

/** The plan, a section along the south wall, its schedule and notes. */
export function showcaseMasonrySheet(): readonly Command[] {
  const show = { groupDisplay: { [MASONRY_GROUP]: "show" as const } };
  return [
    { type: "create_group", groupId: MASONRY_GROUP, name: "S-616 Reinforced Masonry", description: "A synthetic garage in reinforced concrete masonry on strip footings, with one low wall under a wood wall; shown only on S-616.", defaultVisibility: "hide" },
    { type: "assign_elements_to_group", groupId: MASONRY_GROUP, ids: [...ids.footings, ...ids.walls, ids.wood, ...ids.openings, ...ids.masonry, ids.woodFraming] },
    { type: "create_view", viewId: ids.plan, name: "Masonry Walls and Footings", viewType: "floor_plan", crop: { min: at(-30, -30), max: at(W + 30, D + 30) }, props: { ...show, discipline: "structure", level: "Level 1", scale: 32, detailLevel: "medium" } } as Command,
    {
      type: "create_view", viewId: ids.section, name: "South Wall Masonry", viewType: "section", crop: { min: { x: -FT, y: -2 * FT }, max: { x: 25 * FT, y: 11 * FT } },
      // The wall itself is hidden, so its units show: cut just outside the wall, looking at it.
      props: { ...show, discipline: "structure", scale: 32, hiddenElementIds: [...ids.walls, ids.wood, ...ids.openings, ids.woodFraming, ...ids.masonry.slice(1)], section: { start: at(0, -6), end: at(W, -6), depthMm: 2 * FT, direction: 1, referencingViewId: ids.plan } },
    } as Command,
    { type: "create_sheet", sheetId: MASONRY_SHEET, number: "S-616", name: "REINFORCED MASONRY WALLS", discipline: "structure", group: "Structural", sortOrder: 367.99609375 },
    { type: "place_viewport", viewportId: "vp-s616-plan", sheetId: MASONRY_SHEET, viewId: ids.plan, center: { x: 165, y: 130 } },
    { type: "place_viewport", viewportId: "vp-s616-section", sheetId: MASONRY_SHEET, viewId: ids.section, center: { x: 155, y: 340 } },
    {
      type: "add_field_block", itemId: "calc-s616-south", sheetId: MASONRY_SHEET, at: { x: 320, y: 24 }, textSize: 1.4,
      block: { template: "Masonry wall schedule and checks", subjectId: ids.masonry[0], title: "SOUTH WALL MASONRY (SYNTHETIC)", calc: { template: MASONRY_SHEET_ID } },
    } as Command,
    {
      type: "create_text_note", itemId: "note-s616-basis", ownerId: MASONRY_SHEET, at: { x: 570, y: 24 }, width: 190, textSize: 2.1,
      paragraphs: [{ runs: [{ text: "MASONRY LAID FROM THE WALLS", bold: true }] }, ...[
        "1. THE ENGINEER STATES UNITS, GROUT, BARS, LINTELS, BOND BEAMS, SUPPORT, BEARING AND LOADS. UNITS AND CUTS FOLLOW THE WALL AND ITS OPENINGS, AND CHANGE WITH THEM.",
        "2. STRENGTH IS WORKED OUT BY TMS 402-16 STRENGTH DESIGN. ANOTHER EDITION, OR NONE RECORDED, IS NOT CHECKED. DETAILING LIMITS ARE LISTED APART.",
        "3. EACH WALL STANDS ON ITS DECLARED FOOTING. THAT IS GEOMETRY ONLY. THE FOOTING, THE WALL'S TOP, BOLTS AND MOVEMENT JOINTS ARE WORKED OUT WHERE THE SCHEDULE SAYS.",
        "4. THE EAST WALL IS SIX COURSES WITH A WOOD-FRAMED WALL BOLTED ON TOP. THE WEST WINDOW HAS A PRECAST LINTEL, HELD TO THE STRENGTH STATED FOR IT.",
        "5. A STRIP BESIDE AN OPENING TAKES HALF OF WHAT THE OPENING SHEDS. HORIZONTAL BARS COUNT BY THE GREATEST HEIGHT WITHOUT ONE. STIRRUPS ARE NOT LAID.",
        "SYNTHETIC LOADS AND STRENGTHS. NOT FOR CONSTRUCTION.",
      ].map((text) => ({ runs: [{ text }] }))],
    } as Command,
  ];
}
