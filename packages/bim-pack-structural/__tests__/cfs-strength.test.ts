/**
 * @jest-environment node
 *
 * Cold-formed steel sections and strength, against published values. Section
 * properties, moments and shears are compared with the trade's published tables
 * (SFIA and SSMA product guides) for a handful of sections; the axial and
 * interaction numbers with hand arithmetic from the clauses.
 */
import { checkCfsMember, checkCfsScrews, cfsGross, cfsMemberSchema, cfsScrewSchema, cfsSelectSchema, parseCfsDesignation, selectCfsSection, strongAxisBending, studInTrack, webCrippling, webShear, axialCompression, canRoll, type CfsMemberInput, type CfsShape } from "../src";

const shape = (d: string): CfsShape => { const p = parseCfsDesignation(d); if (!p.ok) throw new Error(p.reason); return p.shape; };
const G50 = { fyKsi: 50, fuKsi: 65 };
const G33 = { fyKsi: 33, fuKsi: 45 };
const nominal = (r: ReturnType<typeof webShear>): number => { if (!r.ok) throw new Error(r.reason); return r.nominal; };

describe("designations", () => {
  it("reads studs and track, and says which dimensions are only customary", () => {
    expect(shape("600S162-54")).toMatchObject({ kind: "stud", depthIn: 6, flangeIn: 1.625, lipIn: 0.5, thicknessIn: 0.0566, basis: { lip: "convention" } });
    expect(shape("362S162-33").depthIn).toBe(3.625);
    expect(shape("600T125-54")).toMatchObject({ kind: "track", lipIn: 0 });
  });
  it.each(["6S162-54", "600S162", "600S162-55", "0600S162-054", "600X162-54", "W6x9", ""])("refuses %p", (d) => expect(parseCfsDesignation(d).ok).toBe(false));
  it("asks for a lip no convention gives, and records that it was entered", () => {
    expect(parseCfsDesignation("600S175-54").ok).toBe(false);
    const p = parseCfsDesignation("600S175-54", { lipIn: 0.5 });
    expect(p.ok && p.shape.basis.lip).toBe("entered");
  });
});

describe("gross properties", () => {
  it.each([
    ["600S162-54", { areaIn2: 0.556, ixIn4: 2.86, sxIn3: 0.953, rxIn: 2.267, iyIn4: 0.18, ryIn: 0.57, roIn: 2.562, beta: 0.832, cwIn6: 1.337 }],
    ["600S162-33", { areaIn2: 0.344, ixIn4: 1.793, roIn: 2.587, beta: 0.828, cwIn6: 0.861 }],
    ["800S162-54", { areaIn2: 0.67, ixIn4: 5.736, roIn: 3.113 }],
    ["600T125-54", { areaIn2: 0.48, ixIn4: 2.345, sxIn3: 0.757 }],
  ])("%s matches the published table", (d, want) => {
    const g = cfsGross(shape(d)) as unknown as Record<string, number>;
    for (const [k, v] of Object.entries(want)) expect(Math.abs(g[k]! / v - 1)).toBeLessThan(0.006);
  });
});

describe("strength", () => {
  // Allowable moment, kip-in: local buckling with the flange held (published Ma) and distortional with no rotational restraint (published Mad).
  it.each([
    ["800S162-54", G50, 36.79, 32.81], ["1000S162-54", G50, 47.07, null], ["800S162-43", G33, 20.14, 18.33], ["600S162-33", G33, 11.41, 9.47],
  ] as const)("%s bending", (d, m, local, distortional) => {
    const at = { lyIn: 1, ltIn: 1 };
    expect(nominal(strongAxisBending(shape(d), m, at, { braced: true, kPhi: 1e6 })) / 1.67).toBeCloseTo(local, 1);
    if (distortional) expect(nominal(strongAxisBending(shape(d), m, at, { braced: true })) / 1.67).toBeCloseTo(distortional, 1);
  });
  it("shear, and shear beside a punchout", () => {
    expect(nominal(webShear(shape("600S162-54"), G50)) / 1.6).toBeCloseTo(2.822, 2);
    expect(nominal(webShear(shape("800S162-54"), G50)) / 1.6).toBeCloseTo(2.091, 2);
    const hole = { depthIn: 1.5, lengthIn: 4.5, spacingIn: 24, endClearIn: 10 };
    expect(nominal(webShear(shape("600S162-54"), G50, hole)) / 1.6).toBeCloseTo(1.947, 2);
  });
  it("compression with bracing at 48 in", () => {
    // Fcre = 39.86 ksi, Fn = 0.658^(50/39.86) x 50 = 29.58 ksi, Ae = 0.3999 sq in.
    expect(nominal(axialCompression(shape("600S162-54"), G50, { lxIn: 144, lyIn: 48, ltIn: 48 }))).toBeCloseTo(11.83, 1);
  });
  it("web crippling of an end bearing on one flange matches the published table", () => {
    const at = (c: Parameters<typeof webCrippling>[3]) => { const r = webCrippling(shape("350S162-54"), G50, 1, c); if (!r.ok) throw new Error(r.reason); return (r.nominal / r.safety) * 1000; };
    expect(at("end-one-flange")).toBeCloseTo(637, -1);
  });
  it("a stud end in track is weaker beside an opening, and weakest with its web to it", () => {
    const track = { thicknessIn: 0.0566, fuKsi: 65 };
    const [a, b, c] = (["interior", "opening_lips", "opening_web"] as const).map((p) => nominal(studInTrack(shape("600S162-54"), G50, track, p)));
    expect(b! / a!).toBeCloseTo(2.78 / 3.7, 3);
    expect(c! / a!).toBeCloseTo(1.85 / 3.7, 3);
    expect(studInTrack(shape("600S162-54"), G50, { thicknessIn: 0.0451, fuKsi: 65 }, "opening_web").ok).toBe(false);
  });
});

const member = (o: Partial<CfsMemberInput> = {}) => cfsMemberSchema.parse({
  designation: "600S162-54", ...G50, materialSource: "test", method: "ASD", lengthFt: 12, lyIn: 48, ltIn: 48, bracingSource: "test",
  axialLb: 1000, uniformPlf: 24, combination: "D + 0.6W", loadSource: "test", service: { uniformPlf: 16.8, spanOver: 240, source: "test" }, end: { kind: "track", thicknessIn: 0.0566, fuKsi: 65 }, ...o,
});
const check = (o: Partial<CfsMemberInput> = {}) => { const r = checkCfsMember(member(o)); if ("refused" in r) throw new Error(r.refused); return r; };
const by = (r: ReturnType<typeof check>, key: string) => r.checks.find((c) => c.key === key)!;

describe("a member", () => {
  it("passes with every check made, and the demand is wL2/8 and wL/2", () => {
    const r = check();
    expect(r).toMatchObject({ passes: true, complete: true });
    expect(by(r, "bending").demand).toBeCloseTo((24 * 144) / 8, 6);
    expect(by(r, "shear").demand).toBeCloseTo(144, 6);
  });
  it("adds the axial and grown bending ratios", () => {
    const r = check();
    // Pe = pi^2 x 29500 x 2.860 / 144^2 = 40.2 kip; 1 / (1 - 1.6 x 1 / 40.2) = 1.041.
    expect(by(r, "axial_bending").ratio!).toBeCloseTo(by(r, "compression").ratio! + 1.0415 * by(r, "bending").ratio!, 3);
  });
  it("deflects 5wL4/384EI on the gross section at a low moment", () => {
    // 16.8 plf over 144 in: 5 x 0.0014 x 144^4 / (384 x 29500 x 2.860) = 0.0929 in.
    expect(by(check(), "deflection").demand!).toBeCloseTo(0.0929, 3);
  });
  it("fails over strength, and says what is missing instead of passing it", () => {
    expect(check({ axialLb: 9000 }).passes).toBe(false);
    const open = check({ end: undefined, service: undefined });
    expect(open).toMatchObject({ passes: false, complete: false });
    expect(open.checks.filter((c) => c.status === "not_checked").map((c) => c.key)).toEqual(["end", "deflection"]);
  });
  it("refuses no load, track, and tension with no net area", () => {
    expect(checkCfsMember(member({ axialLb: 0, uniformPlf: 0 }))).toHaveProperty("refused");
    expect(checkCfsMember(member({ designation: "600T125-54" }))).toHaveProperty("refused");
    expect(check({ axialLb: -500, uniformPlf: 0 })).toMatchObject({ passes: false, complete: false });
  });
  it("carries twice the load as a pair", () => {
    const one = check({ axialLb: 0 });
    const two = check({ axialLb: 0, count: 2, uniformPlf: 48, service: { uniformPlf: 33.6, spanOver: 240, source: "test" } });
    expect(two.worst).toBeCloseTo(one.worst!, 9);
    expect(by(two, "bending").capacity).toBeCloseTo(2 * by(one, "bending").capacity!, 6);
  });
});

describe("choosing", () => {
  const { designation: _d, dimensions: _x, ...rest } = member({ axialLb: 4000 });
  it("ranks the lightest that fits first and gives each rejection its reason", () => {
    const rows = selectCfsSection(cfsSelectSchema.parse({ member: rest, candidates: [{ designation: "600S162-97" }, { designation: "600S162-33", fyKsi: 33 }, { designation: "600S162-54" }, { designation: "600T125-54" }] }));
    expect(rows[0]).toMatchObject({ designation: "600S162-54", verdict: "fits", reason: expect.stringMatching(/Confirm a supplier/) });
    expect(rows.find((r) => r.designation === "600S162-33")).toMatchObject({ verdict: "rejected", reason: expect.stringMatching(/\d\.\d\d/) });
    expect(rows.find((r) => r.designation === "600T125-54")!.reason).toMatch(/track/);
  });
  it("leaves out what nobody verified when asked to", () => {
    const rows = selectCfsSection(cfsSelectSchema.parse({ member: rest, verifiedOnly: true, candidates: [{ designation: "600S162-54" }, { designation: "600S162-68", availability: "verified", source: "TEST quote" }] }));
    expect(rows.map((r) => [r.designation, r.verdict])).toEqual([["600S162-68", "fits"], ["600S162-54", "rejected"]]);
  });
  it("tells a machine that can't from one nobody verified", () => {
    const m = { machine: "TEST", kinds: ["stud" as const], depthsIn: [3.5, 6] as [number, number], flangesIn: [1.625], mils: [33, 43, 54], maxFyKsi: 50, source: "TEST sheet", status: "verified" as const };
    expect(canRoll("600S162-54", 50, m).answer).toBe("can");
    expect(canRoll("800S162-54", 50, m)).toMatchObject({ answer: "cannot", reasons: [expect.stringMatching(/depth/)] });
    expect(canRoll("600S162-54", 50, { ...m, status: "unverified" }).answer).toBe("unverified");
    expect(canRoll("600S162-54", 50, undefined).answer).toBe("unknown");
  });
});

it("screws in shear take the least of tilting, bearing and the screw", () => {
  // Two 43 mil sheets, Fu 45, No. 10 screw: 4.2 x sqrt(0.0451^3 x 0.190) x 45 = 0.789 kip against 2.7 x 0.0451 x 0.19 x 45 = 1.041.
  const input = { head: { thicknessIn: 0.0451, fuKsi: 45 }, far: { thicknessIn: 0.0451, fuKsi: 45 }, screw: { size: "No. 10", diameterIn: 0.19, nominalShearLb: 1500, source: "TEST" }, count: 4, shearLb: 900, loadSource: "test", method: "ASD" as const };
  const r = checkCfsScrews(cfsScrewSchema.parse(input));
  expect(r.capacity).toBeCloseTo((4.2 * Math.sqrt(0.0451 ** 3 * 0.19) * 45 * 1000 * 4) / 3, 3);
  expect(r.status).toBe("ok");
  expect(checkCfsScrews(cfsScrewSchema.parse({ ...input, screw: { ...input.screw, nominalShearLb: 600 } })).capacity).toBeCloseTo(800, 6);
});
