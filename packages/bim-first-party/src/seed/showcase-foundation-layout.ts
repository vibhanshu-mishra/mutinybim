// SPDX-License-Identifier: Apache-2.0
import type { Command } from "@permitzip/bim-kernel";
import { buttsText, CONCRETE_QUANTITY_SUMMARY, FOOTING_BUTTS_KEY, FOOTING_SCHEDULE, FOUNDATION_FOR_KEY, planFoundation, STRUCT_STEM_WALL_CLASS, WALL_MARK_KEY, WALL_MATERIAL_ID, WALL_SUPPORT_KEY, WALL_SUPPORT_MODE_KEY, type FoundationPlanInputs } from "@permitzip/bim-pack-structural";

/**
 * S-617: a house's foundation laid out from the walls and posts named as
 * bearing (structural.layFoundation). Strips that butt at corners and tees, 8
 * in stem walls, two pads with pedestals, and a footing that steps down 6 in
 * under a garden wall. The closet partition isn't named, so nothing is under
 * it. The schedule and the concrete summary read the elements themselves.
 *
 * 36 ft x 24 ft, far from the campus, beside S-616. Every size is synthetic.
 */
const IN = 25.4;
const FT = 304.8;
const X0 = 970_000;
const Y0 = 820_000;
const at = (x: number, y: number) => ({ x: X0 + x * FT, y: Y0 + y * FT });

export const FOUNDATION_LAYOUT_SHEET = "sheet-s617-foundation";
export const FOUNDATION_LAYOUT_GROUP = "group-s617-foundation";
export const FOUNDATION_LAYOUT_VIEWS = { plan: "view-s617-plan", section: "view-s617-section", threeD: "view-s617-3d", footings: "view-s617-footings", concrete: "view-s617-concrete" } as const;

type P = readonly [number, number];
/** The walls named as bearing, with each footing's top below Level 1, in inches. */
const BEARING: readonly { readonly key: string; readonly from: P; readonly to: P; readonly topIn: number }[] = [
  { key: "south", from: [0, 0], to: [36, 0], topIn: -24 },
  { key: "east", from: [36, 0], to: [36, 24], topIn: -24 },
  { key: "north", from: [36, 24], to: [0, 24], topIn: -24 },
  { key: "west", from: [0, 24], to: [0, 0], topIn: -24 },
  { key: "middle", from: [20, 0], to: [20, 24], topIn: -24 },
  { key: "garden", from: [36, 0], to: [40, 0], topIn: -24 },
  { key: "lower", from: [40, 0], to: [46, 0], topIn: -30 },
];
const POSTS: readonly { readonly key: string; readonly at: P }[] = [{ key: "inner", at: [28, 12] }, { key: "porch", at: [10, -8] }];
const wallId = (key: string) => `s617-w-${key}`;
const postId = (key: string) => `s617-p-${key}`;

export const FOUNDATION_LAYOUT_IDS = {
  walls: BEARING.map((w) => wallId(w.key)),
  partition: wallId("closet"),
  posts: POSTS.map((p) => postId(p.key)),
  strips: BEARING.map((w) => `s617-f-${w.key}`),
  stems: BEARING.map((w) => `s617-s-${w.key}`),
  pads: POSTS.map((p) => `s617-f-${p.key}`),
  pedestals: POSTS.map((p) => `s617-d-${p.key}`),
  get footings(): readonly string[] { return [...this.strips, ...this.pads]; },
} as const;
const ids = FOUNDATION_LAYOUT_IDS;

/** What the layout is asked for: every size and elevation stated. */
export const FOUNDATION_LAYOUT_INPUTS: FoundationPlanInputs = {
  walls: BEARING.map((w) => ({
    wall: { id: wallId(w.key), label: `${w.key} wall`, start: at(...w.from), end: at(...w.to), thicknessMm: 5.5 * IN, baseMm: 0 },
    strip: { widthMm: 16 * IN, thicknessMm: 8 * IN, topMm: w.topIn * IN },
    stem: { thicknessMm: 8 * IN },
  })),
  columns: POSTS.map((p) => ({
    column: { id: postId(p.key), label: `${p.key} post`, at: at(...p.at), rotationDeg: 0, baseMm: 0 },
    pad: { widthMm: 48 * IN, depthMm: 48 * IN, thicknessMm: 12 * IN, topMm: -24 * IN },
    pedestal: { widthMm: 12 * IN, depthMm: 12 * IN },
  })),
};

/** The walls and posts, and the foundation planned under them, as ordinary elements. */
export function showcaseFoundationLayout(): readonly Command[] {
  const plan = planFoundation(FOUNDATION_LAYOUT_INPUTS);
  if (!plan.complete) throw new Error(`S-617: ${plan.findings.map((f) => f.message).join(" ")}`);
  const made = (host: string) => host.replace(/^s617-[wp]-/, "s617-f-");
  const mark = (host: string, letter: string, hosts: readonly string[]) => `S617-${letter}${hosts.indexOf(host) + 1}`;
  const wall = (elementId: string, a: P, b: P): Command => ({ type: "create_element", elementId, levelId: "L1", kind: "wall", placement: { kind: "line", start: at(...a), end: at(...b) }, size: { thicknessMm: 5.5 * IN, heightMm: 9 * FT } } as Command);
  const component = (elementId: string, category: string, classId: string, position: { x: number; y: number }, rotationDeg: number, widthMm: number, depthMm: number, baseOffsetMm: number, values: Record<string, string | number>): Command =>
    ({ type: "create_element", elementId, levelId: "L1", kind: "component", category, classId, placement: { kind: "point", position, rotationDeg }, size: { widthMm, depthMm }, baseOffsetMm, values } as Command);
  return [
    ...BEARING.map((w) => wall(wallId(w.key), w.from, w.to)), wall(ids.partition, [0, 10], [8, 10]),
    ...POSTS.map((p): Command => ({ type: "create_element", elementId: postId(p.key), levelId: "L1", kind: "column", material: "wood", placement: { kind: "point", position: at(...p.at) }, size: { widthMm: 5.5 * IN, depthMm: 5.5 * IN, heightMm: 9 * FT } } as Command)),
    ...plan.pads.map((p) => component(made(p.hostId), "footing", "struct.footing_pad", p.at, p.rotationDeg, p.widthMm, p.depthMm, p.topMm, { "struct.footing_thickness_mm": p.thicknessMm, [FOUNDATION_FOR_KEY]: p.hostId, mark: mark(p.hostId, "P", ids.posts) })),
    ...plan.strips.map((s) => component(made(s.hostId), "footing", "struct.footing", { x: (s.start.x + s.end.x) / 2, y: (s.start.y + s.end.y) / 2 }, s.rotationDeg, s.lengthMm, s.widthMm, s.topMm, {
      "struct.footing_thickness_mm": s.thicknessMm, [FOUNDATION_FOR_KEY]: s.hostId, mark: mark(s.hostId, "F", ids.walls), ...(s.buttsTo.length ? { [FOOTING_BUTTS_KEY]: buttsText({ pads: s.buttsTo.map(made), tolMm: 1 }) } : {}),
    })),
    ...plan.stems.map((s): Command => ({
      type: "create_element", elementId: s.hostId.replace("s617-w-", "s617-s-"), levelId: "L1", kind: "wall", classId: STRUCT_STEM_WALL_CLASS, placement: { kind: "line", start: s.start, end: s.end }, size: { thicknessMm: s.thicknessMm, heightMm: s.heightMm },
      baseSurface: { to: "floor", elementId: made(s.hostId), face: "top" }, values: { "material.id": WALL_MATERIAL_ID, [WALL_SUPPORT_KEY]: made(s.hostId), [WALL_SUPPORT_MODE_KEY]: "associative", [WALL_MARK_KEY]: mark(s.hostId, "S", ids.walls) },
    } as Command)),
    ...plan.pedestals.map((p) => component(p.hostId.replace("s617-p-", "s617-d-"), "pedestal", "struct.pedestal", p.at, p.rotationDeg, p.widthMm, p.depthMm, p.baseMm, { "struct.pedestal_height_mm": p.heightMm, [FOUNDATION_FOR_KEY]: p.hostId, mark: mark(p.hostId, "D", ids.posts) })),
  ];
}

export function showcaseFoundationLayoutSheet(): readonly Command[] {
  const V = FOUNDATION_LAYOUT_VIEWS;
  const show = { groupDisplay: { [FOUNDATION_LAYOUT_GROUP]: "show" as const } };
  const above = [...ids.walls, ids.partition, ...ids.posts];
  const only = { path: "group_id", op: "equals", value: FOUNDATION_LAYOUT_GROUP } as const;
  const vp = (id: string, viewId: string, x: number, y: number): Command => ({ type: "place_viewport", viewportId: `vp-s617-${id}`, sheetId: FOUNDATION_LAYOUT_SHEET, viewId, center: { x, y } });
  return [
    { type: "create_group", groupId: FOUNDATION_LAYOUT_GROUP, name: "S-617 House Foundation", description: "A synthetic house and the foundation laid out under its named bearing walls and posts; shown only on S-617.", defaultVisibility: "hide" },
    { type: "assign_elements_to_group", groupId: FOUNDATION_LAYOUT_GROUP, ids: [...above, ...ids.footings, ...ids.stems, ...ids.pedestals] },
    { type: "create_view", viewId: V.plan, name: "House Foundation Plan", viewType: "floor_plan", crop: { min: at(-4, -12), max: at(49, 27) }, props: { ...show, hiddenElementIds: above.filter((id) => id !== ids.partition), discipline: "structure", level: "Level 1", scale: 48, detailLevel: "medium" } } as Command,
    {
      type: "create_view", viewId: V.section, name: "Along the South and Garden Walls", viewType: "section", crop: { min: { x: 0, y: -4 * FT }, max: { x: 50 * FT, y: 2 * FT } },
      props: { ...show, discipline: "structure", scale: 48, section: { start: at(-2, -2), end: at(48, -2), depthMm: 3 * FT, direction: 1, referencingViewId: V.plan, showInDisciplines: ["structure"] } },
    } as Command,
    { type: "create_view", viewId: V.threeD, name: "House Foundation, 3D", viewType: "three_d", crop: { min: at(-4, -12), max: at(48, 27) }, props: { ...show, scale: 64, hiddenElementIds: above } } as Command,
    { type: "set_3d_crop_box", viewId: V.threeD, box: { center: { ...at(22, 8), z: -1 * FT }, halfSize: { x: 27 * FT, y: 19 * FT, z: 4 * FT }, rotationDeg: 0 } },
    { type: "create_view", viewId: V.footings, name: "House Footing Schedule", viewType: "schedule", props: { discipline: "structure", scheduleV2: { ...FOOTING_SCHEDULE, name: "HOUSE FOOTINGS", columns: FOOTING_SCHEDULE.columns.filter((c) => !c.id.startsWith("gravity_")), filters: [only] } } } as Command,
    { type: "create_view", viewId: V.concrete, name: "House Foundation Concrete", viewType: "schedule", props: { discipline: "structure", scheduleV2: { ...CONCRETE_QUANTITY_SUMMARY, filters: [...CONCRETE_QUANTITY_SUMMARY.filters, only] } } } as Command,
    { type: "create_sheet", sheetId: FOUNDATION_LAYOUT_SHEET, number: "S-617", name: "HOUSE FOUNDATION LAYOUT", discipline: "structure", group: "Structural", sortOrder: 367.998046875 },
    vp("plan", V.plan, 195, 150), vp("section", V.section, 195, 340), vp("3d", V.threeD, 555, 340), vp("footings", V.footings, 480, 75), vp("concrete", V.concrete, 480, 190),
    {
      type: "create_text_note", itemId: "note-s617-basis", ownerId: FOUNDATION_LAYOUT_SHEET, at: { x: 620, y: 24 }, width: 160, textSize: 2.1,
      paragraphs: [{ runs: [{ text: "FOUNDATION LAID OUT FROM NAMED WALLS AND POSTS", bold: true }] }, ...[
        "1. ONLY THE WALLS AND POSTS THE ENGINEER NAMES AS BEARING GET A FOOTING. THE CLOSET PARTITION SHOWN ON THE PLAN ISN'T NAMED, SO NOTHING IS UNDER IT.",
        "2. AT EACH CORNER AND TEE ONE STRIP RUNS THROUGH AND THE OTHERS BUTT TO IT, SO CONCRETE IS COUNTED ONCE.",
        "3. STEM WALLS STAND ON THEIR STRIPS AND FOLLOW THEM. THE GARDEN FOOTING STEPS DOWN 6 IN; THE STEP IS THE ENGINEER'S TO DETAIL.",
        "4. NO SOIL OR LOADS ARE GIVEN ON THIS SHEET, SO NOTHING IS CHECKED FOR STRENGTH. FROST DEPTH AND SETTLEMENT ARE NOT CHECKED.",
        "SYNTHETIC SIZES. NOT FOR CONSTRUCTION.",
      ].map((text) => ({ runs: [{ text }] }))],
    } as Command,
  ];
}
