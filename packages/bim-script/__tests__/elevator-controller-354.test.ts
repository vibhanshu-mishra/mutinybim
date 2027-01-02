// SPDX-License-Identifier: Apache-2.0
/** @jest-environment node */
/** An elevator's feeder can end at a controller outside the hoistway, and go on to the elevator (#354). */
import { installFirstPartyAddOns } from "@permitzip/bim-first-party";
import { DEFAULT_SETTINGS, asRevision, builtinPartType, partTypeIssues, withUpgradePolicy, type ModelState, type PartInstance, type PartTypeElement } from "@permitzip/bim-kernel";
import { CONNECTED_LOAD_ONLY, ElectricalLoadEngine, distributionOf } from "@permitzip/bim-pack-electrical";
import { building, defineScript, equipment, parts, routes, runScript, sliceModel, units, type ScriptContext, type ScriptDefinition } from "@permitzip/bim-script";
import { serverProtocol } from "@permitzip/bim-sync";
import { Log } from "../../bim-kernel/__tests__/a13a-fixtures";
import example from "../examples/elevator-controller-feed";

installFirstPartyAddOns();
const ft = units.ft, at = (x: number, y: number) => ({ x: ft(x), y: ft(y) });
async function run(script: ScriptDefinition): Promise<{ readonly model: ModelState; readonly reports: readonly unknown[] }> {
  const log = new Log({ modelId: "elevator-354", revision: asRevision(0), elements: {}, connections: [], settings: DEFAULT_SETTINGS });
  const out = await withUpgradePolicy(() => true, () => runScript(script, { slice: sliceModel(log.head, script.manifest.reads, [], serverProtocol().features), values: {}, scriptHash: "sha256:elevator-354" }));
  if (out.kind === "edits") for (const batch of out.batches) log.ok(batch);
  return { model: log.head, reports: (out.report ?? []).map((r) => r.value) };
}
const script = (body: (ctx: ScriptContext, level: string) => void): ScriptDefinition =>
  defineScript({ kind: "layout", reads: { all: true }, parameters: {}, run: (ctx) => body(ctx, building.level(ctx, { name: "L", elevation: ft(0) })) });
const partWith = (model: ModelState, mark: string): PartInstance => {
  const part = Object.values(model.elements).find((el): el is PartInstance => el.kind === "part" && el.mark === mark);
  if (!part) throw new Error(`no ${mark}`);
  return part;
};

it("offers a 480 V and a 208 V controller with a line side and a load side, and no made-up ratings", () => {
  for (const voltage of [480, 208]) {
    const def = builtinPartType(`builtin:elevator-controller-${voltage}@1`)?.definition;
    if (!def) throw new Error("missing");
    expect(partTypeIssues(def)).toEqual([]);
    expect(def.connectors?.map((c) => [c.id, c.flowDirection])).toEqual([["line", "in"], ["load", "out"]]);
    expect(def.instanceParams.filter((p) => p.default !== undefined)).toEqual([]);
    expect(Object.keys(def.typeValues).filter((k) => /current|sccr|kva|load/.test(k))).toEqual([]);
  }
});

it("runs its example: both sides joined, and the elevator's load reaches the panel once", async () => {
  const { model, reports } = await run(example);
  expect(reports[0]).toMatchObject({ line: expect.anything(), load: expect.anything() });
  const controller = partWith(model, "EC-1");
  expect(distributionOf(model.elements, controller)).toMatchObject({ kind: "controller", input: "line", port: "load", spaces: null, ocpdRole: "passthrough" });
  expect(Object.keys(controller.links ?? {}).sort()).toEqual(["line", "load"]);
  const links = Object.values(model.elements).flatMap((el) => (el.kind === "service_link" ? [[el.source.elementId, el.members[0]?.elementId]] : []));
  expect(links).toEqual(expect.arrayContaining([[partWith(model, "H1").id, controller.id], [controller.id, partWith(model, "ELEV-1").id]]));
  expect(new ElectricalLoadEngine(CONNECTED_LOAD_ONLY).report(model, partWith(model, "H1").id)?.connectedVa).toBe(20_000);
});

it("takes the feeder at any turn and refuses another voltage and a second conduit on the line side", async () => {
  const place = (ctx: ScriptContext, level: string, rotationDeg = 0) => equipment.place(ctx, { level, type: "builtin:elevator-controller-480@1", at: at(10, 0), rotationDeg, mark: "EC-1" });
  const conduit = (ctx: ScriptContext, level: string, id: string, partId: string, height: number) =>
    routes.along(ctx, { id, level, domain: "conduit", system: { id: "s", kind: "power", name: "P" }, size: routes.conduit(units.in(1), "emt"), height: ft(height), to: routes.atConnector(partId, "line"), points: [{ x: ft(40), y: parts.connectorAt(ctx, partId, "line").y }] });
  for (const deg of [0, 90, 200]) {
    const { model } = await run(script((ctx, level) => { conduit(ctx, level, "c", place(ctx, level, deg).id, 10); }));
    expect(Object.keys(partWith(model, "EC-1").links ?? {})).toEqual(["line"]);
  }
  await expect(run(script((ctx, level) => { const c = place(ctx, level); conduit(ctx, level, "a", c.id, 10); conduit(ctx, level, "b", c.id, 11); }))).rejects.toThrow(/already connected/);
  await expect(run(script((ctx, level) => {
    const panel = equipment.place(ctx, { level, type: "builtin:panelboard-225-mcb@3", at: at(0, 0), mark: "L1" });
    ctx.edit({ type: "create_service_link", linkId: "x", sourceId: panel.id, positions: [1, 3, 5], members: [{ elementId: place(ctx, level).id, connector: "line" }], electrical: { ratingA: 60 } });
  }))).rejects.toThrow(/can't feed it/);
});

it("reads a stored part merely named a controller as it did before", () => {
  const def = builtinPartType("builtin:panelboard-225-480@3")?.definition;
  if (!def) throw new Error("missing");
  const type = { id: "t", kind: "part_type", definition: { ...def, familyName: "Fire pump controller", typeName: "480 V" } } as PartTypeElement;
  const part = { id: "p", kind: "part", typeId: "t", levelId: "L", position: { x: 0, y: 0 }, offsetMm: 0, rotationDeg: 0, mark: "FPC", values: {} } as unknown as PartInstance;
  expect(distributionOf({ t: type, p: part }, part)?.kind).toBe("panelboard");
});
