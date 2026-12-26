// SPDX-License-Identifier: Apache-2.0
import type { RuleDef } from "@permitzip/bim-pack/runtime";
import { TRANSFER_SUPPORT_KINDS } from "../gravity-transfer/transfer-checks";
import { foundationCheckStale, foundationDependsOn, foundationMoved, storedFoundationCheck } from "./foundation-from-model";

export const FOUNDATION_MOVED_RULE_ID = "struct.foundation_moved";

/** A footing or pedestal laid out for a wall or column that has since moved off it, or gone. */
export const foundationMovedRule = (pack: string): RuleDef => ({
  id: FOUNDATION_MOVED_RULE_ID, version: 1, pack, severity: "warning",
  title: "Footing no longer under the wall or column it was laid out for",
  scope: "element", kinds: ["component"], reads: ["wall", "column", "level", "element_type", "organization"],
  dependencyIds: (_model, el) => [...foundationDependsOn(el)],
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

export const FOUNDATION_CHECK_STALE_RULE_ID = "struct.foundation_check_stale";

/** A footing's kept strength check that its footing, wall, column or loads have since outrun. */
export const foundationCheckStaleRule = (pack: string): RuleDef => ({
  id: FOUNDATION_CHECK_STALE_RULE_ID, version: 1, pack, severity: "warning",
  title: "Footing's strength check is out of date, or not met",
  scope: "element", kinds: ["component"], reads: [...TRANSFER_SUPPORT_KINDS, "level", "element_type", "organization"],
  dependencyIds: (_model, el) => { const kept = storedFoundationCheck(el); return kept ? [...foundationDependsOn(el), ...(kept !== "unreadable" && kept.transfer ? [kept.transfer.id] : [])] : []; },
  limits: "Only footings laid by structural.layFoundation with a design. It compares the footing, what stands on it and the gravity transfer with what was checked; the soil values and loads stated by hand are kept in the script, not here.",
  run(ctx, el) {
    const kept = storedFoundationCheck(el);
    if (!kept || el.kind !== "component") return;
    const why = foundationCheckStale(ctx.model, el);
    if (!why && (kept === "unreadable" || kept.status !== "over")) return;
    ctx.emit({
      rule: FOUNDATION_CHECK_STALE_RULE_ID, severity: "warning", elementIds: [el.id],
      at: { level: ctx.levelNameOf(el), x_ft: el.position.x / 304.8, y_ft: el.position.y / 304.8, z_ft: 0 },
      message: (why ? `Check this footing again: ${why}.` : "This footing was laid with a check that isn't met.").slice(0, 220),
      fix: { tool: "bim_run_script", hint: "Lay it again with structural.layFoundation and replace: true" },
    });
  },
});
