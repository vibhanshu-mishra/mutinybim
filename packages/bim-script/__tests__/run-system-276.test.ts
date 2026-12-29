/**
 * @jest-environment node
 *
 * `routes.changeSystem` (#276): the edit it sends, what it says goes along, and
 * a branch joined to a trunk of another system in one script.
 */
import { DEFAULT_SETTINGS, executeCommand, withUpgradePolicy, type Command, type ModelState, type Revision } from "@permitzip/bim-kernel";
import { installFirstPartyAddOns } from "@permitzip/bim-first-party";
import { PROTOCOL_FEATURES } from "@permitzip/bim-sync";
import { defineScript, routes, runScript, sliceModel, type ScriptContext } from "../src";

installFirstPartyAddOns();
const READS = { levels: true, kinds: ["run_segment", "run_fitting", "mep_system"] };
const FT = 304.8;

function model(): ModelState {
  const pipe = (inches: number) => ({ shape: "pipe", nominalMm: inches * 25.4, material: "copper" }) as const;
  const commands: Command[] = [
    { type: "create_level", levelId: "L1", name: "Level 1", elevationMm: 0 },
    { type: "route_run", idPrefix: "main", levelId: "L1", domain: "pipe", size: pipe(2), system: { id: "cw", kind: "domestic_cold_water", name: "Cold water" }, elevationMm: 9 * FT, points: [{ x: 0, y: 0 }, { x: 24 * FT, y: 0 }] },
    { type: "route_run", idPrefix: "br", levelId: "L1", domain: "pipe", size: pipe(1), system: { id: "cw-b", kind: "domestic_cold_water", name: "Branch" }, elevationMm: 9 * FT, points: [{ x: 20 * FT, y: 14 * FT }, { x: 12 * FT, y: 14 * FT }, { x: 12 * FT, y: 6 * FT }] },
  ];
  return withUpgradePolicy(() => true, () => commands.reduce<ModelState>((m, c) => {
    const r = executeCommand(m, c);
    if (!r.ok) throw new Error(r.error.message);
    return { ...r.model, revision: (m.revision + 1) as Revision };
  }, { modelId: "m276", revision: 0 as Revision, elements: {}, connections: [], settings: DEFAULT_SETTINGS }));
}

async function run(body: (ctx: ScriptContext) => void) {
  const script = defineScript({ kind: "layout", reads: READS, parameters: {}, run: body });
  return runScript(script, { slice: { ...sliceModel(model(), script.manifest.reads), features: Object.values(PROTOCOL_FEATURES) }, values: {}, scriptHash: "run-system" });
}

describe("routes.changeSystem (#276)", () => {
  it("takes the joined run over and joins it to the trunk in one script", async () => {
    let ids: readonly string[] = [];
    let taps = 0;
    const r = await run((ctx) => {
      ids = routes.changeSystem(ctx, { ids: ["br-s1"], system: "cw", connected: true }).elementIds;
      routes.connectInto(ctx, { id: "tie", from: [{ elementId: "br-s2", port: "end" }], into: "main-s1" });
      taps = routes.hostedOn(ctx, "main-s1").length;
    });
    if (r.kind !== "edits") throw new Error(JSON.stringify(r));
    expect([...ids].sort()).toEqual(["br-f1", "br-s1", "br-s2"]);
    expect(taps).toBe(1);
  });

  it("names every piece with a prefix, with no need for connected", async () => {
    const r = await run((ctx) => { routes.changeSystem(ctx, { prefixes: ["br-"], system: "cw" }); });
    expect(r.kind).toBe("edits");
  });

  it.each([
    ["nothing named", (ctx: ScriptContext) => routes.changeSystem(ctx, { system: "cw" }), /needs ids or prefixes/],
    ["a prefix that matches nothing", (ctx: ScriptContext) => routes.changeSystem(ctx, { prefixes: ["zz"], system: "cw" }), /found no runs starting with "zz"/],
    ["part of a joined run", (ctx: ScriptContext) => routes.changeSystem(ctx, { ids: ["br-s1"], system: "cw" }), /joined to what you named/],
    ["an option it doesn't know", (ctx: ScriptContext) => routes.changeSystem(ctx, { ids: ["br-s1"], system: "cw", everything: true } as never), /everything/],
  ])("refuses %s", async (_what, body, words) => {
    const said = await run(body).then((r) => JSON.stringify(r), (e: unknown) => String(e));
    expect(said).toMatch(words);
  });
});
