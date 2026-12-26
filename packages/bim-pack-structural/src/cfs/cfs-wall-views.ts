// SPDX-License-Identifier: Apache-2.0
import { elementKeys, lengthText, unitSystemOf, type ClassPlanGraphicsRow, type ClassSolidPart, type ClassSolidsRow, type ModelState, type PlanGraphic, type Vec2 } from "@permitzip/bim-kernel";
import type { CalcSheetBuildRequest, CalcSheetSpec, CalcSheetTemplateRow } from "@permitzip/bim-kernel/calc-sheets";
import type { BlockDependencyDef, PlayValuesRow } from "@permitzip/bim-pack/runtime";
import { z } from "zod";
import { printableCalcText as print } from "../calc-words";
import { sectionFor, selectedProduct } from "./cfs-catalog";
import { cfsGross } from "./cfs-section";
import { cfsFasteners } from "./cfs-fasteners";
import { CFS_NOT_CHECKED } from "./cfs-calcs";
import { cfsSolids, cfsWallOf, type CfsWallRead } from "./cfs-wall-from-model";
import { cfsCutList } from "./cfs-wall-members";
import { CFS_DRAWN_KEY, CFS_WALL_CLASS, isCfsWall } from "./cfs-wall-settings";

/**
 * What a steel wall framing set draws and prints. In 3D each member is its
 * thin web, flanges and lips, with the punchouts open, so a pipe through a
 * punchout is clear and one through steel is not.
 */

export const CFS_WALL_BODY: ClassSolidsRow = {
  classId: CFS_WALL_CLASS, label: "Steel wall framing",
  solids(el, ctx) {
    const read = cfsWallOf(ctx.elements, el);
    const shapes = readDrawn(el) ?? (read ? cfsSolids(read) : []);
    return shapes.map((s): ClassSolidPart => ({ shape: { form: "prism", category: "structure", role: "architecture", outline: [...s.outline], z0: ctx.floorMm + s.z0, z1: ctx.floorMm + s.z1 } }));
  },
};

/** The full-height members a plan cuts, each as its C. */
export const CFS_WALL_PLAN_GRAPHICS: ClassPlanGraphicsRow = {
  classId: CFS_WALL_CLASS, label: "Steel wall framing",
  planGraphics(el, ctx) {
    const read = ctx.detail === "coarse" ? null : cfsWallOf(ctx.elements, el);
    if (!read) return [];
    const out: PlanGraphic[] = [];
    for (const m of read.members) {
      const at = (u: number, v: number): Vec2 => read.toPlan(u, v);
      if (m.role === "bottom_track") out.push({ form: "polyline", points: [at(m.u0, m.v0), at(m.u1, m.v0), at(m.u1, m.v1), at(m.u0, m.v1)], closed: true, pen: "thin" });
      else if (["stud", "end_stud", "corner_stud", "tee_backing", "king_stud", "jack_stud"].includes(m.role)) {
        // Web first, then which side the lips are on.
        const web = m.boxes[0];
        const open = web && web.u0 <= m.u0 + 0.1 ? m.u1 : m.u0;
        const back = open === m.u1 ? m.u0 : m.u1;
        const lip = Math.min(13, (m.v1 - m.v0) / 4);
        out.push({ form: "polyline", points: [at(open, m.v0 + lip), at(open, m.v0), at(back, m.v0), at(back, m.v1), at(open, m.v1), at(open, m.v1 - lip)], closed: false, pen: "cut" });
      }
    }
    return out;
  },
};

const shapeSchema = z.array(z.tuple([z.number(), z.number(), z.number(), z.number(), z.number(), z.number()]));
function readDrawn(el: Parameters<ClassSolidsRow["solids"]>[0]): { outline: Vec2[]; z0: number; z1: number }[] | null {
  const raw = el.kind === "component" ? el.values?.[CFS_DRAWN_KEY] : undefined;
  if (typeof raw !== "string") return null;
  let json: unknown;
  try { json = JSON.parse(raw); } catch { return []; }
  const parsed = shapeSchema.safeParse(json);
  if (!parsed.success) return [];
  // Two opposite corners of a wall-long box and its width, then heights.
  return parsed.data.map(([x0, y0, x1, y1, z0, z1]) => ({ outline: [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }], z0, z1 }));
}

/** A guest gets each member's outer box where the wall is square to the axes, and no size, load or source. */
export const CFS_WALL_PLAY_VALUES: PlayValuesRow = {
  id: "structural.cfs_wall_framing", keys: [],
  forClass: {
    classId: CFS_WALL_CLASS, keys: [CFS_DRAWN_KEY],
    read(el, elements): Record<string, string> {
      elementKeys(elements);
      const read = cfsWallOf(elements, el);
      if (!read?.members.length) return {};
      const r = Math.round;
      const boxes = read.members.map((m) => {
        const a = read.toPlan(m.u0, m.v0);
        const b = read.toPlan(m.u1, m.v1);
        return [r(Math.min(a.x, b.x)), r(Math.min(a.y, b.y)), r(Math.max(a.x, b.x)), r(Math.max(a.y, b.y)), r(read.baseMm + m.z0), r(read.baseMm + m.z1)];
      });
      return { [CFS_DRAWN_KEY]: JSON.stringify(boxes) };
    },
  },
};

export interface CfsTakeoffRow { readonly designation: string; readonly pieces: number; readonly lengthMm: number; readonly weightLb: number | null }

/** Pieces, length and weight of each designation. Net lengths: no stock length, waste or fasteners. */
export function cfsTakeoff(read: CfsWallRead): CfsTakeoffRow[] {
  const rows = new Map<string, CfsTakeoffRow>();
  for (const m of read.members) {
    const p = sectionFor(read.settings.products, m.designation);
    const perFt = p.ok ? cfsGross(p.shape).weightLbPerFt : null;
    const was = rows.get(m.designation);
    rows.set(m.designation, {
      designation: m.designation, pieces: (was?.pieces ?? 0) + 1, lengthMm: (was?.lengthMm ?? 0) + m.lengthMm,
      weightLb: perFt === null ? null : (was?.weightLb ?? 0) + (perFt * m.lengthMm) / 304.8,
    });
  }
  return [...rows.values()].sort((a, b) => a.designation.localeCompare(b.designation));
}

export const CFS_SHEET_ID = "struct.cfs_wall_schedule";
const pretty = (role: string) => role.replace(/_/g, " ");

export function cfsWallSheet(model: ModelState, request: CalcSheetBuildRequest): CalcSheetSpec | { readonly refused: string } {
  const el = request.subjectId ? model.elements[request.subjectId] : undefined;
  const units = unitSystemOf(model);
  const read = el ? cfsWallOf(model.elements, el, units) : null;
  if (!el || !read) return { refused: "Pick a steel wall framing set for this block." };
  const l = read.settings.layout;
  const d = read.settings.design;
  const say = (mm: number) => lengthText(mm, units);
  const state = !read.complete ? "INCOMPLETE" : read.engineering === "over" ? "OVER STRENGTH" : read.engineering === "complete" ? "every member and item settled" : "strength not fully checked";
  const accepted = read.choice === "current" ? (read.unresolved.length ? `ACCEPTED WITH ${read.unresolved.length} OPEN: ${read.despite ?? "no reason given"}` : "accepted for these loads") : read.choice === "stale" ? "ACCEPTED FOR OTHER LOADS OR GEOMETRY" : "not accepted";
  const screws = cfsFasteners(read);
  const made = (designation: string) => { const x = selectedProduct(read.settings.products, designation); return x ? `${print(designation)}, ${print(x.maker)}${x.productId ? ` ${print(x.productId)}` : ""} (${x.status})` : print(designation); };
  return {
    template: CFS_SHEET_ID,
    title: `Steel framing of wall ${read.wallId ?? "?"}: ${state}`,
    inputs: [{ key: "pieces", label: "Pieces", unit: "1", bind: { from: "typed", value: read.members.length }, basis: "worked out from the wall and its openings" }],
    lookups: [], steps: [], checks: [],
    citations: [
      { section: "Section sizes", note: "Dimensions follow the designation, with the trade's usual lip and bend radius unless a maker's are entered." },
      { section: "AISI S100-16 (2020) with S2-20; S240-15 B3.2.5, B3.4, C3.4.3", note: `${d ? `${d.method}, ${print(d.combination)}. ` : ""}Effective Width Method. Punchout effects are included where punchouts are stated.` },
      { section: "Not covered", note: CFS_NOT_CHECKED },
    ],
    sections: [
      { title: "Framing", headers: ["Item", "Stated"], rows: l ? [
        ["Studs", `${made(l.stud)} at ${say(l.spacingMm)}`], ["Track", made(l.track)], ["Acceptance", print(accepted)], ["Classification", pretty(l.bearing)], ["Coating", l.coating ? print(l.coating) : "NOT STATED"],
        ["Bracing", l.bridging ? `${l.bridging.kind} bridging, rows ${say(read.bracedMm)} apart at most, ${read.settings.design?.bracing ? "checked as bracing" : "NOT COUNTED AS BRACING"}` : "none stated"], ["Top slip gap", say(l.slipGapMm)],
      ] : [["-", "NOT STATED"]] },
      { title: "Member checks", headers: ["Members", "Section", "Governs", "Ratio", "Result"], rows: read.design.length ? read.design.map((r) => {
        const worst = [...r.checks].sort((a, b) => (b.ratio ?? -1) - (a.ratio ?? -1))[0];
        return [print(r.target), r.designation, worst?.ratio != null ? worst.label : "-", worst?.ratio != null ? worst.ratio.toFixed(2) : "-", r.status === "ok" ? "OK" : r.status === "over" ? "OVER" : "NOT CHECKED"];
      }) : [["-", "-", "-", "-", "NO LOADS STATED"]] },
      { title: "Settled elsewhere", headers: ["Item", "Where"], rows: read.items.length ? read.items.map((i) => [print(i.label), i.status === "stated" ? print(i.why) : "NOT STATED"]) : [["-", "-"]] },
      { title: "Cut list", headers: ["Section", "Use", "Length", "Pieces"], rows: cfsCutList(read.members).map((c) => [print(c.designation), pretty(c.role), say(c.lengthMm), String(c.count)]) },
      { title: "Takeoff (net)", headers: ["Section", "Pieces", "Total length", "Weight"], rows: cfsTakeoff(read).map((r) => [print(r.designation), String(r.pieces), say(r.lengthMm), r.weightLb === null ? "-" : `${Math.round(r.weightLb)} lb`]) },
      ...(screws.rows.length ? [{ title: "Screws (a count, not a connection check)", headers: ["Use", "Screw", "Net", "To order"], rows: screws.rows.map((r) => [print(r.use), print(r.screw), String(r.net), String(r.order)]) }] : []),
      { title: "Open items", headers: ["Severity", "Item"], rows: read.findings.length ? [...read.findings.slice(0, 30).map((f) => [f.severity, print(f.message)]), ...(read.findings.length > 30 ? [["-", `AND ${read.findings.length - 30} MORE`]] : [])] : [["-", "none"]] },
    ],
    result: { key: "pieces", label: "Pieces of steel framing (a schedule, not a finding of compliance)" },
  };
}

export const CFS_WALL_SHEET: CalcSheetTemplateRow = { id: CFS_SHEET_ID, label: "Steel wall framing schedule and checks", discipline: "structure", subjectKinds: ["component"], build: (model, request) => cfsWallSheet(model, request) };
export const CFS_WALL_BLOCK_DEPENDENCY: BlockDependencyDef = {
  id: CFS_SHEET_ID,
  collect(elements, id, out) {
    const el = elements[id];
    if (!el || !isCfsWall(el)) return false;
    out.add(el.id);
    for (const dep of cfsWallOf(elements, el)?.dependsOn ?? []) {
      const other = elements[dep];
      if (other) out.add(other.id);
    }
    return true;
  },
  couldRead: (elements, id, candidate) => isCfsWall(elements[id]) && ["wall", "opening", "component", "determination"].includes(candidate.kind),
};
