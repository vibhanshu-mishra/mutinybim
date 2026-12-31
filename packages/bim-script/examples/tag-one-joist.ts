// SPDX-License-Identifier: Apache-2.0
/**
 * Tag one joist of a steel floor, and see what the tag does when the floor is framed again.
 *
 * structural.steelFloor lays the joists out from the floor. They are not elements of their own, so a tag names the
 * framing set as its `element` and one joist as its `piece`.
 *
 * 1. Frame a 16 ft x 12 ft floor on two walls.
 * 2. List its pieces (documents.tagPieces), and tag J5 and every trimmer beside the hole, with mark, section and length.
 * 3. Change the joist's section: the tag prints the new one.
 * 4. Close the spacing: there is still a J5, somewhere else. The tag prints "?" and is listed under `stale`. It never
 *    moves to the joist that took the number.
 * 5. Put the spacing back, and the tag reads its joist again.
 *
 * No loads are stated, so nothing here is checked for strength.
 *
 * Run it: `npm run example -- tag-one-joist`.
 */
import { building, defineScript, documents, structural, units, type SteelFloorSpec } from "@permitzip/bim-script";

const { ft, in: inch } = units;
// Clear of anything else, so it also runs on a model that already has a building (the Showcase).
const X0 = 1700;
const Y0 = -700;

export default defineScript({
  kind: "layout",
  reads: { all: true },
  parameters: {},
  notes: { publicNote: "Tag one joist of a steel floor with its mark, section and length, and read which tags lost their joist when the framing was laid again." },
  run(ctx) {
    const at = (x: number, y: number) => ({ x: ft(X0 + x), y: ft(Y0 + y) });
    const l1 = building.level(ctx, { name: "Tagged Joists Level 1", elevation: ft(0) });
    const l2 = building.level(ctx, { name: "Tagged Joists Level 2", elevation: ft(10) });
    const half = 2.75 / 12;
    const wall = (x: number) => building.wall(ctx, { level: l1, from: at(x, 0), to: at(x, 12), thickness: inch(5.5), height: inch(120 - 0.75 - 10) });
    const supports = [wall(half), wall(16 - half)];
    const floor = building.floor(ctx, { level: l2, thickness: inch(0.75), points: [at(0, 0), at(16, 0), at(16, 12), at(0, 12)], holes: [[at(10, 7), at(10, 10), at(14, 10), at(14, 7)]] });
    const lay = (change: Partial<NonNullable<SteelFloorSpec["layout"]>> = {}) => structural.steelFloor(ctx, {
      floor, layout: { joist: "1000S162-54", rim: "1000T200-54", spacingMm: 16 * 25.4, directionDeg: 0, supports, headerPlies: 1, trimmerPlies: 1, ...change },
    });
    const set = lay();
    const plan = documents.planView(ctx, { level: l2, name: "Tagged Joists", scale: 48, discipline: "structure", detailLevel: "medium" });

    const { pieces } = documents.tagPieces(ctx, set);
    const fields = ["mark", "section", "length"];
    const joist = documents.tag(ctx, { view: plan, element: set, piece: "J5", at: at(-4, 5), fields });
    pieces.filter((p) => p.role === "trimmer").forEach((p, i) => documents.tag(ctx, { view: plan, element: set, piece: p.key, at: at(20, 6 + i * 4), fields }));

    const read = (when: string) => {
      const now = documents.tagPieces(ctx, set, { view: plan });
      return { when, pieces: now.pieces.length, tagged: now.pieces.filter((p) => p.tags.length > 0).map((p) => `${p.mark} ${p.size}`), stale: now.stale.map((s) => ({ joist: s.tagId === joist, why: s.why })) };
    };
    const story = [read("As first framed")];
    lay({ joist: "1000S200-68" });
    story.push(read("A heavier joist"));
    lay({ joist: "1000S200-68", spacingMm: 12 * 25.4 });
    story.push(read("At 12 in"));
    lay();
    story.push(read("As first framed again"));
    ctx.report("Tags on single members", story);
    ctx.label(`Tag single joists: ${pieces.length} pieces, ${read("").tagged.length} tagged`);
  },
});
