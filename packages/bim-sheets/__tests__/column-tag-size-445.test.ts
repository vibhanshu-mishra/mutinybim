/**
 * @jest-environment node
 *
 * #445: a column tag set to show mark and size prints both in the SVG and in the PDF. The PDF's words are read
 * back from the file it writes.
 */
import { PDFDocument, PDFRawStream, decodePDFRawStream } from "pdf-lib";
import { DEFAULT_SETTINGS, asRevision, buildSheetSceneFor, commandSchema, executeCommand, sceneToSvg, withUpgradePolicy, type ModelState } from "@permitzip/bim-kernel";
import { installFirstPartyAddOns } from "@permitzip/bim-first-party";
import { renderSheetPdfWith } from "../src/pdf-core";

installFirstPartyAddOns();

const META = { title: "S-1", modelRevision: 1, snapshotSha256: "0".repeat(64), renderer: "test" } as const;
const COMMANDS = [
  { type: "create_level", levelId: "L1", name: "Level 1", elevationMm: 0 },
  { type: "create_element", elementId: "g1", levelId: "L1", kind: "grid", label: "1", placement: { kind: "line", start: { x: 0, y: -1_500 }, end: { x: 0, y: 2_500 } } },
  { type: "create_element", elementId: "gA", levelId: "L1", kind: "grid", label: "A", placement: { kind: "line", start: { x: -1_500, y: 0 }, end: { x: 6_500, y: 0 } } },
  { type: "create_element", elementId: "c1", levelId: "L1", kind: "column", classId: "struct.column_steel", material: "steel", placement: { kind: "point", position: { x: 0, y: 0 } }, size: { widthMm: 127, depthMm: 349 }, values: { mark: "C7", "struct.section": "W14X22" } },
  { type: "create_element", elementId: "c2", levelId: "L1", kind: "column", classId: "struct.column_steel", material: "steel", placement: { kind: "point", position: { x: 4_000, y: 0 } }, size: { widthMm: 254, depthMm: 254 }, values: { mark: "C8" } },
  { type: "create_tag_style", styleId: "s", name: "Mark and size", lines: ["{mark}", "{size}"], appliesTo: ["column"], box: "none" },
  { type: "create_view", viewId: "v", name: "Plan", viewType: "floor_plan", crop: { min: { x: -2_000, y: -2_000 }, max: { x: 7_000, y: 3_000 } }, props: { level: "L1", discipline: "structure" } },
  { type: "add_drawing_item", itemId: "t1", ownerId: "v", shape: "tag", points: [{ x: 0, y: 1_200 }], tag: { elementId: "c1", template: "auto", leader: false, styleId: "s" } },
  { type: "add_drawing_item", itemId: "t2", ownerId: "v", shape: "tag", points: [{ x: 4_000, y: 1_200 }], tag: { elementId: "c2", template: "auto", leader: false, styleId: "s" } },
  { type: "create_sheet", sheetId: "sh", number: "S-1", name: "COLUMNS", discipline: "structure", titleBlock: "ansi_b_mutinybim" },
  { type: "place_viewport", viewportId: "vp", sheetId: "sh", viewId: "v", center: { x: 150, y: 130 }, scale: 50 },
];

async function pdfTexts(bytes: Uint8Array): Promise<Array<{ text: string; sizePt: number }>> {
  const doc = await PDFDocument.load(bytes);
  const contents = doc.getPage(0).node.Contents();
  const refs = contents && "asArray" in contents ? contents.asArray() : contents ? [contents] : [];
  const out: Array<{ text: string; sizePt: number }> = [];
  for (const r of refs) {
    const stream = r instanceof PDFRawStream ? r : doc.context.lookup(r);
    if (!(stream instanceof PDFRawStream)) continue;
    const text = new TextDecoder("latin1").decode(decodePDFRawStream(stream).decode());
    for (const m of text.matchAll(/\/\S+ ([\d.]+) Tf[^<]*?<([0-9A-Fa-f]*)> Tj/g)) {
      out.push({ sizePt: Number(m[1]), text: String.fromCharCode(...(m[2]!.match(/../g) ?? []).map((h) => parseInt(h, 16))) });
    }
  }
  return out;
}

it("prints the grid mark and the section in the SVG and the PDF, and invents neither", async () => {
  let model: ModelState = { modelId: "col-pdf", revision: asRevision(0), elements: {}, connections: [], settings: DEFAULT_SETTINGS };
  for (const c of COMMANDS) {
    const r = withUpgradePolicy(() => true, () => executeCommand(model, commandSchema.parse(c)));
    if (!r.ok) throw new Error(`${c.type}: ${r.error.message}`);
    model = r.model;
  }
  const scene = buildSheetSceneFor(model, "sh", { projectName: "Tags" });
  const svg = sceneToSvg(scene);
  for (const word of ["C1A", "W14X22"]) expect(svg).toContain(`>${word}<`);
  const words = (await pdfTexts((await renderSheetPdfWith(scene, META, null)).bytes)).map((t) => t.text);
  expect(words).toEqual(expect.arrayContaining(["C1A", "W14X22"]));
  // The second column is on no crossing and stores no section: neither its typed mark nor a guessed size prints.
  expect(words.filter((t) => t === "C7" || t === "C8")).toEqual([]);
  expect(words.filter((t) => /^W\d+X\d+$/.test(t))).toEqual(["W14X22"]);
});
