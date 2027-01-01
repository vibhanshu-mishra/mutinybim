// SPDX-License-Identifier: Apache-2.0
/**
 * Wood and cold-formed steel floor and roof framing as places a hanger rod can
 * be hung under, where only bare deck is above (#601). Geometry only: nothing
 * here says a member, a fastener or an anchor can carry the load.
 *
 * Read from a set that is complete. A set saved as parts counts only while the
 * saved parts still match it, and only for members whose part is in the model.
 */
import { elementsOfKind, registerHangingFraming, type BimElement, type HangingMember, type ModelState, type Vec2 } from "@permitzip/bim-kernel";
import { cfsDeckOf } from "./cfs/cfs-deck-from-model";
import { roofFramingOf } from "./wood-roof/roof-framing-from-model";
import { planeZ } from "./wood-roof/roof-framing-members";

interface Line {
  readonly id: string;
  readonly a: Vec2;
  readonly b: Vec2;
  readonly widthMm: number;
  readonly dropMm: number;
  /** World z of the top at a plan point. */
  readonly topAt: (p: Vec2) => number;
}

const planeAt = (top: Parameters<typeof planeZ>[0]) => (p: Vec2) => planeZ(top, p);

function setLines(model: ModelState, el: BimElement): readonly (Line & { readonly hostId: string })[] {
  const wood = roofFramingOf(model.elements, el);
  if (wood) return wood.complete && !wood.stale ? wood.members.filter((m) => m.role !== "post" && (!wood.saved || model.elements[m.id])).map((m) => ({ ...m, hostId: wood.roofId ?? el.id, topAt: planeAt(m.top) })) : [];
  const steel = cfsDeckOf(model.elements, el);
  if (steel) return steel.complete && !steel.stale ? steel.members.filter((m) => !steel.saved || model.elements[m.id]).map((m) => ({ ...m, hostId: steel.hostId ?? el.id, topAt: planeAt(m.top) })) : [];
  return [];
}

export function hangingFramingMembers(model: ModelState): readonly HangingMember[] {
  return elementsOfKind(model.elements, "component").flatMap((el) => setLines(model, el).map((m) => ({
    setId: el.id, hostId: m.hostId, memberId: m.id, from: m.a, to: m.b, widthMm: m.widthMm, dropMm: m.dropMm, topFromMm: m.topAt(m.a), topToMm: m.topAt(m.b),
  })));
}

registerHangingFraming(hangingFramingMembers);
