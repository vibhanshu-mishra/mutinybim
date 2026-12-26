// SPDX-License-Identifier: Apache-2.0
import { clipPolygonToConvex, elementsOfKind, levelOf, organizationOf, phaseCoversOverlap, signedPolygonArea, wallBodyProfile, type BimElement, type ModelState, type Vec2 } from "@permitzip/bim-kernel";
import type { PackParameterSet } from "@permitzip/bim-pack/runtime";
import { drawnFootingThicknessMm, footingPlanOutline, footingTopMm, pedestalOutline } from "../bodies";
import { frameSupportsOf } from "../frame";
import { masonryWallIndex } from "../masonry/masonry-wall-settings";
import { isStructuralWall, isWallFooting } from "../stem-walls";
import type { FoundationColumn, FoundationFinding, FoundationPlan, FoundationWall } from "./foundation-plan";

/** What a foundation layout reads from the model: the walls and columns it was told to carry, and any footing already there. */

type Elements = Readonly<Record<string, BimElement>>;

/** On a footing or pedestal laid out for a wall or column: that element's id. */
export const FOUNDATION_FOR_KEY = "struct.foundation_for";
export const foundationForParameter = (): PackParameterSet["parameters"][number] => ({
  key: FOUNDATION_FOR_KEY, copyReference: "elementId", label: "Laid out under", classes: ["struct.footing", "struct.pedestal"], valueType: "text", maxLength: 200, group: "Structural",
  description: "The wall or column this footing or pedestal was laid out under, by id. A check reports it when that element is gone or has moved off the footing.",
});
export const foundationForOf = (el: BimElement | undefined): string | null => {
  const v = el && "values" in el ? (el.values as Readonly<Record<string, unknown>> | undefined)?.[FOUNDATION_FOR_KEY] : undefined;
  return typeof v === "string" && v !== "" ? v : null;
};

const nameOf = (el: BimElement): string => {
  const v = "values" in el ? (el.values as Readonly<Record<string, unknown>> | undefined) : undefined;
  const mark = v?.mark ?? v?.["struct.wall_mark"];
  const label = "label" in el ? el.label : undefined;
  return typeof mark === "string" && mark ? mark : typeof label === "string" && label ? label : el.id;
};

/** A named wall as the layout needs it, or why it can't be used. */
export function foundationWallOf(elements: Elements, id: string): FoundationWall | string {
  const w = elements[id];
  if (w?.kind !== "wall") return `${id} is not a wall`;
  if (w.placement && w.placement.kind !== "line") return `${nameOf(w)} is not a straight wall`;
  const profile = wallBodyProfile(w);
  const base = profile?.[0]?.baseMm ?? 0;
  if (profile?.some((p) => Math.abs(p.baseMm - base) > 0.5)) return `${nameOf(w)} has a base that isn't level. Split it where the base changes`;
  const level = levelOf(elements, w);
  if (!level) return `${nameOf(w)} is not on a level`;
  return { id, label: nameOf(w), start: w.start, end: w.end, thicknessMm: w.thickness, baseMm: level.elevationMm + base };
}

export function foundationColumnOf(model: Pick<ModelState, "elements">, id: string): FoundationColumn | string {
  const el = model.elements[id];
  if (el?.kind !== "column") return `${id} is not a column`;
  const c = frameSupportsOf(model).columnById.get(id);
  if (!c) return `${nameOf(el)} is not placed on a level`;
  return { id, label: nameOf(el), at: c.position, rotationDeg: (el.placement?.kind === "point" ? el.placement.rotationDeg : undefined) ?? 0, baseMm: c.baseZMm };
}

/** What stands on the strip where there is no stem wall: the strip calculation covers concrete and masonry only. */
export const wallKindOf = (elements: Elements) => (id: string): "concrete" | "masonry" | null => (isStructuralWall(elements[id]) ? "concrete" : masonryWallIndex(elements).get(id)?.length ? "masonry" : null);

const area = (a: readonly Vec2[], b: readonly Vec2[]): number => { const p = clipPolygonToConvex(a, b); return p.length < 3 ? 0 : Math.abs(signedPolygonArea(p)); };

/** Footings already drawn where the plan would put one. */
export function occupiedFindings(elements: Elements, plan: FoundationPlan, nameHost: (id: string) => string): FoundationFinding[] {
  const out: FoundationFinding[] = [];
  const planned = [...plan.strips, ...plan.pads];
  for (const el of elementsOfKind(elements, "component")) {
    if (!isWallFooting(el)) continue;
    const outline = footingPlanOutline(el);
    const top = footingTopMm(elements, el);
    if (!outline || top === null) continue;
    const bottom = top - (drawnFootingThicknessMm(elements, el) ?? 0);
    for (const p of planned) {
      if (p.topMm < bottom - 1 || p.topMm - p.thicknessMm > top + 1 || area(outline, p.outline) < 100) continue;
      out.push({ severity: "error", code: "occupied", ids: [p.hostId, el.id], message: `${nameOf(el)} is already a footing where ${nameHost(p.hostId)} would get one. Leave that wall or column out, or delete the footing first.` });
    }
  }
  return out;
}

const inside = (p: Vec2, ring: readonly Vec2[], tol: number): boolean => {
  const turn = Math.sign(signedPolygonArea(ring));
  return ring.every((a, i) => { const b = ring[(i + 1) % ring.length] ?? a; const l = Math.hypot(b.x - a.x, b.y - a.y); return l < 1e-6 || (turn * ((b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x))) / l >= -tol; });
};

/** Whether a laid-out footing or pedestal is still under its wall or column. Null when it is, or was never laid out. */
export function foundationMoved(model: Pick<ModelState, "elements">, el: BimElement): { readonly hostId: string; readonly why: string } | null {
  const hostId = foundationForOf(el);
  if (!hostId || el.kind !== "component") return null;
  const elements = model.elements;
  const host = elements[hostId];
  if (!host) return { hostId, why: "the wall or column it was laid out under is gone" };
  if (!phaseCoversOverlap(organizationOf({ elements, connections: [] }), el, host)) return { hostId, why: "it and what it was laid out under are never there at the same time" };
  const pedestal = el.classId === "struct.pedestal";
  const outline = pedestal ? pedestalOutline(elements, el) : footingPlanOutline(el);
  if (!outline) return null;
  const read = host.kind === "wall" ? foundationWallOf(elements, hostId) : foundationColumnOf(model, hostId);
  if (typeof read === "string") return { hostId, why: read };
  if (!("start" in read)) return pointsOff([read.at], outline) ? { hostId, why: `${read.label} no longer stands over it` } : null;
  return pointsOff([read.start, read.end], outline) ? { hostId, why: `${read.label} now runs past it or off it` } : null;
}
const pointsOff = (points: readonly Vec2[], ring: readonly Vec2[]): boolean => points.some((p) => !inside(p, ring, 2));
