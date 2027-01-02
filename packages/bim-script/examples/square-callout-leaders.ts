// SPDX-License-Identifier: Apache-2.0
/** A drafted wall base with a column of notes, whose leaders run level and upright only. It draws its own detail and reports each leader's path. */
import { defineScript, documents, drafting, units } from "@permitzip/bim-script";

export default defineScript({
  kind: "documents",
  reads: { all: true },
  parameters: {
    square: { type: "boolean", label: "Square leaders", default: true },
  },
  run(ctx, { square }) {
    const { mm } = units;
    const at = (x: number, y: number) => ({ x: mm(x), y: mm(y) });
    const view = documents.detailView(ctx, { name: "Square leaders at a wall base", scale: 8, crop: { from: at(20, 0), to: at(860, 640) } });
    drafting.rect(ctx, { view, corner: at(60, 40), opposite: at(470, 160) });
    drafting.rect(ctx, { view, corner: at(155, 160), opposite: at(257, 600) });
    drafting.rect(ctx, { view, corner: at(257, 160), opposite: at(287, 600) });
    const notes = drafting.calloutStack(ctx, {
      view, side: "right", x: mm(520), topY: mm(610), width: mm(36), gap: mm(4), leaders: square ? "square" : "angled",
      notes: [
        { text: "STUD", to: at(205, 400) },
        { text: "GYPSUM BOARD", to: at(272, 330) },
        { text: "SLAB", to: at(420, 90) },
      ],
    });
    ctx.report("Leaders", { notes: notes.length, routed: drafting.leaderRoutes(ctx, view).map((r) => ({ bends: r.bends, status: r.status })) });
  },
});
