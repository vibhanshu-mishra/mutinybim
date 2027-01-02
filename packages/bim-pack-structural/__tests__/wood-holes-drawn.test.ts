// SPDX-License-Identifier: Apache-2.0
import { holeOnSide, markHoles } from "../src/wood-fabrication/fabrication-views";
import type { FabricatedPiece, HolePlace } from "../src/wood-fabrication/fabrication-from-model";

const hole = (o: Partial<HolePlace> = {}): HolePlace => ({ fromEnd: "bottom", fromEdge: "west", shape: "hole", alongMm: 300, upMm: 45, lengthMm: 25, heightMm: 25, diameterMm: 25, ...o });
const piece = (count: number, places: readonly (readonly [string, HolePlace])[]) => ({ count, holes: places.map(([member, place]) => ({ set: "s", member, service: "p", class: "bore", place })) }) as unknown as FabricatedPiece;

it("measures from the drawing's first end, and only where that end is known", () => {
  expect(holeOnSide("stud", 2400, hole())).toBe(300);
  expect(holeOnSide("joist", 2400, hole({ fromEnd: "west" }))).toBe(300);
  expect(holeOnSide("joist", 2400, hole({ fromEnd: "north" }))).toBe(2100);
  expect(holeOnSide("top_plate", 2400, hole({ fromEnd: "west" }))).toBeNull();
});

it("draws a mark's holes only where every member of it has the same ones", () => {
  expect(markHoles(piece(2, [["S1", hole()], ["S2", hole()]]))).toHaveLength(1);
  expect(markHoles(piece(2, [["S1", hole()]]))).toEqual([]);
  expect(markHoles(piece(2, [["S1", hole()], ["S2", hole({ alongMm: 900 })]]))).toEqual([]);
});
