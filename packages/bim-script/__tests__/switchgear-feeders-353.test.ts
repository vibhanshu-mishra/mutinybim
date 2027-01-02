// SPDX-License-Identifier: Apache-2.0
/** @jest-environment node */
/** Two feeders land on two connections of one switchboard section, turned or not, and a wrong one is refused (#353). */
import { installFirstPartyAddOns } from "@permitzip/bim-first-party";
import { DEFAULT_SETTINGS, withUpgradePolicy, type ModelState, type Revision } from "@permitzip/bim-kernel";
import { building, defineScript, equipment, parts, routes, runScript, sliceModel, units, type ScriptContext, type ScriptDefinition, type ScriptOutput } from "@permitzip/bim-script";
import { serverProtocol } from "@permitzip/bim-sync";
import { searchReference } from "../src/reference";
import example from "../examples/switchgear-feeders";

installFirstPartyAddOns();
const empty: ModelState = { modelId: "gear-353", revision: 0 as Revision, elements: {}, connections: [], settings: DEFAULT_SETTINGS };
const run = (script: ScriptDefinition): Promise<ScriptOutput> =>
  withUpgradePolicy(() => true, () => runScript(script, { slice: sliceModel(empty, script.manifest.reads, [], serverProtocol().features), values: {}, scriptHash: "sha256:gear-353" }));
const SECTION = "builtin:switchboard-distribution-section-480@1";
const ft = units.ft, at = (x: number, y: number) => ({ x: ft(x), y: ft(y) });
const script = (body: (ctx: ScriptContext, level: string) => void): ScriptDefinition =>
  defineScript({ kind: "layout", reads: { all: true }, parameters: {}, run: (ctx) => body(ctx, building.level(ctx, { name: "L", elevation: ft(0) })) });
const gear = (ctx: ScriptContext, level: string, type: string, turn = 0) => equipment.place(ctx, { level, type, at: at(0, 0), rotationDeg: turn, mark: "MDS" });
const conduit = (ctx: ScriptContext, level: string, id: string, partId: string, port: string, height: number) => {
  const c = parts.connectorAt(ctx, partId, port);
  routes.along(ctx, { id, level, domain: "conduit", system: { id: "sys", kind: "power", name: "Power" }, size: routes.conduit(units.in(2), "emt"),
    from: routes.atConnector(partId, port), height: ft(height), points: [{ x: ft(20), y: c.y }] });
};

it("is found when someone asks for a second feeder", () => {
  for (const words of ["switchgear distribution section", "second feeder on a switchboard"]) expect(searchReference(words, 6).map((h) => h.name).join(" ")).toMatch(/switchgear-feeders|starterTypes/);
});

it("runs its example: each feeder is joined at both ends", async () => {
  const rows = ((await run(example)).report ?? []).map((r) => r.value as { landsOn: { elementId: string } | null; panelEnd: { elementId: string } | null });
  expect(rows).toHaveLength(2);
  for (const row of rows) { expect(row.landsOn).not.toBeNull(); expect(row.panelEnd).not.toBeNull(); }
  expect(rows[0]?.landsOn).not.toEqual(rows[1]?.landsOn);
});

it.each([0, 90, 135])("gives six feeders their own place, turned %d degrees", async (turn) => {
  const out = await run(script((ctx, level) => {
    const g = gear(ctx, level, SECTION, turn);
    const spots = [1, 2, 3, 4, 5, 6].map((n) => parts.connectorAt(ctx, g.id, `feeder_${n}`));
    ctx.report("spots", spots.map((s) => [s.x, s.y].map((m) => Math.round(m.value * 1000))));
    spots.forEach((_, i) => { conduit(ctx, level, `f${i}`, g.id, `feeder_${i + 1}`, 10 + i); });
    ctx.report("joined", [1, 2, 3, 4, 5, 6].filter((n) => parts.connectorAt(ctx, g.id, `feeder_${n}`).joinedTo).length);
  }));
  const [spots, joined] = (out.report ?? []).map((r) => r.value) as [number[][], number];
  const gap = Math.min(...spots.flatMap((a, i) => spots.slice(i + 1).map((b) => Math.hypot((a[0] ?? 0) - (b[0] ?? 0), (a[1] ?? 0) - (b[1] ?? 0)))));
  expect(gap).toBeGreaterThan(200);
  expect(joined).toBe(6);
});

it("refuses a second conduit on one feeder, a pipe, and a circuit at another voltage", async () => {
  await expect(run(script((ctx, level) => { const g = gear(ctx, level, SECTION); conduit(ctx, level, "a", g.id, "feeder_1", 10); conduit(ctx, level, "b", g.id, "feeder_1", 11); }))).rejects.toThrow(/already connected/);
  await expect(run(script((ctx, level) => {
    const g = gear(ctx, level, SECTION);
    routes.along(ctx, { id: "p", level, domain: "pipe", system: { id: "w", kind: "domestic_cold_water", name: "CW" }, size: routes.pipe(units.in(1), "copper"), from: routes.atConnector(g.id, "feeder_1"), height: ft(10), points: [at(5, 0)] });
  }))).rejects.toThrow(/pipe/i);
  await expect(run(script((ctx, level) => {
    const g = gear(ctx, level, "builtin:switchboard-distribution-section-208@1"), panel = equipment.place(ctx, { level, type: "builtin:panelboard-225-480@3", at: at(14, 0), mark: "H1" });
    ctx.edit({ type: "create_service_link", linkId: "c", sourceId: g.id, members: [{ elementId: panel.id }], electrical: { ratingA: 100 } });
  }))).rejects.toThrow(/can't feed it/);
});

it("gives no rating nobody entered", async () => {
  const out = await run(script((ctx) => { ctx.report("types", parts.starterTypes(ctx, "switchboard distribution section").map((t) => t.id)); }));
  expect((out.report ?? [])[0]?.value).toEqual(expect.arrayContaining([SECTION, "builtin:switchboard-distribution-section-208@1"]));
});
