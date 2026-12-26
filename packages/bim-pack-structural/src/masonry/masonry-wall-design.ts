// SPDX-License-Identifier: Apache-2.0
import type { CodeRecordRead } from "../code-record";
import type { FramingOpeningInput } from "../wood-framing/wall-framing-members";
import { checkMasonryDowels, checkMasonryLintel, checkMasonryShearWall, checkMasonryWall, checkPrecastLintel, masonryDevelopmentIn, type MasonryResult } from "./masonry-strength";
import { masonryNotApplicable, movementJointsLaid, type MasonryCheckedPart } from "./masonry-applicability";
import { rebarOf } from "./masonry-units";
import { BAR_END_COVER_IN, type MasonryEnd, type MasonryWallResult } from "./masonry-wall-layout";
import type { MasonrySeparateItem, MasonryWallSettings } from "./masonry-wall-settings";

/**
 * What of a masonry wall is checked, and what isn't. The wall, the strips
 * beside its openings, each stated segment, each lintel and the dowels get a
 * row. What this can't work out is a named item, open until the engineer says
 * where it is worked out. Nothing left out reads as passed.
 *
 * Horizontal bars count in shear only as they are laid: a bond beam counts for
 * a segment when it runs its whole length, and the spacing is the greatest
 * height with no bar, from the base to the top of the wall.
 */

const IN = 25.4;
const COURSE = 8;

export interface MasonryDesignRow {
  readonly target: string;
  readonly result: MasonryResult | null;
  readonly status: "ok" | "over" | "not_checked";
  readonly why: string;
}
/** Something this can't work out, and where the engineer says it is worked out. */
export interface MasonryOpenItem { readonly item: MasonrySeparateItem; readonly label: string; readonly status: "stated" | "open"; readonly why: string }
export interface MasonryDesignRead {
  readonly rows: readonly MasonryDesignRow[];
  readonly items: readonly MasonryOpenItem[];
  /** Whether the strength work is finished. Apart from whether the wall could be laid. */
  readonly engineering: "none" | "open" | "over" | "complete";
}

const ITEMS: Readonly<Record<MasonrySeparateItem, readonly [label: string, open: string]>> = {
  base: ["What is under the wall, and how the dowels hold in it", "the support's own strength, its bars and the dowels' embedment are not worked out"],
  top: ["The connection at the wall's top, across it and against uplift", "the wall is checked as held at its top, and nothing here holds it"],
  anchors: ["Anchor bolts in the masonry", "their strength in tension and shear is not worked out"],
  movement_joints: ["Movement joints", "where they go, or that none are needed, is not worked out"],
  lateral: ["The building's lateral system", "no load along the wall is stated: say whether this wall is part of it"],
};

export interface HorizontalBars { readonly size: number; readonly count: number; readonly spacingIn: number; readonly fromTopIn: number; readonly hooked?: boolean }

/** The horizontal bars that cross a length of wall end to end, inches from the wall's start point. Null when none does. */
export function horizontalOver(r: Pick<MasonryWallResult, "bondBeams" | "courses">, fromIn: number, toIn: number, ends: { readonly start: MasonryEnd; readonly end: MasonryEnd }, wall: Span, opts: { readonly beamHooks?: boolean | undefined; readonly developIn: (size: number) => number }): HorizontalBars | null {
  const tol = 0.1;
  const heights: number[] = [];
  const hooked: (boolean | undefined)[] = [];
  let weakest: { size: number; count: number; area: number } | null = null;
  for (const b of r.bondBeams) {
    // Round a corner the bars are one with the bent bars there, on the courses the other wall leads too.
    const bent = (e: MasonryEnd) => e.kind === "corner" && e.bent === true && (e.otherBeams ?? []).includes(b.course - 1);
    const reach = (e: MasonryEnd) => (bent(e) && e.kind === "corner" ? e.otherThicknessIn + 0.375 + BAR_END_COVER_IN : BAR_END_COVER_IN) + tol;
    const run = b.runs.map(([s, e]): Span => [s / IN, e / IN]).find(([s, e]) => s <= fromIn + (Math.abs(fromIn - wall[0]) < tol ? reach(ends.start) : BAR_END_COVER_IN + tol) && e >= toIn - (Math.abs(toIn - wall[1]) < tol ? reach(ends.end) : BAR_END_COVER_IN + tol));
    if (!run) continue;
    heights.push((b.course - 0.5) * COURSE);
    const area = (rebarOf(b.bars.size)?.areaIn2 ?? 0) * b.bars.count;
    if (!weakest || area < weakest.area) weakest = { size: b.bars.size, count: b.bars.count, area };
    // An end is held by a stated hook, a bent bar round the corner, or by running on past the segment.
    const held = (past: number, atWallEnd: boolean, e: MasonryEnd): boolean | undefined => (past >= opts.developIn(b.bars.size) || (atWallEnd && bent(e)) ? true : opts.beamHooks);
    hooked.push(held(fromIn - run[0], Math.abs(fromIn - wall[0]) < tol, ends.start), held(run[1] - toIn, Math.abs(toIn - wall[1]) < tol, ends.end));
  }
  if (!weakest) return null;
  const top = r.courses * COURSE;
  const at = [0, ...heights.sort((a, b) => a - b), top];
  const hook = hooked.includes(false) ? false : hooked.includes(undefined) ? undefined : true;
  return { size: weakest.size, count: weakest.count, spacingIn: Math.max(...at.slice(1).map((z, i) => z - (at[i] ?? 0))), fromTopIn: top - (at[at.length - 2] ?? 0), ...(hook === undefined ? {} : { hooked: hook }) };
}

type Span = readonly [number, number];
export interface WallStrip { readonly name: string; readonly fromIn: number; readonly toIn: number; /** What it carries against a plain strip as wide. */ readonly share: number }

/** The strips beside openings: each takes its own width and half of the opening. A pier no wider than the strip takes half of the opening on both sides. */
export function stripsBeside(openings: readonly { readonly mark: string; readonly span: Span }[], wall: Span, widthIn: number): WallStrip[] {
  const holes: { marks: string[]; a: number; b: number }[] = [];
  for (const o of [...openings].sort((x, y) => x.span[0] - y.span[0])) {
    const last = holes[holes.length - 1];
    if (last && o.span[0] < last.b) { last.b = Math.max(last.b, o.span[1]); last.marks.push(o.mark); } else holes.push({ marks: [o.mark], a: o.span[0], b: o.span[1] });
  }
  const out: WallStrip[] = [];
  for (let i = 0; i <= holes.length; i++) {
    const [left, right] = [holes[i - 1], holes[i]];
    const from = left?.b ?? wall[0], to = right?.a ?? wall[1];
    const long = to - from;
    if (long <= 0) continue;
    const names = [left, right].flatMap((h) => (h ? [h.marks.join(" and ")] : []));
    const halves = [left, right].reduce((n, h) => n + (h ? (h.b - h.a) / 2 : 0), 0);
    if (long <= 2 * widthIn && left && right) out.push({ name: `Pier between ${names.join(" and ")}`, fromIn: from, toIn: to, share: (long + halves) / long });
    else {
      const w = Math.min(widthIn, long);
      if (left) out.push({ name: `Strip after ${left.marks.join(" and ")}`, fromIn: from, toIn: from + w, share: (w + (left.b - left.a) / 2) / w });
      if (right) out.push({ name: `Strip before ${right.marks.join(" and ")}`, fromIn: to - w, toIn: to, share: (w + (right.b - right.a) / 2) / w });
    }
  }
  return out;
}

export interface MasonryDesignInput { readonly settings: MasonryWallSettings; readonly laid: MasonryWallResult; readonly openings: readonly FramingOpeningInput[]; readonly heightMm: number; readonly code: CodeRecordRead; readonly start: MasonryEnd; readonly end: MasonryEnd }

export function designMasonryWall({ settings: s, laid: r, openings, heightMm, code, start, end }: MasonryDesignInput): MasonryDesignRead {
  const { layout: l, design: d } = s;
  if (!l || !r.units.length) return { rows: [], items: [], engineering: "none" };
  const items = (Object.keys(ITEMS) as MasonrySeparateItem[]).filter((item) => (item === "anchors" ? r.bars.some((b) => b.role === "anchor") : item === "lateral" ? !d?.segments.length : true)).map((item): MasonryOpenItem => {
    const where = d?.separately[item] ?? (item === "movement_joints" ? movementJointsLaid(r, l) : undefined);
    const [label, open] = ITEMS[item];
    return { item, label, status: where ? "stated" : "open", why: where ?? open };
  });
  if (!d) return { rows: [], items, engineering: "none" };
  const row = (target: string, make: (() => MasonryResult | { readonly refused: string }) | string, part: MasonryCheckedPart = { kind: "wall" }): MasonryDesignRow => {
    const none = (why: string): MasonryDesignRow => ({ target, result: null, status: "not_checked", why });
    if (!code.ok) return none(code.reason);
    const unfit = masonryNotApplicable(r, l, part);
    if (unfit) return none(unfit);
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
  const face: Span = [r.startMm / IN, r.endMm / IN];
  const standing = r.bars.filter((b) => b.z0 <= 1 && ["vertical", "jamb", "end", "corner"].includes(b.role) && b.size !== null);
  const full = standing.filter((b) => b.z1 > (r.courses - 1) * COURSE * IN);
  const mid = (b: { u0: number; u1: number }) => (b.u0 + b.u1) / 2 / IN;
  const w = d.wall;
  const bare = "No vertical bars are stated, and unreinforced masonry is not covered.";
  rows.push(row("Wall, each foot out of plane", !w ? "State the load down and across the wall." : !v ? bare : () => checkMasonryWall({
    unit: l.unit, material: d.material, grout: l.grout, bar: v.size, spacingIn: v.spacingIn, ...lap, heightFt, ...w, ...words,
  })));
  if (openings.length) {
    const marks = openings.map((o) => ({ mark: o.mark || o.id, span: [(o.centerMm - o.widthMm / 2) / IN, (o.centerMm + o.widthMm / 2) / IN] as Span }));
    if (!d.strips || !w || !v) rows.push(row("Wall strips beside openings", !w ? "State the load down and across the wall." : !v ? bare : "What an opening sheds goes to the strips beside it. State the width of strip that takes it, in strips."));
    else for (const p of stripsBeside(marks, face, d.strips.widthIn)) {
      const inside = full.filter((b) => mid(b) > p.fromIn && mid(b) < p.toIn);
      const wide = p.toIn - p.fromIn, k = p.share;
      rows.push(row(p.name, !inside.length ? "No bar runs its full height." : wide / inside.length < 8 ? "Its bars are closer than one to a cell." : () => checkMasonryWall({
        unit: l.unit, material: d.material, grout: l.grout, bar: v.size, spacingIn: Math.min(120, wide / inside.length), ...lap, heightFt, ends: w.ends, eccentricityIn: w.eccentricityIn,
        axialPlf: w.axialPlf * k, wallPsf: w.wallPsf * k, transversePsf: w.transversePsf * k, ...(w.ductilityAxialPlf === undefined ? {} : { ductilityAxialPlf: w.ductilityAxialPlf * k }),
        ...(w.service ? { service: { axialPlf: w.service.axialPlf * k, wallPsf: w.service.wallPsf * k, transversePsf: w.service.transversePsf * k } } : {}), ...words,
      }), { kind: "strip", over: [p.fromIn, p.toIn] }));
    }
  }
  const develop = (size: number) => {
    const bar = rebarOf(size);
    return bar ? masonryDevelopmentIn(bar, d.material.fyPsi, d.material.fmPsi, Math.max(0.5, (l.unit.nominalThicknessIn - 0.375) / 2 - l.unit.faceShellIn)) : Infinity;
  };
  const dowelled = r.bars.some((b) => b.role === "dowel");
  for (const g of d.segments) {
    const from = face[0] + g.fromIn, to = face[0] + g.toIn;
    const hit = openings.find((o) => (o.centerMm - o.widthMm / 2) / IN < to - 0.05 && (o.centerMm + o.widthMm / 2) / IN > from + 0.05);
    const inside = full.filter((b) => mid(b) > from && mid(b) < to);
    const horizontal = horizontalOver(r, from, to, { start, end }, face, { beamHooks: l.beamHooks, developIn: develop });
    rows.push(row(`Segment ${g.name}, in plane`, to > face[1] + 0.05 || g.toIn - g.fromIn < 16 ? `It is not a length of this wall: ${g.fromIn} to ${g.toIn} in.` : hit ? `Opening ${hit.mark || hit.id} is inside it. State the lengths between openings.` : !inside.length ? "No vertical bars stand in it." : () => checkMasonryShearWall({
      unit: l.unit, material: d.material, grout: l.grout, lengthIn: g.toIn - g.fromIn, heightFt, bars: inside.map((b) => ({ atIn: mid(b) - from, size: b.size ?? 0 })),
      ...(horizontal ? { horizontal } : {}),
      axialLb: g.axialLb, shearLb: g.shearLb, momentLbFt: g.momentLbFt, type: g.type, ...(g.ductilityAxialLb === undefined ? {} : { ductilityAxialLb: g.ductilityAxialLb }), ...(g.frictionMu === undefined ? {} : { frictionMu: g.frictionMu }), ...words,
    }), { kind: "segment", over: [from, to] }));
  }
  if (v) {
    const dw = l.dowels;
    rows.push(row("Dowels at the base", !dw || !dowelled ? "No dowels are laid, so no bar crosses the base." : standing.some((b) => !r.bars.some((x) => x.role === "dowel" && x.key.slice(1) === b.key.slice(1).split(":")[0])) ? "Some bars have no dowel." : () => checkMasonryDowels({ unit: l.unit, material: d.material, bar: v.size, dowel: dw.size, projectIn: dw.projectIn })));
  }
  for (const p of r.lintels) {
    // Its bottom bars are lapped only where they are longer than the longest bar bought.
    const lapped = l.longestBarFt !== undefined && r.bars.some((b) => b.role === "lintel" && b.openingId === p.openingId && b.lengthIn > (l.longestBarFt ?? 0) * 12);
    const load = d.lintels[p.openingId] ?? d.lintels["*"];
    const [bars, made] = [p.bars, p.made];
    const bearing = { clearSpanIn: p.clearIn, bearingIn: Math.min(...p.bearingIn), groutedBearingIn: Math.min(...p.groutedIn) };
    rows.push(row(`Lintel over ${p.mark}`, !load ? "State the load along this lintel."
      : made.type === "precast" ? () => checkPrecastLintel({ unit: l.unit, material: d.material, ...bearing, uniformPlf: load.uniformPlf, capacityPlf: made.capacityPlf, source: `${made.product}: ${made.source}` })
        : !bars ? "Its bars are not stated." : () => checkMasonryLintel({
          unit: l.unit, material: d.material, ...bearing, depthIn: p.depthIn, barDepthIn: p.barDepthIn, bar: bars.size, count: bars.count, endCoverIn: BAR_END_COVER_IN, ...(made.hooked ? { hooked: true } : {}), ...(lapped ? lap : {}),
          uniformPlf: load.uniformPlf, lateralSupportIn: load.lateralSupportIn ?? p.clearIn, ...(load.service ? { service: load.service } : {}), ...words,
        }), { kind: "lintel", over: [p.u0 / IN, p.u1 / IN] }));
  }
  const engineering = rows.some((x) => x.status === "over") ? "over" : rows.some((x) => x.status !== "ok") || items.some((i) => i.status === "open") ? "open" : "complete";
  return { rows, items, engineering };
}
