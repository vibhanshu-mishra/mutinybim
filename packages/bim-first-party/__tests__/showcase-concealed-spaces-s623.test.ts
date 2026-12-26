/**
 * @jest-environment node
 *
 * Showcase S-623: a soffit, a stair's stringers, a chimney and a chase the model doesn't draw, stated and measured
 * against the framing (IRC 2021 R302.11, R1003.18, R1003.19).
 */
import { withModelStatePacks } from "@permitzip/bim-kernel/packs";
import { commandSchema, executeCommand, playCopy, sheetProof, withUpgradePolicy, type Command, type ModelState } from "@permitzip/bim-kernel";
import { DEFAULT_LINT_CONFIG, LintEngine } from "@permitzip/bim-lint";
import { fireBlockingOf } from "@permitzip/bim-pack-structural";
import { createShowcaseDemoModel } from "../src/seed/showcase";
import { CONCEALED_SPACES_IDS as ids, CONCEALED_SPACES_SHEET, concealedSpacesValues } from "../src/seed/showcase-concealed-spaces";

const model = createShowcaseDemoModel("showcase-s623");
const run = (m: ModelState, ...cmds: Command[]): ModelState => withUpgradePolicy(() => true, () => cmds.reduce((acc, c) => {
  const r = executeCommand(acc, commandSchema.parse(c));
  if (!r.ok) throw new Error(r.error.message);
  return r.model;
}, m));
const read = (m: ModelState) => withModelStatePacks(m, () => fireBlockingOf(m.elements, m.elements[ids.fireBlocking]!)!);
const lint = (m: ModelState) => withModelStatePacks(m, () => { const e = new LintEngine(); e.build(m, []); return e.check({ config: DEFAULT_LINT_CONFIG }); }).filter((f) => f.elementIds.includes(ids.fireBlocking));

describe("Showcase S-623: concealed spaces", () => {
  it("closes every space it states, each with its own kind of closure", () => {
    const r = read(model);
    expect(r.findings.filter((f) => f.severity !== "info").map((f) => f.message)).toEqual([]);
    expect(r.places.filter((p) => p.status === "blocked").map((p) => [p.kind, p.closure, p.spaces]).sort()).toEqual([["chase", "fireblocking", 1], ["chimney", "noncombustible", 1], ["soffit", "fireblocking", 8], ["stairs", "fireblocking", 4]]);
    // 28 in. square opening less a 24 in. square chimney: 208 sq in.
    expect(r.chimneyRings.map((c) => Math.round(c.areaMm2 / 645.16))).toEqual([208]);
    expect(lint(model)).toEqual([]);
  });
  it("draws the chimney 2 in. larger, and the model check reports the framing inside its clearance", () => {
    const big = run(model, { type: "set_element_values", elementIds: [ids.fireBlocking], values: concealedSpacesValues(26) } as Command);
    expect(read(big).findings.filter((f) => f.severity !== "info").map((f) => f.code)).toEqual(["chimney-clearance"]);
    expect(lint(big).map((f) => [f.rule, f.severity])).toEqual([["struct.fire_blocking_review", "warning"]]);
  });
  it("prints clean on its sheet, and a guest's copy holds no statement", () => {
    expect(sheetProof(model, CONCEALED_SPACES_SHEET, { projectName: "Showcase" }).findings.map((f) => f.message)).toEqual([]);
    expect(JSON.stringify(playCopy(model).model)).not.toMatch(/26 gauge sheet steel/);
  });
});
