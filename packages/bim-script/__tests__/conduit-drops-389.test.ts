/** @jest-environment node */
import { installFirstPartyAddOns } from "@permitzip/bim-first-party";
import { DEFAULT_SETTINGS, asRevision, executeCommand, withUpgradePolicy, type Command, type ModelState, type RunFitting, type RunSegment } from "@permitzip/bim-kernel";
import { serverProtocol } from "@permitzip/bim-sync";
import { defineScript, electrical, equipment, routes, runScript, sliceModel, units, type RouteSpec, type ScriptContext } from "../src";

installFirstPartyAddOns();
const { mm, in: inch } = units;
const at = (x: number, y: number) => ({ x: mm(x), y: mm(y) });
const PANEL = "builtin:panelboard-225-square-d-nq442l2@1";
const POWER = { id: "pw", kind: "power", name: "Feeder" };

const apply = (model: ModelState, commands: readonly Command[]) => withUpgradePolicy(() => true, () => commands.reduce((m, command) => {
  const r = executeCommand(m, command);
  if (!r.ok) throw new Error(`${command.type}: ${r.error.message}`);
  return r.model;
}, model));

async function run(model: ModelState, body: (ctx: ScriptContext) => void): Promise<ModelState> {
  const script = defineScript({ kind: "route", reads: { all: true }, parameters: {}, run: body });
  const out = await runScript(script, { slice: sliceModel(model, script.manifest.reads, [], serverProtocol().features), values: {}, scriptHash: "drops-389" });
  return out.kind === "edits" ? apply(model, out.batches.flatMap((b) => b.commands)) : model;
}

type Spec = Partial<RouteSpec>;
const conduit = (ctx: ScriptContext, spec: Spec) => routes.along(ctx, { level: "L1", domain: "conduit", size: routes.conduit(inch(2), "emt"), system: POWER, points: [], ...spec });

/** A panel whose feeder opening is at 6000, 0, and an overhead conduit through `points`. */
const overhead = (points: RouteSpec["points"], height = 3000) => {
  const empty: ModelState = { modelId: "drops", revision: asRevision(0), elements: {}, connections: [], settings: DEFAULT_SETTINGS };
  return run(apply(empty, [{ type: "create_level", levelId: "L1", name: "Level 1", elevationMm: 0 }]), (ctx) => {
    // The opening is 73 mm behind the panel's own point.
    equipment.place(ctx, { level: "L1", type: PANEL, at: at(6000, -73.025), id: "lp" });
    conduit(ctx, { id: "a", height: mm(height), points });
  });
};
const drop = (spec: Spec = {}) => (ctx: ScriptContext) => { conduit(ctx, { id: "d", from: routes.atRunEnd("a-s1", "end"), turnAtStart: true, to: routes.atConnector("lp", "feeder"), ...spec }); };

const elbows = (m: ModelState) => Object.values(m.elements).filter((e): e is RunFitting => e.kind === "run_fitting" && e.fittingType === "elbow");
const feederOf = (m: ModelState) => { const p = m.elements["lp"]; return p?.kind === "part" ? p.links?.["feeder"]?.elementId : undefined; };
const STRAIGHT = [at(0, 0), at(6000, 0)];
/** Turns 90° four times, then ends over the panel. */
const FOUR_TURNS = [at(-16_000, 12_000), at(-10_000, 12_000), at(-10_000, 6000), at(-4000, 6000), at(-4000, 0), at(6000, 0)];

describe("a conduit dropped straight down from its open end (#389)", () => {
  it("turns once, runs plumb and joins the panel's opening", async () => {
    const m = await run(await overhead(STRAIGHT), drop());
    expect(elbows(m).map((f) => f.angleDeg)).toEqual([90]);
    const piece = m.elements[feederOf(m) ?? ""] as RunSegment;
    expect(piece).toMatchObject({ kind: "run_segment", links: { start: { elementId: elbows(m)[0]?.id }, end: { elementId: "lp", port: "feeder" } } });
    expect(piece.end).toMatchObject({ x: 6000, y: 0 });
    expect(piece.start).toMatchObject({ x: 6000, y: 0 });
    expect(piece.start.z).toBeGreaterThan(piece.end.z);
  });

  it("drops with no panel under it too, and from the end the run was drawn from", async () => {
    const open = await run(await overhead(STRAIGHT), (ctx) => { conduit(ctx, { from: routes.atRunEnd("a-s1", "end"), turnAtStart: true, points: [{ ...at(6000, 0), height: mm(2400) }] }); });
    expect(elbows(open)).toHaveLength(1);
    const reversed = await run(await overhead([at(6000, 0), at(0, 0)]), drop({ from: routes.atRunEnd("a-s1", "start") }));
    expect(feederOf(reversed)).toBeDefined();
  });

  it("without turnAtStart is still refused, and the refusal names the one elbow that does it", async () => {
    const m = await overhead(STRAIGHT);
    for (const points of [[], [at(6000, 0)]]) await expect(run(m, drop({ turnAtStart: false, points }))).rejects.toThrow(/straight out of it, or turn right on it with one elbow: set turnAtStart to true$/);
    // Where that elbow wouldn't be allowed either, it isn't offered.
    await expect(run(m, drop({ turnAtStart: false, size: routes.conduit(inch(1), "emt") }))).rejects.toThrow(/straight out of it$/);
    await expect(run(m, (ctx) => { conduit(ctx, { from: routes.atRunEnd("a-s1", "end"), points: [at(3000, 1000)] }); })).rejects.toThrow(/straight out of it$/);
  });

  it.each<[string, Spec, RegExp]>([
    ["an opening that faces down", { to: routes.atConnector("lp", "branch") }, /faces down, so the run has to be below it/],
    ["another system", { system: { id: "dt", kind: "data", name: "Data" } }, /continue it on that system/],
    ["another size", { size: routes.conduit(inch(1), "emt") }, /has to be its size/],
    ["another conduit type", { size: routes.conduit(inch(2), "rmc") }, /has to be its size/],
  ])("refuses %s", async (_name, spec, words) => {
    await expect(run(await overhead(STRAIGHT), drop(spec))).rejects.toThrow(words);
  });

  it("needs room for the bend and a straight piece, and takes it as soon as there is", async () => {
    await expect(run(await overhead(STRAIGHT, 1500), drop())).rejects.toThrow(/but the elbow there needs/);
    expect(feederOf(await run(await overhead(STRAIGHT, 1600), drop()))).toBeDefined();
    // An end that ran past the panel can't fold back.
    await expect(run(await overhead([at(0, 0), at(7000, 0)]), drop())).rejects.toThrow(/an elbow turns at most 90°/);
  });

  it("counts the drop's bend between pull points: 360° passes, 450° doesn't, and a box starts again", async () => {
    const last = (n: number) => drop({ from: routes.atRunEnd(`a-s${n}`, "end") });
    const three = await run(await overhead(FOUR_TURNS.slice(1)), last(4));
    expect(elbows(three)).toHaveLength(4);
    const four = await overhead(FOUR_TURNS);
    await expect(run(four, last(5))).rejects.toThrow(/turns 450° in all, more than 360°.*pull box/);
    const boxed = await run(four, (ctx) => {
      const box = electrical.placeConduitBox(ctx, { segment: "a-s5", at: mm(5000), id: "pb" });
      drop({ from: routes.atRunEnd(box.after, "end") })(ctx);
    });
    expect(feederOf(boxed)).toBeDefined();
    expect(elbows(boxed)).toHaveLength(5);
  });
});
