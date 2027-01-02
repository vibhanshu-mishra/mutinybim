/**
 * @jest-environment node
 *
 * A move up or down is `dzMm` beside a flat `delta`. A `z` inside `delta` used to vanish: the move was accepted and nothing rose.
 */
import { commandIssueMessage, commandSchema } from "../src";
import { element, twoLevels } from "./a13a-fixtures";

const why = (command: unknown): string => {
  const r = commandSchema.safeParse(command);
  return r.success ? "accepted" : commandIssueMessage(r.error, command);
};
const flat = { x: 0, y: 0 };
const up = { x: 0, y: 0, z: 100 };

/** A duct on two hangers, one declared as its support and one not. */
function hung() {
  const m = twoLevels("hung");
  m.ok({ type: "save_part_types", types: [{ typeId: "t.hanger", definition: { familyName: "Hanger", typeName: "Plain", category: "generic", typeParams: [], typeValues: {}, instanceParams: [], connectors: [], geometry: [{ kind: "box", center: [0, 0, 300], size: [50, 50, 600] }], symbol: [{ kind: "rect", center: [0, 0], size: [50, 50] }], tagFields: ["mark"], source: { kind: "builtin", libraryVersion: "test" } } }] });
  m.ok({ type: "route_run", idPrefix: "sa", levelId: "L1", domain: "duct", size: { shape: "rect", width: 300, height: 200 }, system: { id: "s", kind: "supply_air", name: "SA" }, elevationMm: 2700, insulation: null, points: [{ x: 0, y: 0 }, { x: 6000, y: 0 }] });
  for (const [partId, x] of [["declared", 1500], ["loose", 4500]] as const) m.ok({ type: "place_part", partId, typeId: "t.hanger", levelId: "L1", position: { x, y: 0 }, offsetMm: 2700 });
  m.ok({ type: "set_run_support", partId: "declared", segmentId: "sa-s1" });
  return m;
}
type Log = ReturnType<typeof hung>;
const height = (m: Log, id: string): number => {
  const el = element(m.head, id);
  return el.kind === "part" ? el.offsetMm : el.kind === "run_segment" ? el.start.z : NaN;
};

describe("a height inside a flat move", () => {
  it.each([
    ["move_elements", { type: "move_elements", ids: ["a"], delta: up }, /delta\.z: this move is in plan only.*dzMm.*beside delta/],
    ["copy_elements", { type: "copy_elements", ids: ["a"], newIds: ["b"], delta: up }, /delta\.z: .*move_elements and dzMm/],
    ["move_wall", { type: "move_wall", wallId: "a", delta: up }, /delta\.z: .*base offset/],
    ["a step of a batch", { type: "batch_edits", commands: [{ type: "move_elements", ids: ["a"], delta: up }] }, /commands\.0\.delta\.z: .*dzMm/],
  ])("%s says where the height goes instead of dropping it", (_name, command, message) => {
    expect(why(command)).toMatch(message);
  });

  it("still takes a z of 0, which asks for nothing, and still names an unknown field", () => {
    expect(why({ type: "move_elements", ids: ["a"], delta: { x: 1, y: 2, z: 0 }, dzMm: 5 })).toBe("accepted");
    expect(why({ type: "move_elements", ids: ["a"], delta: flat, dz: 5 })).toMatch(/doesn't take dz.*dzMm \(mm\)/);
  });

  it.each([250, -250])("moves a hanger on its own by dzMm %i, linked to a run or not, and undoes it", (dzMm) => {
    const m = hung();
    for (const id of ["declared", "loose"]) {
      m.ok({ type: "move_elements", ids: [id], delta: flat, dzMm });
      expect(height(m, id)).toBe(2700 + dzMm);
      expect(height(m, "sa-s1")).toBe(2700);
      m.ok({ type: "undo", revision: m.head.revision });
      expect(height(m, id)).toBe(2700);
    }
  });

  it("moves a run and both hangers once when all are named, and leaves the model alone when the height is in the wrong place", () => {
    const m = hung();
    expect(m.refused({ type: "move_elements", ids: ["sa-s1", "declared", "loose"], delta: up })).toMatch(/dzMm/);
    expect([height(m, "sa-s1"), height(m, "declared"), height(m, "loose")]).toEqual([2700, 2700, 2700]);
    m.ok({ type: "move_elements", ids: ["sa-s1", "declared", "loose"], delta: flat, dzMm: 250 });
    expect([height(m, "sa-s1"), height(m, "declared"), height(m, "loose")]).toEqual([2950, 2950, 2950]);
  });
});
