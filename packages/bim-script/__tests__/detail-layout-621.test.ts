/**
 * @jest-environment node
 *
 * #621: "details" arranges detail views in rows from the bottom right, leftwards then upwards, as many to a row
 * as fit, with the title rules of a row on one line. It keeps scales and numbers, and says what does not fit.
 */
import { DEFAULT_SETTINGS, executeCommand, layoutSheet, planCommit, sheetDrawingArea, sheetLayoutCommand, sheetViewportOverlaps, viewTitleInk, withUpgradePolicy, type Changeset, type Command, type ModelState, type Primitive, type Revision, type Sheet, type ViewElement, type Viewport } from "@permitzip/bim-kernel";
import { installFirstPartyAddOns } from "@permitzip/bim-first-party";

installFirstPartyAddOns();

const apply = (from: ModelState, commands: readonly Command[]): ModelState => withUpgradePolicy(() => true, () => commands.reduce<ModelState>((m, c) => {
  const r = executeCommand(m, c);
  if (!r.ok) throw new Error(`${c.type}: ${r.error.message}`);
  return { ...r.model, revision: (m.revision + 1) as Revision };
}, from));

/** Detail views of the given model sizes in mm, all at scale 16, numbered in order and dropped in a heap. */
function sheet(sizes: ReadonlyArray<readonly [number, number]>, discipline = "structure", names: readonly string[] = []): ModelState {
  return apply({ modelId: "m621", revision: 0 as Revision, elements: {}, connections: [], settings: DEFAULT_SETTINGS }, [
    { type: "create_sheet", sheetId: "s", number: "S-9", name: "Details" },
    ...sizes.flatMap(([w, h], i): Command[] => [
      { type: "create_view", viewId: `v${i + 1}`, name: names[i] ?? `Detail ${i + 1}`, viewType: "detail", crop: { min: { x: 0, y: 0 }, max: { x: w, y: h } }, props: { scale: 16, discipline } },
      { type: "place_viewport", viewportId: `p${i + 1}`, sheetId: "s", viewId: `v${i + 1}`, center: { x: 100 + i, y: 100 + i } },
    ]),
  ]);
}

const vp = (m: ModelState, n: number) => m.elements[`p${n}`] as Viewport;
const area = (m: ModelState) => sheetDrawingArea(m.elements.s as Sheet);
const arrange = (m: ModelState) => {
  const { command, layout } = sheetLayoutCommand(m, "s", { mode: "details" });
  return { model: command ? apply(m, [command]) : m, layout };
};
/** The paper height of a placed detail's title rule. */
function ruleY(m: ModelState, n: number): number {
  const prims: Primitive[] = [];
  const v = vp(m, n);
  viewTitleInk(m, v, m.elements[v.viewId] as ViewElement, n, { center: v.center, size: v.size }, prims);
  const rule = prims.find((p) => p.kind === "line");
  if (rule?.kind !== "line") throw new Error(`no rule under ${n}`);
  return Math.round(rule.a.y * 10) / 10;
}
/** Numbers row by row from the bottom, each row from the right. */
function rows(m: ModelState, count: number): number[][] {
  const byRule = new Map<number, number[]>();
  for (let n = 1; n <= count; n++) byRule.set(ruleY(m, n), [...(byRule.get(ruleY(m, n)) ?? []), n]);
  return [...byRule].sort(([a], [b]) => b - a).map(([, list]) => list.sort((a, b) => vp(m, b).center.x - vp(m, a).center.x));
}
/** A frame about a third of the sheet's drawing width at scale 16, so three fit a row. */
const third = (m: ModelState, h = 1600): readonly [number, number] => [((area(m).max.x - area(m).min.x) / 3 - 30) * 16, h];
const EMPTY = sheet([]);

describe("detail sheet arrangement (#621)", () => {
  it.each([
    [5, [[1, 2, 3], [4, 5]]],
    [6, [[1, 2, 3], [4, 5, 6]]],
    [9, [[1, 2, 3], [4, 5, 6], [7, 8, 9]]],
  ])("puts %i details in rows from the bottom right", (count, expected) => {
    const m = arrange(sheet(Array.from({ length: count }, () => third(EMPTY)))).model;
    expect(rows(m, count)).toEqual(expected);
    expect(sheetViewportOverlaps(m, "s")).toEqual([]);
  });

  it("takes more columns when the details are small: sixteen in two rows", () => {
    const m = arrange(sheet(Array.from({ length: 16 }, () => [1000, 900] as const))).model;
    const found = rows(m, 16);
    expect(found[0]!.length).toBeGreaterThanOrEqual(8);
    expect(found.flat()).toEqual(Array.from({ length: 16 }, (_, i) => i + 1));
  });

  it("lines up title rules under drawings of different heights, without changing any scale or number", () => {
    const before = sheet([[1800, 2400], [1800, 800], [1800, 1600]], "civil", ["Bollard", "A very long detail name that runs well past the frame it sits under, on purpose, to take room", "Curb"]);
    const after = arrange(before).model;
    expect(new Set([1, 2, 3].map((n) => ruleY(after, n))).size).toBe(1);
    expect((after.elements.s as Sheet).viewIds).toEqual((before.elements.s as Sheet).viewIds);
    expect([1, 2, 3].map((n) => [vp(after, n).scale, vp(after, n).size])).toEqual([1, 2, 3].map((n) => [vp(before, n).scale, vp(before, n).size]));
    expect(sheetViewportOverlaps(after, "s")).toEqual([]);
  });

  it("stays inside the drawing area, clear of the border and the title strip", () => {
    const m = arrange(sheet(Array.from({ length: 5 }, () => third(EMPTY)))).model;
    const box = area(m);
    for (let n = 1; n <= 5; n++) {
      const v = vp(m, n);
      expect(v.center.x + v.size.x / 2).toBeLessThanOrEqual(box.max.x + 0.1);
      expect(v.center.x - v.size.x / 2).toBeGreaterThanOrEqual(box.min.x - 0.1);
      expect(ruleY(m, n)).toBeLessThan(box.max.y);
    }
  });

  it("names what has no room, leaves it where it was and places none out of turn", () => {
    const tall = (area(EMPTY).max.y - area(EMPTY).min.y - 30) * 16;
    const m = sheet([third(EMPTY, tall * 0.7), third(EMPTY, tall * 0.7), third(EMPTY, tall * 0.7), third(EMPTY, tall * 0.7), [500, 500]]);
    const { layout } = arrange(m);
    expect(layout.moves.map((mv) => mv.viewportId)).toEqual(["p1", "p2", "p3"]);
    expect(layout.unplaced.map((u) => u.viewportId)).toEqual(["p4", "p5"]);
    expect(layout.unplaced[0]!.reason).toMatch(/stays where it was/);
  });

  it("reports a detail too big for the sheet and arranges the rest", () => {
    const { layout } = arrange(sheet([[100_000, 500], [500, 500]]));
    expect(layout.unplaced.map((u) => u.viewportId)).toEqual(["p1"]);
    expect(layout.moves.map((mv) => mv.viewportId)).toEqual(["p2"]);
  });

  it("refuses a sheet holding anything else, and refuses to change scales", () => {
    const mixed = apply(sheet([[500, 500]]), [
      { type: "create_view", viewId: "mech", name: "Duct detail", viewType: "detail", props: { discipline: "mechanical" } },
      { type: "place_viewport", viewportId: "pm", sheetId: "s", viewId: "mech", center: { x: 300, y: 300 } },
    ]);
    expect(() => layoutSheet(mixed, "s", { mode: "details" })).toThrow(/"Duct detail".*trade such as structural or civil/);
    expect(() => layoutSheet(sheet([[500, 500]]), "s", { mode: "details", fitScales: true })).toThrow(/keeps every detail's scale/);
  });

  it("is one edit that undo takes back, and gives the same answer after save and reopen", () => {
    const start = sheet(Array.from({ length: 5 }, () => third(EMPTY)));
    const { command } = sheetLayoutCommand(start, "s", { mode: "details" });
    const history: Changeset[] = [];
    let head = start;
    const commit = (c: Command) => {
      const d = planCommit(head, [], { idempotencyKey: `k${history.length}`, baseRevision: head.revision, actor: { id: "a", name: "A", kind: "human" }, command: c }, () => "2027-01-02T00:00:00.000Z", history);
      if (!d.ok) throw new Error(d.error.message);
      head = d.model;
      history.push(d.changeset);
      return d.changeset;
    };
    const laid = commit(command!);
    expect(layoutSheet(JSON.parse(JSON.stringify(head)) as ModelState, "s", { mode: "details" }).moves).toEqual(layoutSheet(head, "s", { mode: "details" }).moves);
    expect(sheetLayoutCommand(head, "s", { mode: "details" }).command).toBeNull();
    commit({ type: "undo", revision: laid.revision });
    expect([1, 2, 3, 4, 5].map((n) => vp(head, n).center)).toEqual([1, 2, 3, 4, 5].map((n) => vp(start, n).center));
  });
});
