/**
 * @jest-environment node
 *
 * Clash checks sent at the same time (#542). Checks on the whole model take turns, one for the process. A check behind a long one used to
 * answer nothing until the client gave up. Now it answers pending, runs once, and the same call reads the whole answer. Each answer is the
 * one the same check gives alone, on the revision that call read, whatever is saved or cancelled meanwhile.
 */
import { resolve } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { installFirstPartyAddOns } from "@permitzip/bim-first-party";
import { DEFAULT_SETTINGS, asRevision, executeCommand, type Command, type ModelState } from "@permitzip/bim-kernel";
import { LOCAL_SCHEMAS, createBimToolServer } from "../src";
import { createLocalHost, startInMemoryModelServer, type LocalModelServer } from "../src/local";
import { createApplyLedger } from "../src/scripts/apply-ledger";
import { oneClashCheckAtATime } from "../src/scripts/tools";
import { withSuiteRunner } from "../testing/local-runner";

type Body = Record<string, unknown>;
const REPO_ROOT = resolve(__dirname, "../../..");
const runner = withSuiteRunner(REPO_ROOT);
/** How long a call works before it may answer pending, and how long this client waits for any answer. */
const ANSWER_MS = 1_500, CLIENT_MS = 12_000;

const duct = (n: number): Command => ({ type: "route_run", idPrefix: `d${n}`, levelId: `L${n}`, domain: "duct", size: { shape: "rect", width: 300, height: 200 }, elevationMm: 3000,
  system: { id: "sa", kind: "supply_air", name: "Supply" }, points: [{ x: 0, y: 0 }, { x: 9000, y: 0 }] });
const pipe = (n: number, i: number): Command => ({ type: "route_run", idPrefix: `p${n}-${i}`, levelId: `L${n}`, domain: "pipe", size: { shape: "pipe", nominalMm: 50, material: "copper" }, elevationMm: 3000,
  system: { id: "cw", kind: "domestic_cold_water", name: "Cold water" }, points: [{ x: 1000 + 1500 * i, y: -1000 }, { x: 1000 + 1500 * i, y: 1000 }] });
/** Three pipes through a duct on Level 1 and two on Level 2. */
const twoFloors = (): ModelState => [
  { type: "create_level", levelId: "L1", name: "Level 1", elevationMm: 0 } as const, { type: "create_level", levelId: "L2", name: "Level 2", elevationMm: 4000 } as const,
  duct(1), pipe(1, 0), pipe(1, 1), pipe(1, 2), duct(2), pipe(2, 0), pipe(2, 1),
].reduce<ModelState>((model, command) => {
  const result = executeCommand(model, command);
  if (!result.ok) throw new Error(result.error.message);
  return result.model;
}, { modelId: "demo", revision: asRevision(0), elements: {}, connections: [], settings: DEFAULT_SETTINGS });

const script = (body: string): string => `import { checks, defineScript } from "@permitzip/bim-script";
export default defineScript({ kind: "layout", reads: { all: true }, parameters: {}, run(ctx) { ${body} } });
`;
/** `tag` makes each request its own, so no answer can be another call's. */
const nothing = (tag: string): string => script(`ctx.report("tag", ${JSON.stringify(tag)});`);
const LEVEL_1 = { scope: "level", level: "Level 1", max_findings: 100 }, LEVEL_2 = { scope: "level", level: "Level 2", max_findings: 100 }, FULL = { scope: "all", max_findings: 100 };

let models: LocalModelServer;
let host: ReturnType<typeof createLocalHost>;
let clients: Client[] = [];
beforeAll(async () => {
  installFirstPartyAddOns();
  await expect(runner.availability()).resolves.toEqual({ ok: true });
}, 180_000);
beforeEach(async () => {
  models = startInMemoryModelServer();
  await models.seed(twoFloors());
  host = createLocalHost({ server: models, repoRoot: REPO_ROOT, runner, approve: "auto" });
});
afterEach(async () => {
  for (const client of clients) await client.close();
  clients = [];
  host.dispose();
  await models.close();
});

async function connect(answerMs?: number): Promise<Client> {
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "parallel-clash-checks", version: "1.0.0" });
  const server = createBimToolServer({ schemas: LOCAL_SCHEMAS, host: { ...host, ...(answerMs === undefined ? {} : { applyAnswerMs: answerMs }) } });
  await Promise.all([server.connect(b), client.connect(a)]);
  clients.push(client);
  return client;
}
async function call(client: Client, name: string, args: Body, options: { signal?: AbortSignal; timeout?: number } = {}): Promise<Body> {
  const answer = await client.callTool({ name, arguments: args }, undefined, options);
  return JSON.parse((answer.content as { text?: string }[])[0]?.text ?? "{}") as Body;
}
const check = (client: Client, tag: string, clashes: Body, options?: { signal?: AbortSignal; timeout?: number }) =>
  call(client, "bim_run_script", { model_id: "demo", script: { source: nothing(tag) }, clashes }, options);
/** Asks again, like a client told to, until the answer is no longer pending. */
async function read(ask: () => Promise<Body>): Promise<Body> {
  for (;;) {
    const answer = await ask();
    if (answer.status !== "pending") return answer;
  }
}
/** The clashing pairs an answer lists, and its total. */
function found(answer: Body): { total: number; pairs: string[] } {
  const clashes = answer.clashes as { total: number; findings: { elementIds: string[] }[] } | undefined;
  if (!clashes) throw new Error(JSON.stringify(answer).slice(0, 600));
  return { total: clashes.total, pairs: clashes.findings.map((f) => [...f.elementIds].sort().join("+")).sort() };
}
/** Another check that is first in line until it is let go. */
function first(): { readonly end: () => void } {
  const held = Promise.withResolvers<void>();
  void oneClashCheckAtATime(() => held.promise);
  return { end: () => held.resolve() };
}
const through = (n: number, pipes: number) => Array.from({ length: pipes }, (_, i) => `d${n}-s1+p${n}-${i}-s1`);

it("one floor, the other floor and the whole model at once give what each gives alone", async () => {
  const client = await connect();
  const alone = [];
  for (const [i, scope] of [LEVEL_1, LEVEL_2, FULL].entries()) alone.push(found(await check(client, `alone-${i}`, scope)));
  expect(alone[0]?.pairs).toEqual(expect.arrayContaining(through(1, 3)));
  expect(alone[1]?.pairs).toEqual(expect.arrayContaining(through(2, 2)));
  expect(alone[2]?.pairs).toEqual(expect.arrayContaining([...through(1, 3), ...through(2, 2)]));
  const other = await connect();
  const together = await Promise.all([check(client, "a", LEVEL_1), check(other, "b", LEVEL_2), check(client, "c", FULL), check(other, "d", LEVEL_1)]);
  expect(together.map(found)).toEqual([alone[0], alone[1], alone[2], alone[0]]);
}, 90_000);

it("scripts that call checks.clashes agree, at once in several scripts and twice in one", async () => {
  const client = await connect();
  const pairs = (spec: string) => `checks.clashes(ctx, { types: ["hard"], ...${spec} }).map((f) => [...f.elementIds].sort().join("+")).sort()`;
  const one = '{ scope: "level", level: "Level 1" }';
  const run = (source: string) => call(client, "bim_run_script", { model_id: "demo", script: { source: script(source) } });
  const answers = await Promise.all([
    run(`ctx.report("level", ${pairs(one)});`),
    run(`ctx.report("full", ${pairs("{}")});`),
    run(`ctx.report("level", ${pairs(one)}); ctx.report("full", ${pairs("{}")}); ctx.report("again", ${pairs(one)});`),
  ]);
  const level = { label: "level", value: through(1, 3) }, full = { label: "full", value: [...through(1, 3), ...through(2, 2)] };
  expect(answers.map((a) => a.report)).toEqual([[level], [full], [level, full, { ...level, label: "again" }]]);
}, 90_000);

it("a check behind a long one answers pending before the client gives up, and the same call reads the whole answer", async () => {
  const alone = found(await check(await connect(), "alone", LEVEL_1));
  const client = await connect(ANSWER_MS);
  const ahead = first();
  const ask = () => check(client, "waits", LEVEL_1, { timeout: CLIENT_MS });
  const pending = await ask();
  expect(pending).toMatchObject({ status: "pending", waiting_for: "clash_checks", run_id: expect.stringMatching(/^run_/), message: expect.stringMatching(/one at a time/) });
  expect(pending.next).toMatch(/^Call bim_run_script again with exactly the same arguments/);
  expect(pending.clashes).toBeUndefined();
  expect(await ask()).toMatchObject({ status: "pending", run_id: pending.run_id });
  ahead.end();
  const answer = await read(ask);
  expect(answer).toMatchObject({ status: "reported", run_id: pending.run_id });
  expect(found(answer)).toEqual(alone);
}, 90_000);

it("an edit saved while a check waits lands; that check answers for the model it read, and the next one sees the edit", async () => {
  const client = await connect(ANSWER_MS), editor = await connect(ANSWER_MS);
  const before = found(await read(() => check(client, "before", LEVEL_1)));
  const preview = await read(() => call(editor, "bim_run_script", { model_id: "demo", script: { source: script(`ctx.edit(${JSON.stringify(pipe(1, 3))});`) } }));
  const args = (preview.apply_with as { args: Body } | undefined)?.args;
  if (!args) throw new Error(JSON.stringify(preview).slice(0, 600));

  const ahead = first();
  const ask = () => check(client, "during", LEVEL_1, { timeout: CLIENT_MS });
  expect(await ask()).toMatchObject({ status: "pending", waiting_for: "clash_checks" });
  // The save itself waits for no check. Its answer still says the change is saved, not that a check is in the way.
  const save = () => call(editor, "bim_apply_output", args, { timeout: CLIENT_MS });
  expect(await save()).toMatchObject({ status: "pending", waiting_for: "after_save", save_confirmed: true });
  ahead.end();
  expect(await read(save)).toMatchObject({ status: "saved" });
  expect(found(await read(ask))).toEqual(before);

  const after = found(await read(() => check(client, "after", LEVEL_1)));
  expect(after.pairs).toEqual(expect.arrayContaining(through(1, 4)));
  expect(after.total).toBe(before.total + 1);
}, 90_000);

it("a check cancelled while it waits, and one that fails, leave the others whole", async () => {
  const alone = found(await check(await connect(), "alone", FULL));
  const client = await connect(ANSWER_MS);
  const held = Promise.withResolvers<void>();
  const failing = oneClashCheckAtATime(() => held.promise);
  const leave = new AbortController();
  const cancelled = check(client, "cancelled", LEVEL_2, { signal: leave.signal });
  const waits = () => check(client, "stays", FULL, { timeout: CLIENT_MS });
  const pending = waits();
  leave.abort();
  await expect(cancelled).rejects.toThrow();
  expect(await pending).toMatchObject({ status: "pending" });
  held.reject(new Error("the first check failed"));
  await expect(failing).rejects.toThrow("the first check failed");
  expect(found(await read(waits))).toEqual(alone);
}, 90_000);

it("a call that has had one check gets its next before a call that has had none", async () => {
  const ledger = createApplyLedger({ tool: "bim_run_script" });
  const order: string[] = [];
  const ahead = first();
  // A preview with edits makes two checks, and its answer needs both.
  const calls = ["a", "b", "c"].map((name) => ledger.answer({ key: name, callerId: name, extra: undefined, modelId: "demo", stillAllowed: () => Promise.resolve(true), work: async () => {
    for (const n of [1, 2]) await oneClashCheckAtATime(async () => { order.push(`${name}${n}`); await Promise.resolve(); });
    return { content: [] };
  } }));
  ahead.end();
  await Promise.all(calls);
  // In plain order nobody would answer before c's first check: a1 b1 c1 a2 b2 c2.
  expect(order).toEqual(["a1", "b1", "a2", "b2", "c1", "c2"]);
});
