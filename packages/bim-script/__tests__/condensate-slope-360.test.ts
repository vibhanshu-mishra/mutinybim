// SPDX-License-Identifier: Apache-2.0
/** @jest-environment node */
/** Condensate may fall 1/8 in. per ft at any size. Sanitary drains keep their own minimum (#360). */
import { installFirstPartyAddOns } from "@permitzip/bim-first-party";
import { DEFAULT_SETTINGS, asRevision, usualSlopeFor, leastSlopeFor, withUpgradePolicy, type ModelState, type SystemKind } from "@permitzip/bim-kernel";
import { slopeIssue } from "@permitzip/bim-pack-plumbing";
import { building, defineScript, plumbing, routes, runScript, sliceModel, units, type ScriptContext, type ScriptDefinition } from "@permitzip/bim-script";
import { serverProtocol } from "@permitzip/bim-sync";
import { Log } from "../../bim-kernel/__tests__/a13a-fixtures";
import example from "../examples/condensate-least-slope";

installFirstPartyAddOns();
const { ft, in: inch } = units;
async function run(script: ScriptDefinition): Promise<{ readonly model: ModelState; readonly reports: readonly unknown[] }> {
  const log = new Log({ modelId: "condensate-360", revision: asRevision(0), elements: {}, connections: [], settings: DEFAULT_SETTINGS });
  const out = await withUpgradePolicy(() => true, () => runScript(script, { slice: sliceModel(log.head, script.manifest.reads, [], serverProtocol().features), values: {}, scriptHash: "sha256:condensate-360" }));
  if (out.kind === "edits") for (const batch of out.batches) log.ok(batch);
  return { model: log.head, reports: (out.report ?? []).map((r) => r.value) };
}
const drain = (ctx: ScriptContext, level: string, kind: SystemKind, sizeIn: number, inPerFt?: number) =>
  routes.along(ctx, { id: "d", level, domain: "pipe", size: routes.pipe(inch(sizeIn), "pvc"), system: { id: "s", kind, name: "S" }, height: ft(9), flow: "with_points",
    points: [{ x: ft(0), y: ft(0) }, { x: ft(20), y: ft(0) }], ...(inPerFt === undefined ? {} : { slope: { rise: inch(inPerFt), per: ft(1) } }) });
const one = (kind: SystemKind, sizeIn: number, inPerFt?: number, first?: (ctx: ScriptContext) => void) =>
  run(defineScript({ kind: "route", reads: { all: true }, parameters: {}, run(ctx) { const level = building.level(ctx, { name: "L", elevation: ft(0) }); first?.(ctx); drain(ctx, level, kind, sizeIn, inPerFt); } }));
const fallMm = (model: ModelState): number => {
  const pipe = Object.values(model.elements).find((el) => el.kind === "run_segment");
  if (pipe?.kind !== "run_segment") throw new Error("no pipe");
  return pipe.start.z - pipe.end.z;
};

it("runs its example", async () => {
  expect((await run(example)).reports[0]).toEqual({ atMinimumMm: 63.5, atUsualSlopeMm: 127 });
});

it.each([0.75, 1, 2, 3, 4])("%s in. condensate: refuses under 1/8, takes 1/8 and above, and passes the run checks", async (size) => {
  await expect(one("condensate", size, 0.12)).rejects.toThrow(/flatter than/);
  for (const slope of [0.125, 0.13, 0.25]) {
    const { model } = await one("condensate", size, slope);
    expect(fallMm(model)).toBeCloseTo(slope * 25.4 * 20, 1);
    expect(Object.values(model.elements).flatMap((el) => (el.kind === "run_segment" ? slopeIssue(model.elements, el) ?? [] : []))).toEqual([]);
  }
});

it("still draws small condensate at 1/4 when no slope is given", async () => {
  expect(fallMm((await one("condensate", 1)).model)).toBeCloseTo(127, 1);
});

it("leaves the other small drains at 1/4", async () => {
  for (const kind of ["sanitary", "storm", "grease_waste"] as const) await expect(one(kind, 2, 0.125)).rejects.toThrow(/flatter than/);
  await expect(one("grease_waste", 4, 0.125)).rejects.toThrow(/flatter than/);
});

it("keeps a steeper slope the project typed, for all drainage or for the one system", async () => {
  const rules = (ctx: ScriptContext) => { plumbing.configureCodeRules(ctx, { drainage: { minSlopes: [{ maxNominalIn: 1000, inPerFt: 0.25 }] } }); };
  await expect(one("condensate", 1, 0.125, rules)).rejects.toThrow(/flatter than/);
  const { model } = await one("condensate", 1, 0.25, rules);
  const own = { systemKind: "condensate" as const, design: { pipe: { slopes: [{ maxNominalIn: 1000, inPerFt: 0.5 }] } } };
  expect([leastSlopeFor(model.elements, own, 1), usualSlopeFor(model.elements, own, 1)]).toEqual([0.5, 0.5]);
});

it("doesn't ask the UPC's sanitary slope of condensate", async () => {
  const { model } = await one("condensate", 3, 0.125, (ctx) => { plumbing.configureCodeRules(ctx, { codeBasis: "UPC 2021" }); });
  expect(leastSlopeFor(model.elements, { systemKind: "condensate" }, 3)).toBe(0.125);
  expect(leastSlopeFor(model.elements, { systemKind: "sanitary" }, 3)).toBe(0.25);
});
