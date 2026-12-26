// SPDX-License-Identifier: Apache-2.0
import type { BimElement } from "@permitzip/bim-kernel";
import {
  CFS_WALL_CATEGORY, CFS_WALL_CLASS, cfsCutList, cfsMemberSchema, cfsScrewSchema, cfsSelectSchema, cfsTakeoff, cfsWallFramingIndex, cfsWallOf, cfsWallValues, checkCfsMember, checkCfsScrews, framingSetsByWall, isCfsWall, readCfsWallSettings, selectCfsSection,
  type CfsCandidate, type CfsCheck, type CfsMemberInput, type CfsScrewInput, type CfsSelectInput, type CfsServicePassage, type CfsWallSettingsInput,
} from "@permitzip/bim-pack-structural";
import { ScriptRunError, type ScriptContext } from "./context";
import { elementsOf, unitsOf } from "./kit-wall-framing";
import { assertKnownOptions, knownOptionKeys } from "./option-keys";

/**
 * structural.steelWall / steelWallOf / steelWalls / acceptSteelWall /
 * steelMember / steelSections / steelScrews: cold-formed steel framing.
 *
 * A set frames one wall with the sections, spacing and classification the
 * engineer states. Its members and checks are worked out on every read. Nothing
 * chooses a section or records an acceptance except the script that says so.
 */

export interface SteelWallSpec extends CfsWallSettingsInput {
  /** Change this set; leave out to create one. */
  readonly id?: string;
}

export interface SteelWallInfo {
  readonly id: string;
  readonly wallId: string | null;
  readonly complete: boolean;
  readonly members: readonly { readonly key: string; readonly id: string; readonly role: string; readonly designation: string; readonly lengthMm: number; readonly openingId: string | null }[];
  readonly cutList: readonly { readonly designation: string; readonly role: string; readonly lengthMm: number; readonly count: number }[];
  readonly takeoff: readonly { readonly designation: string; readonly pieces: number; readonly lengthMm: number; readonly weightLb: number | null }[];
  readonly bracedMm: number;
  readonly code: string;
  readonly design: readonly { readonly target: string; readonly designation: string; readonly status: "ok" | "over" | "not_checked"; readonly worst: number | null; readonly why: string; readonly checks: readonly CfsCheck[] }[];
  readonly choice: "none" | "current" | "stale";
  readonly passages: readonly CfsServicePassage[];
  readonly rolling: readonly { readonly designation: string; readonly answer: "can" | "cannot" | "unverified" | "unknown"; readonly reasons: readonly string[] }[];
  readonly findings: readonly { readonly severity: "error" | "warning" | "info"; readonly code: string; readonly message: string }[];
}

const SPEC = knownOptionKeys<SteelWallSpec>({ wallId: true, layout: true, design: true, products: true, rollFormer: true, id: true });
const fail = (call: string, message: string): never => { throw new ScriptRunError(`${call}: ${message}`); };

function setElement(ctx: ScriptContext, call: string, id: string): BimElement {
  const el = elementsOf(ctx)[id];
  return el && isCfsWall(el) ? el : fail(call, `there is no steel wall framing set ${id}. Read components in the script's reads.`);
}

function info(ctx: ScriptContext, call: string, el: BimElement): SteelWallInfo {
  const r = cfsWallOf(elementsOf(ctx), el, unitsOf(ctx)) ?? fail(call, `${el.id} is not a steel wall framing set.`);
  return {
    id: r.id, wallId: r.wallId, complete: r.complete, bracedMm: r.bracedMm, choice: r.choice, passages: r.passages,
    members: r.members.map((m) => ({ key: m.key, id: m.id, role: m.role, designation: m.designation, lengthMm: m.lengthMm, openingId: m.openingId ?? null })),
    cutList: cfsCutList(r.members), takeoff: cfsTakeoff(r), code: r.code.ok ? `AISI S100-${r.code.record.edition}` : r.code.reason,
    design: r.design.map((d) => ({ target: d.target, designation: d.designation, status: d.status, worst: d.result?.worst ?? null, why: d.why, checks: d.result?.checks ?? [] })),
    rolling: r.rolling.map((x) => ({ designation: x.designation, ...x.rolling })),
    findings: r.findings.map((f) => ({ severity: f.severity, code: f.code, message: f.message })),
  };
}

/** Check typed input the way the calc does, and say which value is wrong. */
function parsed<T>(call: string, r: { success: true; data: T } | { success: false; error: { issues: readonly { path: readonly PropertyKey[]; message: string }[] } }): T {
  if (r.success) return r.data;
  const i = r.error.issues[0];
  return fail(call, i ? `${i.path.map(String).join(".") || "input"}: ${i.message}` : "the input can't be read.");
}

export const steelFraming = {
  /** Frame a straight wall in cold-formed steel, or rewrite a set by its id. Returns the set's id. */
  steelWall(ctx: ScriptContext, spec: SteelWallSpec): string {
    const call = "structural.steelWall";
    assertKnownOptions(spec, SPEC, call);
    const elements = elementsOf(ctx);
    const wall = elements[spec.wallId];
    if (wall?.kind !== "wall") return fail(call, `${spec.wallId} is not a wall.`);
    const existing = cfsWallFramingIndex(elements).get(wall.id)?.setIds[0];
    if (existing && spec.id !== undefined && spec.id !== existing) fail(call, `wall ${wall.id} is already framed by ${existing}. Change that set (leave id out), or delete it first.`);
    const wood = framingSetsByWall(elements).get(wall.id)?.[0];
    if (wood) fail(call, `wall ${wall.id} is framed in wood by ${wood.id}. Delete that set first.`);
    const had = elements[spec.id ?? existing ?? ""];
    if (had && !isCfsWall(had)) fail(call, `${had.id} is a ${had.kind}, not a steel wall framing set.`);
    // An earlier acceptance stays with the set, so new loads or sizes make it stale instead of dropping it.
    const acceptedFor = had ? readCfsWallSettings(had).settings.design?.acceptedFor : undefined;
    const encoded = cfsWallValues(spec.design && acceptedFor && spec.design.acceptedFor === undefined ? { ...spec, design: { ...spec.design, acceptedFor } } : spec);
    if ("refused" in encoded) return fail(call, encoded.refused);
    if (had) {
      ctx.edit({ type: "set_element_values", elementIds: [had.id], values: encoded.values });
      return had.id;
    }
    const id = spec.id ?? ctx.id("steel-framing");
    const levelId = wall.placement?.kind === "line" ? wall.placement.levelId : (wall as { readonly levelId?: string }).levelId;
    if (!levelId) return fail(call, `wall ${wall.id} has no level.`);
    ctx.edit({
      type: "create_element", elementId: id, levelId, kind: "component", category: CFS_WALL_CATEGORY, classId: CFS_WALL_CLASS,
      placement: { kind: "point", position: { x: (wall.start.x + wall.end.x) / 2, y: (wall.start.y + wall.end.y) / 2 }, rotationDeg: 0 }, size: { widthMm: 300, depthMm: 300 },
      values: Object.fromEntries(Object.entries(encoded.values).filter(([, v]) => v !== null)),
    } as Parameters<ScriptContext["edit"]>[0]);
    return id;
  },

  /** Read a set as the model is now: members, cut list, takeoff, checks, clear punchout heights and findings. */
  steelWallOf(ctx: ScriptContext, id: string): SteelWallInfo {
    const call = "structural.steelWallOf";
    return info(ctx, call, setElement(ctx, call, id));
  },

  /** Every steel wall framing set in the model. */
  steelWalls(ctx: ScriptContext): SteelWallInfo[] {
    return Object.values(elementsOf(ctx)).filter(isCfsWall).sort((a, b) => (a.id < b.id ? -1 : 1)).map((el) => info(ctx, "structural.steelWalls", el));
  },

  /** Record that the sizes are accepted for the loads and geometry as they are now. Refused while a member is over or not fully checked, unless despite says why. */
  acceptSteelWall(ctx: ScriptContext, id: string, options?: { readonly despite?: string }): void {
    const call = "structural.acceptSteelWall";
    if (options) assertKnownOptions(options, knownOptionKeys<NonNullable<typeof options>>({ despite: true }), call);
    const el = setElement(ctx, call, id);
    const r = cfsWallOf(elementsOf(ctx), el, unitsOf(ctx)) ?? fail(call, `${id} can't be read.`);
    const { settings, problems } = readCfsWallSettings(el);
    if (problems.length) fail(call, `${id} can't be read: ${problems.join("; ")}.`);
    if (!settings.wallId || !settings.layout || !settings.design) return fail(call, `${id} states no loads.`);
    const open = r.design.filter((d) => d.status !== "ok");
    if ((open.length || !r.complete) && !(options?.despite && options.despite.trim().length > 9)) fail(call, `${open[0] ? `${open[0].target}: ${open[0].why}` : "the framing is incomplete"} Give despite with the engineer's reason to accept it anyway.`);
    const encoded = cfsWallValues({ wallId: settings.wallId, layout: settings.layout, design: { ...settings.design, acceptedFor: r.digest }, products: settings.products, ...(settings.rollFormer ? { rollFormer: settings.rollFormer } : {}) });
    if ("refused" in encoded) return fail(call, encoded.refused);
    ctx.edit({ type: "set_element_values", elementIds: [el.id], values: encoded.values });
  },

  /** Check one lipped C-section to AISI S100-16, as calc struct.cfs_member does. */
  steelMember(input: CfsMemberInput): { readonly designation: string; readonly passes: boolean; readonly complete: boolean; readonly worst: number | null; readonly checks: readonly CfsCheck[] } {
    const call = "structural.steelMember";
    const r = checkCfsMember(parsed(call, cfsMemberSchema.safeParse(input)));
    if ("refused" in r) return fail(call, r.refused);
    return { designation: r.shape.designation, passes: r.passes, complete: r.complete, worst: r.worst, checks: r.checks };
  },

  /** Try stated sections on one member: lightest that fits first, and why the others don't. It chooses none. */
  steelSections(input: CfsSelectInput): readonly CfsCandidate[] {
    return selectCfsSection(parsed("structural.steelSections", cfsSelectSchema.safeParse(input)));
  },

  /** Screws in shear through two steel sheets, by AISI S100-16 J4.3, with the screw's own strength as its maker states it. */
  steelScrews(input: CfsScrewInput): CfsCheck {
    return checkCfsScrews(parsed("structural.steelScrews", cfsScrewSchema.safeParse(input)));
  },
};
