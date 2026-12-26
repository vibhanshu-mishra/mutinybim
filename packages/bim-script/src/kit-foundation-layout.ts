// SPDX-License-Identifier: Apache-2.0
import {
  checkFoundation, FOUNDATION_FOR_KEY, foundationColumnOf, foundationDesignSchema, foundationWallOf, occupiedFindings, planFoundation, wallKindOf,
  type FoundationCheck, type FoundationDesign, type FoundationFinding, type FoundationPlan, type FoundationPlanInputs, type PlannedJoint,
} from "@permitzip/bim-pack-structural";
import { levelOf as levelOfElement } from "@permitzip/bim-kernel";
import { measureIn, type Measure } from "@permitzip/bim-units";
import { ScriptRunError, type ScriptContext } from "./context";
import { units } from "./define";
import { building } from "./kit-building";
import { elementsOf, unitsOf } from "./kit-wall-framing";
import { assertKnownOptions, knownOptionKeys } from "./option-keys";
import { onWorking } from "./working";

/**
 * structural.foundationPlan / layFoundation: a house's footings under the
 * walls and columns the engineer names. The plan changes nothing; laying it
 * makes ordinary footings, stem walls and pedestals. A wall not named gets
 * nothing, and every size and elevation is stated.
 */

export interface FoundationWallSpec {
  /** A wall you say bears. */
  readonly wall: string;
  /** What the plan calls it. Left out, its mark or id. */
  readonly name?: string;
  /** Its strip footing. `top` is an elevation above the project's zero. `end` is how far the strip runs past a free end; left out, as far as past the wall's sides. */
  readonly strip: { readonly width: Measure; readonly thickness: Measure; readonly top: Measure; readonly end?: Measure; readonly mark?: string; readonly typeId?: string };
  /** The concrete wall between the strip and the wall above. */
  readonly stem?: { readonly thickness: Measure; readonly mark?: string; readonly fc?: Measure; readonly reinforcementNotes?: string };
}
export interface FoundationColumnSpec {
  readonly column: string;
  readonly name?: string;
  /** Its pad, or "on_strip" to stand it on a named wall's strip. */
  readonly pad: "on_strip" | { readonly width: Measure; readonly depth?: Measure; readonly thickness: Measure; readonly top: Measure; readonly mark?: string; readonly typeId?: string };
  readonly pedestal?: { readonly width: Measure; readonly depth?: Measure; readonly round?: boolean; readonly mark?: string };
}
export interface FoundationSpec {
  /** The level the footings are drawn on. */
  readonly level: string;
  readonly walls?: readonly FoundationWallSpec[];
  readonly columns?: readonly FoundationColumnSpec[];
  /** Soil, bars and loads. Left out, nothing is checked for strength. */
  readonly design?: FoundationDesign;
}
export interface FoundationInfo {
  /** Nothing stands in the way of laying it. */
  readonly complete: boolean;
  readonly strips: readonly { readonly wall: string; readonly lengthMm: number; readonly widthMm: number; readonly thicknessMm: number; readonly topMm: number; readonly buttsTo: readonly string[]; readonly volumeMm3: number }[];
  readonly stems: readonly { readonly wall: string; readonly lengthMm: number; readonly heightMm: number; readonly thicknessMm: number }[];
  readonly pads: readonly { readonly column: string; readonly widthMm: number; readonly depthMm: number; readonly thicknessMm: number; readonly topMm: number; readonly volumeMm3: number }[];
  readonly pedestals: readonly { readonly column: string; readonly heightMm: number }[];
  readonly joints: readonly PlannedJoint[];
  /** Concrete, with every shared corner counted once. */
  readonly concreteMm3: FoundationPlan["concreteMm3"];
  readonly checks: readonly FoundationCheck[];
  readonly findings: readonly FoundationFinding[];
}
export interface LaidFoundation extends FoundationInfo {
  /** What was made, by the wall or column it is under. */
  readonly made: { readonly strips: Readonly<Record<string, string>>; readonly stems: Readonly<Record<string, string>>; readonly pads: Readonly<Record<string, string>>; readonly pedestals: Readonly<Record<string, string>> };
}

const SPEC = knownOptionKeys<FoundationSpec>({ level: true, walls: true, columns: true, design: true });
const WALL = knownOptionKeys<FoundationWallSpec>({ wall: true, name: true, strip: true, stem: true });
const STRIP = knownOptionKeys<FoundationWallSpec["strip"]>({ width: true, thickness: true, top: true, end: true, mark: true, typeId: true });
const STEM = knownOptionKeys<NonNullable<FoundationWallSpec["stem"]>>({ thickness: true, mark: true, fc: true, reinforcementNotes: true });
const COLUMN = knownOptionKeys<FoundationColumnSpec>({ column: true, name: true, pad: true, pedestal: true });
const PAD = knownOptionKeys<Exclude<FoundationColumnSpec["pad"], string>>({ width: true, depth: true, thickness: true, top: true, mark: true, typeId: true });
const PEDESTAL = knownOptionKeys<NonNullable<FoundationColumnSpec["pedestal"]>>({ width: true, depth: true, round: true, mark: true });

function planned(ctx: ScriptContext, call: string, spec: FoundationSpec): { plan: FoundationPlan; info: FoundationInfo; levelMm: number } {
  const fail = (m: string): never => { throw new ScriptRunError(`${call}: ${m}`); };
  const length = (m: Measure | undefined, what: string, signed = false): number => {
    if (m?.kind !== "length") return fail(`state ${what} as a length, such as units.in(16).`);
    const mm = measureIn(m, "mm");
    return Number.isFinite(mm) && (signed || mm > 0) ? mm : fail(`${what} must be more than zero.`);
  };
  assertKnownOptions(spec, SPEC, call);
  const walls = spec.walls ?? [], columns = spec.columns ?? [];
  if (walls.length + columns.length === 0) fail("name the walls and columns that bear. None is picked for you.");
  const elements = elementsOf(ctx);
  const level = elements[spec.level];
  if (level?.kind !== "level") return fail(`${spec.level} is not a level.`);
  const input: FoundationPlanInputs = onWorking(ctx, call, (model) => ({
    unitSystem: unitsOf(ctx),
    walls: walls.map((w) => {
      assertKnownOptions(w, WALL, call); assertKnownOptions(w.strip, STRIP, call); if (w.stem) assertKnownOptions(w.stem, STEM, call);
      const read = foundationWallOf(elements, w.wall);
      if (typeof read === "string") return fail(`${read}.`);
      const wall = w.name ? { ...read, label: w.name } : read;
      const at = `the strip under ${wall.label}`;
      const end = w.strip.end === undefined ? undefined : length(w.strip.end, `${at}'s end`, true);
      if (end !== undefined && end < 0) return fail(`${at} can't stop short of the wall.`);
      return {
        wall, strip: { widthMm: length(w.strip.width, `${at}'s width`), thicknessMm: length(w.strip.thickness, `${at}'s thickness`), topMm: length(w.strip.top, `${at}'s top elevation`, true), ...(end === undefined ? {} : { endMm: end }) },
        ...(w.stem ? { stem: { thicknessMm: length(w.stem.thickness, `the stem wall under ${wall.label}'s thickness`) } } : {}),
      };
    }),
    columns: columns.map((c) => {
      assertKnownOptions(c, COLUMN, call); if (c.pad !== "on_strip") assertKnownOptions(c.pad, PAD, call); if (c.pedestal) assertKnownOptions(c.pedestal, PEDESTAL, call);
      const read = foundationColumnOf(model, c.column);
      if (typeof read === "string") return fail(`${read}.`);
      const column = c.name ? { ...read, label: c.name } : read;
      const at = `the pad under ${column.label}`, pd = `the pedestal under ${column.label}`;
      if (c.pedestal?.round && c.pedestal.depth) fail(`${pd} is round, so leave its depth out.`);
      return {
        column,
        pad: c.pad === "on_strip" ? null : { widthMm: length(c.pad.width, `${at}'s width`), depthMm: length(c.pad.depth ?? c.pad.width, `${at}'s depth`), thicknessMm: length(c.pad.thickness, `${at}'s thickness`), topMm: length(c.pad.top, `${at}'s top elevation`, true) },
        ...(c.pedestal ? { pedestal: { widthMm: length(c.pedestal.width, `${pd}'s width`), depthMm: length(c.pedestal.depth ?? c.pedestal.width, `${pd}'s depth`), ...(c.pedestal.round ? { round: true } : {}) } } : {}),
      };
    }),
  }));
  const design = spec.design === undefined ? null : foundationDesignSchema.safeParse(spec.design);
  if (design && !design.success) { const i = design.error.issues[0]; return fail(`design.${i?.path.map(String).join(".") ?? ""}: ${i?.message ?? "can't be read"}`); }
  const plan = planFoundation(input);
  const names = new Map([...input.walls.map((w) => w.wall), ...input.columns.map((c) => c.column)].map((h) => [h.id, h.label]));
  const stray = Object.keys(design?.data.loads ?? {}).find((id) => !names.has(id));
  if (stray) fail(`design.loads names ${stray}, which this layout doesn't carry.`);
  const findings = [...plan.findings, ...occupiedFindings(elements, plan, (id) => names.get(id) ?? id)];
  return {
    plan, levelMm: levelOfElement(elements, level)?.elevationMm ?? level.elevationMm,
    info: {
      complete: !findings.some((f) => f.severity === "error"), findings, joints: plan.joints, concreteMm3: plan.concreteMm3,
      checks: checkFoundation(plan, design?.data ?? null, wallKindOf(elements)),
      strips: plan.strips.map((s) => ({ wall: s.hostId, lengthMm: s.lengthMm, widthMm: s.widthMm, thicknessMm: s.thicknessMm, topMm: s.topMm, buttsTo: s.buttsTo, volumeMm3: s.volumeMm3 })),
      stems: plan.stems.map((s) => ({ wall: s.hostId, lengthMm: Math.hypot(s.end.x - s.start.x, s.end.y - s.start.y), heightMm: s.heightMm, thicknessMm: s.thicknessMm })),
      pads: plan.pads.map((p) => ({ column: p.hostId, widthMm: p.widthMm, depthMm: p.depthMm, thicknessMm: p.thicknessMm, topMm: p.topMm, volumeMm3: p.volumeMm3 })),
      pedestals: plan.pedestals.map((p) => ({ column: p.hostId, heightMm: p.heightMm })),
    },
  };
}

export const foundationLayout = {
  /** Work out the footings, stem walls and pedestals under the walls and columns you name. Changes nothing. */
  foundationPlan: (ctx: ScriptContext, spec: FoundationSpec): FoundationInfo => planned(ctx, "structural.foundationPlan", spec).info,

  /** Lay that plan as ordinary footings, stem walls and pedestals. Refused while the plan has an error. */
  layFoundation(ctx: ScriptContext, spec: FoundationSpec): LaidFoundation {
    const call = "structural.layFoundation";
    const { plan, info, levelMm } = planned(ctx, call, spec);
    const stop = info.findings.filter((f) => f.severity === "error");
    if (stop.length) throw new ScriptRunError(`${call}: ${stop.map((f) => f.message).join(" ")}`);
    const mm = units.mm;
    const up = (elevationMm: number) => mm(Math.round((elevationMm - levelMm) * 1e4) / 1e4);
    const at = (p: { readonly x: number; readonly y: number }) => ({ x: mm(p.x), y: mm(p.y) });
    const made = { strips: {} as Record<string, string>, stems: {} as Record<string, string>, pads: {} as Record<string, string>, pedestals: {} as Record<string, string> };
    for (const p of plan.pads) {
      const pad = spec.columns?.find((c) => c.column === p.hostId)?.pad;
      const s = pad === "on_strip" ? undefined : pad;
      made.pads[p.hostId] = building.footing(ctx, { level: spec.level, at: at(p.at), width: mm(p.widthMm), depth: mm(p.depthMm), thickness: mm(p.thicknessMm), rotationDeg: p.rotationDeg, baseOffset: up(p.topMm), values: { [FOUNDATION_FOR_KEY]: p.hostId }, ...(s?.mark ? { mark: s.mark } : {}), ...(s?.typeId ? { typeId: s.typeId } : {}) });
    }
    for (const s of plan.strips) {
      const w = spec.walls?.find((x) => x.wall === s.hostId)?.strip;
      made.strips[s.hostId] = building.footing(ctx, {
        level: spec.level, classId: "struct.footing", at: at({ x: (s.start.x + s.end.x) / 2, y: (s.start.y + s.end.y) / 2 }), width: mm(s.lengthMm), depth: mm(s.widthMm), thickness: mm(s.thicknessMm),
        rotationDeg: s.rotationDeg, baseOffset: up(s.topMm), values: { [FOUNDATION_FOR_KEY]: s.hostId }, ...(w?.mark ? { mark: w.mark } : {}), ...(w?.typeId ? { typeId: w.typeId } : {}),
      });
    }
    for (const s of plan.strips) if (s.buttsTo.length) building.buttFooting(ctx, { strip: made.strips[s.hostId] ?? "", to: s.buttsTo.map((id) => made.strips[id] ?? made.pads[id] ?? "") });
    for (const s of plan.stems) {
      const w = spec.walls?.find((x) => x.wall === s.hostId)?.stem;
      made.stems[s.hostId] = building.stemWall(ctx, { footing: made.strips[s.hostId] ?? "", thickness: mm(s.thicknessMm), height: mm(s.heightMm), from: at(s.start), to: at(s.end), ...(w?.mark ? { mark: w.mark } : {}), ...(w?.fc ? { fc: w.fc } : {}), ...(w?.reinforcementNotes ? { reinforcementNotes: w.reinforcementNotes } : {}) });
    }
    for (const p of plan.pedestals) {
      const c = spec.columns?.find((x) => x.column === p.hostId)?.pedestal;
      made.pedestals[p.hostId] = building.pedestal(ctx, { level: spec.level, at: at(p.at), width: mm(p.widthMm), ...(p.round ? { shape: "round" as const } : { depth: mm(p.depthMm) }), height: mm(p.heightMm), rotationDeg: p.rotationDeg, baseOffset: up(p.baseMm), values: { [FOUNDATION_FOR_KEY]: p.hostId }, ...(c?.mark ? { mark: c.mark } : {}) });
    }
    return { ...info, made };
  },
};
