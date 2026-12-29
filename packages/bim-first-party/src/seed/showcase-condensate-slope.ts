// SPDX-License-Identifier: Apache-2.0
import { slopeInPerFt, type Command, type ModelState } from "@permitzip/bim-kernel";
import { showcaseTable } from "./showcase-table";

/** M-412 (#360): two 1 in. condensate drains, one at the least slope and one at the usual slope. Synthetic, shown only on M-412. */
export const CONDENSATE_SLOPE = { sheetId: "sheet-m412", viewId: "view-m412-plan", groupId: "group-m412", least: "m412-least", usual: "m412-usual" } as const;
const { sheetId, viewId, groupId, least, usual } = CONDENSATE_SLOPE;
const at = (x: number, y: number) => ({ x: 620_000 + x, y: 600_000 + y });

const drain = (idPrefix: string, y: number, slope?: number): Command => ({
  type: "route_run", idPrefix, levelId: "L1", domain: "pipe", system: { id: "sys-m412-cd", kind: "condensate", name: "Sample condensate (M-412)" },
  size: { shape: "pipe", nominalMm: 25.4, material: "pvc" }, elevationMm: 2700, flow: "with_points", points: [at(0, y), at(6096, y)], ...(slope === undefined ? {} : { slopeInPerFt: slope }),
});

export const showcaseCondensateSlope = (): readonly Command[] => [drain(least, 1200, 0.125), drain(usual, 0)];

export function showcaseCondensateSlopeSheet(model: ModelState): readonly Command[] {
  const pipes = Object.values(model.elements).filter((el) => el.id.startsWith("m412-"));
  const percent = (prefix: string) => {
    const pipe = pipes.find((el) => el.kind === "run_segment" && el.id.startsWith(prefix));
    if (pipe?.kind !== "run_segment") throw new Error(`Showcase M-412: ${prefix} has no pipe`);
    return `${Math.round((slopeInPerFt(pipe) / 12) * 1000) / 10} percent`;
  };
  return [
    { type: "create_group", groupId, name: "M-412 Condensate slope", description: "Synthetic pipe shown only on M-412.", defaultVisibility: "hide" },
    { type: "assign_elements_to_group", ids: pipes.map((el) => el.id), groupId },
    {
      type: "create_view", viewId, name: "Two condensate drains", viewType: "floor_plan", crop: { min: at(-600, -1000), max: at(6800, 2200) },
      props: { level: "Level 1", scale: 48, discipline: "mechanical", groupDisplay: { [groupId]: "show" } },
    },
    { type: "create_sheet", sheetId, number: "M-412", name: "CONDENSATE SLOPE", discipline: "mechanical", group: "Mechanical", sortOrder: 414, titleBlock: "ansi_b_mutinybim" },
    { type: "place_viewport", viewportId: "vp-m412-plan", sheetId, viewId, center: { x: 110, y: 130 }, scale: 48 },
    showcaseTable(sheetId, "note-m412-slopes", 2.4, 214, 40, 130, "SLOPES, READ FROM THE MODEL", [
      "Drain | Slope",
      `Upper, slope given | ${percent(least)}`,
      `Lower, no slope given | ${percent(usual)}`,
      "Least for condensate, IPC 314.2.1 (2021) | 1 percent",
    ]),
  ];
}
