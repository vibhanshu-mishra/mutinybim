/**
 * @jest-environment node
 *
 * Tags that print words as typed (#394): `documents.tag` and `documents.updateTag` with `text`, beside field tags.
 */
import { DEFAULT_SETTINGS, asRevision, elementsOfKind, executeCommand, organizationOf, tagHasLeader, tagLines, tagTextSizeMm, withUpgradePolicy, type DrawingItem, type ModelState } from "@permitzip/bim-kernel";
import { PROTOCOL_FEATURES } from "@permitzip/bim-sync";
import { building, defineScript, documents, equipment, runScript, sliceModel, units, type ScriptContext } from "../src";

const { ft } = units;
const empty = (): ModelState => ({ modelId: "literal-tags", revision: asRevision(0), elements: {}, connections: [], settings: DEFAULT_SETTINGS });

/** Two floor cleanouts on a plan, then `body`; the model it leaves. */
async function made(body: (ctx: ScriptContext, on: { plan: string; a: string; b: string }) => void): Promise<ModelState> {
  const script = defineScript({
    kind: "layout",
    reads: { all: true },
    parameters: {},
    run(ctx) {
      const level = building.level(ctx, { id: "L1", name: "Level 1", elevation: ft(0) });
      const place = (id: string, x: number) => equipment.place(ctx, { id, level, type: "builtin:plumbing-cleanout-floor@1", at: { x: ft(x), y: ft(0) }, mark: `F${id}` }).id;
      const on = { a: place("co-1", 0), b: place("co-2", 8), plan: documents.planView(ctx, { level, name: "Plan", scale: 48 }) };
      body(ctx, on);
    },
  });
  const start = empty();
  const out = await runScript(script, { slice: sliceModel(start, script.manifest.reads, [], Object.values(PROTOCOL_FEATURES)), values: {}, scriptHash: "sha256:literal-tags" });
  if (out.kind !== "edits") throw new Error(`not edits: ${out.kind}`);
  let m = start;
  withUpgradePolicy(() => true, () => {
    for (const batch of out.batches) for (const command of batch.commands) {
      const done = executeCommand(m, command);
      if (!done.ok) throw new Error(`${command.type}: ${done.error.message}`);
      m = done.model;
    }
  });
  return m;
}
const at = (x: number) => ({ x: ft(x), y: ft(3) });
const tags = (m: ModelState) => elementsOfKind(m.elements, "drawing_item").filter((i): i is DrawingItem & { tag: NonNullable<DrawingItem["tag"]> } => i.tag !== undefined);
const prints = (m: ModelState) => tags(m).map((t) => tagLines(m, t.tag));

it("prints exactly CO on a cleanout and stays on it, whatever its mark", async () => {
  const m = await made((ctx, { plan, a }) => { documents.tag(ctx, { view: plan, element: a, at: at(2), text: "CO" }); });
  expect(prints(m)).toEqual([["CO"]]);
  expect(tags(m)[0]!.tag.elementId).toBe("co-1");
});

it("mixes words with a value through a style, and leaves field tags as they were", async () => {
  const m = await made((ctx, { plan, a, b }) => {
    const style = documents.tagStyle(ctx, { name: "CO and mark", lines: ["CO {mark}"] });
    documents.tag(ctx, { view: plan, element: a, at: at(2), styleId: style });
    documents.tag(ctx, { view: plan, element: b, at: at(10), fields: ["mark"] });
    documents.tag(ctx, { view: plan, element: b, at: at(12) });
  });
  expect(prints(m)).toEqual([["CO Fco-1"], ["Fco-2"], ["Fco-2"]]);
});

it("keeps every character as typed, and a line break as a second line", async () => {
  const words = "CO [TYP] {x}\\n\nSEE NOTE 3";
  const m = await made((ctx, { plan, a }) => { documents.tag(ctx, { view: plan, element: a, at: at(2), text: words }); });
  expect(prints(m)).toEqual([["CO [TYP] {x}\\n", "SEE NOTE 3"]]);
});

it("shares one style between tags that say the same in the same look", async () => {
  const m = await made((ctx, { plan, a, b }) => {
    documents.tag(ctx, { view: plan, element: a, at: at(2), text: "CO" });
    documents.tag(ctx, { view: plan, element: b, at: at(10), text: "CO" });
    documents.tag(ctx, { view: plan, element: b, at: at(12), text: "CO", leader: false, textSizeMm: 3 });
  });
  const words = organizationOf(m).tagStyles.filter((s) => s.entry.lines[0] === "CO");
  expect(words.map((s) => s.entry.name)).toEqual(["Words: CO", "Words: CO (2)"]);
  const [first, second, third] = tags(m).map((t) => t.tag);
  expect(second!.styleId).toBe(first!.styleId);
  expect([tagHasLeader(m, first!), tagHasLeader(m, third!)]).toEqual([true, false]);
  expect([tagTextSizeMm(m, first!), tagTextSizeMm(m, third!)]).toEqual([2.4, 3]);
});

it("changes a placed tag to typed words and back, keeping its size and leader", async () => {
  const seen: string[][] = [];
  const m = await made((ctx, { plan, a }) => {
    const id = documents.tag(ctx, { view: plan, element: a, at: at(2), textSizeMm: 3, leader: false });
    const read = () => { seen.push(documents.planLabels(ctx, plan).labels.filter((l) => l.sizeMm === 3).map((l) => l.text)); };
    read();
    documents.updateTag(ctx, id, { text: "CO" });
    read();
    documents.updateTag(ctx, id, { styleId: null });
    read();
    documents.updateTag(ctx, id, { text: "FCO" });
  });
  expect(seen).toEqual([["Fco-1"], ["CO"], ["Fco-1"]]);
  expect(prints(m)).toEqual([["FCO"]]);
  const tag = tags(m)[0]!.tag;
  expect([tagTextSizeMm(m, tag), tagHasLeader(m, tag)]).toEqual([3, false]);
});

it.each([
  [{ text: "  " }, /Type the words/],
  [{ text: "CO", fields: ["mark"] }, /without template, fields or styleId/],
  [{ text: "x".repeat(121) }, /120 characters/],
  [{ text: "1\n2\n3\n4\n5\n6\n7" }, /six lines/],
])("refuses %j", async (spec, words) => {
  await expect(made((ctx, { plan, a }) => { documents.tag(ctx, { view: plan, element: a, at: at(2), ...spec }); })).rejects.toThrow(words);
});
