// SPDX-License-Identifier: Apache-2.0
import { wallBodyProfile, type BimElement, type UnitSystem, type Vec2 } from "@permitzip/bim-kernel";
import { codeRecordFor, codeRecordIds, type CodeRecordRead } from "../code-record";
import { inputDigest } from "../json-parts";
import { framingMemberId, framingSetsByWall, joinsOf, openingsOf } from "../wood-framing/wall-framing-from-model";
import { isComplete, type FramingFinding } from "../wood-framing/wall-framing-members";
import { canRoll, type CfsRolling } from "./cfs-catalog";
import { checkCfsMember, type CfsMemberParsed, type CfsMemberResult } from "./cfs-member";
import { frameCfsWall, type CfsBox, type CfsServicePassage, type CfsWallMember } from "./cfs-wall-members";
import { cfsWallFramingIndex, isCfsWall, readCfsWallSettings, type CfsWallSettings } from "./cfs-wall-settings";
import { parseCfsDesignation } from "./cfs-section";

/** A steel wall framing set read against its model: members, checks and what is open. Every view goes through here. */

type Elements = Readonly<Record<string, BimElement>>;

export const CFS_S100_RULE = "struct.cfs_member";
export const CFS_IMPLEMENTED = [
  { family: "aisi_s100", edition: "2016", rule: CFS_S100_RULE },
  { family: "aisi_s240", edition: "2015", rule: CFS_S100_RULE },
] as const;

/** Both records a steel wall is designed under. The first that is missing or not implemented is the answer. */
export function cfsCodeRecord(elements: Readonly<Record<string, BimElement>>): CodeRecordRead {
  const s100 = codeRecordFor(elements, "aisi_s100", CFS_S100_RULE, CFS_IMPLEMENTED);
  const s240 = codeRecordFor(elements, "aisi_s240", CFS_S100_RULE, CFS_IMPLEMENTED);
  return s100.ok && !s240.ok ? s240 : s100;
}

export interface PlacedCfsMember extends CfsWallMember { readonly id: string }

export interface CfsDesignRow {
  readonly target: string;
  readonly designation: string;
  readonly members: readonly string[];
  readonly result: CfsMemberResult | null;
  readonly status: "ok" | "over" | "not_checked";
  readonly why: string;
}

export interface CfsWallRead {
  readonly id: string;
  readonly wallId: string | null;
  readonly settings: CfsWallSettings;
  readonly members: readonly PlacedCfsMember[];
  readonly findings: readonly FramingFinding[];
  readonly complete: boolean;
  readonly bracedMm: number;
  readonly studMm: number;
  readonly passages: readonly CfsServicePassage[];
  readonly code: CodeRecordRead;
  readonly design: readonly CfsDesignRow[];
  /** What the recorded acceptance says: none, still true, or out of date. */
  readonly choice: "none" | "current" | "stale";
  readonly digest: string;
  readonly rolling: readonly { readonly designation: string; readonly rolling: CfsRolling }[];
  readonly dependsOn: readonly string[];
  readonly baseMm: number;
  /** From the wall's own frame to plan. */
  readonly toPlan: (u: number, v: number) => Vec2;
}

const memo = new WeakMap<BimElement, { elements: Elements; units: UnitSystem | undefined; read: CfsWallRead }>();

export function cfsWallOf(elements: Elements, el: BimElement, units?: UnitSystem): CfsWallRead | null {
  if (!isCfsWall(el)) return null;
  const hit = memo.get(el);
  if (hit && hit.elements === elements && hit.units === units) return hit.read;
  const read = compute(elements, el, units);
  memo.set(el, { elements, units, read });
  return read;
}

function compute(elements: Elements, el: BimElement, units: UnitSystem | undefined): CfsWallRead {
  const { settings, problems } = readCfsWallSettings(el);
  const code = cfsCodeRecord(elements);
  const findings: FramingFinding[] = problems.map((p, i) => ({ code: "bad-setting", severity: "error", subject: String(i), message: `A stored steel framing setting can't be read: ${p}.` }));
  const base = {
    id: el.id, wallId: settings.wallId, settings, code, members: [], design: [], choice: "none" as const, digest: "", rolling: [], passages: [], bracedMm: 0, studMm: 0, baseMm: 0,
    toPlan: (u: number, v: number): Vec2 => ({ x: u, y: v }), dependsOn: [...(settings.wallId ? [settings.wallId] : []), ...codeRecordIds(elements, "aisi_s100"), ...codeRecordIds(elements, "aisi_s240")],
  };
  const fail = (why: string, message: string, more: readonly string[] = []): CfsWallRead => {
    const all: FramingFinding[] = [...findings, { code: why, severity: "error", message }];
    return { ...base, findings: all, complete: false, dependsOn: [...base.dependsOn, ...more] };
  };
  if (!settings.wallId) return fail("no-wall", "This steel framing names no wall.");
  const wall = elements[settings.wallId];
  if (wall?.kind !== "wall") return fail("wall-missing", `Wall ${settings.wallId} is not in the model. Delete this steel framing or point it at a wall.`);
  if (!settings.layout) return fail("no-layout", "State the steel framing's stud, track, spacing and bearing classification.");
  const wood = framingSetsByWall(elements).get(wall.id) ?? [];
  if (wood[0]) return fail("framed-in-wood", `Wall ${wall.id} is already framed in wood by ${wood[0].id}. Delete one of them.`, wood.map((w) => w.id));
  const first = cfsWallFramingIndex(elements).get(wall.id)?.setIds[0];
  if (first && first !== el.id) return fail("duplicate-set", `Wall ${wall.id} is already framed by ${first}. This set frames nothing: delete it.`, [first]);
  const dx = wall.end.x - wall.start.x;
  const dy = wall.end.y - wall.start.y;
  const length = Math.hypot(dx, dy);
  if (!(length > 0) || (wall.placement && wall.placement.kind !== "line")) return fail("unsupported-wall", `Wall ${wall.id} is not a straight wall: not framed.`);
  const profile = wallBodyProfile(wall);
  const p0 = profile?.[0];
  if (p0 && profile.some((p) => Math.abs(p.baseMm - p0.baseMm) > 0.5 || Math.abs(p.topMm - p0.topMm) > 0.5)) return fail("unsupported-profile", `Wall ${wall.id} has a sloped or stepped top or base: not framed.`);
  const heightMm = p0 ? p0.topMm - p0.baseMm : wall.height;
  const baseMm = p0?.baseMm ?? 0;

  const openings = openingsOf(elements, wall as Parameters<typeof openingsOf>[1]);
  const known = new Set(openings.map((o) => o.id));
  const named = [...Object.keys(settings.layout.openings), ...Object.keys(settings.design?.headerPlf ?? {}), ...Object.keys(settings.design?.headerServicePlf ?? {})];
  for (const id of new Set(named)) {
    if (id !== "*" && !known.has(id)) findings.push({ code: "orphan-override", severity: "warning", openingId: id, message: `The steel framing names opening ${id}, which is no longer in wall ${wall.id}.` });
  }
  const joins = joinsOf(elements, wall as Parameters<typeof joinsOf>[1]);
  // The tracks are wider than the studs, so the wall runs through or stops by half its neighbour over the tracks.
  const result = frameCfsWall({ lengthMm: length, heightMm, thicknessMm: wall.thickness, openings, start: joins.start, end: joins.end, tees: joins.tees, layout: settings.layout, ...(units ? { unitSystem: units } : {}) });
  findings.push(...result.findings);
  const cos = dx / length;
  const sin = dy / length;
  const members = result.members.map((m) => ({ ...m, id: framingMemberId(el.id, m.key) }));

  const design = designRows(settings, result.bracedMm, result.studMm, members, openings, code);
  const digest = inputDigest([settings.layout, { ...settings.design, acceptedFor: undefined }, length, heightMm, openings, joins.start, joins.end, joins.tees, code.ok ? code.record.edition : code.state]);
  const accepted = settings.design?.acceptedFor;
  const choice = !accepted ? "none" : accepted === digest ? "current" : "stale";
  if (choice === "stale") findings.push({ code: "choice-stale", severity: "warning", message: `The steel sizes of wall ${wall.id} were accepted for other loads or geometry. Check them again.` });
  for (const row of design) {
    if (row.status === "over") findings.push({ code: "design-over", severity: "error", subject: row.target, message: `${row.target} (${row.designation}) is over its strength: ${row.why}.` });
    else if (row.status === "not_checked") findings.push({ code: "design-open", severity: "warning", subject: row.target, message: `${row.target} (${row.designation}) is not fully checked: ${row.why}` });
  }
  if (!settings.design) findings.push({ code: "no-loads", severity: "info", message: `No loads are stated for wall ${wall.id}'s steel framing, so its strength is not checked.` });

  const used = [...new Set(members.filter((m) => m.role !== "strap").map((m) => m.designation))].sort();
  const machine = settings.rollFormer;
  const rolling = machine ? used.map((d) => ({ designation: d, rolling: canRoll(d, settings.design?.fyKsi ?? 0, machine) })) : [];
  const maker = machine?.machine ?? "The roll former";
  for (const r of rolling) {
    if (r.rolling.answer === "cannot") findings.push({ code: "cannot-roll", severity: "warning", subject: r.designation, message: `${maker} can't make ${r.designation}: ${r.rolling.reasons.join(", ")}.` });
    else if (r.rolling.answer === "unverified") findings.push({ code: "rolling-unverified", severity: "info", subject: r.designation, message: `Whether ${maker} makes ${r.designation} is not verified.` });
  }
  const neighbours = joins.met.flatMap((id) => [id, ...(framingSetsByWall(elements).get(id) ?? []).map((s) => s.id), ...(cfsWallFramingIndex(elements).get(id)?.setIds ?? [])]);
  return {
    ...base, members, findings, complete: isComplete(findings.filter((f) => f.code !== "design-over")), design, choice, digest, rolling, passages: result.passages, bracedMm: result.bracedMm, studMm: result.studMm, baseMm,
    dependsOn: [...new Set([...base.dependsOn, ...openings.map((o) => o.id), ...neighbours])].filter((id) => id !== el.id),
    toPlan: (u, v) => ({ x: wall.start.x + cos * u - sin * v, y: wall.start.y + sin * u + cos * v }),
  };
}

const MM_FT = 304.8;

function designRows(
  s: CfsWallSettings, bracedMm: number, studMm: number, members: readonly PlacedCfsMember[],
  openings: ReturnType<typeof openingsOf>, code: CodeRecordRead,
): CfsDesignRow[] {
  const d = s.design;
  const l = s.layout;
  if (!d || !l || !members.length) return [];
  const track = parseCfsDesignation(l.track);
  const hole = l.punchouts ? { depthIn: l.punchouts.widthIn, lengthIn: l.punchouts.lengthIn, spacingIn: l.punchouts.spacingIn, endClearIn: l.punchouts.firstIn - l.punchouts.lengthIn / 2 } : undefined;
  const common = {
    fyKsi: d.fyKsi, fuKsi: d.fuKsi, materialSource: d.materialSource, method: d.method, combination: d.combination, loadSource: d.loadSource, flangeBraced: false, axialLb: 0, uniformPlf: 0, count: 1 as const,
  };
  const row = (target: string, designation: string, keys: readonly string[], input: Omit<CfsMemberParsed, "designation"> | string): CfsDesignRow => {
    const open = (why: string): CfsDesignRow => ({ target, designation, members: keys, result: null, status: "not_checked", why });
    if (!code.ok) return open(code.reason);
    if (typeof input === "string") return open(input);
    const r = checkCfsMember({ ...input, designation });
    if ("refused" in r) return open(r.refused);
    const over = r.checks.filter((c) => c.status === "over");
    if (over.length) return { target, designation, members: keys, result: r, status: "over", why: over.map((c) => `${c.label.toLowerCase()} at ${(c.ratio ?? 0).toFixed(2)}`).join(", ") };
    const left = r.checks.find((c) => c.status === "unsupported" || (c.status === "not_checked" && c.key !== "end") || (c.key === "end" && c.status === "not_checked" && input.end?.kind !== "connector"));
    return { target, designation, members: keys, result: r, status: r.complete ? "ok" : "not_checked", why: r.complete ? `worst ratio ${(r.worst ?? 0).toFixed(2)}` : `${left?.label ?? "A check"}: ${left?.how ?? "not made"}` };
  };
  const inTrack = track.ok ? { kind: "track" as const, thicknessIn: track.shape.thicknessIn, fuKsi: d.trackFuKsi, place: "interior" as const } : undefined;
  const service = (psf: number | undefined, tributaryFt: number) => (psf !== undefined && d.spanOver ? { service: { uniformPlf: psf * tributaryFt, spanOver: d.spanOver, source: d.loadSource } } : {});
  const braces = { lyIn: bracedMm / 25.4, ltIn: bracedMm / 25.4, bracingSource: l.bridging ? "bridging rows in the layout" : "no bridging: the whole stud" };
  const rows: CfsDesignRow[] = [];
  const keysOf = (...roles: string[]) => members.filter((m) => roles.includes(m.role)).map((m) => m.key);
  const studs = keysOf("stud");
  const pitch = l.spacingMm / MM_FT;
  if (studs.length) {
    rows.push(row("Common studs", l.stud, studs, {
      ...common, ...braces, lengthFt: studMm / MM_FT, axialLb: d.studAxialLb, uniformPlf: d.transversePsf * pitch, ...(hole ? { hole } : {}), ...(inTrack ? { end: inTrack } : {}), ...service(d.servicePsf, pitch),
    }));
  }
  for (const o of openings) {
    const header = members.find((m) => m.openingId === o.id && m.role === "header");
    if (!header) continue;
    const name = o.mark || o.id;
    const plf = d.headerPlf[o.id] ?? d.headerPlf["*"];
    const jacks = members.filter((m) => m.openingId === o.id && m.role === "jack_stud");
    const kings = members.filter((m) => m.openingId === o.id && m.role === "king_stud");
    const spanFt = header.lengthMm / MM_FT;
    const bearing = (header.lengthMm - o.widthMm) / 2 / 25.4;
    const served = d.headerServicePlf[o.id] ?? d.headerServicePlf["*"];
    rows.push(row(`Header at ${name}`, header.designation, members.filter((m) => m.openingId === o.id && m.role === "header").map((m) => m.key), plf === undefined ? "State the load along the wall over this opening." : {
      ...common, count: 2, lengthFt: spanFt, lyIn: header.lengthMm / 25.4, ltIn: header.lengthMm / 25.4, bracingSource: "none counted: each half on its own over the whole length", uniformPlf: plf,
      end: { kind: "bearing", lengthIn: bearing }, ...(served !== undefined && d.spanOver ? { service: { uniformPlf: served, spanOver: d.spanOver, source: d.loadSource } } : {}),
    }));
    if (jacks[0] && plf !== undefined) {
      const perSide = jacks.length / 2;
      rows.push(row(`Jacks at ${name}`, l.stud, jacks.map((m) => m.key), {
        ...common, lyIn: jacks[0].lengthMm / 25.4, ltIn: jacks[0].lengthMm / 25.4, bracingSource: "none counted over the jack's height", lengthFt: jacks[0].lengthMm / MM_FT, axialLb: (plf * spanFt) / 2 / perSide, ...(hole ? { hole } : {}),
      }));
    }
    if (kings[0]) {
      const perSide = kings.length / 2;
      const tributary = (o.widthMm / 2 + l.spacingMm / 2) / MM_FT / perSide;
      rows.push(row(`Kings at ${name}`, l.stud, kings.map((m) => m.key), {
        ...common, ...braces, lengthFt: studMm / MM_FT, axialLb: d.studAxialLb, uniformPlf: d.transversePsf * tributary, ...(hole ? { hole } : {}), ...(inTrack ? { end: { ...inTrack, place: "opening_lips" as const } } : {}), ...service(d.servicePsf, tributary),
      }));
    }
  }
  return rows;
}

/** A member's boxes as plan outlines with heights over the wall's base. */
export function cfsSolids(read: CfsWallRead): { readonly outline: readonly Vec2[]; readonly z0: number; readonly z1: number; readonly key: string }[] {
  const at = (b: CfsBox) => [read.toPlan(b.u0, b.v0), read.toPlan(b.u1, b.v0), read.toPlan(b.u1, b.v1), read.toPlan(b.u0, b.v1)];
  return read.members.flatMap((m) => m.boxes.map((b) => ({ key: m.key, outline: at(b), z0: read.baseMm + b.z0, z1: read.baseMm + b.z1 })));
}
