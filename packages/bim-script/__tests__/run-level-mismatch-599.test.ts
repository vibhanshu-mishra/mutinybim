/**
 * @jest-environment node
 *
 * #599: a pipe standing on one level but filed on another was missed by a check
 * of the level it stands on, and no check said the assignment was wrong.
 */
import { DEFAULT_SETTINGS, executeCommand, misfiledRunPieces, withUpgradePolicy, type Command, type ModelState, type Revision } from "@permitzip/bim-kernel";
import { installFirstPartyAddOns } from "@permitzip/bim-first-party";
import { evaluateClashes } from "../src/kit-checks";

installFirstPartyAddOns();
const IN = 25.4;
const pipe = { shape: "pipe", nominalMm: 2 * IN, material: "copper" } as const;
const system = { id: "dhw", kind: "domestic_hot_water" } as const;

const apply = (from: ModelState, commands: readonly Command[]): ModelState => withUpgradePolicy(() => true, () => commands.reduce<ModelState>((m, c) => {
  const r = executeCommand(m, c);
  if (!r.ok) throw new Error(r.error.message);
  return { ...r.model, revision: (m.revision + 1) as Revision };
}, from));

const route = (idPrefix: string, levelId: string, elevationMm: number, points: readonly { x: number; y: number }[]): Command =>
  ({ type: "route_run", idPrefix, levelId, domain: "pipe", size: pipe, system, elevationMm, points: [...points] });

/** L06 at 18 m, L07 at 21 m, L10 at 30 m: nonzero elevations. */
function model(runs: readonly Command[]): ModelState {
  return apply({ modelId: "m599", revision: 0 as Revision, elements: {}, connections: [], settings: DEFAULT_SETTINGS }, [
    { type: "create_level", levelId: "L06", name: "L06", elevationMm: 18_000 },
    { type: "create_level", levelId: "L07", name: "L07", elevationMm: 21_000 },
    { type: "create_level", levelId: "L10", name: "L10", elevationMm: 30_000 },
    ...runs,
  ]);
}

const found = (m: ModelState, level?: string) => evaluateClashes(m, { onlyRules: ["run-level-mismatch"], minSeverity: "warning", maxFindings: 100, ...(level ? { level } : {}) });
const ELL = [{ x: 0, y: 0 }, { x: 4000, y: 0 }, { x: 4000, y: 4000 }];

describe("run pieces filed on the wrong level (#599)", () => {
  // Filed on L06, 14.7 m above it: physically overhead on L10.
  const wrong = () => model([route("dhw", "L06", 14_700, ELL)]);

  it("names every piece, from a check of either level and of the whole model", () => {
    const m = wrong();
    const pieces = Object.values(m.elements).filter((e) => e.kind === "run_segment" || e.kind === "run_fitting").map((e) => e.id).sort();
    for (const level of [undefined, "L10", "L06"]) {
      const findings = found(m, level);
      expect(findings.flatMap((f) => f.elementIds).sort()).toEqual(pieces);
      expect(findings[0]?.message).toContain("filed on L06");
      expect(findings[0]?.message).toContain("stands on L10");
    }
    expect(found(m, "L07")).toEqual([]);
  });

  it("clears once the pieces are refiled, which moves nothing", () => {
    const m = wrong();
    const heights = () => misfiledRunPieces(m).map((w) => w.bottomMm);
    const before = heights();
    const ids = misfiledRunPieces(m).map((w) => w.piece.id);
    const fixed = apply(m, [{ type: "set_run_level", ids, levelId: "L10" }]);
    expect(found(fixed)).toEqual([]);
    const after = ids.map((id) => {
      const el = fixed.elements[id];
      return el?.kind === "run_segment" ? 30_000 + Math.min(el.start.z, el.end.z) : el?.kind === "run_fitting" ? 30_000 + el.position.z : NaN;
    });
    expect(after).toEqual(before);
    expect(fixed.connections).toEqual(m.connections);
  });

  it("survives a save and reopen", () => {
    expect(found(JSON.parse(JSON.stringify(wrong())) as ModelState).length).toBeGreaterThan(0);
  });

  it.each([
    ["overhead in its own story", route("ok", "L06", 2800, ELL)],
    ["under the slab above, on a tall story", route("ok", "L07", 8700, ELL)],
    ["below its own slab, serving it", route("ok", "L10", -400, ELL)],
    ["hung for the floor below, within one story", route("ok", "L07", -900, ELL)],
  ])("leaves alone a run %s", (_name, command) => {
    expect(found(model([command]))).toEqual([]);
  });

  it("only notes a run that climbs from its own level, which route_run draws on purpose", () => {
    const m = model([{ type: "route_run", idPrefix: "up", levelId: "L06", domain: "pipe", size: pipe, system, elevationMm: 1000, points: [{ x: 0, y: 0 }, { x: 4000, y: 0, elevationMm: 1000 }, { x: 4000, y: 0, elevationMm: 14_000 }, { x: 8000, y: 0, elevationMm: 14_000 }] }]);
    expect(found(m)).toEqual([]);
    const noted = evaluateClashes(m, { onlyRules: ["run-level-mismatch"], minSeverity: "info", maxFindings: 100 });
    expect(noted.length).toBeGreaterThan(0);
    expect(noted.map((f) => [f.severity, f.elementIds[0], f.message.includes("cross floors on purpose")])).toEqual(noted.map((f) => ["info", f.elementIds[0], true]));
  });

  it("leaves alone a riser that passes several floors", () => {
    const m = model([{ type: "route_run", idPrefix: "riser", levelId: "L06", domain: "pipe", size: pipe, system, elevationMm: 1000, points: [{ x: 0, y: 0, elevationMm: 1000 }, { x: 0, y: 0, elevationMm: 14_000 }] }]);
    expect(found(m)).toEqual([]);
  });
});
