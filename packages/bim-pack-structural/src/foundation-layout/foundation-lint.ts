// SPDX-License-Identifier: Apache-2.0
import type { RuleDef } from "@permitzip/bim-pack/runtime";
import { foundationForOf, foundationMoved } from "./foundation-from-model";

export const FOUNDATION_MOVED_RULE_ID = "struct.foundation_moved";

/** A footing or pedestal laid out for a wall or column that has since moved off it, or gone. */
export const foundationMovedRule = (pack: string): RuleDef => ({
  id: FOUNDATION_MOVED_RULE_ID, version: 1, pack, severity: "warning",
  title: "Footing no longer under the wall or column it was laid out for",
  scope: "element", kinds: ["component"], reads: ["wall", "column", "level", "element_type", "organization"],
  dependencyIds: (_model, el) => { const id = foundationForOf(el); return id ? [id] : []; },
  limits: "Only footings and pedestals made by structural.layFoundation, and only their place in plan. It doesn't size them or check soil.",
  run(ctx, el) {
    const moved = foundationMoved(ctx.model, el);
    if (!moved || el.kind !== "component") return;
    ctx.emit({
      rule: FOUNDATION_MOVED_RULE_ID, severity: "warning", elementIds: ctx.model.elements[moved.hostId] ? [el.id, moved.hostId] : [el.id],
      at: { level: ctx.levelNameOf(el), x_ft: el.position.x / 304.8, y_ft: el.position.y / 304.8, z_ft: 0 },
      message: `Move or delete this footing: ${moved.why}.`.slice(0, 220),
      fix: { tool: "bim_run_script", hint: "Delete the old footings, then lay them out again with structural.layFoundation" },
    });
  },
});
