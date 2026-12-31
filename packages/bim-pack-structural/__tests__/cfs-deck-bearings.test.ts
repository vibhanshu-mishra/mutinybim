/** @jest-environment node */
import type { FieldReadContext } from "@permitzip/bim-kernel";
import { building, structural, type SteelDeckInfo } from "@permitzip/bim-script";
import { CFS_DECK_FIELD_PROVIDER } from "../src/cfs/cfs-deck-fields";
import { cfsDeckSheet } from "../src/cfs/cfs-deck-views";
import { cfsDeckReviewRule } from "../src/cfs/cfs-deck-lint";
import { cfsDeckOf } from "../src";
import { edit, EAVE_WALL, floor, ft, IN, inch, read, roof, wall, WALL_TOP } from "./fixtures/steel-deck";

/** Issue 474: a wall listed as a support that is off the joists' underside says by how much, wherever the framing is said to be incomplete. */
const onEast = (offIn: number) => floor({ holes: [], walls: (ctx) => { wall(ctx, "wW", [2.75, 0], [2.75, 144]); wall(ctx, "wE", [189.25, 0], [189.25, 144], WALL_TOP + offIn); } });
const bearing = (r: ReturnType<typeof read>, id: string) => { const b = r.bearings.find((x) => x.id === id); if (!b) throw new Error(`no bearing ${id}`); return b; };
const finding = (r: ReturnType<typeof read>) => r.findings.find((f) => f.code === "support-not-bearing");
const field = (m: Awaited<ReturnType<typeof floor>>, path: string) => {
  const el = m.elements.SF; const f = CFS_DECK_FIELD_PROVIDER.fields?.find((x) => x.path === path);
  return el && f?.read?.(el, { elements: m.elements } as unknown as FieldReadContext);
};

describe("what a steel floor or roof says of the walls it is given", () => {
  it("reads a flush wall as bearing, with both heights", async () => {
    const r = read(await onEast(0), "SF");
    expect(r.complete).toBe(true);
    expect(r.bearings.map((b) => [b.id, b.state, b.offsetMm, b.why])).toEqual([["wW-1", "carries", 0, ""], ["wE-1", "carries", 0, ""]]);
    expect(bearing(r, "wE-1")).toMatchObject({ topMm: 2774.95, neededMm: 2774.95, toleranceMm: 13, at: "joists" });
    expect(bearing(r, "wE-1").members).toBe(8);
  });

  it.each([[1, "too_high", "above", "9'-2 1/4\""], [-1, "too_low", "below", "9'-0 1/4\""], [14, "too_high", "above", "10'-3 1/4\""]] as const)("gives the wall, its top, the height needed and the signed offset %p in off", async (off, state, side, top) => {
    const r = read(await onEast(off), "SF");
    expect(r.complete).toBe(false);
    expect(bearing(r, "wE-1")).toMatchObject({ state, members: 0, topMm: expect.closeTo((109.25 + off) * IN, 1), neededMm: expect.closeTo(109.25 * IN, 1), offsetMm: expect.closeTo(off * IN, 1) });
    expect(finding(r)).toMatchObject({ severity: "warning", subject: "wE-1", message: expect.stringContaining(`${side} the underside of the joists: it carries nothing here. Its top is at ${top}, and the joists need 9'-1 1/4".`) });
    // The list of what is open used to stop at "No support under the joist ends", with no wall in it.
    expect(r.unresolved.slice(0, 2)).toEqual([expect.stringMatching(/^framing incomplete: No support under the joist ends/), expect.stringMatching(/wall wE-1.*(Bring its top|step the wall's top down) to 9'-1 1\/4".*(A shim, a ledger or a notch is not counted|not modeled is not counted)\.$/)]);
    // It is never counted: no joist bears on it and no load arrives there.
    expect([r.members.some((m) => m.supports.some((x) => x.id === "wE-1")), r.supportLoads.some((x) => x.id === "wE-1")]).toEqual([false, false]);
  });

  it("draws the line at 13 mm either way, and says how near a miss is where both would print the same", async () => {
    for (const mm of [13, -13]) expect(read(await onEast(mm / IN), "SF")).toMatchObject({ complete: true, bearings: [{}, { state: "carries", offsetMm: mm }] });
    for (const mm of [13.2, -13.2]) {
      const r = read(await onEast(mm / IN), "SF");
      expect([r.complete, bearing(r, "wE-1").offsetMm]).toEqual([false, mm]);
      expect(finding(r)?.message).toMatch(/It is off by 0\.52", and 0\.512" is the most that counts as bearing\.$/);
    }
  });

  it("reads a low middle wall beside good ends, and leaves a framing that spans past it complete", async () => {
    const r = read(await floor({ holes: [], layout: { supports: ["wW-1", "wM-1", "wE-1"] }, walls: (ctx) => { wall(ctx, "wW", [2.75, 0], [2.75, 144]); wall(ctx, "wM", [96, 0], [96, 144], WALL_TOP - 1); wall(ctx, "wE", [189.25, 0], [189.25, 144]); } }), "SF");
    expect(r.bearings.map((b) => b.state)).toEqual(["carries", "too_low", "carries"]);
    expect([r.complete, finding(r)?.subject, r.unresolved.some((x) => x.includes("wM-1"))]).toEqual([true, "wM-1", false]);
  });

  it("tells a stepped top, a support that isn't there and a wall no joist reaches from a wall at the wrong height", async () => {
    const walls = (ctx: Parameters<typeof wall>[0]) => { wall(ctx, "wW", [2.75, 0], [2.75, 144]); wall(ctx, "wE", [189.25, 0], [189.25, 144]); wall(ctx, "wFar", [400, 0], [400, 144]); };
    const flat = await floor({ holes: [], walls });
    const step = (at: number) => [[0, at - 10], [72, at - 10], [72, at], [144, at]].map(([x, top]) => ({ atMm: (x ?? 0) * IN, baseMm: 0, topMm: (top ?? 0) * IN }));
    const withEast = (profile: ReturnType<typeof step>) => ({ ...flat, elements: { ...flat.elements, "wE-1": { ...flat.elements["wE-1"], bodyProfile: profile } } }) as unknown as typeof flat;
    const stepped = withEast(step(WALL_TOP - 10));
    // Level over half its length where the joists are: that half carries them, and the rest are reported.
    const half = read(withEast(step(WALL_TOP)), "SF");
    expect([half.complete, bearing(half, "wE-1").state]).toEqual([false, "carries"]);
    const s = bearing(read(stepped, "SF"), "wE-1");
    expect(s).toMatchObject({ state: "not_level", topMm: null, offsetMm: null, why: expect.stringMatching(/sloped or stepped top, from 7'-5 1\/4" to 8'-3 1\/4", and none of it is level where the joists need 9'-1 1\/4"/) });
    const far = read(await floor({ holes: [], walls, layout: { supports: ["wW-1", "wFar-1"] } }), "SF");
    expect([far.complete, bearing(far, "wFar-1").state, bearing(far, "wFar-1").offsetMm]).toEqual([false, "unused", 0]);
    expect(far.unresolved[1]).toMatch(/^no member laid out here lands on wFar-1\./);
    const gone = await edit(await floor({ holes: [], walls }), (ctx) => ctx.edit({ type: "delete_elements", ids: ["wE-1"], policy: "disconnect" }));
    expect(bearing(read(gone, "SF"), "wE-1")).toMatchObject({ state: "unreadable", why: "support wE-1 is not in the model" });
  });

  it("keeps the two bearings that are off the joists' underside on purpose: a flush beam's hangers and a girder's own seat", async () => {
    const r = read(await floor({
      holes: [], layout: { supports: ["wW-1", "wE-1", "B1"] },
      walls: (ctx) => { wall(ctx, "wW", [2.75, 0], [2.75, 144]); wall(ctx, "wE", [189.25, 0], [189.25, 144]); building.beam(ctx, { id: "B1", level: "L2", from: { x: inch(96), y: ft(0) }, to: { x: inch(96), y: ft(12) }, section: "W10X33", baseOffset: inch(-0.75) }); },
    }), "SF");
    expect(bearing(r, "B1")).toMatchObject({ state: "carries", offsetMm: 0, neededMm: expect.closeTo(119.25 * IN, 0) });
  });

  it("says it in the Inspector, the printed schedule, the model check and a script", async () => {
    const m = await onEast(-1);
    expect(field(m, "steel_framing_bearings")).toBe(`wW-1; not on wE-1, 0'-1" too low: top at 9'-0 1/4", needed at 9'-1 1/4"`);
    const sheet = cfsDeckSheet(m, { subjectId: "SF" } as Parameters<typeof cfsDeckSheet>[1]);
    const rows = "sections" in sheet ? (sheet.sections ?? []).flatMap((x) => x.rows) : [];
    expect(rows).toEqual(expect.arrayContaining([["Bears on", "wW-1"], ["NOT BEARING: wE-1", `0'-1" too low: top at 9'-0 1/4", needed at 9'-1 1/4"`]]));
    const seen: { message: string; fix?: { hint?: string } }[] = [];
    const el = m.elements.SF;
    if (el) cfsDeckReviewRule("t").run({ model: m, emit: (f: (typeof seen)[number]) => { seen.push(f); } } as never, el as never);
    expect(seen.find((f) => f.message.includes("wE-1"))).toMatchObject({ message: expect.stringContaining("the joists need 9'-1 1/4\"."), fix: { hint: expect.stringMatching(/^Bring its top to 9'-1 1\/4"/) } });
    let info: SteelDeckInfo | undefined;
    await edit(m, (ctx) => { info = structural.steelFloorOf(ctx, "FL2"); ctx.report("read", { ok: true }); });
    expect(info?.bearings[1]).toMatchObject({ id: "wE-1", state: "too_low", offsetMm: -25.4 });
    const good = await onEast(0);
    expect(field(good, "steel_framing_bearings")).toBe("wW-1, wE-1");
    const plain = cfsDeckSheet(good, { subjectId: "SF" } as Parameters<typeof cfsDeckSheet>[1]);
    expect("sections" in plain ? JSON.stringify(plain.sections) : "").not.toMatch(/NOT BEARING/);
  });

  it("gives millimetres in a metric model, and follows the wall once it is put right", async () => {
    const m = await onEast(-1);
    const el = m.elements.SF;
    expect(el && cfsDeckOf(m.elements, el, "metric")?.findings.find((f) => f.code === "support-not-bearing")?.message).toMatch(/Its top is at 2.750 mm, and the joists need 2.775 mm\.$/);
    const fixed = { ...m, elements: { ...m.elements, "wE-1": { ...m.elements["wE-1"], height: WALL_TOP * IN } } } as typeof m;
    expect(read(fixed, "SF")).toMatchObject({ complete: true, bearings: [{ state: "carries" }, { state: "carries" }] });
  });

  it("gives a roof's eave wall both heights at a rafter it misses", async () => {
    const at = async (off: number) => read(await roof({ walls: (ctx) => { wall(ctx, "wS", [0, 2.75], [360, 2.75], EAVE_WALL + off); wall(ctx, "wN", [0, 285.25], [360, 285.25], EAVE_WALL); } }), "SR");
    expect((await at(0)).bearings.map((b) => b.state)).toEqual(["carries", "carries"]);
    const low = await at(-1);
    expect(bearing(low, "wS-1")).toMatchObject({ state: "too_low", at: "the rafters at R1-f0", topMm: expect.closeTo(95 * IN, 0), offsetMm: expect.closeTo(-IN, 0) });
    expect([low.complete, low.unresolved.some((x) => x.includes("wS-1") && x.includes("Bring its top to 8'-0\""))]).toEqual([false, true]);
  });
});

/**
 * Concrete cores go on up past the joists. One is listed as a support, as they are on real projects, and the joists do meet
 * it on plan. The height alone rules it out, and a beam modeled at its face is what can carry them.
 */
describe("a concrete core that goes on up past the joists", () => {
  const CORE = 168;
  const TOP = WALL_TOP + 10;
  type Ctx = Parameters<typeof wall>[0];
  const west = (ctx: Ctx) => wall(ctx, "wW", [2.75, 0], [2.75, 144]);
  /** 12 in thick, its west face on the floor's east edge at 192 in. */
  const core = (ctx: Ctx, x = 198, top = CORE) => building.wall(ctx, { id: "core", level: "L1", from: { x: inch(x), y: inch(0) }, to: { x: inch(x), y: inch(144) }, thickness: inch(12), height: inch(top), material: "concrete" });
  /** A ledger or a flush beam at the core's face, by the height of its top. */
  const beam = (ctx: Ctx, topIn: number, x = 190) => building.beam(ctx, { id: "LEDGER", level: "L2", from: { x: inch(x), y: inch(0) }, to: { x: inch(x), y: inch(144) }, width: inch(4), depth: inch(8), baseOffset: inch(topIn - 120) });
  const id = (m: Awaited<ReturnType<typeof floor>>) => { const el = Object.values(m.elements).find((x) => x.kind === "wall" && x.id.startsWith("core")); if (!el) throw new Error("no core"); return el.id; };
  const on = async (walls: (ctx: Ctx) => void, supports: readonly string[], outlineFt = 16) => { const m = await floor({ holes: [], outline: [[0, 0], [outlineFt, 0], [outlineFt, 12], [0, 12]], layout: { supports: [...supports] }, walls }); return { m, r: read(m, "SF") }; };

  it("doesn't count the core for the joists reaching its face, and says what would carry them", async () => {
    const { m, r } = await on((ctx) => { west(ctx); core(ctx); }, ["wW-1", "core-1"]);
    const b = bearing(r, id(m));
    expect(b).toMatchObject({ state: "too_high", members: 0, by: null, through: 0, topMm: expect.closeTo(CORE * IN, 1), neededMm: expect.closeTo(WALL_TOP * IN, 1), offsetMm: expect.closeTo((CORE - WALL_TOP) * IN, 1) });
    expect(b.change).toMatch(/model what holds the joists at its face and list that in its place: a ledger or seat as a beam with its top at 9'-1 1\/4", or a flush beam with its top at 9'-11 1\/4" that they hang on\. Or step the wall's top down/);
    expect([r.complete, r.supportLoads.some((x) => x.id === id(m))]).toEqual([false, false]);
  });

  it.each([["flush", WALL_TOP, true], ["below", WALL_TOP - 3, false], ["above", CORE, false]] as const)("reads a core whose top is %s of the joists' underside", async (_name, top, complete) => {
    const { r } = await on((ctx) => { west(ctx); core(ctx, 186, top); }, ["wW-1", "core-1"]);
    expect([r.complete, r.bearings[1]?.state, r.bearings[1]?.through]).toEqual([complete, complete ? "carries" : top > WALL_TOP ? "too_high" : "too_low", top > WALL_TOP ? 8 : 0]);
  });

  it("seats joists on a ledger modeled at the face, brings the load to the ledger, and leaves what holds it open", async () => {
    const { r } = await on((ctx) => { west(ctx); core(ctx); beam(ctx, WALL_TOP); }, ["wW-1", "LEDGER"]);
    expect([r.complete, bearing(r, "LEDGER")]).toMatchObject([true, { state: "carries", by: "seat", offsetMm: 0 }]);
    expect(r.supportLoads.map((x) => x.id)).toEqual(["LEDGER", "wW-1"]);
    expect(r.engineering).not.toBe("complete");
    expect(r.items.find((i) => i.item === "supports")?.status).toBe("open");
  });

  it("hangs joists on a flush beam at the face, and counts no strength for the hangers until one is stated", async () => {
    const { r } = await on((ctx) => { west(ctx); core(ctx); beam(ctx, TOP); }, ["wW-1", "LEDGER"]);
    expect([r.complete, bearing(r, "LEDGER")]).toMatchObject([true, { state: "carries", by: "hung", offsetMm: 0 }]);
    expect(r.unresolved.join(" | ")).toMatch(/Connection: Joist hung on a beam: .*State this connection's strength/);
  });

  it("refuses a ledger at neither height, with its own offset", async () => {
    const { r } = await on((ctx) => { west(ctx); core(ctx); beam(ctx, WALL_TOP - 2); }, ["wW-1", "LEDGER"]);
    expect([r.complete, bearing(r, "LEDGER")]).toMatchObject([false, { state: "too_low", by: null, offsetMm: expect.closeTo(-2 * IN, 1) }]);
  });

  it("never calls a floor settled whose joists run through a core in the middle, though they span past it", async () => {
    const { m, r } = await on((ctx) => { west(ctx); wall(ctx, "wE", [189.25, 0], [189.25, 144]); core(ctx, 96); }, ["wW-1", "core-1", "wE-1"]);
    const b = bearing(r, id(m));
    expect([r.complete, b.state, b.members, b.through]).toEqual([true, "too_high", 0, 8]);
    expect(b.why).toContain("8 framing members run into it as laid out, which is not bearing.");
    expect(r.unresolved.some((x) => x.includes(id(m)) && x.includes("which is not bearing"))).toBe(true);
    expect(r.members.filter((x) => x.role === "joist").every((x) => x.supports.length === 2)).toBe(true);
  });
});
