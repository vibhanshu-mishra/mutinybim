/**
 * @jest-environment node
 *
 * A full clash check of a building framed in thousands of cold-formed steel members (#522). The index keeps every
 * member's body between rules, each cross-section is cut once, and the wall-top rule measures only what reaches from
 * the wall to the floor. None of it may change what is found, so the answers here are held to a check of every pair,
 * and to an index built from nothing after each edit.
 */
import { installFirstPartyAddOns } from "@permitzip/bim-first-party";
import { executeCommand, withUpgradePolicy, type BimElement, type Command, type ModelState } from "@permitzip/bim-kernel";
import { withModelStatePacks } from "@permitzip/bim-kernel/packs";
import { DEFAULT_LINT_CONFIG, LintEngine, distance, elementShape, penetration } from "@permitzip/bim-lint";
import { serverProtocol } from "@permitzip/bim-sync";
import { twoLevels, type Log } from "../../bim-kernel/__tests__/a13a-fixtures";
import { building, defineScript, routes, runScript, sliceModel, structural, units, type ScriptContext } from "../src";
import { evaluateClashes } from "../src/kit-checks";

const { in: inch, ft, mm } = units;
beforeAll(() => installFirstPartyAddOns());

async function run(log: Log, body: (ctx: ScriptContext) => void): Promise<void> {
  const script = defineScript({ kind: "transaction", reads: { all: true }, parameters: {}, run(ctx: ScriptContext) { body(ctx); } });
  const out = await withUpgradePolicy(() => true, () => runScript(script, { slice: sliceModel(log.head, script.manifest.reads, [], serverProtocol().features), values: {}, scriptHash: `clash-522-${log.head.revision}` }));
  if (out.kind !== "edits") throw new Error(out.kind);
  for (const command of out.batches.flatMap((batch) => batch.commands)) log.ok(command as never, () => true);
}

/** One 30 ft by 24 ft floor of steel joists on two walls, saved as parts, with ducts and pipes in and under it. */
async function framed(): Promise<Log> {
  const log = twoLevels("clash-522");
  await run(log, (ctx) => {
    const at = (x: number, y: number) => ({ x: ft(x), y: ft(y) });
    const supports = [0, 24].map((y) => building.wall(ctx, { level: "L1", from: at(0, y), to: at(30, y), thickness: inch(6), height: mm(4000 - 273.05) }));
    const floor = building.floor(ctx, { level: "L2", points: [at(0, 0), at(30, 0), at(30, 24), at(0, 24)], thickness: inch(0.75) });
    const set = structural.steelFloor(ctx, { floor, layout: { joist: "1000S162-54", rim: "1000T200-54", spacingMm: 406.4, directionDeg: 90, supports } });
    structural.saveSteelFloor(ctx, set);
    // A partition the joists pass over without resting on it: the rule about wall tops has something to measure.
    building.wall(ctx, { level: "L1", from: at(4, 10), to: at(20, 10), thickness: inch(5), height: mm(3600) });
    const duct = { level: "L1", domain: "duct", system: { id: "sa", kind: "supply_air", name: "SA" }, size: { shape: "rect", width: 300, height: 200 } } as const;
    routes.along(ctx, { ...duct, height: mm(3850), points: [at(1, 6), at(29, 6)] });
    routes.along(ctx, { ...duct, height: mm(3590), points: [at(1, 15), at(29, 15)] });
    routes.along(ctx, { level: "L1", domain: "pipe", system: { id: "cw", kind: "domestic_cold_water", name: "CW" }, size: { shape: "pipe", nominalMm: 50.8, material: "copper" }, height: mm(3400), points: [at(25, 2), at(25, 22)] });
  });
  return log;
}

const isRun = (el: BimElement) => el.kind === "run_segment";
const pairOf = (a: string, b: string) => [a, b].sort().join(" + ");
/** Every service against every saved member, without an index: how deep each pair overlaps, and how far apart it is. */
function everyPair(model: ModelState): Map<string, { deep: number; apart: number }> {
  return withModelStatePacks(model, () => {
    const all = Object.values(model.elements) as readonly (BimElement & { readonly name?: string; readonly elevationMm?: number })[];
    const level = (name: string) => all.find((el) => el.kind === "level" && el.name === name)?.elevationMm ?? null;
    const pieces = (el: BimElement) => elementShape(model.elements, el, level)?.pieces() ?? [];
    const members = all.filter((el) => el.kind === "part").map((el) => ({ id: el.id, pieces: pieces(el) }));
    const out = new Map<string, { deep: number; apart: number }>();
    for (const service of all.filter(isRun)) {
      const own = pieces(service);
      for (const member of members) {
        let deep = -Infinity, apart = Infinity;
        for (const a of own) for (const b of member.pieces) {
          deep = Math.max(deep, penetration(a, b));
          apart = Math.min(apart, deep > 0 ? 0 : distance(a, b));
        }
        out.set(pairOf(service.id, member.id), { deep, apart });
      }
    }
    return out;
  });
}
const found = (model: ModelState) => evaluateClashes(model, {}, [], sliceModel(model, { all: true }));
const apply = (model: ModelState, command: unknown): ModelState => {
  const made = withUpgradePolicy(() => true, () => executeCommand(model, command as Command));
  if (!made.ok) throw new Error(made.error.message);
  return made.model;
};

it("lists every overlap a check of every pair finds, and nothing farther than the clearance", async () => {
  const { head } = await framed();
  const pairs = everyPair(head);
  const listed = new Set(found(head).map((f) => pairOf(f.elementIds[0] ?? "", f.elementIds[1] ?? "")).filter((pair) => pairs.has(pair)));
  const overlapping = [...pairs].filter(([, p]) => p.deep > 1).map(([pair]) => pair);
  expect(overlapping.length).toBeGreaterThan(15);
  expect(overlapping.filter((pair) => !listed.has(pair))).toEqual([]);
  // 2 in. is the default clearance to structure. The low duct is inside it, so more is listed than overlaps.
  expect(listed.size).toBeGreaterThan(overlapping.length);
  expect([...listed].filter((pair) => (pairs.get(pair)?.apart ?? Infinity) > 50.8 + 1)).toEqual([]);
});

it("gives the same answer on a kept index after each edit as on one built from nothing", async () => {
  const log = await framed();
  const engine = new LintEngine();
  const joist = Object.values(log.head.elements).filter((el) => el.kind === "part" && el.classId === "struct.cfs_joist")[10];
  const duct = Object.values(log.head.elements).find((el) => isRun(el) && "domain" in el && el.domain === "duct");
  if (!joist || !duct) throw new Error("The floor has no joist or no duct");
  const answer = (on: LintEngine, model: ModelState) => JSON.stringify(withModelStatePacks(model, () => on.check({ config: DEFAULT_LINT_CONFIG })));
  withModelStatePacks(log.head, () => engine.build(log.head));
  const answers = [answer(engine, log.head)];
  let model = log.head;
  for (const [command, ids] of [
    [{ type: "move_elements", ids: [joist.id], delta: { x: 150, y: 0 } }, [joist.id]],
    [{ type: "move_elements", ids: [duct.id], delta: { x: 0, y: 700 } }, [duct.id]],
    [{ type: "delete_elements", ids: [joist.id], policy: "cascade" }, [joist.id]],
  ] as const) {
    model = apply(model, command);
    withModelStatePacks(model, () => engine.advance(model, ids));
    const fresh = new LintEngine();
    withModelStatePacks(model, () => fresh.build(model));
    answers.push(answer(engine, model));
    expect(answers.at(-1)).toBe(answer(fresh, model));
  }
  expect(new Set(answers).size).toBe(answers.length);
});
