// SPDX-License-Identifier: Apache-2.0
import type { Command } from "@permitzip/bim-kernel";

/**
 * A-1198: the same five notes beside the same wall base, once with the usual leaders (a level landing, then a diagonal) and once with
 * `route: "square"`, whose legs run only level and upright. Drafted, synthetic, and not a detail to build from.
 */
export const SQUARE_LEADERS_SHEET = "sheet-a1198";
const SCALE = 8;
const NOTE_X = 520;
const LANDING = 0.18 * 25.4 * SCALE;
/** What each note names, top note first, and the middle of its first line. */
const NOTES = [
  { text: "SHEATHING", to: { x: 140, y: 470 } },
  { text: "STUD", to: { x: 205, y: 400 } },
  { text: "GYPSUM BOARD", to: { x: 272, y: 330 } },
  { text: "BOTTOM TRACK", to: { x: 330, y: 215 } },
  { text: "SLAB", to: { x: 420, y: 90 } },
] as const;

function detail(viewId: string, name: string, square: boolean): readonly Command[] {
  const rect = (id: string, x0: number, y0: number, x1: number, y1: number): Command =>
    ({ type: "add_drawing_item", itemId: `${viewId}-${id}`, ownerId: viewId, shape: "rect", points: [{ x: x0, y: y0 }, { x: x1, y: y1 }] });
  return [
    { type: "create_view", viewId, name, viewType: "detail", crop: { min: { x: 20, y: 0 }, max: { x: 860, y: 640 } }, props: { scale: SCALE, discipline: "architecture" } },
    rect("slab", 60, 40, 470, 160), rect("sheathing", 125, 160, 155, 600), rect("stud", 155, 160, 257, 600), rect("board", 257, 160, 287, 600), rect("track", 287, 175, 375, 255),
    ...NOTES.map(({ text, to }, i): Command => {
      const y = 610 - i * 60;
      return {
        type: "create_text_note", itemId: `${viewId}-note-${i + 1}`, ownerId: viewId, at: { x: NOTE_X, y }, width: 36, paragraphs: [{ runs: [{ text }] }],
        leaders: [square ? { to, arrow: "filled_arrow", route: "square" } : { to, arrow: "filled_arrow", elbow: { x: NOTE_X - LANDING, y: y - 12 } }],
      };
    }),
  ];
}

export function showcaseSquareLeaders(): readonly Command[] {
  return [
    ...detail("view-a1198-usual", "Usual leaders", false),
    ...detail("view-a1198-square", "Square leaders", true),
    { type: "create_sheet", sheetId: SQUARE_LEADERS_SHEET, number: "A-1198", name: "SQUARE LEADERS", discipline: "architecture", group: "Architectural", sortOrder: 1198 },
    { type: "place_viewport", viewportId: "vp-a1198-usual", sheetId: SQUARE_LEADERS_SHEET, viewId: "view-a1198-usual", center: { x: 180, y: 260 }, scale: SCALE },
    { type: "place_viewport", viewportId: "vp-a1198-square", sheetId: SQUARE_LEADERS_SHEET, viewId: "view-a1198-square", center: { x: 440, y: 260 }, scale: SCALE },
    {
      type: "create_text_note", itemId: "a1198-note", ownerId: SQUARE_LEADERS_SHEET, at: { x: 45, y: 55 }, width: 560,
      paragraphs: [
        { runs: [{ text: "SQUARE LEADERS", bold: true }] },
        { runs: [{ text: "The notes and what they point at are the same in both. A square leader runs only level and upright. Its path is chosen when the view is drawn, clear of the other notes and leaders where a square path is, and again when a note moves." }] },
        { runs: [{ text: "Script: drafting.calloutStack(ctx, { leaders: \"square\", ... }), or drafting.leaderRouting(ctx, { view, note, route: \"square\" }) for a note already drawn. Synthetic, not for construction." }] },
      ],
    },
  ];
}
