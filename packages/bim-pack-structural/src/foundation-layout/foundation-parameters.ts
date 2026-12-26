// SPDX-License-Identifier: Apache-2.0
import type { PackParameterSet } from "@permitzip/bim-pack/runtime";
import { FOUNDATION_FOR_KEY, FOUNDATION_PART_KEY, FOUNDATION_WITH_KEY } from "./footing-links";

/** The other columns of a combined pad, `{ ids }`. */
export const FOUNDATION_ALSO_KEY = "struct.foundation_for_also";
/** What the strength check that laid it found, and what it was found from. */
export const FOUNDATION_CHECK_KEY = "struct.foundation_check";
export const FOUNDATION_SOIL_KEY = "struct.foundation_soil_psf";
export const FOUNDATION_GOVERNS_KEY = "struct.foundation_governs";
export const foundationParameters = (): PackParameterSet["parameters"] => [
  foundationForParameter(),
  { key: FOUNDATION_ALSO_KEY, copyReference: { idsIn: "ids" }, label: "Also under", classes: ["struct.footing"], valueType: "text", maxLength: 2000, group: "Structural", description: "The other columns a combined pad was laid out under, as { ids }. Set by structural.layFoundation." },
  { key: FOUNDATION_WITH_KEY, copyReference: { idsIn: "ids" }, label: "Meets", classes: ["struct.footing"], valueType: "text", maxLength: 2000, group: "Structural", description: "The footings this one's end was cut to where they meet at an angle, on a curve or at a step, as { ids }. Lay the foundation again when one of them changes. Set by structural.layFoundation." },
  { key: FOUNDATION_PART_KEY, label: "Step part", classes: ["struct.footing"], valueType: "choice", choices: ["leg", "infill"], group: "Structural", description: "On the concrete that makes a step between two strips: the leg under the higher strip's end, or the piece over the lower strip's edge." },
  { key: FOUNDATION_CHECK_KEY, label: "Footing check", classes: ["struct.footing"], valueType: "text", maxLength: 1000, group: "Structural", description: "What the check that laid this footing found and a digest of what it was found from, as compact JSON. struct.foundation_check_stale reports it when the footing, its wall or column, or the gravity loads have changed since. Not a review." },
  { key: FOUNDATION_SOIL_KEY, label: "Greatest soil pressure", classes: ["struct.footing"], valueType: "quantity", kind: "area_load", unit: "psf", group: "Structural", description: "Greatest service soil pressure found when the footing was laid, footing and soil over it included." },
  { key: FOUNDATION_GOVERNS_KEY, label: "Governing check", classes: ["struct.footing"], valueType: "text", maxLength: 300, group: "Structural", description: "The footing check with the least room when it was laid, with its load combination and demand over capacity." },
];
const foundationForParameter = (): PackParameterSet["parameters"][number] => ({
  key: FOUNDATION_FOR_KEY, copyReference: "elementId", label: "Laid out under", classes: ["struct.footing", "struct.pedestal"], valueType: "text", maxLength: 200, group: "Structural",
  description: "The wall or column this footing or pedestal was laid out under, by id. A check reports it when that element is gone or has moved off the footing.",
});
