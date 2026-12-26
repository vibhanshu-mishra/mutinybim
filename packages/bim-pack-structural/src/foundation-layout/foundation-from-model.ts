// SPDX-License-Identifier: Apache-2.0
import { z } from "zod";
import { canonicalBytes, elementsOfKind, levelOf, organizationOf, pathPieces, phaseCoversOverlap, planOutlineContains, sha384Digest, wallBodyProfile, type BimElement, type ModelState, type Vec2 } from "@permitzip/bim-kernel";
import type { PackParameterSet } from "@permitzip/bim-pack/runtime";
import { drawnFootingThicknessMm, footingPlanOutline, footingTopMm, pedestalOutline } from "../bodies";
import { frameSupportsOf } from "../frame";
import { masonryWallIndex } from "../masonry/masonry-wall-settings";
import { isStructuralWall, isWallFooting } from "../stem-walls";
import { gravityTransferOf } from "../gravity-transfer";
import type { FoundationCheck } from "./foundation-checks";
import { FOUNDATION_FOR_KEY, FOUNDATION_PART_KEY, FOUNDATION_WITH_KEY, foundationPart, linkedIds } from "./footing-links";
import { arcPoint, sharedArea } from "./strip-shapes";
import type { FoundationColumn, FoundationFinding, FoundationPlan, FoundationWall } from "./foundation-plan";

/** What a foundation layout reads from the model: the walls and columns it was told to carry, and any footing already there. */

const storedCheckSchema: z.ZodType<StoredFoundationCheck> = z.looseObject({ status: z.string(), basis: z.string(), transfer: z.looseObject({ id: z.string(), signature: z.string() }).optional() });

type Elements = Readonly<Record<string, BimElement>>;

/** The other columns of a combined pad, `{ ids }`. */
export const FOUNDATION_ALSO_KEY = "struct.foundation_for_also";
/** What the strength check that laid it found, and what it was found from. */
export const FOUNDATION_CHECK_KEY = "struct.foundation_check";
export const FOUNDATION_SOIL_KEY = "struct.foundation_soil_psf";
export const FOUNDATION_GOVERNS_KEY = "struct.foundation_governs";
export const foundationParameters = (): PackParameterSet["parameters"] => [
  foundationForParameter(),
  { key: FOUNDATION_ALSO_KEY, copyReference: { idsIn: "ids" }, label: "Also under", classes: ["struct.footing"], valueType: "text", maxLength: 2000, group: "Structural", description: "The other columns a combined pad was laid out under, as { ids }. Set by structural.layFoundation." },
  { key: FOUNDATION_WITH_KEY, copyReference: { idsIn: "ids" }, label: "Meets", classes: ["struct.footing"], valueType: "text", maxLength: 2000, group: "Structural", description: "The footings this one's end was cut to where they meet at an angle, on a curve or at a step, as { ids }. Lay the foundation again when one of them changes. Set by structural.layFoundation." },
  { key: FOUNDATION_PART_KEY, label: "Step part", classes: ["struct.footing"], valueType: "choice", choices: ["leg", "infill"], group: "Structural", description: "On the concrete that makes a step between two strips: the leg under the higher strip's end, or the piece over the lower strip's edge." },
  { key: FOUNDATION_CHECK_KEY, label: "Footing check", classes: ["struct.footing"], valueType: "text", maxLength: 1000, group: "Structural", description: "What the check that laid this footing found and a digest of what it was found from, as compact JSON. struct.foundation_check_stale reports it when the footing, its wall or column, or the gravity loads have changed since. Not a review." },
  { key: FOUNDATION_SOIL_KEY, label: "Greatest soil pressure", classes: ["struct.footing"], valueType: "quantity", kind: "area_load", unit: "psf", group: "Structural", description: "Greatest service soil pressure found when the footing was laid, footing and soil over it included." },
  { key: FOUNDATION_GOVERNS_KEY, label: "Governing check", classes: ["struct.footing"], valueType: "text", maxLength: 300, group: "Structural", description: "The footing check with the least room when it was laid, with its load combination and demand over capacity." },
];
const foundationForParameter = (): PackParameterSet["parameters"][number] => ({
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
  const place = w.placement;
  const pieces = place?.kind === "path" && !place.profile ? pathPieces(place) : [];
  const arc = pieces.length === 1 && pieces[0]?.kind === "arc" ? pieces[0] : null;
  if (place && place.kind !== "line" && !arc) return `${nameOf(w)} is neither straight nor one arc. Split it where it turns`;
  if (place?.kind === "path" && place.lateral !== "center") return `${nameOf(w)} is curved about its face. Draw it on its center line`;
  const profile = wallBodyProfile(w);
  const base = profile?.[0]?.baseMm ?? 0;
  if (profile?.some((p) => Math.abs(p.baseMm - base) > 0.5)) return `${nameOf(w)} has a base that isn't level. Split it where the base changes`;
  const level = levelOf(elements, w);
  if (!level) return `${nameOf(w)} is not on a level`;
  return { id, label: nameOf(w), start: arc?.from ?? w.start, end: arc?.to ?? w.end, ...(arc ? { arc: { center: arc.center, radiusMm: arc.radiusMm, a0: arc.startAngle, sweep: arc.sweep } } : {}), thicknessMm: w.thickness, baseMm: level.elevationMm + base };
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

/** Footings already drawn where the plan would put one. */
export function occupiedFindings(elements: Elements, plan: FoundationPlan, nameHost: (id: string) => string, replacing: ReadonlySet<string> = new Set()): FoundationFinding[] {
  const out: FoundationFinding[] = [];
  const planned = [...plan.strips, ...plan.legs, ...plan.pads];
  for (const el of elementsOfKind(elements, "component")) {
    if (!isWallFooting(el) || replacing.has(el.id)) continue;
    const outline = footingPlanOutline(el);
    const top = footingTopMm(elements, el);
    if (!outline || top === null) continue;
    const bottom = top - (drawnFootingThicknessMm(elements, el) ?? 0);
    for (const p of planned) {
      if (p.topMm < bottom - 1 || p.topMm - p.thicknessMm > top + 1 || sharedArea(outline, p.outline) < 100) continue;
      out.push({ severity: "error", code: "occupied", ids: [p.hostId, el.id], message: `${nameOf(el)} is already a footing where ${nameHost(p.hostId)} would get one. Leave that wall or column out, or delete the footing first.` });
    }
  }
  return out;
}

const idsOf = linkedIds;
/** Everything a laid footing or pedestal's place is judged from. */
export const foundationDependsOn = (el: BimElement): readonly string[] => { const id = foundationForOf(el); return id ? [id, ...idsOf(el, FOUNDATION_ALSO_KEY), ...idsOf(el, FOUNDATION_WITH_KEY)] : []; };

const outlineOf = (elements: Elements, el: BimElement | undefined): readonly Vec2[] | null => (el?.kind !== "component" ? null : el.classId === "struct.pedestal" ? pedestalOutline(elements, el) : footingPlanOutline(el));
const partOf = foundationPart;

/** Whether a laid-out footing or pedestal is still under its wall or column. Null when it is, or was never laid out. */
export function foundationMoved(model: Pick<ModelState, "elements">, el: BimElement): { readonly hostId: string; readonly why: string } | null {
  const first = foundationForOf(el);
  if (!first || el.kind !== "component") return null;
  const elements = model.elements, outline = outlineOf(elements, el);
  for (const hostId of [first, ...idsOf(el, FOUNDATION_ALSO_KEY)]) {
    const host = elements[hostId];
    if (!host) return { hostId, why: "the wall or column it was laid out under is gone" };
    if (!phaseCoversOverlap(organizationOf({ elements, connections: [] }), el, host)) return { hostId, why: "it and what it was laid out under are never there at the same time" };
    if (!outline) continue;
    const read = host.kind === "wall" ? foundationWallOf(elements, hostId) : foundationColumnOf(model, hostId);
    if (typeof read === "string") return { hostId, why: read };
    if (!("start" in read)) { if (!planOutlineContains(outline, read.at, 2)) return { hostId, why: `${read.label} no longer stands over it` }; continue; }
    const at = (u: number): Vec2 => (read.arc ? arcPoint(read.arc, u) : { x: read.start.x + (read.end.x - read.start.x) * u, y: read.start.y + (read.end.y - read.start.y) * u });
    if (partOf(el)) {
      // A step's concrete is only under one end of the wall: some of the wall has to cross it.
      if (!Array.from({ length: 201 }, (_, i) => at(i / 200)).some((p) => planOutlineContains(outline, p, 30))) return { hostId, why: `${read.label} no longer runs over this step` };
      continue;
    }
    const others = idsOf(el, FOUNDATION_WITH_KEY).flatMap((id) => { const o = outlineOf(elements, elements[id]); return o ? [o] : []; });
    const held = (p: Vec2) => [outline, ...others].some((o) => planOutlineContains(o, p, 2));
    if (!planOutlineContains(outline, at(0.5), 2) || !Array.from({ length: read.arc ? 17 : 5 }, (_, i, n = read.arc ? 16 : 4) => at(i / n)).every(held)) return { hostId, why: `${read.label} now runs past it or off it` };
  }
  return null;
}

/* ---------- a check kept with the footing it was made for ---------- */
export interface StoredFoundationCheck { readonly status: string; readonly basis: string; readonly transfer?: { readonly id: string; readonly signature: string } }
const transferSignature = (elements: Elements, id: string): string | null => { const el = elements[id], read = el ? gravityTransferOf(elements, el) : null; return read ? `${read.signatures.geometry}.${read.signatures.loads}.${read.signatures.supports}` : null; };
/** A digest of a footing as it stands and of what stands on it: its outline, depth and top, and each wall or column's place. */
export function foundationBasis(model: Pick<ModelState, "elements">, el: BimElement): string {
  const { elements } = model, r = (n: number | null) => (n === null ? null : Math.round(n * 2) / 2 + 0);
  const hosts = [foundationForOf(el), ...idsOf(el, FOUNDATION_ALSO_KEY)].map((id) => {
    const host = id ? elements[id] : undefined;
    const read = !id || !host ? null : host.kind === "wall" ? foundationWallOf(elements, id) : foundationColumnOf(model, id);
    return !read || typeof read === "string" ? null : "start" in read ? [r(read.start.x), r(read.start.y), r(read.end.x), r(read.end.y), r(read.thicknessMm), r(read.baseMm)] : [r(read.at.x), r(read.at.y), r(read.baseMm)];
  });
  return sha384Digest(canonicalBytes({ v: 1, outline: (outlineOf(elements, el) ?? []).map((p) => [r(p.x), r(p.y)]), thickness: r(el.kind === "component" ? drawnFootingThicknessMm(elements, el) : null), top: r(el.kind === "component" ? footingTopMm(elements, el) : null), hosts }));
}
/** What to keep on a laid footing: the result, and what it was found from. */
export function foundationCheckValues(model: Pick<ModelState, "elements">, el: BimElement, check: FoundationCheck, transferId: string | null): Readonly<Record<string, string | number | null>> {
  // The fixed minimums (thickness, least steel, spacing) are met or not; what governs is the load's own check.
  const worst = check.items.filter((i) => !/thickness|min_depth|steel|spacing|dowels/.test(i.key) || i.status === "over").reduce<FoundationCheck["items"][number] | null>((n, i) => (i.ratio !== null && i.ratio > (n?.ratio ?? -1) ? i : n), null);
  const signature = transferId ? transferSignature(model.elements, transferId) : null;
  return {
    [FOUNDATION_CHECK_KEY]: JSON.stringify({ status: check.status, basis: foundationBasis(model, el), ...(transferId && signature ? { transfer: { id: transferId, signature } } : {}) }),
    [FOUNDATION_SOIL_KEY]: check.bearingPsf,
    [FOUNDATION_GOVERNS_KEY]: worst ? `${worst.label}, ${worst.combination ?? ""}: ${Math.min(99, worst.ratio ?? 0).toFixed(2)}`.slice(0, 300) : null,
  };
}
export function storedFoundationCheck(el: BimElement): StoredFoundationCheck | "unreadable" | null {
  const v = "values" in el ? (el.values as Readonly<Record<string, unknown>> | undefined)?.[FOUNDATION_CHECK_KEY] : undefined;
  if (v === undefined || v === null || v === "") return null;
  try { const read = storedCheckSchema.safeParse(JSON.parse(String(v))); return read.success ? read.data : "unreadable"; } catch { return "unreadable"; }
}
/** Why a kept check no longer speaks for the footing, or null while it does. */
export function foundationCheckStale(model: Pick<ModelState, "elements">, el: BimElement): string | null {
  const kept = storedFoundationCheck(el);
  if (!kept) return null;
  if (kept === "unreadable") return "its kept check can't be read";
  if (kept.basis !== foundationBasis(model, el)) return "the footing, or what stands on it, has changed since";
  if (kept.transfer && transferSignature(model.elements, kept.transfer.id) !== kept.transfer.signature) return model.elements[kept.transfer.id] ? "the gravity loads have changed since" : "the gravity transfer its loads came from is gone";
  return null;
}
