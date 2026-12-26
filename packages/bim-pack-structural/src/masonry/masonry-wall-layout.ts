// SPDX-License-Identifier: Apache-2.0
import { fineLengthText, type UnitSystem } from "@permitzip/bim-kernel";
import { isComplete, type FramingFinding, type FramingOpeningInput } from "../wood-framing/wall-framing-members";
import { CELL_IN, cellSize, COURSE_IN, hookLengthIn, rebarOf, type MasonryUnit, type MasonryUnitKind } from "./masonry-units";

/**
 * Lays one straight masonry wall in running bond, in the wall's own frame:
 * u along it from its start point, v across it from its centre, z up from its
 * base. Units, bars, grout and anchors, each with a key that stays with its
 * place in the wall. Nothing is chosen here: a lintel, a bond beam or a bar
 * the engineer did not state is left out and said.
 *
 * Cells stand on one 8 in grid from the wall's first face, so they line up
 * from course to course. An opening off the grid gets cut units, never a
 * shifted bond. Lengths in and out are mm; the work is in inches.
 */

const IN = 25.4;
const EPS = 1e-4;
/** The shortest piece left in a wall. Anything shorter is taken out of the unit beside it. */
const LEAST_PIECE_IN = 2;

export interface MasonryBars { readonly size: number; readonly count: number }
export type MasonryLintel =
  | { readonly type?: "masonry" | undefined; readonly courses: number; readonly bearingIn: number; readonly bars: MasonryBars; /** From the lintel's top to its bars. */ readonly barDepthIn?: number | undefined; readonly hooked?: boolean | undefined; readonly stirrups?: { readonly size: number; readonly spacingIn: number; readonly topBars: MasonryBars } | undefined }
  | { readonly type: "precast"; readonly courses: number; readonly bearingIn: number; readonly product: string; readonly source: string; readonly capacityPlf?: number | undefined; readonly weightPlf?: number | undefined };
export interface MasonryLayout {
  readonly unit: MasonryUnit;
  readonly jointIn: number;
  readonly grout: "solid" | "partial";
  readonly vertical?: { readonly size: number; readonly spacingIn: number; readonly coverIn: number } | undefined;
  /** Grouted cells with a bar beside each opening. */
  readonly jambCells: number;
  readonly bondBeams: readonly { readonly at: "top" | number; readonly bars: MasonryBars }[];
  readonly lintel?: MasonryLintel | undefined;
  readonly openings: Readonly<Record<string, { readonly lintel?: MasonryLintel | undefined; readonly skip?: boolean | undefined }>>;
  readonly cornerBars?: { readonly legIn: number } | undefined;
  readonly dowels?: { readonly size: number; readonly embedIn: number; readonly projectIn: number; readonly hooked?: boolean | undefined } | undefined;
  readonly anchors?: { readonly diameterIn: number; readonly spacingIn: number; readonly embedIn: number; readonly projectIn: number; readonly endIn: number } | undefined;
}

export type MasonryEnd =
  | { readonly kind: "free" }
  /** Another masonry wall at a right-angled corner. Each course, one of the two runs through; `leads`: this one does on the first course and owns the shared cell. */
  | { readonly kind: "corner"; readonly otherId: string; readonly otherThicknessIn: number; readonly leads: boolean; /** Courses the other wall has. Over them this wall runs to the corner on every course. */ readonly otherCourses?: number;
      /** Which face of this wall the other one runs away from, and the courses its bond beams are in: what bent bars there have to reach. */
      readonly side?: 1 | -1; readonly otherBeams?: readonly number[]; /** The owner states bent bars there. */ readonly bent?: boolean }
  /** Runs on over the end of a wall that isn't masonry, to its far face. */
  | { readonly kind: "over"; readonly otherId: string; readonly extendIn: number }
  /** Stops at the face of a wall that runs past, with a joint when that wall is masonry. */
  | { readonly kind: "stop"; readonly otherId: string; readonly trimIn: number; readonly joint: boolean }
  | { readonly kind: "unsupported"; readonly reason: string };

export interface MasonryBox { readonly u0: number; readonly u1: number; readonly v0: number; readonly v1: number; readonly z0: number; readonly z1: number }
export interface MasonryPiece extends MasonryBox {
  readonly key: string;
  readonly kind: MasonryUnitKind;
  /** What a cut piece is cut from. */
  readonly cutFrom?: "half" | "stretcher";
  readonly course: number;
  readonly lengthIn: number;
  /** Its webs are cut down for a bond beam or lintel, so its core is one grouted trough. */
  readonly trough: boolean;
}
export type MasonryBarRole = "vertical" | "jamb" | "end" | "corner" | "bond_beam" | "corner_bar" | "lintel" | "stirrup" | "dowel" | "anchor";
export interface MasonryBar extends MasonryBox { readonly key: string; readonly role: MasonryBarRole; readonly size: number | null; readonly lengthIn: number; readonly openingId?: string; /** The rest of a bent bar, past the box above. */ readonly legs?: readonly MasonryBox[] }
export interface MasonryGrout extends MasonryBox { readonly key: string; readonly kind: "cell" | "course"; readonly ft3: number }
export interface MasonryLintelPlace {
  readonly openingId: string; readonly mark: string; readonly u0: number; readonly u1: number; readonly z0: number; readonly z1: number;
  readonly clearIn: number; readonly depthIn: number; readonly barDepthIn: number; readonly bearingIn: readonly [number, number]; /** Of that bearing, how much stands on grouted cells. */ readonly groutedIn: readonly [number, number];
  /** Null for a precast lintel: its bars are its maker's. */
  readonly bars: MasonryBars | null; readonly inBondBeam: boolean; readonly made: MasonryLintel;
}
export interface MasonryBondBeamPlace { readonly key: string; readonly course: number; readonly bars: MasonryBars; readonly runs: readonly (readonly [number, number])[]; readonly continuous: boolean }
export interface MasonryWallInputs {
  readonly lengthMm: number; readonly heightMm: number; readonly thicknessMm: number;
  readonly openings: readonly FramingOpeningInput[];
  readonly start: MasonryEnd; readonly end: MasonryEnd;
  readonly tees: readonly { readonly otherId: string; readonly atMm: number; readonly masonry: boolean }[];
  /** Lengths of the base that something established carries, mm. A dowel is laid only there. Left out: the whole base. */
  readonly baseRuns?: readonly (readonly [number, number])[];
  /** Lengths of the top with a plate on them, mm. Left out: the whole top. */
  readonly plateRuns?: readonly (readonly [number, number])[];
  /** How each junction is made, by the other wall's id. One left out is reported as open. */
  readonly junctions?: Readonly<Record<string, { readonly how: "tied" | "isolated"; readonly detail: string }>>;
  readonly layout: MasonryLayout;
  readonly unitSystem?: UnitSystem;
}
export interface MasonryWallResult {
  readonly units: readonly MasonryPiece[];
  readonly bars: readonly MasonryBar[];
  readonly grout: readonly MasonryGrout[];
  readonly lintels: readonly MasonryLintelPlace[];
  readonly bondBeams: readonly MasonryBondBeamPlace[];
  /** Bed and head joints on the face shells, net. */
  readonly mortarFt3: number;
  readonly courses: number;
  readonly findings: readonly FramingFinding[];
  readonly complete: boolean;
  /** Both faces' ends, from the wall's start point. */
  readonly startMm: number; readonly endMm: number;
}

type Span = readonly [number, number];
const cutOut = (from: readonly Span[], cuts: readonly Span[]): Span[] => cuts.reduce<Span[]>((runs, [a, b]) => runs.flatMap(([s, e]) => (b <= s + EPS || a >= e - EPS ? [[s, e] as Span] : [...(a > s + EPS ? [[s, a] as Span] : []), ...(b < e - EPS ? [[b, e] as Span] : [])])), [...from]);
const inside = (x: number, [a, b]: Span) => x > a - EPS && x < b + EPS;

/** Clear of a horizontal bar's end to the masonry's end. */
export const BAR_END_COVER_IN = 1.5;

export function layMasonryWall(input: MasonryWallInputs): MasonryWallResult {
  const { layout: l } = input;
  const say = (inches: number) => fineLengthText(inches * IN, input.unitSystem ?? "imperial");
  const findings: FramingFinding[] = [];
  const J = l.jointIn;
  const t = l.unit.nominalThicknessIn - 0.375;
  const shell = l.unit.faceShellIn;
  const cell = cellSize(l.unit, J);
  const none = (code: string, message: string): MasonryWallResult => ({ units: [], bars: [], grout: [], lintels: [], bondBeams: [], mortarFt3: 0, courses: 0, findings: [...findings, { code, severity: "error", message }], complete: false, startMm: 0, endMm: 0 });

  const thick = input.thicknessMm / IN;
  if (thick < t - 0.05) return none("too-thin", `The wall is ${say(thick)} thick and a ${l.unit.nominalThicknessIn} in unit is ${say(t)}. Not laid.`);
  if (thick > t + 0.05) findings.push({ code: "thickness", severity: "warning", message: `The wall is ${say(thick)} thick and its units are ${say(t)}. They are laid on its centre line: check which face they should follow.` });

  // The faces the wall runs between, on a course where it leads and one where it doesn't.
  const endOf = (which: "start" | "end"): { lead: number; follow: number } => {
    const e = input[which];
    if (e.kind === "corner") {
      const half = e.otherThicknessIn / 2;
      return { lead: half, follow: -half - J };
    }
    const out = e.kind === "over" ? e.extendIn : e.kind === "stop" ? -e.trimIn - (e.joint ? J : 0) : 0;
    if (e.kind === "unsupported") findings.push({ code: `end-${which}`, severity: "warning", incomplete: true, subject: which, message: `The wall's ${which} is laid to its end point only: ${e.reason}.` });
    return { lead: out, follow: out };
  };
  const [so, eo] = [endOf("start"), endOf("end")];
  const len = input.lengthMm / IN;
  const [first, last] = [-so.lead, len + eo.lead];
  if (last - first < 16) return none("too-short", `The wall is ${say(last - first)} long over its faces: at least one whole unit is needed. Not laid.`);

  const height = input.heightMm / IN;
  const courses = Math.floor(height / COURSE_IN + 1e-3);
  if (courses < 1) return none("too-low", `The wall is ${say(height)} high: not one course. Not laid.`);
  const left = height - courses * COURSE_IN;
  if (left > 0.05) findings.push({ code: "off-course", severity: "warning", incomplete: true, message: `The wall is ${say(height)} high: ${courses} courses leave ${say(left)} at the top with nothing laid. Change the height or detail it.` });
  const off = (last - first + J) % CELL_IN;
  if (Math.min(off, CELL_IN - off) > 0.13) findings.push({ code: "off-module", severity: "info", message: `The wall is ${say(last - first)} long over its faces, off the 8 in module: units are cut at its end.` });

  // Openings, and what each states.
  const openings: { o: FramingOpeningInput; span: Span; z: Span }[] = [];
  for (const o of input.openings) {
    const span: Span = [(o.centerMm - o.widthMm / 2) / IN, (o.centerMm + o.widthMm / 2) / IN];
    const z: Span = [o.sillMm / IN, (o.sillMm + o.heightMm) / IN];
    if (span[0] < first + LEAST_PIECE_IN || span[1] > last - LEAST_PIECE_IN || z[1] > height + 0.05) {
      findings.push({ code: "opening-outside", severity: "error", openingId: o.id, message: `Opening ${o.mark || o.id} reaches past the wall: no masonry is left beside or over it.` });
    }
    if (o.sillDefaulted && o.type !== "door") findings.push({ code: "sill-default", severity: "info", openingId: o.id, message: `Opening ${o.mark || o.id} states no sill: the model's default is used.` });
    openings.push({ o, span, z });
  }
  for (const [i, a] of openings.entries()) for (const b of openings.slice(i + 1)) {
    if (a.span[0] < b.span[1] - EPS && b.span[0] < a.span[1] - EPS && a.z[0] < b.z[1] - EPS && b.z[0] < a.z[1] - EPS) findings.push({ code: "openings-overlap", severity: "error", openingId: b.o.id, message: `Openings ${a.o.mark || a.o.id} and ${b.o.mark || b.o.id} overlap.` });
  }
  const zOf = (k: number): Span => [k * COURSE_IN, (k + 1) * COURSE_IN];
  /** The openings a course's units meet. A sill or head within a joint of the course line is on it. */
  const inCourse = (k: number) => openings.filter(({ z }) => z[0] < zOf(k)[1] - J - 0.05 && z[1] > zOf(k)[0] + J + 0.05);

  // Lintels first: which courses they take over each opening.
  const lintels: MasonryLintelPlace[] = [];
  const topBeam = l.bondBeams.some((b) => b.at === "top");
  const beamCourse = (at: "top" | number) => (at === "top" ? courses - 1 : Math.round(at / COURSE_IN) - 1);
  const beamAt = new Map<number, MasonryBars>();
  for (const b of l.bondBeams) {
    const k = beamCourse(b.at);
    if (typeof b.at === "number" && (Math.abs(b.at / COURSE_IN - Math.round(b.at / COURSE_IN)) > 0.01 || k < 0 || k >= courses)) { findings.push({ code: "beam-height", severity: "error", subject: String(b.at), message: `A bond beam with its top at ${say(b.at)} is not a course of this wall.` }); continue; }
    if (beamAt.has(k)) { findings.push({ code: "beam-twice", severity: "error", subject: String(k), message: `Two bond beams are stated in course ${k + 1}.` }); continue; }
    beamAt.set(k, b.bars);
  }
  const lintelAt = new Map<number, Span[]>();
  /** Precast pieces: whole, so no unit, grout or cell passes through them. */
  const precastAt = new Map<number, Span[]>();
  for (const { o, span, z } of openings) {
    const own = l.openings[o.id];
    const name = o.mark || o.id;
    if (own?.skip || z[1] >= height - 0.05) {
      if (z[1] >= height - 0.05) findings.push({ code: "opening-to-top", severity: "warning", incomplete: true, openingId: o.id, message: `Opening ${name} runs to the top of the masonry: what carries over it belongs to the wall above. Verify that detail.` });
      else findings.push({ code: "lintel-skipped", severity: "warning", incomplete: true, openingId: o.id, message: `Opening ${name} has no lintel, as stated. What carries the masonry over it is not in this wall.` });
      continue;
    }
    const s = own?.lintel ?? l.lintel;
    if (!s) { findings.push({ code: "no-lintel", severity: "warning", incomplete: true, openingId: o.id, message: `Opening ${name} has masonry over it and no lintel is stated.` }); continue; }
    const k0 = Math.ceil((z[1] - J - 0.05) / COURSE_IN);
    const gap = k0 * COURSE_IN - z[1];
    if (gap > J + 0.05) findings.push({ code: "head-off-course", severity: "warning", incomplete: true, openingId: o.id, message: `Opening ${name}'s head is ${say(gap)} under a course line. The lintel is laid on the next course and the gap is left open.` });
    const u0 = Math.max(first, span[0] - s.bearingIn), u1 = Math.min(last, span[1] + s.bearingIn);
    if (k0 + s.courses > courses) { findings.push({ code: "lintel-high", severity: "error", openingId: o.id, message: `The lintel over ${name} needs ${s.courses} courses and ${courses - k0} are left under the top of the wall.` }); continue; }
    if (u0 > span[0] - s.bearingIn + EPS || u1 < span[1] + s.bearingIn - EPS) findings.push({ code: "lintel-bearing", severity: "error", openingId: o.id, message: `The lintel over ${name} has only ${say(Math.min(span[0] - u0, u1 - span[1]))} of wall to bear on; ${say(s.bearingIn)} is stated.` });
    for (const other of openings) if (other.o.id !== o.id && other.span[0] < u1 - EPS && other.span[1] > u0 + EPS && other.z[0] < (k0 + s.courses) * COURSE_IN - EPS && other.z[1] > k0 * COURSE_IN - COURSE_IN + EPS) {
      findings.push({ code: "lintel-meets-opening", severity: "error", openingId: o.id, message: `The lintel over ${name} bears where opening ${other.o.mark || other.o.id} is.` });
    }
    const clash = lintels.find((p) => p.z0 / IN < (k0 + s.courses) * COURSE_IN && p.z1 / IN > k0 * COURSE_IN + J && p.u0 / IN < u1 - EPS && p.u1 / IN > u0 + EPS);
    if (clash) findings.push({ code: "lintels-overlap", severity: "error", openingId: o.id, message: `The lintels over ${clash.mark} and ${name} need the same bearing: the pier between them is ${say(Math.max(0, span[0] > clash.u1 / IN - clash.bearingIn[1] ? span[0] - (clash.u1 / IN - clash.bearingIn[1]) : clash.u0 / IN + clash.bearingIn[0] - span[1]))} wide. Run one lintel over both, or widen it.` });
    const depth = s.courses * COURSE_IN - J;
    lintels.push({
      openingId: o.id, mark: name, u0: u0 * IN, u1: u1 * IN, z0: (k0 * COURSE_IN + J) * IN, z1: (k0 + s.courses) * COURSE_IN * IN, clearIn: span[1] - span[0], depthIn: depth, barDepthIn: s.type === "precast" ? 0 : s.barDepthIn ?? depth - 2.5,
      bearingIn: [span[0] - u0, u1 - span[1]], groutedIn: [0, 0], bars: s.type === "precast" ? null : s.bars, made: s, inBondBeam: Array.from({ length: s.courses }, (_, i) => k0 + i).some((k) => beamAt.has(k)),
    });
    for (let k = k0; k < k0 + s.courses; k++) { const into = s.type === "precast" ? precastAt : lintelAt; into.set(k, [...(into.get(k) ?? []), [u0, u1]]); }
  }

  // Units, course by course.
  const units: MasonryPiece[] = [];
  let mortarIn3 = 0;
  const courseRuns: Span[][] = [];
  const leads = (e: MasonryEnd, k: number) => e.kind !== "corner" || k >= (e.otherCourses ?? Infinity) || (k % 2 === 0) === e.leads;
  const vHalf = t / 2;
  for (let k = 0; k < courses; k++) {
    const from = leads(input.start, k) ? -so.lead : -so.follow;
    const to = leads(input.end, k) ? len + eo.lead : len + eo.follow;
    const cuts = inCourse(k);
    const runs = cutOut([[from, to]], [...cuts.map((c) => c.span), ...(precastAt.get(k) ?? []).map(([a, b]): Span => [a - J, b + J])]);
    courseRuns.push(runs);
    // A free end starts odd courses with a half; at a corner the other wall's unit does the same.
    const shift = input.start.kind === "corner" ? (input.start.leads ? k % 2 : (k + 1) % 2) : k % 2;
    const u0k = first - (shift ? CELL_IN : 0);
    const spans = lintelAt.get(k) ?? [];
    for (const [s, e] of runs) {
      // Nominal pieces: each ends one joint past its unit.
      const marks = [s];
      const nominalEnd = e + J;
      const edges = new Set<number>(spans.flatMap(([a, b]) => [a, b + J]).filter((x) => x > s + EPS && x < nominalEnd - EPS));
      for (let x = u0k; x < nominalEnd - EPS; x += CELL_IN) {
        const lintelHere = spans.some(([a, b]) => x > a + EPS && x < b - EPS);
        if (x > s + EPS && (lintelHere || Math.round((x - u0k) / CELL_IN) % 2 === 0)) marks.push(x);
      }
      marks.push(...edges, nominalEnd);
      marks.sort((a, b) => a - b);
      const pts = marks.filter((x, i) => i === 0 || x - (marks[i - 1] ?? 0) > EPS);
      const keep = (x: number) => edges.has(x);
      // A sliver goes into the unit beside it, split so neither piece is short.
      for (let i = 1; i < pts.length; i++) {
        const a = pts[i - 1] ?? 0, b = pts[i] ?? 0;
        if (b - a - J >= LEAST_PIECE_IN - EPS) continue;
        const lastPiece = i === pts.length - 1;
        const at = lastPiece ? i - 1 : i;
        const other = lastPiece ? pts[i - 2] : pts[i + 1];
        if (other === undefined || keep(pts[at] ?? 0)) {
          // Against a lintel's end the piece goes into the one before it instead.
          const [mark, before] = [pts[i - 1] ?? 0, pts[i - 2]];
          if (before === undefined || keep(mark)) continue;
          if (b - before <= 16 + EPS) { pts.splice(i - 1, 1); i -= 2; } else pts[i - 1] = b - CELL_IN;
          continue;
        }
        const [lo, hi] = lastPiece ? [other, b] : [a, other];
        pts[at] = hi - lo <= 16 + EPS ? NaN : lastPiece ? hi - CELL_IN : lo + CELL_IN;
        if (Number.isNaN(pts[at] ?? 0)) { pts.splice(at, 1); i--; }
      }
      for (let i = 1; i < pts.length; i++) {
        const a = pts[i - 1] ?? 0, b = (pts[i] ?? 0) - J;
        const long = b - a;
        if (long < 0.1) continue;
        if (long < LEAST_PIECE_IN - EPS) findings.push({ code: "sliver", severity: "warning", subject: `${k + 1}:${i}`, message: `Course ${k + 1} is left with a piece ${say(long)} long beside a lintel or an opening. Move the opening, or change the bearing.` });
        const mid = (a + b) / 2;
        const inLintel = spans.some((sp) => inside(mid, sp));
        const whole = Math.abs(long - (16 - J)) < 0.05, half = Math.abs(long - (8 - J)) < 0.05;
        const exposed = Math.abs(a - s) < EPS || Math.abs(b - e) < EPS;
        const kind: MasonryUnitKind = inLintel ? (whole || half ? "lintel" : "cut") : beamAt.has(k) ? (whole || half ? "bond_beam" : "cut") : whole ? (exposed ? "corner" : "stretcher") : half ? "half" : "cut";
        units.push({
          // Named by its cell on the grid, so moving one opening renames only the units it touches.
          key: `u${k + 1}:${Math.round(((a - first) / CELL_IN) * 100) / 100}`, kind, ...(kind === "cut" ? { cutFrom: long < 8 - J ? "half" as const : "stretcher" as const } : {}), course: k + 1, lengthIn: long, trough: inLintel || beamAt.has(k),
          u0: a * IN, u1: b * IN, v0: -vHalf * IN, v1: vHalf * IN, z0: (k * COURSE_IN + J) * IN, z1: (k + 1) * COURSE_IN * IN,
        });
        // The bed under it, and one head joint unless it ends at an opening or the wall's end.
        mortarIn3 += 2 * shell * J * (long + J) + (i < pts.length - 1 ? 2 * shell * J * (COURSE_IN - J) : 0);
      }
    }
  }

  for (const p of lintels) {
    if (p.made.type !== "precast") continue;
    const [a, b, k0] = [p.u0 / IN, p.u1 / IN, Math.round(p.z0 / IN / COURSE_IN - 0.02)];
    units.push({ key: `pl:${p.openingId}`, kind: "precast_lintel", course: k0 + 1, lengthIn: b - a, trough: false, u0: p.u0, u1: p.u1, v0: -vHalf * IN, v1: vHalf * IN, z0: p.z0, z1: p.z1 });
    // Its bed at each end, and the head joints beside it.
    mortarIn3 += 2 * shell * J * (p.bearingIn[0] + p.bearingIn[1]) + 2 * (2 * shell * J * p.depthIn);
  }

  // Cells with bars. A cell counts where the whole 8 in of it stands in the wall.
  const nCells = Math.floor((last - first + J) / CELL_IN + 1e-3);
  const centre = (c: number) => first + c * CELL_IN + CELL_IN / 2 - J / 2;
  const cellSpan = (c: number): Span => [first + c * CELL_IN, first + (c + 1) * CELL_IN - J];
  const cellOpen = (c: number, k: number) => {
    const [a, b] = cellSpan(c);
    return inCourse(k).some(({ span }) => span[0] < b - EPS && span[1] > a + EPS) || (precastAt.get(k) ?? []).some(([s, e]) => s < b - EPS && e > a + EPS);
  };
  // The other wall's cell at a corner it leads.
  const notMine = (c: number) => (input.start.kind === "corner" && !input.start.leads && c === 0) || (input.end.kind === "corner" && !input.end.leads && c >= nCells - 1);
  const wanted = new Map<number, MasonryBarRole>();
  const v = l.vertical;
  const bar = v ? rebarOf(v.size) : null;
  if (v && !bar) return none("bar", `No. ${v.size} is not a bar size.`);
  if (v && bar) {
    const step = Math.round(v.spacingIn / CELL_IN);
    if (Math.abs(step * CELL_IN - v.spacingIn) > 0.01) return none("bar-spacing", `Vertical bars at ${say(v.spacingIn)} don't fall in cells: use a multiple of 8 in.`);
    for (let c = 0; c < nCells; c += step) wanted.set(c, "vertical");
    for (const { span } of openings) for (let j = 0; j < l.jambCells; j++) {
      const before = Math.floor((span[0] + J - first) / CELL_IN + 1e-3) - 1 - j;
      const after = Math.ceil((span[1] - first) / CELL_IN - 0.02) + j;
      for (const c of [before, after]) if (c >= 0 && c < nCells) wanted.set(c, "jamb");
    }
    wanted.set(0, input.start.kind === "corner" ? "corner" : "end");
    wanted.set(nCells - 1, input.end.kind === "corner" ? "corner" : "end");
    for (const c of [...wanted.keys()]) if (notMine(c)) wanted.delete(c);
    if (l.jambCells === 0 && openings.length) findings.push({ code: "no-jamb-bars", severity: "info", message: "No bars are stated beside the openings." });
  } else findings.push({ code: "no-vertical", severity: "info", message: "No vertical bars are stated." });

  const bars: MasonryBar[] = [];
  const grout: MasonryGrout[] = [];
  const fullCourse = (c: number, k: number) => beamAt.has(k) || (lintelAt.get(k) ?? []).some((sp) => inside(centre(c), sp));
  const box = (u: number, half: number, vm: number, z0: number, z1: number): MasonryBox => ({ u0: (u - half) * IN, u1: (u + half) * IN, v0: (vm - half) * IN, v1: (vm + half) * IN, z0: z0 * IN, z1: z1 * IN });
  const alongBox = (a: number, b: number, vm: number, zm: number, half: number): MasonryBox => ({ u0: a * IN, u1: b * IN, v0: (vm - half) * IN, v1: (vm + half) * IN, z0: (zm - half) * IN, z1: (zm + half) * IN });
  const stretches = (open: (k: number) => boolean): Span[] => {
    const out: [number, number][] = [];
    for (let k = 0; k < courses; k++) {
      if (open(k)) continue;
      const tail = out[out.length - 1];
      if (tail && Math.abs(tail[1] - k) < EPS) tail[1] = k + 1; else out.push([k, k + 1]);
    }
    return out;
  };
  const stands = (u: number) => !input.baseRuns || input.baseRuns.some(([a, b]) => u * IN >= a - 0.5 && u * IN <= b + 0.5);
  let unplaced = 0;
  for (const [c, role] of [...wanted].sort((a, b) => a[0] - b[0])) {
    if (!v || !bar) continue;
    for (const [k0, k1] of stretches((k) => cellOpen(c, k))) {
      // From the footing or the sill's course line up; the cover is kept at the top and at a sill or lintel.
      const z0 = k0 === 0 ? 0 : k0 * COURSE_IN + v.coverIn, z1 = k1 * COURSE_IN - v.coverIn;
      if (z1 - z0 < 4) continue;
      const wide = box(centre(c), bar.diameterIn / 2, 0, z0, z1);
      bars.push({ key: `v${c}:${k0}`, role: k0 === 0 && k1 === courses ? role : "vertical", size: v.size, lengthIn: z1 - z0, ...wide });
      if (k0 === 0 && l.dowels && !stands(centre(c))) unplaced++;
      else if (k0 === 0 && l.dowels) {
        const dowel = rebarOf(l.dowels.size);
        const half = (dowel?.diameterIn ?? 0) / 2;
        // Beside the wall bar, touching it: a contact lap.
        bars.push({ key: `d${c}`, role: "dowel", size: l.dowels.size, lengthIn: l.dowels.embedIn + l.dowels.projectIn + (l.dowels.hooked && dowel ? hookLengthIn(dowel, 90) : 0), ...box(centre(c) + bar.diameterIn / 2 + half, half, 0, -l.dowels.embedIn, l.dowels.projectIn),
          ...(l.dowels.hooked && dowel ? { legs: [alongBox(centre(c) + bar.diameterIn / 2, centre(c) + bar.diameterIn / 2 + 16 * dowel.diameterIn, 0, -l.dowels.embedIn + half, half)] } : {}) });
      }
    }
  }
  if (unplaced) findings.push({ code: "dowel-unsupported", severity: "error", message: `${unplaced} bars stand where nothing established carries the wall, so no dowel is laid for them.` });
  if (l.dowels && l.dowels.projectIn > courses * COURSE_IN - (v?.coverIn ?? 2)) findings.push({ code: "dowel-high", severity: "error", message: `The dowels stand ${say(l.dowels.projectIn)} over the base and the wall is ${say(courses * COURSE_IN)} high. A wall this low can't take that lap: hook the dowels, run them full height, or use smaller bars.` });
  const cutBars = lintels.filter((p) => p.made.type === "precast" && [...wanted.keys()].some((c) => cellSpan(c)[0] < p.u1 / IN && cellSpan(c)[1] > p.u0 / IN && (centre(c) * IN < p.u0 + p.bearingIn[0] * IN || centre(c) * IN > p.u1 - p.bearingIn[1] * IN)));
  for (const p of cutBars) findings.push({ code: "precast-over-bars", severity: "warning", openingId: p.openingId, message: `The precast lintel over ${p.mark} bears on cells with bars, so those bars stop under it. Move the bars past its bearing, or use a lintel notched for them.` });
  if (bar && !l.dowels) findings.push({ code: "no-dowels", severity: "info", message: "No dowels into the foundation are stated: the vertical bars start at the base with nothing to lap." });

  // Grout: whole courses first, then the cells between them, so none is counted twice.
  const cellFt3 = (cell.alongIn * cell.acrossIn * COURSE_IN) / 1728;
  for (let k = 0; k < courses; k++) {
    for (const [i, [s, e]] of (courseRuns[k] ?? []).entries()) {
      const spans = beamAt.has(k) ? [[s, e] as Span] : (lintelAt.get(k) ?? []).map(([a, b]): Span => [Math.max(a, s), Math.min(b, e)]).filter(([a, b]) => b - a > EPS);
      const merged = [...spans].sort((a, b) => a[0] - b[0]).reduce<[number, number][]>((out, [a, b]) => { const tail = out[out.length - 1]; if (tail && a <= tail[1] + EPS) tail[1] = Math.max(tail[1], b); else out.push([a, b]); return out; }, []);
      for (const [j, [a, b]] of merged.entries()) {
        // The trough between the shells, less webs cut to half height and the shell at each end.
        const long = b - a;
        const ft3 = (cell.acrossIn * (long * COURSE_IN - ((long / 16) * 3 * l.unit.webIn * (COURSE_IN - J)) / 2)) / 1728;
        grout.push({ key: `gc${k + 1}:${i}.${j}`, kind: "course", ft3, u0: (a + shell) * IN, u1: (b - shell) * IN, v0: -(vHalf - shell) * IN, v1: (vHalf - shell) * IN, z0: k * COURSE_IN * IN, z1: (k + 1) * COURSE_IN * IN });
      }
    }
  }
  for (let c = 0; c < nCells; c++) {
    if (notMine(c) || (l.grout === "partial" && !wanted.has(c))) continue;
    const u = centre(c);
    // Drawn as wide as the webs of both courses leave clear; its volume is the whole cell's.
    const half = (CELL_IN - J) / 2 - l.unit.webIn;
    // Off the module a lintel can end inside a cell: only the rest of that cell is its own.
    const cutBy = (k: number) => (fullCourse(c, k) ? undefined : (lintelAt.get(k) ?? []).find(([x, y]) => x < cellSpan(c)[1] - EPS && y > cellSpan(c)[0] + EPS));
    for (let k = 0; k < courses; k++) {
      const by = cellOpen(c, k) ? undefined : cutBy(k);
      if (!by) continue;
      const left = by[0] > u;
      const [from, to] = left ? [u - half, Math.min(u + half, by[0])] : [Math.max(u - half, by[1]), u + half];
      const part = (left ? by[0] - cellSpan(c)[0] : cellSpan(c)[1] - by[1]) / (CELL_IN - J);
      if (to - from > EPS) grout.push({ key: `g${c}:${k}p`, kind: "cell", ft3: cellFt3 * part, u0: from * IN, u1: to * IN, v0: (-cell.acrossIn / 2) * IN, v1: (cell.acrossIn / 2) * IN, z0: k * COURSE_IN * IN, z1: (k + 1) * COURSE_IN * IN });
    }
    for (const [k0, k1] of stretches((k) => cellOpen(c, k) || fullCourse(c, k) || cutBy(k) !== undefined)) {
      grout.push({ key: `g${c}:${k0}`, kind: "cell", ft3: cellFt3 * (k1 - k0), u0: (u - half) * IN, u1: (u + half) * IN, v0: (-cell.acrossIn / 2) * IN, v1: (cell.acrossIn / 2) * IN, z0: k0 * COURSE_IN * IN, z1: k1 * COURSE_IN * IN });
    }
  }

  // What each lintel's bearing stands on.
  for (const [i, p] of lintels.entries()) {
    const under = Math.round(p.z0 / IN / COURSE_IN - 0.02) - 1;
    const on = (a: number, b: number) => (l.grout === "solid" || beamAt.has(under) ? b - a : Math.min(b - a, [...wanted.keys()].filter((c) => !cellOpen(c, under)).reduce((n, c) => { const [s, e] = cellSpan(c); return n + Math.max(0, Math.min(b, e) - Math.max(a, s)); }, 0)));
    lintels[i] = { ...p, groutedIn: [on(p.u0 / IN, p.u0 / IN + p.bearingIn[0]), on(p.u1 / IN - p.bearingIn[1], p.u1 / IN)] };
  }

  // Bars along the wall.
  const across = (n: number, i: number, d: number) => (n === 1 ? (bar ? bar.diameterIn / 2 + d / 2 : 0) : (i - (n - 1) / 2) * Math.max(0, cell.acrossIn - 2 * 0.5 - d) / (n - 1));
  const bondBeams: MasonryBondBeamPlace[] = [];
  for (const [k, b] of [...beamAt].sort((x, y) => x[0] - y[0])) {
    const r = rebarOf(b.size);
    if (!r) { findings.push({ code: "beam-bar", severity: "error", subject: String(k), message: `No. ${b.size} is not a bar size.` }); continue; }
    const runs = (courseRuns[k] ?? []).map(([s, e]): Span => [s + BAR_END_COVER_IN, e - BAR_END_COVER_IN]).filter(([s, e]) => e - s > 8);
    const key = `bb${k + 1}`;
    for (const [i, [s, e]] of runs.entries()) for (let n = 0; n < b.count; n++) bars.push({ key: `${key}:${i}.${n}`, role: "bond_beam", size: b.size, lengthIn: e - s, ...alongBox(s, e, across(b.count, n, r.diameterIn), (k + 0.5) * COURSE_IN, r.diameterIn / 2) });
    bondBeams.push({ key, course: k + 1, bars: b, runs: runs.map(([s, e]): Span => [s * IN, e * IN]), continuous: runs.length === 1 });
    if (runs.length > 1) findings.push({ code: "beam-broken", severity: "warning", subject: key, message: `The bond beam in course ${k + 1} is broken by an opening${precastAt.has(k) ? " or a precast lintel" : ""} into ${runs.length} lengths.` });
  }
  // Bent bars round each corner this wall owns, one for each bond beam bar both walls have there.
  for (const which of ["start", "end"] as const) {
    const e = input[which];
    if (e.kind !== "corner" || !l.cornerBars || !e.leads || !e.side) continue;
    const leg = l.cornerBars.legIn;
    // From the corner's own middle: the shared cell.
    const at = which === "start" ? 0 : len, along = which === "start" ? 1 : -1;
    for (const [k, b] of beamAt) {
      const r = rebarOf(b.size);
      if (!r || !(e.otherBeams ?? []).includes(k)) continue;
      const half = r.diameterIn / 2;
      for (let n = 0; n < b.count; n++) {
        // Beside the straight bars, one over the other.
        const z = (k + 0.5) * COURSE_IN + r.diameterIn * (1 + n * 1.5);
        const [ua, ub] = [at, at + along * leg].sort((x, y) => x - y) as [number, number];
        const [va, vb] = [0, e.side * leg].sort((x, y) => x - y) as [number, number];
        bars.push({
          key: `cb${which}${k + 1}.${n}`, role: "corner_bar", size: b.size, lengthIn: 2 * leg, ...alongBox(ua, ub, 0, z, half),
          legs: [{ u0: (at - half) * IN, u1: (at + half) * IN, v0: va * IN, v1: vb * IN, z0: (z - half) * IN, z1: (z + half) * IN }],
        });
      }
    }
  }
  for (const p of lintels) {
    if (!p.bars || p.made.type === "precast") continue;
    const hook = p.made.hooked;
    const r = rebarOf(p.bars.size);
    if (!r) { findings.push({ code: "lintel-bar", severity: "error", openingId: p.openingId, message: `No. ${p.bars.size} is not a bar size.` }); continue; }
    const [a, b] = [p.u0 / IN + BAR_END_COVER_IN, p.u1 / IN - BAR_END_COVER_IN];
    const z = p.z1 / IN - p.barDepthIn;
    // In a bond beam's course both sets of bars are laid; a lintel bar at the same height goes beside it.
    for (let n = 0; n < p.bars.count; n++) bars.push({ key: `l:${p.openingId}:${n}`, role: "lintel", openingId: p.openingId, size: p.bars.size, lengthIn: b - a + (hook ? 2 * hookLengthIn(r, 180) : 0), ...alongBox(a, b, across(p.bars.count, n, r.diameterIn), z, r.diameterIn / 2) });
    const st = p.made.stirrups;
    if (st) bars.push(...stirrupsOf(p, st, cell.acrossIn, findings));
  }

  // Anchor bolts for the plate of the wall above.
  if (l.anchors) {
    const an = l.anchors;
    const top = courses * COURSE_IN;
    if (!topBeam && !beamAt.has(courses - 1)) findings.push({ code: "anchor-no-beam", severity: "error", message: "Anchor bolts are stated in the top course, and no bond beam grouts it." });
    let grouted = 0;
    while (grouted < courses && (l.grout === "solid" || beamAt.has(courses - 1 - grouted))) grouted++;
    if (grouted > 0 && an.embedIn > grouted * COURSE_IN) findings.push({ code: "anchor-deep", severity: "warning", message: `The bolts go ${say(an.embedIn)} down and the grouted beam is ${say(grouted * COURSE_IN)} deep: their ends hang in a cell that isn't grouted.` });
    const plates = (courseRuns[courses - 1] ?? []).flatMap(([s, e]) => (input.plateRuns ?? [[s * IN, e * IN] as Span]).map(([a, b]): Span => [Math.max(s, a / IN), Math.min(e, b / IN)]).filter(([a, b]) => b - a > EPS));
    for (const [i, [s, e]] of plates.entries()) {
      const [a, b] = [s + an.endIn, e - an.endIn];
      if (b < a) { findings.push({ code: "anchor-short", severity: "warning", incomplete: true, subject: String(i), message: `A ${say(e - s)} length at the top of the wall is too short for two anchor bolts ${say(an.endIn)} from its ends.` }); continue; }
      const n = Math.max(1, Math.ceil((b - a) / an.spacingIn - 1e-6));
      // Beside the wall's bars: a bolt that lands on one moves along by the two half widths.
      for (let j = 0; j <= n; j++) {
        let u = a + ((b - a) * j) / n;
        const clear = (an.diameterIn + (bar?.diameterIn ?? 0)) / 2 + 0.5;
        const hit = [...wanted.keys()].map(centre).find((x) => Math.abs(x - u) < clear);
        if (hit !== undefined) u = hit + (u >= hit && j < n ? clear : -clear);
        bars.push({ key: `a${i}.${j}`, role: "anchor", size: null, lengthIn: an.embedIn + an.projectIn, ...box(u, an.diameterIn / 2, 0, top - an.embedIn, top + an.projectIn) });
      }
    }
  }
  const met = [...input.tees.map((x) => ({ id: x.otherId, masonry: x.masonry, how: "meets this one's face" })), ...[input.start, input.end].flatMap((e) => (e.kind === "stop" ? [{ id: e.otherId, masonry: e.joint, how: "runs past this one's end" }] : e.kind === "over" ? [{ id: e.otherId, masonry: false, how: "ends under this one's corner" }] : []))];
  for (const w of met) {
    const j = input.junctions?.[w.id];
    findings.push(j ? { code: "junction", severity: "info", subject: `tee:${w.id}`, message: `Wall ${w.id} ${w.how}${w.masonry ? " in masonry" : ""}, ${j.how === "tied" ? "tied to it" : "kept apart from it"}: ${j.detail}. The parts are not laid out or counted.` }
      : { code: "tee", severity: "warning", subject: `tee:${w.id}`, message: `Wall ${w.id} ${w.how}${w.masonry ? " in masonry" : ""}, and nobody states whether the two are tied or kept apart. State it in junctions.` });
  }
  return { units, bars, grout, lintels, bondBeams, mortarFt3: mortarIn3 / 1728, courses, findings, complete: isComplete(findings), startMm: first * IN, endMm: last * IN };
}

/** From a lintel's top to the bars its stirrups hang from. */
export const STIRRUP_TOP_IN = 2.5;
/** Where a lintel's stirrups stand along its clear opening, from its start: half a spacing in from each support, and no further apart than stated. */
export function stirrupPlaces(clearIn: number, spacingIn: number): readonly number[] {
  if (clearIn <= spacingIn) return [clearIn / 2];
  const n = Math.ceil((clearIn - spacingIn) / spacingIn - 1e-6);
  return Array.from({ length: n + 1 }, (_, k) => spacingIn / 2 + ((clearIn - spacingIn) * k) / n);
}
/** A lintel's stirrups, each one leg with a hook at both ends, and the bars at its top that they hang from. */
function stirrupsOf(p: MasonryLintelPlace, st: { readonly size: number; readonly spacingIn: number; readonly topBars: MasonryBars }, acrossIn: number, findings: FramingFinding[]): MasonryBar[] {
  const [leg, top, low] = [rebarOf(st.size), rebarOf(st.topBars.size), rebarOf(p.bars?.size ?? 0)];
  if (!leg || !top || !low) { findings.push({ code: "lintel-bar", severity: "error", subject: "stirrups", openingId: p.openingId, message: `The stirrups over ${p.mark} name a bar size there is none of.` }); return []; }
  const box = (u0: number, u1: number, v0: number, v1: number, z0: number, z1: number): MasonryBox => ({ u0: u0 * IN, u1: u1 * IN, v0: v0 * IN, v1: v1 * IN, z0: z0 * IN, z1: z1 * IN });
  const [start, end, lid] = [p.u0 / IN, p.u1 / IN, p.z1 / IN], ds = leg.diameterIn;
  const out: MasonryBar[] = [];
  const zTop = lid - STIRRUP_TOP_IN, n = st.topBars.count, room = Math.max(0, acrossIn - 1 - top.diameterIn);
  for (let k = 0; k < n; k++) { const v = n === 1 ? 0 : (k - 0.5) * room; out.push({ key: `lt:${p.openingId}:${k}`, role: "lintel", openingId: p.openingId, size: st.topBars.size, lengthIn: end - start - 2 * BAR_END_COVER_IN, ...box(start + BAR_END_COVER_IN, end - BAR_END_COVER_IN, v - top.diameterIn / 2, v + top.diameterIn / 2, zTop - top.diameterIn / 2, zTop + top.diameterIn / 2) }); }
  // Outside of the hooks: over the top bars and under the bottom ones.
  const z1 = zTop + top.diameterIn / 2 + ds, z0 = lid - p.barDepthIn - low.diameterIn / 2 - ds;
  if (z0 < p.z0 / IN + 0.5) findings.push({ code: "stirrup-fit", severity: "error", openingId: p.openingId, message: `The stirrups over ${p.mark} hook under bars that leave them less than 1/2 in to the lintel's bottom. Raise the bars.` });
  if (z1 - z0 < 8 * ds) { findings.push({ code: "stirrup-fit", severity: "error", openingId: p.openingId, message: `The lintel over ${p.mark} is too shallow for a stirrup with a hook at both ends.` }); return out; }
  // Straight between the bends, which take 4 diameters of the height at each end, and then the hooks.
  const lengthIn = z1 - z0 - 8 * ds + 2 * hookLengthIn(leg, 180);
  const from = start + p.bearingIn[0];
  for (const [k, u] of stirrupPlaces(p.clearIn, st.spacingIn).entries()) {
    const at = from + u, tail = Math.max(4 * ds, 2.5) + 4 * ds, v = 3.5 * ds;
    // The leg on one side, the two hooks' tails on the other.
    out.push({ key: `st:${p.openingId}:${k}`, role: "stirrup", openingId: p.openingId, size: st.size, lengthIn, ...box(at - ds / 2, at + ds / 2, -v - ds / 2, -v + ds / 2, z0, z1), legs: [
      box(at - ds / 2, at + ds / 2, -v - ds / 2, v + ds / 2, z0, z0 + ds), box(at - ds / 2, at + ds / 2, -v - ds / 2, v + ds / 2, z1 - ds, z1),
      box(at - ds / 2, at + ds / 2, v - ds / 2, v + ds / 2, z0, Math.min(z1, z0 + tail)), box(at - ds / 2, at + ds / 2, v - ds / 2, v + ds / 2, Math.max(z0, z1 - tail), z1),
    ] });
  }
  return out;
}

/** Lengths of a run that a stock bar can't make, and the laps they need: the engineer states the longest bar and the lap. */
export function barLaps(lengthIn: number, longestIn: number, lapIn: number): number {
  return lengthIn <= longestIn + EPS ? 0 : Math.ceil((lengthIn - lapIn) / (longestIn - lapIn) - 1e-6) - 1;
}
