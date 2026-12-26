// SPDX-License-Identifier: Apache-2.0
import { unitSystemOf, type BimElement, type ModelState } from "@permitzip/bim-kernel";
import type { RuleContext, RuleDef } from "@permitzip/bim-pack/runtime";
import { framingFindingSubject } from "../wood-framing/wall-framing-checks";
import { cfsWallOf } from "./cfs-wall-from-model";
import { isCfsWall } from "./cfs-wall-settings";

export const CFS_WALL_INPUTS_RULE_ID = "struct.cfs_wall_inputs";
export const CFS_WALL_REVIEW_RULE_ID = "struct.cfs_wall_review";

const run = (severity: "error" | "warning", rule: string) => (ctx: RuleContext, el: BimElement): void => {
  if (!isCfsWall(el)) return;
  const elements = ctx.model.elements;
  const read = cfsWallOf(elements, el, unitSystemOf(ctx.model));
  const wall = read?.wallId ? elements[read.wallId] : undefined;
  const mid = wall?.kind === "wall" ? { x: (wall.start.x + wall.end.x) / 2, y: (wall.start.y + wall.end.y) / 2 } : { x: 0, y: 0 };
  for (const f of read?.findings ?? []) {
    if (f.severity !== severity) continue;
    ctx.emit({
      rule, severity, subject: framingFindingSubject(f), message: f.message.slice(0, 160),
      elementIds: [el.id, ...(wall ? [wall.id] : []), ...(f.openingId && elements[f.openingId] ? [f.openingId] : [])],
      at: { level: el.kind === "component" && el.placement?.kind === "point" ? el.placement.levelId : "", x_ft: mid.x / 304.8, y_ft: mid.y / 304.8, z_ft: 0 },
      fix: { tool: "bim_run_script", hint: "Read it with structural.steelWallOf, then change it with structural.steelWall" },
    });
  }
};
const dependencyIds = (model: ModelState, el: BimElement): readonly string[] => cfsWallOf(model.elements, el)?.dependsOn ?? [];
const reads = ["wall", "opening", "component", "determination"] as const;

export const cfsWallInputsRule = (pack: string): RuleDef => ({
  id: CFS_WALL_INPUTS_RULE_ID, version: 1, pack, severity: "error",
  title: "Steel wall framing that can't be framed, or a member over its strength",
  scope: "element", kinds: ["component"], reads, dependencyIds,
  limits: "Only the walls, sizes and loads an engineer states. Strength covers simply supported lipped C-sections to AISI S100-16.",
  run: run("error", CFS_WALL_INPUTS_RULE_ID),
});
export const cfsWallReviewRule = (pack: string): RuleDef => ({
  id: CFS_WALL_REVIEW_RULE_ID, version: 1, pack, severity: "warning",
  title: "Steel wall framing to review: an unframed opening or corner, a member not checked, a size accepted for other loads, or a section the roll former can't make",
  scope: "element", kinds: ["component"], reads, dependencyIds,
  limits: "Bracing of the building, connections and proprietary products are outside it.",
  run: run("warning", CFS_WALL_REVIEW_RULE_ID),
});
