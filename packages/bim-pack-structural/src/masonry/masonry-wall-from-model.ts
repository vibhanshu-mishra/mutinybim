// SPDX-License-Identifier: Apache-2.0
import { lengthText, levelOf, lineMeetingsOf, wallBodyProfile, type BimElement, type UnitSystem, type Vec2 } from "@permitzip/bim-kernel";
import { footingPlanOutline, footingTopMm } from "../bodies";
import { cfsWallFramingIndex } from "../cfs/cfs-wall-settings";
import { codeRecordFor, codeRecordIds, type CodeRecordRead } from "../code-record";
import { inputDigest } from "../json-parts";
import { isWallFooting, overFooting } from "../stem-walls";
import { framingSetsByWall, openingsOf } from "../wood-framing/wall-framing-from-model";
import { isComplete, type FramingFinding, type FramingOpeningInput } from "../wood-framing/wall-framing-members";
import { checkMasonryLintel, checkMasonryShearWall, checkMasonryWall, type MasonryResult } from "./masonry-strength";
import { rebarOf } from "./masonry-units";
import { BAR_END_COVER_IN, barLaps, layMasonryWall, type MasonryEnd, type MasonryWallResult } from "./masonry-wall-layout";
import { isMasonryWall, masonryWallIndex, readMasonryWallSettings, type MasonryWallSettings } from "./masonry-wall-settings";

/** A masonry wall set read against its model: blocks, bars, support, checks and what is open. Every view goes through here. */

type Elements = Readonly<Record<string, BimElement>>;
type Wall = BimElement & { kind: "wall" };

export const TMS402_RULE = "struct.masonry";
export const TMS402_IMPLEMENTED = [{ family: "tms402", edition: "2016", rule: TMS402_RULE }] as const;

export interface MasonryDesignRow {
  readonly target: string;
  readonly result: MasonryResult | null;
  readonly status: "ok" | "over" | "not_checked";
  readonly why: string;
}
/** Where the wall stands. Geometry only: whether what is under it is strong enough is that element's own check. */
export interface MasonrySupport { readonly id: string | null; readonly state: "supported" | "not_supported" | "unknown"; readonly why: string }
export interface MasonryQuantities {
  readonly units: readonly { readonly kind: string; readonly sizeIn: string; readonly pieces: number; readonly toOrder: number }[];
  readonly bars: readonly { readonly size: number; readonly pieces: number; readonly lengthFt: number; readonly laps: number; readonly lapFt: number; readonly weightLb: number; readonly toOrderFt: number }[];
  readonly mortarFt3: number; readonly mortarToOrderFt3: number;
  readonly groutFt3: number; readonly groutToOrderFt3: number;
  readonly anchors: number;
  /** Service weight of the laid wall, when the unit's and the grout's densities are stated. */
  readonly weightLb: number | null;
  readonly facePsf: number | null;
}
export interface MasonryWallRead extends MasonryWallResult {
  readonly id: string;
  readonly wallId: string | null;
  readonly settings: MasonryWallSettings;
  readonly code: CodeRecordRead;
  readonly design: readonly MasonryDesignRow[];
  readonly support: MasonrySupport;
  readonly quantities: MasonryQuantities;
  readonly choice: "none" | "current" | "stale";
  readonly digest: string;
  readonly dependsOn: readonly string[];
  readonly openings: readonly FramingOpeningInput[];
  /** The wall's base over its level. */
  readonly baseMm: number;
  readonly lengthMm: number;
  readonly toPlan: (u: number, v: number) => Vec2;
}

const memo = new WeakMap<BimElement, { elements: Elements; units: UnitSystem | undefined; read: MasonryWallRead }>();
export function masonryWallOf(elements: Elements, el: BimElement, units?: UnitSystem): MasonryWallRead | null {
  if (!isMasonryWall(el)) return null;
  const hit = memo.get(el);
  if (hit && hit.elements === elements && hit.units === units) return hit.read;
  const read = compute(elements, el, units);
  memo.set(el, { elements, units, read });
  return read;
}

const dirOf = (w: Wall) => { const x = w.end.x - w.start.x, y = w.end.y - w.start.y, l = Math.hypot(x, y); return l > 0 ? { x: x / l, y: y / l, l } : null; };
const wallAt = (elements: Elements, id: string | null | undefined): Wall | null => { const w = id ? elements[id] : undefined; return w?.kind === "wall" ? (w as Wall) : null; };

interface Heights { readonly baseMm: number; readonly topMm: number; readonly flat: boolean }
/** A wall's base and top over its own level. */
function heightsOf(wall: Wall): Heights {
  const p = wallBodyProfile(wall);
  const first = p?.[0];
  if (!p || !first) return { baseMm: 0, topMm: wall.height, flat: true };
  return { baseMm: first.baseMm, topMm: first.topMm, flat: p.every((q) => Math.abs(q.baseMm - first.baseMm) <= 0.5 && Math.abs(q.topMm - first.topMm) <= 0.5) };
}
const levelMm = (elements: Elements, el: BimElement): number => levelOf(elements, el)?.elevationMm ?? 0;

const SQUARE = Math.sin(Math.PI / 180);

/** What each end meets. Two masonry walls at a square corner interlock; anything else stops at a face. */
function endsOf(elements: Elements, wall: Wall, findings: FramingFinding[], say: (mm: number) => string): { start: MasonryEnd; end: MasonryEnd; tees: { otherId: string; atMm: number; masonry: boolean }[]; met: string[] } {
  const meetings = lineMeetingsOf(elements, wall.id);
  const index = masonryWallIndex(elements);
  const me = dirOf(wall);
  const met = [...(meetings?.atEnds ?? []), ...(meetings?.onFace ?? [])].map((m) => m.otherId);
  const out: Record<"start" | "end", MasonryEnd> = { start: { kind: "free" }, end: { kind: "free" } };
  if (!me) return { ...out, tees: [], met };
  const square = (o: Wall) => { const d = dirOf(o); return d !== null && Math.abs(me.x * d.x + me.y * d.y) <= SQUARE; };
  for (const which of ["start", "end"] as const) {
    const at = (meetings?.atEnds ?? []).filter((m) => m.end === which);
    const [m] = at;
    if (!m) continue;
    const other = wallAt(elements, m.otherId);
    if (at.length > 1) out[which] = { kind: "unsupported", reason: `${at.length} walls meet there (${at.map((x) => x.otherId).join(", ")})` };
    else if (!other || !square(other)) out[which] = { kind: "unsupported", reason: `it meets ${m.otherId} at something other than a square corner` };
    else {
      const masonry = index.has(other.id);
      const half = other.thickness / 2 / 25.4;
      if (m.otherEnd === null) out[which] = { kind: "stop", otherId: other.id, trimIn: half, joint: masonry };
      else if (!masonry) out[which] = { kind: "over", otherId: other.id, extendIn: half };
      else {
        const base = (w: Wall) => levelMm(elements, w) + heightsOf(w).baseMm;
        const step = base(other) - base(wall);
        if (Math.abs(step) > 0.5) { out[which] = { kind: "unsupported", reason: `masonry wall ${other.id} starts ${say(Math.abs(step))} ${step > 0 ? "higher" : "lower"}, so their courses can't be interlocked` }; continue; }
        const set = index.get(other.id)?.[0];
        const theirs = set ? readMasonryWallSettings(set).settings.layout : null;
        const mine = index.get(wall.id)?.[0];
        const ours = mine ? readMasonryWallSettings(mine).settings.layout : null;
        if (theirs && ours && theirs.unit.nominalThicknessIn !== ours.unit.nominalThicknessIn) findings.push({ code: "corner-units", severity: "warning", subject: which, message: `The corner with ${other.id} joins ${ours.unit.nominalThicknessIn} in and ${theirs.unit.nominalThicknessIn} in units: the pieces there are cut. Detail that corner.` });
        const high = (w: Wall) => { const h = heightsOf(w); return Math.floor((h.topMm - h.baseMm) / 203.2 + 1e-3); };
        const [mineHigh, theirsHigh] = [high(wall), high(other)];
        const beams = (l: typeof ours) => JSON.stringify((l?.bondBeams ?? []).map((b) => b.at).sort());
        if (mineHigh !== theirsHigh) findings.push({ code: "corner-heights", severity: "info", subject: which, message: `The corner with ${other.id} is shared for ${Math.min(mineHigh, theirsHigh)} courses: the higher wall carries on alone.` });
        else if (theirs && beams(theirs) !== beams(ours)) findings.push({ code: "corner-beams", severity: "warning", subject: which, message: `The bond beams of this wall and ${other.id} are in different courses, so they don't meet at the corner.` });
        else if ((ours?.bondBeams.length ?? 0) > 0) findings.push({ code: "corner-bars", severity: "info", subject: which, message: `Bent bars that carry the bond beams round the corner with ${other.id} are not laid out or counted.` });
        out[which] = { kind: "corner", otherId: other.id, otherThicknessIn: (theirs?.unit.nominalThicknessIn ?? other.thickness / 25.4 + 0.375) - 0.375, leads: mineHigh === theirsHigh ? wall.id < other.id : mineHigh > theirsHigh, otherCourses: theirsHigh };
      }
    }
  }
  const tees = (meetings?.onFace ?? []).flatMap((f) => {
    const other = wallAt(elements, f.otherId);
    if (!other) return [];
    const p = f.otherEnd === "start" ? other.start : other.end;
    return [{ otherId: other.id, atMm: (p.x - wall.start.x) * me.x + (p.y - wall.start.y) * me.y, masonry: index.has(other.id) }];
  }).sort((a, b) => a.atMm - b.atMm);
  return { ...out, tees, met };
}

function supportOf(elements: Elements, wall: Wall, h: Heights, id: string | undefined, startMm: number, endMm: number, halfMm: number, toPlan: (u: number, v: number) => Vec2, say: (mm: number) => string): MasonrySupport {
  if (!id) return { id: null, state: "unknown", why: "No footing or wall under it is declared." };
  const under = elements[id];
  if (!under) return { id, state: "not_supported", why: `${id}, declared under it, is not in the model.` };
  const base = levelMm(elements, wall) + h.baseMm;
  const footing = isWallFooting(under);
  const lower = wallAt(elements, id);
  if (!footing && !lower) return { id, state: "unknown", why: `${id} is a ${under.kind.replace(/_/g, " ")}: only a footing or a wall is read as its support.` };
  const top = footing ? footingTopMm(elements, under) : lower ? levelMm(elements, lower) + heightsOf(lower).topMm : null;
  if (top === null) return { id, state: "unknown", why: `The top of ${id} can't be read.` };
  if (Math.abs(base - top) > 2) return { id, state: "not_supported", why: `The wall's base is ${say(Math.abs(base - top))} ${base > top ? "above" : "below"} the top of ${id}.` };
  const inside = (p: Vec2): boolean => {
    if (footing) { const o = footingPlanOutline(under); return o ? overFooting(o, p) : false; }
    const d = lower ? dirOf(lower) : null;
    if (!lower || !d) return false;
    const dx = p.x - lower.start.x, dy = p.y - lower.start.y;
    const along = dx * d.x + dy * d.y, across = Math.abs(dy * d.x - dx * d.y);
    return across <= lower.thickness / 2 + 1 && along >= -halfMm - 1 && along <= d.l + halfMm + 1;
  };
  const n = Math.max(2, Math.ceil((endMm - startMm) / 600));
  for (let i = 0; i <= n; i++) for (const v of [-halfMm, halfMm]) if (!inside(toPlan(startMm + ((endMm - startMm) * i) / n, v))) return { id, state: "not_supported", why: `Part of the wall runs past ${id}.` };
  return { id, state: "supported", why: `Stands on ${id} over its whole length. The strength of ${id} is not checked here.` };
}

const NO_QUANTITIES: MasonryQuantities = { units: [], bars: [], mortarFt3: 0, mortarToOrderFt3: 0, groutFt3: 0, groutToOrderFt3: 0, anchors: 0, weightLb: null, facePsf: null };

function quantitiesOf(r: MasonryWallResult, s: MasonryWallSettings): MasonryQuantities {
  const l = s.layout;
  if (!l || !r.units.length) return NO_QUANTITIES;
  const waste = l.wastePct ?? { units: 0, mortar: 0, grout: 0, bars: 0 };
  const more = (n: number, pct: number) => n * (1 + pct / 100);
  const t = l.unit.nominalThicknessIn;
  const groups = new Map<string, { kind: string; sizeIn: string; pieces: number }>();
  const add = (kind: string, sizeIn: string) => { const k = `${kind}|${sizeIn}`; const was = groups.get(k); groups.set(k, { kind, sizeIn, pieces: (was?.pieces ?? 0) + 1 }); };
  for (const u of r.units) {
    const half = u.lengthIn < 8;
    // A cut piece takes a whole unit: what is left of it is not counted as another piece.
    if (u.kind === "cut") add(`cut from a ${u.trough ? "trough" : u.cutFrom === "half" ? "half" : "standard"} unit`, `${t} x 8 x ${u.cutFrom === "half" ? 8 : 16}`);
    else add(u.kind.replace(/_/g, " "), `${t} x 8 x ${half ? 8 : 16}`);
  }
  const bySize = new Map<number, { size: number; pieces: number; lengthFt: number; laps: number; lapFt: number; weightLb: number }>();
  for (const b of r.bars) {
    const bar = b.size === null ? null : rebarOf(b.size);
    if (!bar) continue;
    const laps = l.longestBarFt && l.lapIn && l.lapIn < l.longestBarFt * 12 ? barLaps(b.lengthIn, l.longestBarFt * 12, l.lapIn) : 0;
    const lapFt = (laps * (l.lapIn ?? 0)) / 12;
    const was = bySize.get(bar.size) ?? { size: bar.size, pieces: 0, lengthFt: 0, laps: 0, lapFt: 0, weightLb: 0 };
    bySize.set(bar.size, { size: bar.size, pieces: was.pieces + 1 + laps, lengthFt: was.lengthFt + b.lengthIn / 12, laps: was.laps + laps, lapFt: was.lapFt + lapFt, weightLb: was.weightLb + bar.weightLbPerFt * (b.lengthIn / 12 + lapFt) });
  }
  const groutFt3 = r.grout.reduce((n, g) => n + g.ft3, 0);
  const core = t - 0.375 - 2 * l.unit.faceShellIn;
  const unitFt3 = r.units.reduce((n, u) => {
    const high = 8 - l.jointIn;
    const webs = Math.min(3, Math.max(2, Math.round((u.lengthIn / 16) * 3))) * l.unit.webIn * core * (u.trough ? high / 2 : high);
    return n + (2 * l.unit.faceShellIn * high * u.lengthIn + webs) / 1728;
  }, 0);
  const weightLb = l.unit.densityPcf && l.groutPcf ? unitFt3 * l.unit.densityPcf + (r.mortarFt3 + groutFt3) * l.groutPcf : null;
  const faceFt2 = r.units.reduce((n, u) => n + ((u.lengthIn + l.jointIn) * 8) / 144, 0);
  return {
    units: [...groups.values()].sort((a, b) => a.kind.localeCompare(b.kind) || a.sizeIn.localeCompare(b.sizeIn)).map((g) => ({ ...g, toOrder: Math.ceil(more(g.pieces, waste.units) - 1e-9) })),
    bars: [...bySize.values()].sort((a, b) => a.size - b.size).map((b) => ({ ...b, toOrderFt: more(b.lengthFt + b.lapFt, waste.bars) })),
    mortarFt3: r.mortarFt3, mortarToOrderFt3: more(r.mortarFt3, waste.mortar), groutFt3, groutToOrderFt3: more(groutFt3, waste.grout), anchors: r.bars.filter((b) => b.role === "anchor").length,
    weightLb, facePsf: weightLb === null || !(faceFt2 > 0) ? null : weightLb / faceFt2,
  };
}

function compute(elements: Elements, el: BimElement, units: UnitSystem | undefined): MasonryWallRead {
  const { settings, problems } = readMasonryWallSettings(el);
  const say = (mm: number) => lengthText(mm, units ?? "imperial");
  const code = codeRecordFor(elements, "tms402", TMS402_RULE, TMS402_IMPLEMENTED);
  const findings: FramingFinding[] = problems.map((p, i) => ({ code: "bad-setting", severity: "error", subject: String(i), message: `A stored masonry setting can't be read: ${p}.` }));
  const base = {
    id: el.id, wallId: settings.wallId, settings, code, design: [], support: { id: null, state: "unknown" as const, why: "" }, quantities: NO_QUANTITIES, choice: "none" as const, digest: "", openings: [], baseMm: 0, lengthMm: 0,
    units: [], bars: [], grout: [], lintels: [], bondBeams: [], mortarFt3: 0, courses: 0, startMm: 0, endMm: 0,
    toPlan: (u: number, v: number): Vec2 => ({ x: u, y: v }), dependsOn: [...(settings.wallId ? [settings.wallId] : []), ...codeRecordIds(elements, "tms402")],
  };
  const fail = (why: string, message: string, more: readonly string[] = []): MasonryWallRead => {
    const all: FramingFinding[] = [...findings, { code: why, severity: "error", message }];
    return { ...base, findings: all, complete: false, dependsOn: [...base.dependsOn, ...more] };
  };
  const l = settings.layout;
  if (!settings.wallId) return fail("no-wall", "This masonry names no wall.");
  const wall = wallAt(elements, settings.wallId);
  if (!wall) return fail("wall-missing", `Wall ${settings.wallId} is not in the model. Delete this masonry or point it at a wall.`);
  if (!l) return fail("no-layout", "State the masonry's units, grouting, bars and bearing classification.");
  const framed = framingSetsByWall(elements).get(wall.id)?.[0]?.id ?? cfsWallFramingIndex(elements).get(wall.id)?.setIds[0];
  if (framed) return fail("framed-wall", `Wall ${wall.id} is already framed in studs by ${framed}. Delete one of them, or draw the framed part as its own wall.`, [framed]);
  const first = masonryWallIndex(elements).get(wall.id)?.[0];
  if (first && first.id !== el.id) return fail("duplicate-set", `Wall ${wall.id} is already built by ${first.id}. This set lays nothing: delete it.`, [first.id]);
  const dir = dirOf(wall);
  if (!dir || (wall.placement && wall.placement.kind !== "line")) return fail("unsupported-wall", `Wall ${wall.id} is not a straight wall: not laid.`);
  const h = heightsOf(wall);
  if (!h.flat) return fail("unsupported-profile", `Wall ${wall.id} has a sloped or stepped top or base: not laid. Draw each step as its own wall.`);

  const openings = openingsOf(elements, wall);
  const known = new Set(openings.map((o) => o.id));
  for (const id of new Set([...Object.keys(l.openings), ...Object.keys(settings.design?.lintels ?? {})])) {
    if (id !== "*" && !known.has(id)) findings.push({ code: "orphan-override", severity: "warning", openingId: id, message: `The masonry names opening ${id}, which is no longer in wall ${wall.id}.` });
  }
  const ends = endsOf(elements, wall, findings, say);
  const heightMm = h.topMm - h.baseMm;
  const laid = layMasonryWall({ lengthMm: dir.l, heightMm, thicknessMm: wall.thickness, openings, start: ends.start, end: ends.end, tees: ends.tees, layout: l, ...(units ? { unitSystem: units } : {}) });
  findings.push(...laid.findings);
  if (l.unit.status === "unverified") findings.push({ code: "unit-unverified", severity: "info", message: `The unit's shells and webs are not verified against its maker: ${l.unit.source}.` });
  const toPlan = (u: number, v: number): Vec2 => ({ x: wall.start.x + dir.x * u - dir.y * v, y: wall.start.y + dir.y * u + dir.x * v });

  const support = laid.units.length ? supportOf(elements, wall, h, l.supportId, laid.startMm, laid.endMm, ((l.unit.nominalThicknessIn - 0.375) * 25.4) / 2, toPlan, say) : base.support;
  if (support.state === "not_supported") findings.push({ code: "support", severity: "error", message: `The masonry of wall ${wall.id} is not on its support. ${support.why}` });
  else if (support.state === "unknown") findings.push({ code: "support-unknown", severity: "warning", message: `What carries the masonry of wall ${wall.id} is not established. ${support.why}` });

  // The framed wall above, declared, meets the masonry's top.
  if (l.aboveId) {
    const above = wallAt(elements, l.aboveId);
    if (!above) findings.push({ code: "above-missing", severity: "error", subject: "above", message: `Wall ${l.aboveId}, declared on top of the masonry, is not in the model.` });
    else {
      const gap = levelMm(elements, above) + heightsOf(above).baseMm - (levelMm(elements, wall) + h.topMm);
      const a = dirOf(above);
      const off = (p: Vec2) => Math.abs((p.y - wall.start.y) * dir.x - (p.x - wall.start.x) * dir.y);
      if (Math.abs(gap) > 2) findings.push({ code: "above-gap", severity: "error", subject: "above", message: `Wall ${above.id} is ${say(Math.abs(gap))} ${gap > 0 ? "above" : "below"} the top of the masonry it stands on.` });
      if (!a || Math.max(off(above.start), off(above.end)) + above.thickness / 2 > wall.thickness / 2 + 1) findings.push({ code: "above-off", severity: "warning", subject: "above", message: `Wall ${above.id} overhangs the masonry under it. Verify its bearing.` });
      for (const low of openings) if ((low.sillMm + low.heightMm) >= heightMm - 1) for (const high of openingsOf(elements, above)) {
        const at = a ? (above.start.x + a.x * high.centerMm - wall.start.x) * dir.x + (above.start.y + a.y * high.centerMm - wall.start.y) * dir.y : 0;
        if (high.sillMm <= 1 && Math.abs(at - low.centerMm) < (low.widthMm + high.widthMm) / 2) findings.push({ code: "opening-crosses", severity: "warning", incomplete: true, openingId: low.id, message: `Opening ${low.mark || low.id} runs up through the joint between the masonry and wall ${above.id}. Verify that detail.` });
      }
      if (!l.anchors) findings.push({ code: "no-anchors", severity: "warning", subject: "above", message: `Wall ${above.id} stands on the masonry and no anchor bolts are stated.` });
    }
  }

  const design = designRows(settings, laid, openings, heightMm, code);
  // The code and support ids are read again on every change; the acceptance follows what the checks use.
  const digest = inputDigest([l, { ...settings.design, acceptedFor: undefined }, dir.l, heightMm, openings, ends.start, ends.end, code.ok ? code.record.edition : code.state]);
  const accepted = settings.design?.acceptedFor;
  const choice = !accepted ? "none" : accepted === digest ? "current" : "stale";
  if (choice === "stale") findings.push({ code: "choice-stale", severity: "warning", message: `The masonry of wall ${wall.id} was accepted for other loads or geometry. Check it again.` });
  for (const row of design) {
    if (row.status === "over") findings.push({ code: "design-over", severity: "error", subject: row.target, message: `${row.target} does not meet a check: ${row.why}.` });
    else if (row.status === "not_checked") findings.push({ code: "design-open", severity: "warning", subject: row.target, message: `${row.target} is not fully checked: ${row.why}` });
  }
  if (!settings.design) findings.push({ code: "no-loads", severity: "info", message: `No loads are stated for wall ${wall.id}'s masonry, so its strength is not checked.` });
  const neighbours = ends.met.flatMap((id) => [id, ...(masonryWallIndex(elements).get(id) ?? []).map((e) => e.id)]);
  return {
    ...base, ...laid, findings, complete: isComplete(findings.filter((f) => f.code !== "design-over")), design, support, quantities: quantitiesOf(laid, settings), choice, digest, openings, baseMm: h.baseMm, lengthMm: dir.l, toPlan,
    dependsOn: [...new Set([...base.dependsOn, ...openings.map((o) => o.id), ...neighbours, ...(l.supportId ? [l.supportId] : []), ...(l.aboveId ? [l.aboveId, ...openingsOf(elements, wallAt(elements, l.aboveId) ?? wall).map((o) => o.id)] : [])])].filter((id) => id !== el.id),
  };
}

const IN = 25.4;
function designRows(s: MasonryWallSettings, r: MasonryWallResult, openings: readonly FramingOpeningInput[], heightMm: number, code: CodeRecordRead): MasonryDesignRow[] {
  const { layout: l, design: d } = s;
  if (!l || !d || !r.units.length) return [];
  const row = (target: string, make: (() => MasonryResult | { readonly refused: string }) | string): MasonryDesignRow => {
    const none = (why: string): MasonryDesignRow => ({ target, result: null, status: "not_checked", why });
    if (!code.ok) return none(code.reason);
    if (typeof make === "string") return none(make);
    const out = make();
    if ("refused" in out) return none(out.refused);
    const over = out.checks.filter((c) => c.status === "over");
    if (over.length) return { target, result: out, status: "over", why: over.map((c) => `${c.label.toLowerCase()}${c.ratio === null || !Number.isFinite(c.ratio) ? "" : ` at ${c.ratio.toFixed(2)}`}`).join(", ") };
    const left = out.checks.find((c) => c.status === "not_checked");
    return left ? { target, result: out, status: "not_checked", why: `${left.label}: ${left.how}` } : { target, result: out, status: "ok", why: `worst ratio ${(out.worst ?? 0).toFixed(2)}` };
  };
  const heightFt = heightMm / 304.8;
  const words = { combination: d.combination, loadSource: d.loadSource };
  const rows: MasonryDesignRow[] = [];
  const v = l.vertical;
  const lap = l.lapIn === undefined ? {} : { lapIn: l.lapIn };
  if (d.wall) {
    const w = d.wall;
    rows.push(row("Wall, each foot out of plane", v ? () => checkMasonryWall({
      unit: l.unit, material: d.material, grout: l.grout, bar: v.size, spacingIn: v.spacingIn, ...lap, heightFt, ...w, ...words,
    }) : "No vertical bars are stated, and unreinforced masonry is not covered."));
    // Bars beside an opening also take the wind that lands on it. That strip is the engineer's to state.
    if (openings.length) rows.push(row("Wall strips beside openings", "The wind and load an opening sheds to the strips beside it are not worked out here."));
  }
  const first = r.startMm;
  for (const g of d.segments) {
    const from = first + g.fromIn * IN, to = first + g.toIn * IN;
    const hit = openings.find((o) => o.centerMm - o.widthMm / 2 < to - 1 && o.centerMm + o.widthMm / 2 > from + 1);
    const top = l.bondBeams.map((b) => (b.at === "top" ? r.courses * 8 : b.at)).sort((a, b) => a - b);
    const gaps = top.map((z, i) => z - (top[i - 1] ?? 0));
    const beam = l.bondBeams[0];
    const inside = r.bars.filter((b) => b.z0 <= 1 && ["vertical", "jamb", "end", "corner"].includes(b.role) && (b.u0 + b.u1) / 2 > from && (b.u0 + b.u1) / 2 < to && b.size !== null);
    rows.push(row(`Segment ${g.name}, in plane`, to > r.endMm + 1 || g.toIn - g.fromIn < 16 ? `It is not a length of this wall: ${g.fromIn} to ${g.toIn} in.` : hit ? `Opening ${hit.mark || hit.id} is inside it. State the lengths between openings.` : !inside.length ? "No vertical bars stand in it." : () => checkMasonryShearWall({
      unit: l.unit, material: d.material, grout: l.grout, lengthIn: g.toIn - g.fromIn, heightFt, bars: inside.map((b) => ({ atIn: ((b.u0 + b.u1) / 2 - from) / IN, size: b.size ?? 0 })),
      ...(beam ? { horizontal: { size: Math.min(...l.bondBeams.map((b) => b.bars.size)), count: Math.min(...l.bondBeams.map((b) => b.bars.count)), spacingIn: Math.max(...gaps) } } : {}),
      axialLb: g.axialLb, shearLb: g.shearLb, momentLbFt: g.momentLbFt, type: g.type, ...(g.ductilityAxialLb === undefined ? {} : { ductilityAxialLb: g.ductilityAxialLb }), ...(g.frictionMu === undefined ? {} : { frictionMu: g.frictionMu }), ...words,
    })));
  }
  for (const p of r.lintels) {
    // Its bottom bars are lapped only where they are longer than the longest bar bought.
    const lapped = l.longestBarFt !== undefined && r.bars.some((b) => b.role === "lintel" && b.openingId === p.openingId && b.lengthIn > (l.longestBarFt ?? 0) * 12);
    const load = d.lintels[p.openingId] ?? d.lintels["*"];
    rows.push(row(`Lintel over ${p.mark}`, load ? () => checkMasonryLintel({
      unit: l.unit, material: d.material, clearSpanIn: p.clearIn, depthIn: p.depthIn, barDepthIn: p.barDepthIn, bar: p.bars.size, count: p.bars.count, bearingIn: Math.min(...p.bearingIn), endCoverIn: BAR_END_COVER_IN, ...(lapped ? lap : {}),
      uniformPlf: load.uniformPlf, lateralSupportIn: load.lateralSupportIn ?? p.clearIn, ...(load.service ? { service: load.service } : {}), ...words,
    }) : "State the load along this lintel."));
  }
  return rows;
}

/** What the wall is made of as boxes in its own frame: shells and webs, grout, and bars. */
export function masonrySolids(read: MasonryWallRead): { readonly outline: readonly Vec2[]; readonly z0: number; readonly z1: number; readonly key: string; readonly part: "unit" | "grout" | "bar" }[] {
  const l = read.settings.layout;
  if (!l) return [];
  const [shell, web] = [l.unit.faceShellIn * IN, l.unit.webIn * IN];
  const at = (u0: number, u1: number, v0: number, v1: number): Vec2[] => [read.toPlan(u0, v0), read.toPlan(u1, v0), read.toPlan(u1, v1), read.toPlan(u0, v1)];
  const out: { outline: Vec2[]; z0: number; z1: number; key: string; part: "unit" | "grout" | "bar" }[] = [];
  const put = (key: string, part: "unit" | "grout" | "bar", u0: number, u1: number, v0: number, v1: number, z0: number, z1: number) => out.push({ key, part, outline: at(u0, u1, v0, v1), z0: read.baseMm + z0, z1: read.baseMm + z1 });
  for (const b of read.units) {
    put(b.key, "unit", b.u0, b.u1, b.v0, b.v0 + shell, b.z0, b.z1);
    put(b.key, "unit", b.u0, b.u1, b.v1 - shell, b.v1, b.z0, b.z1);
    if (b.trough) continue;
    const mid = (b.u0 + b.u1) / 2;
    for (const u of b.lengthIn > 12 ? [b.u0, mid - web / 2, b.u1 - web] : [b.u0, b.u1 - web]) put(b.key, "unit", u, u + web, b.v0 + shell, b.v1 - shell, b.z0, b.z1);
  }
  for (const g of read.grout) put(g.key, "grout", g.u0, g.u1, g.v0, g.v1, g.z0, g.z1);
  for (const b of read.bars) put(b.key, "bar", b.u0, b.u1, b.v0, b.v1, b.z0, b.z1);
  return out;
}
