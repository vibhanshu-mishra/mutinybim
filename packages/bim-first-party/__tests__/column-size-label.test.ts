/**
 * @jest-environment node
 *
 * A column is labelled by its size alone, whatever it is made of: a leader with
 * the size on it, a steel column's special base plate and typed comment under
 * it, and never its mark (C2A). Holds on the printed plan, in tags placed
 * earlier and in Tag all.
 */
import { DEFAULT_SETTINGS, asRevision, buildViewScene, planAutoTags, tagLines, type ModelState, type Primitive } from "@permitzip/bim-kernel";
import { Log } from "../../bim-kernel/__tests__/a13a-fixtures";
import { installFirstPartyAddOns } from "../src";

installFirstPartyAddOns();

const IN = 25.4;
interface Col { readonly id: string; readonly x: number; readonly y?: number; readonly steel?: boolean; readonly w?: number; readonly d?: number; readonly values?: Record<string, unknown>; readonly classId?: string }

function plan(columns: readonly Col[], over: { readonly metric?: boolean; readonly discipline?: string } = {}): Log {
  const m = new Log({ modelId: "column-size-label", revision: asRevision(0), elements: {}, connections: [], settings: { ...DEFAULT_SETTINGS, ...(over.metric ? { unitSystem: "metric" as const } : {}) } });
  m.ok({ type: "create_level", levelId: "L1", name: "Level 1", elevationMm: 0 });
  m.ok({ type: "create_level", levelId: "L2", name: "Level 2", elevationMm: 3600 });
  for (const c of columns) m.ok({
    type: "create_element", kind: "column", elementId: c.id, levelId: "L1", material: c.steel ? "steel" : "concrete",
    ...(c.steel ? { classId: "struct.column_steel" } : c.classId ? { classId: c.classId } : {}),
    placement: { kind: "point", position: { x: c.x, y: c.y ?? 0 } }, size: { widthMm: c.w ?? 24 * IN, depthMm: c.d ?? 24 * IN, heightMm: 3600 },
    values: { mark: `C-${c.id}`, ...c.values },
  });
  m.ok({ type: "create_view", viewId: "plan", name: "plan", viewType: "floor_plan", crop: { min: { x: -6000, y: -6000 }, max: { x: 30000, y: 12000 } }, props: { level: "Level 1", scale: 48, discipline: over.discipline ?? "structure" } });
  return m;
}
type Text = Extract<Primitive, { kind: "text" }>;
const texts = (m: ModelState): Text[] => buildViewScene(m, "plan").scene.primitives.filter((p): p is Text => p.kind === "text");
const said = (m: ModelState) => texts(m).map((t) => t.text).sort();

const FRAME: readonly Col[] = [
  { id: "2A", x: 0 },
  { id: "2B", x: 7000, w: 18 * IN, d: 30 * IN },
  { id: "2C", x: 14000, steel: true, w: 152, d: 152, values: { "struct.section": "HSS6X6X1/4", "struct.base_plate": "BP1", "struct.grade_note": "65 KSI" } },
  { id: "2D", x: 21000, steel: true, w: 203, d: 247, values: { "struct.section": "W10X33" } },
];

describe("a column's label", () => {
  it("is its size on a leader for concrete, HSS and wide-flange alike, with a special base plate under it", () => {
    const m = plan(FRAME).head;
    expect(said(m)).toEqual(["18x30", "24x24", "BP1 - 65 KSI", "HSS6X6X1/4", "W10X33"].sort());
    // Along the leader, which rises away from the column at 35 degrees.
    for (const t of texts(m)) expect(Math.abs(t.rotate ?? 0)).toBeCloseTo(35);
  });

  it("is in millimetres in a metric model", () => {
    expect(said(plan([{ id: "1", x: 0, w: 600, d: 450 }], { metric: true }).head)).toEqual(["600x450"]);
  });

  it("names a precast column by its width and depth too", () => {
    expect(said(plan([{ id: "1", x: 0, classId: "struct.column_precast", values: { "struct.section": "PC24X24" } }]).head)).toEqual(["24x24"]);
  });

  it("carries no base plate on a concrete column, and nothing under a steel one with no mark", () => {
    expect(said(plan([{ id: "1", x: 0, values: { "struct.base_plate": "BP1" } }]).head)).toEqual(["24x24"]);
    expect(said(plan([{ id: "1", x: 0, steel: true, values: { "struct.section": "W10X33", "struct.base_plate_size": 'PL 14"x14"x1"' } }]).head)).toEqual(["W10X33"]);
  });

  it("does not guess a steel column's size from the box round it", () => {
    expect(said(plan([{ id: "1", x: 0, steel: true }]).head)).toEqual([]);
  });

  it("replaces a mark tag somebody placed on it, and leaves the tag in the model", () => {
    const m = plan(FRAME);
    const clean = said(m.head);
    for (const c of FRAME) m.ok({ type: "add_drawing_item", itemId: `tag-${c.id}`, ownerId: "plan", shape: "tag", points: [{ x: c.x + 900, y: 900 }], tag: { elementId: c.id, template: "mark", leader: true } });
    expect(said(m.head)).toEqual(clean);
    expect(m.head.elements["tag-2A"]).toBeDefined();
  });

  it("is what a tag prints where the plan states no key, whatever the tag asks for", () => {
    const m = plan(FRAME, { discipline: "architecture" });
    m.ok({ type: "add_drawing_item", itemId: "tag", ownerId: "plan", shape: "tag", points: [{ x: 900, y: 900 }], tag: { elementId: "2A", template: "mark", leader: true } });
    expect(said(m.head)).toEqual(["24x24"]);
    for (const tag of [{ template: "mark" }, { template: "auto" }, { template: "fields", fields: ["mark"] }] as const)
      expect(tagLines(m.head, { elementId: "2C", leader: false, ...tag } as never)).toEqual(["HSS6X6X1/4", "BP1 - 65 KSI"]);
  });

  it("is never doubled by Tag all, even with a style asked for by name", () => {
    const m = plan(FRAME).head;
    const run = planAutoTags(m, "plan", { categories: ["column"], idPrefix: "t" });
    expect(run.items).toEqual([]);
    expect(run.skipped.map((s) => s.code)).toEqual(["plan_key", "plan_key", "plan_key", "plan_key"]);
    expect(planAutoTags(m, "plan", { categories: ["column"], idPrefix: "t", styleId: "mark-plain" }).items).toEqual([]);
  });

  it("turns its leader where columns crowd, words still reading left to right and clear of each other", () => {
    // One behind the other along the usual leader, so both can't lead the same way.
    const m = plan([0, 1, 2, 3].map((i) => ({ id: `${i}`, x: -i * 430, y: i * 301, w: 12 * IN, d: 12 * IN }))).head;
    const at = texts(m);
    expect(at.map((t) => t.text)).toEqual(["12x12", "12x12", "12x12", "12x12"]);
    expect(new Set(at.map((t) => Math.sign(t.rotate ?? 0))).size).toBe(2);
    for (const t of at) expect(Math.abs(t.rotate ?? 0)).toBeLessThan(90);
    for (const [i, a] of at.entries()) for (const b of at.slice(i + 1)) expect(Math.hypot(a.at.x - b.at.x, a.at.y - b.at.y)).toBeGreaterThan(5);
  });
});
