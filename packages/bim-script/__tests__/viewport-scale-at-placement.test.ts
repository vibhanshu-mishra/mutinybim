// SPDX-License-Identifier: Apache-2.0
/**
 * @jest-environment node
 *
 * #529: the scale a view is placed at is the one stored, on the viewport and on the view, and the one the sheet prints,
 * then and after later edits. All geometry is synthetic.
 */
import { buildSheetSceneFor, sceneToSvg, scaleLabel, withUpgradePolicy, type ModelState } from "@permitzip/bim-kernel";
import { renderSheetPdf } from "@permitzip/bim-sheets";
import { serverProtocol } from "@permitzip/bim-sync";
import { twoLevels, type Log } from "../../bim-kernel/__tests__/a13a-fixtures";
import { defineScript, documents, runScript, sliceModel, units, type ScriptContext } from "../src";

const { mm } = units;
/** A detail or plan small enough for the sheet at every scale asked for, whose own scale is 4. */
function model(viewType: "detail" | "floor_plan" = "detail", scale = 4): Log {
  const log = twoLevels("scale-at-placement");
  log.ok({ type: "create_element", elementId: "w", kind: "wall", levelId: "L1", size: { thicknessMm: 200, heightMm: 3000 }, placement: { kind: "line", start: { x: 0, y: 200 }, end: { x: 600, y: 200 } } });
  log.ok({ type: "create_view", viewId: "v", name: "Joint", viewType, props: { ...(viewType === "floor_plan" ? { level: "L1" } : {}), scale }, crop: { min: { x: 0, y: 0 }, max: { x: 600, y: 480 } } });
  for (const [sheetId, number] of [["s1", "A-501"], ["s2", "A-502"]] as const) log.ok({ type: "create_sheet", sheetId, number, name: "Details" });
  return log;
}
async function run(log: Log, body: (ctx: ScriptContext) => string | void): Promise<string> {
  let made = "";
  const script = defineScript({ kind: "layout", reads: { all: true }, parameters: {}, run(ctx) { made = body(ctx) ?? ""; ctx.report("done", 1); } });
  const out = await withUpgradePolicy(() => true, () => runScript(script, { slice: sliceModel(log.head, script.manifest.reads, [], serverProtocol().features), values: {}, scriptHash: "scale" }));
  if (out.kind !== "edits") throw new Error("the script made no edits");
  for (const c of out.batches.flatMap((b) => b.commands)) log.ok(c);
  return made;
}
const placeAt = (scale?: number) => (ctx: ScriptContext) => documents.place(ctx, "s1", "v", { x: mm(400), y: mm(280) }, scale);
const read = (m: ModelState, vpId: string) => {
  const [vp, view] = [m.elements[vpId], m.elements.v];
  if (vp?.kind !== "viewport" || view?.kind !== "view") throw new Error("nothing placed");
  const words = buildSheetSceneFor(m, vp.sheetId, { projectName: "P" }).primitives.flatMap((p) => (p.kind === "text" && p.text.startsWith("SCALE:") ? [p.text.toUpperCase()] : []));
  return { viewport: vp.scale, view: view.props?.scale, size: vp.size, words };
};
const printed = (scale: number) => `SCALE: ${scaleLabel(scale, "imperial")}`.toUpperCase();

describe("the scale a view is placed at", () => {
  it.each([["detail", 6], ["detail", 2], ["detail", 4], ["detail", 3.5], ["floor_plan", 6], ["floor_plan", 12]] as const)("a %s asked for at %s is stored and printed at it", async (type, scale) => {
    const log = model(type);
    const vp = await run(log, placeAt(scale));
    const got = read(log.head, vp);
    expect(got).toMatchObject({ viewport: scale, view: scale });
    expect(got.size.x).toBeCloseTo(600 / scale, 2);
    expect(got.size.y).toBeCloseTo(480 / scale, 2);
    expect(got.words).toContain(printed(scale));
    expect(read(JSON.parse(JSON.stringify(log.head)) as ModelState, vp)).toEqual(got);
  });

  it("uses the view's own when none is given", async () => {
    const log = model("detail", 4);
    const vp = await run(log, placeAt());
    expect(read(log.head, vp)).toMatchObject({ viewport: 4, view: 4 });
  });

  it("stays through later edits: a new crop, a move, and setting the view's other properties", async () => {
    const log = model();
    const vp = await run(log, placeAt(6));
    log.ok({ type: "set_view_crop", viewId: "v", crop: { min: { x: 0, y: 0 }, max: { x: 480, y: 480 } } });
    log.ok({ type: "move_viewport", viewportId: vp, center: { x: 300, y: 250 } });
    await run(log, (ctx) => { documents.setView(ctx, "v", { detailLevel: "fine" }); });
    expect(read(log.head, vp)).toMatchObject({ viewport: 6, view: 6, size: { x: 80, y: 80 } });
    log.ok({ type: "set_viewport_scale", viewportId: vp, scale: 3 });
    expect(read(log.head, vp)).toMatchObject({ viewport: 3, view: 3 });
  });

  it("the SVG and the PDF are drawn from that scale", async () => {
    const sheet = async (scale: number) => {
      const log = model();
      await run(log, placeAt(scale));
      const scene = buildSheetSceneFor(log.head, "s1", { projectName: "P" });
      const pdf = await renderSheetPdf(scene, { title: "A-501", modelRevision: 1, snapshotSha256: "0".repeat(64), renderer: "test" });
      return { svg: sceneToSvg(scene), pdf: Buffer.from(pdf.bytes).toString("latin1") };
    };
    const [six, four] = [await sheet(6), await sheet(4)];
    expect(six.svg).not.toBe(four.svg);
    expect(six.svg.replace(/&(quot|#39|apos);/g, "")).toContain(printed(6).replace(/["']/g, "").split("=")[0]);
    expect(six.pdf).not.toBe(four.pdf);
  });

  it("a view already on another sheet keeps its own scale, so that sheet isn't changed", async () => {
    const log = model();
    log.ok({ type: "place_viewport", viewportId: "vp1", sheetId: "s1", viewId: "v", center: { x: 400, y: 280 }, scale: 6 });
    log.submit({ type: "place_viewport", viewportId: "vp2", sheetId: "s2", viewId: "v", center: { x: 400, y: 280 }, scale: 3 });
    expect(read(log.head, "vp1")).toMatchObject({ viewport: 6, view: 6 });
  });

  it("one undo takes the viewport off and gives the view its own scale back", async () => {
    const log = model();
    log.ok({ type: "place_viewport", viewportId: "vp", sheetId: "s1", viewId: "v", center: { x: 400, y: 280 }, scale: 6 });
    expect(read(log.head, "vp").view).toBe(6);
    log.ok({ type: "undo", revision: log.head.revision });
    const view = log.head.elements.v;
    expect(view?.kind === "view" ? view.props?.scale : null).toBe(4);
    expect(log.head.elements.vp).toBeUndefined();
  });

  it("refuses a scale nothing can print at, instead of using the view's own", async () => {
    for (const bad of [0, -6, Number.NaN, Infinity, "6" as unknown as number]) {
      await expect(run(model(), placeAt(bad))).rejects.toThrow(/scale is the drawing's denominator/);
    }
  });
});
