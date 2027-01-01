// SPDX-License-Identifier: Apache-2.0
/**
 * Where run pieces stand against the level they are filed on. A level-scoped check takes a piece by its level, so one
 * built on L10 and filed on L06 is missed there. Nothing here changes a model: `set_run_level` does, when asked.
 */
import { recordsOfKinds } from "../store";
import type { ModelState } from "../types";
import type { Level } from "../types";
import { linksOf } from "./geometry";
import { floorAt, isBuildingStoryLevel, levelsByHeight } from "./levels-across";
import type { RunFitting, RunSegment } from "./types";

/** A story is taken to be at least this tall, so split levels close together don't read as wrong. */
const MIN_STORY_MM = 3000;
/** A piece this far past a floor is still in that floor's build-up. */
const BUILD_UP_MM = 300;

export interface RunLevelPlace {
  readonly piece: RunSegment | RunFitting;
  readonly assigned: Level;
  /** The building story its lowest point stands in. */
  readonly stands: Level;
  readonly bottomMm: number;
  readonly topMm: number;
  /** It is joined to pieces on the same level that do stand there: a run that may cross floors on purpose. */
  readonly crossLevel?: boolean;
}

const pieces = (model: ModelState) => recordsOfKinds(model.elements, ["run_segment", "run_fitting"]).filter((el): el is RunSegment | RunFitting => (el.kind === "run_segment" || el.kind === "run_fitting") && !("planned" in el && el.planned !== undefined));

/** Every run piece with its absolute height and the story that height is in. */
export function runLevelPlaces(model: ModelState): readonly RunLevelPlace[] {
  const levels = levelsByHeight(model);
  const stories = levels.filter(isBuildingStoryLevel);
  return pieces(model).flatMap((piece) => {
    const assigned = model.elements[piece.levelId];
    if (assigned?.kind !== "level") return [];
    const zs = piece.kind === "run_segment" ? [piece.start.z, piece.end.z] : [piece.position.z];
    const bottomMm = assigned.elevationMm + Math.min(...zs), topMm = assigned.elevationMm + Math.max(...zs);
    const stands = floorAt(stories, bottomMm);
    return stands ? [{ piece, assigned, stands, bottomMm, topMm }] : [];
  });
}

/** More up and down than across: a riser or a drop, which belongs to every floor it passes. */
const isSteep = (s: RunSegment): boolean => Math.abs(s.end.z - s.start.z) > Math.hypot(s.end.x - s.start.x, s.end.y - s.start.y);

/**
 * Pieces filed on a level they are clearly not on: wholly above the next floor, or wholly more than a story below their
 * own. Left alone: anything within its story or just outside it (overhead, under-slab), risers and drops, fittings that
 * join one, and pieces on a level that isn't a building story, where there is nothing to judge by.
 *
 * `crossLevel` marks those joined, through pieces filed on the same level, to one that does stand on it. `route_run`
 * draws a run that climbs that way on purpose, so the model alone can't say it is wrong.
 */
export function misfiledRunPieces(model: ModelState): readonly RunLevelPlace[] {
  const stories = levelsByHeight(model).filter(isBuildingStoryLevel);
  const places = runLevelPlaces(model);
  const off = ({ assigned, bottomMm, topMm }: RunLevelPlace): boolean => {
    const i = stories.findIndex((l) => l.id === assigned.id);
    if (i < 0) return false;
    const next = stories.find((l) => l.elevationMm > assigned.elevationMm), prev = i > 0 ? stories[i - 1] : undefined;
    const above = next !== undefined && bottomMm >= Math.max(next.elevationMm, assigned.elevationMm + MIN_STORY_MM) + BUILD_UP_MM;
    const below = prev !== undefined && topMm < Math.min(prev.elevationMm, assigned.elevationMm - MIN_STORY_MM) - BUILD_UP_MM;
    return above || below;
  };
  const byId = new Map(places.map((p) => [p.piece.id as string, p]));
  const joined = ({ piece }: RunLevelPlace): string[] => [
    ...linksOf(piece).map(([, l]) => l.elementId as string),
    ...(piece.kind === "run_segment" ? piece.branches : piece.host ? [piece.host.segmentId] : []),
  ];
  // Walk out from every piece that stands where it is filed.
  const anchored = new Set<string>(places.filter((p) => !off(p)).map((p) => p.piece.id));
  const queue = [...anchored];
  for (let at = 0; at < queue.length; at++) {
    const from = byId.get(queue[at] ?? "");
    for (const id of from ? joined(from) : []) {
      if (anchored.has(id) || byId.get(id)?.assigned.id !== from?.assigned.id) continue;
      anchored.add(id);
      queue.push(id);
    }
  }
  const wrong = places.filter((p) => off(p) && !(p.piece.kind === "run_segment" && isSteep(p.piece)));
  const flagged = new Set<string>(wrong.map((w) => w.piece.id));
  return wrong
    .filter(({ piece }) => piece.kind === "run_segment" || linksOf(piece).every(([, l]) => model.elements[l.elementId]?.kind !== "run_segment" || flagged.has(l.elementId)))
    .map((w) => (anchored.has(w.piece.id) ? { ...w, crossLevel: true } : w));
}
