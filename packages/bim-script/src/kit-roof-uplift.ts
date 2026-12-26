// SPDX-License-Identifier: Apache-2.0
import type { BimElement } from "@permitzip/bim-kernel";
import {
  isGravityTransfer, isRoofUplift, ROOF_UPLIFT_CATEGORY, ROOF_UPLIFT_CLASS, roofUpliftOf, roofUpliftSets, roofUpliftValues,
  type RoofUpliftInput, type UpliftForce, type UpliftJoint,
} from "@permitzip/bim-pack-structural";
import { ScriptRunError, type ScriptContext } from "./context";
import { elementsOf, unitsOf } from "./kit-wall-framing";
import { assertKnownOptions, knownOptionKeys } from "./option-keys";

/**
 * structural.roofUplift / roofUpliftOf / roofUplifts: roof uplift down the
 * load path.
 *
 * The engineer states the wind uplift on each framed roof, and the dead load
 * they allow against it; a truss roof brings its supplier's uplift. The kit
 * works out no wind pressure. The net force at each roof connection, stud
 * line and post is read on the gravity transfer's own path, and a connector
 * set that names this one is checked for it.
 */

export type RoofUpliftSpec = RoofUpliftInput & {
  /** The level whose plan draws it. Left out: the gravity transfer's own. */
  readonly level?: string;
  /** Rewrite this set; leave out to create one. */
  readonly id?: string;
};
/** Pounds. wind is as stated, before any factor; net is combined, and up is positive. */
export interface UpliftForceInfo { readonly case: string; readonly windLb: number; readonly trussNetLb: number; readonly deadLb: number; readonly netLb: number }
export interface UpliftJointInfo {
  readonly id: string; readonly kind: UpliftJoint["kind"]; readonly in: string; readonly label: string; readonly jamb: boolean; readonly to: string;
  readonly worst: UpliftForceInfo; readonly forces: readonly UpliftForceInfo[];
}
export interface RoofUpliftInfo {
  readonly id: string;
  /** Every stated uplift is carried to a foundation or a member handed to another analysis. It is not a check of any connection. */
  readonly complete: boolean;
  readonly basis: "asd" | "strength" | null;
  readonly combination: string | null;
  readonly standard: string;
  readonly joints: readonly UpliftJointInfo[];
  readonly foundations: readonly { readonly id: string; readonly worst: UpliftForceInfo }[];
  readonly balance: readonly { readonly case: string; readonly rows: readonly { readonly what: string; readonly windLb: number; readonly trussNetLb: number; readonly deadLb: number }[] }[];
  readonly findings: readonly { readonly severity: "error" | "warning" | "info"; readonly code: string; readonly message: string; readonly ids: readonly string[] }[];
}

const SPEC = knownOptionKeys<RoofUpliftSpec>({ gravityTransfer: true, basis: true, cases: true, resistingDead: true, wallWeight: true, trusses: true, level: true, id: true });
const fail = (call: string, message: string): never => { throw new ScriptRunError(`${call}: ${message}`); };
const lb = (n: number) => Math.round(n / 4.4482216152605) + 0;
const forceInfo = (f: UpliftForce): UpliftForceInfo => ({ case: f.case, windLb: lb(f.wind), trussNetLb: lb(f.stated), deadLb: lb(f.dead), netLb: lb(f.net) });

function setElement(ctx: ScriptContext, call: string, id: string): BimElement {
  const el = elementsOf(ctx)[id];
  return el && isRoofUplift(el) ? el : fail(call, `there is no roof uplift set ${id}. Read components in the script's reads.`);
}
function info(ctx: ScriptContext, el: BimElement): RoofUpliftInfo {
  const r = roofUpliftOf(elementsOf(ctx), el, unitsOf(ctx)) ?? fail("structural.roofUpliftOf", `${el.id} is not a roof uplift set.`);
  return {
    id: r.id, complete: r.complete, basis: r.settings?.basis ?? null, combination: r.combination, standard: r.standard,
    joints: r.joints.map((j) => ({ id: j.id, kind: j.kind, in: j.in, label: j.label, jamb: j.jamb, to: `${j.to.kind} ${j.to.id}`, worst: forceInfo(j.worst), forces: j.forces.map(forceInfo) })),
    foundations: r.foundations.map((f) => ({ id: f.id, worst: forceInfo(f.worst) })),
    balance: r.balance.map((b) => ({ case: b.case, rows: b.rows.map((x) => ({ what: x.what, windLb: lb(x.wind), trussNetLb: lb(x.stated), deadLb: lb(x.dead) })) })),
    findings: r.findings.map((f) => ({ severity: f.severity, code: f.code, message: f.message, ids: f.ids })),
  };
}

export const roofUplift = {
  /**
   * State the uplift on framed roofs and what may be taken against it, to be carried down a gravity transfer's path.
   * With the id of a set, rewrites it. It works out no wind pressure and moves no framing. Returns its id.
   */
  roofUplift(ctx: ScriptContext, spec: RoofUpliftSpec): string {
    const call = "structural.roofUplift";
    assertKnownOptions(spec, SPEC, call);
    const { level, id: given, ...input } = spec;
    const elements = elementsOf(ctx);
    const path = elements[input.gravityTransfer];
    if (!path || !isGravityTransfer(path)) return fail(call, `${input.gravityTransfer} is not a gravity transfer set (structural.gravityTransfer).`);
    const encoded = roofUpliftValues(input);
    if ("refused" in encoded) return fail(call, encoded.refused);
    const had = given === undefined ? undefined : elements[given];
    if (had) {
      if (!isRoofUplift(had)) fail(call, `${had.id} is a ${had.kind}, not a roof uplift set.`);
      ctx.edit({ type: "set_element_values", elementIds: [had.id], values: encoded.values });
      return had.id;
    }
    if (path.kind !== "component" || path.placement?.kind !== "point") return fail(call, `${path.id} has no place on a level.`);
    if (level !== undefined && elements[level]?.kind !== "level") fail(call, `${level} is not a level.`);
    const id = given ?? ctx.id("roof-uplift");
    ctx.edit({
      type: "create_element", elementId: id, levelId: level ?? path.placement.levelId, kind: "component", category: ROOF_UPLIFT_CATEGORY, classId: ROOF_UPLIFT_CLASS,
      placement: { kind: "point", position: { x: path.placement.position.x - 1200, y: path.placement.position.y }, rotationDeg: 0 }, size: { widthMm: 300, depthMm: 300 },
      values: Object.fromEntries(Object.entries(encoded.values).filter(([, v]) => v !== null)),
    } as Parameters<ScriptContext["edit"]>[0]);
    return id;
  },
  /** Read a set: the net uplift at each roof member end, truss bearing, stud line and post, by case; what reaches the foundations; the balance; and what is missing. */
  roofUpliftOf(ctx: ScriptContext, id: string): RoofUpliftInfo { return info(ctx, setElement(ctx, "structural.roofUpliftOf", id)); },
  /** Every roof uplift set in the model. */
  roofUplifts(ctx: ScriptContext): RoofUpliftInfo[] { return roofUpliftSets(elementsOf(ctx)).map((el) => info(ctx, el)); },
};
