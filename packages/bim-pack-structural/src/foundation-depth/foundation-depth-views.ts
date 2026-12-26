// SPDX-License-Identifier: Apache-2.0
import { fineLengthText, levelOf, lengthText, unitSystemOf, type ClassPlanGraphicsRow, type ClassSolidPart, type ClassSolidsRow, type ModelState, type PlanGraphic, type Vec2 } from "@permitzip/bim-kernel";
import type { CalcSheetBuildRequest, CalcSheetSpec, CalcSheetTemplateRow } from "@permitzip/bim-kernel/calc-sheets";
import type { BlockDependencyDef, PlayValuesRow } from "@permitzip/bim-pack/runtime";
import { printableCalcText as print } from "../calc-words";
import type { DepthCheck } from "./embedment";
import { FOUNDATION_DEPTH_NOT_CHECKED, foundationDepthOf, type FoundationDepthRead } from "./foundation-depth-from-model";
import { FOUNDATION_BOLTS_DRAWN_KEY, FOUNDATION_DEPTH_CLASS, isFoundationDepth, readDrawnBolts } from "./foundation-depth-settings";

const ring = (c: Vec2, r: number): Vec2[] => Array.from({ length: 8 }, (_, i) => ({ x: c.x + r * Math.cos(((i + 0.5) * Math.PI) / 4), y: c.y + r * Math.sin(((i + 0.5) * Math.PI) / 4) }));

type DrawnBolt = readonly [x: number, y: number, z0: number, z1: number, radius: number];
/** From their embedment to an inch over the plate. */
const boltsOf = (read: FoundationDepthRead): DrawnBolt[] => {
  const c = read.criteria;
  const r = (n: number) => Math.round(n * 100) / 100;
  return c ? read.bolts.map((b): DrawnBolt => [r(b.at.x), r(b.at.y), r(b.plateBottomMm - c.embedIn * 25.4), r(b.plateTopMm + 25.4), r((c.diameterIn * 25.4) / 2)]) : [];
};
/** The sill bolts. The footings and walls draw themselves. */
export const FOUNDATION_DEPTH_BODY: ClassSolidsRow = {
  classId: FOUNDATION_DEPTH_CLASS, label: "Foundation depth review",
  solids(el, ctx) {
    if (ctx.detail === "coarse") return [];
    const drawn = readDrawnBolts(el);
    const read = drawn ? null : foundationDepthOf(ctx.elements, el);
    const floor = ctx.floorMm - (levelOf(ctx.elements, el)?.elevationMm ?? 0);
    return (drawn ?? (read ? boltsOf(read) : [])).map(([x, y, z0, z1, radius]): ClassSolidPart => ({ shape: { form: "prism", category: "structure", role: "architecture", outline: ring({ x, y }, radius), z0: floor + z0, z1: floor + z1 } }));
  },
};
/** A guest gets where the bolts stand: no depth, frost figure, jurisdiction, report or source. */
export const FOUNDATION_DEPTH_PLAY_VALUES: PlayValuesRow = {
  id: "structural.foundation_depth", keys: [],
  forClass: {
    classId: FOUNDATION_DEPTH_CLASS, keys: [FOUNDATION_BOLTS_DRAWN_KEY],
    read(el, elements): Record<string, string> {
      // The walls, framing and records it reads can be added later, so it is read again after any edit. Listing the keys
      // asks for that. `elementKeys` may not: it answers from an index another record's reading has built.
      const read = Object.keys(elements).length ? foundationDepthOf(elements, el) : null;
      const at = read ? boltsOf(read) : [];
      return at.length ? { [FOUNDATION_BOLTS_DRAWN_KEY]: JSON.stringify(at) } : {};
    },
  },
};
/** Each bolt as a cross in a circle: drawn a little over size, so it reads on a foundation plan. */
export const FOUNDATION_DEPTH_PLAN_GRAPHICS: ClassPlanGraphicsRow = {
  classId: FOUNDATION_DEPTH_CLASS, label: "Foundation depth review",
  planGraphics(el, ctx) {
    const read = ctx.detail === "coarse" ? null : foundationDepthOf(ctx.elements, el);
    return (read?.bolts ?? []).flatMap((b): PlanGraphic[] => [
      { form: "polyline", points: ring(b.at, 38), closed: true, pen: "thin" },
      { form: "polyline", points: [{ x: b.at.x - 57, y: b.at.y }, { x: b.at.x + 57, y: b.at.y }], closed: false, pen: "thin" },
      { form: "polyline", points: [{ x: b.at.x, y: b.at.y - 57 }, { x: b.at.x, y: b.at.y + 57 }], closed: false, pen: "thin" },
    ]);
  },
};

export const FOUNDATION_DEPTH_SHEET_ID = "struct.foundation_depth_schedule";
const WORD: Record<DepthCheck["status"], string> = { met: "met", short: "SHORT", excepted: "excepted", not_applicable: "-", not_checked: "NOT CHECKED" };

export function foundationDepthSheet(model: ModelState, request: CalcSheetBuildRequest): CalcSheetSpec | { readonly refused: string } {
  const el = request.subjectId ? model.elements[request.subjectId] : undefined;
  const units = unitSystemOf(model);
  const read = el ? foundationDepthOf(model.elements, el, units) : null;
  if (!el || !read) return { refused: "Pick a foundation depth review for this block." };
  const s = read.settings;
  const say = (mm: number) => lengthText(mm, units);
  const short = read.footings.some((f) => f.frost.status === "short" || f.minimum.status === "short");
  const cell = (c: DepthCheck) => (c.requiredMm === null || c.status === "excepted" ? WORD[c.status] : `${say(c.requiredMm)}, ${WORD[c.status]}`);
  const c = read.criteria;
  const minimum = s?.minimum ? `${say(s.minimum.depthIn * 25.4)}: ${print(s.minimum.source)}` : read.code.ok ? `${say(304.8)}: IRC 2021 R403.1.4, exterior footings` : "NOT STATED";
  return {
    template: FOUNDATION_DEPTH_SHEET_ID,
    title: `Foundation depth: ${short ? "A FOOTING IS TOO SHALLOW" : read.complete ? "every listed depth met or excepted" : "not fully checked"}`,
    inputs: [{ key: "footings", label: "Footings reviewed", unit: "1", bind: { from: "typed", value: read.footings.length }, basis: "listed by the engineer" }],
    lookups: [], steps: [], checks: [],
    citations: [
      { section: "Depth", note: "From the lowest ground right beside each footing, all round it, down to its bottom. Where a footing steps, its shallowest bottom." },
      { section: "Code", note: read.code.ok ? `Code of Record: IRC ${read.code.record.edition}` : print(read.code.reason) },
      { section: "Not covered", note: FOUNDATION_DEPTH_NOT_CHECKED },
    ],
    sections: [
      { title: "Site", headers: ["Item", "Stated"], rows: [
        ["Frost depth", s?.frost ? `${say(s.frost.depthIn * 25.4)}, ${s.frost.status === "confirmed" ? "confirmed" : "FOR INFORMATION ONLY"}: ${print(s.frost.source)}` : "NOT STATED"],
        ["Least depth", minimum], ["Jurisdiction", s?.jurisdiction ? print(s.jurisdiction) : "NOT STATED"], ["Geotechnical report", s?.geotechnical ? print(s.geotechnical) : "NOT STATED"],
        ["Ground", !s?.grade ? "stated by footing" : "surfaces" in s.grade ? `${s.grade.surfaces.length === 2 ? "the lower of two surfaces" : "one surface"}: ${print(s.grade.surfaces.join(", "))}` : `${say(s.grade.elevationIn * 25.4)}: ${print(s.grade.source)}`],
      ] },
      { title: "Footings", headers: ["Mark", "Where", "Bottom", "Lowest ground", "Depth", "Frost", "Least depth"], rows: read.footings.length ? read.footings.map((f) => [
        print(f.mark), f.place, say(f.bottomMm), f.lowestGradeMm === null ? "NOT KNOWN" : say(f.lowestGradeMm), f.coverMm === null ? "NOT KNOWN" : say(f.coverMm), cell(f.frost), cell(f.minimum),
      ]) : [["-", "-", "-", "-", "-", "-", "-"]] },
      ...(read.footings.some((f) => f.frost.status === "excepted") ? [{ title: "Exceptions to frost depth", headers: ["Mark", "Reason and source"], rows: read.footings.filter((f) => f.frost.status === "excepted").map((f) => [print(f.mark), print(f.frost.why)]) }] : []),
      ...(s?.anchors ? [{ title: "Sill bolts", headers: ["Wall", "Plate", "Bolts", "Widest gap", "Note"], rows: read.plates.length ? read.plates.map((p) => [print(p.wallId), say(p.lengthMm), String(p.bolts), p.bolts > 1 ? say(p.widestGapMm) : "-", p.why ? print(p.why) : `${fineLengthText(s.anchors ? s.anchors.diameterIn * 25.4 : 0, units)} bolts, ${say(s.anchors ? s.anchors.embedIn * 25.4 : 0)} embedment`]) : [["-", "-", "-", "-", "NOT LAID OUT"]] }] : []),
      ...(c ? [{ title: "Bolt rule", headers: ["Item", "Value"], rows: [["Spacing, at most", say(c.spacingIn * 25.4)], ["End distance", `${fineLengthText(c.endMinIn * 25.4, units)} to ${fineLengthText(c.endMaxIn * 25.4, units)}`], ["Bolts in a plate, at least", String(c.perPiece)], ["Source", print(c.source)]] }] : []),
      { title: "Open items", headers: ["Severity", "Item"], rows: read.findings.length ? read.findings.slice(0, 30).map((f) => [f.severity, print(f.message)]) : [["-", "none"]] },
    ],
    result: { key: "footings", label: "Footings reviewed (a schedule, not a finding of compliance)" },
  };
}
export const FOUNDATION_DEPTH_SHEET: CalcSheetTemplateRow = { id: FOUNDATION_DEPTH_SHEET_ID, label: "Foundation depth and sill bolts", discipline: "structure", subjectKinds: ["component"], build: (model, request) => foundationDepthSheet(model, request) };
export const FOUNDATION_DEPTH_BLOCK_DEPENDENCY: BlockDependencyDef = {
  id: FOUNDATION_DEPTH_SHEET_ID,
  collect(elements, id, out) {
    const el = elements[id];
    if (!el || !isFoundationDepth(el)) return false;
    for (const dep of foundationDepthOf(elements, el)?.dependsOn ?? []) { const other = elements[dep]; if (other) out.add(other.id); }
    return true;
  },
  couldRead: (elements, id, candidate) => isFoundationDepth(elements[id]) && ["wall", "opening", "component", "determination", "level", "civil.grading_surface"].includes(candidate.kind),
};
