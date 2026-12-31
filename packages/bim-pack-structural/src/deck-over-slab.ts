// SPDX-License-Identifier: Apache-2.0
import { areaConvexPieces, areaText, clipPolygonToConvex, elementsOfKind, inspectPlanRings, lengthText, levelOf, signedPolygonArea, slabTopAt, unitSystemOf, type BimElement, type ModelState, type Slab, type UnitSystem, type Vec2 } from "@permitzip/bim-kernel";
import { z } from "zod";
import { frameOf, type Frame } from "./frame";
import { liveLoadRate } from "./live-loads";
import { deckOf, isBareDeck } from "./slab-types";
import { carriesDeck } from "./tributary";

/**
 * A metal deck and a slab over one another in plan. They can be one slab on metal deck, two layers somebody meant to
 * model apart, or the same roof modeled twice, and a footprint can't say which. So this reads what the model does say:
 * whether the two take up the same space, whether both hand load to the same beams, and what somebody stated the pair is.
 * It changes nothing, and infers no assembly.
 */

/** What an engineer can state a metal deck and a slab to be. */
export const DECK_SLAB_KINDS = ["composite", "form", "separate"] as const;
export type DeckSlabKind = (typeof DECK_SLAB_KINDS)[number];
/** On the deck: each slab it goes with, by id. */
export const DECK_SLABS_KEY = "struct.deck_slabs";
export const DECK_SLABS_MAX_LENGTH = 2000;
const stored: z.ZodType<Readonly<Record<string, DeckSlabKind>>> = z.record(z.string().min(1), z.enum(DECK_SLAB_KINDS));

const valuesOf = (el: BimElement): Readonly<Record<string, unknown>> => ("values" in el ? el.values : undefined) ?? {};

/** The slabs a deck is stated to go with. `null` when what is stored can't be read, so it is never taken for nothing stated. */
export function statedDeckSlabs(deck: BimElement): Readonly<Record<string, DeckSlabKind>> | null {
  const text = valuesOf(deck)[DECK_SLABS_KEY];
  if (text === undefined || text === null || text === "") return {};
  if (typeof text !== "string") return null;
  try {
    const read = stored.safeParse(JSON.parse(text));
    return read.success ? read.data : null;
  } catch {
    return null;
  }
}

/** Two faces this close are one face, mm. */
const TOUCH_MM = 3;
/** Less shared plan than this is a drafting sliver, mm² (about 1 sq ft). */
const SLIVER_MM2 = 92_903;
/** A shared strip narrower than this is a deck's end bearing on a slab's edge, mm (1 ft). */
const LAP_MM = 304.8;
/** Further apart than this they are on different storeys, mm. */
const STOREY_MM = 2400;

/**
 * inside: they take up the same space.
 * in_depth: the slab's depth takes in the deck, undersides level: how a slab on metal deck is often modeled, and what a deck modeled twice can look like.
 * slab_on_deck, deck_on_slab: one lies on the other.
 * apart: over one another in plan with a gap between. A plan overlap only.
 */
export type DeckSlabRelation = "inside" | "in_depth" | "slab_on_deck" | "deck_on_slab" | "apart";

export interface DeckSlabPair {
  readonly deckId: string;
  readonly slabId: string;
  readonly relation: DeckSlabRelation;
  /** Plan area they share, mm², and its share of the deck. */
  readonly sharedMm2: number;
  readonly shareOfDeck: number;
  /** How far one is into the other at the most; 0 unless they share space. */
  readonly depthMm: number;
  /** The least gap between them; 0 unless they are apart. */
  readonly gapMm: number;
  readonly stated: DeckSlabKind | null;
  /** Beams that take the same kind of load from both, over what they share. Empty when the load path counts it once. */
  readonly loadedTwice: { readonly beamIds: readonly string[]; readonly live: boolean; readonly superimposedDead: boolean } | null;
  /** conflict: the model shows it is wrong. review: the model doesn't say. stated: somebody said what it is, and the model agrees. plan_only: a gap apart, counted once. */
  readonly status: "conflict" | "review" | "stated" | "plan_only";
  readonly why: string;
  /** What a person can change; empty when there is nothing to. */
  readonly fix: string;
  /** Middle of what they share. */
  readonly at: Vec2;
}

type Elements = Readonly<Record<string, BimElement>>;
type AreaSlab = NonNullable<ReturnType<typeof deckOf>>;
const isArea = (s: Slab): s is AreaSlab => s.placement?.kind === "area";

/** A deck with no concrete of its own: a metal deck, or a roof or floor deck the plan notes read as bare steel. */
function metalDeckOf(elements: Elements, el: BimElement): AreaSlab | null {
  const deck = deckOf(el);
  return deck && isBareDeck(elements, deck) ? deck : null;
}

interface Read {
  readonly el: AreaSlab;
  readonly pieces: readonly (readonly Vec2[])[];
  readonly area: number;
  readonly box: readonly [number, number, number, number];
  /** Top face at a plan point, model mm. */
  readonly top: (q: Vec2) => number;
}
function readOf(elements: Elements, el: AreaSlab): Read | null {
  const rings = inspectPlanRings(el);
  const level = levelOf(elements, el);
  if (!rings || rings.outline.length < 3 || !level) return null;
  const pieces = areaConvexPieces(rings.outline, rings.holes).map((p) => (signedPolygonArea(p) < 0 ? [...p].reverse() : p));
  const xs = rings.outline.map((p) => p.x), ys = rings.outline.map((p) => p.y);
  return {
    el, pieces, area: pieces.reduce((n, p) => n + Math.abs(signedPolygonArea(p)), 0),
    box: [xs.reduce((a, b) => Math.min(a, b), Infinity), ys.reduce((a, b) => Math.min(a, b), Infinity), xs.reduce((a, b) => Math.max(a, b), -Infinity), ys.reduce((a, b) => Math.max(a, b), -Infinity)],
    top: (q) => level.elevationMm + slabTopAt(el, q),
  };
}

interface Shared { readonly area: number; readonly points: readonly Vec2[]; readonly at: Vec2; readonly narrow: boolean }
function sharedOf(a: Read, b: Read): Shared | null {
  if (a.box[0] >= b.box[2] || b.box[0] >= a.box[2] || a.box[1] >= b.box[3] || b.box[1] >= a.box[3]) return null;
  const points: Vec2[] = [];
  let area = 0, x = 0, y = 0;
  for (const p of a.pieces) for (const q of b.pieces) {
    const ring = clipPolygonToConvex(p, q);
    const size = Math.abs(signedPolygonArea(ring));
    if (size <= 1) continue;
    area += size;
    x += (size * ring.reduce((n, v) => n + v.x, 0)) / ring.length;
    y += (size * ring.reduce((n, v) => n + v.y, 0)) / ring.length;
    points.push(...ring);
  }
  if (area < SLIVER_MM2) return null;
  // Its greatest reach from one corner, near enough to its length to tell a strip from a panel.
  const from = points[0] ?? { x: 0, y: 0 };
  const far = points.reduce((best, p) => (Math.hypot(p.x - from.x, p.y - from.y) > Math.hypot(best.x - from.x, best.y - from.y) ? p : best), from);
  const long = points.reduce((n, p) => Math.max(n, Math.hypot(p.x - far.x, p.y - far.y)), 0);
  return { area, points, at: { x: x / area, y: y / area }, narrow: area / long < LAP_MM };
}

/** How the two stand over what they share. Both faces are planes, so the corners hold the extremes. */
function stand(deck: Read, slab: Read, shared: Shared): { readonly relation: DeckSlabRelation; readonly depthMm: number; readonly gapMm: number } {
  const [d, s] = [deck.el.thickness, slab.el.thickness];
  const over = shared.points.map((q) => deck.top(q) - slab.top(q));
  const low = over.reduce((a, b) => Math.min(a, b), Infinity), high = over.reduce((a, b) => Math.max(a, b), -Infinity);
  // Depth of one in the other with the deck's top `t` above the slab's: it rises, holds at the thinner one's depth, and falls.
  const depth = (t: number): number => Math.min(t, 0) + Math.min(d - t, s);
  const most = Math.max(depth(low), depth(high), depth(Math.min(high, Math.max(low, 0))), depth(Math.min(high, Math.max(low, d - s))));
  if (most > TOUCH_MM) {
    const level = Math.max(Math.abs(low - d + s), Math.abs(high - d + s)) <= TOUCH_MM;
    return { relation: level && s > d + TOUCH_MM ? "in_depth" : "inside", depthMm: most, gapMm: 0 };
  }
  const least = Math.min(depth(low), depth(high));
  if (least >= -TOUCH_MM) return { relation: low > 0 ? "deck_on_slab" : "slab_on_deck", depthMm: 0, gapMm: 0 };
  return { relation: "apart", depthMm: 0, gapMm: Math.max(0, -most) };
}

/** Load the path takes from both: it reads each deck and each one-way slab on its own, so where two lie over the same beams it adds them. */
function loadedTwice(frame: Frame, deckId: string, slabId: string): DeckSlabPair["loadedTwice"] {
  const [a, b] = [frame.decks.find((x) => x.id === deckId), frame.decks.find((x) => x.id === slabId)];
  if (!a || !b || a.levelId !== b.levelId) return null;
  const live = !!a.useId && !!b.useId && !!liveLoadRate(a.useId) && !!liveLoadRate(b.useId);
  const superimposedDead = (a.superimposedDeadPsf ?? 0) > 0 && (b.superimposedDeadPsf ?? 0) > 0;
  if (!live && !superimposedDead) return null;
  const beamIds = (frame.beamsByLevel.get(a.levelId) ?? []).filter((w) => carriesDeck(a, w) && carriesDeck(b, w)).map((w) => w.id);
  return beamIds.length ? { beamIds, live, superimposedDead } : null;
}

/** The kinds of load counted twice, in words. */
export const loadWords = (t: NonNullable<DeckSlabPair["loadedTwice"]>): string => [t.live ? "live load" : null, t.superimposedDead ? "superimposed dead load" : null].filter((w) => w !== null).join(" and ");

const KIND_WORDS: Readonly<Record<DeckSlabKind, string>> = { composite: "a composite slab on metal deck", form: "a slab on metal form deck", separate: "separate layers" };
const nameOf = (el: BimElement): string => {
  const mark = valuesOf(el).mark;
  return typeof mark === "string" && mark.trim() ? `${mark.trim()} (${el.id})` : el.id;
};

function judge(p: { deck: AreaSlab; slab: AreaSlab; at: ReturnType<typeof stand>; shared: Shared; stated: DeckSlabKind | null; twice: DeckSlabPair["loadedTwice"] }, units: UnitSystem): Pick<DeckSlabPair, "status" | "why" | "fix"> {
  const { relation, depthMm, gapMm } = p.at;
  const [d, s, over] = [nameOf(p.deck), nameOf(p.slab), areaText(p.shared.area, units)];
  const STATE = "say what they are with structural.deckWithSlab";
  const together = relation === "in_depth" || relation === "slab_on_deck";
  if (relation === "inside") return {
    status: "conflict", why: `Metal deck ${d} is ${lengthText(depthMm, units)} into slab ${s} over ${over}. They take up the same space, and a takeoff counts both.${p.twice ? ` The load path adds their ${loadWords(p.twice)} twice.` : ""}`,
    fix: "Delete the one modeled twice. For a slab on this deck, put the slab's underside on the deck's top or level with its underside",
  };
  if (p.stated && p.stated !== "separate" && !together) return {
    status: "conflict", why: `Metal deck ${d} is stated to carry slab ${s} as ${KIND_WORDS[p.stated]}, but ${relation === "deck_on_slab" ? "it lies on top of the slab" : `they are ${lengthText(gapMm, units)} apart`}.`,
    fix: "Move one onto the other, or change what is stated with structural.deckWithSlab",
  };
  if (p.stated === "separate" && relation === "in_depth") return {
    status: "conflict", why: `Metal deck ${d} and slab ${s} are stated to be separate layers, but the slab's depth takes in the deck over ${over}.`,
    fix: "Set the slab's underside on the deck's top, or change what is stated with structural.deckWithSlab",
  };
  if (p.twice) {
    const what = loadWords(p.twice);
    return {
      status: "conflict", why: `Metal deck ${d} and slab ${s} both hand ${what} to ${p.twice.beamIds.length === 1 ? `beam ${p.twice.beamIds[0]}` : `${p.twice.beamIds.length} beams`} over the same ${over}, so the load path adds it twice.`,
      fix: `Keep the ${what} on one of them, or delete the one modeled twice`,
    };
  }
  if (p.stated) return { status: "stated", why: `Stated to be ${KIND_WORDS[p.stated]}, and placed that way.`, fix: "" };
  if (relation === "apart") return { status: "plan_only", why: `Metal deck ${d} and slab ${s} are over one another in plan and ${lengthText(gapMm, units)} apart.`, fix: "" };
  const lies = relation === "deck_on_slab" ? `Metal deck ${d} lies on slab ${s}` : relation === "slab_on_deck" ? `Slab ${s} lies on metal deck ${d}` : `Slab ${s}'s depth takes in metal deck ${d}`;
  return {
    status: "review", why: `${lies} over ${over}. The model doesn't say if they are one assembly, separate layers or one roof modeled twice.`,
    fix: relation === "deck_on_slab" ? `Delete the one modeled twice, or ${STATE}` : `If it is a slab on metal deck, ${STATE}; else delete the one modeled twice`,
  };
}

/** Every metal deck over or under a slab, or only the decks named. A pair more than a storey apart is left out. */
export function deckSlabPairs(model: ModelState, deckIds?: readonly string[]): readonly DeckSlabPair[] {
  const { elements } = model;
  const only = deckIds ? new Set(deckIds) : null;
  const all = elementsOfKind(elements, "slab").filter(isArea);
  const decks = all.filter((s) => (!only || only.has(s.id)) && metalDeckOf(elements, s));
  if (decks.length === 0) return [];
  const slabs = all.filter((s) => !metalDeckOf(elements, s)).flatMap((s) => readOf(elements, s) ?? []);
  const units = unitSystemOf(model);
  let frame: Frame | undefined;
  const out: DeckSlabPair[] = [];
  for (const el of decks) {
    const deck = readOf(elements, el);
    if (!deck) continue;
    const stated = statedDeckSlabs(el) ?? {};
    for (const slab of slabs) {
      const shared = sharedOf(deck, slab);
      if (!shared) continue;
      const at = stand(deck, slab, shared);
      const said = Object.hasOwn(stated, slab.el.id) ? (stated[slab.el.id] ?? null) : null;
      if (at.gapMm > STOREY_MM && !said) continue;
      // A deck's end bearing on a slab's edge is how a deck is carried.
      if (shared.narrow && at.relation !== "inside" && !said) continue;
      const twice = shared.narrow ? null : loadedTwice((frame ??= frameOf(model)), el.id, slab.el.id);
      out.push({
        deckId: el.id, slabId: slab.el.id, relation: at.relation, sharedMm2: shared.area, shareOfDeck: Math.min(1, shared.area / deck.area), depthMm: at.depthMm, gapMm: at.gapMm,
        stated: said, loadedTwice: twice, at: shared.at, ...judge({ deck: el, slab: slab.el, at, shared, stated: said, twice }, units),
      });
    }
  }
  return out.sort((a, b) => (a.deckId < b.deckId ? -1 : a.deckId > b.deckId ? 1 : a.slabId < b.slabId ? -1 : 1));
}

/** What a deck says about slabs that aren't over it, or can't be read; empty when it all holds. */
export function deckSlabStatementProblems(model: ModelState, deck: BimElement, pairs: readonly DeckSlabPair[]): readonly { readonly slabId: string | null; readonly why: string }[] {
  const stated = statedDeckSlabs(deck);
  if (stated === null) return [{ slabId: null, why: `What metal deck ${nameOf(deck)} says about its slabs can't be read. State it again with structural.deckWithSlab.` }];
  return Object.keys(stated).filter((id) => !pairs.some((p) => p.deckId === deck.id && p.slabId === id)).map((id) => {
    const slab = model.elements[id];
    return { slabId: slab ? id : null, why: slab ? `Metal deck ${nameOf(deck)} is stated to go with slab ${id}, which isn't over it.` : `Metal deck ${nameOf(deck)} is stated to go with slab ${id}, which isn't in the model.` };
  });
}
