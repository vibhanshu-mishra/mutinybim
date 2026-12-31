import { building, defineScript, structural, units } from "@permitzip/bim-script";

/**
 * A metal deck and a slab over one another: the same roof modeled twice, one assembly, or two things apart?
 *
 * Three 20 ft bays, each with a deck and a slab. In the first the slab was drawn in the deck's own space and both carry
 * the roof's live load, so the load path adds it twice. In the second the slab lies on the deck, and the engineer says it
 * is a composite slab. In the third the slab is a foot above, a plan overlap only. The report says which is which and
 * what to change. It deletes nothing, and works out no composite strength. Every value here is synthetic.
 */
export default defineScript({
  kind: "layout",
  reads: { all: true },
  parameters: {},
  run(ctx) {
    ctx.note({ publicNote: "Metal decks and the slabs over them: which are one assembly, and which are one roof modeled twice." });
    const roof = building.level(ctx, { name: "Deck Roof", elevation: units.ft(12) });
    const bay = (x: number, name: string, slabTop: number, slabIn: number, use: Readonly<Record<string, string>>) => {
      const p = (dx: number, y: number) => ({ x: units.ft(x + dx), y: units.ft(y) });
      const points = [p(0, 0), p(20, 0), p(20, 20), p(0, 20)];
      for (const dx of [0, 10, 20]) building.beam(ctx, { level: roof, from: p(dx, 0), to: p(dx, 20), section: "W10X33", mark: `${name}-${dx / 10 + 1}` });
      const deck = building.metalDeck(ctx, { level: roof, points, spanDirectionDeg: 0, occupancy: "struct.roof_ordinary", profile: "1.5B", gauge: "22", mark: `${name} deck` });
      const slab = building.floor(ctx, { level: roof, points, thickness: units.in(slabIn), baseOffset: units.in(slabTop), spanDirectionDeg: 0, material: "architecture.concrete_slab", mark: `${name} slab`, ...use });
      return { deck, slab };
    };
    const twice = bay(0, "A", 1, 4, { occupancy: "struct.roof_ordinary" });
    const assembly = bay(30, "B", 3.5, 3.5, {});
    const apart = bay(60, "C", 16, 4, {});
    structural.deckWithSlab(ctx, { ...assembly, as: "composite" });
    ctx.report("Decks and slabs", structural.deckSlabPairs(ctx, [twice.deck, assembly.deck, apart.deck]).map((p) => ({ status: p.status, relation: p.relation, why: p.why, fix: p.fix })));
    ctx.label("Lay decks and slabs");
  },
});
