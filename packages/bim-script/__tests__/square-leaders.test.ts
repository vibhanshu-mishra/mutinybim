/**
 * @jest-environment node
 *
 * #533: note leaders drawn with level and upright legs only (`route: "square"`, `calloutStack({ leaders: "square" })`), and a
 * column of notes on a sheet, which used to climb the page with every leader's bend above its words. All geometry is synthetic.
 */
import { buildSheetSceneFor, buildViewScene, leaderRoutes, leadersOf, sceneToSvg, withUpgradePolicy, type DrawingItem, type ModelState, type Primitive, type Vec2 } from "@permitzip/bim-kernel";
import { renderSheetPdf } from "@permitzip/bim-sheets";
import { serverProtocol } from "@permitzip/bim-sync";
import { twoLevels, type Log } from "../../bim-kernel/__tests__/a13a-fixtures";
import { defineScript, drafting, runScript, sliceModel, units, type ScriptContext } from "../src";

const { mm } = units;
const at = (x: number, y: number) => ({ x: mm(x), y: mm(y) });

async function run<T>(log: Log, body: (ctx: ScriptContext) => T): Promise<T> {
  let got: T | undefined;
  const script = defineScript({ kind: "layout", reads: { all: true }, parameters: {}, run(ctx: ScriptContext) { got = body(ctx); ctx.report("Done", 1); } });
  const out = await withUpgradePolicy(() => true, () => runScript(script, { slice: sliceModel(log.head, script.manifest.reads, [], serverProtocol().features), values: {}, scriptHash: "square-leaders" }));
  if (out.kind === "edits") for (const c of out.batches.flatMap((b) => b.commands)) log.ok(c);
  return got as T;
}
/** A detail at 1:10 with a 600 x 400 frame, placed on sheet s1. */
function model(): Log {
  const log = twoLevels("square-leaders");
  log.ok({ type: "create_view", viewId: "det", name: "Detail", viewType: "detail", props: { scale: 10 }, crop: { min: { x: -500, y: -1500 }, max: { x: 3000, y: 1500 } } });
  log.ok({ type: "add_drawing_item", itemId: "frame", ownerId: "det", shape: "rect", points: [{ x: 0, y: 0 }, { x: 600, y: 400 }] });
  log.ok({ type: "create_sheet", sheetId: "s1", number: "A-501", name: "Details" });
  log.ok({ type: "place_viewport", viewportId: "vp", sheetId: "s1", viewId: "det", center: { x: 400, y: 250 } });
  return log;
}
/** The top note's target is the farthest in, as notes are laid out by hand so their leaders nest. */
const TARGETS: readonly Vec2[] = [{ x: 120, y: 350 }, { x: 230, y: 280 }, { x: 340, y: 200 }, { x: 450, y: 120 }, { x: 555, y: 45 }];
const targetsOf = (side: "left" | "right") => (side === "right" ? TARGETS : TARGETS.map(({ x, y }) => ({ x: 600 - x, y })));
const stack = (ctx: ScriptContext, leaders?: "angled" | "square", side: "left" | "right" = "right") =>
  drafting.calloutStack(ctx, { view: "det", side, x: mm(side === "right" ? 900 : -300), topY: mm(700), width: mm(35), ...(leaders ? { leaders } : {}), notes: targetsOf(side).map((t, i) => ({ text: `NOTE ${i + 1}`, to: at(t.x, t.y) })) });
const note = (m: ModelState, id: string): DrawingItem & { readonly note: NonNullable<DrawingItem["note"]> } => {
  const el = m.elements[id];
  if (el?.kind !== "drawing_item" || !el.note) throw new Error(`no note ${id}`);
  return { ...el, note: el.note };
};
const isSquare = (path: readonly Vec2[]) => path.every((p, i) => { const q = path[i - 1]; return !q || Math.abs(p.x - q.x) < 0.01 || Math.abs(p.y - q.y) < 0.01; });
/** The long lines a note's leader prints, arrowhead strokes left out. */
const legs = (prims: readonly Primitive[], id: string) => prims.flatMap((p) => (p.kind === "line" && p.noteId === id && Math.hypot(p.a.x - p.b.x, p.a.y - p.b.y) > 3.5 ? [[p.a, p.b]] : []));
const paper = (m: ModelState, id: string) => { const b = buildViewScene(m, "det").scene.textBlocks?.find((t) => t.itemId === id); if (!b) throw new Error(`no words for ${id}`); return b; };

describe("a column of notes in a view", () => {
  it.each(["right", "left"] as const)("on the %s: every leader has right-angle bends only, ends on its target and crosses nothing", async (side) => {
    const log = model();
    const ids = await run(log, (ctx) => stack(ctx, "square", side));
    const routes = leaderRoutes(log.head, "det");
    expect(routes.map((r) => r.itemId).sort()).toEqual([...ids].sort());
    for (const r of routes) {
      expect(isSquare(r.path)).toBe(true);
      expect(r.issues).toEqual([]);
      expect(legs(buildViewScene(log.head, "det").scene.primitives, r.itemId).every(isSquare)).toBe(true);
    }
    expect(ids.map((id) => leadersOf(note(log.head, id).note)[0]?.to)).toEqual(targetsOf(side));
  });

  it("is as before when `leaders` is left out or \"angled\"", async () => {
    const [plain, angled] = [model(), model()];
    const [a, b] = [await run(plain, (ctx) => stack(ctx)), await run(angled, (ctx) => stack(ctx, "angled"))];
    const of = (m: ModelState, ids: readonly string[]) => ids.map((id) => leadersOf(note(m, id).note));
    expect(of(angled.head, b)).toEqual(of(plain.head, a));
    expect(leaderRoutes(plain.head, "det")).toEqual([]);
    // A level landing 0.18 in. out from the column, then straight to the target.
    expect(of(plain.head, a)[0]?.[0]?.elbow?.x).toBeCloseTo(900 - 0.18 * 25.4 * 10, 3);
  });

  it("stays square and on its target through a new scale, a moved note, undo and a reopened model", async () => {
    const log = model();
    const [first = ""] = await run(log, (ctx) => stack(ctx, "square"));
    const start = leaderRoutes(log.head, "det");
    const square = (m: ModelState) => { const r = leaderRoutes(m, "det"); expect(r).toHaveLength(5); expect(r.every((x) => isSquare(x.path))).toBe(true); return r; };
    log.ok({ type: "set_view_properties", viewId: "det", props: { scale: 20 } } as never);
    square(log.head);
    log.ok({ type: "undo", revision: log.head.revision } as never);
    const was = log.head.revision;
    log.ok({ type: "move_text_note", itemId: first, at: { x: 1100, y: 1000 } } as never);
    const moved = square(log.head).find((r) => r.itemId === first);
    expect(moved?.path).not.toEqual(start.find((r) => r.itemId === first)?.path);
    expect(leadersOf(note(log.head, first).note)[0]?.to).toEqual(TARGETS[0]);
    log.ok({ type: "undo", revision: was + 1 } as never);
    expect(leaderRoutes(log.head, "det")).toEqual(start);
    expect(leaderRoutes(JSON.parse(JSON.stringify(log.head)) as ModelState, "det")).toEqual(start);
  });

  it("is square to a turned note", async () => {
    const log = model();
    const id = await run(log, (ctx) => drafting.note(ctx, { view: "det", at: at(1200, 900), text: "TURNED", width: mm(30), leaders: [{ to: at(500, 200), route: "square" }] }));
    log.ok({ type: "move_text_note", itemId: id, rotation: 30 } as never);
    const path = leaderRoutes(log.head, "det")[0]?.path ?? [];
    const c = Math.cos(Math.PI / 6), s = Math.sin(Math.PI / 6);
    const turned = (k: number) => path.map((p) => ({ x: p.x * c + k * p.y * s, y: -k * p.x * s + p.y * c }));
    expect(path.length).toBeGreaterThan(2);
    expect(isSquare(turned(1)) || isSquare(turned(-1))).toBe(true);
  });

  it("where no square path is clear, still points at its target and says what is in the way", async () => {
    const log = model();
    log.ok({ type: "create_text_note", itemId: "wall", ownerId: "det", at: { x: 620, y: 450 }, width: 12, paragraphs: Array.from({ length: 12 }, () => ({ runs: [{ text: "IN THE WAY" }] })) } as never);
    log.ok({ type: "create_text_note", itemId: "under", ownerId: "det", at: { x: 100, y: 260 }, width: 60, paragraphs: Array.from({ length: 6 }, () => ({ runs: [{ text: "ALSO IN THE WAY OF ALL OF IT" }] })) } as never);
    const id = await run(log, (ctx) => drafting.note(ctx, { view: "det", at: at(900, 300), text: "BOXED IN", width: mm(30), leaders: [{ to: at(400, 200), route: "square" }] }));
    const got = leaderRoutes(log.head, "det")[0];
    expect(got).toMatchObject({ itemId: id, status: "unresolved" });
    expect(got?.issues.length).toBeGreaterThan(0);
    expect(isSquare(got?.path ?? [])).toBe(true);
    expect(leadersOf(note(log.head, id).note)[0]?.to).toEqual({ x: 400, y: 200 });
  });

  it("turns on and off for a note already drawn", async () => {
    const log = model();
    const [first = ""] = await run(log, (ctx) => stack(ctx));
    await run(log, (ctx) => drafting.leaderRouting(ctx, { view: "det", note: first, route: "square" }));
    expect(leadersOf(note(log.head, first).note)[0]).toMatchObject({ route: "square", to: TARGETS[0] });
    expect(isSquare(leaderRoutes(log.head, "det")[0]?.path ?? [])).toBe(true);
    await run(log, (ctx) => drafting.leaderRouting(ctx, { view: "det", note: first, route: "manual" }));
    expect(leaderRoutes(log.head, "det")).toEqual([]);
  });

  it("prints the same square legs on the sheet, in the SVG and in the PDF", async () => {
    const log = model();
    const ids = await run(log, (ctx) => stack(ctx, "square"));
    const scene = buildSheetSceneFor(log.head, "s1", { projectName: "P" });
    for (const id of ids) {
      const on = legs(scene.primitives, id);
      expect(on.length).toBeGreaterThan(0);
      expect(on.every(isSquare)).toBe(true);
    }
    expect(sceneToSvg(scene)).toMatch(/NOTE\s1/);
    const pdf = await renderSheetPdf(scene, { title: "A-501", modelRevision: 1, snapshotSha256: "0".repeat(64), renderer: "test" });
    expect(pdf.bytes.length).toBeGreaterThan(1000);
  });
});

describe("a column of notes on a sheet", () => {
  const onSheet = (ctx: ScriptContext, leaders?: "square") => drafting.calloutStack(ctx, { view: "s1", side: "right", x: mm(500), topY: mm(100), width: mm(40), ...(leaders ? { leaders } : {}), notes: [100, 130, 170].map((y, i) => ({ text: `NOTE ${i + 1}`, to: at(420, y) })) });

  it.each([undefined, "square"] as const)("runs down the page with each bend level with its own words (leaders: %s)", async (leaders) => {
    const log = model();
    const ids = await run(log, (ctx) => onSheet(ctx, leaders));
    const notes = ids.map((id) => note(log.head, id));
    const tops = notes.map((n) => n.points[0]?.y ?? NaN);
    expect(tops[0]).toBe(100);
    expect(tops).toEqual([...tops].sort((a, b) => a - b));
    const blocks = buildSheetSceneFor(log.head, "s1", { projectName: "P" }).textBlocks ?? [];
    for (const n of notes) {
      const block = blocks.find((b) => b.itemId === n.id);
      const elbow = leadersOf(n.note)[0]?.elbow;
      if (!block || !elbow) throw new Error("not drawn");
      expect(elbow.y).toBeGreaterThan(block.origin.y);
      expect(elbow.y).toBeLessThan(block.origin.y + block.layout.height);
      if (leaders) expect(elbow.x).toBe(420);
    }
  });

  it("the bend of a single note on a sheet is level with its words too", async () => {
    const log = model();
    const id = await run(log, (ctx) => drafting.note(ctx, { view: "s1", at: at(500, 100), text: "ONE", leaders: [{ to: at(420, 200) }] }));
    expect(leadersOf(note(log.head, id).note)[0]?.elbow?.y).toBeGreaterThan(100);
  });

  it("refuses a square leader whose target is behind the notes, and a routed one", async () => {
    const log = model();
    await expect(run(log, (ctx) => drafting.calloutStack(ctx, { view: "s1", side: "right", x: mm(500), topY: mm(100), leaders: "square", notes: [{ text: "BEHIND", to: at(520, 60) }] }))).rejects.toThrow(/not on the open side of the notes/);
    await expect(run(log, (ctx) => drafting.note(ctx, { view: "s1", at: at(500, 100), text: "ONE", leaders: [{ to: at(420, 200), route: "square" }] }))).rejects.toThrow(/route "square" works on a plan, section, elevation or detail, not a sheet/);
  });
});

it("is refused while an older copy is connected, which would lose it", () => {
  const log = model();
  const make = { type: "create_text_note", itemId: "n", ownerId: "det", at: { x: 900, y: 300 }, width: 30, paragraphs: [{ runs: [{ text: "N" }] }], leaders: [{ to: { x: 500, y: 200 }, route: "square" }] };
  const older = (f: string) => f !== "annotation:square_leaders";
  expect(log.refused(make, older)).toMatch(/A square leader can't be saved yet/);
  log.ok(make);
  expect(log.refused({ type: "move_text_note", itemId: "n", at: { x: 950, y: 300 } }, older)).toMatch(/This note has a square leader/);
  expect(paper(log.head, "n").itemId).toBe("n");
});
