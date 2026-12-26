// SPDX-License-Identifier: Apache-2.0
import type { Command } from "@permitzip/bim-kernel";
import { BUILD_GRADING_SURFACE } from "@permitzip/bim-pack-civil";
import { FOUNDATION_DEPTH_CATEGORY, FOUNDATION_DEPTH_CLASS, FOUNDATION_DEPTH_SHEET_ID, foundationDepthValues, FRAMING_KEYS, WALL_FRAMING_CATEGORY, WALL_FRAMING_CLASS } from "@permitzip/bim-pack-structural";
import { FOUNDATION_LAYOUT_GROUP, FOUNDATION_LAYOUT_IDS } from "./showcase-foundation-layout";

/**
 * S-625: how deep S-624's footings bear below sloping ground, against a stated
 * frost depth and the IRC 2021 least depth, and the sill bolts of its north and
 * west walls (structural.foundationDepth). The ground is two surfaces, the
 * undisturbed one falling east under level finished grade; the lower counts.
 *
 * It adds the ground, two framing sets and the review to S-624's house. Every
 * depth is synthetic.
 */
const IN = 25.4;
const FT = 304.8;
const X0 = 970_000;
const Y0 = 820_000;
const at = (x: number, y: number) => ({ x: X0 + x * FT, y: Y0 + y * FT });
const SYN = "Synthetic Showcase value; illustrative only";
const F = FOUNDATION_LAYOUT_IDS;

export const FOUNDATION_DEPTH_SHEET_ID_S618 = "sheet-s618-frost";
export const FOUNDATION_DEPTH_GROUP = "group-s618-frost";
export const FOUNDATION_DEPTH_IDS = {
  review: "s618-depth", undisturbed: "s618-undisturbed", finished: "s618-finished", framing: ["s618-framing-north", "s618-framing-west"], walls: ["s617-w-north", "s617-w-west"],
  plan: "view-s618-plan", section: "view-s618-section",
} as const;
const ids = FOUNDATION_DEPTH_IDS;

export function showcaseFoundationDepth(): readonly Command[] {
  const component = (elementId: string, category: string, classId: string, x: number, y: number, values: Record<string, string | number>): Command =>
    ({ type: "create_element", elementId, levelId: "L1", kind: "component", category, classId, placement: { kind: "point", position: at(x, y), rotationDeg: 0 }, size: { widthMm: 300, depthMm: 300 }, values } as Command);
  const ground = (id: string, name: string, role: string, west: number, east: number): Command => {
    // An add-on's command: it has a type like any other, and Civil checks the rest when it runs.
    const command: { readonly type: string } & Readonly<Record<string, unknown>> = {
      type: BUILD_GRADING_SURFACE, id, name, role, levelId: "L1", featureLineIds: [], // left out, it takes in the campus grading too
      spotPoints: ([[-8, -14, west], [52, -14, east], [52, 32, east], [-8, 32, west]] as const).map(([x, y, z]) => ({ xMm: at(x, y).x, yMm: at(x, y).y, elevationMm: z * IN })),
    };
    return command as Command;
  };
  const encoded = foundationDepthValues({
    frost: { depthIn: 18, status: "confirmed", source: SYN }, jurisdiction: "Synthetic County", geotechnical: SYN, grade: { surfaces: [ids.undisturbed, ids.finished] },
    footings: F.footings.map((id) => id === "s617-f-middle" || id === "s617-f-inner" ? { id, place: "interior" as const, exception: { kind: "heated_space" as const, source: "Synthetic: the space stays heated" } } : { id, place: "exterior" as const }),
    anchors: { rule: "irc", diameterIn: 0.5, embedIn: 7, walls: [...ids.walls] },
  });
  if ("refused" in encoded) throw new Error(`S-625: ${encoded.refused}`);
  return [
    ground(ids.undisturbed, "S-625 undisturbed ground", "existing", -2, -14), ground(ids.finished, "S-625 finished ground", "proposed", -6, -6),
    ...ids.walls.map((wall, i) => component(ids.framing[i] ?? "", WALL_FRAMING_CATEGORY, WALL_FRAMING_CLASS, i === 0 ? 18 : 0, i === 0 ? 24 : 12, {
      [FRAMING_KEYS.wall]: wall, [FRAMING_KEYS.studSize]: "2x6", [FRAMING_KEYS.studSpacing]: 16 * IN, [FRAMING_KEYS.topPlates]: 2, [FRAMING_KEYS.bearing]: "bearing", [FRAMING_KEYS.headerSize]: "2-2x10", [FRAMING_KEYS.jacksPerSide]: 1,
    })),
    component(ids.review, FOUNDATION_DEPTH_CATEGORY, FOUNDATION_DEPTH_CLASS, 18, 8, Object.fromEntries(Object.entries(encoded.values).flatMap(([k, v]) => (v === null ? [] : [[k, v]])))),
  ];
}

export function showcaseFoundationDepthSheet(): readonly Command[] {
  const show = { groupDisplay: { [FOUNDATION_LAYOUT_GROUP]: "show" as const, [FOUNDATION_DEPTH_GROUP]: "show" as const } };
  const sheetId = FOUNDATION_DEPTH_SHEET_ID_S618;
  const above = [...F.walls, F.partition, ...F.posts, ...ids.framing];
  return [
    { type: "create_group", groupId: FOUNDATION_DEPTH_GROUP, name: "S-625 Foundation Depth", description: "The ground, sill bolts and depth review of S-624's synthetic house; shown only on S-625.", defaultVisibility: "hide" },
    { type: "assign_elements_to_group", groupId: FOUNDATION_DEPTH_GROUP, ids: [ids.undisturbed, ids.finished, ...ids.framing, ids.review] },
    { type: "create_view", viewId: ids.plan, name: "Foundation Depth and Sill Bolts", viewType: "floor_plan", crop: { min: at(-3, -11), max: at(49, 27) }, props: { ...show, hiddenElementIds: [...above, ids.undisturbed, ids.finished], discipline: "structure", level: "Level 1", scale: 48, detailLevel: "medium" } } as Command,
    {
      type: "create_view", viewId: ids.section, name: "Across the Footings", viewType: "section", crop: { min: { x: 0, y: -4 * FT }, max: { x: 50 * FT, y: 1 * FT } },
      props: { ...show, hiddenElementIds: [...above, ids.undisturbed, ids.finished], discipline: "structure", scale: 48, section: { start: at(-2, 6), end: at(48, 6), depthMm: 8 * FT, direction: 1, referencingViewId: ids.plan, showInDisciplines: ["structure"] } },
    } as Command,
    { type: "create_sheet", sheetId, number: "S-625", name: "FOUNDATION DEPTH AND SILL BOLTS", discipline: "structure", group: "Structural", sortOrder: 367.9990234375 },
    { type: "place_viewport", viewportId: "vp-s618-plan", sheetId, viewId: ids.plan, center: { x: 190, y: 145 } },
    { type: "place_viewport", viewportId: "vp-s618-section", sheetId, viewId: ids.section, center: { x: 190, y: 330 } },
    {
      type: "add_field_block", itemId: "calc-s618-depth", sheetId, at: { x: 375, y: 24 }, textSize: 2,
      block: { template: "Foundation depth and sill bolts", subjectId: ids.review, title: "FOUNDATION DEPTH (SYNTHETIC)", calc: { template: FOUNDATION_DEPTH_SHEET_ID } },
    } as Command,
    {
      type: "create_text_note", itemId: "note-s618-basis", ownerId: sheetId, at: { x: 640, y: 24 }, width: 140, textSize: 2.1,
      paragraphs: [{ runs: [{ text: "DEPTH MEASURED FROM THE GROUND", bold: true }] }, ...[
        "1. EACH DEPTH IS FROM THE LOWEST GROUND RIGHT BESIDE THE FOOTING, ALL ROUND IT, TO ITS BOTTOM. THE LOWER OF THE UNDISTURBED AND FINISHED GROUND COUNTS.",
        "2. THE ENGINEER STATES THE FROST DEPTH AND WHO CONFIRMED IT. ONE FROM A CLIMATE TABLE IS FOR INFORMATION AND CHECKS NOTHING.",
        "3. AN EXCEPTION, SUCH AS A HEATED SPACE, IS STATED WITH ITS SOURCE. NONE IS ASSUMED.",
        "4. SILL BOLTS FOLLOW IRC 2021 R403.1.6 AND STAY CLEAR OF THE STUDS. THEIR STRENGTH AND SEISMIC NEEDS ARE NOT CHECKED.",
        "SYNTHETIC DEPTHS. NOT FOR CONSTRUCTION.",
      ].map((text) => ({ runs: [{ text }] }))],
    } as Command,
  ];
}
