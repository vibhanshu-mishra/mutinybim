/**
 * @jest-environment node
 *
 * A tag of typed words (#394) prints the same words in the view, on the sheet's SVG and in its PDF, survives a save and
 * reload, follows its element, and leaves with it.
 */
import { PDFArray, PDFDocument, PDFRawStream, decodePDFRawStream } from "pdf-lib";
import {
  DEFAULT_SETTINGS, buildSheetSceneFor, buildViewScene, builtinPartType, elementsOfKind, literalTagStyle, planCommit, sceneToSvg, tagLines,
  type Command, type ModelState, type SheetScene,
} from "@permitzip/bim-kernel";
import { renderSheetPdf } from "../src/pdf";

const FT = 304.8;
let seq = 0;
function ok(head: ModelState, command: Command): ModelState {
  const d = planCommit(head, [], { idempotencyKey: `k-${++seq}`, baseRevision: head.revision, actor: { id: "a", name: "A", kind: "human" }, command, clientSessionId: "t" }, () => "2026-12-30T00:00:00.000Z", []);
  if (!d.ok) throw new Error(`${command.type} refused: ${d.error.message}`);
  return d.model;
}

/** Two floor cleanouts on a plan on a sheet: one tagged CO, one tagged CO and its mark. */
function sheet(): ModelState {
  const type = "builtin:plumbing-cleanout-floor@1";
  const partType = builtinPartType(type)!.definition;
  let m: ModelState = { modelId: "m", revision: 0 as ModelState["revision"], elements: {}, connections: [], settings: DEFAULT_SETTINGS };
  m = ok(m, { type: "create_level", levelId: "L1", name: "Level 1", elevationMm: 0 });
  for (const [i, id] of ["co-1", "co-2"].entries()) m = ok(m, { type: "place_part", partId: id, typeId: type, partType, levelId: "L1", discipline: "plumbing", position: { x: i * 8 * FT, y: 0 }, mark: `FCO-${i + 1}` });
  m = ok(m, { type: "create_view", viewId: "plan", name: "Plan", viewType: "floor_plan", crop: { min: { x: -8 * FT, y: -8 * FT }, max: { x: 16 * FT, y: 8 * FT } }, props: { level: "L1" } });
  m = ok(m, { type: "create_sheet", sheetId: "s", number: "P-101", name: "Plan" });
  m = ok(m, { type: "place_viewport", viewportId: "vp", sheetId: "s", viewId: "plan", center: { x: 300, y: 250 } });
  const style = literalTagStyle(m, "CO", { textSizeMm: 2.4, leader: true, box: "none" }, "words");
  if (typeof style === "string" || !style.create) throw new Error("no style");
  m = ok(m, style.create);
  m = ok(m, { type: "create_tag_style", styleId: "mixed", name: "CO and mark", lines: ["CO {mark}"] });
  m = ok(m, { type: "add_drawing_item", itemId: "t1", ownerId: "plan", shape: "tag", points: [{ x: 2 * FT, y: 3 * FT }], tag: { elementId: "co-1", template: "auto", leader: true, styleId: "words" } });
  return ok(m, { type: "add_drawing_item", itemId: "t2", ownerId: "plan", shape: "tag", points: [{ x: 10 * FT, y: 3 * FT }], tag: { elementId: "co-2", template: "auto", leader: true, styleId: "mixed" } });
}

const COS = (words: readonly string[]) => words.filter((w) => /^CO\b/.test(w)).sort();
const inView = (m: ModelState) => COS(buildViewScene(m, "plan", []).scene.primitives.flatMap((p) => (p.kind === "text" ? [p.text] : [])));
const inSvg = (scene: SheetScene) => COS([...sceneToSvg(scene).matchAll(/>([^<>]+)</g)].map((x) => x[1] ?? ""));
async function inPdf(scene: SheetScene): Promise<string[]> {
  const doc = await PDFDocument.load((await renderSheetPdf(scene, { title: "P-101", modelRevision: 1, snapshotSha256: "t", renderer: "test" })).bytes);
  const contents = doc.getPage(0).node.Contents();
  const streams = contents instanceof PDFArray ? contents.asArray().map((r) => doc.context.lookup(r)) : [contents];
  return COS(streams.flatMap((s) => (s instanceof PDFRawStream ? [new TextDecoder().decode(decodePDFRawStream(s).decode())] : []))
    .flatMap((t) => [...t.matchAll(/<([0-9A-Fa-f]*)> Tj/g)].map((x) => Buffer.from(x[1] ?? "", "hex").toString("latin1"))));
}

it("prints CO, and CO with the mark, alike in the view, the SVG and the PDF, also after a reload", async () => {
  const saved = sheet();
  for (const m of [saved, JSON.parse(JSON.stringify(saved)) as ModelState]) {
    const scene = buildSheetSceneFor(m, "s", { projectName: "P" });
    expect(inView(m)).toEqual(["CO", "CO FCO-2"]);
    expect(inSvg(scene)).toEqual(["CO", "CO FCO-2"]);
    expect(await inPdf(scene)).toEqual(["CO", "CO FCO-2"]);
  }
});

it("keeps CO when the mark changes, and goes with its cleanout", () => {
  let m = ok(sheet(), { type: "set_parameters", id: "co-1", scope: "instance", mark: "X-9" });
  expect(inView(m)).toEqual(["CO", "CO FCO-2"]);
  m = ok(m, { type: "set_parameters", id: "co-2", scope: "instance", mark: "X-10" });
  expect(inView(m)).toEqual(["CO", "CO X-10"]);
  const item = elementsOfKind(m.elements, "drawing_item").find((i) => i.id === "t1");
  expect(item?.tag && tagLines(m, item.tag)).toEqual(["CO"]);
  m = ok(m, { type: "delete_elements", ids: ["co-1"], policy: "cascade" });
  expect(inView(m)).toEqual(["CO X-10"]);
});
