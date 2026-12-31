// SPDX-License-Identifier: Apache-2.0
/**
 * Tag beams by mark, and list the ones that have no mark.
 *
 * `documents.autoTag` never prints "?" or makes up a mark. A member with none
 * is left alone, named in `missingMarks`, and listed in the run's report.
 * `outcome` tells a view where everything was left out ("none_tagged") from
 * one with nothing in it ("nothing_here") and one already done ("all_tagged").
 *
 * Give the member a mark and run it again: only that one gets a new tag.
 *
 * Run it: paste it to an assistant connected to the MutinyBIM tool server
 * ("run this script"), or `npm run example -- tag-members-missing-marks`.
 */
import { building, defineScript, documents, units } from "@permitzip/bim-script";

export default defineScript({
  kind: "layout",
  reads: { levels: true, kinds: ["beam", "view", "drawing_item", "organization"] },
  parameters: {},
  run(ctx) {
    ctx.note({ publicNote: "Three beams, tagged by mark. The one with no mark is listed instead." });
    const level = building.level(ctx, { name: "Level 1", elevation: units.ft(0) });
    const beam = (x: number, mark?: string) =>
      building.beam(ctx, { level, from: { x: units.ft(x), y: units.ft(0) }, to: { x: units.ft(x), y: units.ft(20) }, width: units.in(12), depth: units.in(24), ...(mark ? { mark } : {}) });
    beam(0, "CB1");
    beam(16, "CB2");
    beam(32);
    const plan = documents.planView(ctx, { level, name: "Beam marks", scale: 96, discipline: "structure" });

    const done = documents.autoTag(ctx, { view: plan, categories: ["beam"], leaders: "never" });
    documents.renderView(ctx, plan, { label: "Beam marks", maxPx: 1200 });
    ctx.report("Tagging", { outcome: done.outcome, tagged: done.tagged, missingMarks: done.missingMarks, summary: done.summary });
    ctx.label(`Tag ${done.tagged} beams by mark`);
  },
});
