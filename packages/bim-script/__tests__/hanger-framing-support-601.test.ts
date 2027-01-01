/**
 * @jest-environment node
 *
 * #601: a hanger under a framed wood roof was refused as having nothing above
 * it, though the rafters are modeled. The roof is the gable of
 * roof-framing-model.test.ts: 2x8 rafters at 16 in., 6/12.
 */
import { installFirstPartyAddOns } from "@permitzip/bim-first-party";
import { DEFAULT_SETTINGS, ELEMENTS_CORE_FEATURE, ELEMENTS_CREATE_FEATURE, executeCommand, GEOMETRY_SOLID_PROGRAM_2_FEATURE, KINDS_ADDON_OWNED_FEATURE, PARTS_PACK_VALUES_FEATURE, supportAnchorPoints, withUpgradePolicy, type Command, type ModelState, type PartTypeDefinition, type Revision } from "@permitzip/bim-kernel";
import { building, defineScript, routes, runScript, sliceModel, structural, units, type ScriptContext } from "@permitzip/bim-script";
import { serverProtocol } from "@permitzip/bim-sync";
import { cfsDeckOf, roofFramingOf } from "@permitzip/bim-pack-structural";
import { roof as steelRoof } from "../../bim-pack-structural/__tests__/fixtures/steel-deck";

installFirstPartyAddOns();
const FEATURES: string[] = [ELEMENTS_CREATE_FEATURE, ELEMENTS_CORE_FEATURE, GEOMETRY_SOLID_PROGRAM_2_FEATURE, PARTS_PACK_VALUES_FEATURE, KINDS_ADDON_OWNED_FEATURE, "kinds:addon_shapes", "parts:unit_codes", "parts:long_text_values"];
const { ft, in: inch } = units;
const IN = 25.4;

const apply = (model: ModelState, cmds: readonly Command[]): ModelState => withUpgradePolicy(() => true, () => cmds.reduce<ModelState>((m, cmd) => {
  const res = executeCommand(m, cmd);
  if (!res.ok) throw new Error(`${cmd.type}: ${res.error.message}`);
  return { ...res.model, revision: (m.revision + 1) as Revision };
}, model));

/** A plan point turned about the origin, in inches. */
const turn = (deg: number, x: number, y: number) => {
  const a = (deg * Math.PI) / 180;
  return { x: inch(x * Math.cos(a) - y * Math.sin(a)), y: inch(x * Math.sin(a) + y * Math.cos(a)) };
};

async function gable(framed: boolean, deg = 0): Promise<ModelState> {
  const empty: ModelState = { modelId: "m601", revision: 0 as Revision, elements: {}, connections: [], settings: DEFAULT_SETTINGS };
  const script = defineScript({ kind: "layout", parameters: {}, reads: { all: true }, run: (ctx: ScriptContext) => {
    const dv = 7.25 * Math.sqrt(1.25), base = 96 + dv - 2 - 6;
    building.level(ctx, { id: "L1", name: "Level 1", elevation: ft(0) });
    building.wall(ctx, { id: "wS", level: "L1", from: turn(deg, 0, 2.75), to: turn(deg, 360, 2.75), thickness: inch(5.5), height: inch(96) });
    building.wall(ctx, { id: "wN", level: "L1", from: turn(deg, 0, 285.25), to: turn(deg, 360, 285.25), thickness: inch(5.5), height: inch(96) });
    building.roof(ctx, { id: "RF", level: "L1", points: [turn(deg, 0, -12), turn(deg, 360, -12), turn(deg, 360, 300), turn(deg, 0, 300)], form: "gable", slopeDirectionDeg: 90 + deg, slopeRise: 0.5, thickness: inch(1), baseOffset: inch(base) });
    if (framed) structural.frameRoof(ctx, { roof: "RF", rafterSize: "2x8", spacing: inch(16), supports: ["wS-1", "wN-1"], id: "RFF", ridge: { kind: "beam", size: "3-2x12", posts: [inch(2.75), ft(15), inch(357.25)], postSize: "6x6", postBase: ft(0) } });
  } });
  const output = await withUpgradePolicy(() => true, () => runScript(script, { slice: sliceModel(empty, script.manifest.reads, [], FEATURES), values: {}, scriptHash: "sha256:m601" }));
  if (output.kind !== "edits") throw new Error(JSON.stringify(output));
  return apply(empty, output.batches);
}

const HANGER: PartTypeDefinition = {
  familyName: "Rod", typeName: "one rod", category: "pipe_accessory", typeParams: [], typeValues: {}, instanceParams: [], connectors: [],
  geometry: [{ kind: "cylinder", axis: "z", center: [0, 0, 150], radius: 5, height: 300 }],
  symbol: [{ kind: "rect", center: [0, 0], size: [50, 50] }], tagFields: ["mark"], source: { kind: "builtin", libraryVersion: "test" },
};
const hung = (m: ModelState, x: number, y: number) => {
  const placed = apply(m, [{ type: "place_part", partId: "h", typeId: "t:h@1", partType: HANGER, levelId: "L1", position: { x, y }, offsetMm: 1000, mark: "H1" }]);
  return supportAnchorPoints(placed, { supportIds: ["h"] });
};

describe("hanger support under a framed wood roof (#601)", () => {
  it("hangs the rod under the rafter it is beneath, on the sloped underside", async () => {
    const m = await gable(true);
    const rafters = roofFramingOf(m.elements, m.elements.RFF!)!.members.filter((x) => x.role === "rafter");
    const rafter = rafters[2]!;
    const y = rafter.a.y + (rafter.b.y - rafter.a.y) / 2;
    const { points, unhosted } = hung(m, rafter.a.x, y);
    expect(unhosted).toEqual([]);
    expect(points[0]).toMatchObject({ hostSlabId: "RF", framing: { setId: "RFF", memberId: rafter.id }, flags: ["on_framing"] });
    const top = rafter.top.z + rafter.top.rise.x * (rafter.a.x - rafter.top.at.x) + rafter.top.rise.y * (y - rafter.top.at.y);
    expect(points[0]!.at.z).toBeCloseTo(top - rafter.dropMm, 0);
  });

  it("follows a roof turned 30 degrees in plan", async () => {
    const m = await gable(true, 30);
    const rafter = roofFramingOf(m.elements, m.elements.RFF!)!.members.filter((x) => x.role === "rafter")[4]!;
    const mid = { x: (rafter.a.x + rafter.b.x) / 2, y: (rafter.a.y + rafter.b.y) / 2 };
    expect(Math.abs(rafter.a.x - rafter.b.x)).toBeGreaterThan(500);
    const { points, unhosted } = hung(m, mid.x, mid.y);
    expect(unhosted).toEqual([]);
    expect(points[0]).toMatchObject({ framing: { memberId: rafter.id }, flags: ["on_framing"] });
  });

  it("still refuses between two rafters, and where no framing is modeled", async () => {
    const framed = await gable(true);
    const xs = roofFramingOf(framed.elements, framed.elements.RFF!)!.members.filter((x) => x.role === "rafter").map((r) => r.a.x).sort((a, b) => a - b);
    const between = (xs[3]! + xs.find((x) => x > xs[3]! + 5 * IN)!) / 2;
    expect(hung(framed, between, 2000).points).toEqual([]);
    expect(hung(await gable(false), xs[3]!, 2000).unhosted[0]?.reason).toBe("No slab or deck above this point.");
  });

  it("hangs the rod under a cold-formed steel rafter", async () => {
    const m = await steelRoof();
    const rafter = cfsDeckOf(m.elements, m.elements.SR!)!.members.filter((x) => x.role === "rafter")[3]!;
    const y = (rafter.a.y + rafter.b.y) / 2;
    const { points, unhosted } = hung(m, rafter.a.x, y);
    expect(unhosted).toEqual([]);
    expect(points[0]).toMatchObject({ framing: { setId: "SR", memberId: rafter.id }, flags: ["on_framing"] });
  });

  it("hangs under the rafter, not from bare metal deck above it", async () => {
    const m = await gable(true);
    const rafter = roofFramingOf(m.elements, m.elements.RFF!)!.members.filter((x) => x.role === "rafter")[2]!;
    const decked = apply(m, [{ type: "create_element", elementId: "deck", kind: "slab", levelId: "L1", classId: "struct.metal_deck", baseOffsetMm: 6000,
      placement: { kind: "area", outline: [{ x: 0, y: -305 }, { x: 9144, y: -305 }, { x: 9144, y: 7620 }, { x: 0, y: 7620 }] }, size: { thicknessMm: 38 } }]);
    const { points } = hung(decked, rafter.a.x, (rafter.a.y + rafter.b.y) / 2);
    expect(points[0]).toMatchObject({ hostSlabId: "deck", beamId: null, framing: { memberId: rafter.id }, flags: ["on_framing"] });
  });

  it("centers a hanger that catches a rafter off its centerline", async () => {
    const m = await gable(true);
    const xs = roofFramingOf(m.elements, m.elements.RFF!)!.members.filter((x) => x.role === "rafter").map((r) => r.a.x).sort((a, b) => a - b);
    const x = xs[6]!, start = 500;
    const script = defineScript({ kind: "route", parameters: {}, reads: { all: true }, run: (ctx: ScriptContext) => {
      const segment = routes.along(ctx, { level: "L1", domain: "pipe", size: routes.pipe(inch(2), "copper"), system: { id: "cw", kind: "domestic_cold_water", name: "CW" }, height: inch(60), points: [{ x: units.mm(start), y: units.mm(2000) }, { x: units.mm(8000), y: units.mm(2000) }] }).segment(1);
      routes.placeHanger(ctx, { segment, at: units.mm(x - start + 15), rods: "to_structure", id: "h" });
    } });
    const output = await withUpgradePolicy(() => true, () => runScript(script, { slice: sliceModel(m, script.manifest.reads, [], serverProtocol().features), values: {}, scriptHash: "sha256:m601b" }));
    if (output.kind !== "edits") throw new Error(JSON.stringify(output));
    const points = supportAnchorPoints(apply(m, output.batches), { supportIds: ["h"] }).points;
    expect(points.length).toBeGreaterThan(0);
    for (const point of points) expect(Math.abs(point.at.x - x)).toBeLessThanOrEqual(2);
  });
});
