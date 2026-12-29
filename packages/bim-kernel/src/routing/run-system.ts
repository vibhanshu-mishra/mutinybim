// SPDX-License-Identifier: Apache-2.0
import { z } from "zod";
import { finish, refuse, type AuthoredWrite, type ExecuteResult } from "../command-core";
import { ELEMENT_ID_MAX_LENGTH } from "../ids";
import { TrackedReader, requireKind } from "../model";
import { draftElements, elementsOfKind } from "../store";
import { asElementId, type BimElement, type ElementId, type ModelState } from "../types";
import { runNeighbours, runNodeElementId } from "./derive";
import { linksOf } from "./geometry";
import { isGravity } from "./pipe/design";
import { isPitchedOrLevel, isPumpedSegment, nominalInOf, slopeMeets, slopeInPerFt } from "./pipe/gravity";
import { leastSlopeFor } from "./pipe/run-checks";
import { systemRules } from "./rules";
import type { MepSystem, RunFitting, RunSegment } from "./types";
import { runLabel } from "./validate";

/**
 * set_run_system: put existing runs on another system of the same kind, so a
 * branch drawn on its own system can join a trunk. The pieces keep their ids,
 * place, size, slope, fittings, level and connections.
 *
 * Joined pieces share one system, so a joined run goes over whole. Naming part
 * of one is refused with what else is joined, unless `connected` says to take
 * all of it: a change of system never spreads further than was asked for.
 *
 * Only between systems that carry the same thing (`systemKind`) through the
 * same domain. The new system's own rules apply from then on, so a drain too
 * flat for its slope table, or a heading its pipe doesn't take, is refused.
 */

const idSchema = z.string().min(1).max(ELEMENT_ID_MAX_LENGTH);

export const setRunSystemSchema = z
  .object({
    type: z.literal("set_run_system"),
    /** Run segments and fittings on one or more systems. */
    ids: z.array(idSchema).min(1).max(500),
    /** The system they go to, already in the model. */
    systemId: idSchema,
    /** Also take everything joined to them on the system they are on now. */
    connected: z.boolean().optional(),
  })
  .strict();
export type SetRunSystem = z.infer<typeof setRunSystemSchema>;

type Piece = RunSegment | RunFitting;
type Elements = Readonly<Record<string, BimElement>>;
const isPiece = (el: BimElement | undefined): el is Piece => el?.kind === "run_segment" || el?.kind === "run_fitting";

/** Every run piece joined to these on the same system: through fittings, branches and inline valves, not through equipment. */
export function collectJoinedRun(elements: Elements, ids: readonly string[]): ElementId[] {
  const seen = new Set<string>(ids.filter((id) => isPiece(elements[id])));
  const queue = [...seen];
  for (let at = queue.pop(); at !== undefined; at = queue.pop()) {
    for (const next of runNeighbours(elements, at)) {
      if (seen.has(next)) continue;
      seen.add(next);
      queue.push(next);
    }
  }
  return [...seen].map(runNodeElementId).filter((id) => isPiece(elements[id])).map(asElementId);
}

const carries = (kind: MepSystem["systemKind"]) => systemRules(kind).label.toLowerCase();

export function setRunSystem(model: ModelState, command: SetRunSystem): ExecuteResult {
  const reader = new TrackedReader(model);
  const target = requireKind(reader.get(asElementId(command.systemId)), "mep_system");
  for (const raw of command.ids) {
    const el = reader.get(asElementId(raw));
    if (!isPiece(el)) refuse("wrong_kind", `${raw} isn't a run piece. Equipment joins a system through the runs on its connectors`, [el.id]);
  }
  const named = new Set<string>(command.ids);
  const joined = collectJoinedRun(model.elements, command.ids);
  const left = joined.filter((id) => !named.has(id));
  const [next] = left;
  if (next !== undefined && command.connected !== true) {
    const first = reader.get(next);
    refuse(
      "anchored_would_move",
      `${isPiece(first) ? runLabel(model.elements, first) : next} (${next})${left.length > 1 ? ` and ${left.length - 1} more` : ""} ${left.length > 1 ? "are" : "is"} joined to what you named and would stay on the old system. Joined pieces share one system: ask for connected to take the whole run, name ${left.length > 1 ? "them" : "it"} too, or disconnect the part that should stay`,
      left.slice(0, 20),
    );
  }

  const working = draftElements(model.elements);
  const touched: ElementId[] = [];
  const authored: AuthoredWrite[] = [];
  const from = new Map<ElementId, MepSystem>();
  for (const id of joined) {
    const el = reader.get(id);
    if (!isPiece(el) || el.systemId === target.id) continue;
    const own = requireKind(reader.get(el.systemId), "mep_system");
    const name = `${runLabel(model.elements, el)} (${el.id})`;
    if (el.domain !== target.domain || own.systemKind !== target.systemKind) {
      refuse("profile_incompatible", `${name} is on ${own.name}, which carries ${carries(own.systemKind)}. ${target.name} carries ${carries(target.systemKind)}, so it can't take this run. Pick a system that carries the same thing`, [el.id, own.id, target.id]);
    }
    if (el.kind === "run_segment" && isGravity(target.systemKind) && !isPumpedSegment(el) && isPitchedOrLevel(el) && el.start.z !== el.end.z) {
      const size = nominalInOf(el.size);
      const need = leastSlopeFor(model.elements, target, size);
      if (!slopeMeets(el, need) && slopeMeets(el, leastSlopeFor(model.elements, own, size))) {
        refuse("invalid_value", `${name} falls ${Math.round(slopeInPerFt(el) * 1000) / 1000} in. per ft. ${target.name} needs at least ${need} in. per ft at this size. Regrade it first, then change its system`, [el.id, target.id]);
      }
    }
    from.set(own.id, own);
    // The two ends of a joint are read together: a joint made while this was being decided would cross systems.
    for (const [, link] of linksOf(el)) reader.find(link.elementId);
    working[el.id] = { ...el, systemId: target.id };
    touched.push(el.id);
    authored.push({ elementId: el.id, field: "systemId", value: target.id });
  }
  if (touched.length === 0) refuse("invalid_value", `Every piece named is already on ${target.name}`, [target.id]);

  // A system remembers a piece to start reading from. One that went over is replaced by one that stayed.
  const moved = new Set<string>(touched);
  const emptied: string[] = [];
  for (const own of from.values()) {
    const stays = elementsOfKind(model.elements, "run_segment").find((s) => s.systemId === own.id && !moved.has(s.id));
    if (!stays) emptied.push(own.name);
    if (own.entryId === undefined || !moved.has(own.entryId)) continue;
    const { entryId: _gone, ...rest } = own;
    working[own.id] = stays ? { ...rest, entryId: stays.id } : rest;
    touched.push(own.id);
  }
  if (target.entryId === undefined || !model.elements[target.entryId]) {
    const first = joined.find((id) => model.elements[id]?.kind === "run_segment" && moved.has(id));
    if (first) {
      working[target.id] = { ...target, entryId: first };
      touched.push(target.id);
    }
  }
  const names = [...from.values()].map((s) => s.name).join(" and ");
  return finish(reader, working, touched, authored, () => authored.map((a) => ({ kind: "field_equals" as const, elementId: a.elementId, field: a.field, value: a.value })), {
    summary: [
      `Moved ${authored.length} run piece${authored.length === 1 ? "" : "s"} from ${names} to ${target.name}`,
      ...emptied.map((n) => `${n} has no run left on it`),
    ],
  });
}
