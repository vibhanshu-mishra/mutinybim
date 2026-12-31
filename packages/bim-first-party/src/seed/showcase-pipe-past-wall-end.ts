// SPDX-License-Identifier: Apache-2.0
import { hostVoidsOf, lengthText, measureElement, type Command, type ModelState } from "@permitzip/bim-kernel";
import { showcaseTable } from "./showcase-table";

/**
 * P-171 (#490): pipes that cross a wall at 45 degrees beside its end, in holes that run past it. At the corner the pipe
 * clips both walls, so each has a hole of its own. At the free end one hole is enough. The table reads the cuts back.
 * Synthetic, shown only on P-171.
 */
export const PIPE_PAST_WALL_END = {
  sheetId: "sheet-p171", groupId: "group-p171", long: "p171-long", short: "p171-short", systemId: "sys-p171",
  pipes: ["p171-corner", "p171-free"], holes: ["p171-sl1", "p171-sl2", "p171-sl3"],
} as const;
const { sheetId, groupId, long, short, systemId, pipes, holes } = PIPE_PAST_WALL_END;
const LONG = 3_000, SHORT = 1_800, THICK = 200, HIGH = 2_400, WIDE = 380, CENTRE = 1_500, OFF = 150;
const at = (x: number, y: number) => ({ x: 580_000 + x, y: 660_000 + y });
const wall = (elementId: string, mark: string, end: ReturnType<typeof at>): Command => ({
  type: "create_element", elementId, kind: "wall", levelId: "L1", values: { mark }, placement: { kind: "line", start: at(0, 0), end }, size: { thicknessMm: THICK, heightMm: HIGH },
});
const hole = (elementId: string, mark: string, hostId: string, s: number): Command => ({
  type: "create_hosted", elementId, kind: "opening", openingType: "opening", mark, hostId, s, side: 1, size: { widthMm: WIDE, heightMm: WIDE },
  values: { "opening.shape": "round", "opening.sill_mm": CENTRE - WIDE / 2, "opening.past_end": true },
});
/** At 45 degrees, its centre on the long wall's line `s` from the corner. */
const pipe = (idPrefix: string, s: number, turn: 1 | -1): Command => ({
  type: "route_run", idPrefix, levelId: "L1", domain: "pipe", size: { shape: "pipe", nominalMm: 101.6, material: "copper" }, insulation: null, elevationMm: CENTRE,
  system: { id: systemId, kind: "domestic_cold_water", name: "Cold Water (P-171 demo)" }, points: [at(s - 700 * turn, -700), at(s + 700 * turn, 700)],
});

export const showcasePipePastWallEnd = (): readonly Command[] => [
  wall(long, "W-1", at(LONG, 0)),
  wall(short, "W-2", at(0, SHORT)),
  hole(holes[0], "SL-11", long, OFF),
  // The corner pipe crosses the short wall's line before that wall starts.
  hole(holes[1], "SL-12", short, -OFF),
  hole(holes[2], "SL-13", long, LONG - OFF),
  pipe(pipes[0], OFF, 1),
  pipe(pipes[1], LONG - OFF, -1),
];

/** Each hole as it is stored, how far it runs past its wall's end, and what its wall loses in all, read from the cuts. */
export function showcasePipePastWallEndRows(model: ModelState): { readonly mark: string; readonly host: string; readonly past: number; readonly wide: number }[] {
  return holes.map((id) => {
    const el = model.elements[id];
    const host = el?.kind === "opening" ? model.elements[el.hostId] : undefined;
    if (el?.kind !== "opening" || host?.kind !== "wall") throw new Error(`Showcase P-171: ${id} isn't in a wall`);
    const xs = hostVoidsOf(model.elements, host.id).filter((v) => v.elementId === id).flatMap((v) => v.profile.map((p) => p.x));
    const length = Math.hypot(host.end.x - host.start.x, host.end.y - host.start.y);
    return { mark: el.mark, host: host.id === long ? "W-1" : "W-2", past: Math.round(Math.max(-Math.min(...xs), Math.max(...xs) - length)), wide: Math.round(Math.max(...xs) - Math.min(...xs)) };
  });
}

export function showcasePipePastWallEndSheet(model: ModelState): readonly Command[] {
  const area = (id: string): string => {
    const el = model.elements[id];
    const net = el && measureElement(model.elements, el)?.values["qto.area_net"];
    if (net === undefined) throw new Error(`Showcase P-171: ${id} has no net area`);
    return net.toFixed(3);
  };
  const shown = { level: "Level 1", scale: 32, discipline: "plumbing", groupDisplay: { [groupId]: "show" as const } };
  return [
    { type: "create_group", groupId, name: "P-171 Pipes past a wall's end", description: "Synthetic walls and pipes shown only on P-171.", defaultVisibility: "hide" },
    { type: "assign_elements_to_group", ids: [long, short, ...holes, ...Object.values(model.elements).filter((el) => pipes.some((p) => el.id.startsWith(p))).map((el) => el.id)], groupId },
    { type: "create_sheet", sheetId, number: "P-171", name: "PIPES THROUGH A WALL'S END", discipline: "plumbing", group: "Plumbing", sortOrder: 171, titleBlock: "ansi_b_mutinybim" },
    { type: "create_view", viewId: "view-p171-plan", name: "Plan at the holes", viewType: "floor_plan", crop: { min: at(-900, -900), max: at(3_900, 2_000) }, props: { ...shown, cutHeightMm: CENTRE } },
    {
      type: "create_view", viewId: "view-p171-elevation", name: "W-1 from below on the plan", viewType: "elevation", crop: { min: { x: 0, y: -200 }, max: { x: 4_800, y: 2_600 } },
      props: { ...shown, section: { start: at(-900, -500), end: at(3_900, -500), depthMm: 900, direction: 1, showInDisciplines: [] } },
    },
    { type: "place_viewport", viewportId: "vp-p171-plan", sheetId, viewId: "view-p171-plan", center: { x: 100, y: 75 }, scale: 32 },
    { type: "place_viewport", viewportId: "vp-p171-elevation", sheetId, viewId: "view-p171-elevation", center: { x: 100, y: 190 }, scale: 32 },
    showcaseTable(sheetId, "note-p171-read", 2.4, 195, 40, 145, "READ BACK FROM EACH WALL'S CUTS", [
      "Hole | In wall | Width | Past the end",
      ...showcasePipePastWallEndRows(model).map((r) => `${r.mark} | ${r.host} | ${lengthText(r.wide, "imperial")} | ${lengthText(r.past, "imperial")}`),
    ]),
    {
      type: "create_text_note", itemId: "note-p171-words", ownerId: sheetId, at: { x: 195, y: 100 }, width: 145, textSize: 2.4,
      paragraphs: [
        { runs: [{ text: "SHOWCASE: A HOLE THAT RUNS PAST ITS WALL'S END", bold: true }] },
        { runs: [{ text: `Each hole stays centred on its pipe and cuts only its own wall. The corner pipe clips both walls, so each has one. Net area: W-1 ${area(long)} sq m, W-2 ${area(short)} sq m.` }] },
        { runs: [{ text: "The model check keeps a warning at each cut end. What the end carries and its fire rating are not checked here." }] },
      ],
    },
  ];
}
