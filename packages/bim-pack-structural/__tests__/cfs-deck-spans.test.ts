/**
 * @jest-environment node
 *
 * What a steel floor says of a long run of joists: how far it goes, what it bears on, which check governs and what is
 * missing (issue 469). 112 ft x 4 ft, 1000S162-54 at 16 in. Loads, strengths and limits are synthetic.
 */
import { fieldProviderRegistry, playCopy, type ModelState } from "@permitzip/bim-kernel";
import { withModelStatePacks } from "@permitzip/bim-kernel/packs";
import { checks, structural, building, type ScriptContext, type SteelDeckInfo } from "@permitzip/bim-script";
import { cfsDeckOf } from "../src";
import { CFS_DECK_INPUTS_RULE_ID, CFS_DECK_REVIEW_RULE_ID } from "../src/cfs/cfs-deck-lint";
import { cfsDeckSheet } from "../src/cfs/cfs-deck-views";
import { DESIGN, edit, floor, FT, inch, read, row, run, shed, WALL_TOP, type FloorOptions } from "./fixtures/steel-deck";

const LONG = 112;
const wallAt = (ctx: ScriptContext, id: string, xIn: number, thicknessIn = 5.5) => building.wall(ctx, { id, level: "L1", from: { x: inch(xIn), y: inch(0) }, to: { x: inch(xIn), y: inch(48) }, thickness: inch(thicknessIn), height: inch(WALL_TOP) });
/** Walls by the feet of their middles from the west edge. */
const long = (wallsFt: readonly number[], o: FloorOptions = {}, lengthFt = LONG) => floor({
  holes: [], outline: [[0, 0], [lengthFt, 0], [lengthFt, 4], [0, 4]], walls: (ctx) => wallsFt.forEach((x, i) => wallAt(ctx, `w${i}`, x * 12)),
  ...o, layout: { supports: wallsFt.map((_, i) => `w${i}-1`), ...o.layout },
});
const END = 2.75 / 12;
const said = (m: ModelState) => read(m, "SF");
const joists = (m: ModelState) => { const x = said(m).spans.find((s) => s.role === "joist"); if (!x) throw new Error("no joists"); return x; };
const messages = (m: ModelState) => said(m).findings.map((f) => `${f.code}: ${f.message}`).join("\n");
const sheet = (m: ModelState) => { const s = cfsDeckSheet(m, { subjectId: "SF" } as never); if ("refused" in s) throw new Error(s.refused); return s; };
const section = (m: ModelState, title: RegExp) => sheet(m).sections?.find((s) => title.test(s.title))?.rows ?? [];
const field = (m: ModelState, path: string) => withModelStatePacks(m, () => fieldProviderRegistry().fieldsFor("struct.cfs_floor_framing").find((f) => f.path === path)?.read?.(m.elements["SF"]!, { elements: m.elements }));

describe("a 112 ft run of joists", () => {
  it("with no loads: laid out, measured and never called checked", async () => {
    const m = await long([END, LONG - END], { spec: { design: undefined } });
    const r = said(m);
    expect([r.complete, r.engineering]).toEqual([true, "none"]);
    const x = joists(m);
    expect(x).toMatchObject({ carried: "both_ends", strength: "no_loads", governs: null, designation: "1000S162-54" });
    expect(x.longestUnsupportedMm / FT).toBeCloseTo(LONG - 2 * END, 1);
    expect(x.bearings.map((b) => [b.id, b.end])).toEqual([["w0-1", "seat"], ["w1-1", "seat"]]);
    expect(messages(m)).toMatch(/no-loads: .*longest span, 111'-6[^ ]*( \d+\/\d+)?"? at J1.*measured and not checked/);
    expect(r.missing.join(" ")).toMatch(/loads.*fyKsi/);
    expect(sheet(m).title).toMatch(/laid out, strength not checked/);
    expect(section(m, /Spans as laid out/)[0]).toEqual([expect.stringMatching(/^J1/), expect.stringMatching(/^111'-6/), expect.stringMatching(/w0-1 .*w1-1/), "NO LOADS STATED"]);
    expect(section(m, /Still needed/).length).toBe(2);
  });

  it("with loads: over, by the check that governs, at the span it was checked for", async () => {
    const m = await long([END, LONG - END]);
    const x = joists(m);
    const worst = [...row(said(m), "Joists").checks].sort((a, b) => (b.ratio ?? 0) - (a.ratio ?? 0))[0]!;
    expect(x.strength).toBe("over");
    expect(x.governs).toEqual({ member: row(said(m), "Joists").governs, check: worst.label, ratio: worst.ratio });
    expect(messages(m)).toMatch(/design-over: Joists \(1000S162-54\), spanning 111'-6.* at J\d+, is over its strength/);
    expect(said(m).missing).toEqual([]);
    expect(section(m, /Spans as laid out/)[0]?.[3]).toBe("OVER");
  });

  it("with one bearing or none: how much has nothing under it, and no span to check", async () => {
    const one = await long([END]);
    expect([said(one).complete, said(one).engineering]).toEqual([false, "open"]);
    expect(joists(one)).toMatchObject({ carried: "one_place", spansMm: [], strength: "not_checked", governs: null });
    expect(joists(one).longestUnsupportedMm / FT).toBeCloseTo(LONG - END, 1);
    expect(row(said(one), "Joists").why).toBe("It bears only on w0-1 and is not carried at both ends, so it has no span to check.");
    expect(messages(one)).toMatch(/design-open: Joists \(1000S162-54\) is not fully checked: 111'-9.* with nothing under it, at J1/);
    expect(said(one).missing[0]).toMatch(/a second bearing for J1.*layout\.supports/);
    expect(sheet(one).title).toMatch(/LAYOUT INCOMPLETE, NOT VERIFIED/);
    expect(section(one, /Spans as laid out/)[0]?.slice(1, 2)[0]).toMatch(/NO SPAN/);
    const none = await long([], { spec: { design: undefined } });
    expect(joists(none)).toMatchObject({ carried: "nowhere", bearings: [], strength: "no_loads" });
    expect(joists(none).longestUnsupportedMm / FT).toBeCloseTo(LONG, 1);
    expect(messages(none)).toMatch(/no-loads: .*111'-11.* of J1.* has nothing under it/);
    expect(section(none, /Spans as laid out/)[0]?.[2]).toBe("NOTHING");
  });

  it("over walls between: each span by itself, cut or continuous", async () => {
    const at = [END, 28, 56, 84, LONG - END];
    const cut = said(await long(at));
    // The end pieces bear on a whole wall, the middle ones share theirs.
    const pieces = cut.spans.filter((s) => s.role === "joist");
    expect(pieces.every((s) => s.spansMm.length === 1 && s.spansMm[0]! / FT < 28.1)).toBe(true);
    expect(cut.spans[0]!.longestUnsupportedMm).toBe(Math.max(...cut.spans.map((s) => s.longestUnsupportedMm)));
    const whole = joists(await long(at, { layout: { supports: at.map((_, i) => `w${i}-1`), continuous: true } }));
    expect(whole.spansMm).toHaveLength(4);
    expect(whole.bearings.map((b) => b.id)).toEqual(["w0-1", "w1-1", "w2-1", "w3-1", "w4-1"]);
  });
});

describe("what decides is the stated load, never a longest span", () => {
  const SHORT = 16;
  const ends = [END, SHORT - END];
  const loaded = (psf: number, more: object = {}) => ({ spec: { design: { ...DESIGN, steadyPsf: 0, patternPsf: psf, service: { ...DESIGN.service, patternPsf: 1 }, ...more } } });

  it("a supported control passes, and turns over just past ratio 1 with nothing else changed", async () => {
    const m = await long(ends, loaded(20), SHORT);
    expect(joists(m)).toMatchObject({ strength: "ok", carried: "both_ends" });
    // Strength is asked under the pattern load alone, so its ratio goes with that load. Deflection is asked under a small fixed one.
    const limit = 20 / joists(m).governs!.ratio;
    expect(joists(await long(ends, loaded(limit * 0.999), SHORT)).strength).toBe("ok");
    expect(joists(await long(ends, loaded(limit * 1.001), SHORT)).strength).toBe("over");
  });

  it("reads the bearing it has: less of it is worth less at the same span", async () => {
    const withWalls = (inches: number) => long(ends, { ...loaded(20), walls: (ctx) => { wallAt(ctx, "w0", inches / 2, inches); wallAt(ctx, "w1", SHORT * 12 - inches / 2, inches); } }, SHORT);
    const [wide, thin] = [await withWalls(5.5), await withWalls(3.5)];
    expect(joists(wide).bearings[0]!.bearingMm).toBeGreaterThan(joists(thin).bearings[0]!.bearingMm);
    const crush = (m: ModelState) => row(said(m), "Joists").checks.find((c) => c.key === "support_1")!.capacity!;
    expect(crush(thin)).toBeLessThan(crush(wide));
  });

  it("names a deflection check it could not make instead of passing", async () => {
    const m = await long(ends, loaded(20, { service: undefined }), SHORT);
    expect(joists(m).strength).toBe("not_checked");
    expect(said(m).missing.join()).toMatch(/design\.service/);
  });
});

describe("the other readers", () => {
  it("the Inspector, the model check, the script and metric units say the same", async () => {
    const m = await long([END]);
    const metric = cfsDeckOf(m.elements, m.elements["SF"]!, "metric")!;
    expect(metric.findings.find((f) => f.code === "design-open")!.message).toMatch(/34[ ,.]?0\d\d.* with nothing under it/);
    let info: SteelDeckInfo | undefined;
    let found: string[] = [];
    await run(m, (ctx) => {
      info = structural.steelFloorOf(ctx, "SF");
      found = checks.clashes(ctx, { onlyRules: [CFS_DECK_INPUTS_RULE_ID, CFS_DECK_REVIEW_RULE_ID], minSeverity: "warning" }).map((f) => f.message);
      ctx.report("read", { ok: true });
    });
    expect(info!.spans).toEqual(said(m).spans);
    expect(info!.missing).toEqual(said(m).missing);
    expect(found.join("\n")).toMatch(/111'-9.* with nothing under it, at J1/);
    expect(JSON.stringify(field(m, "steel_framing_span"))).toMatch(/with nothing under it/);
  });

  it("a guest is given distances, and neither loads nor a claim that there are none", async () => {
    const guest = said(playCopy(await long([END, LONG - END])).model);
    expect(guest.spans[0]).toMatchObject({ strength: "not_shared", governs: null, why: "Not shared in this copy" });
    expect(guest.missing).toEqual([]);
    expect(guest.findings.map((f) => f.message).join(" ")).not.toMatch(/No loads|measured/);
  });

  it("a rafter is measured along its slope", async () => {
    const r = read(await shed(), "SR");
    const x = r.spans.find((s) => s.role === "rafter")!;
    const checked = r.rows.find((d) => d.members.includes(x.members[0]!))!;
    expect(x.spansMm[0]! / FT).toBeCloseTo(checked.spansFt[0]!, 2);
  });

  it("keeps an acceptance and a saved layout as they were", async () => {
    const m = await edit(await long([END, LONG - END]), (ctx) => structural.acceptSteelFloor(ctx, "SF", { despite: "Synthetic: settled elsewhere" }));
    expect(said(m).choice).toBe("current");
  });
});
