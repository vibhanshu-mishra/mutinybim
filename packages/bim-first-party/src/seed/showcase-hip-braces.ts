// SPDX-License-Identifier: Apache-2.0
import type { Command } from "@permitzip/bim-kernel";
import {
  GRAVITY_TRANSFER_CATEGORY, GRAVITY_TRANSFER_CLASS, GRAVITY_TRANSFER_SHEET_ID, ROOF_FRAMING_CATEGORY, ROOF_FRAMING_CLASS, roofSettingValues, transferSettingValues,
} from "@permitzip/bim-pack-structural";

/**
 * S-662: hips on a ridge board. A board holds nothing up, so the top of each hip needs a brace to a wall. A 30 ft x
 * 20 ft hip roof at 6/12 on 2x6 walls, 2x6 rafters at 24 in., 2x8 hips and ridge board, and a partition under the
 * ridge. Two hips are stated braced to the partition; the other two are left unbraced, so the sheet says what each
 * would take. Synthetic loads; not for construction.
 */

const FT = 304.8;
const IN = 25.4;
const X0 = 1_900_000;
const Y0 = 1_300_000;
const W = 360;
const D = 240;
const WALL_IN = 96;

export const HIP_BRACE_SHEET = "sheet-s662-hip-braces";
export const HIP_BRACE_GROUP = "group-s662-hip-braces";
export const HIP_BRACE_IDS = {
  walls: ["s662-south", "s662-north", "s662-west", "s662-east"],
  partition: "s662-partition",
  footings: ["s662-f1", "s662-f2", "s662-f3", "s662-f4", "s662-f5"],
  roof: "s662-roof",
  framing: "s662-roof-framing",
  transfer: "s662-gravity-transfer",
  plan: "view-s662-plan",
  threeD: "view-s662-3d",
} as const;

const at = (xIn: number, yIn: number) => ({ x: Math.round(X0 + xIn * IN), y: Math.round(Y0 + yIn * IN) });

/** The walls, the hip roof, its framing and the gravity transfer set with two braces stated. */
export function showcaseHipBraces(): readonly Command[] {
  const ids = HIP_BRACE_IDS;
  const [south = "", north = "", west = "", east = ""] = ids.walls;
  const roof = roofSettingValues({
    roofId: ids.roof, rafterSize: "2x6", spacingMm: 24 * IN, supports: [...ids.walls], hipSize: "2x8",
    ridge: "board", ridgeSize: "2x8", headerPlies: 2, trimmerPlies: 2,
  });
  if ("refused" in roof) throw new Error(`S-662: ${roof.refused}`);
  const transfer = transferSettingValues({
    framing: [ids.framing],
    roofLoads: { dead: { psf: 10, source: "Synthetic dead load takeoff: shingles, sheathing, rafters" }, roof_live: { psf: 20, source: "Synthetic: ASCE 7-22 Table 4.3-1" } },
    hipBraces: ["H1", "H2"].map((hip) => ({ hip, on: ids.partition, source: "Synthetic brace detail" })),
  });
  if ("refused" in transfer) throw new Error(`S-662: ${transfer.refused}`);
  const set = (v: Readonly<Record<string, string | number | null>>) => Object.fromEntries(Object.entries(v).filter(([, x]) => x !== null));
  const wall = (elementId: string, from: [number, number], to: [number, number]): Command => ({
    type: "create_element", elementId, levelId: "L1", kind: "wall", placement: { kind: "line", start: at(...from), end: at(...to) },
    size: { thicknessMm: 5.5 * IN, heightMm: WALL_IN * IN },
  });
  const footing = (elementId: string, cx: number, cy: number, wIn: number, dIn: number): Command => ({
    type: "create_element", elementId, levelId: "L1", kind: "component", category: "footing", classId: "struct.footing_pad",
    placement: { kind: "point", position: at(cx, cy) }, size: { widthMm: Math.round(wIn * IN), depthMm: Math.round(dIn * IN) },
    values: { "struct.footing_thickness_mm": Math.round(10 * IN), mark: elementId.toUpperCase() },
  } as Command);
  const [f1 = "", f2 = "", f3 = "", f4 = "", f5 = ""] = ids.footings;
  return [
    footing(f1, W / 2, 2.75, W + 24, 24),
    footing(f2, W / 2, D - 2.75, W + 24, 24),
    footing(f3, 2.75, D / 2, 24, D - 24),
    footing(f4, W - 2.75, D / 2, 24, D - 24),
    footing(f5, W / 2, D / 2, W - 120 + 24, 24),
    wall(south, [0, 2.75], [W, 2.75]),
    wall(north, [0, D - 2.75], [W, D - 2.75]),
    wall(west, [2.75, 0], [2.75, D]),
    wall(east, [W - 2.75, 0], [W - 2.75, D]),
    wall(ids.partition, [60, D / 2], [W - 60, D / 2]),
    {
      type: "create_element", elementId: ids.roof, kind: "architecture.roof", levelId: "L1",
      placement: { kind: "area", outline: [at(0, 0), at(W, 0), at(W, D), at(0, D)] },
      size: { thicknessMm: Math.round(IN) },
      values: { "architecture.roof_form": "hip", "architecture.slope_direction_deg": 90, "architecture.slope_rise": 0.5, "architecture.base_offset_mm": Math.round((WALL_IN + 5.5 * Math.sqrt(1.25) - 1.5) * IN * 10) / 10, mark: "S662 ROOF" },
    } as Command,
    {
      type: "create_element", elementId: ids.framing, levelId: "L1", kind: "component", category: ROOF_FRAMING_CATEGORY, classId: ROOF_FRAMING_CLASS,
      placement: { kind: "point", position: at(W / 2, D / 2), rotationDeg: 0 }, size: { widthMm: Math.round(W * IN), depthMm: Math.round(D * IN) }, values: set(roof.values),
    } as Command,
    {
      type: "create_element", elementId: ids.transfer, levelId: "L1", kind: "component", category: GRAVITY_TRANSFER_CATEGORY, classId: GRAVITY_TRANSFER_CLASS,
      placement: { kind: "point", position: at(-30, -30), rotationDeg: 0 }, size: { widthMm: 300, depthMm: 300 }, values: set(transfer.values),
    } as Command,
  ];
}

/** The views and the sheet. */
export function showcaseHipBracesSheet(): readonly Command[] {
  const ids = HIP_BRACE_IDS;
  const show = { groupDisplay: { [HIP_BRACE_GROUP]: "show" as const } };
  const members = [...ids.footings, ...ids.walls, ids.partition, ids.roof, ids.framing, ids.transfer];
  return [
    { type: "create_group", groupId: HIP_BRACE_GROUP, name: "S-662 Hip Braces", description: "A synthetic hip roof on a ridge board; shown only on S-662.", defaultVisibility: "hide" },
    { type: "assign_elements_to_group", groupId: HIP_BRACE_GROUP, ids: members },
    { type: "create_view", viewId: ids.plan, name: "Hip Roof on a Ridge Board, Plan", viewType: "floor_plan", crop: { min: at(-48, -48), max: at(W + 48, D + 48) }, props: { ...show, discipline: "structure", level: "Level 1", scale: 48, detailLevel: "medium" } },
    { type: "create_view", viewId: ids.threeD, name: "Hip Roof on a Ridge Board, 3D", viewType: "three_d", crop: { min: at(-24, -24), max: at(W + 24, D + 24) }, props: { ...show, discipline: "structure", scale: 96 } },
    { type: "set_3d_crop_box", viewId: ids.threeD, box: { center: { ...at(W / 2, D / 2), z: 8 * FT }, halfSize: { x: 17 * FT, y: 12 * FT, z: 9 * FT }, rotationDeg: 0 } },
    { type: "create_sheet", sheetId: HIP_BRACE_SHEET, number: "S-662", name: "HIPS ON A RIDGE BOARD", discipline: "structure", group: "Structural", sortOrder: 367.88 },
    { type: "place_viewport", viewportId: "vp-s662-plan", sheetId: HIP_BRACE_SHEET, viewId: ids.plan, center: { x: 140, y: 140 } },
    { type: "place_viewport", viewportId: "vp-s662-3d", sheetId: HIP_BRACE_SHEET, viewId: ids.threeD, center: { x: 140, y: 440 } },
    {
      type: "add_field_block", itemId: "calc-s662-schedule", sheetId: HIP_BRACE_SHEET, at: { x: 268, y: 24 }, textSize: 1.4,
      block: { template: "Gravity load path schedule", subjectId: ids.transfer, title: "HIP ROOF LOAD TO ITS WALLS AND BRACES (NOT A DESIGN)", calc: { template: GRAVITY_TRANSFER_SHEET_ID, options: { memberRows: 0 } } },
    },
    {
      type: "create_text_note", itemId: "note-s662-basis", ownerId: HIP_BRACE_SHEET, at: { x: 585, y: 30 }, width: 190, textSize: 2.1,
      paragraphs: [
        { runs: [{ text: "HIPS ON A RIDGE BOARD", bold: true }] },
        { runs: [{ text: "1. A RIDGE BOARD HOLDS NOTHING UP. EACH HIP THAT MEETS IT NEEDS ITS TOP BRACED DOWN TO A WALL." }] },
        { runs: [{ text: "2. H1 AND H2 ARE STATED BRACED TO THE PARTITION, WHICH CARRIES THEIR TOPS. H3 AND H4 HAVE NO BRACE STATED, AND THE CHECK SAYS WHAT EACH WOULD TAKE." }] },
        { runs: [{ text: "3. THE BRACE ITSELF IS NOT DRAWN, SIZED OR CHECKED." }] },
        { runs: [{ text: "SYNTHETIC LOADS. NOT FOR CONSTRUCTION." }] },
      ],
    },
  ];
}
