// SPDX-License-Identifier: Apache-2.0
/**
 * @jest-environment node
 *
 * #602: a hanger could sit with its clamp or rods inside a beam or another pipe and nothing said so.
 */
import { installFirstPartyAddOns } from "@permitzip/bim-first-party";
import { asRevision, DEFAULT_SETTINGS, executeCommand, withUpgradePolicy, type Command, type ModelState } from "@permitzip/bim-kernel";
import { serverProtocol } from "@permitzip/bim-sync";
import { building, defineScript, routes, runScript, sliceModel, units, type ScriptContext } from "../src";

installFirstPartyAddOns();
const { mm, in: inch, ft } = units;
const at = (x: number, y: number) => ({ x: mm(x), y: mm(y) });

const apply = (model: ModelState, commands: readonly Command[]): ModelState => withUpgradePolicy(() => true, () => commands.reduce((m, command) => {
  const r = executeCommand(m, command);
  if (!r.ok) throw new Error(`${command.type}: ${r.error.message}`);
  return r.model;
}, model));
async function run(model: ModelState, body: (ctx: ScriptContext) => void): Promise<ModelState> {
  const script = defineScript({ kind: "route", reads: { all: true }, parameters: {}, run(ctx) { body(ctx); ctx.report("done", true); } });
  const out = await runScript(script, { slice: sliceModel(model, script.manifest.reads, [], serverProtocol().features), values: {}, scriptHash: "hanger-interference" });
  return out.kind === "edits" ? apply(model, out.batches.flatMap((b) => b.commands)) : model;
}
const empty = apply({ modelId: "m602", revision: asRevision(0), elements: {}, connections: [], settings: DEFAULT_SETTINGS }, [
  { type: "create_level", levelId: "L1", name: "Level 1", elevationMm: 0 }, { type: "create_level", levelId: "L2", name: "Level 2", elevationMm: 4000 },
]);
const slab = (ctx: ScriptContext) => building.floor(ctx, { level: "L2", points: [at(0, 0), at(6000, 0), at(6000, 3600), at(0, 3600)], thickness: inch(6), id: "slab" });
const pipe = (ctx: ScriptContext, y = 1800, z = 2700, id = "cw") => routes.along(ctx, { id, level: "L1", domain: "pipe", size: routes.pipe(inch(2), "copper"), system: { id: "cw", kind: "domestic_cold_water", name: "CW" }, height: mm(z), points: [at(500, y), at(5500, y)] }).segment(1);

async function check(extra: (ctx: ScriptContext) => void, clear?: { within: ReturnType<typeof ft>; body?: boolean }) {
  let result: { blockers: readonly string[]; notMeasured: readonly string[] } | undefined;
  let moved: number | undefined, why = "";
  await run(empty, (ctx) => {
    slab(ctx);
    const segment = pipe(ctx);
    extra(ctx);
    try {
      moved = routes.placeHanger(ctx, { segment, at: mm(2500), rods: "to_structure", ...(clear ? { clear } : {}), id: "h" }).clearance?.movedMm;
      result = routes.checkHanger(ctx, { id: "h" });
    } catch (error) { why = error instanceof Error ? error.message : String(error); }
  });
  return { ...result, moved, why };
}

it("finds nothing round a hanger under a slab: its pipe and the slab its rod bears on are intended", async () => {
  expect(await check(() => undefined)).toMatchObject({ blockers: [], why: "" });
});

it("reports a pipe the clamp sits in, and doesn't move the hanger", async () => {
  const r = await check((ctx) => void pipe(ctx, 1840, 2700, "other"));
  expect(r.blockers?.join(" ")).toMatch(/other|Pipe/i);
  expect(r.moved).toBeUndefined();
});

it("reports a beam the rod goes up through, and not a beam the rod ends under", async () => {
  const through = await check((ctx) => void building.beam(ctx, { level: "L1", from: at(3000, 0), to: at(3000, 3600), width: mm(150), depth: mm(200), baseOffset: mm(3200), id: "low" }));
  // The rod now stops under the low beam, which is its support.
  expect(through.blockers).toEqual([]);
  const beside = await check((ctx) => void building.beam(ctx, { level: "L1", from: at(3000, 0), to: at(3000, 3600), width: mm(150), depth: mm(300), baseOffset: mm(2850), id: "around" }));
  expect(beside.why || beside.blockers?.join(" ")).toMatch(/around|Beam/i);
});

it("keeps the whole hanger clear only when asked with `body`", async () => {
  const other = (ctx: ScriptContext) => void routes.along(ctx, { id: "cross", level: "L1", domain: "pipe", size: routes.pipe(inch(3), "copper"), system: { id: "hw", kind: "domestic_hot_water", name: "HW" }, height: mm(2665), points: [at(3000, 300), at(3000, 1780)] });
  const rods = await check(other, { within: ft(2) });
  expect(rods.blockers?.length).toBeGreaterThan(0);
  const body = await check(other, { within: ft(2), body: true });
  expect(body.why).toBe("");
  expect(Math.abs(body.moved ?? 0)).toBeGreaterThan(0);
  expect(body.blockers).toEqual([]);
});
