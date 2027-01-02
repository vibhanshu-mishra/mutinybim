// SPDX-License-Identifier: Apache-2.0
// Tags that print words as typed.
//
// Two floor cleanouts on a plan. The first is tagged CO: exactly those words, whatever the part's mark is. The second
// mixes words with a value through a tag style, "CO {mark}". Both tags stay on their cleanouts, so moving a cleanout
// moves its leader, and deleting it removes the tag. A text note would do neither.
//
// Run with `bim_run_script` or `npm run example -- literal-tags`.
import { building, defineScript, documents, equipment, units } from "@permitzip/bim-script";

const { ft } = units;

export default defineScript({
  kind: "layout",
  reads: { levels: true, kinds: ["part_type", "view"] },
  parameters: {},
  run(ctx) {
    const level = building.level(ctx, { name: "Tag exercise", elevation: ft(0) });
    // Well clear of the Showcase building.
    const at = (x: number, y: number) => ({ x: ft(780 + x), y: ft(780 + y) });
    const place = (x: number, mark: string) => equipment.place(ctx, { level, type: "builtin:plumbing-cleanout-floor@1", at: at(x, 0), mark });
    const first = place(0, "FCO-1");
    const second = place(8, "FCO-2");
    const plan = documents.planView(ctx, { level, name: "Cleanout tags", scale: 48, crop: { from: at(-6, -6), to: at(16, 6) } });

    // Words as typed: no field, no mark.
    documents.tag(ctx, { view: plan, element: first.id, at: at(2, 3), text: "CO" });
    // Words and a value: a style, because the value comes from the element.
    const style = documents.tagStyle(ctx, { name: "Cleanout with mark", lines: ["CO {mark}"], leader: true });
    documents.tag(ctx, { view: plan, element: second.id, at: at(10, 3), styleId: style });

    const printed = documents.planLabels(ctx, plan).labels.map((l) => l.text).filter((t) => t.startsWith("CO"));
    ctx.report("Cleanout tags", { printed });
    ctx.note({ publicNote: "Tag cleanouts with the word CO, tied to each cleanout." });
    ctx.label("Tag two cleanouts CO");
  },
});
