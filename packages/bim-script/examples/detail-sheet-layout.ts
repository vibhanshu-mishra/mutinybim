/**
 * Five civil details on one sheet, arranged from the bottom right: 1, 2 and 3 along the bottom, 4 and 5 above,
 * title rules level in each row. Scales and numbers stay as they are.
 */
import { defineScript, documents, drafting, units } from "@permitzip/bim-script";

const { mm } = units;

export default defineScript({
  kind: "view",
  notes: { publicNote: "Place five civil details and arrange them from the bottom right." },
  reads: { all: true },
  parameters: {},
  run(ctx) {
    const sheet = documents.sheet(ctx, { number: "C-901", name: "Site details" });
    for (const [i, height] of [1800, 900, 1200, 1500, 900].entries()) {
      const detail = drafting.view(ctx, { name: `Site detail ${i + 1}`, scale: 16, discipline: "civil" });
      drafting.line(ctx, { view: detail, from: { x: mm(0), y: mm(0) }, to: { x: mm(3600), y: mm(height) } });
      documents.place(ctx, sheet, detail, { x: mm(200), y: mm(200) });
    }
    const { moved } = documents.packSheet(ctx, sheet, { mode: "details" });
    ctx.label(`Arranged ${moved} details from the bottom right.`);
  },
});
