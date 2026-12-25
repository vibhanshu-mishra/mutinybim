/**
 * @jest-environment node
 *
 * SDPWS 2021 wood structural panel shear walls and diaphragms, by hand. Nominal unit shears here are the figures of
 * AWC's published worked example or plain test numbers; no table of the standard is held in the code.
 */
import { aspectFactor, designFactor, diaphragmCapacity, diaphragmConditions, diaphragmDeflection, lineShares, unblockedFactor, wallCapacity, wallConditions, wallDeflection, type SdpwsDiaphragm, type SdpwsWall } from "../src/lateral";

const src = "test: SDPWS-2021 Table 4.3A";
const wall = (o: Partial<SdpwsWall> = {}): SdpwsWall => ({
  panel: "wood structural panel sheathing", thicknessIn: 15 / 32, nail: { size: "8d common", edgeIn: 3, fieldIn: 12 }, blocked: true, studSpacingIn: 16, edgeFramingIn: 3,
  g: { value: 0.42, source: "NDS Table 12.3.3A, SPF" }, nominal: { plf: 1370, source: src }, ...o,
});
const deck = (o: Partial<SdpwsDiaphragm> = {}): SdpwsDiaphragm => ({
  panel: "wood structural panel sheathing", thicknessIn: 15 / 32, nail: { size: "8d common", edgeIn: 6, fieldIn: 12 }, blocked: false, framingSpacingIn: 24,
  g: { value: 0.5, source: "NDS Table 12.3.3A, DF-L" }, nominal: { x: { plf: 670, ga: 6, source: "test: Table 4.2C" } }, ...o,
});
const cap = (w: SdpwsWall, at: Partial<Parameters<typeof wallCapacity>[1]> = {}) => {
  const c = wallCapacity(w, { basis: "asd", kind: "wind", aspect: 1, sharesLine: false, ...at });
  if (!c.ok) throw new Error(c.why);
  return c.plf;
};

describe("shear wall capacity", () => {
  it("reproduces the published multiple-shear-wall example: 1370 plf, SPF, wind, ASD = 630 plf", () => {
    // WoodWorks, Calculating the Capacity of Multiple Shear Walls in a Line: 1370 x 0.92 / 2.0 = 630.2.
    expect(cap(wall())).toBeCloseTo(630.2, 1);
  });
  it("wind and seismic, ASD and LRFD, each its own factor (4.1.4)", () => {
    const w = wall({ g: { value: 0.5, source: "test G" }, nominal: { plf: 1000, source: src } });
    expect(cap(w)).toBeCloseTo(500, 9);
    expect(cap(w, { kind: "seismic" })).toBeCloseTo(1000 / 2.8, 9);
    expect(cap(w, { basis: "strength" })).toBeCloseTo(800, 9);
    expect(cap(w, { basis: "strength", kind: "seismic" })).toBeCloseTo(500, 9);
    expect(designFactor("asd", "seismic").value).not.toBeCloseTo(designFactor("asd", "wind").value, 2);
  });
  it("denser framing never raises the table value", () => {
    expect(cap(wall({ g: { value: 0.55, source: "test G" } }))).toBeCloseTo(685, 9);
  });
  it("aspect ratio: none to 2:1, 1.25 - 0.125 h/b alone, 2b/h in a line, refused past 3.5:1", () => {
    expect(aspectFactor(2, false)).toBeNull();
    expect(aspectFactor(3.5, false)?.value).toBeCloseTo(0.8125, 9);
    expect(aspectFactor(2.5, true)?.value).toBeCloseTo(0.8, 9);
    expect(wallCapacity(wall(), { basis: "asd", kind: "wind", aspect: 3.51, sharesLine: false })).toMatchObject({ ok: false, why: expect.stringContaining("Table 4.3.3") });
  });
  it("10d nails need the hold-down's face; inside costs 8%", () => {
    const w = wall({ nail: { size: "10d common", edgeIn: 4, fieldIn: 12 }, g: { value: 0.5, source: "test G" } });
    expect(wallCapacity(w, { basis: "asd", kind: "wind", aspect: 1, sharesLine: false })).toMatchObject({ ok: false, why: expect.stringContaining("holdDownFace") });
    expect(cap({ ...w, holdDownFace: "inside" })).toBeCloseTo((1370 * 0.92) / 2, 6);
    expect(cap({ ...w, holdDownFace: "outside" })).toBeCloseTo(685, 6);
  });
  it("unblocked: the factor by the next greater stud spacing, none past 24 in, and 2:1 at most", () => {
    expect(unblockedFactor(12, 6)?.value).toBe(1);
    expect(unblockedFactor(16, 12)?.value).toBe(0.6);
    expect(unblockedFactor(19.2, 6)?.value).toBe(0.6);
    expect(unblockedFactor(24, 12)?.value).toBe(0.4);
    expect(unblockedFactor(25, 6)).toBeNull();
    expect(wallCapacity(wall({ blocked: false }), { basis: "asd", kind: "wind", aspect: 2.1, sharesLine: false }).ok).toBe(false);
  });
  it("a line shares its force by capacity, the narrow wall reduced by 2b/h", () => {
    const seg = (id: string, ft: number) => ({ id, typeId: "SW", counted: true, lengthMm: ft * 304.8, aspect: 10 / ft }) as never;
    const line = { segments: [seg("a", 4), seg("b", 9)], countedLengthMm: 13 * 304.8 };
    const by = lineShares(line, () => ({ sdpws: wall() }), true);
    // 0.8 x 4 = 3.2 against 9: 3.2 / 12.2 of the 6,325 lb line force is 1,659 lb.
    expect((by.get("a") ?? 0) * 6325).toBeCloseTo(1659.0, 0);
    // Without the SDPWS record it falls back to length.
    expect(lineShares(line, () => ({ sdpws: wall() }), false).get("a")).toBeCloseTo(4 / 13, 9);
  });
});

describe("conditions of the assembly (4.3.5.3, 4.3.7.1, 4.2.8.1)", () => {
  const codes = (w: SdpwsWall, at: Partial<Parameters<typeof wallConditions>[1]> = {}) => wallConditions(w, { heightFt: 9, seismic: false, sdc: null, ...at }).map((c) => `${c.severity}:${c.code}`);
  it("a complying wall has none", () => expect(codes(wall())).toEqual([]));
  it("nailing, studs and framing over the limits", () => {
    expect(codes(wall({ nail: { size: "8d common", edgeIn: 8, fieldIn: 12 } }))).toEqual(["error:edge-nailing"]);
    // 7/16 on studs at 24: 6 in along intermediate studs; thicker, or studs closer, 12.
    expect(codes(wall({ thicknessIn: 7 / 16, studSpacingIn: 24 }))).toEqual(["error:field-nailing"]);
    expect(codes(wall({ thicknessIn: 15 / 32, studSpacingIn: 24 }))).toEqual([]);
    expect(codes(wall({ edgeFramingIn: 2, nail: { size: "10d common", edgeIn: 3, fieldIn: 12 } }))).toEqual(["error:edge-framing"]);
    expect(codes(wall({ edgeFramingIn: 2, nail: { size: "8d common", edgeIn: 2, fieldIn: 12 } }))).toEqual(["error:edge-framing"]);
  });
  it("over 980 plf in seismic: the design category decides, and unstated is said", () => {
    const w = wall({ edgeFramingIn: 2 });
    expect(codes(w, { seismic: true, sdc: "D2" })).toEqual(["error:edge-framing"]);
    expect(codes(w, { seismic: true, sdc: "C" })).toEqual([]);
    expect(codes(w, { seismic: true })).toEqual(["warning:sdc-unstated"]);
  });
  it("unblocked: 6 in edge nailing and 16 ft high at most", () => {
    expect(codes(wall({ blocked: false }), { heightFt: 17 })).toEqual(["error:unblocked-nailing", "error:unblocked-height"]);
  });
  it("a diaphragm on framing at 48 in takes 6 in field nailing", () => {
    expect(diaphragmConditions(deck({ framingSpacingIn: 48 })).map((c) => c.code)).toEqual(["field-nailing"]);
    expect(diaphragmConditions(deck())).toEqual([]);
  });
});

describe("deflection", () => {
  const chord = { areaIn2: 16.5, ePsi: 1_600_000, source: "test: (2) 2x6" };
  it("Eq. 4.3-1 by hand: 0.0091 + 0.2308 + 0.1250 in", () => {
    const d = wallDeflection(wall({ ga: { kipsPerIn: 13, source: src }, chord, anchorSlip: { in: 0.125, source: "test" } }), { vPlf: 300, hFt: 10, bFt: 10 });
    if (!d.ok) throw new Error("not worked out");
    expect(d.bending).toBeCloseTo(0.00909, 5);
    expect(d.shear).toBeCloseTo(0.23077, 5);
    expect(d.slip).toBeCloseTo(0.125, 9);
    expect(d.total).toBeCloseTo(0.36486, 5);
  });
  it("a missing input is named, never zero", () => {
    expect(wallDeflection(wall({ chord }), { vPlf: 300, hFt: 10, bFt: 10 })).toEqual({ ok: false, missing: ["ga", "anchorSlip"] });
    expect(diaphragmDeflection(deck(), { dir: "y", vPlf: 200, lFt: 40, wFt: 24 })).toMatchObject({ ok: false, missing: ["ga for load in y", "chord", expect.stringContaining("splices")] });
  });
  it("Eq. 4.2-1 by hand: 0.0126 + 0.3333 + 0.0150 in", () => {
    const d = diaphragmDeflection(deck({ chord, splices: [{ xFt: 12, slipIn: 0.03 }, { xFt: 12, slipIn: 0.03 }] }), { dir: "x", vPlf: 200, lFt: 40, wFt: 24 });
    if (!d.ok) throw new Error("not worked out");
    expect(d.bending).toBeCloseTo(0.01263, 5);
    expect(d.shear).toBeCloseTo(0.33333, 5);
    expect(d.slip).toBeCloseTo(0.015, 9);
  });
  it("diaphragm capacity by load direction: 670 / 2.0 in x, refused in y", () => {
    expect(diaphragmCapacity(deck(), { basis: "asd", kind: "wind", dir: "x" })).toMatchObject({ ok: true, plf: 335 });
    expect(diaphragmCapacity(deck(), { basis: "asd", kind: "wind", dir: "y" }).ok).toBe(false);
  });
});
