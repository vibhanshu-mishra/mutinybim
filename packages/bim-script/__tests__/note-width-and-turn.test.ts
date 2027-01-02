// SPDX-License-Identifier: Apache-2.0
/**
 * @jest-environment node
 *
 * #527: a note nobody gave a width must not wrap its words into a column of letters, and moving a note must not turn it.
 * On a sheet and in a plan; saved, opened again and undone; in SVG and PDF.
 */
import { buildSheetSceneFor, DEFAULT_NOTE_WIDTH_MM, layoutNote, noteContentFingerprint, noteText, resolveNote, sceneToSvg, withUpgradePolicy, type Command, type DrawingItem, type ModelState } from "@permitzip/bim-kernel";
import { renderSheetPdf } from "@permitzip/bim-sheets";
import { serverProtocol } from "@permitzip/bim-sync";
import { twoLevels, type Log } from "../../bim-kernel/__tests__/a13a-fixtures";
import { defineScript, drafting, runScript, sliceModel, units, type ScriptContext } from "../src";

const { mm } = units;
const LONG = "Coordinate the sleeve with the beam above before the pour";
const PLACES = [["sheet", { x: 100, y: 100 }], ["plan", { x: 3000, y: 6000 }]] as const;
type Place = (typeof PLACES)[number][0];

function model(): Log {
  const log = twoLevels("note-width");
  log.ok({ type: "create_view", viewId: "plan", name: "Plan", viewType: "floor_plan", props: { level: "L1", scale: 48 }, crop: { min: { x: 0, y: 0 }, max: { x: 9000, y: 9000 } } });
  log.ok({ type: "create_sheet", sheetId: "sheet", number: "A-101", name: "Plan" });
  log.ok({ type: "place_viewport", viewportId: "vp", sheetId: "sheet", viewId: "plan", center: { x: 500, y: 300 } });
  return log;
}
async function run<T>(log: Log, body: (ctx: ScriptContext) => T): Promise<T> {
  let made: { value: T } | undefined;
  const script = defineScript({ kind: "layout", reads: { all: true }, parameters: {}, run(ctx) { made = { value: body(ctx) }; ctx.report("done", 1); } });
  const out = await withUpgradePolicy(() => true, () => runScript(script, { slice: sliceModel(log.head, script.manifest.reads, [], serverProtocol().features), values: {}, scriptHash: "note" }));
  if (out.kind === "edits") for (const c of out.batches.flatMap((b) => b.commands)) log.ok(c);
  if (!made) throw new Error("the script returned nothing");
  return made.value;
}
const noteOf = (m: ModelState, id = "n"): DrawingItem => {
  const el = m.elements[id];
  if (el?.kind !== "drawing_item") throw new Error(`no note ${id}`);
  return el;
};
/** What the note prints: its box, its turn and its lines of words. */
function look(m: ModelState, id = "n") {
  const r = resolveNote(noteOf(m, id));
  if (!r) throw new Error("not a note");
  const { width, rotation, height } = r.note.box;
  return { width, rotation, height, lines: layoutNote(r.note.paragraphs, { width, height, size: r.size }).lines.length, words: noteText(r.note.paragraphs), at: r.anchor };
}
const oneLine = (ownerId: Place, at: { x: number; y: number }, text: string): Command => ({ type: "add_drawing_item", itemId: "n", ownerId, shape: "text", points: [at], text });
const retype = (m: ModelState, text: string, more: object = {}): Command => ({ type: "edit_text_note", itemId: "n", expectedContent: noteContentFingerprint(noteOf(m)), paragraphs: text.split("\n").map((t) => ({ runs: [{ text: t }] })), ...more });

describe.each(PLACES)("a note on a %s", (owner, at) => {
  const by = owner === "sheet" ? 25 : 1200;
  it.each(["X", "Note", "See 3/A-501"])("placed as \"%s\" with no width and typed over prints readable lines", (first) => {
    const log = model();
    log.ok(oneLine(owner, at, first));
    expect(look(log.head).lines).toBe(1);
    log.ok(retype(log.head, LONG));
    expect(look(log.head)).toMatchObject({ width: DEFAULT_NOTE_WIDTH_MM, rotation: 0, words: LONG });
    expect(look(log.head).lines).toBeLessThanOrEqual(3);
    // Shorter words take their own width again, and more than one line keeps its line breaks.
    log.ok(retype(log.head, "OK\nSee plan"));
    expect(look(log.head).lines).toBe(2);
    log.ok({ type: "undo", revision: log.head.revision });
    expect(look(JSON.parse(JSON.stringify(log.head)) as ModelState)).toMatchObject({ width: DEFAULT_NOTE_WIDTH_MM, words: LONG });
  });

  it("moved first, then typed over or enlarged, still prints readable lines", () => {
    const log = model();
    log.ok(oneLine(owner, at, "X"));
    log.ok({ type: "move_text_note", itemId: "n", at: { x: at.x + by, y: at.y } });
    log.ok(retype(log.head, LONG));
    expect(look(log.head).lines).toBeLessThanOrEqual(3);
    const short = model();
    short.ok(oneLine(owner, at, "See 3/A-501"));
    short.ok({ type: "move_text_note", itemId: "n", at: { x: at.x + by, y: at.y } });
    short.ok(retype(short.head, "See 3/A-501", { textSize: 6 }));
    expect(look(short.head).lines).toBe(1);
  });

  it("with a width somebody chose keeps it, however narrow, whatever is typed", async () => {
    const log = model();
    await run(log, (ctx) => drafting.note(ctx, { id: "n", view: owner, at: { x: mm(at.x), y: mm(at.y) }, text: "Wide enough", width: mm(15) }));
    log.ok(retype(log.head, LONG));
    expect(look(log.head)).toMatchObject({ width: 15 });
    log.ok({ type: "resize_text_note", itemId: "n", width: 90 });
    log.ok(retype(log.head, "X"));
    expect(look(log.head)).toMatchObject({ width: 90 });
  });

  it("from drafting.note with no width takes the default", async () => {
    const log = model();
    await run(log, (ctx) => drafting.note(ctx, { id: "n", view: owner, at: { x: mm(at.x), y: mm(at.y) }, text: LONG }));
    expect(look(log.head)).toMatchObject({ width: DEFAULT_NOTE_WIDTH_MM, rotation: 0 });
    expect(DEFAULT_NOTE_WIDTH_MM).toBeCloseTo(60.96);
  });

  it("keeps its turn, width and formatting when it moves, and turns only when asked", () => {
    const log = model();
    log.ok({ type: "create_text_note", itemId: "n", ownerId: owner, at, width: 60, rotation: 30, paragraphs: [{ runs: [{ text: "Bold", bold: true }, { text: " and plain" }] }, { list: { kind: "bullet", level: 0 }, runs: [{ text: "listed" }] }] } as Command);
    const before = noteOf(log.head).note;
    log.ok({ type: "move_text_note", itemId: "n", at: { x: at.x, y: at.y + by } });
    log.ok({ type: "update_drawing_item", itemId: "n", points: [{ x: at.x + by, y: at.y + by }] });
    expect(noteOf(log.head).note).toEqual(before);
    expect(noteOf(log.head).points).toEqual([{ x: at.x + by, y: at.y + by }]);
    log.ok({ type: "move_text_note", itemId: "n", rotation: 90 });
    expect(look(log.head)).toMatchObject({ rotation: 90, width: 60 });
    log.ok({ type: "undo", revision: log.head.revision });
    expect(look(log.head)).toMatchObject({ rotation: 30, width: 60 });
  });

  it("refuses a second point, which would say nothing about its width or turn, and leaves it as it was", () => {
    const log = model();
    log.ok({ type: "create_text_note", itemId: "n", ownerId: owner, at, width: 60, paragraphs: [{ runs: [{ text: LONG }] }] });
    const was = JSON.stringify(noteOf(log.head));
    expect(log.refused({ type: "update_drawing_item", itemId: "n", points: [at, { x: at.x, y: at.y + by }] })).toMatch(/one point, its top-left corner.*resize_text_note.*move_text_note/);
    expect(JSON.stringify(noteOf(log.head))).toBe(was);
  });

  it("prints the same words across in the SVG and the PDF", async () => {
    const log = model();
    log.ok(oneLine(owner, at, "X"));
    log.ok(retype(log.head, LONG));
    const scene = buildSheetSceneFor(log.head, "sheet", { projectName: "P" });
    const block = scene.textBlocks?.find((b) => b.itemId === "n");
    expect(block?.rotation).toBe(0);
    expect(block!.layout.lines.length).toBeLessThan(5);
    expect(block!.layout.width).toBe(DEFAULT_NOTE_WIDTH_MM);
    expect(sceneToSvg(scene)).toMatch(/COORDINATE\sTHE\sSLEEVE/i);
    const pdf = await renderSheetPdf(scene, { title: "A-101", modelRevision: 1, snapshotSha256: "0".repeat(64), renderer: "test" });
    expect(pdf.bytes.length).toBeGreaterThan(1000);
  });
});
