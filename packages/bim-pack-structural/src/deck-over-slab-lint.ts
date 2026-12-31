// SPDX-License-Identifier: Apache-2.0
import type { BimElement, ModelState } from "@permitzip/bim-kernel";
import type { RuleContext, RuleDef } from "@permitzip/bim-pack/runtime";
import { deckSlabPairs, deckSlabStatementProblems, type DeckSlabPair } from "./deck-over-slab";
import { deckOf } from "./slab-types";

export const DECK_IN_SLAB_RULE_ID = "struct.deck_in_slab";
export const DECK_SLAB_REVIEW_RULE_ID = "struct.deck_slab_review";
const FT = 304.8;

/** As many whole sentences as a finding's line holds. */
function line(why: string): string {
  let text = why;
  for (let end = text.lastIndexOf(". "); text.length > 160 && end > 0; end = text.lastIndexOf(". ")) text = text.slice(0, end + 1);
  return text.slice(0, 160);
}

/** One read of the model for both rules. */
const pairsIn = (ctx: RuleContext): ReadonlyMap<string, readonly DeckSlabPair[]> => ctx.once("struct.deck_over_slab", () => {
  const by = new Map<string, DeckSlabPair[]>();
  for (const p of deckSlabPairs(ctx.model)) by.set(p.deckId, [...(by.get(p.deckId) ?? []), p]);
  return by;
});

function readIssue(rule: string): NonNullable<RuleDef["partialReadIssue"]> {
  return (_model: ModelState, subject: BimElement, scope) => {
    if (!deckOf(subject)) return null;
    const missing = (["level", "slab", "beam"] as const).filter((k) => !scope.holdsAll(k));
    return missing.length ? `To run ${rule}, include ${missing.join(", ")} in reads.kinds or set reads.all to true.` : null;
  };
}

const report = (ctx: RuleContext, deck: BimElement, rule: string, severity: "warning" | "info", p: DeckSlabPair): void => {
  ctx.emit({
    rule, severity, elementIds: [p.deckId, p.slabId], at: { level: ctx.levelNameOf(deck), x_ft: p.at.x / FT, y_ft: p.at.y / FT, z_ft: (ctx.body(p.deckId)?.box.max.z ?? 0) / FT },
    message: line(p.why), fix: { tool: "bim_run_script", hint: p.fix },
  });
};
const shared = { scope: "element", kinds: ["slab"], reads: ["slab", "beam", "level", "element_type"], coordinationGroup: "structure" } as const;

/** What the model shows is wrong: one space taken twice, one load counted twice, or a statement the placement contradicts. */
export const deckInSlabRule = (pack: string): RuleDef => ({
  ...shared, id: DECK_IN_SLAB_RULE_ID, hardClash: true, version: 1, pack, severity: "warning",
  title: "A metal deck and a slab in the same space, handing the same load to the same beams, or not placed as they are stated to be",
  limits: "Decks and slabs drawn as areas. Roofs of their own kind aren't read. It infers no composite action and checks no strength.",
  partialReadIssue: readIssue(DECK_IN_SLAB_RULE_ID),
  // It says more about the pair than the shared-footprint check can, and stays quiet about a slab on metal deck.
  settles: (ctx, a, b) => [a, b].some((x) => pairsIn(ctx).get(x.id)?.some((p) => p.slabId === a.id || p.slabId === b.id) === true),
  run(ctx, el) {
    const deck = deckOf(el);
    if (!deck) return;
    const pairs = pairsIn(ctx).get(deck.id) ?? [];
    for (const p of pairs) if (p.status === "conflict") report(ctx, deck, DECK_IN_SLAB_RULE_ID, "warning", p);
    for (const { slabId, why } of deckSlabStatementProblems(ctx.model, deck, pairs)) ctx.emit({
      rule: DECK_IN_SLAB_RULE_ID, severity: "warning", subject: `stated:${slabId ?? why}`, elementIds: [deck.id, ...(slabId ? [slabId] : [])],
      at: { level: ctx.levelNameOf(deck), x_ft: (deck.outline[0]?.x ?? 0) / FT, y_ft: (deck.outline[0]?.y ?? 0) / FT, z_ft: 0 },
      message: line(why), fix: { tool: "bim_run_script", hint: "State it again with structural.deckWithSlab, or clear it with as: null" },
    });
  },
});

/** What the model leaves open: the two touch, and nobody has said what they are. */
export const deckSlabReviewRule = (pack: string): RuleDef => ({
  ...shared, id: DECK_SLAB_REVIEW_RULE_ID, version: 1, pack, severity: "info", softens: DECK_IN_SLAB_RULE_ID,
  title: "A metal deck and a slab that touch, with nothing said about whether they are one assembly, two layers or one roof modeled twice",
  limits: "State the pair with structural.deckWithSlab. A shared strip under 1 ft wide is read as the deck bearing on the slab's edge.",
  partialReadIssue: readIssue(DECK_SLAB_REVIEW_RULE_ID),
  run(ctx, el) {
    const deck = deckOf(el);
    if (deck) for (const p of pairsIn(ctx).get(deck.id) ?? []) if (p.status === "review") report(ctx, deck, DECK_SLAB_REVIEW_RULE_ID, "info", p);
  },
});
