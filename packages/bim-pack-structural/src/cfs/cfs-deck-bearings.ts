// SPDX-License-Identifier: Apache-2.0
import { elevationText, fineLengthText, lengthText, type UnitSystem } from "@permitzip/bim-kernel";
import type { FramingFinding, SupportHeight } from "../wood-framing/wall-framing-members";

/**
 * Each wall or beam a steel floor or roof lists, and whether the framing lands
 * on it. A support that is off the height the steel needs carries nothing:
 * nothing here counts a shim, a ledger or a notch, so the gap is reported with
 * its size and the layout stays incomplete until the model closes it.
 */
export interface CfsDeckBearing {
  readonly id: string;
  /**
   * carries: members bear on it. unused: nothing is wrong with its height, and no member lands on it. too_high, too_low: its top is
   * off the height the steel needs. not_level: its top slopes, steps or is rolled. unreadable: missing, or of a kind or
   * section that can't be read.
   */
  readonly state: "carries" | "unused" | "too_high" | "too_low" | "not_level" | "unreadable";
  /** Members that bear on it or hang from it. */
  readonly members: number;
  /** How they are held there: on its top ("seat"), or off the side of a flush beam ("hung", in connections that count only against a stated strength). Null where it carries nothing. */
  readonly by: "seat" | "hung" | null;
  /** Members laid out into or through a wall whose top is above theirs. None of them bears on it. */
  readonly through: number;
  /** Its top, and where the steel needs it, as elevations. Null where there is no one height to give. */
  readonly topMm: number | null;
  readonly neededMm: number | null;
  /** Its top less the height needed: above is positive. */
  readonly offsetMm: number | null;
  /** The most the two may differ and still count as bearing. */
  readonly toleranceMm: number;
  /** The height is the one needed here: the joists, a girder by its id, or the rafters, at the one measured. */
  readonly at: string;
  /** Empty where it carries. */
  readonly why: string;
  /** What would settle it. Empty where it carries. */
  readonly change: string;
}

const r2 = (mm: number) => Math.round(mm * 100) / 100 + 0;
const flat = (h: SupportHeight, toleranceMm: number): boolean => h.highMm - h.lowMm <= toleranceMm;

/** A support that carries nothing, from what its layout reported of it. */
export function missedBearing(id: string, why: string, height: SupportHeight | undefined, at: string, toleranceMm: number, units: UnitSystem | undefined, tall?: { readonly through: number; readonly flushMm: number }): CfsDeckBearing {
  const noun = at === "joists" ? "the joists" : at;
  const none = { id, members: 0, by: null, through: 0, toleranceMm, at, topMm: null, neededMm: height ? r2(height.neededMm) : null, offsetMm: null };
  const z = (mm: number) => elevationText(mm, units);
  if (!height) return { ...none, state: "not_level", why, change: "List a support with a level top, or frame this bearing by hand." };
  if (!flat(height, toleranceMm)) return {
    ...none, state: "not_level", why: `${why}, from ${z(height.lowMm)} to ${z(height.highMm)}, and none of it is level where ${noun} need ${z(height.neededMm)}`,
    change: `Give it a level length at ${z(height.neededMm)}, or list another support at that height.`,
  };
  const off = height.highMm - height.neededMm;
  // Just past the limit, both would round to the same sixteenth.
  const close = Math.abs(off) < 1.25 * toleranceMm ? ` It is off by ${fineLengthText(Math.abs(off), units)}, and ${fineLengthText(toleranceMm, units)} is the most that counts as bearing.` : "";
  // A wall that goes on up past the joists, as a concrete core does. Crossing them isn't bearing: what holds them at its face has to be modeled.
  if (tall && height.highMm > tall.flushMm) return {
    ...none, state: "too_high", topMm: r2(height.highMm), offsetMm: r2(off), through: tall.through,
    why: `${why}. Its top is at ${z(height.highMm)}, and ${noun} need ${z(height.neededMm)}.${close}${tall.through ? ` ${tall.through} framing member${tall.through === 1 ? " runs" : "s run"} into it as laid out, which is not bearing.` : ""}`,
    change: `Where the wall goes on up, model what holds ${noun} at its face and list that in its place: a ledger or seat as a beam with its top at ${z(height.neededMm)}, or a flush beam with its top at ${z(tall.flushMm)} that they hang on. Or step the wall's top down to ${z(height.neededMm)} where they land, or bring it all down. A shim, a pocket or an anchor that is not modeled is not counted.`,
  };
  return {
    ...none, state: off > 0 ? "too_high" : "too_low", topMm: r2(height.highMm), offsetMm: r2(off),
    why: `${why}. Its top is at ${z(height.highMm)}, and ${noun} need ${z(height.neededMm)}.${close}`,
    change: `Bring its top to ${z(height.neededMm)}, change the depth or height of the steel to suit it, or list a support that is there. A shim, a ledger or a notch is not counted.`,
  };
}

export function landedBearing(id: string, members: number, height: SupportHeight | undefined, at: string, toleranceMm: number, hung = false): CfsDeckBearing {
  const known = height && flat(height, toleranceMm) ? height : undefined;
  return {
    id, members, state: members ? "carries" : "unused", by: members ? (hung ? "hung" : "seat") : null, through: 0, topMm: known ? r2(known.highMm) : null, neededMm: known ? r2(known.neededMm) : null, offsetMm: known ? r2(known.highMm - known.neededMm) : null, toleranceMm, at,
    why: members ? "" : `no member laid out here lands on ${id}`,
    change: members ? "" : "Move it under the framing, or take it off the list of supports.",
  };
}

export const unreadBearing = (id: string, why: string, at: string, toleranceMm: number): CfsDeckBearing =>
  ({ id, members: 0, by: null, through: 0, state: "unreadable", topMm: null, neededMm: null, offsetMm: null, toleranceMm, at, why, change: "List a wall or a beam of a stated size that is in the model." });

/** The finding for a support that carries nothing. `short` is the first words of its `why`. */
export function bearingFinding(b: CfsDeckBearing, short: string, says: string): FramingFinding {
  const more = b.why.slice(short.length);
  return { code: "support-not-bearing", severity: "warning", subject: b.id, message: `${short}: ${says}.${more.startsWith(". ") ? more.slice(1) : ""}`, change: b.change };
}

/** What a schedule or a list of open items says of the supports that carry nothing. */
export const openBearings = (all: readonly CfsDeckBearing[]): string[] => all.filter((b) => b.state !== "carries").map((b) => `${b.why.replace(/\.$/, "")}. ${b.change}`);

/** The offset alone, for a table: 0'-1" too high. */
export const bearingGap = (b: CfsDeckBearing, units: UnitSystem | undefined): string =>
  b.offsetMm === null || b.topMm === null || b.neededMm === null ? b.why : `${lengthText(Math.abs(b.offsetMm), units)} ${b.offsetMm > 0 ? "too high" : "too low"}: top at ${elevationText(b.topMm, units)}, needed at ${elevationText(b.neededMm, units)}`;
