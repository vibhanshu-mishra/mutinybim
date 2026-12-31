/**
 * @jest-environment node
 *
 * Existing runs put on another system, so a branch drawn on its own system can
 * join a trunk (#276). Same service only, whole joined runs, nothing half done.
 */
import { collectJoinedRun, insertPartOnRun, type Command, type MepSystem, type PartTypeDefinition } from "../src";
import { COPPER, CW, FT, K15Model, PVC, SAN } from "./k15-fixtures";

const CW2 = { id: "sys-cw-b", kind: "domestic_cold_water" as const, name: "Cold water branch" };
const SAN2 = { id: "sys-san-b", kind: "sanitary" as const, name: "Sanitary branch" };
const HW = { id: "sys-hw", kind: "domestic_hot_water" as const, name: "Domestic Hot Water" };
type Route = Extract<Command, { type: "route_run" }>;

const route = (over: Partial<Route> & Pick<Route, "idPrefix" | "points" | "system">): Route => ({ type: "route_run", levelId: "lvl-1", domain: "pipe", size: COPPER(1), elevationMm: 9 * FT, ...over });

/** A cold water main, and a branch on its own system: 8 ft west, an elbow, 8 ft south to an open end 6 ft from the main. */
function water(): K15Model {
  const m = new K15Model();
  m.ok(route({ idPrefix: "main", size: COPPER(2), system: CW, points: [{ x: 0, y: 0 }, { x: 24 * FT, y: 0 }] }));
  m.ok(route({ idPrefix: "br", system: CW2, points: [{ x: 20 * FT, y: 14 * FT }, { x: 12 * FT, y: 14 * FT }, { x: 12 * FT, y: 6 * FT }] }));
  return m;
}
const move = (ids: string[], systemId: string, connected?: boolean): Command => ({ type: "set_run_system", ids, systemId, ...(connected === undefined ? {} : { connected }) });
const join = (elementId: string): Command => ({ type: "connect_into", idPrefix: "tie", from: [{ elementId, port: "end" }], into: "main-s1" });
const system = (m: K15Model, id: string) => m.el(id) as MepSystem;

describe("a cold water branch", () => {
  it("is refused at the trunk until its system changes, and joins once it has", () => {
    const m = water();
    expect(m.refused(join("br-s2"))).toContain("put the run on Domestic Cold Water first");
    const before = m.segs("br-").map((s) => [s.id, s.start, s.end, s.size, s.links]);
    const cs = m.ok(move(["br-s1"], CW.id, true));
    expect(m.segs("br-").map((s) => [s.id, s.start, s.end, s.size, s.links])).toEqual(before);
    expect([...m.segs("br-"), ...m.fits("br-")].map((e) => e.systemId)).toEqual([CW.id, CW.id, CW.id]);
    expect(cs.revision).toBe(m.head.revision);
    m.ok(join("br-s2"));
    expect(m.takeoffsOn("main-s1")).toHaveLength(1);
    expect(m.seg("br-s2").links.end).toBeDefined();
  });

  it("changes nothing else about a piece, its fittings or its insulation", () => {
    const m = water();
    m.ok(route({ idPrefix: "ins", system: CW2, insulation: { kind: "wrap", thicknessMm: 25 }, from: { kind: "run_end", elementId: "br-s2", port: "end" }, points: [{ x: 12 * FT, y: 3 * FT }] }));
    // Everything a piece stores, less its system and the version stamps every edit moves on.
    const stored = () => [...m.segs(), ...m.fits()].filter((e) => !e.id.startsWith("main")).map(({ systemId: _s, version: _v, authoredRev: _a, ...rest }) => rest);
    const before = stored();
    m.ok(move(["br-s1"], CW.id, true));
    expect(stored()).toEqual(before);
    m.ok(move(["br-s1"], CW2.id, true));
    expect(stored()).toEqual(before);
    expect(system(m, CW2.id).entryId).toBeDefined();
  });

  it("asks for the whole joined run: naming part of it is refused, naming all of it works", () => {
    const m = water();
    expect(m.refused(move(["br-s1"], CW.id))).toMatch(/and 1 more are joined to what you named/);
    const all = [...m.segs("br-"), ...m.fits("br-")].map((e) => e.id);
    expect(collectJoinedRun(m.head.elements, ["br-s1"]).sort()).toEqual([...all].sort());
    m.ok(move(all, CW.id));
    expect(m.seg("br-s2").systemId).toBe(CW.id);
  });

  it("takes branches and what they feed along, and leaves the old system usable", () => {
    const m = water();
    m.ok(route({ idPrefix: "sub", size: COPPER(0.75), system: CW2, from: { kind: "run_branch", segmentId: "br-s1" }, points: [{ x: 16 * FT, y: 14 * FT }, { x: 16 * FT, y: 18 * FT }] }));
    m.ok(route({ idPrefix: "other", system: CW2, points: [{ x: 0, y: 30 * FT }, { x: 10 * FT, y: 30 * FT }] }));
    expect(system(m, CW2.id).entryId).toBe("br-s1");
    m.ok(move(["sub-s1"], CW.id, true));
    expect([...m.segs("br-"), ...m.segs("sub-"), ...m.fits()].every((e) => e.systemId === CW.id)).toBe(true);
    expect(m.seg("other-s1").systemId).toBe(CW2.id);
    expect(system(m, CW2.id).entryId).toBe("other-s1");
  });

  it("goes through a valve in the line, which stays joined", () => {
    const m = water();
    const end = (id: string, x: number) => ({ id, label: id, domain: "pipe", systemKind: "domestic_cold_water", position: [x, 0, 0], direction: [Math.sign(x), 0, 0], shape: "round", diameter: 25.4 });
    const valve = { typeParams: [], typeValues: {}, instanceParams: [], tagFields: ["mark"], source: { kind: "builtin", libraryVersion: "test" }, familyName: "Valve", typeName: "1 in", category: "pipe_accessory", symbol: [{ kind: "line", from: [-50, 0], to: [50, 0] }], geometry: [{ kind: "box", center: [0, 0, 0], size: [100, 60, 60] }], connectors: [end("a", -50), end("b", 50)] } as unknown as PartTypeDefinition;
    const commands = insertPartOnRun(m.head, { runId: m.seg("br-s1").id, atMm: 3 * FT, partDefinitionId: "type-valve", partType: valve });
    if ("refused" in commands) throw new Error(commands.refused);
    for (const c of commands) m.ok(c);
    const pieces = () => Object.values(m.head.elements).flatMap((e) => (e.kind === "run_segment" && !e.id.startsWith("main") ? [e] : []));
    expect(pieces()).toHaveLength(3);
    const links = pieces().map((e) => e.links);
    m.ok(move(["br-s2"], CW.id, true));
    expect(pieces().map((e) => e.systemId)).toEqual([CW.id, CW.id, CW.id]);
    expect(pieces().map((e) => e.links)).toEqual(links);
  });

  it("does the same for ducts, and not from supply to return", () => {
    const m = new K15Model();
    const duct = (idPrefix: string, id: string, kind: "supply_air" | "return_air", y: number) => m.ok(route({ idPrefix, domain: "duct", size: { shape: "rect", width: 300, height: 200 }, system: { id, kind, name: id }, points: [{ x: 0, y: y * FT }, { x: 10 * FT, y: y * FT }] }));
    duct("sa", "SA-1", "supply_air", 0);
    duct("sb", "SA-2", "supply_air", 10);
    duct("ra", "RA-1", "return_air", 20);
    m.ok(move(["sb-s1"], "SA-1"));
    expect(m.seg("sb-s1").systemId).toBe("SA-1");
    expect(m.refused(move(["sa-s1"], "RA-1"))).toMatch(/can't take this run/);
  });

  it("keeps an emptied system, without an entry piece that has gone", () => {
    const m = water();
    m.ok(move(["br-s1"], CW.id, true));
    expect(system(m, CW2.id).entryId).toBeUndefined();
    // Still a system a new run can be drawn on.
    m.ok(route({ idPrefix: "again", system: CW2, points: [{ x: 0, y: 40 * FT }, { x: 10 * FT, y: 40 * FT }] }));
  });
});

describe("what is refused, with nothing changed", () => {
  it("a system that carries something else", () => {
    const m = water();
    m.ok(route({ idPrefix: "hot", system: HW, points: [{ x: 0, y: 40 * FT }, { x: 10 * FT, y: 40 * FT }] }));
    expect(m.refused(move(["br-s1"], HW.id, true))).toMatch(/can't take this run/);
  });

  it("one incompatible run refuses the compatible ones named with it", () => {
    const m = water();
    m.ok(route({ idPrefix: "hot", system: HW, points: [{ x: 0, y: 40 * FT }, { x: 10 * FT, y: 40 * FT }] }));
    expect(m.refused(move(["br-s1", "hot-s1"], CW.id, true))).toContain("Domestic Hot Water");
    expect(m.seg("br-s1").systemId).toBe(CW2.id);
  });

  it("equipment, a missing system, and a run already there", () => {
    const m = water();
    expect(m.refused(move(["lvl-1"], CW.id))).toContain("isn't a run piece");
    m.refused(move(["br-s1"], "sys-none", true));
    expect(m.refused(move(["main-s1"], CW.id))).toContain("already on Domestic Cold Water");
  });
});

describe("a drain", () => {
  const drains = (slopeInPerFt: number) => {
    const m = new K15Model();
    const pitch = { size: PVC(4), slopeInPerFt } as const;
    m.ok(route({ idPrefix: "main", ...pitch, slopeInPerFt: 0.25, elevationMm: -2 * FT, system: SAN, points: [{ x: 0, y: 0 }, { x: 24 * FT, y: 0 }] }));
    m.ok(route({ idPrefix: "br", ...pitch, elevationMm: -0.25 * FT, system: SAN2, points: [{ x: 12 * FT, y: 14 * FT }, { x: 12 * FT, y: 6 * FT }] }));
    return m;
  };

  it("keeps its fall and joins the building drain", () => {
    const m = drains(0.25);
    const { start, end } = m.seg("br-s1");
    m.ok(move(["br-s1"], SAN.id));
    expect(m.seg("br-s1")).toMatchObject({ systemId: SAN.id, start, end });
    m.ok(join("br-s1"));
    expect(m.takeoffsOn("main-s1")).toHaveLength(1);
  });

  it("is refused by a system whose slope table asks for more than it falls", () => {
    const m = drains(0.125);
    m.ok({ type: "set_system_design", systemId: SAN.id, design: { pipe: { slopes: [{ maxNominalIn: 48, inPerFt: 0.25 }] } } } as Command);
    expect(m.refused(move(["br-s1"], SAN.id))).toMatch(/needs at least 0\.25 in\. per ft/);
    expect(m.seg("br-s1").systemId).toBe(SAN2.id);
  });
});
