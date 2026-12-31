/**
 * @jest-environment node
 *
 * #446: automatic tagging says which members it left out because they have no mark, and why. A run that left
 * everything out reads differently from one with nothing to tag and one where all is tagged.
 */
import { installFirstPartyAddOns } from "@permitzip/bim-first-party";
import { DEFAULT_SETTINGS, autoTagReport, executeCommand, planAutoTags, tagLines, withUpgradePolicy, type ModelState, type Revision } from "@permitzip/bim-kernel";
import { building, defineScript, documents, routes, runScript, sliceModel, units, type ScriptContext, type ScriptOutput } from "@permitzip/bim-script";
import { serverProtocol } from "@permitzip/bim-sync";

installFirstPartyAddOns();

const EMPTY: ModelState = { modelId: "autotag-446", revision: 0 as Revision, elements: {}, connections: [], settings: DEFAULT_SETTINGS };
type Done = ReturnType<typeof documents.autoTag>;

/** Run a script body, apply its edits, and hand back what it returned with what the run reported. */
async function run<T>(model: ModelState, body: (ctx: ScriptContext) => T): Promise<{ value: T; output: ScriptOutput; model: ModelState }> {
  let value: T | undefined;
  const script = defineScript({ kind: "layout", reads: { all: true }, parameters: {}, run(ctx) { value = body(ctx); ctx.report("done", true); } });
  const slice = sliceModel(model, script.manifest.reads, [], serverProtocol().features);
  const output = await withUpgradePolicy(() => true, () => runScript(script, { slice, values: {}, scriptHash: "sha256:446" }));
  let next = model;
  withUpgradePolicy(() => true, () => {
    for (const c of output.kind === "edits" ? output.batches : []) {
      const r = executeCommand(next, c);
      if (!r.ok) throw new Error(`${c.type}: ${r.error.message}`);
      next = { ...r.model, revision: (next.revision + 1) as Revision };
    }
  });
  return { value: value as T, output, model: next };
}
const at = (x: number, y = 0) => ({ x: units.ft(x), y: units.ft(y) });
const beam = (ctx: ScriptContext, id: string, x: number, more: { mark?: string; values?: Record<string, string> } = {}) =>
  building.beam(ctx, { id, level: "L1", from: at(x), to: at(x, 12), width: units.in(12), depth: units.in(24), ...more });
const setUp = (ctx: ScriptContext, build: (ctx: ScriptContext) => void) => {
  building.level(ctx, { id: "L1", name: "Level 1", elevation: units.ft(0) });
  build(ctx);
  documents.planView(ctx, { id: "plan", level: "L1", name: "Framing", scale: 48, discipline: "structure" });
};
/** `documents.autoTag` on the saved model, as a second script would run it. */
const tag = (model: ModelState, spec: Partial<Parameters<typeof documents.autoTag>[1]> = {}) => run<Done>(model, (ctx) => documents.autoTag(ctx, { view: "plan", categories: ["beam"], ...spec }));
const tags = (m: ModelState) => Object.values(m.elements).flatMap((e) => (e.kind === "drawing_item" && e.tag && !e.deleted ? [e.tag] : []));
const reported = (o: ScriptOutput) => o.report?.find((r) => r.label === "Members not tagged in Framing: no mark")?.value as { count: number; members: { elementId: string }[] } | undefined;

describe("members left out for a missing mark (#446)", () => {
  it("names each one and says why, and puts it in the run's report without the script asking", async () => {
    const { model } = await run(EMPTY, (ctx) => setUp(ctx, (c) => { beam(c, "marked", 0, { mark: "CB1" }); beam(c, "bare", 20); }));
    const { value, output, model: after } = await tag(model);
    expect(value).toMatchObject({ outcome: "tagged", tagged: 1, alreadyTagged: 0, missingMarks: [{ elementId: "bare", name: "Beam bare" }] });
    expect(value.summary).toBe("Tagged 1. 1 member has no mark to print: Beam bare. Give it a mark, or tag it with a style that prints another field.");
    expect(reported(output)).toMatchObject({ count: 1, members: [{ elementId: "bare" }] });
    // The marked one is tagged with its mark, the other not at all: no "?".
    expect(tags(after).map((t) => [t.elementId, tagLines(after, t)])).toEqual([["marked", ["CB1"]]]);
  });

  it("tells all left out, all tagged and nothing here apart", async () => {
    const bare = (await run(EMPTY, (ctx) => setUp(ctx, (c) => { beam(c, "a", 0); beam(c, "b", 20); }))).model;
    const skipped = (await tag(bare)).value;
    expect(skipped).toMatchObject({ outcome: "none_tagged", tagged: 0 });
    expect(skipped.summary).toMatch(/^Nothing was tagged\. 2 members have no mark to print: Beam [ab], Beam [ab]\./);

    const nothing = await tag((await run(EMPTY, (ctx) => setUp(ctx, () => undefined))).model);
    expect(nothing.value).toMatchObject({ outcome: "nothing_here", summary: "Nothing in this view to tag.", missingMarks: [] });
    expect(reported(nothing.output)).toBeUndefined();

    const marked = (await run(EMPTY, (ctx) => setUp(ctx, (c) => beam(c, "a", 0, { mark: "CB1" })))).model;
    const once = await tag(marked);
    const twice = await tag(once.model);
    expect(twice.value).toMatchObject({ outcome: "all_tagged", tagged: 0, alreadyTagged: 1, summary: "Everything in this view is already tagged." });
    expect(tags(twice.model)).toHaveLength(1);
  });

  it("tags an unmarked member with a style that prints a field it has", async () => {
    const { model } = await run(EMPTY, (ctx) => {
      setUp(ctx, (c) => beam(c, "bare", 0, { values: { "struct.section": "RB12X24" } }));
      documents.tagStyle(ctx, { id: "by-section", name: "Section", lines: ["{struct.section}"], appliesTo: ["beam"] });
    });
    const { value, model: after } = await tag(model, { styleId: "by-section" });
    expect(value).toMatchObject({ outcome: "tagged", tagged: 1, missingMarks: [] });
    expect(tags(after).map((t) => tagLines(after, t))).toEqual([["RB12X24"]]);
  });

  it("says the same after a save and reopen, and adds the tag once the mark is given", async () => {
    const first = await tag((await run(EMPTY, (ctx) => setUp(ctx, (c) => { beam(c, "marked", 0, { mark: "CB1" }); beam(c, "bare", 20); }))).model);
    const reopened = JSON.parse(JSON.stringify(first.model)) as ModelState;
    const again = await tag(reopened);
    expect(again.value).toMatchObject({ outcome: "none_tagged", tagged: 0, alreadyTagged: 1, missingMarks: [{ elementId: "bare" }] });
    const given = await run(reopened, (ctx) => ctx.edit({ type: "set_element_values", elementIds: ["bare"], values: { mark: "CB2" } }));
    const done = await tag(given.model);
    expect(done.value).toMatchObject({ outcome: "tagged", tagged: 1, alreadyTagged: 1, missingMarks: [] });
    expect(tags(done.model).map((t) => t.elementId).sort()).toEqual(["bare", "marked"]);
  });

  it("leaves duct tagging as it was", async () => {
    const { model } = await run(EMPTY, (ctx) => setUp(ctx, (c) => {
      routes.along(c, { level: "L1", domain: "duct", size: routes.rect(units.in(12), units.in(8)), system: { id: "sa", kind: "supply_air", name: "Supply" }, height: units.ft(9), points: [at(0, 8), at(20, 8)] });
      beam(c, "bare", 0);
      documents.planView(c, { id: "ducts", level: "L1", name: "Ducts", scale: 48, discipline: "mechanical" });
    }));
    const { value, output } = await tag(model, { view: "ducts", categories: ["duct"] });
    expect(value).toMatchObject({ outcome: "tagged", tagged: 1, missingMarks: [], skipped: [] });
    expect(reported(output)).toBeUndefined();
    // A name list stays short however many there are.
    const plan = { items: [], alreadyTagged: 0, skipped: Array.from({ length: 9 }, (_, i) => ({ elementId: `x${i}`, reason: "", code: "no_mark" as const })) };
    expect(autoTagReport(model, plan).text).toContain("9 members have no mark to print: x0, x1, x2, x3, x4 and 4 more. Give each a mark");
    expect(planAutoTags(model, "plan", { categories: ["beam"], idPrefix: "t" }).skipped).toMatchObject([{ elementId: "bare", code: "no_mark" }]);
  });
});
