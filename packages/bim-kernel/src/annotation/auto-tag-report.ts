// SPDX-License-Identifier: Apache-2.0
import { elementName, isClassifiedElement, isCoreElement } from "../elements/feature";
import type { ModelState } from "../types";
import type { AutoTagPlan } from "./auto-tag";

/**
 * What an automatic tagging run did, in the same words for the editor, a
 * script and the tool server (#446). `tagged`: it placed some. `none_tagged`:
 * there was something to tag and all of it was left out. `all_tagged`: every
 * one already has a tag, or the plan's own key. `nothing_here`: the view shows
 * nothing of the kinds asked for.
 */
export type AutoTagOutcome = "tagged" | "none_tagged" | "all_tagged" | "nothing_here";

export interface AutoTagReport {
  readonly outcome: AutoTagOutcome;
  readonly tagged: number;
  readonly alreadyTagged: number;
  /** The members left out because they have no mark to print, named so a person can find them. */
  readonly missingMarks: readonly { readonly elementId: string; readonly name: string }[];
  /** Left out for any other reason that isn't a label already there: no clear spot, too short at this scale, one size tag per stretch. */
  readonly leftOut: number;
  /** All of it in one or two sentences, with what to do about a missing mark. */
  readonly text: string;
}

/** How many members a sentence names before it only counts the rest. */
const NAMED = 5;

export function autoTagReport(model: Pick<ModelState, "elements">, plan: AutoTagPlan): AutoTagReport {
  const name = (id: string): string => {
    const el = model.elements[id];
    // Beams of one size share a name, so an unmarked one goes by its id.
    if (el?.kind === "beam") return `Beam ${id}`;
    return isCoreElement(el) || isClassifiedElement(el) ? elementName(el) : id;
  };
  const missingMarks = plan.skipped.filter((s) => s.code === "no_mark").map(({ elementId }) => ({ elementId, name: name(elementId) }));
  const labeled = plan.skipped.filter((s) => s.code === "plan_key" || s.code === "same_piece").length;
  const other = plan.skipped.length - missingMarks.length - labeled;
  const tagged = plan.items.length;
  const outcome: AutoTagOutcome = tagged > 0 ? "tagged" : missingMarks.length + other > 0 ? "none_tagged" : plan.alreadyTagged + labeled > 0 ? "all_tagged" : "nothing_here";
  return { outcome, tagged, alreadyTagged: plan.alreadyTagged, missingMarks, leftOut: other, text: words(outcome, tagged, plan.alreadyTagged, missingMarks.map((m) => m.name), labeled, other) };
}

function words(outcome: AutoTagOutcome, tagged: number, already: number, unmarked: readonly string[], labeled: number, other: number): string {
  if (outcome === "nothing_here") return "Nothing in this view to tag.";
  if (outcome === "all_tagged") return already > 0 && labeled === 0 ? "Everything in this view is already tagged." : "Everything in this view already has a tag or a label of its own.";
  const said = [tagged > 0 ? `Tagged ${tagged}.` : "Nothing was tagged."];
  if (unmarked.length > 0) {
    const rest = unmarked.length - NAMED;
    said.push(`${unmarked.length} ${unmarked.length === 1 ? "member has" : "members have"} no mark to print: ${unmarked.slice(0, NAMED).join(", ")}${rest > 0 ? ` and ${rest} more` : ""}. Give ${unmarked.length === 1 ? "it" : "each"} a mark, or tag ${unmarked.length === 1 ? "it" : "them"} with a style that prints another field.`);
  }
  if (other > 0) said.push(`${other} left out: no clear spot, too short to label at this scale, or the same size as the piece beside it.`);
  if (labeled > 0) said.push(`${labeled} already ${labeled === 1 ? "has" : "have"} a label on the plan, or a tag on the same piece.`);
  if (already > 0) said.push(`${already} already tagged.`);
  return said.join(" ");
}
