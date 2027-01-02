/**
 * @jest-environment node
 *
 * #600: a riser stored as one piece was drawn on its own level and the one above,
 * never on the floors further up that it passes through.
 */
import { DEFAULT_SETTINGS, executeCommand, explainPlanVisibility, planCommit, withUpgradePolicy, type Changeset, type Command, type ModelState, type Revision } from "@permitzip/bim-kernel";
import { installFirstPartyAddOns } from "@permitzip/bim-first-party";
import { evaluateClashes } from "../src/kit-checks";

installFirstPartyAddOns();

const apply = (from: ModelState, commands: readonly Command[]): ModelState => withUpgradePolicy(() => true, () => commands.reduce<ModelState>((m, c) => {
  const r = executeCommand(m, c);
  if (!r.ok) throw new Error(r.error.message);
  return { ...r.model, revision: (m.revision + 1) as Revision };
}, from));

const LEVELS = ["L04", "L05", "L06", "L07", "ROOF"] as const;

/** Floors 3 m apart from 12 m. A standpipe drawn from L05 that ends 1 m above the roof. */
function model(): ModelState {
  return apply({ modelId: "m600", revision: 0 as Revision, elements: {}, connections: [], settings: DEFAULT_SETTINGS }, [
    ...LEVELS.map((id, i): Command => ({ type: "create_level", levelId: id, name: id, elevationMm: 12_000 + i * 3000 })),
    { type: "route_run", idPrefix: "sp", levelId: "L05", domain: "pipe", size: { shape: "pipe", nominalMm: 101.6, material: "copper" }, system: { id: "fp", kind: "fire_protection_wet" }, elevationMm: 1000, points: [{ x: 0, y: 0, elevationMm: 1000 }, { x: 0, y: 0, elevationMm: 10_000 }] },
    ...LEVELS.map((level): Command => ({ type: "create_view", viewId: `v-${level}`, name: level, viewType: "floor_plan", props: { level, discipline: "fire_protection" } })),
  ]);
}

/** The same riser as one stored piece, as an import or an end edit can leave it. */
function onePiece(m: ModelState): ModelState {
  const first = m.elements["sp-s1"];
  if (first?.kind !== "run_segment") throw new Error("no riser");
  const elements = Object.fromEntries(Object.entries(m.elements).filter(([id]) => !id.startsWith("sp-")));
  return { ...m, elements: { ...elements, [first.id]: { ...first, end: { ...first.end, z: 10_000 }, links: {} } }, connections: [] };
}

const drawn = (m: ModelState, level: string): string[] => (explainPlanVisibility(m, `v-${level}`)?.elements ?? []).filter((e) => e.kind === "run_segment" && e.drawn).map((e) => e.id);

describe("a riser on the floors it passes (#600)", () => {
  it("draws the one-piece riser once on L05, every floor above and the roof, and not below", () => {
    const m = onePiece(model());
    expect(LEVELS.map((level) => drawn(m, level))).toEqual([[], ["sp-s1"], ["sp-s1"], ["sp-s1"], ["sp-s1"]]);
  });

  it("leaves a riser cut at each floor as it was: one piece on each plan", () => {
    const m = model();
    expect(LEVELS.map((level) => drawn(m, level))).toEqual([[], ["sp-s1"], ["sp-s2"], ["sp-s3"], ["sp-s3"]]);
  });

  it("finds a clash with the riser from a check of the floor it happens on", () => {
    const m = apply(onePiece(model()), [{ type: "route_run", idPrefix: "duct", levelId: "L07", domain: "duct", size: { shape: "round", diameter: 300 }, system: { id: "ea", kind: "exhaust_air" }, insulation: null, elevationMm: 1500, points: [{ x: -2000, y: 0 }, { x: 2000, y: 0 }] }]);
    const hits = (level?: string) => evaluateClashes(m, { types: ["hard"], maxFindings: 50, ...(level ? { level } : {}) }).filter((f) => f.elementIds.includes("sp-s1") && f.elementIds.includes("duct-s1")).length;
    expect({ all: hits(), L07: hits("L07"), L04: hits("L04") }).toEqual({ all: 1, L07: 1, L04: 0 });
  });

  it("moves no pipe and changes no connection", () => {
    const m = onePiece(model());
    const before = JSON.stringify(m);
    for (const level of LEVELS) drawn(m, level);
    expect(JSON.stringify(m)).toBe(before);
  });

  it("stops drawing it upstairs once it is shortened", () => {
    const m = onePiece(model());
    const short = m.elements["sp-s1"];
    if (short?.kind !== "run_segment") throw new Error("no riser");
    const edited: ModelState = { ...m, elements: { ...m.elements, [short.id]: { ...short, end: { ...short.end, z: 2000 } } } };
    expect(drawn(edited, "L07")).toEqual([]);
    expect(drawn(m, "L07")).toEqual(["sp-s1"]);
  });

  it("draws the same floors after the model is saved and opened again", () => {
    const opened = JSON.parse(JSON.stringify(onePiece(model()))) as ModelState;
    expect(LEVELS.map((level) => drawn(opened, level))).toEqual([[], ["sp-s1"], ["sp-s1"], ["sp-s1"], ["sp-s1"]]);
  });

  it("leaves the upper floors when the riser is deleted and returns to them on undo", () => {
    const history: Changeset[] = [];
    let head = onePiece(model());
    const commit = (command: Command) => {
      const d = planCommit(head, [], { idempotencyKey: `k${history.length}`, baseRevision: head.revision, actor: { id: "avery", name: "Avery", kind: "human" }, command }, () => "2027-01-01T00:00:00.000Z", history);
      if (!d.ok) throw new Error(d.error.message);
      head = d.model;
      history.push(d.changeset);
      return d.changeset;
    };
    const deleted = commit({ type: "delete_elements", ids: ["sp-s1"], policy: "disconnect" });
    expect(drawn(head, "L07")).toEqual([]);
    commit({ type: "undo", revision: deleted.revision });
    expect(LEVELS.map((level) => drawn(head, level))).toEqual([[], ["sp-s1"], ["sp-s1"], ["sp-s1"], ["sp-s1"]]);
  });
});
