/** @jest-environment node */
import { installFirstPartyAddOns } from "@permitzip/bim-first-party";
import { withModelStatePacks } from "@permitzip/bim-kernel/packs";
import { DEFAULT_LINT_CONFIG, LintEngine } from "@permitzip/bim-lint";
import { DECK_IN_SLAB_RULE_ID, DECK_SLAB_REVIEW_RULE_ID, deckSlabPairs } from "@permitzip/bim-pack-structural";
import { createShowcaseDemoModel } from "../src/seed/showcase";
import { DECK_OVER_SLAB_SHEET } from "../src/seed/showcase-deck-over-slab";

installFirstPartyAddOns();

it("shows one roof modeled twice, a slab on metal deck and a slab apart on S-549, and finds only the first", () => {
  const model = createShowcaseDemoModel("deck-over-slab");
  expect(model.elements[DECK_OVER_SLAB_SHEET]?.kind).toBe("sheet");
  withModelStatePacks(model, () => {
    const read = deckSlabPairs(model).filter((p) => p.deckId.startsWith("s549-")).map((p) => [p.deckId, p.slabId, p.relation, p.status]);
    expect(read).toEqual([
      ["s549-deck-A", "s549-slab-A", "inside", "conflict"],
      ["s549-deck-B", "s549-slab-B", "slab_on_deck", "stated"],
      ["s549-deck-C", "s549-slab-C", "apart", "plan_only"],
    ]);
    const engine = new LintEngine();
    engine.build(model, []);
    const found = engine.check({ config: DEFAULT_LINT_CONFIG, onlyRules: [DECK_IN_SLAB_RULE_ID, DECK_SLAB_REVIEW_RULE_ID, "duplicate-footprint"] }).filter((f) => f.elementIds.some((id) => id.startsWith("s549-")));
    expect(found.map((f) => [f.rule, f.elementIds])).toEqual([[DECK_IN_SLAB_RULE_ID, ["s549-deck-A", "s549-slab-A"]]]);
  });
});
