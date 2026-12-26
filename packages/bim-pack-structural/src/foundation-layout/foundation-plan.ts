// SPDX-License-Identifier: Apache-2.0
import { clipPolygonToConvex, fineLengthText, signedPolygonArea, type UnitSystem, type Vec2 } from "@permitzip/bim-kernel";
import { computeButt } from "../footing-butt";

/**
 * A house's footings, stem walls, pads and pedestals under the walls and
 * columns an engineer names, as plain geometry. Nothing here reads a model or
 * decides what bears: a wall not named gets nothing, and every size and
 * elevation is stated. Where strips meet, one runs through and the others butt
 * to it, so no concrete is counted twice. A junction this can't lay is an
 * error, never a guess.
 */

export interface FoundationWall { readonly id: string; readonly label: string; readonly start: Vec2; readonly end: Vec2; readonly thicknessMm: number; /** Its base, as an elevation. */ readonly baseMm: number }
export interface FoundationColumn { readonly id: string; readonly label: string; readonly at: Vec2; readonly rotationDeg: number; readonly baseMm: number }
export interface StripSize { readonly widthMm: number; readonly thicknessMm: number; readonly topMm: number; /** Past a free end of the wall's line. Left out, as far as past its sides. */ readonly endMm?: number }
export interface StemSize { readonly thicknessMm: number }
export interface PadSize { readonly widthMm: number; readonly depthMm: number; readonly thicknessMm: number; readonly topMm: number }
export interface PedestalSize { readonly widthMm: number; readonly depthMm: number; readonly round?: boolean }

export interface FoundationPlanInputs {
  readonly walls: readonly { readonly wall: FoundationWall; readonly strip: StripSize; readonly stem?: StemSize }[];
  /** `pad` null: the column stands on a named wall's strip. */
  readonly columns: readonly { readonly column: FoundationColumn; readonly pad: PadSize | null; readonly pedestal?: PedestalSize }[];
  readonly unitSystem?: UnitSystem;
}

export interface PlannedStrip extends StripSize { readonly hostId: string; readonly wallThicknessMm: number; readonly start: Vec2; readonly end: Vec2; /** 0 up to 180: a strip has no front. */ readonly rotationDeg: number; readonly lengthMm: number; readonly outline: readonly Vec2[]; /** Hosts of the strips and pads it butts to. */ readonly buttsTo: readonly string[]; readonly volumeMm3: number }
export interface PlannedStem { readonly hostId: string; readonly start: Vec2; readonly end: Vec2; readonly thicknessMm: number; readonly heightMm: number; readonly baseMm: number; readonly volumeMm3: number }
export interface PlannedPad extends PadSize { readonly hostId: string; readonly at: Vec2; readonly rotationDeg: number; readonly outline: readonly Vec2[]; readonly volumeMm3: number }
export interface PlannedPedestal extends PedestalSize { readonly hostId: string; readonly at: Vec2; readonly rotationDeg: number; readonly baseMm: number; readonly heightMm: number; readonly volumeMm3: number }
export interface PlannedJoint { readonly kind: "corner" | "tee" | "cross" | "in_line" | "pad" | "over"; readonly between: readonly [string, string]; readonly through: string | null; /** The second's top over the first's. */ readonly stepMm: number }
export interface FoundationFinding { readonly severity: "error" | "warning" | "info"; readonly code: string; readonly ids: readonly string[]; readonly message: string }
export interface FoundationPlan {
  readonly strips: readonly PlannedStrip[]; readonly stems: readonly PlannedStem[]; readonly pads: readonly PlannedPad[]; readonly pedestals: readonly PlannedPedestal[];
  readonly joints: readonly PlannedJoint[]; readonly findings: readonly FoundationFinding[];
  /** No error: it can be laid. */
  readonly complete: boolean;
  readonly concreteMm3: { readonly strips: number; readonly stems: number; readonly pads: number; readonly pedestals: number; readonly total: number };
}

const TOL = 1;
/** To a ten-thousandth of a millimetre, so 24 in is stored as 609.6 and reads back the same from a file. */
const tidy = (n: number): number => Math.round(n * 1e4) / 1e4 + 0;
const tidyPoint = (p: Vec2): Vec2 => ({ x: tidy(p.x), y: tidy(p.y) });
const tidySize = <T extends object>(size: T): T => Object.fromEntries(Object.entries(size).map(([k, v]) => [k, typeof v === "number" ? tidy(v) : v])) as T;
const SQUARE = Math.sin(Math.PI / 180);
const AREA = 100;
const sub = (a: Vec2, b: Vec2): Vec2 => ({ x: a.x - b.x, y: a.y - b.y });
const dot = (a: Vec2, b: Vec2): number => a.x * b.x + a.y * b.y;
const cross = (a: Vec2, b: Vec2): number => a.x * b.y - a.y * b.x;
const along = (p: Vec2, d: Vec2, t: number): Vec2 => ({ x: p.x + d.x * t, y: p.y + d.y * t });
const areaOf = (p: readonly Vec2[]): number => Math.abs(signedPolygonArea(p));
const overlap = (a: readonly Vec2[], b: readonly Vec2[]): number => (clipPolygonToConvex(a, b).length < 3 ? 0 : areaOf(clipPolygonToConvex(a, b)));
/** Counter-clockwise, as the clip needs. */
const band = (a: Vec2, d: Vec2, t0: number, t1: number, half: number): Vec2[] => {
  const n = { x: -d.y, y: d.x };
  return [along(along(a, d, t0), n, -half), along(along(a, d, t1), n, -half), along(along(a, d, t1), n, half), along(along(a, d, t0), n, half)];
};
const rect = (c: Vec2, w: number, h: number, deg: number): Vec2[] => { const r = (deg * Math.PI) / 180; const d = { x: Math.cos(r), y: Math.sin(r) }; return band(c, d, -w / 2, w / 2, h / 2); };

interface Line { readonly wallMm: number; readonly id: string; readonly label: string; readonly a: Vec2; readonly d: Vec2; readonly len: number; readonly size: StripSize; readonly ext: number; t0: number; t1: number; stem0: number; stem1: number; fixed0: boolean; fixed1: boolean }

export function planFoundation(input: FoundationPlanInputs): FoundationPlan {
  const say = (mm: number) => fineLengthText(mm, input.unitSystem ?? "imperial");
  const findings: FoundationFinding[] = [];
  const add = (severity: FoundationFinding["severity"], code: string, ids: readonly string[], message: string) => { findings.push({ severity, code, ids, message }); };
  const joints: PlannedJoint[] = [];
  const names = new Map([...input.walls.map((w) => w.wall), ...input.columns.map((c) => c.column)].map((h) => [h.id, h.label]));
  const name = (id: string) => names.get(id) ?? id;

  const lines: Line[] = [];
  for (const { wall, strip } of input.walls) {
    const v = sub(wall.end, wall.start);
    const len = Math.hypot(v.x, v.y);
    if (!(len > TOL)) { add("error", "no-length", [wall.id], `${wall.label} has no length.`); continue; }
    if (strip.widthMm < wall.thicknessMm - 0.5) add("error", "strip-narrow", [wall.id], `The ${say(strip.widthMm)} strip under ${wall.label} is narrower than the wall.`);
    const ext = strip.endMm ?? Math.max(0, (strip.widthMm - wall.thicknessMm) / 2);
    lines.push({ wallMm: wall.thicknessMm, id: wall.id, label: wall.label, a: wall.start, d: { x: v.x / len, y: v.y / len }, len, size: strip, ext, t0: -ext, t1: len + ext, stem0: 0, stem1: len, fixed0: false, fixed1: false });
  }
  if (new Set(input.walls.map((w) => w.wall.id)).size !== input.walls.length || new Set(input.columns.map((c) => c.column.id)).size !== input.columns.length) add("error", "named-twice", [], "A wall or column is named twice.");

  // Straight runs that carry on from one wall to the next.
  const pairs = lines.flatMap((p, i) => lines.slice(i + 1).map((q) => [p, q] as const));
  const raw = (l: Line) => band(l.a, l.d, -l.ext, l.len + l.ext, l.size.widthMm / 2);
  for (const [p, q] of pairs) {
    if (Math.abs(cross(p.d, q.d)) > SQUARE) continue;
    if (overlap(raw(p), raw(q)) < AREA && Math.abs(cross(sub(q.a, p.a), p.d)) > TOL) continue;
    const ends = [dot(sub(q.a, p.a), p.d), dot(sub(along(q.a, q.d, q.len), p.a), p.d)] as const;
    const [near, far] = ends[0] <= ends[1] ? ends : [ends[1], ends[0]];
    const gap = Math.max(near - p.len, -far);
    if (gap > p.ext + q.ext) continue;
    if (gap < -TOL && Math.abs(cross(sub(q.a, p.a), p.d)) > TOL) { add("error", "side-by-side", [p.id, q.id], `The strips under ${p.label} and ${q.label} overlap side by side. Give one strip to the pair, or make them narrower.`); continue; }
    if (gap < -TOL) { add("error", "same-line", [p.id, q.id], `${p.label} and ${q.label} run over each other.`); continue; }
    // They meet halfway across any gap. Neither runs past.
    const after = near - p.len >= -far;
    const mid = Math.max(0, gap) / 2;
    if (after) { p.t1 = p.len + mid; p.fixed1 = true; } else { p.t0 = -mid; p.fixed0 = true; }
    const qStart = dot(q.d, p.d) > 0 === after;
    if (qStart) { q.t0 = -mid; q.fixed0 = true; } else { q.t1 = q.len + mid; q.fixed1 = true; }
    const step = q.size.topMm - p.size.topMm;
    joints.push({ kind: "in_line", between: [p.id, q.id], through: null, stepMm: step });
    if (Math.abs(step) > TOL) {
      const clear = Math.abs(step) >= (step > 0 ? q : p).size.thicknessMm - TOL;
      add("warning", "step", [p.id, q.id], `The footing steps ${say(Math.abs(step))} between ${p.label} and ${q.label}. The two strips end at the step${clear ? " and don't touch" : ""}: detail the step.`);
    }
  }

  // Corners, tees and crossings.
  const edges: { a: string; b: string }[] = [];
  for (const [p, q] of pairs) {
    const c = cross(p.d, q.d);
    if (Math.abs(c) <= SQUARE || overlap(raw(p), raw(q)) < AREA) continue;
    if (Math.abs(dot(p.d, q.d)) > SQUARE) { add("error", "not-square", [p.id, q.id], `${p.label} and ${q.label} don't meet at a right angle. Only square junctions are laid.`); continue; }
    const step = q.size.topMm - p.size.topMm;
    const tp = cross(sub(q.a, p.a), q.d) / c;
    const tq = cross(sub(q.a, p.a), p.d) / c;
    const where = (l: Line, t: number, o: Line): "start" | "end" | "mid" => { const reach = o.size.widthMm / 2 + l.ext + TOL; return t < reach && t <= l.len / 2 ? "start" : t > l.len - reach ? "end" : "mid"; };
    const [wp, wq] = [where(p, tp, q), where(q, tq, p)];
    const kind = wp === "mid" && wq === "mid" ? "cross" : wp === "mid" || wq === "mid" ? "tee" : "corner";
    if (Math.abs(step) > TOL) {
      const [low, high] = step > 0 ? [p, q] : [q, p];
      if (high.size.topMm - high.size.thicknessMm < low.size.topMm - TOL) { add("error", "top-differs", [p.id, q.id], `The strips under ${p.label} and ${q.label} meet with tops ${say(Math.abs(step))} apart. Give them one top here, and step the footing along a straight run.`); continue; }
      joints.push({ kind: "over", between: [p.id, q.id], through: null, stepMm: step });
      add("warning", "passes-over", [p.id, q.id], `The strip under ${high.label} passes over the one under ${low.label} without touching it. Verify what it bears on there.`);
      continue;
    }
    const run = (l: Line, w: "start" | "end" | "mid", t: number, o: Line) => {
      if (w === "mid") return;
      const past = kind === "corner" ? o.size.widthMm / 2 : 0;
      if (w === "start") { l.stem0 = Math.min(l.stem0, t); if (!l.fixed0) l.t0 = kind === "corner" ? Math.min(l.t0, t - past) : t; } else { l.stem1 = Math.max(l.stem1, t); if (!l.fixed1) l.t1 = kind === "corner" ? Math.max(l.t1, t + past) : t; }
    };
    run(p, wp, tp, q);
    run(q, wq, tq, p);
    joints.push({ kind, between: [p.id, q.id], through: null, stepMm: 0 });
    edges.push({ a: p.id, b: q.id });
  }

  const outlines = new Map(lines.map((l) => [l.id, band(l.a, l.d, l.t0, l.t1, l.size.widthMm / 2)]));
  // Pads, and what runs into them.
  const pads: PlannedPad[] = [];
  const pedestals: PlannedPedestal[] = [];
  for (const { column: c, pad, pedestal } of input.columns) {
    const on = lines.filter((l) => overlap(rect(c.at, 2, 2, 0), outlines.get(l.id) ?? []) > 3);
    let topMm: number | null = null;
    if (pad) {
      topMm = pad.topMm;
      const outline = rect(c.at, pad.widthMm, pad.depthMm, c.rotationDeg);
      const hit = pads.find((o) => overlap(outline, o.outline) > AREA);
      if (hit) add("error", "pads-overlap", [hit.hostId, c.id], `The pads under ${name(hit.hostId)} and ${c.label} overlap. Design one footing for both and draw it.`);
      for (const l of lines) {
        const strip = outlines.get(l.id) ?? [];
        if (overlap(outline, strip) < AREA) continue;
        const step = pad.topMm - l.size.topMm;
        if (Math.abs(step) > TOL) {
          const [lowTop, highBottom] = step > 0 ? [l.size.topMm, pad.topMm - pad.thicknessMm] : [pad.topMm, l.size.topMm - l.size.thicknessMm];
          if (highBottom < lowTop - TOL) { add("error", "top-differs", [l.id, c.id], `The pad under ${c.label} and the strip under ${l.label} overlap with tops ${say(Math.abs(step))} apart. Give them one top.`); continue; }
          add("warning", "passes-over", [l.id, c.id], `The pad under ${c.label} and the strip under ${l.label} cross at different heights without touching.`);
          continue;
        }
        joints.push({ kind: "pad", between: [l.id, c.id], through: c.id, stepMm: 0 });
        edges.push({ a: l.id, b: c.id });
      }
      pads.push({ ...tidySize(pad), hostId: c.id, at: c.at, rotationDeg: c.rotationDeg, outline, volumeMm3: areaOf(outline) * pad.thicknessMm });
    } else if (on[0]) {
      topMm = on[0].size.topMm;
      add("warning", "on-strip", [c.id, on[0].id], `${c.label} stands on the strip under ${on[0].label}. Its concentrated load is not checked.`);
    } else add("error", "no-strip", [c.id], `${c.label} is said to stand on a strip, and none is laid under it.`);
    if (topMm === null) continue;
    const gap = c.baseMm - topMm;
    if (gap < -TOL) add("error", "base-low", [c.id], `${c.label} starts ${say(-gap)} below the top of its footing.`);
    else if (pedestal && gap <= TOL) add("error", "no-room", [c.id], `${c.label} already stands on its footing, so there is no room for a pedestal.`);
    else if (!pedestal && gap > TOL) add("error", "gap", [c.id], `${c.label} starts ${say(gap)} above its footing. State a pedestal, or raise the footing.`);
    else if (pedestal) {
      const plan = pedestal.round ? (Math.PI * pedestal.widthMm ** 2) / 4 : pedestal.widthMm * pedestal.depthMm;
      if (pad && (pedestal.widthMm > pad.widthMm + 0.5 || pedestal.depthMm > pad.depthMm + 0.5)) add("error", "pedestal-wide", [c.id], `The pedestal under ${c.label} is wider than its pad.`);
      pedestals.push({ ...tidySize(pedestal), hostId: c.id, at: c.at, rotationDeg: c.rotationDeg, baseMm: tidy(topMm), heightMm: tidy(gap), volumeMm3: plan * gap });
    }
  }

  // A corner that lies wholly inside a pad: both strips butt to the pad, and there is nothing left between them.
  const inPad = new Map<string, string>();
  for (const e of edges) {
    const [a, b] = [outlines.get(e.a), outlines.get(e.b)];
    if (!a || !b) continue;
    const both = clipPolygonToConvex(a, b);
    const pad = pads.find((p) => both.length >= 3 && overlap(both, p.outline) >= areaOf(both) - AREA && edges.some((x) => x.a === e.a && x.b === p.hostId) && edges.some((x) => x.a === e.b && x.b === p.hostId));
    if (pad) inPad.set(`${e.a}|${e.b}`, pad.hostId);
  }
  const live = edges.filter((e) => !inPad.has(`${e.a}|${e.b}`));

  // At every junction one footing runs through. Pads always do; the longest strip of each group leads.
  const through = new Map<string, boolean>(pads.map((p) => [p.hostId, true]));
  const next = new Map<string, string[]>();
  for (const e of live) { next.set(e.a, [...(next.get(e.a) ?? []), e.b]); next.set(e.b, [...(next.get(e.b) ?? []), e.a]); }
  const spread = (from: readonly string[]) => {
    const queue = [...from];
    for (let id = queue.shift(); id !== undefined; id = queue.shift()) for (const o of next.get(id) ?? []) if (!through.has(o)) { through.set(o, !through.get(id)); queue.push(o); }
  };
  spread(pads.map((p) => p.hostId));
  for (const l of [...lines].sort((p, q) => q.t1 - q.t0 - (p.t1 - p.t0) || (p.id < q.id ? -1 : 1))) if (next.has(l.id) && !through.has(l.id)) { through.set(l.id, true); spread([l.id]); }
  for (const e of live) if (through.get(e.a) === through.get(e.b)) add("error", "no-through", [e.a, e.b], `The footings under ${name(e.a)} and ${name(e.b)} can't be butted: around this junction no choice of through strips works. Join them with building.joinFootings, or draw one outline.`);

  const padOf = new Map(pads.map((p) => [p.hostId, p]));
  const strips = lines.map((l): PlannedStrip => {
    const outline = outlines.get(l.id) ?? [];
    const buttsTo = through.get(l.id) === false ? [...new Set((next.get(l.id) ?? []).filter((o) => through.get(o)))].sort() : [];
    const cut = computeButt({
      strip: { outline, thicknessMm: l.size.thicknessMm, topMm: l.size.topMm, stepped: false }, tolMm: TOL,
      pads: buttsTo.map((id) => { const p = padOf.get(id); const o = lines.find((x) => x.id === id); return { id, outline: p?.outline ?? outlines.get(id) ?? null, thicknessMm: p?.thicknessMm ?? o?.size.thicknessMm ?? null, topMm: p?.topMm ?? o?.size.topMm ?? null, stepped: false, exists: true }; }),
    });
    return { ...tidySize(l.size), hostId: l.id, wallThicknessMm: l.wallMm, start: tidyPoint(along(l.a, l.d, l.t0)), end: tidyPoint(along(l.a, l.d, l.t1)), rotationDeg: tidy((Math.atan2(l.d.y, l.d.x) * 180) / Math.PI + 360) % 180, lengthMm: tidy(l.t1 - l.t0), outline, buttsTo, volumeMm3: cut.volumeMm3 };
  });

  // Stem walls fill from the strip to the wall, on the wall's own line, and meet where the walls do.
  const stems: PlannedStem[] = [];
  for (const { wall, strip, stem } of input.walls) {
    const l = lines.find((x) => x.id === wall.id);
    if (!l) continue;
    const gap = wall.baseMm - strip.topMm;
    if (gap < -TOL) add("error", "base-low", [wall.id], `${wall.label} starts ${say(-gap)} below the top of its footing.`);
    else if (!stem && gap > TOL) add("error", "gap", [wall.id], `${wall.label} starts ${say(gap)} above its footing. State a stem wall, or raise the footing.`);
    else if (stem && gap <= TOL) add("info", "no-stem", [wall.id], `${wall.label} already stands on its footing, so no stem wall is laid under it.`);
    else if (stem) {
      if (stem.thicknessMm > strip.widthMm + 0.5) add("error", "stem-wide", [wall.id], `The stem wall under ${wall.label} is wider than its strip.`);
      if (stem.thicknessMm < wall.thicknessMm - 0.5) add("warning", "stem-thin", [wall.id], `The stem wall under ${wall.label} is thinner than the wall it carries.`);
      stems.push({ hostId: wall.id, start: tidyPoint(along(l.a, l.d, l.stem0)), end: tidyPoint(along(l.a, l.d, l.stem1)), thicknessMm: tidy(stem.thicknessMm), heightMm: tidy(gap), baseMm: tidy(strip.topMm), volumeMm3: (l.stem1 - l.stem0) * stem.thicknessMm * gap });
    }
  }
  // A tee's stem runs to the other's center line, and a crossing passes through it: counted once.
  const stemOf = new Map(stems.map((s) => [s.hostId, s]));
  let shared = 0;
  for (const j of joints) {
    const [a, b] = [stemOf.get(j.between[0]), stemOf.get(j.between[1])];
    if (!a || !b || (j.kind !== "tee" && j.kind !== "cross")) continue;
    shared += a.thicknessMm * b.thicknessMm * Math.min(a.heightMm, b.heightMm) * (j.kind === "tee" ? 0.5 : 1);
  }
  for (const p of pedestals) for (const s of stems) {
    const v = sub(s.end, s.start), len = Math.hypot(v.x, v.y);
    if (len > TOL && overlap(rect(p.at, p.widthMm, p.depthMm, p.rotationDeg), band(s.start, { x: v.x / len, y: v.y / len }, 0, len, s.thicknessMm / 2)) > AREA) add("warning", "pedestal-stem", [p.hostId, s.hostId], `The pedestal under ${name(p.hostId)} and the stem wall under ${name(s.hostId)} overlap, and that concrete is counted in both. Detail them as one.`);
  }

  const sum = (xs: readonly { readonly volumeMm3: number }[]) => xs.reduce((n, x) => n + x.volumeMm3, 0);
  const mm3 = { strips: sum(strips), stems: sum(stems) - shared, pads: sum(pads), pedestals: sum(pedestals) };
  return {
    strips, stems, pads, pedestals, findings, complete: !findings.some((f) => f.severity === "error"),
    joints: joints.map((j) => (j.through || j.kind === "in_line" || j.kind === "over" ? j : { ...j, through: inPad.get(j.between.join("|")) ?? (through.get(j.between[0]) ? j.between[0] : j.between[1]) })),
    concreteMm3: { ...mm3, total: mm3.strips + mm3.stems + mm3.pads + mm3.pedestals },
  };
}
