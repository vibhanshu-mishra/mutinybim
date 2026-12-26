// SPDX-License-Identifier: Apache-2.0
import { fineLengthText, quantityText, type BimElement, type UnitSystem, type Vec2 } from "@permitzip/bim-kernel";
import { footingThicknessMm } from "../bodies";
import { rigidPressureLifted } from "../foundation-layout/footing-engine";
import { frameSupportsOf } from "../frame";
import type { CaseForces, SpanNode, SpanResult } from "../gravity-transfer/transfer-engine";
import { lateralSystemOf, type LateralSegment, type LateralSystemRead } from "../lateral/lateral-from-model";
import { isLateralSystem } from "../lateral/lateral-settings";
import { ndsCodeOfRecord, ndsCodeOfRecordIds } from "../wood-design/nds-edition";
import { floorFramingOf } from "../wood-floor/floor-framing-from-model";
import { isFloorFraming } from "../wood-floor/floor-framing-settings";
import { roofFramingOf } from "../wood-roof/roof-framing-from-model";
import { isRoofFraming } from "../wood-roof/roof-framing-settings";
import { roofUpliftOf, type RoofUpliftRead, type UpliftFinding } from "./roof-uplift-from-model";
import { isRoofUplift, type RoofUpliftSettings, type UpliftMemberCheck } from "./roof-uplift-settings";
import { made, missing, upActions, upBending, upPlate, upPlies, upTension, type UpCheck, type UpSection } from "./uplift-member";

/**
 * What a roof uplift does along with the rest of the building.
 *
 * Overturning. The engineer pairs an uplift case with the lateral system's
 * wind in one direction, because only they know the two are the same wind.
 * Nothing else is added together: not seismic, not components and cladding,
 * not another direction. A counted segment is one rigid body on its two
 * chords. On it act the couple the lateral system finds (its own dead load
 * taken out) and what the uplift path brings to that length of wall: 0.6W +
 * N - 0.6D, or 1.0W + N - 0.9D, with the dead load stated here and counted
 * once. By `hold_downs` all of it goes to the chords by the lever rule. By
 * `ties` each stud line's own strap takes its net uplift and only a stud line
 * that is pressed down helps the chords.
 *
 * A lateral system stated at strength level is brought to allowable stress by
 * 0.6 on wind. The other way is refused: 0.6W can't be told from W.
 *
 * Members, footings: see `membersUp` and `footingsUp` below.
 */

type Elements = Readonly<Record<string, BimElement>>;
const LB_N = 4.4482216152605, IN = 25.4, FT = 304.8;
const LEAST_N = 2.2;
const W = "snow", N = "roof_live", D = "dead";

export type CheckStatus = "ok" | "over" | "unresolved";
export interface ChordUpliftForce {
  /** "W1 with x-wind", "x-seismic". */
  readonly name: string;
  readonly kind: "wind" | "seismic";
  /** N, up positive: the overturning's part, the roof uplift's less the dead load, and both. A seismic force is the lateral system's own, whole. */
  readonly overturning: number; readonly uplift: number; readonly net: number;
}
export interface ChordUplift {
  /** The lateral system's own name for it: "segment:start". */
  readonly chord: string;
  readonly segmentId: string; readonly wallId: string; readonly at: Vec2; readonly z: number;
  readonly forces: readonly ChordUpliftForce[];
  readonly worst: ChordUpliftForce;
  /** The wall type's stated hold-down, N, when it is at this set's level. */
  readonly holdDown: { readonly n: number; readonly source: string } | null;
  readonly status: CheckStatus;
}
export interface UpliftItem extends UpCheck { readonly status: CheckStatus; /** The member or place, and the case, it is worst at. */ readonly on: string; readonly case: string }
export interface MemberUplift { readonly id: string; readonly on: string; /** Members looked at, and those the uplift bends or pulls. */ readonly count: number; readonly turned: number; readonly items: readonly UpliftItem[]; readonly status: CheckStatus }
export interface FootingUplift { readonly id: string; readonly label: string; readonly items: readonly UpliftItem[]; readonly contact: number | null; readonly status: CheckStatus }
export interface PairBalance { readonly name: string; /** N, up positive: put on, found at the foundations, and what is left. */ readonly applied: number; readonly atFoundations: number; readonly residual: number }
export interface UpliftChecksRead {
  readonly id: string;
  readonly uplift: RoofUpliftRead;
  readonly lateral: LateralSystemRead | null;
  readonly chords: readonly ChordUplift[];
  readonly balance: readonly PairBalance[];
  readonly members: readonly MemberUplift[];
  readonly footings: readonly FootingUplift[];
  readonly findings: readonly UpliftFinding[];
  /** What the uplift reaches and nothing here checks, in words. */
  readonly open: readonly string[];
  readonly dependsOn: readonly string[];
}

const cache = new WeakMap<Elements, Map<string, UpliftChecksRead>>();
export function upliftChecksOf(elements: Elements, el: BimElement, units: UnitSystem = "imperial"): UpliftChecksRead | null {
  if (!isRoofUplift(el)) return null;
  const by = cache.get(elements) ?? new Map<string, UpliftChecksRead>();
  cache.set(elements, by);
  const key = `${el.id}|${units}`, hit = by.get(key);
  if (hit) return hit;
  const uplift = roofUpliftOf(elements, el, units);
  if (!uplift) return null;
  const read = readChecks(elements, uplift, units);
  by.set(key, read);
  return read;
}

const statusOf = (c: UpCheck): CheckStatus => (c.ratio === null ? "unresolved" : c.ratio > 1 + 1e-9 ? "over" : "ok");
const together = (l: readonly CheckStatus[]): CheckStatus => (l.includes("over") ? "over" : l.includes("unresolved") ? "unresolved" : "ok");
/** The worst of each kind of check. */
class Worst {
  readonly by = new Map<string, UpliftItem>();
  put(c: UpCheck, on: string, name: string) { const had = this.by.get(c.what); if (!had || (c.ratio ?? Infinity) > (had.ratio ?? Infinity)) this.by.set(c.what, { ...c, status: statusOf(c), on, case: name }); }
  list = (): UpliftItem[] => [...this.by.values()];
}

interface Ctx { readonly elements: Elements; readonly units: UnitSystem; readonly read: RoofUpliftRead; readonly s: RoofUpliftSettings; /** One case's forces as one net, N, up positive. */ readonly net: (f: CaseForces) => number; readonly fw: number; readonly fd: number; readonly find: (f: UpliftFinding) => void; readonly deps: Set<string>; readonly open: string[] }
type Solved = RoofUpliftRead["solved"][number];
/** One wind, whole: an uplift case, with the lateral system's wind where it is paired with it. */
interface Wind { readonly name: string; readonly solved: Solved; readonly lateral: { readonly caseId: string; readonly sense: "asStated" | "reversed"; readonly k: number } | null }

function readChecks(elements: Elements, read: RoofUpliftRead, units: UnitSystem): UpliftChecksRead {
  const findings: UpliftFinding[] = [], open: string[] = [], deps = new Set<string>(read.dependsOn);
  const s = read.settings;
  const empty = { id: read.id, uplift: read, lateral: null, chords: [], balance: [], members: [], footings: [], findings, open, dependsOn: [...deps] };
  if (!s || !read.solved.length) return empty;
  const f = s.basis === "asd" ? { w: 0.6, d: 0.6 } : { w: 1, d: 0.9 };
  const seen = new Set<string>();
  const ctx: Ctx = {
    elements, units, read, s, fw: f.w, fd: f.d, deps, open, net: (v) => f.w * v[W] + v[N] - f.d * v[D],
    find: (x) => { const k = `${x.code}|${x.message}`; if (!seen.has(k)) { seen.add(k); findings.push(x); } },
  };
  const { lateral, winds } = pairsOf(ctx);
  const { chords, balance } = lateral ? overturning(ctx, lateral, winds) : { chords: [], balance: [] };
  const members = membersUp(ctx);
  const footings = footingsUp(ctx, lateral, winds);
  if (!s.lateral) open.push("Shear walls' overturning: no lateral system is paired with this uplift.");
  const rank = { error: 0, warning: 1, info: 2 };
  findings.sort((a, b) => rank[a.severity] - rank[b.severity]);
  return { id: read.id, uplift: read, lateral, chords, balance, members, footings, findings, open, dependsOn: [...deps].filter((d) => d !== read.id && elements[d]).sort() };
}

/* ---------- which winds act together ---------- */
function pairsOf(ctx: Ctx): { readonly lateral: LateralSystemRead | null; readonly winds: Wind[] } {
  const { s, read, elements, find } = ctx, said = s.lateral;
  // A footing or a shear wall takes the main system's wind; a case that doesn't say which it is counts, and is asked about where it matters.
  const main = read.solved.filter((c) => c.method !== "components");
  const alone = (c: Solved): Wind => ({ name: c.name, solved: c, lateral: null });
  if (!said) return { lateral: null, winds: main.map(alone) };
  const el = elements[said.system], lateral = el && isLateralSystem(el) ? lateralSystemOf(elements, el, ctx.units) : null;
  ctx.deps.add(said.system);
  const bad = (code: string, message: string) => { find({ code, severity: "error", ids: [read.id, said.system], message }); return { lateral: null, winds: main.map(alone) }; };
  if (!lateral) return bad("lateral-lost", `${said.system} is not a lateral system in the model, so no overturning is added to the uplift.`);
  for (const d of lateral.dependsOn) ctx.deps.add(d);
  const level = lateral.settings.basis?.basis;
  if (!level) return bad("lateral-basis", `Lateral system ${lateral.id} doesn't say whether its forces are allowable stress or strength: they are not added to the uplift.`);
  if (level === "asd" && s.basis === "strength") return bad("lateral-basis", `Lateral system ${lateral.id} is at allowable stress and this uplift at strength: state both at one level.`);
  const k = level === s.basis ? 1 : 0.6, winds: Wind[] = [], paired = new Set<string>(), ways = new Set<string>();
  for (const p of said.pairs) {
    const solved = read.solved.find((c) => c.name === p.case);
    if (!solved) { find({ code: "pair-lost", severity: "error", ids: [read.id], message: `There is no uplift case ${p.case} to pair with ${lateral.id}'s wind.` }); continue; }
    if (solved.method === "components") { find({ code: "pair-components", severity: "error", ids: [read.id], message: `Case ${p.case} is a components pressure: it doesn't act with the shear walls' forces, so it is not added to them. Pair the main system's.` }); continue; }
    if (!solved.method) { find({ code: "pair-method", severity: "error", ids: [read.id], message: `Case ${p.case} doesn't say its method. Say directional or envelope if it is the main wind system's, so that it may be added to overturning.` }); continue; }
    const cases = lateral.cases.filter((c) => c.kind === "wind" && c.dir === p.direction);
    if (!cases.length) { find({ code: "pair-lost", severity: "error", ids: [read.id, lateral.id], message: `${lateral.id} states no wind in ${p.direction} to pair with case ${p.case}.` }); continue; }
    paired.add(p.case); ways.add(p.direction);
    for (const c of cases) for (const sense of ["asStated", "reversed"] as const) if (!p.sense || (p.sense === "stated") === (sense === "asStated")) winds.push({ name: `${p.case} with ${c.id}${sense === "reversed" ? " reversed" : ""}`, solved, lateral: { caseId: c.id, sense, k } });
  }
  for (const dir of new Set(lateral.cases.filter((c) => c.kind === "wind").map((c) => c.dir))) if (!ways.has(dir)) find({ code: "pair-missing", severity: "warning", ids: [read.id, lateral.id], message: `${lateral.id}'s wind in ${dir} is paired with no uplift case: chords that lift in it are not checked with the roof's uplift.` });
  if (!lateral.complete) find({ code: "lateral-incomplete", severity: "warning", ids: [read.id, lateral.id], message: `Lateral system ${lateral.id} has errors of its own: the overturning added here is only as good as it is.` });
  if (s.trusses) find({ code: "truss-wind", severity: "info", ids: [read.id], message: "The trusses' uplift is added to overturning as their supplier states it. Ask whether it is the main wind system's: a components value is larger and doesn't act with the shear walls." });
  return { lateral, winds: [...winds, ...main.filter((c) => !paired.has(c.name)).map(alone)] };
}

/* ---------- overturning with uplift ---------- */
const along = (s: LateralSegment, p: Vec2) => ((p.x - s.a.x) * (s.b.x - s.a.x) + (p.y - s.a.y) * (s.b.y - s.a.y)) / (Math.hypot(s.b.x - s.a.x, s.b.y - s.a.y) || 1);
/** The overturning's own part at a chord or footing in one wind, N, up positive. */
const couple = (v: { readonly asStated: number; readonly reversed: number; readonly dead: number }, w: Wind): number => (w.lateral ? -(v[w.lateral.sense] - v.dead) * w.lateral.k : 0);

function overturning(ctx: Ctx, lateral: LateralSystemRead, winds: readonly Wind[]): { readonly chords: ChordUplift[]; readonly balance: PairBalance[] } {
  const { s, read } = ctx, e = (lateral.settings.options.holdDownOffsetIn?.in ?? 0) * IN, chords: ChordUplift[] = [], paired = winds.filter((w) => w.lateral);
  const level = lateral.settings.basis?.basis;
  for (const seg of lateral.segments) {
    if (!seg.counted) continue;
    const arm = seg.lengthMm - 2 * e, wall = read.wall(seg.wallId);
    if (arm <= 0) continue;
    // What the path brings to this length of wall, at its base.
    const share = new Map<string, readonly [number, number]>();
    for (const c of read.solved) {
      let [start, end] = [0, 0];
      for (const l of wall ? c.result.walls.find((x) => x.id === seg.wallId)?.leaving ?? [] : []) {
        if (!wall) continue;
        const len = Math.hypot(wall.b.x - wall.a.x, wall.b.y - wall.a.y) || 1, x = along(seg, { x: wall.a.x + ((wall.b.x - wall.a.x) * l.station) / len, y: wall.a.y + ((wall.b.y - wall.a.y) * l.station) / len });
        if (x < -2 || x > seg.lengthMm + 2) continue;
        const up = ctx.net(l.load), taken = s.lateral?.upliftBy === "ties" ? Math.min(0, up) : up;
        end += (taken * (x - e)) / arm; start += (taken * (seg.lengthMm - e - x)) / arm;
      }
      share.set(c.name, [start, end]);
    }
    for (const which of ["start", "end"] as const) {
      const own = lateral.chords.filter((c) => c.from === `${seg.id}:${which}`), first = own[0];
      if (!first) continue;
      const forces: ChordUpliftForce[] = [];
      for (const w of paired) {
        // Wind across this wall doesn't tip it: that uplift is its studs' alone, and the joints have it.
        const c = own.find((x) => x.caseId === w.lateral?.caseId);
        if (!c || Math.abs(couple(c.vertical, w)) < LEAST_N) continue;
        const o = couple(c.vertical, w), u = share.get(w.solved.name)?.[which === "start" ? 0 : 1] ?? 0;
        forces.push({ name: w.name, kind: "wind", overturning: o, uplift: u, net: o + u });
      }
      // Seismic stands on its own, with the lateral system's own dead load, and only at the same level.
      if (level === s.basis) for (const id of new Set(own.filter((c) => /seismic/.test(c.caseId)).map((c) => c.caseId))) { const t = own.find((c) => c.caseId === id)?.tension ?? 0; forces.push({ name: id, kind: "seismic", overturning: t, uplift: 0, net: t }); }
      const worst = forces.reduce<ChordUpliftForce | null>((a, b) => (!a || b.net > a.net ? b : a), null);
      if (!worst) continue;
      const hd = lateral.settings.wallTypes[seg.typeId]?.holdDown, holdDown = hd && level === s.basis ? { n: hd.lb * LB_N, source: hd.source } : null;
      const status: CheckStatus = worst.net <= LEAST_N ? "ok" : !holdDown ? "unresolved" : worst.net > holdDown.n * (1 + 1e-9) ? "over" : "ok";
      chords.push({ chord: `${seg.id}:${which}`, segmentId: seg.id, wallId: seg.wallId, at: first.at, z: first.z, forces, worst, holdDown, status });
    }
  }
  const lb = (n: number) => quantityText(ctx.units, "force", n);
  const over = chords.filter((c) => c.status === "over").sort((a, b) => b.worst.net - a.worst.net), top = over[0];
  if (top) ctx.find({ code: "chord-over", severity: "warning", ids: [read.id, top.wallId], at: top.at, z: top.z, message: `${over.length} hold-down${over.length === 1 ? "" : "s"} short once the roof's uplift is added: ${top.chord} lifts ${lb(top.worst.net)} against ${lb(top.holdDown?.n ?? 0)} (${top.worst.name}).` });
  if (level !== s.basis) ctx.open.push("Seismic hold-down forces and the wall types' stated hold-downs: the lateral system is at strength level and this uplift at allowable stress, so they are not compared here.");
  if (s.lateral?.upliftBy === "hold_downs") ctx.open.push("The panels and nails that gather the studs' uplift to the hold-downs while they carry shear (SDPWS 4.4).");
  const balance = paired.map((w): PairBalance => {
    const applied = ctx.net(w.solved.result.equilibrium.applied) - ctx.net(w.solved.result.equilibrium.missing) - ctx.net(w.solved.result.equilibrium.handedOff);
    const at = pullsAt(ctx, lateral, w).reduce((t, p) => t + p.up, 0);
    return { name: w.name, applied, atFoundations: at, residual: applied - at };
  });
  return { chords, balance };
}

/* ---------- foundations ---------- */
interface Pull { readonly id: string; readonly at: Vec2; readonly z: number; /** N, up positive. */ readonly up: number }
/** Everything that pulls on the foundations in one wind, where it lands. */
function pullsAt(ctx: Ctx, lateral: LateralSystemRead | null, w: Wind): Pull[] {
  const out = w.solved.result.edges.filter((e) => e.toKind === "foundation").map((e): Pull => ({ id: e.to, at: e.at, z: e.z, up: ctx.net(e.load) }));
  if (lateral && w.lateral) for (const c of lateral.chords) if (c.caseId === w.lateral.caseId && c.to.kind === "foundation") {
    const ids = c.to.id.split("/");
    for (const id of ids) out.push({ id, at: c.at, z: c.z, up: couple(c.vertical, w) / ids.length });
  }
  return out;
}

/**
 * Each footing under each wind, as one rigid block (the footing module's own
 * soil pressure): it must weigh more than what pulls it up, stay on its soil,
 * and not slide. The dead load that came down the path is already in the
 * pulls, at the same factor as the footing's own weight.
 */
function footingsUp(ctx: Ctx, lateral: LateralSystemRead | null, winds: readonly Wind[]): FootingUplift[] {
  const { s, elements, find, read } = ctx, said = s.footings, by = new Map<string, Map<Wind, Pull[]>>();
  for (const w of winds) for (const p of pullsAt(ctx, lateral, w)) { const at = by.get(p.id) ?? new Map<Wind, Pull[]>(); by.set(p.id, at); (at.get(w) ?? at.set(w, []).get(w) as Pull[]).push(p); }
  const supports = frameSupportsOf({ elements }).footings, out: FootingUplift[] = [];
  for (const [id, cases] of by) {
    const el = elements[id], frame = supports.find((x) => x.id === id), label = frame?.label || id;
    const lifted = [...cases.values()].some((l) => l.some((p) => p.up > LEAST_N));
    if (!lifted) continue;
    if (!said) { out.push({ id, label, items: [], contact: null, status: "unresolved" }); continue; }
    const why = !el || !frame ? "it is not a footing this can read" : frame.outline ? "its outline is not a rectangle" : frame.pedestal ? "it is a pedestal: check it with the footing under it" : null;
    if (why || !el || !frame) { out.push({ id, label, items: [{ ...missing("held_down", "Held down", "statics", why ?? ""), status: "unresolved", on: label, case: "" }], contact: null, status: "unresolved" }); continue; }
    ctx.deps.add(id);
    const [lx, ly] = [frame.size.x / FT, frame.size.y / FT], thick = footingThicknessMm(elements, el), t = thick / FT, bottom = frame.topZMm - thick, th = (frame.rotationDeg * Math.PI) / 180;
    const weight = lx * ly * (t * said.concretePcf + (said.soilDepthFt ?? 0) * (said.soilPcf ?? 0));
    const worst = new Worst();
    let contact: number | null = 1;
    for (const [w, pulls] of cases) {
      const r = w.lateral ? lateral?.foundations.find((x) => x.caseId === w.lateral?.caseId && x.id === id) : undefined, turn = w.lateral ? (w.lateral.sense === "asStated" ? 1 : -1) * w.lateral.k : 0;
      const hx = ((r?.shearX ?? 0) * turn) / LB_N, hy = ((r?.shearY ?? 0) * turn) / LB_N, lever = (Math.max(frame.topZMm, ...pulls.map((p) => p.z)) - bottom) / FT;
      const [h1, h2] = [hx * Math.cos(th) + hy * Math.sin(th), -hx * Math.sin(th) + hy * Math.cos(th)];
      const up = pulls.reduce((n, p) => n + Math.max(0, p.up), 0) / LB_N, down = ctx.fd * weight + pulls.reduce((n, p) => n + Math.max(0, -p.up), 0) / LB_N, left = down - up;
      if (down > 0) worst.put(made("held_down", "Held down", up, down, "lb", `statics, ${ctx.fd} of the footing's weight`), label, w.name);
      if (left <= 0) { contact = 0; continue; }
      let [m1, m2] = [h1 * lever, h2 * lever];
      for (const p of pulls) { const dx = (p.at.x - frame.position.x) / FT, dy = (p.at.y - frame.position.y) / FT; m1 -= (p.up / LB_N) * (dx * Math.cos(th) + dy * Math.sin(th)); m2 -= (p.up / LB_N) * (-dx * Math.sin(th) + dy * Math.cos(th)); }
      const soil = rigidPressureLifted(left, m1, m2, lx, ly);
      // The load's distance from the middle against half the footing: 1 is on its edge.
      worst.put(made("stands", "Stands on its soil", Math.max((2 * Math.abs(m1)) / (left * lx), (2 * Math.abs(m2)) / (left * ly)), 1, "ratio", "rigid footing: the load stays over it"), label, w.name);
      if (contact !== null) contact = soil ? Math.min(contact, soil.contact) : null;
      if (s.basis === "asd" && soil?.stands !== false) worst.put(soil && said.allowablePsf ? made("soil", "Soil pressure", soil.max, said.allowablePsf, "psf", `the stated allowable, ${said.source}`) : missing("soil", "Soil pressure", "rigid footing", soil ? "state the allowable bearing pressure" : "its pressure did not settle"), label, w.name);
      const h = Math.hypot(h1, h2);
      if (h > 0.5) worst.put(said.friction && said.slidingFactor ? made("sliding", "Sliding", h * said.slidingFactor, said.friction * left, "lb", `stated friction, factor ${said.slidingFactor}`) : missing("sliding", "Sliding", "friction", "state the friction and the factor sliding must reach"), label, w.name);
    }
    const items = worst.list();
    out.push({ id, label, items, contact, status: together(items.map((i) => i.status)) });
  }
  if (!said && out.length) ctx.open.push(`Footings: ${out.length} pulled up, and no weight or soil values are stated to hold them.`);
  if (out.length) ctx.open.push("Each footing is taken alone, as one rigid block: the footings it runs into, a slab and the soil at its side are not counted. Its own bending as it gathers its weight to where it is pulled, and a stem wall between it and the wood, are for the foundation's own design.");
  if (said && s.basis === "strength") ctx.open.push("Soil pressure under the footings: an allowable pressure is compared at allowable stress, not at strength level.");
  for (const x of out) { const bad = x.items.find((i) => i.status === "over"); if (bad) find({ code: "footing-short", severity: "warning", ids: [read.id, x.id], message: `${x.label}: ${bad.label.toLowerCase()} is not met, ${(bad.ratio ?? 0).toFixed(2)} of what it has (${bad.case}).` }); }
  return out;
}

/* ---------- members bent and pulled the other way ---------- */
/** A member by its key, or by the name its pieces share: "RB1" for RB1-1p1 to RB1-2p3. */
const named = (n: SpanNode, name: string) => n.keys?.some((k) => k === name || (k.startsWith(name) && /^[-:]/.test(k.slice(name.length)))) ?? false;
const sectionText = (x: UpSection, u: UnitSystem) => `${x.plies > 1 ? `${x.plies} plies ` : ""}${fineLengthText(x.thicknessIn * IN, u)} x ${fineLengthText(x.depthIn * IN, u)}`;
/**
 * The members the uplift turns round, with the engineer's design values.
 * Every case counts here, components and cladding included: a rafter is a
 * component. A rafter's wind is square to it, over its sloped length; its
 * dead load is plumb.
 */
function membersUp(ctx: Ctx): MemberUplift[] {
  const { s, read, elements, units, find } = ctx, out: MemberUplift[] = [], covered = new Set<string>();
  const nds = ndsCodeOfRecord(elements);
  for (const id of ndsCodeOfRecordIds(elements)) ctx.deps.add(id);
  const spans = read.nodes.filter((n): n is SpanNode => n.kind === "span");
  const stop = !s.members?.length ? null : s.basis !== "asd" ? "Members are checked at allowable stress: state this uplift as asd." : !nds.ok ? nds.reason : nds.record.edition !== "2018" ? `Members bent up are checked to NDS 2018, and the project records NDS ${nds.record.edition}.` : null;
  if (stop) find({ code: "members-refused", severity: "error", ids: [read.id], message: stop });
  const say = (m: UpliftMemberCheck) => ("walls" in m.on ? `${m.on.part.replace("_", " ")} of ${m.on.walls.join(", ")}` : "posts" in m.on ? `posts of ${m.on.framing}` : `${m.on.members === "all" ? (m.on.role ?? "member").replace("_", " ") + "s" : m.on.members.join(", ")} of ${m.on.framing}`);
  for (const m of s.members ?? []) {
    const on = m.on, worst = new Worst();
    let count = 0;
    const turned = new Set<string>();
    if (stop) { out.push({ id: m.id, on: say(m), count: 0, turned: 0, items: [], status: "unresolved" }); continue; }
    const bent = (label: string, actions: ReturnType<typeof upActions>, spanIn: number, sec: UpSection, endLb: number, name: string) => {
      for (const c of upBending(actions, spanIn, sec, m, m.bottomBraceFt === undefined ? undefined : m.bottomBraceFt * 12, m.deflection)) worst.put(c, label, name);
      if (sec.plies > 1 && endLb > 0) worst.put(upPlies(endLb, sec.plies, m.pliesLb), label, name);
    };
    const needSection = () => { worst.put(missing("section", "Section", "", "state its section"), say(m), ""); };
    if ("members" in on) {
      const set = elements[on.framing], mine = spans.filter((n) => n.setId === on.framing && (!on.role || n.role === on.role) && (on.members === "all" || on.members.some((k) => named(n, k))));
      const roof = set && isRoofFraming(set) ? roofFramingOf(elements, set, units) : null, floor = set && isFloorFraming(set) ? floorFramingOf(elements, set, units) : null;
      const lost = on.members === "all" ? [] : on.members.filter((k) => !mine.some((n) => named(n, k)));
      if (!mine.length || lost.length) find({ code: "member-check-lost", severity: "error", ids: [read.id, on.framing], message: `Member check ${m.id}: ${lost.length ? lost.slice(0, 4).join(", ") : "nothing"} on ${on.framing}'s path, so ${lost.length ? "it is" : "nothing is"} not checked.` });
      for (const n of mine) {
        count += 1;
        covered.add(n.id);
        const r = roof?.members.find((x) => x.id === n.id), fl = floor?.members.find((x) => x.id === n.id), plies = n.keys?.length ?? 1, size = r?.size ?? fl?.size ?? "";
        const depth = r ? r.depthMm : fl ? fl.z1 - fl.z0 : null;
        const sec: UpSection | null = m.section ?? (/^\d+x\d+$/.test(size) && depth && n.widthMm ? { thicknessIn: n.widthMm / plies / IN, depthIn: depth / IN, plies } : null);
        for (const c of read.solved) {
          const got = c.result.spans.find((x) => x.id === n.id);
          if (!got) continue;
          const cos = 1 / Math.hypot(1, r?.slope ?? 0), { span, lengthIn } = upSpanOf(ctx, n, got, cos), a = upActions(span);
          if (a.moment <= 0 && a.overhangMoment <= 0) continue;
          turned.add(n.id);
          if (!sec) { needSection(); continue; }
          bent(`${n.label}, ${sectionText(sec, units)}`, a, lengthIn, sec, Math.max(ctx.net(got.reactionA), ctx.net(got.reactionB)) / LB_N, c.name);
        }
      }
    } else if ("posts" in on) {
      const mine = read.joints.filter((j) => j.kind === "post_top" && j.in === on.framing && (on.posts === "all" || on.posts.some((p) => j.id === `${on.framing}/${p}/top`)));
      if (!mine.length) find({ code: "member-check-lost", severity: "error", ids: [read.id, on.framing], message: `Member check ${m.id}: no such post of ${on.framing} is on the uplift's path.` });
      for (const j of mine) {
        count += 1; covered.add(j.id);
        if (j.worst.net <= LEAST_N) continue;
        turned.add(j.id);
        if (!m.section) { needSection(); continue; }
        for (const c of upTension(j.worst.net / LB_N, 1, m.section, m, 0, m.holeIn)) worst.put(c, j.label, j.worst.case);
      }
    } else for (const id of on.walls) {
      covered.add(`${id}|${on.part}`);
      const wall = read.wall(id);
      if (!wall) { find({ code: "member-check-lost", severity: "error", ids: [read.id, id], message: `Member check ${m.id}: ${id} is not a wall on the uplift's path.` }); continue; }
      if (on.part === "headers") for (const c of read.solved) for (const h of c.result.walls.find((x) => x.id === id)?.headers ?? []) {
        const a = upActions({ lengthIn: h.spanMm / IN, pli: 0, points: h.pointLoads.map((p) => ({ atIn: p.station / IN, lb: ctx.net(p.load) / LB_N })) });
        if (c === read.solved[0]) count += 1;
        if (a.moment <= 0) continue;
        turned.add(h.openingId);
        if (!m.section) { needSection(); continue; }
        bent(`${h.label}, ${sectionText(m.section, units)}`, a, h.spanMm / IN, m.section, Math.max(ctx.net(h.reactions[0]), ctx.net(h.reactions[1])) / LB_N, c.name);
      }
      else for (const j of read.joints.filter((x) => x.in === id && x.kind === "wall_top" && (on.part === "top_plate" ? !x.jamb : x.jamb === (on.part === "jambs")))) {
        count += 1;
        if (j.worst.net <= LEAST_N) continue;
        turned.add(j.id);
        if (!m.section) { needSection(); continue; }
        const lb = j.worst.net / LB_N;
        if (on.part === "top_plate") { if (m.studSpacingIn) for (const c of upPlate(lb, m.studSpacingIn, m.section, m)) worst.put(c, j.label, j.worst.case); else worst.put(missing("plate_bending", "Plate bent between studs", "NDS 2018 3.3", "state the studs' spacing"), j.label, j.worst.case); continue; }
        const face = ((m.facePsf ?? 0) * ctx.fw * (m.studSpacingIn ?? 0)) / 144;
        if (m.facePsf && !m.studSpacingIn) worst.put(missing("tension_and_bending", "Tension with bending", "NDS 2018 3.9.1", "state the width of wall each stud holds (studSpacingIn)"), j.label, j.worst.case);
        for (const c of upTension(lb, (wall.topZ - wall.baseZ) / IN, m.section, m, face, m.holeIn)) worst.put(c, j.label, j.worst.case);
      }
      if (/studs|jambs/.test(on.part) && m.facePsf === undefined) ctx.open.push(`Wind on the face of ${id}'s ${on.part} with their tension: none is stated.`);
    }
    const items = worst.list();
    out.push({ id: m.id, on: say(m), count, turned: turned.size, items, status: together(items.map((i) => i.status)) });
    const bad = items.filter((i) => i.status === "over").sort((a, b) => (b.ratio ?? 0) - (a.ratio ?? 0))[0];
    if (bad) find({ code: "member-over", severity: "warning", ids: [read.id, ...("walls" in on ? on.walls : [on.framing])], message: `Member check ${m.id}: ${bad.label.toLowerCase()} is ${(bad.ratio ?? 0).toFixed(2)} of what ${bad.on} can take, pulled up by ${bad.case}.` });
  }
  // What bends or is pulled up and nobody asked about.
  const left = new Map<string, number>(), add = (k: string) => left.set(k, (left.get(k) ?? 0) + 1);
  for (const n of spans) if (!covered.has(n.id) && read.solved.some((c) => { const g = c.result.spans.find((x) => x.id === n.id); return g && upActions(upSpanOf(ctx, n, g, 1).span).moment > 12; })) add(`members of ${n.setId} bent up`);
  for (const c of read.solved) for (const w of c.result.walls) for (const h of w.headers) if (!covered.has(`${w.id}|headers`) && Math.max(ctx.net(h.reactions[0]), ctx.net(h.reactions[1])) > LEAST_N && !covered.has(h.openingId)) { covered.add(h.openingId); add(`headers in ${w.id} bent up`); }
  for (const j of read.joints) if (j.worst.net > LEAST_N) {
    if (j.kind === "wall_top" && !covered.has(`${j.in}|${j.jamb ? "jambs" : "studs"}`)) add(`${j.jamb ? "jambs" : "stud lines"} of ${j.in} pulled up`);
    if (j.kind === "wall_top" && !j.jamb && !covered.has(`${j.in}|top_plate`)) add(`places on the top plate of ${j.in} pulled up`);
    if (j.kind === "post_top" && !covered.has(j.id)) add(`posts of ${j.in} pulled up`);
  }
  for (const [what, n] of left) ctx.open.push(`${n} ${what}, with no member check.`);
  return out;
}

/** One member's load in one case, square to it. */
function upSpanOf(ctx: Ctx, n: SpanNode, got: SpanResult, cos: number) {
  const plan = got.spanMm, over = Math.max(0, -(n.loaded?.[0] ?? 0)), loaded = Math.max(plan, n.loaded ? n.loaded[1] - n.loaded[0] : 0);
  const wind = (ctx.fw * got.applied[W] + got.applied[N]) / loaded, dead = (ctx.fd * got.applied[D]) / loaded;
  return {
    lengthIn: plan / cos / IN,
    span: { lengthIn: plan / cos / IN, pli: ((wind - dead * cos * cos) / LB_N) * IN, overhangIn: over / cos / IN, points: got.pointLoads.map((p) => ({ atIn: p.station / cos / IN, lb: (ctx.net(p.load) * cos) / LB_N })) },
  };
}

/** The combined forces a connector set checks a chord for, when this set works with its lateral system. */
export function chordUpliftOf(elements: Elements, el: BimElement | undefined, lateralId: string, units: UnitSystem = "imperial"): readonly ChordUplift[] | null {
  const r = el ? upliftChecksOf(elements, el, units) : null;
  return r?.lateral?.id === lateralId ? r.chords : null;
}
