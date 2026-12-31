// SPDX-License-Identifier: Apache-2.0
import { autoTagReport, planAutoTags, type AutoTagReport, type Command, type ModelState, type Vec2 } from "@permitzip/bim-kernel";

/**
 * S-547 (#446): automatic tagging by mark over members already in the
 * model. The precast bay's beams carry a mark and are tagged. The house's walls have
 * none, so they are left alone and named in the table, which is the report itself.
 */
const SHEET = "sheet-s547-missing-marks";
const TABLE = "view-s547-report";
export const MISSING_MARKS_SHOWCASE_SHEET = SHEET;
export const MISSING_MARKS_SHOWCASE_TABLE = TABLE;

const M = 1_000;
/** Each plan: the members tagging looks at, the group that shows them, and where it sits on the sheet. */
export const MISSING_MARKS_SHOWCASE_PLANS = [
  { key: "marked", name: "Precast beams with a mark", level: "Level 2", category: "beam", ids: ["pc-it-1", "pc-it-2", "pc-dt-1"], group: "group-s601-precast-bay", min: { x: 398 * M, y: 398 * M }, max: { x: 411.4 * M, y: 414 * M }, scale: 150, center: { x: 95, y: 115 } },
  { key: "bare", name: "Walls with no mark", level: "Level 1", category: "wall", ids: ["s607-w-south", "s607-w-east", "s607-w-north", "s607-w-west"], group: "group-s607-wall-framing", min: { x: 758.6 * M, y: 818.6 * M }, max: { x: 766.3 * M, y: 825 * M }, scale: 75, center: { x: 255, y: 115 } },
] as const satisfies ReadonlyArray<{ key: string; name: string; level: string; category: "beam" | "wall"; ids: readonly string[]; group: string; min: Vec2; max: Vec2; scale: number; center: Vec2 }>;

const viewOf = (key: string) => `view-s547-${key}`;

/** What tagging the members of one plan says, and the tags it would place. Read before the tags are drawn. */
export function showcaseMissingMarksRun(model: ModelState, key: (typeof MISSING_MARKS_SHOWCASE_PLANS)[number]["key"]): { readonly commands: Command[]; readonly report: AutoTagReport } {
  const p = MISSING_MARKS_SHOWCASE_PLANS.find((x) => x.key === key);
  if (!p) throw new Error(`S-547 has no plan ${key}`);
  const viewId = viewOf(key);
  const plan = planAutoTags(model, viewId, { categories: [p.category], idPrefix: `tag-s547-${key}`, leader: "never", onlyElementIds: new Set(p.ids) });
  return { commands: plan.items.map((it) => ({ type: "add_drawing_item", itemId: it.itemId, ownerId: viewId, shape: "tag", points: [it.at], tag: it.tag })), report: autoTagReport(model, plan) };
}

/** The two plans tagging reads. */
export function showcaseMissingMarksViews(): Command[] {
  return MISSING_MARKS_SHOWCASE_PLANS.map((p) => ({
    type: "create_view", viewId: viewOf(p.key), name: p.name, viewType: "floor_plan", crop: { min: { ...p.min }, max: { ...p.max } },
    props: { level: p.level, scale: p.scale, discipline: "structure", hiddenCategories: ["grids", "doors_windows", "rooms", "space_labels", "part_marks", "equipment"], groupDisplay: { [p.group]: "show" as const } },
  }));
}

const COLUMNS = [
  { key: "plan", label: "PLAN" },
  { key: "tagged", label: "TAGGED" },
  { key: "missing", label: "NO MARK" },
  { key: "said", label: "WHAT THE RUN SAYS" },
];

/** The tags, the table and sheet S-547. Run after `showcaseMissingMarksViews`. */
export function showcaseMissingMarksSheet(model: ModelState): Command[] {
  const runs = MISSING_MARKS_SHOWCASE_PLANS.map((p) => ({ p, ...showcaseMissingMarksRun(model, p.key) }));
  const table = "Tagging by mark: what each run says";
  return [
    ...runs.flatMap((r) => r.commands),
    {
      type: "create_view", viewId: TABLE, name: table, viewType: "schedule",
      props: {
        discipline: "structure",
        scheduleV2: {
          name: table,
          source: { kind: "static", columns: COLUMNS.map((c) => ({ ...c })), rows: runs.map(({ p, report }) => ({ plan: p.name, tagged: String(report.tagged), missing: String(report.missingMarks.length), said: report.text })) },
          columns: COLUMNS.map((c) => ({ id: c.key, kind: "field" as const, path: c.key, heading: c.label, ...(c.key === "said" ? { widthMm: 190 } : {}) })),
          filters: [], sort: [], groups: [], grandTotals: false, itemize: true,
          presentation: { kind: "list" },
          display: { textSizeMm: 2.2, emptyText: "—" },
        },
      },
    },
    { type: "create_sheet", sheetId: SHEET, number: "S-547", name: "MEMBERS LEFT UNTAGGED FOR A MISSING MARK", discipline: "structure", group: "Structural", sortOrder: 547, titleBlock: "ansi_b_mutinybim" },
    {
      type: "create_text_note", itemId: "note-s547-missing-marks", ownerId: SHEET, at: { x: 19, y: 19 }, width: 318, textSize: 2.4,
      paragraphs: [
        { runs: [{ text: "SHOWCASE: AUTOMATIC TAGGING NAMES THE MEMBERS IT LEFT OUT", bold: true }] },
        { runs: [{ text: "A member is tagged with its mark. One with no mark gets no tag, no question mark and no made-up mark: the run names it and says what to do. Annotate, Tag members does this in the editor, with a button that selects them." }] },
        { runs: [{ text: "Script: documents.autoTag(ctx, { view, categories: [\"beam\", \"wall\"] }) returns outcome, missingMarks and summary. See the tag-members-missing-marks example." }] },
      ],
    },
    ...MISSING_MARKS_SHOWCASE_PLANS.map((p): Command => ({ type: "place_viewport", viewportId: `vp-s547-${p.key}`, sheetId: SHEET, viewId: viewOf(p.key), center: { ...p.center }, scale: p.scale, northArrowOffsetMm: { x: -10, y: 0 }, titleOffsetMm: { x: 0, y: 8 } })),
    { type: "place_viewport", viewportId: "vp-s547-report", sheetId: SHEET, viewId: TABLE, center: { x: 180, y: 220 }, title: "none" },
  ];
}
