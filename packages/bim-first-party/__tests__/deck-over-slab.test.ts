/** @jest-environment node */
import { installFirstPartyAddOns } from "@permitzip/bim-first-party";
import { DEFAULT_SETTINGS, executeCommand, withUpgradePolicy, type Command, type ModelState, type Revision } from "@permitzip/bim-kernel";
import { withModelStatePacks } from "@permitzip/bim-kernel/packs";
import { DEFAULT_LINT_CONFIG, LintEngine } from "@permitzip/bim-lint";
import { DECK_IN_SLAB_RULE_ID, DECK_SLAB_REVIEW_RULE_ID, DECK_SLABS_KEY, deckSlabPairs, structuralLoadPath } from "@permitzip/bim-pack-structural";
import { to } from "@permitzip/bim-units";

installFirstPartyAddOns();

const FT = 304.8, IN = 25.4;
const run = (model: ModelState, command: object): ModelState => withUpgradePolicy(() => true, () => {
  const result = executeCommand(model, command as Command);
  if (!result.ok) throw new Error(result.error.message);
  return { ...result.model, revision: (model.revision + 1) as Revision };
});
const box = (x0: number, y0: number, x1: number, y1: number) => [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }].map((p) => ({ x: p.x * FT, y: p.y * FT }));

interface SlabAt { readonly topIn: number; readonly thickIn: number; readonly outline?: ReturnType<typeof box>; readonly spans?: boolean; readonly use?: string; readonly values?: Record<string, string | number>; readonly rise?: number; readonly classId?: string }
const slabCommand = (id: string, s: SlabAt): object => ({
  type: "create_element", elementId: id, levelId: "L1", kind: "slab", ...(s.classId ? { classId: s.classId } : {}), size: { thicknessMm: s.thickIn * IN }, baseOffsetMm: s.topIn * IN,
  placement: { kind: "area", outline: s.outline ?? box(0, 0, 20, 20), ...(s.spans ? { spanDirectionDeg: 0 } : {}), ...(s.rise ? { slope: { rise: s.rise, directionDeg: 0 } } : {}) },
  values: { ...(s.classId ? {} : { "material.id": "architecture.concrete_slab" }), ...(s.use ? { "struct.occupancy": s.use } : {}), ...s.values },
});
/** A 20 ft bay of 1.5 in deck, its top at the level, on three beams, and one slab. */
function bay(slab: SlabAt | null, deck: Record<string, string | number> = { "struct.occupancy": "struct.roof_ordinary" }): ModelState {
  let model: ModelState = { modelId: "deck", revision: 0 as Revision, elements: {}, connections: [], settings: DEFAULT_SETTINGS };
  model = run(model, { type: "create_level", levelId: "L1", name: "Roof", elevationMm: 12 * FT });
  for (const x of [0, 10, 20]) model = run(model, { type: "create_element", elementId: `b${x}`, levelId: "L1", kind: "beam", classId: "struct.beam_steel", placement: { kind: "line", start: { x: x * FT, y: 0 }, end: { x: x * FT, y: 20 * FT } }, values: { "struct.section": "W10X33" } });
  model = run(model, slabCommand("deck", { topIn: 0, thickIn: 1.5, spans: true, classId: "struct.metal_deck", values: deck }));
  return slab ? run(model, slabCommand("slab", slab)) : model;
}
const pairs = (model: ModelState) => withModelStatePacks(model, () => deckSlabPairs(model));
const lint = (model: ModelState, only?: readonly string[]) => withModelStatePacks(model, () => {
  const engine = new LintEngine();
  engine.build(model, []);
  return engine.check({ config: DEFAULT_LINT_CONFIG, ...(only ? { onlyRules: only } : {}) });
});
const findings = (model: ModelState) => lint(model)
  .filter((f) => f.elementIds.includes("deck") && f.elementIds.includes("slab")).map((f) => `${f.rule}:${f.severity}`);
const state = (model: ModelState, as: string): ModelState => run(model, { type: "set_element_values", elementIds: ["deck"], values: { [DECK_SLABS_KEY]: JSON.stringify({ slab: as }) } });

const TWICE: SlabAt = { topIn: 1, thickIn: 4 };
const ON_DECK: SlabAt = { topIn: 3.5, thickIn: 3.5 };

it("warns about a deck inside a slab, names both and says how deep, and the shared-footprint check leaves the pair to it", () => {
  const model = bay(TWICE);
  const [pair] = pairs(model);
  expect(pair).toMatchObject({ deckId: "deck", slabId: "slab", relation: "inside", status: "conflict", stated: null });
  expect(pair!.depthMm).toBeCloseTo(1.5 * IN, 3);
  expect(pair!.sharedMm2 / FT ** 2).toBeCloseTo(400, 3);
  expect(pair!.why).toContain("deck");
  expect(pair!.why).toContain("slab");
  expect(pair!.why).toContain("a takeoff counts both");
  expect(findings(model)).toEqual([`${DECK_IN_SLAB_RULE_ID}:warning`]);
});

it("finds a conflict over part of the deck, which the shared-footprint check never did", () => {
  const model = bay({ ...TWICE, outline: box(12, 0, 32, 20) });
  expect(pairs(model)[0]).toMatchObject({ relation: "inside", status: "conflict" });
  expect(pairs(model)[0]!.shareOfDeck).toBeCloseTo(0.4, 6);
  expect(findings(model)).toEqual([`${DECK_IN_SLAB_RULE_ID}:warning`]);
});

it("doesn't call a slab on metal deck a mistake: it says the model leaves it open, until someone states it", () => {
  for (const slab of [ON_DECK, { topIn: 2.5, thickIn: 4 }]) {
    const model = bay(slab);
    expect(pairs(model)[0]).toMatchObject({ status: "review" });
    expect(findings(model)).toEqual([`${DECK_SLAB_REVIEW_RULE_ID}:info`]);
    expect(pairs(state(model, "composite"))[0]).toMatchObject({ status: "stated", stated: "composite" });
    expect(findings(state(model, "composite"))).toEqual([]);
    expect(findings(state(model, "form"))).toEqual([]);
  }
  expect(pairs(bay(ON_DECK))[0]!.relation).toBe("slab_on_deck");
  expect(pairs(bay({ topIn: 2.5, thickIn: 4 }))[0]!.relation).toBe("in_depth");
});

it("reads a plan overlap with a gap as a plan overlap, and nothing where they don't meet", () => {
  const over = bay({ topIn: 16, thickIn: 4 });
  expect(pairs(over)[0]).toMatchObject({ relation: "apart", status: "plan_only" });
  expect(pairs(over)[0]!.gapMm).toBeCloseTo(12 * IN, 3);
  expect(findings(over)).toEqual([]);
  const under = bay({ topIn: -13.5, thickIn: 4 });
  expect(pairs(under)[0]!.gapMm).toBeCloseTo(12 * IN, 3);
  expect(pairs(bay({ ...TWICE, outline: box(20, 0, 40, 20) }))).toEqual([]);
  // A storey above is another floor.
  expect(pairs(bay({ topIn: 144, thickIn: 4 }))).toEqual([]);
});

it("leaves a deck's end bearing on a slab's edge alone, unless it is driven into it", () => {
  expect(pairs(bay({ topIn: -1.5, thickIn: 6, outline: box(19.67, 0, 30, 20) }))).toEqual([]);
  expect(pairs(bay({ topIn: 1, thickIn: 6, outline: box(19.67, 0, 30, 20) }))[0]).toMatchObject({ relation: "inside", status: "conflict" });
});

it("reads a sloped slab where it dips into the deck, not only at its low edge", () => {
  // Each rises 5 in over the bay. One starts a foot above the deck; one starts under it, comes out over it and is clear of it at both edges.
  expect(pairs(bay({ topIn: 16, thickIn: 4, rise: 1 / 48 }))[0]).toMatchObject({ relation: "apart" });
  expect(pairs(bay({ topIn: -3, thickIn: 1, rise: 1 / 48 }))[0]).toMatchObject({ relation: "inside", status: "conflict" });
});

const live = (model: ModelState): number => withModelStatePacks(model, () => to(structuralLoadPath(model).beams.find((b) => (b.id as string) === "b10")!.startReaction.live, "lbf"));
const problems = (model: ModelState): readonly string[] => withModelStatePacks(model, () => structuralLoadPath(model).problems.filter((p) => p.includes("twice")));

it("says so when both hand the same live load to the same beams, even apart in height, and changes no total", () => {
  const twice: SlabAt = { ...ON_DECK, spans: true, use: "struct.roof_ordinary" };
  expect(live(bay(twice))).toBeCloseTo(2 * live(bay(null)), 0);
  expect(problems(bay(twice))).toEqual([expect.stringContaining("both hand live load to the same beams over 400")]);
  expect(findings(bay(twice))).toEqual([`${DECK_IN_SLAB_RULE_ID}:warning`]);
  expect(pairs(bay(twice))[0]!.loadedTwice).toMatchObject({ beamIds: ["b0", "b10", "b20"], live: true, superimposedDead: false });
  // Stating what they are doesn't take the load off twice.
  expect(findings(state(bay(twice), "composite"))).toEqual([`${DECK_IN_SLAB_RULE_ID}:warning`]);
  expect(pairs(bay({ ...twice, topIn: 16 }))[0]).toMatchObject({ relation: "apart", status: "conflict" });
});

it("counts the load once when only one of them carries it", () => {
  const model = bay({ ...ON_DECK, spans: true });
  expect(live(model)).toBeCloseTo(live(bay(null)), 0);
  expect(problems(model)).toEqual([]);
  const dead = bay({ ...ON_DECK, spans: true, values: { "struct.deck_superimposed_dead": 5 } }, { "struct.deck_superimposed_dead": 5 });
  expect(pairs(dead)[0]!.loadedTwice).toMatchObject({ live: false, superimposedDead: true });
});

it("warns when the placement contradicts what was stated, or the slab is gone", () => {
  expect(findings(state(bay({ topIn: 16, thickIn: 4 }), "composite"))).toEqual([`${DECK_IN_SLAB_RULE_ID}:warning`]);
  expect(findings(state(bay({ topIn: 2.5, thickIn: 4 }), "separate"))).toEqual([`${DECK_IN_SLAB_RULE_ID}:warning`]);
  expect(findings(state(bay(TWICE), "composite"))).toEqual([`${DECK_IN_SLAB_RULE_ID}:warning`]);
  expect(findings(state(bay(ON_DECK), "separate"))).toEqual([]);
  const messages = (model: ModelState): readonly string[] => lint(model).filter((f) => f.rule === DECK_IN_SLAB_RULE_ID).map((f) => f.message);
  const gone = run(state(bay(ON_DECK), "composite"), { type: "delete_elements", ids: ["slab"], policy: "disconnect" });
  expect(messages(gone)).toEqual([expect.stringContaining("isn't in the model")]);
  const damaged = run(bay(ON_DECK), { type: "set_element_values", elementIds: ["deck"], values: { [DECK_SLABS_KEY]: "{composite" } });
  expect(messages(damaged)).toEqual([expect.stringContaining("can't be read")]);
});

it("keeps the statement and the findings through save and reopen, and changes neither element", () => {
  const model = state(bay(ON_DECK), "composite");
  const before = JSON.stringify(model);
  const reopened = JSON.parse(before) as ModelState;
  expect(pairs(reopened)).toEqual(pairs(model));
  expect(findings(JSON.parse(JSON.stringify(bay(TWICE))) as ModelState)).toEqual([`${DECK_IN_SLAB_RULE_ID}:warning`]);
  expect(JSON.stringify(model)).toBe(before);
});

it("leaves two ordinary slabs, two decks and a concrete floor deck to the checks they had", () => {
  const other = (a: SlabAt, b: SlabAt): string[] => {
    let model = bay(null);
    model = run(run(run(model, { type: "delete_elements", ids: ["deck"], policy: "disconnect" }), slabCommand("deck", a)), slabCommand("slab", b));
    return findings(model);
  };
  expect(other(TWICE, TWICE)).toEqual(["duplicate-footprint:warning"]);
  expect(other({ topIn: 0, thickIn: 1.5, classId: "struct.metal_deck" }, { topIn: 0, thickIn: 1.5, classId: "struct.metal_deck" })).toEqual(["duplicate-footprint:warning"]);
  expect(other({ topIn: 0, thickIn: 5, classId: "struct.floor_deck", values: { "material.id": "architecture.concrete_slab" } }, TWICE)).toEqual(["duplicate-footprint:warning"]);
});

it("gives the pair back to the shared-footprint check when this one is turned off", () => {
  const model = bay(TWICE);
  const rules = lint(model, ["duplicate-footprint"]).map((f) => f.rule);
  expect(rules).toEqual(["duplicate-footprint"]);
});
