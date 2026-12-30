// SPDX-License-Identifier: Apache-2.0
/**
 * Column mark and size: tag columns with both, when a drawing asks for both.
 *
 * A plan names a column by its size alone. To show the mark as well, start a
 * tag style from the preset `structural.column_mark_size` (or name `{mark}`
 * and `{size}` in your own style) and tag the columns with it. The size key
 * the plan prints on those columns gives way to the tag.
 *
 * The mark is where the column stands on the grid: `C1A` at lines 1 and A.
 * It is read from the grid each time, so don't type marks for it. A column
 * off every intersection prints its size alone, and a special base plate goes
 * under the size as usual.
 *
 * Run it: paste it to an assistant connected to the MutinyBIM tool server
 * ("run this script"), or `npm run example -- column-mark-and-size`.
 */
import { building, defineScript, documents, units } from "@permitzip/bim-script";

export default defineScript({
  kind: "layout",
  reads: { levels: true, kinds: ["grid", "column", "view", "drawing_item", "organization"] },
  parameters: {},
  run(ctx) {
    ctx.note({ publicNote: "Columns on a grid, tagged with their grid mark and size." });
    const { ft, in: inch } = units;
    const at = (x: number, y: number) => ({ x: ft(x), y: ft(y) });
    const level = building.level(ctx, { name: "Level 1", elevation: ft(0) });
    for (const [label, x] of [["1", 0], ["2", 24], ["3", 48]] as const) building.grid(ctx, { level, label, from: at(x, -8), to: at(x, 32) });
    for (const [label, y] of [["A", 0], ["B", 24]] as const) building.grid(ctx, { level, label, from: at(-8, y), to: at(56, y) });

    const height = ft(12);
    building.column(ctx, { level, at: at(0, 0), height, section: "W10X33" });
    building.column(ctx, { level, at: at(24, 0), height, width: inch(16), depth: inch(24), columnMaterial: "concrete" });
    const special = building.column(ctx, { level, at: at(0, 24), height, section: "W10X33" });
    building.annotateColumn(ctx, special, { basePlate: "BP1", gradeNote: "65 KSI" });
    // Between the lines: no intersection to be named from.
    building.column(ctx, { level, at: at(36, 12), height, section: "W8X31" });

    const plan = documents.planView(ctx, { level, name: "Column plan", scale: 96, discipline: "structure" });
    const style = documents.tagStyle(ctx, { preset: "structural.column_mark_size" });
    const tags = documents.autoTag(ctx, { view: plan, categories: ["column"], leaders: "always", styleId: style });
    documents.renderView(ctx, plan, { label: "Column tags", maxPx: 1200 });
    ctx.report("Column tags", { plan, style, tagged: tags.tagged, skipped: tags.skipped });
    ctx.label("Tag columns with their grid mark and size");
  },
});
