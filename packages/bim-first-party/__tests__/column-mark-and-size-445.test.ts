/**
 * @jest-environment node
 *
 * A column tag set to show the mark and the size prints both (#445). The mark is where the column stands on the grid,
 * C1A at lines 1 and A, whatever mark is stored on it. Every other column stays labelled by its size alone.
 *
 * Fails before this change: a tag with both fields printed one of them.
 */
import { DEFAULT_SETTINGS, asRevision, buildViewScene, planAutoTags, sceneToSvg, sheetProof, tagLines, tagStylePresets, tagStyleResolution, type BimElement, type ModelState, type Primitive, type TagSpec } from "@permitzip/bim-kernel";
import { Log } from "../../bim-kernel/__tests__/a13a-fixtures";
import { installFirstPartyAddOns } from "../src";

installFirstPartyAddOns();

const IN = 25.4;
/** The built-in style to start from, saved in the model as the Tag styles window and a script save it. */
const BOTH = "mark-and-size";
const PRESET = tagStylePresets().find((p) => p.id === "structural.column_mark_size");

/** Lines 1 to 4 along x at 7 m, A and B along y at 6 m; steel at 1/A, concrete at 2/A, a tube at 1/B, steel off the grid. */
function site(over: { readonly metric?: boolean; readonly labels?: readonly string[] } = {}): Log {
  const m = new Log({ modelId: "column-mark-and-size", revision: asRevision(0), elements: {}, connections: [], settings: { ...DEFAULT_SETTINGS, ...(over.metric ? { unitSystem: "metric" as const } : {}) } });
  m.ok({ type: "create_level", levelId: "L1", name: "Level 1", elevationMm: 0 });
  const grid = (label: string, start: object, end: object) => m.ok({ type: "create_element", kind: "grid", levelId: "L1", elementId: `g-${label}`, label, placement: { kind: "line", start, end } });
  (over.labels ?? ["1", "2", "3", "4"]).forEach((label, i) => grid(label, { x: i * 7000, y: -2000 }, { x: i * 7000, y: 8000 }));
  grid("A", { x: -2000, y: 0 }, { x: 23000, y: 0 });
  grid("B", { x: -2000, y: 6000 }, { x: 23000, y: 6000 });
  const column = (id: string, x: number, y: number, steel: boolean, values: Record<string, unknown>, w = 254, d = 254) =>
    m.ok({ type: "create_element", kind: "column", elementId: id, levelId: "L1", material: steel ? "steel" : "concrete", ...(steel ? { classId: "struct.column_steel" } : {}), placement: { kind: "point", position: { x, y } }, size: { widthMm: w, depthMm: d, heightMm: 3600 }, values });
  column("steel", 0, 0, true, { mark: "C7", "struct.section": "W10X33" });
  column("concrete", 7000, 0, false, { mark: "C2B" }, 16 * IN, 24 * IN);
  column("tube", 0, 6000, true, { "struct.section": "HSS6X6X1/4", "struct.base_plate": "BP1", "struct.grade_note": "65 KSI" }, 152, 152);
  column("off", 10_500, 3000, true, { mark: "C9", "struct.section": "W8X31" });
  column("bare", 14_000, 0, true, { mark: "C3" });
  if (!PRESET) throw new Error("no column mark and size preset");
  m.ok({ type: "create_tag_style", styleId: BOTH, name: PRESET.name, lines: PRESET.lines, appliesTo: PRESET.appliesTo, box: PRESET.box });
  m.ok({ type: "create_tag_style", styleId: "size-only", name: "Size", lines: ["{size}"], appliesTo: ["column"], box: "none" });
  m.ok({ type: "create_view", viewId: "plan", name: "plan", viewType: "floor_plan", crop: { min: { x: -4000, y: -4000 }, max: { x: 24000, y: 10000 } }, props: { level: "Level 1", scale: 48, discipline: "structure", hiddenCategories: ["grids"] } });
  return m;
}
const style = (m: Log, lines: readonly string[], more: object = {}) => { m.ok({ type: "create_tag_style", styleId: "own", name: "Own", lines, appliesTo: ["column"], box: "none", ...more }); return "own"; };
const said = (m: ModelState) => buildViewScene(m, "plan").scene.primitives.filter((p): p is Extract<Primitive, { kind: "text" }> => p.kind === "text").map((t) => t.text).sort();
const says = (m: ModelState, elementId: string, over: Partial<TagSpec> = { styleId: BOTH }) => tagLines(m, { elementId, template: "auto", leader: false, ...over });
const tag = (m: Log, elementId: string, over: Partial<TagSpec> = { styleId: BOTH }) =>
  m.ok({ type: "add_drawing_item", itemId: `t-${elementId}`, ownerId: "plan", shape: "tag", points: [{ x: 1500, y: 1500 }], tag: { elementId, template: "auto", leader: true, ...over } });

describe("a column tag set to show mark and size", () => {
  it("prints the grid mark over the size, then a special base plate", () => {
    const { head } = site();
    expect(says(head, "steel")).toEqual(["C1A", "W10X33"]);
    expect(says(head, "concrete")).toEqual(["C2A", "16x24"]);
    expect(says(head, "tube")).toEqual(["C1B", "HSS6X6X1/4", "BP1 - 65 KSI"]);
    expect(says(site({ metric: true }).head, "concrete")).toEqual(["C2A", "406x610"]);
  });

  it("keeps the order and words the style or the tag asks for", () => {
    const m = site();
    style(m, ["{size} ({mark})"]);
    expect(says(m.head, "steel", { styleId: "own" })).toEqual(["W10X33 (C1A)"]);
    expect(says(m.head, "steel", { template: "fields", fields: ["mark", "size"] })).toEqual(["C1A", "W10X33"]);
    expect(says(m.head, "concrete", { template: "fields", fields: ["section", "mark"] })).toEqual(["16x24", "C2A"]);
  });

  it("takes no mark off an intersection, and no size that isn't stored", () => {
    const { head } = site();
    expect(says(head, "off")).toEqual(["W8X31"]);
    expect(says(head, "bare")).toEqual(["C3A"]);
    expect(tagStyleResolution(head, head.elements.bare as BimElement, ["{mark}", "{size}"])).toEqual({ omitted: ["size"], flagged: [], unknown: [] });
    // Neither: the typed mark C3 is still not printed in their place.
    const gone = { ...head, elements: Object.fromEntries(Object.entries(head.elements).filter(([, el]) => el.kind !== "grid")) };
    expect(says(gone, "bare")).toEqual(["?"]);
    expect(says(gone, "steel")).toEqual(["W10X33"]);
  });

  it("follows the column, the grid and the section", () => {
    const m = site();
    m.ok({ type: "move_elements", ids: ["steel"], delta: { x: 21_000, y: 6000 } });
    m.ok({ type: "set_element_values", elementIds: ["steel"], values: { "struct.section": "W12X26" } });
    expect(says(m.head, "steel")).toEqual(["C4B", "W12X26"]);
  });

  it("keeps two number labels apart", () => {
    const m = site({ labels: ["1", "2.5", "3", "4"] });
    expect(says(m.head, "concrete")).toEqual(["C2.5A", "16x24"]);
    m.ok({ type: "delete_elements", ids: ["g-A"], policy: "disconnect" });
    m.ok({ type: "create_element", kind: "grid", levelId: "L1", elementId: "g-12", label: "12", placement: { kind: "line", start: { x: -2000, y: 0 }, end: { x: 23000, y: 0 } } });
    expect(says(m.head, "steel")).toEqual(["C1-12", "W10X33"]);
  });
});

describe("on a plan", () => {
  const KEYS = ["16x24", "BP1 - 65 KSI", "HSS6X6X1/4", "W10X33", "W8X31"];

  it("replaces that column's size key, once, and no other column's", () => {
    const m = site();
    expect(said(m.head)).toEqual(KEYS);
    tag(m, "steel");
    expect(said(m.head)).toEqual([...KEYS, "C1A"].sort());
    expect(sceneToSvg(buildViewScene(m.head, "plan").scene)).toContain(">C1A<");
  });

  it.each([["the default style", {}], ["a mark tag", { template: "mark" }], ["a mark field alone", { template: "fields", fields: ["mark"] }], ["the size style", { styleId: "size-only" }]] as const)("still prints the size alone for %s", (_what, over) => {
    const m = site();
    tag(m, "steel", over as Partial<TagSpec>);
    expect(said(m.head)).toEqual(KEYS);
    expect(says(m.head, "steel", over as Partial<TagSpec>)).toEqual(["W10X33"]);
  });

  it("is what Tag all places when the style is asked for by name, and only then", () => {
    const { head } = site();
    expect(planAutoTags(head, "plan", { categories: ["column"], idPrefix: "t" }).items).toEqual([]);
    const run = planAutoTags(head, "plan", { categories: ["column"], idPrefix: "t", styleId: BOTH });
    expect(run.items.map((i) => i.elementId).sort()).toEqual(["bare", "concrete", "off", "steel", "tube"]);
    const m = site();
    for (const i of run.items) m.ok({ type: "add_drawing_item", itemId: i.itemId, ownerId: "plan", shape: "tag", points: [i.at], tag: i.tag });
    expect(said(m.head)).toEqual([...KEYS, "C1A", "C1B", "C2A", "C3A"].sort());
    m.ok({ type: "create_sheet", sheetId: "s", number: "S-1", name: "S" });
    m.ok({ type: "place_viewport", viewportId: "vp", sheetId: "s", viewId: "plan", center: { x: 330, y: 300 }, scale: 96 });
    expect(sheetProof(m.head, "s").findings).toEqual([]);
  });

  it("shows both on every styled column tag once somebody makes that the model's column style", () => {
    const m = site();
    tag(m, "steel", {});
    expect(said(m.head)).toEqual(KEYS);
    m.ok({ type: "update_tag_style", styleId: BOTH, defaultFor: ["column"] });
    expect(said(m.head)).toEqual([...KEYS, "C1A"].sort());
  });

  it("leaves a beam's tag as it was", () => {
    const m = site();
    m.ok({ type: "create_element", elementId: "b", levelId: "L1", kind: "beam", classId: "struct.beam_steel", placement: { kind: "line", start: { x: 0, y: 0 }, end: { x: 7000, y: 0 } }, values: { mark: "B1", "struct.section": "W14X22" } });
    expect(says(m.head, "b", { template: "fields", fields: ["mark", "struct.section"] })).toEqual(["B1", "W14X22"]);
  });
});
