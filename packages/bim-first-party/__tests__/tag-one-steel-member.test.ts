/**
 * @jest-environment node
 *
 * A tag on one joist of a laid-out steel floor or roof. The members are not elements, and the layout numbers them again
 * when it changes. A tag follows its joist while it is the same one, and says "?" once it is not.
 */
import { buildSheetSceneFor, documentIndex, playCopy, sceneToSvg, tagLines, tagPieceProblem, tagPiecesOf, tagTarget, type Command, type DrawingItem, type ModelState, type ViewElement } from "@permitzip/bim-kernel";
import { withModelStatePacks } from "@permitzip/bim-kernel/packs";
import { documents, structural, type SteelFloorSpec } from "@permitzip/bim-script";
import { LintEngine, DEFAULT_LINT_CONFIG } from "@permitzip/bim-lint";
import { Log } from "../../bim-kernel/__tests__/a13a-fixtures";
import { apply, edit, failure, floor, FT, ft, IN, inch, roof, run } from "../../bim-pack-structural/__tests__/fixtures/steel-deck";

const J5 = "J5:wW-1>wE-1";
const HEAD = { x: ft(5), y: ft(-2) };
const HEAD_MM = { x: 5 * FT, y: -2 * FT };
const LAYOUT: NonNullable<SteelFloorSpec["layout"]> = { joist: "1000S162-54", rim: "1000T200-54", spacingMm: 16 * IN, directionDeg: 0, supports: ["wW-1", "wE-1"], headerPlies: 2, trimmerPlies: 2 };
const view = (id: string) => (ctx: Parameters<Parameters<typeof edit>[1]>[0]) => void documents.planView(ctx, { id, name: `Framing ${id}`, level: "L2", scale: 48, discipline: "structure", detailLevel: "medium" });
const tagOf = (m: ModelState, id = "T"): DrawingItem => { const t = m.elements[id]; if (t?.kind !== "drawing_item" || !t.tag) throw new Error(`no tag ${id}`); return t; };
const prints = (m: ModelState, id = "T") => withModelStatePacks(m, () => tagLines(m, tagOf(m, id).tag!));
const problem = (m: ModelState, id = "T") => withModelStatePacks(m, () => tagPieceProblem(m, tagOf(m, id).tag!));
const lost = (m: ModelState) => withModelStatePacks(m, () => { const e = new LintEngine(); e.build(m, []); return e.check({ config: DEFAULT_LINT_CONFIG }).filter((f) => f.rule === "annotation-lost-anchor").map((f) => f.message); });

let base: ModelState;
beforeAll(async () => {
  base = await edit(await edit(await floor({ holes: [] }), view("P")), (ctx) => void documents.tag(ctx, { id: "T", view: "P", element: "SF", piece: "J5", at: HEAD, fields: ["mark", "section", "length"] }));
}, 100000);

describe("a tag on one joist", () => {
  it("names the joist by its mark and stores its key and where it stands", () => {
    expect(tagOf(base).tag!.piece).toMatchObject({ key: J5, role: "joist", dir: { x: 1, y: 0 } });
    expect(prints(base)).toEqual(["J5", "1000S162-54", `16'-0"`]);
    expect(problem(base)).toBeNull();
    expect(lost(base)).toEqual([]);
  });

  it("prints on the sheet, with its leader on that joist and no other", async () => {
    const m = await edit(base, (ctx) => { const s = documents.sheet(ctx, { id: "S", number: "S-1", name: "Framing" }); documents.place(ctx, s, "P", { x: inch(14), y: inch(11) }); });
    const svg = withModelStatePacks(m, () => sceneToSvg(buildSheetSceneFor(m, "S", { projectName: "Test" })));
    expect(svg).toContain(">J5<");
    expect(svg).toContain(">1000S162-54<");
    const joist = withModelStatePacks(m, () => tagPiecesOf(m.elements, "SF").find((p) => p.key === J5)!);
    const at = tagOf(m).tag!.piece!.at!;
    expect([at.x, at.y]).toEqual([expect.closeTo((joist.a.x + joist.b.x) / 2, 0), expect.closeTo(joist.a.y, 0)]);
  });

  it("refuses a joist that isn't there, a name two members share, a second tag, and a view that isn't a plan", async () => {
    const tag = (piece: string, extra: object = {}) => (ctx: Parameters<Parameters<typeof edit>[1]>[0]) => void documents.tag(ctx, { view: "P", element: "SF", piece, at: HEAD, ...extra });
    expect(await failure(base, tag("J99"))).toMatch(/has no piece "J99" to tag. It is laid out as/);
    expect(await failure(base, tag("J5"))).toMatch(/J5 already has a tag in that view, "T"/);
    expect(await failure(base, (ctx) => void documents.tag(ctx, { view: "P", element: "FL2", piece: "J5", at: HEAD }))).toMatch(/not laid out as pieces/);
    // A joist cut by a hole is two members with one mark: each has its own key.
    const holed = await edit(await floor(), view("P"));
    expect(await failure(holed, tag("J4"))).toMatch(/2 pieces of SF are marked J4: J4:.*Name one/);
    expect(await edit(holed, tag("J4:wW-1>H-hole1", { id: "T" })).then((m) => prints(m))).toEqual(["J4"]);
    const cut = await edit(base, (ctx) => void documents.sectionView(ctx, { id: "X", name: "X", from: { x: ft(8), y: ft(-1) }, to: { x: ft(8), y: ft(13) }, depth: ft(4) }));
    expect(await failure(cut, tag("J5", { view: "X" }))).toMatch(/goes in a plan/);
  });

  it("lists the members, the tags on them and the tags that lost theirs", async () => {
    const heard: unknown[] = [];
    await run(base, (ctx) => { const r = documents.tagPieces(ctx, "SF"); heard.push(r.pieces.find((p) => p.key === J5), r.stale); ctx.report("Pieces", { count: r.pieces.length }); });
    expect(heard).toEqual([expect.objectContaining({ mark: "J5", role: "joist", size: "1000S162-54", tags: ["T"] }), []]);
  });
});

describe("when the framing is laid again", () => {
  const again = (m: ModelState, layout: Partial<typeof LAYOUT>) => edit(m, (ctx) => void structural.steelFloor(ctx, { floor: "FL2", id: "SF", layout: { ...LAYOUT, ...layout } }));

  it("follows the same joist to a new section", async () => {
    expect((await again(base, { joist: "1000S200-68" }).then((m) => prints(m)))!.slice(0, 2)).toEqual(["J5", "1000S200-68"]);
  });

  it("never moves to the joist that takes its number", async () => {
    const m = await again(base, { spacingMm: 12 * IN });
    const now = withModelStatePacks(m, () => tagPiecesOf(m.elements, "SF"));
    // There is a J5 at the new spacing, somewhere else.
    expect(now.some((p) => p.key === J5)).toBe(true);
    expect(prints(m)).toBeNull();
    expect(problem(m)).toMatch(/numbered again and J5:wW-1>wE-1 is now another piece/);
    expect(lost(m)).toEqual([expect.stringMatching(/A tag on Framing P prints "\?"/)]);
    // It is not lost: laid as it was, it is the same joist again.
    expect(prints(await again(m, {}))!.slice(0, 1)).toEqual(["J5"]);
    // Naming one by hand is the way to point it at another.
    const fixed = await edit(m, (ctx) => documents.updateTag(ctx, "T", { piece: "J6" }));
    expect([prints(fixed)![0], problem(fixed), lost(fixed)]).toEqual(["J6", null, []]);
  });

  it("says so when the joist is gone, and a change to the tag's look doesn't hide it", async () => {
    const m = await again(base, { joists: { "5": { skip: true } } } as never);
    expect(problem(m)).toMatch(/no longer in the layout/);
    const styled = await edit(m, (ctx) => documents.updateTag(ctx, "T", { leader: false }));
    expect(tagOf(styled).tag!.piece).toEqual(tagOf(m).tag!.piece);
    expect(prints(styled)).toBeNull();
  });

  it("doesn't read a floor widened behind its first joist as the same numbering", async () => {
    // The joists are counted from the edge, so an edge 16 in further back gives every joist the next one's number.
    const slab = base.elements["FL2"];
    if (slab?.kind !== "slab") throw new Error("no floor");
    const wide = { ...base, revision: (base.revision + 1) as typeof base.revision, elements: { ...base.elements, FL2: { ...slab, outline: [[0, -16], [192, -16], [192, 144], [0, 144]].map(([x, y]) => ({ x: x! * IN, y: y! * IN })) } } };
    expect(withModelStatePacks(wide, () => tagPiecesOf(wide.elements, "SF").some((p) => p.key === J5))).toBe(true);
    expect(prints(wide)).toBeNull();
  });

  it("keeps its joist when the floor and its walls move together, and comes back with undo and redo", () => {
    const m = new Log(base);
    const at = tagOf(base).tag!.piece!.at!;
    const move = m.ok({ type: "move_elements", ids: ["FL2", "wW-1", "wE-1"], delta: { x: 5 * FT, y: 3 * FT, z: 0 } });
    expect(prints(m.head)).toEqual(prints(base));
    // Its leader follows the joist, not the place the joist left.
    const end = withModelStatePacks(m.head, () => tagTarget(m.head, m.head.elements["P"] as ViewElement, tagOf(m.head).tag!, HEAD_MM))!;
    expect(end.y).toBeCloseTo(at.y + 3 * FT, 0);
    const back = m.ok({ type: "undo", revision: move.revision });
    expect(prints(m.head)).toEqual(prints(base));
    m.ok({ type: "undo", revision: back.revision });
    expect(prints(m.head)).toEqual(prints(base));
    const gone = m.ok({ type: "delete_drawing_item", itemId: "T" });
    expect(m.head.elements["T"]).toMatchObject({ deleted: true });
    m.ok({ type: "undo", revision: gone.revision });
    expect(tagOf(m.head).tag).toEqual(tagOf(base).tag);
  });
});

describe("kept with the model", () => {
  it("through save and reopen", async () => {
    const reopened = JSON.parse(JSON.stringify(base)) as ModelState;
    expect(prints(reopened)).toEqual(prints(base));
    expect(documentIndex(reopened).tagsByElement.get("SF")?.map((t) => t.id)).toEqual(["T"]);
  });

  it("as parts too, and on a roof", async () => {
    const saved = await edit(base, (ctx) => void structural.saveSteelFloor(ctx, "FL2"));
    expect(prints(saved)).toEqual(prints(base));
    const r = await edit(await roof(), (ctx) => { documents.planView(ctx, { id: "P", name: "Roof", level: "L1", scale: 48, discipline: "structure" }); documents.tag(ctx, { id: "T", view: "P", element: "SR", piece: "R3-f0", at: HEAD, fields: ["mark", "size"] }); });
    expect(prints(r)).toEqual(["R3-f0", "800S162-54"]);
  });

  it("goes when its framing does", () => {
    expect(apply(base, [{ type: "delete_elements", ids: ["SF"], policy: "disconnect" } as Command]).elements["T"]).toBeUndefined();
  });

  it("tells a guest the section and no load or strength", () => {
    const guest = withModelStatePacks(base, () => playCopy(base).model);
    const read = (m: ModelState) => withModelStatePacks(m, () => tagPiecesOf(m.elements, "SF"));
    expect(read(guest)).toEqual(read(base));
    expect(JSON.stringify([guest.elements["SF"], guest.elements["T"] ?? null])).not.toMatch(/Synthetic|Psf|fyKsi/);
  });
});
