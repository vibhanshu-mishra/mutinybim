/**
 * Column size keys: name every column on a plan by its size.
 *
 * Columns get no mark such as C1 or C2A and no tag. The plan prints a leader
 * off each one with its size: `24x24` for a concrete column 24 inches wide
 * and deep, `HSS6X6X1/4` or `W10X33` for a steel one. A steel column with a
 * special base plate adds the plate's mark under the size, and a grade the
 * general notes don't cover is typed after it: `BP1 - 65 KSI`.
 *
 * A leader that would run into another key turns by itself, and its words
 * still read left to right. building.turnKey picks a side by hand.
 *
 * Run it: paste it to an assistant connected to the MutinyBIM tool server
 * ("run this script"), or `npm run example -- column-size-keys`.
 */
import { defineScript, units, building, documents } from "@permitzip/bim-script";

const ft = units.ft;
const inch = units.in;
const at = (x: number, y: number) => ({ x: ft(x), y: ft(y) });

export default defineScript({
  kind: "layout",
  reads: { levels: true },
  parameters: {},
  run(ctx) {
    ctx.note({ publicNote: "Columns named by their size on the foundation plan." });
    const level = building.level(ctx, { name: "Level 1", elevation: ft(0) });
    const footing = (x: number, y: number) => building.footing(ctx, { level, at: at(x, y), width: ft(5), depth: ft(5), thickness: inch(18), mark: "F5" });
    for (const x of [0, 24, 48]) for (const y of [0, 24]) footing(x, y);

    // Concrete: width by depth is the whole name.
    building.column(ctx, { level, at: at(0, 0), width: inch(24), depth: inch(24), height: ft(12), columnMaterial: "concrete" });
    building.column(ctx, { level, at: at(0, 24), width: inch(18), depth: inch(30), height: ft(12), columnMaterial: "concrete" });
    // Steel: the section is.
    const tube = { width: inch(6), depth: inch(6), values: { "struct.section": "HSS6X6X1/4" }, columnMaterial: "steel", classId: "struct.column_steel" };
    const special = building.column(ctx, { level, at: at(24, 0), height: ft(12), ...tube });
    building.column(ctx, { level, at: at(24, 24), height: ft(12), ...tube });
    building.column(ctx, { level, at: at(48, 0), height: ft(12), section: "W10X33" });
    const turned = building.column(ctx, { level, at: at(48, 24), height: ft(12), section: "W10X33" });

    // Only the column with a special base plate and grade says so.
    building.annotateColumn(ctx, special, { basePlate: "BP1", gradeNote: "65 KSI" });
    building.turnKey(ctx, turned, "down_left");

    const plan = documents.planView(ctx, { level, name: "Column size plan", scale: 96, discipline: "structure" });
    const sheet = documents.sheet(ctx, { number: "S-190", name: "Column size plan" });
    documents.place(ctx, sheet, plan, { x: units.mm(300), y: units.mm(280) });
    ctx.label("Six columns, each named by its size");
  },
});
