// SPDX-License-Identifier: Apache-2.0
import type { CfsDeckMember, CfsDeckRole, CfsDeckSupport } from "./cfs-deck-members";

/**
 * What the layout measures of each member that spans, next to what the checks
 * say of it. A distance here is where the framing was drawn, never a finding
 * that the member can cross it: `strength` alone says that, from stated loads.
 * No span is too long by itself, so nothing here names a limit.
 */

const IN = 25.4;
/** Steel past a support's middle that is the bearing itself, and not an overhang. */
const STUB = 100;
const SPANS: ReadonlySet<CfsDeckRole> = new Set(["joist", "tail_joist", "trimmer", "header", "girder", "rafter", "jack_rafter", "tail_rafter", "hip_rafter", "valley_rafter", "ridge_beam"]);

/** The places a member bears, from its start. Two walls that meet under a hip are one of them. */
export const bearingPlaces = (supports: readonly CfsDeckSupport[]): CfsDeckSupport[] => [...supports].sort((x, y) => x.atMm - y.atMm).reduce<CfsDeckSupport[]>((all, x) => {
  const last = all[all.length - 1];
  return last && x.atMm - last.atMm < IN ? [...all.slice(0, -1), { ...last, id: `${last.id} + ${x.id}` }] : [...all, x];
}, []);
export const pastBearing = (x: CfsDeckSupport, past: number): boolean => past > x.bearingMm / 2 + STUB;
/** Whether a member has two places far enough apart to span between. */
export const spansBetween = (places: readonly CfsDeckSupport[]): boolean => places.length > 1 && (places[places.length - 1]?.atMm ?? 0) - (places[0]?.atMm ?? 0) >= 1;
export const notCarried = (places: readonly CfsDeckSupport[]): string =>
  places.length ? `It bears only on ${[...new Set(places.map((x) => x.id))].join(", ")} and is not carried at both ends, so it has no span to check.` : "Nothing carries it at either end, so it has no span to check.";

export interface CfsDeckSpan {
  readonly role: CfsDeckRole;
  readonly designation: string;
  readonly plies: number;
  /** Members alike in length, spans, bearings and answer. */
  readonly members: readonly string[];
  /** Along the member, as every length here is. */
  readonly lengthMm: number;
  /** Between the middles of its bearings, in order. Empty where it is not carried at two places. */
  readonly spansMm: readonly number[];
  readonly overhangsMm: readonly [number, number];
  /** The most of it with nothing under it: a span, an overhang, or all of it. */
  readonly longestUnsupportedMm: number;
  readonly carried: "both_ends" | "one_place" | "nowhere";
  readonly bearings: readonly { readonly id: string; readonly atMm: number; readonly bearingMm: number; readonly end: CfsDeckSupport["end"] }[];
  /** no_loads: nothing was checked, however short. not_checked: loads are stated and a check could not be made. */
  readonly strength: "ok" | "over" | "not_checked" | "no_loads" | "not_shared";
  /** The check that governs, and the member it is for: the worst of the members checked together. */
  readonly governs: { readonly member: string; readonly check: string; readonly ratio: number } | null;
  readonly why: string;
}

interface Row { readonly members: readonly string[]; readonly governs: string; readonly status: "ok" | "over" | "not_checked"; readonly why: string; readonly checks: readonly { readonly label: string; readonly ratio: number | null }[] }
const r1 = (mm: number) => Math.round(mm * 10) / 10;

export function cfsDeckSpans(members: readonly CfsDeckMember[], rows: readonly Row[], stated: "loads" | "none" | "not_shared"): CfsDeckSpan[] {
  const beams = new Map<string, CfsDeckMember[]>();
  for (const m of members) if (SPANS.has(m.role)) beams.set(m.beam, [...(beams.get(m.beam) ?? []), m]);
  const rowOf = new Map(rows.flatMap((r) => r.members.map((key) => [key, r] as const)));
  const groups = new Map<string, CfsDeckSpan>();
  for (const plies of beams.values()) {
    const m = plies[0];
    if (!m) continue;
    const plan = Math.hypot(m.b.x - m.a.x, m.b.y - m.a.y);
    const k = Math.hypot(1, m.slope);
    const places = bearingPlaces(m.supports);
    const [first, last] = [places[0], places[places.length - 1]];
    const both = spansBetween(places);
    const spansMm = both ? places.slice(1).map((x, i) => r1((x.atMm - (places[i]?.atMm ?? 0)) * k)) : [];
    const free: [number, number] = first && last ? [first.atMm, plan - last.atMm] : [plan, 0];
    const overhangsMm: [number, number] = both && first && last ? [pastBearing(first, free[0]) ? r1(free[0] * k) : 0, pastBearing(last, free[1]) ? r1(free[1] * k) : 0] : [0, 0];
    const row = rowOf.get(m.key);
    const worst = row ? [...row.checks].sort((a, b) => (b.ratio ?? -1) - (a.ratio ?? -1))[0] : undefined;
    const one: CfsDeckSpan = {
      role: m.role, designation: m.designation, plies: plies.length, members: plies.map((p) => p.key), lengthMm: r1(m.lengthMm), spansMm, overhangsMm,
      longestUnsupportedMm: both ? Math.max(...spansMm, ...overhangsMm) : r1(Math.max(...free) * k),
      carried: both ? "both_ends" : places.length ? "one_place" : "nowhere",
      bearings: places.map((x) => ({ id: x.id, atMm: r1(x.atMm * k), bearingMm: x.bearingMm, end: x.end })),
      strength: stated === "not_shared" ? "not_shared" : stated === "none" ? "no_loads" : (row?.status ?? "not_checked"),
      governs: stated === "loads" && row && worst?.ratio != null ? { member: row.governs, check: worst.label, ratio: worst.ratio } : null,
      why: stated === "not_shared" ? "Not shared in this copy" : stated === "none" ? (both ? "No loads are stated, so no check ran" : `No loads are stated, so no check ran. ${notCarried(places)}`) : (row?.why ?? "No check covers it"),
    };
    // Bearings are compared to the millimetre: a skewed edge makes each its own.
    const same = JSON.stringify([one.role, one.designation, one.plies, Math.round(one.lengthMm), spansMm.map(Math.round), overhangsMm.map(Math.round), one.bearings.map((x) => [x.id, x.end, Math.round(x.bearingMm)]), one.strength, one.governs?.member, one.why]);
    const had = groups.get(same);
    groups.set(same, had ? { ...had, members: [...had.members, ...one.members] } : one);
  }
  return [...groups.values()].sort((a, b) => b.longestUnsupportedMm - a.longestUnsupportedMm);
}

/** "J1, J2, J3 and 5 more": the lines members stand on, without their supports. */
export function spanMembers(x: Pick<CfsDeckSpan, "members">, most = 3): string {
  const names = [...new Set(x.members.map((key) => key.split(":")[0] ?? key))];
  return names.length > most + 1 ? `${names.slice(0, most).join(", ")} and ${names.length - most} more` : names.join(", ");
}
