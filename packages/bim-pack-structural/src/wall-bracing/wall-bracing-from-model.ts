// SPDX-License-Identifier: Apache-2.0
import { elementsOfKind, lengthText, levelOf, wallBodyProfile, type BimElement, type UnitSystem, type Vec2 } from "@permitzip/bim-kernel";
import { codeRecordFor, codeRecordIds, type CodeRecordRead } from "../code-record";
import { feetIn } from "../feet-text";
import { alongOf, fullHeightPieces, perpOf, type LateralDirection } from "../lateral/lateral-geometry";
import { openingsOf } from "../wood-framing/wall-framing-from-model";
import { alternatePanel, isAlternate, isContinuous, type AlternatePanel } from "./alternate-panels";
import { CORNER_HOLD_DOWN_LB, CORNER_PANEL_IN, crippleFactors, isSdcD, MAX_ANGLED_FT, MAX_BETWEEN_PANELS_FT, MAX_FROM_END_FT, MAX_OFFSET_FT, MAX_WIND_MPH, MIN_TOTAL_IN, panelCredit, seismicFactors, seismicTableApplies, spacingLimit, windFactors, type Factor } from "./bracing-rules";
import { BRACING_METHODS, BRACING_METHODS_REFUSED, isWallBracing, readWallBracingSettings, type AlternatePanelBasis, type BracingMethod, type WallBracingBasis, type WallBracingLine, type WallBracingSettings } from "./wall-bracing-settings";

/**
 * A house's braced wall lines worked out from its walls, by IRC 2021 R602.10
 * under a confirmed IRC 2021 Code of Record. Openings, wall lengths and heights,
 * the lines' spacing and ends all come from the model, so a moved window or wall
 * changes the answer. The table length is the engineer's, with the spacing or
 * line length it was read for: once the walls pass that, it is refused rather
 * than used.
 */

type Elements = Readonly<Record<string, BimElement>>;
export const IRC_BRACING_RULE = "struct.wall_bracing";
const IMPLEMENTED = [{ family: "irc", edition: "2021", rule: IRC_BRACING_RULE }] as const;
const FT = 304.8;
const IN = 25.4;

export interface BracingFinding { readonly severity: "error" | "warning" | "info"; readonly code: string; readonly message: string; readonly ids: readonly string[]; readonly at?: Vec2; readonly line?: string }
export interface BracedPanel { readonly key: string; /** Along its wall from the start, mm. */ readonly u0: number; readonly u1: number; /** Set for the methods of R602.10.6. */ readonly alternate: AlternatePanelRead | null; readonly lineId: string; readonly wallId: string; readonly method: BracingMethod; readonly a: Vec2; readonly b: Vec2; readonly t0: number; readonly t1: number; readonly lengthMm: number; readonly creditMm: number; readonly counted: boolean; readonly why: string | null; readonly holds: number;
  /** On a wall at an angle to its line: it counts for its length along the line. */
  readonly angled: boolean }
export interface BracedLine {
  readonly id: string;
  readonly levelId: string;
  readonly dir: LateralDirection;
  /** Where the line is drawn: across its direction, and its two ends along it. */
  readonly at: number;
  readonly from: number;
  readonly to: number;
  readonly spacingMm: number | null;
  readonly panels: readonly BracedPanel[];
  readonly windFactors: readonly Factor[];
  readonly seismicFactors: readonly Factor[];
  /** After adjustment; null where the table doesn't apply or couldn't be used. */
  readonly windFt: number | null;
  readonly seismicFt: number | null;
  readonly requiredFt: number | null;
  readonly governs: "wind" | "seismic" | "minimum" | null;
  readonly providedFt: number;
  readonly status: "ok" | "short" | "not_worked_out";
}
export interface WallBracingRead {
  readonly id: string;
  readonly settings: WallBracingSettings;
  readonly record: CodeRecordRead;
  readonly lines: readonly BracedLine[];
  readonly findings: readonly BracingFinding[];
  /** Every line has a length and no finding is an error. */
  readonly complete: boolean;
  readonly dependsOn: readonly string[];
}

export const wallBracingSets = (elements: Elements): BimElement[] => elementsOfKind(elements, "component").filter(isWallBracing).sort((a, b) => a.id.localeCompare(b.id));
const cache = new WeakMap<Elements, Map<string, WallBracingRead>>();
/** Its findings print in `units`. */
export function wallBracingOf(elements: Elements, el: BimElement, units: UnitSystem = "imperial"): WallBracingRead | null {
  if (!isWallBracing(el)) return null;
  const byId = cache.get(elements) ?? new Map<string, WallBracingRead>();
  cache.set(elements, byId);
  const had = byId.get(`${units}:${el.id}`);
  if (had) return had;
  const made = readBracing(elements, el, units);
  byId.set(`${units}:${el.id}`, made);
  return made;
}

interface Laid { readonly spec: WallBracingLine; readonly levelId: string; readonly at: number; readonly lo: number; readonly hi: number; readonly panels: readonly BracedPanel[]; readonly perp: readonly number[]; readonly methods: readonly BracingMethod[]; readonly thick: number; readonly topFt: number;
  /** Every full-height piece of its straight walls, along the line. */
  readonly solid: readonly (readonly [number, number])[] }
/** A wall short enough to angle off its line (R602.10.1.4), by its two ends. */
interface Angled { readonly levelId: string | undefined; readonly a: Vec2; readonly b: Vec2 }

function readBracing(elements: Elements, el: BimElement, units: UnitSystem): WallBracingRead {
  const { settings, problems } = readWallBracingSettings(el);
  const findings: BracingFinding[] = [];
  /** To a tenth of a foot, as the section's limits are read, or the model's millimetres. */
  const dist = (mm: number) => (units === "imperial" ? `${(mm / FT).toFixed(1)} ft` : lengthText(mm, units));
  const find = (severity: BracingFinding["severity"], code: string, message: string, ids: readonly string[] = [], more: { at?: Vec2; line?: string } = {}) => findings.push({ severity, code, message: feetIn(message, units), ids: [el.id, ...ids], ...more });
  const depends = new Set<string>([el.id, ...codeRecordIds(elements, "irc")]);
  const record = codeRecordFor(elements, "irc", IRC_BRACING_RULE, IMPLEMENTED);
  const done = (lines: readonly BracedLine[]): WallBracingRead => ({
    id: el.id, settings, record, lines, findings, complete: lines.length > 0 && lines.every((l) => l.status === "ok") && !findings.some((f) => f.severity === "error"), dependsOn: [...depends],
  });
  for (const p of problems) find("error", "unreadable", p);
  if (!record.ok) find("error", "code-of-record", record.reason);
  const b = settings.basis;
  if (!b || !settings.stories.length || !settings.lines.length) { if (!problems.length) find("error", "not-stated", "State the basis, the stories and the braced wall lines."); return done([]); }

  // Buildings this section doesn't cover.
  let covered = record.ok;
  const outside = (code: string, message: string) => { covered = false; find("error", code, message); };
  if (b.wind.mph >= MAX_WIND_MPH) outside("wind-scope", `${b.wind.mph} mph: R602.10 bracing is for ultimate wind speeds under ${MAX_WIND_MPH} mph. Design the walls (structural.lateralSystem)`);
  if (b.seismic.sdc === "E") outside("sdc-scope", "Seismic Design Category E is outside R602.10: design the walls (R301.2.2)");
  if (b.veneer.kind === "above") outside("veneer-scope", "Stone or masonry veneer above the first story is braced by R602.10.6.5 and method BV-WSP. Where they are allowed and what they ask isn't worked out here: design the walls");
  if (b.veneer.kind === "first_story" && isSdcD(b.seismic.sdc)) outside("veneer-scope", "In SDC D, first story stone or masonry veneer has rules of its own in R602.10.6.5 (Table R602.10.3(4) note f). They aren't worked out here: design the walls");
  const crippled = new Map(settings.lines.flatMap((l) => (l.cripple ? [[l.id, l.cripple.under] as const] : [])));
  const stories = Math.max(settings.stories.length, ...settings.stories.map((s) => (s.supports === "roof" ? 1 : s.supports === "roof_1_floor" ? 2 : 3)));
  if (stories > 3) outside("stories-scope", `${stories} stories: the IRC is for three at most (R101.2)`);
  if (b.seismic.sdc === "D2" && stories > 2) outside("d2-stories", "In SDC D2 a dwelling of over two stories is designed, not braced by the tables (Table R602.10.3(3) note h)");
  if (!b.upliftPath) find("warning", "uplift-path", "Say how roof uplift is resisted: Table R602.10.3(1) holds only with an uplift load path by R602.3.5 (R602.10.2.1)");

  const laid: Laid[] = [];
  for (const spec of settings.lines) {
    const l = lay(elements, spec, settings, b, stories, find, dist);
    for (const id of l.reads) depends.add(id);
    if (l.laid) laid.push(l.laid);
  }
  // R602.10.3: a panel counts on one line, whichever of the two at its corner lists it first.
  const angled = settings.lines.flatMap((l) => l.walls).flatMap((w): Angled[] => { const e = elements[w.wall]; return e?.kind === "wall" && isAngled(e) ? [{ levelId: levelOf(elements, e)?.id, a: e.start, b: e.end }] : []; });
  const taken: BracedPanel[] = [];
  laid.forEach((l, i) => {
    const panels = l.panels.map((p): BracedPanel => {
      const had = p.counted ? taken.find((q) => q.wallId === p.wallId && Math.min(q.u1, p.u1) - Math.max(q.u0, p.u0) > 1) : undefined;
      if (!had) { if (p.counted) taken.push(p); return p; }
      find("error", "panel-overlap", `Line ${l.spec.id}: the panel from ${dist(p.u0)} to ${dist(p.u1)} on wall ${p.wallId} is already counted on line ${had.lineId}, and a panel counts on one (R602.10.3)`, [p.wallId], { at: { x: (p.a.x + p.b.x) / 2, y: (p.a.y + p.b.y) / 2 }, line: l.spec.id });
      return { ...p, counted: false, creditMm: 0, holds: 0, why: `counted on line ${had.lineId}` };
    });
    laid[i] = { ...l, panels, lo: projected(l, l.lo, -1, angled), hi: projected(l, l.hi, 1, angled) };
  });
  for (const s of settings.stories) { depends.add(s.level); if (elements[s.level]?.kind !== "level") find("error", "level-missing", `Story level ${s.level} is not in the model`, [s.level]); }

  const read = new Map<string, BracedLine>();
  const line = (l: Laid): BracedLine => {
    const dir = l.spec.direction;
    const same = laid.filter((o) => o.levelId === l.levelId && o.spec.direction === dir);
    const gaps = same.filter((o) => o !== l).map((o) => o.at - l.at);
    const next = [Math.min(...gaps.filter((g) => g > 1)), Math.min(...gaps.filter((g) => g < -1).map((g) => -g))].filter(Number.isFinite);
    const spacingMm = next.length ? Math.max(...next) : null;
    // R602.10.1.1: a line ends at the braced wall line crossing it, else at the end of its exterior walls.
    const across = laid.filter((o) => o.levelId === l.levelId && o.spec.direction !== dir && o.lo - 1 <= l.at + MAX_OFFSET_FT * FT && o.hi + 1 >= l.at - MAX_OFFSET_FT * FT).map((o) => o.at);
    const near = (end: number) => across.filter((c) => Math.abs(c - end) <= MAX_OFFSET_FT * FT).sort((p, q) => Math.abs(p - end) - Math.abs(q - end))[0] ?? end;
    const from = near(l.lo);
    const to = near(l.hi);
    const at = (t: number): Vec2 => (dir === "x" ? { x: t, y: l.at } : { x: l.at, y: t });
    const say = (severity: "error" | "warning" | "info", code: string, message: string, t = (from + to) / 2) => find(severity, code, `Line ${l.spec.id}: ${message}`, l.spec.walls.map((w) => w.wall), { at: at(t), line: l.spec.id });
    const base = { id: l.spec.id, levelId: l.levelId, dir, at: l.at, from, to, spacingMm, panels: l.panels };
    const providedFt = l.panels.reduce((s, p) => s + p.creditMm, 0) / FT;
    const none = (): BracedLine => ({ ...base, windFactors: [], seismicFactors: [], windFt: null, seismicFt: null, requiredFt: null, governs: null, providedFt, status: "not_worked_out" });

    // The line crossing at an end, for what stands round the corner.
    const crossing = (end: number) => laid.find((o) => o.levelId === l.levelId && o.spec.direction !== dir && o.at === end);
    locations(l, from, to, b.seismic.sdc, say, dist, crossing);
    const cs = l.methods.some(isContinuous);
    if (cs && l.methods.some((m) => !isContinuous(m) && !isAlternate(m))) say("error", "mixed-continuous", "continuous sheathing and an intermittent method on one line (R602.10.4.1 items 4 and 5) isn't worked out here");
    else if (!cs && l.methods.length > 1 && (isSdcD(b.seismic.sdc) || (b.seismic.sdc === "C" && b.dwelling.kind === "townhouse"))) say("error", "mixed-methods", `${l.methods.join(" and ")} on one line: mixing along a line isn't allowed in this seismic design category (R602.10.4.1 item 3)`);
    if (l.methods.length > 1 && l.methods.some(isAlternate)) say("info", "mixed-reading", `${l.methods.join(" and ")} on one line: its table lengths are the ones for whichever method needs most (R602.10.4.1)`);
    if (l.methods.includes("CS-G")) say("info", "one-garage-wall", "Method CS-G is for one wall of a garage only (Table R602.10.4 note b). Check the others");
    if (same.some((o) => o.methods.some(isContinuous) !== cs) && (b.wind.mph > 130 || isSdcD(b.seismic.sdc))) say("error", "mixed-lines", "continuous sheathing on some lines of a story and not others is allowed only in SDC A to C at 130 mph or less (R602.10.4.1 item 2)");
    if (cs && !l.spec.ends) say("warning", "continuous-ends", "say how its ends are built: continuous sheathing needs an end condition of R602.10.7");
    if (l.methods.includes("LIB")) say("info", "lib-gypsum", "let-in bracing also needs gypsum board on one side, fastened at 8 in or closer (Table R602.10.3(1) note b)");

    const above = l.spec.cripple ? cripple(l, say) : null;
    if (l.spec.cripple && !above) return none();
    const story = settings.stories.find((s) => s.level === l.levelId);
    if (above) { /* A cripple wall takes its story from the wall above. */ } else if (!story) { say("error", "story-not-stated", `its walls stand on ${l.levelId}, which isn't a stated story`); return none(); }
    else if (l.topFt > story.heightFt + 0.05) say("error", "story-height", `its wall is ${l.topFt.toFixed(1)} ft high, over the stated story height of ${story.heightFt} ft`);
    if (same.length < 2 || spacingMm === null) { say("error", "one-line", `it is the only braced wall line in ${dir} on its story: a story has one at each side`); return none(); }
    const limit = spacingLimit(b);
    const spacingFt = spacingMm / FT;
    if (spacingFt > limit.most + 0.01) { say("error", "spacing", `the next line is ${spacingFt.toFixed(1)} ft away, over the ${limit.most} ft of Table R602.10.1.3`); return none(); }
    if (!covered) return none();

    let failed = false;
    const refuse = (code: string, why: string): null => { failed = true; say("error", code, why); return null; };
    if (above) {
      // The same table length as the line above, as that line adjusts it, with what R602.10.10 adds.
      const length = (kind: "wind" | "seismic") => {
        const [stated, adjusted, was] = kind === "wind" ? [above.spec.wind, above.line.windFt, above.line.windFactors] : [above.spec.seismic, above.line.seismicFt, above.line.seismicFactors];
        const f = crippleFactors(was, l.spec, l.methods, kind);
        return { factors: f.ok ? f.factors : [], ft: stated && adjusted !== null && f.ok ? stated.ft * f.product : null };
      };
      const [w, s] = [length("wind"), length("seismic")];
      if (w.ft === null) { refuse("cripple-above", `line ${above.spec.id} above it isn't worked out, and its length comes from that one (R602.10.10)`); return none(); }
      return finish({ windFactors: w.factors, seismicFactors: s.ft === null ? [] : s.factors, windFt: w.ft, seismicFt: s.ft });
    }
    if (!story) return none();
    const input = { basis: b, story, line: l.spec, methods: l.methods, stories, linesInDirection: same.length, spacingFt };
    const w = windFactors(input);
    const wind = !l.spec.wind ? refuse("wind-length", "state the wind length from Table R602.10.3(1) and its source")
      : spacingFt > l.spec.wind.spacingFt + 0.01 ? refuse("wind-length-stale", `its wind length was read for lines ${l.spec.wind.spacingFt} ft apart, and they are ${spacingFt.toFixed(1)} ft. Read the table again`)
        : !w.ok ? refuse("wind-factor", w.why) : l.spec.wind.ft * w.product;
    const needs = seismicTableApplies(b);
    const lengthFt = (to - from) / FT;
    const s = needs ? seismicFactors(input) : null;
    const seismic = !needs ? null : !l.spec.seismic ? refuse("seismic-length", "state the seismic length from Table R602.10.3(3) and its source: this seismic design category takes the greater of the two")
      : lengthFt > l.spec.seismic.lineLengthFt + 0.01 ? refuse("seismic-length-stale", `its seismic length was read for a ${l.spec.seismic.lineLengthFt} ft line, and it is ${lengthFt.toFixed(1)} ft. Read the table again`)
        : s && !s.ok ? refuse("seismic-factor", s.why) : l.spec.seismic.ft * (s?.ok ? s.product : 1);
    const factors = { windFactors: w.ok ? w.factors : [], seismicFactors: s?.ok ? s.factors : [], windFt: wind, seismicFt: seismic };
    return failed || wind === null ? { ...none(), ...factors } : finish({ ...factors, windFt: wind });

    function finish(factors: Pick<BracedLine, "windFactors" | "seismicFactors" | "seismicFt"> & { readonly windFt: number }): BracedLine {
      const { windFt: wind, seismicFt: seismic } = factors;
      const least = MIN_TOTAL_IN / 12;
      const requiredFt = Math.max(wind, seismic ?? 0, least);
      const governs = requiredFt === least && wind < least && (seismic ?? 0) < least ? "minimum" as const : (seismic ?? 0) > wind ? "seismic" as const : "wind" as const;
      offLine(l, requiredFt, say, dist);
      const ok = providedFt >= requiredFt - 0.005;
      if (!ok) say("error", "short", `${providedFt.toFixed(2)} ft of bracing, ${requiredFt.toFixed(2)} ft needed (${governs === "minimum" ? "the 48 in least" : governs}). Lengthen a pier, add a panel or a line, or design the line`);
      return { ...base, ...factors, requiredFt, governs, providedFt, status: ok ? "ok" : "short" };
    }
  };
  /** The line a cripple line stands under, once that is worked out, or null and why. */
  function cripple(l: Laid, say: Say): { readonly spec: WallBracingLine; readonly line: BracedLine } | null {
    const no = (code: string, why: string): null => { say("error", code, why); return null; };
    const over = laid.find((o) => o.spec.id === l.spec.cripple?.under && !o.spec.cripple && o.spec.direction === l.spec.direction);
    const made = over && read.get(over.spec.id);
    if (!over || !made) return no("cripple-above", `line ${l.spec.cripple?.under}, which it is said to be under, is not a braced wall line of a story running along ${l.spec.direction}`);
    if (isSdcD(b?.seismic.sdc ?? "A")) return no("cripple-scope", "cripple walls in SDC D have a length table and rules of their own (Table R602.10.3(3), R602.10.10), which aren't worked out here: design them");
    if (l.spec.wind || l.spec.seismic) return no("cripple-length", "a cripple wall's length comes from the wall above (R602.10.10): take out the length stated for it");
    if (Math.abs(over.at - l.at) > MAX_OFFSET_FT * FT) return no("cripple-above", `it is ${dist(Math.abs(over.at - l.at))} from line ${over.spec.id}, so it isn't under it`);
    if (over.lo < l.lo - MAX_OFFSET_FT * FT || over.hi > l.hi + MAX_OFFSET_FT * FT) say("warning", "cripple-short", `it doesn't run the whole length of line ${over.spec.id} above. Say what braces the rest`);
    if ([...over.methods].sort().join() !== [...l.methods].sort().join()) return no("cripple-method", `it is ${l.methods.join(" and ")}, and the wall above is ${over.methods.join(" and ")}: a cripple wall is braced by the method above it (R602.10.10)`);
    return { spec: over.spec, line: made };
  }
  // Cripple walls last: their lengths come from the lines above.
  for (const l of [...laid].sort((p, q) => Number(crippled.has(p.spec.id)) - Number(crippled.has(q.spec.id)))) read.set(l.spec.id, line(l));
  const lines = laid.flatMap((l) => read.get(l.spec.id) ?? []);
  if (isSdcD(b.seismic.sdc)) find("info", "diaphragm-ratio", "In SDC D the floor and roof diaphragms are at most 3 times as long as wide (Table R602.10.3(4) note c). Check them: this reads walls only");
  return done(lines);
}

const lengthOf = (w: { readonly start: Vec2; readonly end: Vec2 }) => Math.hypot(w.end.x - w.start.x, w.end.y - w.start.y);
/** How far off x or y a wall runs before it is an angled one. */
const STRAIGHT = Math.cos((1 * Math.PI) / 180);
/** Neither along x nor y, and short enough to be part of the lines it meets (R602.10.1.4). */
const isAngled = (w: { readonly start: Vec2; readonly end: Vec2 }): boolean => {
  const len = lengthOf(w);
  return len > 0 && len <= MAX_ANGLED_FT * FT + 1 && Math.max(Math.abs(w.end.x - w.start.x), Math.abs(w.end.y - w.start.y)) / len < STRAIGHT;
};
/** R602.10.1.4: where an angled wall cuts the corner, the line runs on to the corner it would have made. */
function projected(l: Laid, end: number, way: 1 | -1, angled: readonly Angled[]): number {
  const dir = l.spec.direction;
  const near = l.thick + 25;
  return angled.filter((w) => w.levelId === l.levelId).flatMap((w) => [[w.a, w.b], [w.b, w.a]] as const)
    .filter(([p]) => Math.abs(alongOf(dir, p) - end) <= near && l.perp.some((q) => Math.abs(perpOf(dir, p) - q) <= near))
    .map(([, q]) => alongOf(dir, q)).reduce((m, t) => (way > 0 ? Math.max(m, t) : Math.min(m, t)), end);
}

type Say = (severity: "error" | "warning" | "info", code: string, message: string, t?: number) => void;

/** The least panel length, and what R602.10.6 found, for a panel of one of its methods. */
export interface AlternatePanelRead { readonly stated: AlternatePanelBasis | null; readonly leastIn: number | null; readonly openingMm: number | null; readonly problem: AlternatePanel["problem"] }

/** The line's panels from its walls: full-height pieces between openings, or the stretches the engineer names. */
function lay(elements: Elements, spec: WallBracingLine, settings: WallBracingSettings, basis: WallBracingBasis, stories: number, find: (s: "error" | "warning" | "info", code: string, message: string, ids?: readonly string[], more?: { at?: Vec2; line?: string }) => void, dist: (mm: number) => string): { readonly laid: Laid | null; readonly reads: readonly string[] } {
  const dir = spec.direction;
  const reads: string[] = [];
  const panels: BracedPanel[] = [];
  const perp: number[] = [];
  const methods = new Set<BracingMethod>();
  const solid: [number, number][] = [];
  let lo = Infinity, hi = -Infinity, thick = 0, topFt = 0;
  let levelId: string | null = null;
  const bad = (code: string, message: string, ids: readonly string[]) => find("error", code, `Line ${spec.id}: ${message}`, ids, { line: spec.id });
  for (const item of spec.walls) {
    reads.push(item.wall);
    const w = elements[item.wall];
    if (w?.kind !== "wall") { bad("wall-missing", `wall ${item.wall} is not in the model`, [item.wall]); continue; }
    const level = levelOf(elements, w);
    if (level) reads.push(level.id);
    const len = Math.hypot(w.end.x - w.start.x, w.end.y - w.start.y);
    const d = { x: (w.end.x - w.start.x) / (len || 1), y: (w.end.y - w.start.y) / (len || 1) };
    // The part of a panel's length that lies along the line: all of it, but on an angled wall.
    const share = Math.abs(alongOf(dir, d));
    const angled = isAngled(w);
    if (share < STRAIGHT && !angled) { bad("wall-direction", len > MAX_ANGLED_FT * FT && Math.min(share, Math.abs(perpOf(dir, d))) > Math.sin((1 * Math.PI) / 180) ? `wall ${w.id} is at an angle to ${dir} and ${dist(len)} long. Over 8 ft it is a braced wall line of its own (R602.10.1.4), and one that isn't along x or y isn't worked out here: design it` : `wall ${w.id} doesn't run along ${dir}`, [w.id]); continue; }
    if (levelId && level && level.id !== levelId) { bad("two-stories", `wall ${w.id} stands on another story. Give each story its own lines`, [w.id]); continue; }
    levelId = level?.id ?? levelId;
    if (!(item.method in BRACING_METHODS)) {
      const known = (BRACING_METHODS_REFUSED as readonly string[]).includes(item.method);
      bad("method", known ? `method ${item.method} isn't worked out here, so its panels aren't counted. Check it by R602.10 yourself, or design the line` : `${item.method} is not a bracing method of Table R602.10.4`, [w.id]);
      continue;
    }
    const method = item.method as BracingMethod;
    methods.add(method);
    const openings = openingsOf(elements, w);
    for (const o of openings) reads.push(o.id);
    const profile = wallBodyProfile(w);
    const height = profile ? Math.min(...profile.map((p) => p.topMm)) - Math.max(...profile.map((p) => p.baseMm)) : w.height;
    if (profile && Math.max(...profile.map((p) => p.topMm)) - Math.min(...profile.map((p) => p.topMm)) > 25) find("warning", "raked-wall", `Line ${spec.id}: wall ${w.id} has a sloping top. Its lowest height is used for the least panel length`, [w.id], { line: spec.id });
    topFt = Math.max(topFt, height / FT);
    thick = Math.max(thick, w.thickness);
    const pieces = fullHeightPieces(len, openings.map((o) => ({ u0: o.centerMm - o.widthMm / 2, u1: o.centerMm + o.widthMm / 2 })));
    const mid = { x: (w.start.x + w.end.x) / 2, y: (w.start.y + w.end.y) / 2 };
    const p0 = perpOf(dir, mid);
    if (!angled) { perp.push(p0); for (const q of pieces) solid.push([q.s0, q.s1].map((u) => alongOf(dir, { x: w.start.x + d.x * u, y: w.start.y + d.y * u })).sort((x, y) => x - y) as [number, number]); }
    const ends = [alongOf(dir, w.start), alongOf(dir, w.end)];
    lo = Math.min(lo, ...ends);
    hi = Math.max(hi, ...ends);
    const stated = item.panels?.map((p) => ({ s0: p.from * FT, s1: p.to * FT }));
    for (const p of stated ?? []) if (!pieces.some((q) => p.s0 >= q.s0 - 1 && p.s1 <= q.s1 + 1 && p.s1 > p.s0)) bad("panel-opening", `the panel from ${dist(p.s0)} to ${dist(p.s1)} on wall ${w.id} isn't full height: an opening or the wall's end cuts it`, [w.id]);
    const use = stated ? stated.filter((p) => pieces.some((q) => p.s0 >= q.s0 - 1 && p.s1 <= q.s1 + 1 && p.s1 > p.s0)) : pieces;
    const story = settings.stories.find((s) => s.level === levelId);
    const said = new Set<string>();
    use.forEach((p) => {
      const pt = (u: number): Vec2 => ({ x: w.start.x + d.x * u, y: w.start.y + d.y * u });
      const [a, e] = [pt(p.s0), pt(p.s1)];
      const lengthIn = (p.s1 - p.s0) / IN;
      const beside = openings.filter((o) => Math.abs(o.centerMm + o.widthMm / 2 - p.s0) < 5 || Math.abs(o.centerMm - o.widthMm / 2 - p.s1) < 5);
      const alt = isAlternate(method) ? alternatePanel({ method, lengthIn, wallHeightFt: height / FT, beside: beside.map((o) => ({ widthFt: o.widthMm / FT, headFt: (o.sillMm + o.heightMm) / FT })), basis, story, stories, stated: item.alternate }) : null;
      if (alt?.problem && alt.why && !said.has(alt.why)) { said.add(alt.why); find("error", `alternate-${alt.problem}`, `Line ${spec.id}, wall ${w.id}: ${alt.why}`, [w.id], { at: { x: (a.x + e.x) / 2, y: (a.y + e.y) / 2 }, line: spec.id }); }
      const over = panels.some((q) => q.wallId === w.id && q.counted && Math.min(q.u1, p.s1) - Math.max(q.u0, p.s0) > 1);
      if (over) bad("panel-overlap", `the panel from ${dist(p.s0)} to ${dist(p.s1)} on wall ${w.id} overlaps another, and a length counts once`, [w.id]);
      const c = over ? { counted: false, creditIn: 0, why: "overlaps another panel", holds: 0 } : alt ? { ...alt, holds: alt.counted ? 1 : 0 } : panelCredit({ method, lengthIn, wallHeightFt: height / FT, sdc: basis.seismic.sdc, ...(item.sides ? { sides: item.sides } : {}), ...(spec.minPanelIn ? { minPanelIn: spec.minPanelIn.in } : {}) });
      panels.push({ key: `${spec.id}-${w.id}-${panels.filter((q) => q.wallId === w.id).length + 1}`, u0: p.s0, u1: p.s1, alternate: alt ? { stated: item.alternate ?? null, leastIn: alt.leastIn, openingMm: beside.length ? Math.max(...beside.map((o) => o.widthMm)) : null, problem: alt.problem } : null, lineId: spec.id, wallId: w.id, method, a, b: e, t0: Math.min(alongOf(dir, a), alongOf(dir, e)), t1: Math.max(alongOf(dir, a), alongOf(dir, e)), lengthMm: p.s1 - p.s0, creditMm: c.creditIn * IN * (angled ? share : 1), counted: c.counted, why: angled && c.counted ? `${c.why ? `${c.why}; ` : ""}at an angle: its length along the line (R602.10.3)` : c.why, angled, holds: c.holds });
    });
    if (isAlternate(method) && method !== "CS-G" && !item.alternate?.figure) find("warning", "alternate-figure", `Line ${spec.id}: say that wall ${w.id}'s ${method} panels are built to the figure of R602.10.6. Its header, studs, nailing, bolts and footing aren't checked here`, [w.id], { line: spec.id });
  }
  if (!perp.length || !levelId) { if (panels.length) bad("wall-direction", `none of its walls runs along ${dir}: an angled wall is part of the line it meets (R602.10.1.4)`, []); return { laid: null, reads }; }
  if (methods.has("CS-WSP") && !spec.minPanelIn) bad("continuous-least", "state minPanelIn: a continuously sheathed panel's least length turns on the opening beside it (Table R602.10.5)", []);
  panels.sort((a, b) => a.t0 - b.t0);
  return { laid: { spec, levelId, at: place(perp), lo, hi, panels, perp, methods: [...methods], thick, topFt, solid }, reads };
}

/** Where the line is drawn: the middle of its walls, so one 4 ft from it either way is on it. */
const place = (perp: readonly number[]): number => (Math.min(...perp) + Math.max(...perp)) / 2;

/** R602.10.1.2: walls within 4 ft of the line, and at most two thirds of the length needed to one side. */
function offLine(l: Laid, requiredFt: number, say: Say, dist: (mm: number) => string): void {
  const spread = Math.max(...l.perp) - Math.min(...l.perp);
  if (spread / 2 > MAX_OFFSET_FT * FT + 1) say("error", "offset", `its walls are ${dist(spread)} apart across it. Each is within 4 ft of one line, so 8 ft at most (R602.10.1.2)`);
  else if (spread > 25) {
    const side = (sign: 1 | -1) => l.panels.filter((p) => !p.angled && sign * (perpOf(l.spec.direction, p.a) - l.at) > 1).reduce((s, p) => s + p.creditMm, 0) / FT;
    const most = Math.max(side(1), side(-1));
    // Only the panels the line needs are held to it: enough on the lighter side for a third of the length.
    const lighter = Math.min(side(1), side(-1));
    if (lighter < requiredFt / 3 - 0.005) say("error", "one-side", `${most.toFixed(1)} ft of its bracing is on one side of it and ${lighter.toFixed(1)} ft on the other. At most two thirds of the ${requiredFt.toFixed(1)} ft needed may be on one side (R602.10.1.2)`);
  }
}

/** R602.10.2.2 and R602.10.2.3: how many panels, how far from the ends and from each other. */
function locations(l: Laid, from: number, to: number, sdc: Parameters<typeof panelCredit>[0]["sdc"], say: Say, dist: (mm: number) => string, crossing: (end: number) => Laid | undefined): void {
  const on = l.panels.filter((p) => p.counted);
  const first = on[0];
  if (!first) { say("error", "no-panels", `no panel counts${l.panels[0]?.why ? `: ${l.panels[0].why}` : ""}`); return; }
  if (on.reduce((n, p) => n + p.holds, 0) < 2 && ((to - from) / FT > 16 + 0.01 || first.lengthMm < 48 * IN - 1)) say("error", "panel-count", (to - from) / FT > 16.01 ? "a line over 16 ft has at least two panels (R602.10.2.3)" : "one panel does only if it is 48 in or longer (R602.10.2.3)");
  const last = on.reduce((m, p) => (p.t1 > m.t1 ? p : m), first);
  const gaps: readonly (readonly [number, number, BracingMethod])[] = [[first.t0 - from, from, first.method], [to - last.t1, to, last.method]];
  const atEnd = l.thick + 25;
  for (const [gap, t, method] of gaps) {
    if (gap > MAX_FROM_END_FT * FT + 1) say("error", "end-distance", `its nearest panel starts ${dist(gap)} from the end, over the 10 ft of R602.10.2.2`, t);
    // R602.10.2.2.1 exception 2: these may stand back from the end as they are.
    else if (gap > atEnd && isSdcD(sdc) && method !== "ABW" && method !== "PFH") {
      if (method !== "WSP" && !isContinuous(method)) say("error", "end-panel", `no panel at its end, ${dist(gap)} short: this seismic design category wants one there (R602.10.2.2.1)`, t);
      else if (!l.spec.ends) say("error", "end-panel", `its nearest panel is ${dist(gap)} from the end. In SDC D that needs a 24 in panel each side of the corner, or an 1,800 lb hold-down (R602.10.2.2.1 exception 1): state which`, t);
      else if (l.spec.ends.as === "hold_down") {
        const lb = l.spec.ends.holdDownLb;
        if (lb === undefined) say("warning", "end-hold-down", `state its end hold-downs' allowable load (holdDownLb): R602.10.2.2.1 exception 1 asks for ${CORNER_HOLD_DOWN_LB} lb`, t);
        else if (lb < CORNER_HOLD_DOWN_LB) say("error", "end-hold-down", `its end hold-downs are ${lb} lb, under the ${CORNER_HOLD_DOWN_LB} lb of R602.10.2.2.1 exception 1`, t);
      } else {
        // The 24 in panel on each side of the corner, on the walls as drawn.
        const round = crossing(t);
        const at = (own: Laid, c: number) => Math.max(0, ...own.solid.filter(([p, q]) => Math.min(Math.abs(p - c), Math.abs(q - c)) <= atEnd || (p < c && q > c)).map(([p, q]) => q - p));
        const [here, there] = [at(l, t), round ? at(round, l.at) : null];
        if (here < CORNER_PANEL_IN * IN - 1 || (there !== null && there < CORNER_PANEL_IN * IN - 1)) say("error", "corner-return", `its corner has ${dist(here)} of full-height wall on this side and ${there === null ? "none read" : dist(there)} round it. The panel each side is 24 in at least (R602.10.2.2.1 exception 1)`, t);
        else if (there === null) say("warning", "corner-return", "no braced wall line is stated round its corner, so the 24 in panel there wasn't checked (R602.10.2.2.1 exception 1)", t);
      }
    }
  }
  let reach = first.t1;
  for (const p of on.slice(1)) {
    if (p.t0 - reach > MAX_BETWEEN_PANELS_FT * FT + 1) say("error", "panel-gap", `${dist(p.t0 - reach)} between panels, over the 20 ft of R602.10.2.2`, (p.t0 + reach) / 2);
    reach = Math.max(reach, p.t1);
  }
}
