// SPDX-License-Identifier: Apache-2.0
import { z } from "zod";
import { cfsEndSchema, cfsHoleSchema, cfsMemberSchema, checkCfsMember, shapeOf, type CfsCheck } from "./cfs-member";
import { CFS_E } from "./cfs-strength";
import { cfsGross } from "./cfs-section";

/**
 * One storey of a strap-braced wall: flat tension straps corner to corner, a
 * chord stud at each end and a hold-down under each chord.
 *
 * Two uses, kept apart. `seismic` follows AISI S400-15 E3 (with S1-16): the
 * strap yields first, and everything else must hold the strap's expected
 * strength or, if less, the load with overstrength. It is LRFD only, because
 * that comparison is written at strength level. `other` follows AISI S240-15
 * B5.3 for wind and for seismic systems with no special detailing.
 *
 * Only a tension strap counts, and only a wall no taller than 1.9 times its
 * length (2 for `other`): past that the chords also bend as a frame, and this
 * refuses instead of leaving that out.
 */

const n = z.number().finite();
const plus = n.positive();
const words = z.string().trim().min(3).max(200);

export const cfsStrapWallSchema = z.strictObject({
  basis: z.enum(["seismic", "other"]),
  method: z.enum(["ASD", "LRFD"]),
  heightFt: plus.max(40),
  /** Between the chord studs' centers. */
  lengthFt: plus.max(100),
  /** Required shear in this wall at this storey, for the method's combination. */
  shearLb: plus,
  combination: words,
  loadSource: words,
  strap: z.strictObject({
    widthIn: plus.max(24), thicknessIn: plus.max(0.25), fyKsi: plus.max(80), fuKsi: plus.max(100), faces: z.union([z.literal(1), z.literal(2)]),
    /** Expected over specified yield and tensile strength for this grade, from S400-15 Table A3.2-1. */
    ry: plus.min(1).max(3).optional(), rt: plus.min(1).max(3).optional(), source: words,
  }),
  /** How the strap's own end is shown to let it yield, S400-15 E3.4.1. */
  strapEnd: z.discriminatedUnion("kind", [
    z.strictObject({ kind: z.literal("welded"), availableLb: plus, source: words }),
    z.strictObject({ kind: z.literal("screwed"), netAreaIn2: plus, availableLb: plus, source: words }),
    z.strictObject({ kind: z.literal("tested"), source: words }),
  ]).optional(),
  chord: z.strictObject({
    designation: z.string().trim().min(6).max(20), dimensions: cfsMemberSchema.shape.dimensions, count: z.union([z.literal(1), z.literal(2)]), fyKsi: plus.max(80), fuKsi: plus.max(100), materialSource: words,
    /** Compression and least compression from gravity in the same combination, on the whole chord. */
    gravityLb: n.nonnegative(), leastGravityLb: n.nonnegative(), lyIn: plus, ltIn: plus, bracingSource: words, hole: cfsHoleSchema.optional(), end: cfsEndSchema.optional(),
  }),
  /** Available strength of the hold-down with its anchor, and how far it lets the chord lift at that load. */
  holdDown: z.strictObject({ availableLb: plus, stretchIn: n.nonnegative(), source: words }).optional(),
  /** Available strength of the track's shear anchorage along this wall. */
  shearAnchorage: z.strictObject({ availableLb: plus, source: words }).optional(),
  /** Seismic: the overstrength factor from the building code, if that lower load is to be used. */
  overstrength: z.strictObject({ factor: plus.min(1).max(4), source: words }).optional(),
  /** Drift under the stated shear times `amplify`, against the limit. */
  drift: z.strictObject({ amplify: plus.max(10), limitIn: plus, source: words }).optional(),
});
export type CfsStrapWallInput = z.input<typeof cfsStrapWallSchema>;

export interface CfsStrapWallResult {
  readonly checks: readonly CfsCheck[];
  readonly passes: boolean;
  readonly complete: boolean;
  /** Strap tension the rest of the wall is designed for, all faces, lb. */
  readonly designTensionLb: number;
  readonly chordCompressionLb: number;
  readonly upliftLb: number;
  readonly deflectionIn: number;
  /** What this wall still needs that is not worked out here. */
  readonly external: readonly string[];
}

export function checkCfsStrapWall(i: z.output<typeof cfsStrapWallSchema>): CfsStrapWallResult | { refused: string } {
  const seismic = i.basis === "seismic";
  if (seismic && i.method !== "LRFD") return { refused: "The seismic check compares strengths at strength level. State LRFD loads." };
  const ratio = i.heightFt / i.lengthFt;
  if (ratio > (seismic ? 1.9 : 2) + 1e-9) return { refused: `The wall is ${ratio.toFixed(2)} times as tall as it is long. Past ${seismic ? "1.9" : "2"} the chords bend as a frame (S400-15 E3.4.1, S240-15 B5.3), which this does not work out.` };
  if (i.strap.fuKsi < i.strap.fyKsi) return { refused: "The strap's Fu is less than its Fy." };
  if (seismic && (i.strap.ry === undefined || i.strap.rt === undefined)) return { refused: "State the strap's ry and rt from S400-15 Table A3.2-1 for its grade." };
  const section = shapeOf(i.chord);
  if (!section.ok) return { refused: section.reason };
  if (i.chord.leastGravityLb > i.chord.gravityLb) return { refused: "The least gravity load on the chord is more than the most." };

  const [h, w] = [i.heightFt * 12, i.lengthFt * 12];
  const diagonal = Math.hypot(h, w);
  const area = i.strap.widthIn * i.strap.thicknessIn * i.strap.faces;
  const yields = area * i.strap.fyKsi * 1000;
  const clause = seismic ? "S400-15 E3.3" : "S240-15 B5.3";
  const checks: CfsCheck[] = [];
  const check = (key: string, label: string, demand: number, capacity: number, unit: CfsCheck["unit"], at: string, how: string) =>
    checks.push({ key, label, status: demand <= capacity ? "ok" : "over", demand, capacity, unit, ratio: demand / capacity, clause: at, how });
  const open = (key: string, label: string, demand: number | null, at: string, how: string) => checks.push({ key, label, status: "not_checked", demand, capacity: null, unit: "lbf", ratio: null, clause: at, how });

  const nominalShear = (yields * w) / diagonal;
  // S400-15 E3.3 with E1.3's factors for the wall; plain yielding of a tension member (S100 D2) is the same pair.
  check("wall_shear", "Wall shear, straps yielding", i.shearLb, i.method === "ASD" ? nominalShear / 1.67 : nominalShear * 0.9, "lbf", clause, `${i.strap.faces} strap${i.strap.faces === 2 ? "s" : ""}, tension only`);

  const loadTension = (i.shearLb * diagonal) / w;
  const expected = yields * (i.strap.ry ?? 1);
  const T = !seismic ? loadTension : i.overstrength ? Math.min(expected, loadTension * i.overstrength.factor) : expected;
  const why = !seismic ? "from the stated shear" : T < expected ? `the load times ${i.overstrength?.factor ?? 1} (${i.overstrength?.source ?? ""})` : "the straps' expected yield strength";
  const at = seismic ? "S400-15 E3.4.2" : "S240-15 B5.3";

  if (!i.strapEnd) open("strap_end", "Strap connection", T, at, "State how the strap's ends are connected, and their strength.");
  else if (i.strapEnd.kind === "tested") {
    if (seismic) checks.push({ key: "strap_end", label: "Strap connection", status: "ok", demand: T, capacity: null, unit: "lbf", ratio: null, clause: "S400-15 E3.4.1", how: `shown by test: ${i.strapEnd.source}` });
    else open("strap_end", "Strap connection", T, at, "State the connection's strength.");
  } else {
    check("strap_end", "Strap connection", T, i.strapEnd.availableLb, "lbf", at, `as stated by ${i.strapEnd.source}`);
    if (i.strapEnd.kind === "screwed") {
      const an = i.strapEnd.netAreaIn2;
      if (an >= area) return { refused: "The strap's net area is not less than its gross area." };
      if (seismic) {
        const [ry, rt] = [i.strap.ry ?? 1, i.strap.rt ?? 1];
        check("strap_grade", "Strap's expected Fu over Fy", 1.2, (rt * i.strap.fuKsi) / (ry * i.strap.fyKsi), "1", "S400-15 E3.4.1", "at least 1.2, so the strap stretches before it breaks");
        check("strap_net", "Strap's net section against its yielding", ry * yields, rt * an * i.strap.fuKsi * 1000, "lbf", "S400-15 E3.4.1", "expected rupture stays over expected yield");
      } else check("strap_net", "Strap rupture at its holes", T, an * i.strap.fuKsi * 1000 * (i.method === "ASD" ? 1 / 2 : 0.75), "lbf", "D3", "net section");
    }
  }

  const lift = (T * h) / diagonal;
  const compression = lift + i.chord.gravityLb;
  const uplift = Math.max(0, lift - i.chord.leastGravityLb);
  const chord = checkCfsMember({
    designation: i.chord.designation, ...(i.chord.dimensions ? { dimensions: i.chord.dimensions } : {}), count: i.chord.count, fyKsi: i.chord.fyKsi, fuKsi: i.chord.fuKsi, materialSource: i.chord.materialSource, method: i.method, lengthFt: i.heightFt, lyIn: i.chord.lyIn, ltIn: i.chord.ltIn,
    bracingSource: i.chord.bracingSource, flangeBraced: false, axialLb: compression, uniformPlf: 0, combination: i.combination, loadSource: i.loadSource,
    // Straps on one face pull the chord half its depth off center.
    momentLbFt: i.strap.faces === 1 ? (lift * section.shape.depthIn) / 24 : 0, ...(i.chord.hole ? { hole: i.chord.hole } : {}), ...(i.chord.end ? { end: i.chord.end } : {}),
  });
  if ("refused" in chord) return { refused: `Chord: ${chord.refused}` };
  for (const c of chord.checks) checks.push({ ...c, key: `chord_${c.key}`, label: `Chord: ${c.label.toLowerCase()}` });

  if (uplift > 0) {
    if (i.holdDown) check("hold_down", "Hold-down and its anchor", uplift, i.holdDown.availableLb, "lbf", at, `as stated by ${i.holdDown.source}, for ${why}`);
    else open("hold_down", "Hold-down and its anchor", uplift, at, "State the hold-down's strength and stretch.");
  }
  const push = (T * w) / diagonal;
  if (i.shearAnchorage) check("shear_anchorage", "Track shear anchorage", push, i.shearAnchorage.availableLb, "lbf", at, `as stated by ${i.shearAnchorage.source}, for ${why}`);
  else open("shear_anchorage", "Track shear anchorage", push, at, "State the strength of the track's anchorage.");

  // Strap and chord stretching and the hold-down's, S400-15 commentary C-E3.4.1 with no frame action.
  const V = i.shearLb / 1000;
  const chordArea = cfsGross(section.shape).areaIn2 * i.chord.count;
  const stretch = i.holdDown ? i.holdDown.stretchIn * (h / w) : 0;
  const deflectionIn = (V * diagonal ** 3) / (CFS_E * area * w ** 2) + (2 * V * h ** 3) / (CFS_E * chordArea * w ** 2) + stretch;
  if (i.drift && (i.holdDown || uplift === 0)) check("drift", "Drift", deflectionIn * i.drift.amplify, i.drift.limitIn, "in", seismic ? "S400-15 E3.4.1 commentary" : "S240-15 B5.3", `strap, chord and hold-down, times ${i.drift.amplify}, against ${i.drift.source}`);
  else checks.push({ key: "drift", label: "Drift", status: "not_checked", demand: deflectionIn, capacity: null, unit: "in", ratio: null, clause: "-", how: "State the drift limit, its amplification and the hold-down's stretch." });

  const external = [
    "The diaphragm, the collectors and the top track that bring the load to this wall.",
    "The foundation under the hold-down and the track.",
    "Taut straps: loose ones let the wall move before it resists. Detail how they are tightened.",
    ...(seismic ? ["The system's R, Cd, overstrength factor, height limit and drift limit, from the building code.", "Fastening the strap to studs between its ends, kept clear of the length that yields."] : []),
    ...chord.external,
  ];
  const elsewhere = new Set(chord.checks.filter((c) => c.status === "not_checked" && i.chord.end?.kind === "connector").map((c) => `chord_${c.key}`));
  const complete = checks.every((c) => c.status === "ok" || c.status === "over" || elsewhere.has(c.key));
  return { checks, complete, passes: complete && checks.every((c) => c.status !== "over"), designTensionLb: T, chordCompressionLb: compression, upliftLb: uplift, deflectionIn, external };
}
