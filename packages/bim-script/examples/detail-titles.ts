/**
 * A civil detail placed on a sheet. It prints its number in a circle, its name, a rule under the name and
 * the scale under the rule. Architectural and MEP details keep the standard title.
 */
import { defineScript, documents, drafting, units } from "@permitzip/bim-script";

const { mm } = units;

export default defineScript({
  kind: "view",
  notes: { publicNote: "Place one civil detail on a sheet to show the numbered title." },
  reads: { all: true },
  parameters: {},
  run(ctx) {
    const detail = drafting.view(ctx, { name: "Bollard base", scale: 16, discipline: "civil" });
    drafting.line(ctx, { view: detail, from: { x: mm(0), y: mm(0) }, to: { x: mm(1200), y: mm(0) } });
    const sheet = documents.sheet(ctx, { number: "S-902", name: "Typical details" });
    documents.place(ctx, sheet, detail, { x: mm(300), y: mm(300) });
    ctx.label("Placed a civil detail: its title carries the number in a circle.");
  },
});
