// SPDX-License-Identifier: Apache-2.0
import { elementsOfKind, fineLengthText, levelOf, lengthText, querySurfaceProfile, wallBodyProfile, type BimElement, type UnitSystem, type Vec2 } from "@permitzip/bim-kernel";
import { drawnFootingThicknessMm, footingPlanOutline, footingTopMm } from "../bodies";
import { codeRecordFor, codeRecordIds, type CodeRecordRead } from "../code-record";
import { readFootingSteps } from "../footing-outline";
import { isStructuralWall, isWallFooting, overFooting } from "../stem-walls";
import { framingSetsByWall } from "../wall-material";
import { wallFramingOf } from "../wood-framing/wall-framing-from-model";
import { depthCheck, placeSillBolts, type AnchorCriteria, type CoverRead, type DepthCheck } from "./embedment";
import { isFoundationDepth, readFoundationDepthSettings, type FoundationDepthSettings, type FoundationGrade } from "./foundation-depth-settings";

/**
 * A foundation depth review read against its model: the cover over each
 * listed footing from the real ground, the depths it is held to, and the
 * bolts through each sill plate. Every view goes through here.
 */

type Elements = Readonly<Record<string, BimElement>>;
const IN = 25.4;
const IRC_RULE = "R403.1.4 footing depth and R403.1.6 sill anchorage";
const IRC_RULES = [{ family: "irc", edition: "2021", rule: IRC_RULE }] as const;
/** IRC 2021 R403.1.4: exterior footings, below undisturbed ground. */
const IRC_MIN_DEPTH_IN = 12;
/** IRC 2021 R403.1.6: bolt size, embedment, spacing, end distance and count for wood sills, before any seismic change. */
const IRC_SILL = { diameterIn: 0.5, embedIn: 7, spacingIn: 72, endMaxIn: 12, endDiameters: 7, perPiece: 2 } as const;

export const FOUNDATION_DEPTH_NOT_CHECKED = "Not checked: soil bearing, settlement, frost heave of adjoining work, slopes and setbacks, frost reaching in from the side where the ground falls away, bolt strength and concrete edge distance, joints in a sill plate longer than stock lumber, plate washers and the closer bolts of seismic braced walls.";

export interface FoundationDepthFinding { readonly code: string; readonly severity: "error" | "warning" | "info"; readonly message: string; readonly ids: readonly string[]; readonly at?: Vec2 }
export interface FootingDepthRead {
  readonly id: string; readonly mark: string; readonly place: "exterior" | "interior"; readonly bottomMm: number; readonly lowestGradeMm: number | null;
  /** From the lowest ground beside it down to its bottom. Its shallowest bottom, where it steps. */
  readonly coverMm: number | null;
  readonly at: Vec2 | null;
  readonly frost: DepthCheck; readonly minimum: DepthCheck; readonly basis: string;
}
export interface SillBolt { readonly wallId: string; readonly plate: string; readonly at: Vec2; readonly plateBottomMm: number; readonly plateTopMm: number; /** The concrete it goes into, or null when none was found under it. */ readonly intoId: string | null }
export interface SillPlateRead { readonly wallId: string; readonly plate: string; readonly lengthMm: number; readonly bolts: number; readonly widestGapMm: number; readonly why: string | null }
export interface FoundationDepthRead {
  readonly id: string; readonly settings: FoundationDepthSettings | null; readonly code: CodeRecordRead;
  readonly footings: readonly FootingDepthRead[]; readonly plates: readonly SillPlateRead[]; readonly bolts: readonly SillBolt[]; readonly criteria: AnchorCriteria | null;
  readonly findings: readonly FoundationDepthFinding[];
  /** Everything listed was checked. Not a finding that it passed. */
  readonly complete: boolean;
  readonly dependsOn: readonly string[];
}

const markOf = (el: BimElement): string => {
  const v = "values" in el ? (el.values as Readonly<Record<string, unknown>> | undefined) : undefined;
  const mark = v?.mark ?? v?.["struct.wall_mark"];
  return typeof mark === "string" && mark ? mark : el.id;
};

/** The lowest ground along a footing's outline, over every surface given: exact between corners, not sampled. */
function groundBeside(elements: Elements, outline: readonly Vec2[], grade: FoundationGrade | undefined): CoverRead {
  if (!grade) return { ok: false, why: "No ground is given: name the ground surfaces or state its elevation." };
  const first = outline[0];
  if (!first) return { ok: false, why: "The footing has no outline." };
  if ("elevationIn" in grade) return { ok: true, lowestGradeMm: grade.elevationIn * IN, at: first };
  let low: { z: number; at: Vec2 } | null = null;
  for (const id of grade.surfaces) {
    const surface = elements[id];
    if (!surface) return { ok: false, why: `The ground surface ${id} is not in the model.` };
    for (const [i, a] of outline.entries()) {
      const b = outline[(i + 1) % outline.length] ?? a;
      const l = Math.hypot(b.x - a.x, b.y - a.y);
      if (l < 1e-3) continue;
      const pieces = querySurfaceProfile(elements, a, b, { elementId: surface.id });
      if (!pieces) return { ok: false, why: `${id} is not a ground surface that can be cut.` };
      if (pieces.some((p) => p.conflicting)) return { ok: false, why: `The ground surface ${id} disagrees with itself beside the footing.` };
      let to = 0;
      for (const p of pieces) {
        if (p.fromMm > to + 1) break;
        to = Math.max(to, p.toMm);
        for (const [s, z] of [[p.fromMm, p.fromElevationMm], [p.toMm, p.toElevationMm]] as const) if (!low || z < low.z - 1e-6) low = { z, at: { x: a.x + ((b.x - a.x) * s) / l, y: a.y + ((b.y - a.y) * s) / l } };
      }
      if (to < l - 1) return { ok: false, why: `The ground surface ${id} doesn't reach all round the footing.` };
    }
  }
  return low ? { ok: true, lowestGradeMm: low.z, at: low.at } : { ok: false, why: "No ground was found beside the footing." };
}

/** The concrete right under a bolt that is deep enough to hold it. */
function concreteUnder(elements: Elements, wallIds: readonly BimElement[], footings: readonly BimElement[], p: Vec2, plateBottomMm: number, embedMm: number): { readonly id: string; readonly deep: boolean } | null {
  let shallow: string | null = null;
  const take = (id: string, top: number, bottom: number): boolean => {
    if (Math.abs(top - plateBottomMm) > 13) return false;
    if (top - bottom >= embedMm - 0.5) return true;
    shallow ??= id;
    return false;
  };
  for (const w of wallIds) {
    if (w.kind !== "wall") continue;
    const l = Math.hypot(w.end.x - w.start.x, w.end.y - w.start.y);
    if (l < 1e-6) continue;
    const d = { x: (w.end.x - w.start.x) / l, y: (w.end.y - w.start.y) / l };
    const along = (p.x - w.start.x) * d.x + (p.y - w.start.y) * d.y;
    if (along < -1 || along > l + 1 || Math.abs((p.y - w.start.y) * d.x - (p.x - w.start.x) * d.y) > w.thickness / 2) continue;
    const floor = levelOf(elements, w)?.elevationMm;
    const profile = wallBodyProfile(w);
    if (floor === undefined) continue;
    const tops = profile?.map((q) => q.topMm) ?? [w.height];
    const bases = profile?.map((q) => q.baseMm) ?? [0];
    if (take(w.id, floor + Math.min(...tops), floor + Math.max(...bases))) return { id: w.id, deep: true };
  }
  for (const f of footings) {
    const top = footingTopMm(elements, f);
    const outline = footingPlanOutline(f);
    if (top === null || !outline || Math.abs(top - plateBottomMm) > 13 || !overFooting(outline, p, 0)) continue;
    if (take(f.id, top, top - (shallowestMm(elements, f) ?? 0))) return { id: f.id, deep: true };
  }
  return shallow ? { id: shallow, deep: false } : null;
}
/** A footing's thickness where it is thinnest. */
function shallowestMm(elements: Elements, el: BimElement): number | null {
  const steps = readFootingSteps(el.kind === "component" ? el.values : undefined);
  return steps.kind === "ok" ? steps.steps[0]?.thicknessMm ?? null : drawnFootingThicknessMm(elements, el);
}

const cache = new WeakMap<Elements, Map<string, FoundationDepthRead>>();
export function foundationDepthOf(elements: Elements, el: BimElement, units: UnitSystem = "imperial"): FoundationDepthRead | null {
  if (!isFoundationDepth(el)) return null;
  const all = cache.get(elements) ?? new Map<string, FoundationDepthRead>();
  cache.set(elements, all);
  const key = `${el.id}|${units}`;
  let hit = all.get(key);
  if (!hit) all.set(key, (hit = build(elements, el, units)));
  return hit;
}

function build(elements: Elements, el: BimElement, units: UnitSystem): FoundationDepthRead {
  const { settings: s, problems } = readFoundationDepthSettings(el);
  const code = codeRecordFor(elements, "irc", IRC_RULE, IRC_RULES);
  const findings: FoundationDepthFinding[] = problems.map((p) => ({ code: "settings", severity: "error", message: `${p}. State the review again.`, ids: [el.id] }));
  const deps = new Set<string>([el.id, ...codeRecordIds(elements, "irc")]);
  const empty = { id: el.id, settings: s, code, footings: [], plates: [], bolts: [], criteria: null, complete: false };
  if (!s) return { ...empty, findings: findings.length ? findings : [{ code: "settings", severity: "error", message: "This foundation depth review states nothing yet.", ids: [el.id] }], dependsOn: [...deps] };
  const add = (c: string, severity: FoundationDepthFinding["severity"], message: string, ids: readonly string[] = [el.id], at?: Vec2) => { findings.push({ code: c, severity, message, ids, ...(at ? { at } : {}) }); };
  const say = (mm: number) => lengthText(mm, units);
  const fine = (mm: number) => fineLengthText(mm, units);

  const frostMm = s.frost?.status === "confirmed" ? s.frost.depthIn * IN : null;
  const noFrost = s.frost ? "The frost depth given is for information only. Confirm it with the building official." : "No frost depth is stated.";
  if (!s.frost) add("no-frost", "warning", "No frost depth is stated, so none is checked. Get it from the building official.");
  else if (s.frost.status === "informational") add("frost-informational", "warning", `The frost depth of ${say(s.frost.depthIn * IN)} is for information only. It checks nothing until it is confirmed.`);
  if (!s.jurisdiction) add("no-jurisdiction", "warning", "No jurisdiction is stated. Frost depth and local changes to the code are set by it.");
  if (!s.geotechnical) add("no-geotechnical", "info", "No geotechnical report is stated. Its least bearing depth, if any, is not checked.");

  const minimumMm = s.minimum ? s.minimum.depthIn * IN : code.ok ? IRC_MIN_DEPTH_IN * IN : null;
  const minimumBasis = s.minimum ? s.minimum.source : "IRC 2021 R403.1.4";
  const noMinimum = code.ok ? "" : `No least depth is stated, and the code's isn't used: ${code.reason}`;
  if (minimumMm === null) add("no-minimum", "warning", noMinimum);

  const grades = [s.grade, ...s.footings.map((f) => f.grade)].filter((g): g is FoundationGrade => g !== undefined);
  for (const g of grades) if ("surfaces" in g) for (const id of g.surfaces) deps.add(id);
  if (grades.some((g) => "surfaces" in g && g.surfaces.length === 1)) add("one-surface", "info", "Depth is measured from one ground surface. Name the undisturbed ground too if the finished ground is higher.");

  const footings: FootingDepthRead[] = [];
  for (const f of s.footings) {
    deps.add(f.id);
    const footing = elements[f.id];
    const outline = footing && isWallFooting(footing) ? footingPlanOutline(footing) : null;
    const top = footing && outline ? footingTopMm(elements, footing) : null;
    const thick = footing && outline ? shallowestMm(elements, footing) : null;
    if (!footing || !outline || top === null) { add("no-footing", "error", `${f.id} is ${footing ? "not a footing that can be measured" : "not in the model"}.`, [el.id, f.id]); continue; }
    if (footing.kind === "component" && footing.typeId) deps.add(footing.typeId);
    const mark = markOf(footing);
    if (thick === null) { add("no-thickness", "error", `${mark} has no thickness, so its bottom isn't known.`, [f.id]); continue; }
    const bottomMm = top - thick;
    const ground = groundBeside(elements, outline, f.grade ?? s.grade);
    const coverMm = ground.ok ? ground.lowestGradeMm - bottomMm : null;
    const noCover = ground.ok ? "" : ground.why;
    const frost: DepthCheck = f.exception ? { status: "excepted", requiredMm: frostMm, why: `${f.exception.kind.replace(/_/g, " ")}: ${f.exception.source}` } : depthCheck(coverMm, noCover, frostMm, noFrost, s.frost?.source ?? "");
    const minimum: DepthCheck = f.place === "interior" ? { status: "not_applicable", requiredMm: null, why: "An interior footing: the least depth is for exterior ones." } : depthCheck(coverMm, noCover, minimumMm, noMinimum, minimumBasis);
    const at = ground.ok ? ground.at : null;
    if (!ground.ok) add("no-ground", "warning", `${mark}: ${ground.why}`, [f.id]);
    const asked = Math.max(...[frost, minimum].flatMap((c) => (c.status === "short" && c.requiredMm !== null ? [c.requiredMm] : [])), -1);
    if (asked >= 0 && coverMm !== null) add(coverMm < 0 ? "above-ground" : "short", "error", coverMm < 0
      ? `${mark}: its bottom is ${say(-coverMm)} above the lowest ground beside it.`
      : `${mark} bears ${say(coverMm)} below the lowest ground beside it, and ${say(asked)} is asked for (${frost.status === "short" && frost.requiredMm === asked ? "frost depth" : "least depth"}).`, [f.id], at ?? undefined);
    footings.push({ id: f.id, mark, place: f.place, bottomMm, lowestGradeMm: ground.ok ? ground.lowestGradeMm : null, coverMm, at, frost, minimum, basis: noCover });
  }

  const anchors = s.anchors ? sillAnchors(elements, s.anchors, code, deps, add, fine) : { plates: [], bolts: [], criteria: null, open: false };
  return {
    id: el.id, settings: s, code, footings, plates: anchors.plates, bolts: anchors.bolts, criteria: anchors.criteria, findings,
    complete: footings.length === s.footings.length && footings.every((f) => f.frost.status !== "not_checked" && f.minimum.status !== "not_checked") && !anchors.open,
    dependsOn: [...deps],
  };
}

function sillAnchors(
  elements: Elements, a: NonNullable<FoundationDepthSettings["anchors"]>, code: CodeRecordRead, deps: Set<string>,
  add: (c: string, severity: FoundationDepthFinding["severity"], message: string, ids?: readonly string[], at?: Vec2) => void, fine: (mm: number) => string,
): { readonly plates: SillPlateRead[]; readonly bolts: SillBolt[]; readonly criteria: AnchorCriteria | null; readonly open: boolean } {
  const none = { plates: [], bolts: [], criteria: null, open: true };
  let criteria: AnchorCriteria;
  if (a.rule === "irc") {
    if (!code.ok) { add("anchor-code", "warning", `Sill bolts are not laid out by the IRC: ${code.reason}`); return none; }
    if (a.diameterIn < IRC_SILL.diameterIn || a.embedIn < IRC_SILL.embedIn) { add("anchor-size", "error", `The bolts are ${fine(a.diameterIn * IN)} with ${fine(a.embedIn * IN)} embedment. IRC 2021 R403.1.6 asks for at least ${fine(IRC_SILL.diameterIn * IN)} and ${fine(IRC_SILL.embedIn * IN)}.`); return none; }
    criteria = { diameterIn: a.diameterIn, embedIn: a.embedIn, spacingIn: IRC_SILL.spacingIn, endMinIn: IRC_SILL.endDiameters * a.diameterIn, endMaxIn: IRC_SILL.endMaxIn, perPiece: IRC_SILL.perPiece, source: "IRC 2021 R403.1.6" };
  } else criteria = { ...a.rule, diameterIn: a.diameterIn, embedIn: a.embedIn };

  const sets = framingSetsByWall(elements);
  const concrete = elementsOfKind(elements, "wall").filter(isStructuralWall);
  const footings = elementsOfKind(elements, "component").filter(isWallFooting);
  const plates: SillPlateRead[] = [];
  const bolts: SillBolt[] = [];
  let open = false;
  for (const wallId of new Set(a.walls)) {
    deps.add(wallId);
    const wall = elements[wallId];
    const set = sets.get(wallId)?.[0];
    const read = set ? wallFramingOf(elements, set) : null;
    if (wall?.kind !== "wall" || !read?.members.length) { open = true; add("no-framing", "error", `${wallId} is ${wall?.kind === "wall" ? "not framed, so it has no sill plate to bolt. Frame it first" : "not a wall in the model"}.`, [wallId]); continue; }
    for (const d of read.dependsOn) deps.add(d);
    if (set) deps.add(set.id);
    const floor = levelOf(elements, wall)?.elevationMm ?? 0;
    const l = Math.hypot(wall.end.x - wall.start.x, wall.end.y - wall.start.y) || 1;
    const d = { x: (wall.end.x - wall.start.x) / l, y: (wall.end.y - wall.start.y) / l };
    const lowest = Math.min(...read.members.filter((m) => m.role === "bottom_plate").map((m) => m.z0));
    for (const plate of read.members.filter((m) => m.role === "bottom_plate" && m.z0 < lowest + 1).sort((p, q) => p.u0 - q.u0)) {
      const on = read.members.filter((m) => m.role !== "bottom_plate" && m.z0 < plate.z1 + 80 && m.u1 > plate.u0 && m.u0 < plate.u1).map((m) => [m.u0 - a.clearIn * IN, m.u1 + a.clearIn * IN] as const);
      const placed = placeSillBolts(plate.u0, plate.u1, on, criteria);
      const lengthMm = plate.u1 - plate.u0;
      if ("why" in placed) { open = true; plates.push({ wallId, plate: plate.key, lengthMm, bolts: 0, widestGapMm: 0, why: placed.why }); add("no-bolts", "warning", `A ${fine(lengthMm)} sill plate of ${wallId} gets no bolts: ${placed.why}. Detail it by hand.`, [wallId]); continue; }
      const v = (plate.v0 + plate.v1) / 2;
      const plateBottomMm = floor + plate.zBottom;
      const missing = { none: 0, shallow: 0 };
      for (const u of placed.at) {
        const at = { x: wall.start.x + d.x * u - d.y * v, y: wall.start.y + d.y * u + d.x * v };
        const under = concreteUnder(elements, concrete, footings, at, plateBottomMm, a.embedIn * IN);
        if (!under) missing.none++; else { deps.add(under.id); if (!under.deep) missing.shallow++; }
        bolts.push({ wallId, plate: plate.key, at, plateBottomMm, plateTopMm: floor + plate.zTop, intoId: under?.deep ? under.id : null });
      }
      if (missing.none) { open = true; add("no-concrete", "warning", `${missing.none} of ${placed.at.length} bolts in a plate of ${wallId} have no concrete wall or footing right under them.`, [wallId]); }
      if (missing.shallow) { open = true; add("thin-concrete", "error", `The concrete under ${missing.shallow} bolts of ${wallId} is not deep enough for ${fine(a.embedIn * IN)} embedment.`, [wallId]); }
      plates.push({ wallId, plate: plate.key, lengthMm, bolts: placed.at.length, widestGapMm: Math.max(0, ...placed.at.slice(1).map((p, i) => p - (placed.at[i] ?? p))), why: null });
    }
  }
  return { plates, bolts, criteria, open };
}
