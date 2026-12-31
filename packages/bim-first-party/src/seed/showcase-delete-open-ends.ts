// SPDX-License-Identifier: Apache-2.0
import type { Command, ModelState } from "@permitzip/bim-kernel";

const pt = (x: number, y: number) => ({ x, y });
const FT = 304.8;
const IN = 25.4;
// Far outside the campus, clear of the other demonstration corners.
const X0 = 720_000;
const Y0 = 520_000;

export const OPEN_ENDS_SYSTEM = "sys-p116-open-ends";
export const OPEN_ENDS_SHEET = "sheet-p116";
export const OPEN_ENDS_PLAN = "view-p116-open-ends";
export const OPEN_ENDS_SECTION = "view-p116-drop";
/** Main A: its extension removed with `openEnds: "cap"`, so its end is capped. */
export const OPEN_ENDS_CAPPED = "p116-cw-a";
/** Main B: its extension removed with `openEnds: "leave"`, so its end stays open on purpose. */
export const OPEN_ENDS_LEFT = "p116-cw-b";
/** Main C: removing its extension with `openEnds: "refuse"` is refused, so the extension stays. */
export const OPEN_ENDS_REFUSED = "p116-cw-c";
/** A branch off main C, removed with `takeoffs: "keep"`: its tee stays on the main with the port open. */
export const OPEN_ENDS_BRANCH = "p116-cw-branch";
/** Each main's station north of the first (ft). */
const MAINS: readonly (readonly [string, number])[] = [
  [OPEN_ENDS_CAPPED, 0],
  [OPEN_ENDS_LEFT, 6],
  [OPEN_ENDS_REFUSED, 12],
];

const CW = { id: OPEN_ENDS_SYSTEM, kind: "domestic_cold_water" as const, name: "Cold water (P-116 demo)" };
const PIPE = { levelId: "L1", domain: "pipe" as const, size: { shape: "pipe" as const, nominalMm: 1 * IN, material: "copper" as const }, system: CW, elevationMm: 9 * FT };

/** #276: a water branch and a drain drawn on their own systems, put on their trunks' systems (`set_run_system`) and joined. */
export const JOINED_PLAN = "view-p116-joined-systems";
export const JOINED_RUNS = [
  { id: "p116-join-cw", kind: "domestic_cold_water", name: "Cold water", x: 0, main: 2, branch: 1, material: "copper", mainFt: 9, branchFt: 9 },
  { id: "p116-join-san", kind: "sanitary", name: "Sanitary", x: 18, main: 4, branch: 3, material: "pvc", mainFt: -2, branchFt: -0.25 },
] as const;
/** Both systems of each case, left out of the building's own risers. */
export const JOINED_WATER_SYSTEMS = ["sys-p116-join-cw", "sys-p116-join-cw-own"] as const;
export const JOINED_DRAIN_SYSTEMS = ["sys-p116-join-san", "sys-p116-join-san-own"] as const;
const joinedAt = (x: number, y: number) => pt(X0 + x * FT, Y0 + (40 + y) * FT);

/** Each trunk and, on a system of its own, the branch that stops 6 ft short of it. */
export function showcaseJoinedSystemsRuns(): readonly Command[] {
  return JOINED_RUNS.flatMap((r): Command[] => {
    const pipe = (inches: number) => ({ shape: "pipe" as const, nominalMm: inches * IN, material: r.material });
    const slope = r.kind === "sanitary" ? { slopeInPerFt: 0.25 } : {};
    return [
      { type: "route_run", idPrefix: `${r.id}-main`, levelId: "L1", domain: "pipe", size: pipe(r.main), system: { id: `sys-${r.id}`, kind: r.kind, name: `${r.name} (P-116 trunk)` }, elevationMm: Math.round(r.mainFt * FT), ...slope, points: [joinedAt(r.x, 0), joinedAt(r.x + 14, 0)] },
      { type: "route_run", idPrefix: `${r.id}-branch`, levelId: "L1", domain: "pipe", size: pipe(r.branch), system: { id: `sys-${r.id}-own`, kind: r.kind, name: `${r.name} (P-116 branch as drawn)` }, elevationMm: Math.round(r.branchFt * FT), ...slope, points: [joinedAt(r.x + 7, 11), joinedAt(r.x + 7, 6)] },
    ];
  });
}

/** The branches put on their trunks' systems and joined, as `routes.changeSystem` and `routes.connectInto` send it. */
export function showcaseJoinedSystemsJoin(): readonly Command[] {
  return JOINED_RUNS.flatMap((r): Command[] => [
    { type: "set_run_system", ids: [`${r.id}-branch-s1`], systemId: `sys-${r.id}`, connected: true },
    { type: "connect_into", idPrefix: `${r.id}-tie`, from: [{ elementId: `${r.id}-branch-s1`, port: "end" }], into: `${r.id}-main-s1` },
  ]);
}

/** The extension's pieces: everything the extension route drew. */
export function openEndsExtension(model: ModelState, prefix: string): string[] {
  return Object.keys(model.elements).filter((id) => id.startsWith(`${prefix}-ext-`)).sort();
}

/**
 * P-116 (idea 191): three 1-inch cold-water mains on Level 1, each 20 ft long
 * with a 10 ft extension routed on from its east end, and a branch off C. Synthetic, on its own
 * system, far outside the campus and hidden in every other view.
 */
export function showcaseDeleteOpenEndsRuns(): readonly Command[] {
  const branch: Command = { type: "route_run", ...PIPE, idPrefix: OPEN_ENDS_BRANCH, from: { kind: "run_branch", segmentId: `${OPEN_ENDS_REFUSED}-s1` }, points: [pt(X0 + 10 * FT, Y0 + 12 * FT), pt(X0 + 10 * FT, Y0 + 9 * FT)] };
  return [...MAINS.flatMap(([prefix, station]): Command[] => {
    const y = Y0 + station * FT;
    return [
      { type: "route_run", ...PIPE, idPrefix: prefix, points: [pt(X0, y), pt(X0 + 20 * FT, y)] },
      { type: "route_run", ...PIPE, idPrefix: `${prefix}-ext`, from: { kind: "run_end", elementId: `${prefix}-s1`, port: "end" }, points: [pt(X0 + 30 * FT, y)] },
    ];
  }), branch];
}

/**
 * The removals, with the kernel's own command (what `routes.deleteRun` and
 * `routes.removeBranch` send with `openEnds`): A's extension goes and its main
 * is capped; B's goes and its main's end stays open on purpose. C's removal
 * with `openEnds: "refuse"` is refused, so it is not sent. Run after `showcaseDeleteOpenEndsRuns`.
 */
export function showcaseDeleteOpenEnds(model: ModelState): readonly Command[] {
  const end = { x: X0 + 8 * FT, y: Y0 + 6 * FT };
  return [
    { type: "delete_elements", ids: openEndsExtension(model, OPEN_ENDS_CAPPED), policy: "disconnect", openEnds: "cap" },
    { type: "delete_elements", ids: openEndsExtension(model, OPEN_ENDS_LEFT), policy: "disconnect", openEnds: "leave" },
    { type: "delete_elements", ids: [`${OPEN_ENDS_BRANCH}-s1`], policy: "disconnect", takeoffs: "keep" },
    // A separate open branch below B. The water-straight-drop rule reviews its one elbow.
    {
      type: "route_run", ...PIPE, idPrefix: "p116-drop",
      from: { kind: "run_branch", segmentId: `${OPEN_ENDS_LEFT}-s1`, face: "bottom" },
      points: [end, { ...end, elevationMm: 6 * FT }, { ...end, x: end.x + 3 * FT, elevationMm: 6 * FT }],
    },
  ];
}

/** The plan and section keep the demonstration pieces on P-116. Run after `showcaseDeleteOpenEnds`. */
export function showcaseDeleteOpenEndsSheet(model: ModelState): readonly Command[] {
  const groupId = "group-p116-open-ends";
  const ids = Object.values(model.elements)
    .filter((el) => (el.kind === "run_segment" || el.kind === "run_fitting") && /^p116-/.test(el.id))
    .map((el) => el.id);
  return [
    { type: "create_group", groupId, name: "P-116 Open Ends After A Removal", description: "Three cold-water mains whose extensions were removed with openEnds cap, leave and refuse; shown only on P-116.", defaultVisibility: "hide" },
    { type: "assign_elements_to_group", ids, groupId },
    {
      type: "create_view",
      viewId: OPEN_ENDS_PLAN,
      name: "Cold-water mains after removing their extensions",
      viewType: "floor_plan",
      crop: { min: pt(X0 - 3 * FT, Y0 - 3 * FT), max: pt(X0 + 33 * FT, Y0 + 15 * FT) },
      props: { level: "Level 1", discipline: "plumbing", scale: 24, groupDisplay: { [groupId]: "show" } },
    },
    {
      type: "create_view",
      viewId: JOINED_PLAN,
      name: "Branches joined after changing system",
      viewType: "floor_plan",
      crop: { min: joinedAt(-1, -2), max: joinedAt(33, 13) },
      props: { level: "Level 1", discipline: "plumbing", scale: 48, viewBottomMm: Math.round(-4 * FT), viewDepthMm: Math.round(1 * FT), groupDisplay: { [groupId]: "show" } },
    },
    // In plan the branch is hidden directly below main B. Look north at only that main.
    {
      type: "create_view", viewId: OPEN_ENDS_SECTION, name: "B · Open drop below the main", viewType: "section",
      crop: { min: pt(0, 4 * FT), max: pt(9 * FT, 11 * FT) },
      props: {
        discipline: "plumbing", scale: 16, groupDisplay: { [groupId]: "show" },
        section: { start: pt(X0 + 5 * FT, Y0 + 5 * FT), end: pt(X0 + 14 * FT, Y0 + 5 * FT), depthMm: 2 * FT, direction: 1, referencingViewId: OPEN_ENDS_PLAN },
      },
    },
    { type: "create_sheet", sheetId: OPEN_ENDS_SHEET, number: "P-116", name: "OPEN ENDS LEFT BY A REMOVAL", discipline: "plumbing", group: "Plumbing", sortOrder: 616 },
    { type: "place_viewport", viewportId: "vp-p116-open-ends", sheetId: OPEN_ENDS_SHEET, viewId: OPEN_ENDS_PLAN, center: { x: 330, y: 380 }, scale: 24 },
    { type: "place_viewport", viewportId: "vp-p116-drop", sheetId: OPEN_ENDS_SHEET, viewId: OPEN_ENDS_SECTION, center: { x: 677, y: 380 }, scale: 16 },
    { type: "place_viewport", viewportId: "vp-p116-joined-systems", sheetId: OPEN_ENDS_SHEET, viewId: JOINED_PLAN, center: { x: 677, y: 160 }, scale: 48 },
    {
      type: "create_text_note",
      itemId: "note-p116-open-ends",
      ownerId: OPEN_ENDS_SHEET,
      at: { x: 45, y: 55 },
      width: 520,
      paragraphs: [
        { runs: [{ text: "SHOWCASE: SAY WHAT HAPPENS TO THE END A REMOVAL OPENS (PLAN BELOW)", bold: true }] },
        { runs: [{ text: "Three 1\" copper cold-water mains on Level 1, each 20 ft long, each with a 10 ft extension routed on from its east end. Removing an extension opens the main's east end." }] },
        { runs: [{ text: "Bottom (A): extension removed with openEnds \"cap\". The main's east end gets the system's cap. Middle (B): removed with openEnds \"leave\". The east end stays open on purpose. Top (C): removal with openEnds \"refuse\" is refused. Nothing is deleted, the refusal names the end it would open, so the extension is still there." }] },
        { runs: [{ text: "C also had a branch at mid-length, removed with routes.removeBranch and keepTakeoff. Its tee stays on the main with the port open, ready for the next branch. Without keepTakeoff the tee goes too. The keep-branch-port script demonstrates it." }] },
        { runs: [{ text: "routes.deleteRun and routes.removeBranch take the same openEnds. Without it, cascade caps and disconnect leaves open, as before. checks.openEnds lists what stays open. The delete-open-ends script demonstrates the edits." }] },
        { runs: [{ text: "Section B (right): the branch drops 3 ft, then turns east for 3 ft directly beneath the main. Run water-straight-drop to review the elbow. Check clearance and supports before moving the tee." }] },
        { runs: [{ text: "Top right: a cold water branch and a drain were drawn on their own systems, so their open ends could not join the trunks. routes.changeSystem put each on its trunk's system in place, and routes.connectInto joined it (join-another-system script). A system that carries something else is refused." }] },
        { runs: [{ text: "Compare A and B with checks.servicesIn at zero margin. A cut 2 to 4 mm east of the pipe end meets the cap on A and clears the open end on B." }] },
      ],
    },
  ];
}
