/**
 * @jest-environment node
 *
 * `routes.changeHeight` and the hangers under a run: which go, which stay, and what it says about each.
 */
import { DEFAULT_SETTINGS, executeCommand, validateModel, withUpgradePolicy, type ModelState, type Revision } from "@permitzip/bim-kernel";
import { building, defineScript, equipment, routes, runScript, sliceModel, units, type ScriptContext } from "@permitzip/bim-script";
// eslint-disable-next-line @typescript-eslint/no-restricted-imports -- test-only: what a current server says it can read
import { PROTOCOL_FEATURES } from "@permitzip/bim-sync";
import { installFirstPartyAddOns } from "../src";

installFirstPartyAddOns();
const { ft } = units;
const inch = units.in;

async function run(m: ModelState, body: (ctx: ScriptContext) => void, kinds = ["run_segment", "run_fitting", "part", "part_type", "mep_system", "slab"]): Promise<ModelState> {
  const script = defineScript({ kind: "layout", reads: kinds.length ? { levels: true, kinds } : { all: true }, parameters: {}, run: body });
  const r = await runScript(script, { slice: { ...sliceModel(m, script.manifest.reads), features: Object.values(PROTOCOL_FEATURES) }, values: {}, scriptHash: "hangers" });
  if (r.kind !== "edits") throw new Error(JSON.stringify(r).slice(0, 400));
  return withUpgradePolicy(() => true, () => r.batches.reduce((cur, c) => {
    const done = executeCommand(cur, c);
    if (!done.ok) throw new Error(done.error.message);
    return { ...done.model, revision: (cur.revision + 1) as Revision };
  }, m));
}
const heights = (m: ModelState) => Object.fromEntries(Object.values(m.elements).flatMap((el) => (el.kind === "part" ? [[el.id, Math.round(el.offsetMm / 25.4)]] : el.kind === "run_segment" ? [[el.id, Math.round(el.start.z / 25.4)]] : [])));
const CLEVIS = "builtin:hanger-clevis-4@1";

/** A pipe at 9 ft under a slab: two placed hangers, and one set by hand that nobody declared. */
let start: ModelState;
beforeAll(async () => {
  start = await run({ modelId: "hangers", revision: 0 as Revision, elements: {}, connections: [], settings: DEFAULT_SETTINGS }, (ctx) => {
    const level = building.level(ctx, { id: "L1", name: "Level 1", elevation: ft(0) });
    const above = building.level(ctx, { id: "L2", name: "Level 2", elevation: ft(12) });
    building.floor(ctx, { level: above, points: [[-4, -4], [44, -4], [44, 8], [-4, 8]].map(([x, y]) => ({ x: ft(x!), y: ft(y!) })), thickness: inch(8) });
    const pipe = routes.along(ctx, { id: "cw", level, domain: "pipe", size: routes.pipe(inch(4), "copper"), system: { id: "s", kind: "domestic_cold_water", name: "CW" }, height: ft(9), points: [{ x: ft(0), y: ft(0) }, { x: ft(40), y: ft(0) }] });
    for (const x of [5, 15]) routes.placeHanger(ctx, { id: `h${x}`, segment: pipe.segment(1), at: ft(x), rods: "to_structure" });
    equipment.place(ctx, { id: "loose", type: CLEVIS, level, at: { x: ft(25), y: ft(0) }, height: ft(9) });
  }, []);
});

describe("the hangers of a run that changes height", () => {
  it("stay unless asked, and the answer lists the declared ones left behind", async () => {
    const after = await run(start, (ctx) => {
      const r = routes.changeHeight(ctx, { ids: ["cw-s1"], by: inch(6) });
      expect([...(r.supportsLeft ?? [])].sort()).toEqual(["h15", "h5"]);
      expect(r.rodsToCheck).toEqual([]);
    });
    expect(heights(after)).toEqual({ "cw-s1": 114, h5: 108, h15: 108, loose: 108 });
  });

  it.each([6, -6])("go with it by %i in. when asked, once each, and are named for new rods", async (by) => {
    const after = await run(start, (ctx) => {
      // One hanger is named as well: it still moves once.
      const r = routes.changeHeight(ctx, { ids: ["cw-s1", "h5"], by: inch(by), carrySupports: true });
      expect(r.supportsLeft).toEqual([]);
      expect([...r.rodsToCheck].sort()).toEqual(["h15", "h5"]);
      routes.setRodLength(ctx, { hangers: r.rodsToCheck, rods: "to_structure" });
    });
    // Nobody said what the loose hanger holds, so it stays. It isn't guessed at from being under the pipe.
    expect(heights(after)).toEqual({ "cw-s1": 108 + by, h5: 108 + by, h15: 108 + by, loose: 108 });
    const rod = (m: ModelState) => { const h = m.elements.h5; return h?.kind === "part" ? Number(h.values?.rod_length) : NaN; };
    // Rod lengths are kept to the millimetre.
    expect(Math.abs(rod(after) - rod(start) + by * 25.4)).toBeLessThan(1.1);
    expect(validateModel(after)).toEqual([]);
    expect(heights(JSON.parse(JSON.stringify(after)) as ModelState)).toEqual(heights(after));
  });

  it("take a hanger set by hand once it is declared", async () => {
    const after = await run(start, (ctx) => {
      routes.setSupport(ctx, "loose", "cw-s1");
      routes.changeHeight(ctx, { ids: ["cw-s1"], by: inch(6), carrySupports: true });
    });
    expect(heights(after)).toEqual({ "cw-s1": 114, h5: 114, h15: 114, loose: 114 });
  });

  it("aren't reported on by a script that doesn't read parts, which says so with null", async () => {
    await run(start, (ctx) => {
      expect(routes.changeHeight(ctx, { ids: ["cw-s1"], by: inch(6) }).supportsLeft).toBeNull();
    }, ["run_segment", "run_fitting"]);
  });
});
