// SPDX-License-Identifier: Apache-2.0
import type { BimElement, UnitSystem } from "@permitzip/bim-kernel";
import { connectorSetOf, connectorSets } from "../connectors/connectors-from-model";
import type { UpliftJoint } from "./roof-uplift-from-model";
import { upliftChecksOf, type CheckStatus, type UpliftChecksRead } from "./uplift-checks";

/**
 * The uplift from the roof to the ground, link by link: the load, the member
 * that carries it, the joint, the stud or post, the hold-down, the footing.
 * Each link says the case that governs it, what pulls and what is there to
 * hold it, taken from the checks and the connector sets that already exist.
 * A link nobody has checked is unresolved, never passed over.
 */

type Elements = Readonly<Record<string, BimElement>>;
const LB_N = 4.4482216152605, LEAST_N = 2.2;

export interface PathLink {
  readonly step: "load" | "member" | "joint" | "hold_down" | "footing";
  readonly what: string;
  readonly on: string;
  readonly case: string;
  /** N, except a member's, which is the share of what it can take. Null where there is no one number. */
  readonly demand: number | null;
  readonly capacity: number | null;
  readonly ratio: number | null;
  readonly status: CheckStatus | "stated";
  readonly by: string;
}
export interface UpliftLoadPath { readonly links: readonly PathLink[]; readonly unresolved: readonly string[]; /** Every link is checked and holds, and nothing is left open. */ readonly complete: boolean; readonly dependsOn: readonly string[]; readonly checks: UpliftChecksRead }

const JOINT: Readonly<Record<UpliftJoint["kind"], string>> = { member_end: "member to its support", truss: "truss to its wall", wall_top: "plate to studs", wall_base: "studs to what is below", post_top: "beam to post", post_base: "post to what is below" };
const ORDER: readonly UpliftJoint["kind"][] = ["member_end", "truss", "wall_top", "wall_base", "post_top", "post_base"];

const cache = new WeakMap<Elements, Map<string, UpliftLoadPath | null>>();
export function upliftLoadPathOf(elements: Elements, el: BimElement, units: UnitSystem = "imperial"): UpliftLoadPath | null {
  const by = cache.get(elements) ?? new Map<string, UpliftLoadPath | null>(), key = `${el.id}|${units}`;
  cache.set(elements, by);
  if (!by.has(key)) by.set(key, readPath(elements, el, units));
  return by.get(key) ?? null;
}

function readPath(elements: Elements, el: BimElement, units: UnitSystem): UpliftLoadPath | null {
  const checks = upliftChecksOf(elements, el, units);
  if (!checks) return null;
  const read = checks.uplift, links: PathLink[] = [], unresolved: string[] = [];
  for (const p of read.pressures) links.push({ step: "load", what: `${p.psf.toFixed(1)} psf up, ${p.how ? "worked out" : "stated"}`, on: p.members ? `${p.framing}: ${p.members.join(", ")}` : p.framing, case: p.case, demand: null, capacity: null, ratio: null, status: "stated", by: p.how ? `${p.how}; ${p.source}` : p.source });
  if (read.trusses.length) links.push({ step: "load", what: `${read.trusses.length} trusses, their supplier's uplift`, on: read.settings?.trusses?.framing.join(", ") ?? "", case: "every case", demand: null, capacity: null, ratio: null, status: "stated", by: read.settings?.trusses?.source ?? "" });
  for (const m of checks.members) {
    const worst = m.items.filter((i) => i.ratio !== null).sort((a, b) => (b.ratio ?? 0) - (a.ratio ?? 0))[0];
    links.push({ step: "member", what: worst ? worst.label.toLowerCase() : "bent or pulled up", on: worst?.on ?? m.on, case: worst?.case ?? "", demand: null, capacity: null, ratio: worst?.ratio ?? null, status: m.status, by: worst?.basis ?? "" });
    for (const i of m.items) if (i.why) unresolved.push(`Member check ${m.id}: ${i.why}.`);
  }

  // The connectors of every set that reads this one, at each joint it lifts.
  const held = new Map<string, { readonly ratio: number; readonly capacity: number; readonly status: CheckStatus; readonly by: string }>(), deps = new Set<string>(checks.dependsOn);
  for (const set of connectorSets(elements)) {
    const c = connectorSetOf(elements, set, units);
    if (c?.settings.scope.roofUplift !== read.id) continue;
    deps.add(set.id);
    for (const x of c.connections) for (const p of x.points) {
      const mine = x.checks.filter((k) => k.point === p.id && k.demand.direction === "up");
      const worst = mine.reduce<(typeof mine)[number] | null>((a, b) => (!a || (b.ratio ?? Infinity) > (a.ratio ?? Infinity) ? b : a), null);
      if (worst) held.set(p.id, { ratio: worst.ratio ?? NaN, capacity: worst.ratio ? (worst.demand.lb * LB_N) / worst.ratio : NaN, status: worst.ratio === null || x.status === "incomplete" ? "unresolved" : worst.ratio > 1 + 1e-9 ? "over" : "ok", by: `${x.product?.model ?? x.productId ?? "nothing chosen"} (${x.id})` });
    }
  }
  const groups = new Map<string, UpliftJoint[]>();
  for (const j of read.joints) if (j.worst.net > LEAST_N) { const k = `${j.kind}|${j.kind === "truss" ? "" : j.in}|${j.jamb}`; (groups.get(k) ?? groups.set(k, []).get(k) as UpliftJoint[]).push(j); }
  const pointOf = (j: UpliftJoint) => (j.kind === "member_end" || j.kind === "post_top" || j.kind === "post_base" ? j.id : `${read.id}/${j.id}`);
  for (const l of [...groups.values()].sort((a, b) => ORDER.indexOf((a[0] as UpliftJoint).kind) - ORDER.indexOf((b[0] as UpliftJoint).kind))) {
    const first = l[0];
    if (!first) continue;
    const bare = l.filter((j) => !held.has(pointOf(j))), rank = (j: UpliftJoint) => held.get(pointOf(j))?.ratio ?? 0;
    const j = bare.length ? bare.reduce((a, b) => (b.worst.net > a.worst.net ? b : a)) : l.reduce((a, b) => (rank(b) > rank(a) ? b : a));
    const h = bare.length ? undefined : held.get(pointOf(j)), all = l.flatMap((x) => { const s = held.get(pointOf(x))?.status; return s ? [s] : []; });
    const status: CheckStatus = all.includes("over") ? "over" : bare.length || all.includes("unresolved") ? "unresolved" : "ok";
    links.push({ step: "joint", what: `${JOINT[j.kind]}${j.jamb ? ", at jambs" : ""}`, on: j.label, case: j.worst.case, demand: j.worst.net, capacity: h && Number.isFinite(h.capacity) ? h.capacity : null, ratio: h && Number.isFinite(h.ratio) ? h.ratio : null, status, by: h?.by ?? `${bare.length} of ${l.length} with no connector` });
    if (bare.length) unresolved.push(`${bare.length} of ${l.length} joints, ${JOINT[j.kind]}${j.jamb ? " at jambs" : ""} (${first.kind === "truss" ? "trusses" : first.in}): no connector is on them.`);
    else if (status === "unresolved") unresolved.push(`${JOINT[j.kind]} (${first.kind === "truss" ? "trusses" : first.in}): its connector can't be compared.`);
  }
  // Each wall's worst chord stands for the rest: one that is not resolved first, then the nearest to its limit.
  const byWall = new Map<string, { readonly link: PathLink; readonly weight: number }[]>();
  for (const c of checks.chords) {
    if (c.worst.net <= LEAST_N) continue;
    const h = held.get(`${checks.lateral?.id}/${c.chord}`), n = h && Number.isFinite(h.capacity) ? h.capacity : c.holdDown?.n ?? null;
    const status: CheckStatus = h ? h.status : c.status, ratio = n ? c.worst.net / n : null, l = byWall.get(c.wallId) ?? [];
    byWall.set(c.wallId, l);
    l.push({ weight: status === "over" ? 1e6 + (ratio ?? 0) : status === "unresolved" ? 1e3 : ratio ?? 0, link: { step: "hold_down", what: `hold-down: ${c.worst.kind === "wind" ? "overturning and roof uplift" : "seismic overturning"}`, on: c.chord, case: c.worst.name, demand: c.worst.net, capacity: n, ratio, status, by: h?.by ?? c.holdDown?.source ?? "no hold-down is stated at this level" } });
    if (status === "unresolved") unresolved.push(`Hold-down at ${c.chord}: nothing is stated or chosen for it at this level.`);
  }
  for (const l of byWall.values()) { const w = l.reduce((x, y) => (y.weight > x.weight ? y : x)); links.push({ ...w.link, on: l.length > 1 ? `${w.link.on}, worst of ${l.length}` : w.link.on }); }
  for (const f of checks.footings) {
    const w = f.items.filter((i) => i.ratio !== null).sort((a, b) => (b.ratio ?? 0) - (a.ratio ?? 0))[0], lb = w?.unit === "lb";
    links.push({ step: "footing", what: w ? w.label.toLowerCase() : "held down", on: f.label, case: w?.case ?? "", demand: lb ? w.demand * LB_N : null, capacity: lb && w.capacity ? w.capacity * LB_N : null, ratio: w?.ratio ?? null, status: f.status, by: w?.basis ?? "no weight or soil values are stated" });
    for (const i of f.items) if (i.why) unresolved.push(`${f.label}: ${i.label.toLowerCase()}: ${i.why}.`);
  }
  unresolved.push(...checks.open);
  const errors = [...read.findings, ...checks.findings].some((x) => x.severity === "error");
  if (errors) unresolved.unshift("The path itself has errors: see its findings.");
  return { links, unresolved: [...new Set(unresolved)], complete: !unresolved.length && links.every((l) => l.status === "ok" || l.status === "stated"), dependsOn: [...deps].filter((d) => d !== el.id && elements[d]).sort(), checks };
}
