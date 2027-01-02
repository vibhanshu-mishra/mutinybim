/**
 * @jest-environment node
 *
 * #622: a detail of structural or civil work prints its number in a circle, its name beside it, a rule under the
 * name and the scale under the rule. Architectural and MEP details and plans print as before.
 */
import { DEFAULT_SETTINGS, executeCommand, takesNumberedTitle, viewTitleInk, withUpgradePolicy, type Command, type ModelState, type Primitive, type Revision, type ViewElement, type Viewport } from "@permitzip/bim-kernel";
import { installFirstPartyAddOns } from "@permitzip/bim-first-party";

installFirstPartyAddOns();

const apply = (from: ModelState, commands: readonly Command[]): ModelState => withUpgradePolicy(() => true, () => commands.reduce<ModelState>((m, c) => {
  const r = executeCommand(m, c);
  if (!r.ok) throw new Error(`${c.type}: ${r.error.message}`);
  return { ...r.model, revision: (m.revision + 1) as Revision };
}, from));

const EMPTY: ModelState = { modelId: "m622", revision: 0 as Revision, elements: {}, connections: [], settings: DEFAULT_SETTINGS };
const NAME = "Anchor rod setting";

function detail(discipline: string | undefined, viewType: "detail" | "floor_plan" = "detail", name = NAME): ModelState {
  return apply(EMPTY, [
    { type: "create_level", levelId: "L1", name: "Level 1", elevationMm: 0 },
    { type: "create_view", viewId: "v", name, viewType, crop: { min: { x: 0, y: 0 }, max: { x: 2000, y: 1500 } }, props: { scale: 16, ...(viewType === "floor_plan" ? { level: "Level 1" } : {}), ...(discipline ? { discipline } : {}) } },
    { type: "create_sheet", sheetId: "s", number: "S-1", name: "Details" },
    { type: "place_viewport", viewportId: "vp", sheetId: "s", viewId: "v", center: { x: 300, y: 250 } },
  ]);
}

function title(m: ModelState): Primitive[] {
  const prims: Primitive[] = [];
  viewTitleInk(m, m.elements.vp as Viewport, m.elements.v as ViewElement, 1, { center: { x: 300, y: 250 }, size: { x: 125, y: 94 } }, prims);
  return prims;
}
const circles = (prims: readonly Primitive[]) => prims.flatMap((p) => (p.kind === "circle" ? [p] : []));
const texts = (prims: readonly Primitive[]) => prims.flatMap((p) => (p.kind === "text" ? [p] : []));

describe("numbered detail titles (#622)", () => {
  it.each(["structure", "civil"])("draws circle, name, rule and scale for a %s detail, none over another", (discipline) => {
    const prims = title(detail(discipline));
    const [circle] = circles(prims);
    const rule = prims.find((p) => p.kind === "line");
    const name = texts(prims).find((t) => t.text === NAME.toUpperCase());
    const scale = texts(prims).find((t) => /=/.test(t.text));
    if (!circle || rule?.kind !== "line" || !name || !scale) throw new Error("title is incomplete");
    expect(texts(prims).map((t) => t.text)).toContain("1");
    expect(name.at.x).toBeGreaterThan(circle.at.x + circle.r);
    expect(rule.a.x).toBeCloseTo(circle.at.x + circle.r, 5);
    expect(name.at.y).toBeLessThan(rule.a.y);
    expect(scale.at.y - (scale.size ?? 0)).toBeGreaterThan(rule.a.y);
    expect(scale.text).not.toContain("SCALE:");
  });

  it.each([["architecture"], ["mechanical"], ["plumbing"], ["electrical"], ["fire_protection"], ["general"], [undefined]])("leaves a %s detail as it printed before", (discipline) => {
    const m = detail(discipline);
    expect(takesNumberedTitle(m, m.elements.v as ViewElement)).toBe(false);
    expect(circles(title(m))).toEqual([]);
  });

  it("leaves a structural plan as it printed before", () => {
    expect(circles(title(detail("structure", "floor_plan")))).toEqual([]);
  });

  it("keeps a project's own title lettering on a numbered title, and on an architectural one", () => {
    const style: Command = { type: "create_text_style", styleId: "t", name: "Titles", textSizeMm: 5, uppercase: true, background: "transparent", defaultFor: ["view_title"] };
    const structural = title(apply(detail("structure"), [style]));
    expect(circles(structural)).toHaveLength(1);
    expect(texts(structural).find((t) => t.text === NAME.toUpperCase())?.size).toBe(5);
    expect(circles(title(apply(detail("architecture"), [style])))).toEqual([]);
  });

  it("runs the rule under the whole of a long name", () => {
    const long = "Curb and gutter at the entry drive where it meets the accessible route";
    const prims = title(detail("structure", "detail", long));
    const rule = prims.find((p) => p.kind === "line");
    if (rule?.kind !== "line") throw new Error("no rule");
    expect(rule.b.x - rule.a.x).toBeGreaterThan(100);
  });

  it("splits the circle to carry the sheet of the callout that refers to it", () => {
    const referenced = apply(detail("structure"), [
      { type: "create_view", viewId: "plan", name: "Level 1 Plan", viewType: "floor_plan", crop: { min: { x: 0, y: 0 }, max: { x: 9000, y: 6000 } }, props: { level: "Level 1", scale: 48 } },
      { type: "create_sheet", sheetId: "s2", number: "S-100", name: "Plan" },
      { type: "place_viewport", viewportId: "vp2", sheetId: "s2", viewId: "plan", center: { x: 300, y: 250 } },
      { type: "add_drawing_item", itemId: "c", ownerId: "plan", shape: "callout", points: [{ x: 100, y: 100 }, { x: 900, y: 700 }, { x: 1400, y: 900 }], callout: { viewId: "v" } } as Command,
    ]);
    const prims = title(referenced);
    expect(circles(prims)).toHaveLength(1);
    expect(texts(prims).map((t) => t.text)).toEqual(expect.arrayContaining(["1", "S-100", NAME.toUpperCase()]));
  });

  it("survives save and reopen", () => {
    const m = detail("structure");
    expect(title(JSON.parse(JSON.stringify(m)) as ModelState)).toEqual(title(m));
  });
});
