// SPDX-License-Identifier: Apache-2.0
import type { Command, ModelState } from "@permitzip/bim-kernel";
import {
  CONNECTOR_CATEGORY, CONNECTOR_CLASS, CONNECTOR_SHEET_ID, connectorOptions, connectorSettingValues, ROOF_UPLIFT_CATEGORY, ROOF_UPLIFT_CLASS, ROOF_UPLIFT_SHEET_ID, roofUpliftOf, roofUpliftValues,
  type ConnectorConnection, type ConnectorProduct,
} from "@permitzip/bim-pack-structural";
import { GRAVITY_TRANSFER_GROUP, GRAVITY_TRANSFER_IDS } from "./showcase-gravity-transfer";

/**
 * S-620: wind uplift on S-611's two-story house, carried from the rafters
 * down the gravity path to the footings, and the connectors checked for it
 * (structural.roofUplift, structural.connectors).
 *
 * Two real findings show: the ridge posts stand on the second floor, and
 * the uplift on the footings is more than what holds them before their own
 * weight. Every pressure, dead load and product is made up. It adds an uplift
 * set and a connector set to S-611's house, seen only here.
 */
const FT = 304.8;
const X0 = 880_000;
const Y0 = 820_000;
const at = (xFt: number, yFt: number) => ({ x: X0 + xFt * FT, y: Y0 + yFt * FT });
const SYN = "Synthetic Showcase value";

export const ROOF_UPLIFT_SHEET_S620 = "sheet-s620-roof-uplift";
export const ROOF_UPLIFT_GROUP = "group-s620-roof-uplift";
export const ROOF_UPLIFT_IDS = { uplift: "s620-roof-uplift", set: "s620-connectors", plan: "view-s620-plan-l2" } as const;
const ids = ROOF_UPLIFT_IDS;
const house = GRAVITY_TRANSFER_IDS;

const ok = (r: { readonly values: Readonly<Record<string, string | null>> } | { readonly refused: string }): Record<string, string> => {
  if ("refused" in r) throw new Error(`S-620: ${r.refused}`);
  return Object.fromEntries(Object.entries(r.values).flatMap(([k, v]) => (v === null ? [] : [[k, v]])));
};
const [south = "", north = ""] = house.upperWalls;
const [southBelow = "", northBelow = ""] = house.lowerWalls;
const uplift = () => ok(roofUpliftValues({
  gravityTransfer: house.transfer, basis: "asd",
  cases: [
    { name: "W1", roofs: [{ framing: house.roofFraming, psf: 24, source: `${SYN}: whole roof` }] },
    { name: "W2 EDGE", roofs: [{ framing: house.roofFraming, psf: 18, source: `${SYN}: whole roof` }, { framing: house.roofFraming, psf: 48, source: `${SYN}: west edge zone`, members: ["R1-f0", "R2-f0", "R3-f0"] }] },
  ],
  resistingDead: [{ framing: house.roofFraming, psf: 8, source: `${SYN}: least roof dead load` }],
  wallWeight: [south, north, southBelow, northBelow].map((wall) => ({ wall, plf: 64, source: `${SYN}: 8 psf wall` })),
}));
const product = (model: string, use: "roof_to_wall" | "strap" | "tie", lb: number, count: number): ConnectorProduct => ({
  origin: "engineer", model, source: SYN, use: [use], basis: "asd", capacities: [{ direction: "up", lb, duration: 1.6 }], fasteners: [{ into: "each member", type: "8d x 1-1/2 in", count }], limits: { slopeDeg: 45 },
});
const library = { "RAFTER TIE": product("SYN-T400", "roof_to_wall", 400, 10), STRAP: product("SYN-S900", "strap", 900, 12), "SOLE TIE": product("SYN-P600", "tie", 600, 8) };
const values = (connections: readonly ConnectorConnection[]) => ok(connectorSettingValues({
  scope: { gravityTransfer: house.transfer, roofUplift: ids.uplift, duration: { floor_live: 1, roof_live: 1.25, snow: 1.15, lateral: 1.6, source: "NDS Table 2.3.2" } }, library, connections,
}));
const component = (elementId: string, category: string, classId: string, y: number, v: Record<string, string>): Command =>
  ({ type: "create_element", elementId, levelId: "L2", kind: "component", category, classId, placement: { kind: "point", position: at(-4, y), rotationDeg: 0 }, size: { widthMm: 300, depthMm: 300 }, values: v } as Command);

export function showcaseRoofUplift(): readonly Command[] {
  return [component(ids.uplift, ROOF_UPLIFT_CATEGORY, ROOF_UPLIFT_CLASS, 4, uplift()), component(ids.set, CONNECTOR_CATEGORY, CONNECTOR_CLASS, 2, values([]))];
}

/** The connections the uplift needs on the house as it now is, each chosen as the kit does it. */
export function showcaseRoofUpliftConnectors(m: ModelState): readonly Command[] {
  const el = m.elements[ids.set];
  const up = m.elements[ids.uplift];
  const read = up ? roofUpliftOf(m.elements, up) : null;
  if (!el || !read) throw new Error("S-620: no uplift set");
  const eaves = read.joints.filter((j) => j.kind === "member_end" && (j.to.id === south || j.to.id === north));
  const end = eaves[0]?.id.endsWith("/a") ? "a" as const : "b" as const;
  const connections: ConnectorConnection[] = [
    { id: "UP1", at: { framing: house.roofFraming, members: [...new Set(eaves.map((j) => j.id.split("/")[1] ?? ""))], end }, product: "RAFTER TIE" },
    { id: "UP2", at: { uplift: ids.uplift, walls: [south, north], end: "top" }, product: "STRAP" },
    // The strap from the upper studs over the floor's rim to the lower ones.
    { id: "UP3", at: { uplift: ids.uplift, walls: [south, north], end: "base" }, product: "STRAP" },
    { id: "UP4", at: { uplift: ids.uplift, walls: [southBelow, northBelow], end: "base" }, product: "SOLE TIE", anchorage: { basis: "asd", up: 700, source: SYN } },
  ];
  const copied: ModelState = { ...m, elements: { ...m.elements, [ids.set]: { ...el, values: values(connections) } as typeof el } };
  return [{ type: "set_element_values", elementIds: [ids.set], values: values(connections.map((c) => {
    const signature = connectorOptions(copied.elements, copied.elements[ids.set] ?? el, c.id)?.find((o) => o.productId === c.product)?.signature;
    return { ...c, ...(signature ? { chosenFor: signature } : {}) };
  })) } as Command];
}

export function showcaseRoofUpliftSheet(): readonly Command[] {
  const sheetId = ROOF_UPLIFT_SHEET_S620;
  const show = { groupDisplay: { [GRAVITY_TRANSFER_GROUP]: "show" as const, [ROOF_UPLIFT_GROUP]: "show" as const } };
  const block = (itemId: string, x: number, y: number, template: string, subjectId: string, title: string, calc: string, textSize: number): Command =>
    ({ type: "add_field_block", itemId, sheetId, at: { x, y }, textSize, block: { template, subjectId, title, calc: { template: calc } } } as Command);
  return [
    { type: "create_group", groupId: ROOF_UPLIFT_GROUP, name: "S-620 Roof Uplift", description: "Synthetic wind uplift on S-611's house and the connectors checked for it; shown only on S-620.", defaultVisibility: "hide" },
    { type: "assign_elements_to_group", groupId: ROOF_UPLIFT_GROUP, ids: [ids.uplift, ids.set] },
    {
      type: "create_view", viewId: ids.plan, name: "Uplift Down the Second Story Walls", viewType: "floor_plan", crop: { min: at(-3, -3), max: at(27, 27) },
      props: { ...show, hiddenElementIds: [house.transfer, house.roofFraming, house.roof, ids.set], discipline: "structure", level: "Level 2", scale: 32, detailLevel: "medium" },
    } as Command,
    { type: "create_sheet", sheetId, number: "S-620", name: "ROOF UPLIFT LOAD PATH", discipline: "structure", group: "Structural", sortOrder: 367.999755859375 },
    { type: "place_viewport", viewportId: "vp-s620-plan", sheetId, viewId: ids.plan, center: { x: 172, y: 176 } },
    block("calc-s620-uplift", 340, 24, "Roof uplift load path", ids.uplift, "ROOF UPLIFT, RAFTERS TO FOOTINGS (SYNTHETIC)", ROOF_UPLIFT_SHEET_ID, 1.6),
    block("calc-s620-connectors", 505, 24, "Wood connector schedule and checks", ids.set, "CONNECTORS CHECKED FOR THE UPLIFT (SYNTHETIC)", CONNECTOR_SHEET_ID, 1.6),
    {
      type: "create_text_note", itemId: "note-s620-basis", ownerId: sheetId, at: { x: 30, y: 360 }, width: 280, textSize: 2.1,
      paragraphs: [{ runs: [{ text: "HOW THE UPLIFT GETS DOWN", bold: true }] }, ...[
        "1. THE ENGINEER STATES THE UPLIFT ON THE ROOF AND THE DEAD LOAD THEY ALLOW AGAINST IT. THE PROGRAM WORKS OUT NO WIND PRESSURE.",
        "2. IT GOES DOWN THE SAME MEMBERS, WALLS AND POSTS THE GRAVITY LOADS USE. A HEADER TAKES IT TO ITS JAMBS.",
        "3. A CROSS MARKS EACH STUD LINE THAT IS PULLED UP. LARGE CROSSES ARE JAMBS AND POSTS.",
        "4. NOT ADDED HERE: OVERTURNING OF SHEAR WALLS, AND FORCES ACROSS THE GRAIN.",
        "MADE-UP LOADS AND PRODUCTS. NOT FOR CONSTRUCTION.",
      ].map((text) => ({ runs: [{ text }] }))],
    } as Command,
  ];
}
