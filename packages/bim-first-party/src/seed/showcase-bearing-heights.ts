// SPDX-License-Identifier: Apache-2.0
import type { Command, Vec2 } from "@permitzip/bim-kernel";
import { CFS_DECK_SHEET_ID, CFS_FLOOR_CATEGORY, CFS_FLOOR_CLASS, cfsDeckValues, type CfsFloorSettingsInput } from "@permitzip/bim-pack-structural";

/**
 * S-551: a steel floor whose walls don't all meet it.
 *
 * Three bays of the same 10 in joists. In bay A both walls stand at the joists' underside and the floor is framed. In bay B
 * the east wall stops 2 in short, so nothing bears on it: the schedule gives its top, the height needed and the gap, and
 * the framing stays incomplete. In bay C a concrete core goes on up past the joists. It carries nothing itself: they sit on
 * a ledger modeled at its face, and the ledger is what is listed. Synthetic, far outside the campus, in its own group shown only on S-551.
 */

const IN = 25.4;
const FT = 304.8;
const X0 = 940_000;
const Y0 = 1_120_000;
const at = (xIn: number, yIn: number): Vec2 => ({ x: X0 + xIn * IN, y: Y0 + yIn * IN });
const SYN = "Synthetic: stated by the engineer for this sheet";
/** The underside of a 10 in joist under a 3/4 in deck at Level 2, 12 ft up. */
const UNDER = 144 - 10.75;
const LEDGER = "s551-ledger-C";

export const BEARING_HEIGHTS_GROUP = "group-s551-bearing-heights";
export const BEARING_HEIGHTS_SHEET = "sheet-s551";
export const BEARING_HEIGHTS_VIEWS = { plan: "view-s551-plan", A: "view-s551-a", B: "view-s551-b", C: "view-s551-c" } as const;
/** Bay A's set is `s551-set-A`, on walls `s551-w-west-A` and `s551-w-east-A`. Bay C's east wall is the core, and its ledger is `s551-ledger-C`. */
const BAYS = [
  { bay: "A", x: 0, short: 0, title: "Bay A: both walls at the joists" },
  { bay: "B", x: 240, short: 2, title: "Bay B: east wall 2 in low" },
  { bay: "C", x: 480, short: 0, title: "Bay C: ledger on a concrete core" },
] as const;

export function showcaseBearingHeights(): readonly Command[] {
  const show = { [BEARING_HEIGHTS_GROUP]: "show" as const };
  const ids: string[] = [];
  const members: Command[] = [];
  const views: Command[] = [];
  for (const [i, { bay, x, short, title }] of BAYS.entries()) {
    const [west, east, deck, set] = [`s551-w-west-${bay}`, `s551-w-east-${bay}`, `s551-deck-${bay}`, `s551-set-${bay}`];
    const core = bay === "C";
    const wall = (elementId: string, xIn: number, heightIn: number, thickIn = 5.5): Command => ({
      type: "create_element", elementId, levelId: "L1", kind: "wall", ...(elementId === east && core ? { material: "concrete" as const } : {}), placement: { kind: "line", start: at(xIn, 0), end: at(xIn, 120) }, size: { heightMm: heightIn * IN, thicknessMm: thickIn * IN }, values: { mark: elementId.toUpperCase() },
    } as Command);
    const input: CfsFloorSettingsInput = {
      kind: "floor", hostId: deck,
      design: {
        method: "ASD", combination: "D + L", loadSource: SYN, fyKsi: 50, fuKsi: 65, materialSource: "Synthetic: Grade 50 steel as stated", steadyPsf: 12, patternPsf: 40,
        service: { steadyPsf: 0, patternPsf: 40, spanOver: 360, source: SYN }, bracing: { topIn: "held", bottomIn: 84, source: SYN },
      },
      layout: { joist: "1000S162-54", rim: "1000T200-54", spacingMm: 16 * IN, directionDeg: 0, supports: [west, core ? LEDGER : east], coating: "G60" },
    };
    const out = cfsDeckValues(input);
    if ("refused" in out) throw new Error(`${set}: ${out.refused}`);
    ids.push(west, east, deck, set, ...(core ? [LEDGER] : []));
    members.push(
      wall(west, x + 2.75, UNDER), core ? wall(east, x + 192 + 6, UNDER + 60, 12) : wall(east, x + 189.25, UNDER - short),
      ...(core ? [
        { type: "create_element", elementId: LEDGER, levelId: "L2", kind: "beam", placement: { kind: "line", start: at(x + 190, 0), end: at(x + 190, 120) }, size: { widthMm: 4 * IN, depthMm: 6 * IN }, baseOffsetMm: -10.75 * IN, values: { mark: "S551 LEDGER" } } as Command,
      ] : []),
      { type: "create_element", elementId: deck, levelId: "L2", kind: "slab", placement: { kind: "area", outline: [at(x, 0), at(x + 192, 0), at(x + 192, 120), at(x, 120)] }, size: { thicknessMm: 0.75 * IN }, values: { mark: `S551 DECK ${bay}` } } as Command,
      {
        type: "create_element", elementId: set, levelId: "L2", kind: "component", category: CFS_FLOOR_CATEGORY, classId: CFS_FLOOR_CLASS, placement: { kind: "point", position: at(x + 96, 60), rotationDeg: 0 },
        size: { widthMm: 300, depthMm: 300 }, values: Object.fromEntries(Object.entries(out.values).filter(([, v]) => v !== null)),
      } as Command,
    );
    const viewId = BEARING_HEIGHTS_VIEWS[bay];
    views.push(
      {
        type: "create_view", viewId, name: title, viewType: "section", crop: { min: { x: 0, y: 8.4 * FT }, max: { x: 5 * FT, y: 12.75 * FT } },
        props: { scale: 16, discipline: "structure", detailLevel: "fine", groupDisplay: show, hiddenElementIds: [deck], section: { start: at(x + 150, 60), end: at(x + 210, 60), depthMm: 3 * FT, direction: 1, referencingViewId: BEARING_HEIGHTS_VIEWS.plan } },
      } as Command,
      { type: "place_viewport", viewportId: `vp-s551-${bay.toLowerCase()}`, sheetId: BEARING_HEIGHTS_SHEET, viewId, center: { x: 78 + i * 126, y: 330 } },
      ...(bay === "A" ? [] : [{
        type: "add_field_block", itemId: `calc-s551-${bay}`, sheetId: BEARING_HEIGHTS_SHEET, at: { x: 365 + (i - 1) * 215, y: 24 }, textSize: 1.4,
        block: { template: "Steel floor or roof framing schedule and checks", subjectId: set, title: `BAY ${bay} STEEL FLOOR FRAMING (SYNTHETIC)`, calc: { template: CFS_DECK_SHEET_ID } },
      } as Command]),
    );
  }
  return [
    ...members,
    { type: "create_group", groupId: BEARING_HEIGHTS_GROUP, name: "S-551 Bearing wall heights", description: "Steel floors on walls at, below and above their joists, shown only on S-551.", defaultVisibility: "hide" },
    { type: "assign_elements_to_group", ids, groupId: BEARING_HEIGHTS_GROUP },
    { type: "create_view", viewId: BEARING_HEIGHTS_VIEWS.plan, name: "Steel floors on their walls", viewType: "floor_plan", crop: { min: at(-24, -24), max: at(708, 144) }, props: { level: "Level 2", scale: 64, discipline: "structure", detailLevel: "fine", groupDisplay: show } } as Command,
    { type: "create_sheet", sheetId: BEARING_HEIGHTS_SHEET, number: "S-551", name: "BEARING WALL HEIGHTS", discipline: "structure", group: "Structural", sortOrder: 551 },
    { type: "place_viewport", viewportId: "vp-s551-plan", sheetId: BEARING_HEIGHTS_SHEET, viewId: BEARING_HEIGHTS_VIEWS.plan, center: { x: 165, y: 130 } },
    ...views,
    {
      type: "create_text_note", itemId: "note-s551-basis", ownerId: BEARING_HEIGHTS_SHEET, at: { x: 24, y: 430 }, width: 280, textSize: 2.3,
      paragraphs: [
        { runs: [{ text: "WALLS AT, BELOW AND ABOVE THE JOISTS", bold: true }] },
        { runs: [{ text: "1. A WALL CARRIES THE JOISTS WHERE ITS TOP IS WITHIN 13 MM OF THEIR UNDERSIDE." }] },
        { runs: [{ text: "2. BAY B'S EAST WALL IS 2 IN LOW. THE SCHEDULE GIVES ITS TOP, THE HEIGHT NEEDED AND THE GAP. THE FRAMING IS INCOMPLETE." }] },
        { runs: [{ text: "3. BAY C'S CONCRETE CORE GOES ON UP PAST THE JOISTS AND CARRIES NOTHING ITSELF. THEY SIT ON A LEDGER MODELED AT ITS FACE. WHAT ANCHORS THE LEDGER TO THE CORE IS NOT WORKED OUT HERE." }] },
        { runs: [{ text: "SYNTHETIC LOADS. NOT FOR CONSTRUCTION." }] },
      ],
    },
  ];
}
