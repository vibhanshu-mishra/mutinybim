// SPDX-License-Identifier: Apache-2.0
import { lineJoinsOf } from "../joins/solve";
import type { BimElement, Opening } from "../types";
import { openingRunsPastEnd, type HostReach } from "./rows";

/**
 * Where the body of an opening's host starts and stops along it, corners and all, when the opening may run past an end
 * (`openingRunsPastEnd`), else null. A joined host can stand past its line's end, or stop short of it. `elements` is a
 * saved revision, never a draft: the joins are kept by revision.
 */
export function pastEndReach(opening: Pick<Opening, "openingType" | "values">, hostId: string, elements: Readonly<Record<string, BimElement>>, lengthMm: number): HostReach | null {
  if (!openingRunsPastEnd(opening)) return null;
  const faces = lineJoinsOf(elements, hostId)?.faces;
  return faces ? { from: Math.min(faces.startLeft, faces.startRight), to: Math.max(faces.endLeft, faces.endRight) } : { from: 0, to: lengthMm };
}
