// SPDX-License-Identifier: Apache-2.0
/** Lay out a structural drawing set in its reading order. */
import { compareSheetNumbers, displayContextOf, elementsAabb, elementsOfKind, fitScale, gridArcOf, partitionOf, sheetDrawingArea, viewElementDisplay } from "@permitzip/bim-kernel";
import { planStructuralSheetSet, structuralElementIds, structureOnlyCategoryOverrides, structurePlanCategoryOverrides, STRUCTURAL_SHEET_MATERIALS, type StructurePlanBackground, type StructuralSheetMaterial, type StructuralSheetPlanEntry } from "@permitzip/bim-pack-structural";
import { measure } from "@permitzip/bim-units";
import { ScriptRunError, type ScriptContext } from "./context";
import { documents } from "./kit-documents";
import { assertKnownOptions, knownOptionKeys } from "./option-keys";
import { onCompleteWorking, onWorking, withWorkingEdits } from "./working";

export type { StructuralSheetMaterial };

export interface StructuralSheetSetSpec {
  /** Detail series to include: "concrete", "cmu", "cfs", "steel", "wood". Steel, CMU and CFS when left out. */
  readonly materials?: readonly StructuralSheetMaterial[];
  readonly generalNotesSheets?: number;
  /** How new plans draw architecture and MEP (every other trade): "halftone" (when left out) or "hidden". */
  readonly background?: StructurePlanBackground;
  /** The levels that may get plans, by id or name. A level with no structure on it gets none. */
  readonly levels?: readonly string[];
}

export interface StructuralSheetSetResult {
  /** The whole set in reading order. `created` is false where a sheet already had that number: it is left as it is. */
  readonly sheets: readonly (StructuralSheetPlanEntry & { readonly sheetId: string; readonly created: boolean; readonly viewId?: string })[];
  /** The structure-only 3D view placed on the new overall 3D sheet; null when that sheet already existed. */
  readonly view3dId: string | null;
  /** Levels left without a plan because nothing structural stands on them. */
  readonly skippedLevels: readonly string[];
  /** What the set left out or couldn't fit, and why. */
  readonly notes: readonly string[];
}

const VIEW_NAME = "3D Structural View";
const FOOT = 304.8;
/** The finest plan scale tried (1/4" = 1'-0") and the coarsest. */
const PLAN_SCALES = { finest: 48, coarsest: 384 } as const;
const OPTIONS = knownOptionKeys<StructuralSheetSetSpec>({ materials: true, generalNotesSheets: true, background: true, levels: true });

type PlanLevel = { readonly id: string; readonly name: string; readonly elevationMm: number };
type Span = { readonly min: { readonly x: number; readonly y: number }; readonly max: { readonly x: number; readonly y: number } };

/**
 * A level's view range: up to just under the level above, and down only far
 * enough for this level's own framing, so the floor below stays off the plan.
 * The foundation reaches 40 ft down for piers and footings, and the highest
 * level has no top.
 */
function viewRange(levels: readonly PlanLevel[], level: PlanLevel) {
  const at = levels.indexOf(level);
  const above = levels[at + 1];
  const mm = (value: number) => measure("length", value, "mm");
  return {
    ...(above ? { viewTop: mm(Math.max(above.elevationMm - level.elevationMm - FOOT, 5 * FOOT)) } : {}),
    // A plan stops at its own level unless told otherwise, which would leave out the footings under the foundation.
    viewBottom: mm(at > 0 ? -2 * FOOT : -40 * FOOT),
  };
}

/** A box as a 3D view takes it, with room around it. */
function region(box: Box) {
  const at = (p: Box["min"], grow: number) => ({ x: measure("length", p.x + grow, "mm"), y: measure("length", p.y + grow, "mm"), z: measure("length", p.z + grow, "mm") });
  return { min: at(box.min, -5 * FOOT), max: at(box.max, 5 * FOOT) };
}

/** The structural plan on a sheet, at one crop for every level so the plans line up and share a scale. */
function placePlan(ctx: ScriptContext, sheetId: string, name: string, levels: readonly PlanLevel[], level: PlanLevel, crop: Span, background: StructurePlanBackground, hiddenSlabs: readonly string[], notes: string[]): string {
  const at = (p: { readonly x: number; readonly y: number }) => ({ x: measure("length", p.x, "mm"), y: measure("length", p.y, "mm") });
  const viewId = documents.planView(ctx, {
    level: level.id,
    name,
    discipline: "structure",
    scale: PLAN_SCALES.finest,
    crop: { from: at(crop.min), to: at(crop.max) },
    ...viewRange(levels, level),
    categoryOverrides: structurePlanCategoryOverrides(background),
    // Architectural floors share their class with structural decks, so hiding architecture drops them by id.
    ...(background.architecture === "hidden" && hiddenSlabs.length ? { hideElements: hiddenSlabs } : {}),
    showLineCodes: false,
    // Only structural sections and elevations mark a structural plan.
    showReferenceDisciplines: ["structure"],
    hideDeviceMarks: true,
  });
  const { scale, center } = onWorking(ctx, "structural.sheetSet", (model) => {
    const view = model.elements[viewId];
    const sheet = model.elements[sheetId];
    if (view?.kind !== "view" || sheet?.kind !== "sheet") throw new ScriptRunError("structural.sheetSet: the plan it just made is missing.");
    const area = sheetDrawingArea(sheet);
    const room = { x: area.max.x - area.min.x, y: area.max.y - area.min.y };
    const fitted = fitScale(model, view, PLAN_SCALES.finest, room, PLAN_SCALES.coarsest);
    if (fitted === null) notes.push(`${name} doesn't fit its sheet even at 1/32" = 1'-0". Crop the plan or split the building.`);
    return {
      scale: fitted ?? PLAN_SCALES.coarsest,
      center: { x: (area.min.x + area.max.x) / 2, y: (area.min.y + area.max.y) / 2 },
    };
  });
  documents.place(ctx, sheetId, viewId, at(center), scale);
  return viewId;
}

/** Grid dimension strings. Members and footings keep the plan's own labels. */
/** Grids that end together along the dimensioned side, so one building's string isn't stretched to another's. */
function gridChains(grids: readonly { readonly id: string; readonly end: number; readonly at: number }[]): readonly string[][] {
  const chains: { end: number; at: Set<number>; ids: string[] }[] = [];
  for (const g of [...grids].sort((a, b) => a.end - b.end || a.at - b.at)) {
    let chain = chains.find((c) => Math.abs(c.end - g.end) <= 15 * FOOT);
    if (!chain) chains.push((chain = { end: g.end, at: new Set(), ids: [] }));
    // Two grids on one line would dimension nothing.
    if (!chain.at.has(Math.round(g.at))) chain.ids.push(g.id);
    chain.at.add(Math.round(g.at));
  }
  return chains.map((c) => c.ids).filter((ids) => ids.length > 1);
}

function annotatePlan(ctx: ScriptContext, viewId: string, levelName: string, shown: ReadonlySet<string>, notes: string[]): void {
  const { across, up, leftAt } = onWorking(ctx, "structural.sheetSet", (model) => {
    const grids = elementsOfKind(model.elements, "grid").filter((g) => shown.has(g.id) && !gridArcOf(g));
    const off = (g: (typeof grids)[number], axis: "x" | "y") => Math.abs(g.end[axis] - g.start[axis]);
    const level = grids.filter((g) => off(g, "y") <= off(g, "x") * 0.01);
    const viewport = elementsOfKind(model.elements, "viewport").find((v) => v.viewId === viewId);
    return {
      across: gridChains(grids.filter((g) => off(g, "x") <= off(g, "y") * 0.01).map((g) => ({ id: g.id, end: Math.max(g.start.y, g.end.y), at: g.start.x }))),
      up: gridChains(level.map((g) => ({ id: g.id, end: Math.min(g.start.x, g.end.x), at: g.start.y }))),
      // Just inside the left grid bubbles (20 mm of paper), so the overall string's text clears them.
      // A point left of the middle of the grids: the side the string sits on follows from where it is.
      leftAt: level.length && viewport
        ? { x: Math.min(...level.map((g) => Math.min(g.start.x, g.end.x))) + 20 * viewport.scale, y: level.reduce((sum, g) => sum + g.start.y, 0) / level.length }
        : null,
    };
  });
  for (const [chains, side] of [[across, "top"], [up, "left"]] as const) {
    for (const elements of chains) {
      try {
        const place = side === "left" && leftAt !== null ? { at: { x: measure("length", leftAt.x, "mm"), y: measure("length", leftAt.y, "mm") }, direction: "vertical" as const } : { side };
        documents.autoDimension(ctx, { view: viewId, elements, mode: "chain", ...place, overall: elements.length > 2 });
      } catch (error) {
        // One string that can't be placed shouldn't cost the whole set.
        if (!(error instanceof ScriptRunError)) throw error;
        notes.push(`${levelName}: ${error.message}`);
      }
    }
  }
}

type Box = NonNullable<ReturnType<typeof elementsAabb>>;

/** Structure this close in plan belongs to one building. */
const SAME_BUILDING_MM = 50 * FOOT;

/**
 * The largest group of structure standing together. A yard wall or a stray
 * member far off would otherwise stretch every plan until nothing is readable.
 */
function mainGroup(model: Parameters<typeof elementsAabb>[0], ids: readonly string[], grids: readonly Box[]): { readonly ids: readonly string[]; readonly box: Box } | null {
  let groups: { ids: string[]; box: Box }[] = [];
  const near = (a: Box, b: Box) => (["x", "y"] as const).every((axis) => a.min[axis] - b.max[axis] <= SAME_BUILDING_MM && b.min[axis] - a.max[axis] <= SAME_BUILDING_MM);
  const join = (a: Box, b: Box): Box => ({
    min: { x: Math.min(a.min.x, b.min.x), y: Math.min(a.min.y, b.min.y), z: Math.min(a.min.z, b.min.z) },
    max: { x: Math.max(a.max.x, b.max.x), y: Math.max(a.max.y, b.max.y), z: Math.max(a.max.z, b.max.z) },
  });
  for (const id of ids) {
    const box = elementsAabb(model, [id]);
    if (!box) continue;
    const joined = { ids: [id], box };
    // Joining grows the box, which can bring further groups within reach.
    for (let more = true; more; ) {
      const touching = groups.filter((g) => near(g.box, joined.box));
      more = touching.length > 0;
      for (const g of touching) {
        joined.ids.push(...g.ids);
        joined.box = join(joined.box, g.box);
      }
      groups = groups.filter((g) => !touching.includes(g));
    }
    groups.push(joined);
  }
  // The building being documented is the one framed on grids: loose samples and details off to one side aren't.
  const onGrid = (group: { readonly ids: readonly string[] }) => group.ids.filter((id) => {
    const box = elementsAabb(model, [id]);
    return box !== null && box !== undefined && grids.some((g) => (["x", "y"] as const).every((axis) => box.min[axis] - FOOT <= g.max[axis] && box.max[axis] + FOOT >= g.min[axis]));
  }).length;
  return groups.map((g) => ({ ...g, score: onGrid(g) })).sort((a, b) => b.score - a.score || b.ids.length - a.ids.length)[0] ?? null;
}

/** Each requested id or name as exactly one level. A typo must not quietly shift which level is the foundation. */
function pickLevels<T extends { readonly id: string; readonly name: string }>(levels: readonly T[], wanted: readonly string[]): readonly T[] {
  const picked = new Set<T>();
  for (const ref of wanted) {
    const byId = levels.find((l) => l.id === ref);
    const matches = byId ? [byId] : levels.filter((l) => l.name === ref);
    const [level] = matches;
    if (!level) throw new ScriptRunError(`structural.sheetSet: no level has the id or name "${ref}". Use one of ${levels.map((l) => `"${l.name}"`).join(", ")}.`);
    if (matches.length > 1) throw new ScriptRunError(`structural.sheetSet: ${matches.length} levels are named "${ref}". Give the id of the one you mean: ${matches.map((l) => l.id).join(", ")}.`);
    picked.add(level);
  }
  return [...picked];
}

function sheetSet(ctx: ScriptContext, spec: StructuralSheetSetSpec = {}): StructuralSheetSetResult {
  assertKnownOptions(spec, OPTIONS, "structural.sheetSet");
  const materials = spec.materials ?? ["cmu", "cfs", "steel"];
  for (const m of materials) if (!STRUCTURAL_SHEET_MATERIALS.includes(m)) throw new ScriptRunError(`structural.sheetSet: ${m} isn't a material series. Use ${STRUCTURAL_SHEET_MATERIALS.join(", ")}.`);
  const found = onCompleteWorking(ctx, "structural.sheetSet", (model) => {
    // Only what a new plan would draw: not demolished work, or a later phase's.
    const plain = { viewType: "floor_plan", props: { discipline: "structure" } } as const;
    const shows = viewElementDisplay(model, displayContextOf(plain), plain);
    const structure = structuralElementIds(model.elements).filter((id) => {
      const el = model.elements[id];
      return el !== undefined && shows(el).visible;
    });
    const main = mainGroup(model, structure, elementsOfKind(model.elements, "grid").flatMap((g) => elementsAabb(model, [g.id]) ?? []));
    const ids = main?.ids ?? [];
    const on = new Set(ids.flatMap((id) => {
      const el = model.elements[id];
      return el ? [partitionOf(el).level] : [];
    }));
    const all = elementsOfKind(model.elements, "level").map((l) => ({ id: l.id, name: l.name, elevationMm: l.elevationMm }));
    const margin = 6 * FOOT;
    const box = main?.box;
    // Grid lines that reach this building, so their bubbles are inside the crop.
    const grids = elementsOfKind(model.elements, "grid").flatMap((g) => {
      const own = elementsAabb(model, [g.id]);
      return box && own && (["x", "y"] as const).every((axis) => own.min[axis] <= box.max[axis] + margin && own.max[axis] >= box.min[axis] - margin) ? [{ id: g.id, box: own }] : [];
    });
    const framed = box ? [box, ...grids.map((g) => g.box)] : [];
    const edge = (end: "min" | "max", axis: "x" | "y") => Math[end](...framed.map((b) => b[end][axis]));
    return {
      levels: all,
      carries: on,
      main: box ?? null,
      apart: structure.length - ids.length,
      grids: new Set(grids.map((g) => g.id)),
      crop: box ? { min: { x: edge("min", "x") - margin, y: edge("min", "y") - margin }, max: { x: edge("max", "x") + margin, y: edge("max", "y") + margin } } : null,
      // Site paving and architectural floors are slabs too: only the structure's own stay in the 3D view.
      hidden: elementsOfKind(model.elements, "slab").filter((sl) => sl.partition?.discipline !== "structure").map((sl) => sl.id),
      views: elementsOfKind(model.elements, "view").filter((v) => !v.deleted).map((v) => v.name),
      existing: elementsOfKind(model.elements, "sheet").filter((sh) => !sh.deleted).map((sh) => ({ id: sh.id, number: sh.number, title: sh.title })),
      used: new Set(elementsOfKind(model.elements, "viewport").map((v) => v.sheetId)),
    };
  });
  const asked = spec.levels ? pickLevels(found.levels, spec.levels) : found.levels;
  const levels = asked.filter((l) => found.carries.has(l.name)).sort((a, b) => a.elevationMm - b.elevationMm || a.name.localeCompare(b.name));
  const skippedLevels = asked.filter((l) => !found.carries.has(l.name)).map((l) => l.name);
  let plan: readonly StructuralSheetPlanEntry[];
  try {
    plan = planStructuralSheetSet({ levels, materials, generalNotesSheets: spec.generalNotesSheets });
  } catch (error) {
    throw new ScriptRunError(`structural.sheetSet: ${error instanceof Error ? error.message : String(error)}`);
  }

  // View names are unique whatever their capitals.
  const names = new Set(found.views.map((n) => n.toLowerCase()));
  const viewName = (wanted: string, number: string) => {
    let name = wanted;
    for (let copy = 1; names.has(name.toLowerCase()); copy++) name = `${wanted} (${number}${copy > 1 ? ` ${copy}` : ""})`;
    names.add(name.toLowerCase());
    return name;
  };
  let view3dId: string | null = null;
  const notes: string[] = [];
  if (found.apart > 0) notes.push(`${found.apart} structural elements stand more than 50 ft from the main group, so the plans don't frame them.`);
  // All or nothing: a title refused halfway leaves no sheets behind for a script that catches the error.
  const sheets = withWorkingEdits(ctx, "structural.sheetSet", () => [...plan].sort(compareSheetNumbers).map((entry) => {
    const taken = found.existing.find((sh) => sh.number.trim().toUpperCase() === entry.number);
    // An empty plan sheet with this title, from an earlier run, still gets its plan.
    const blankPlan = taken && entry.kind === "plan" && taken.title === entry.name && !found.used.has(taken.id);
    if (taken && !blankPlan) return { ...entry, sheetId: taken.id, created: false };
    const sheetId = taken?.id ?? documents.sheet(ctx, { number: entry.number, name: entry.name, discipline: "structure" });
    if (entry.kind === "overall_3d") {
      view3dId = documents.view3d(ctx, { name: viewName(VIEW_NAME, entry.number), projection: "orthographic", lookFrom: "south_west", ...(found.main ? { fitRegion: region(found.main) } : {}) });
      documents.setView(ctx, view3dId, { discipline: "structure", categoryOverrides: structureOnlyCategoryOverrides(), ...(found.hidden.length ? { hideElements: found.hidden } : {}) });
      documents.place(ctx, sheetId, view3dId, { x: measure("length", 400, "mm"), y: measure("length", 280, "mm") });
    }
    const level = levels.find((l) => l.id === entry.levelId);
    if (!level || !found.crop) return { ...entry, sheetId, created: !taken };
    const viewId = placePlan(ctx, sheetId, viewName(entry.name, entry.number), levels, level, found.crop, spec.background ?? {}, found.hidden, notes);
    annotatePlan(ctx, viewId, level.name, found.grids, notes);
    return { ...entry, sheetId, created: !taken, viewId };
  }));
  return { sheets, view3dId, skippedLevels, notes };
}

export const structuralSheetSet = Object.freeze({ sheetSet });
