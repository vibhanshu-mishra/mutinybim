// SPDX-License-Identifier: Apache-2.0
/**
 * @jest-environment node
 *
 * The index keeps each element's body between rules (#522). It used to keep 4,096, and every rule reads the bodies in
 * turn, so a model with more rebuilt each of them for every rule.
 */
import { withUpgradePolicy } from "@permitzip/bim-kernel";
import { IndexState } from "../src/index-state";
import { Model } from "./fixtures";

type Q = readonly [number, number];
const ring = (n: number): Q[] => Array.from({ length: n }, (_, i) => [Math.round(500 * Math.cos((2 * Math.PI * i) / n) * 1000) / 1000, Math.round(500 * Math.sin((2 * Math.PI * i) / n) * 1000) / 1000]);
const block = (profile: readonly Q[]) => ({
  familyName: "Block", typeName: `${profile.length} corners`, category: "generic", typeParams: [], typeValues: {}, instanceParams: [], tagFields: ["mark"], connectors: [],
  geometry: [{ kind: "extrusion", profile, z: 0, height: 500 }], symbol: [{ kind: "rect", center: [0, 0], size: [1000, 1000] }], source: { kind: "builtin", libraryVersion: "test" },
});

/** An index over `count` blocks of `corners` corners each, 2 m apart. */
function indexOf(count: number, corners: number): { index: IndexState; model: Model } {
  const m = new Model();
  const place = (i: number) => ({ type: "place_part", partId: `b${i}`, typeId: "block", ...(i === 0 ? { partType: block(ring(corners)) } : {}), levelId: "lvl-1", position: { x: (i % 100) * 2000, y: Math.floor(i / 100) * 2000 } });
  withUpgradePolicy(() => true, () => { for (let at = 0; at < count; at += 400) m.ok({ type: "batch_edits", commands: Array.from({ length: Math.min(400, count - at) }, (_, k) => place(at + k)) } as never); });
  const index = new IndexState(m.head.elements);
  index.buildAll();
  return { index, model: m };
}
const readAll = (index: IndexState, count: number) => Array.from({ length: count }, (_, i) => index.body(`b${i}`)?.pieces());

it("keeps every body of a large frame, so a second rule reads what the first did", () => {
  const { index } = indexOf(5600, 4);
  const first = readAll(index, 5600);
  expect(first.every((pieces) => pieces?.length === 1)).toBe(true);
  expect(readAll(index, 5600).filter((pieces, i) => pieces !== first[i])).toHaveLength(0);
});

it("still lets old bodies go when their shapes are heavy", () => {
  const { index } = indexOf(4700, 64);
  const first = readAll(index, 4700);
  // 64 corners above and below: 4,700 of them pass what is kept, and the first ones read went first.
  expect(index.body("b0")?.pieces()).not.toBe(first[0]);
  expect(index.body("b4699")?.pieces()).toBe(first[4699]);
});

it("rebuilds a body its part moved, and keeps the rest", () => {
  const { index, model } = indexOf(20, 4);
  const first = readAll(index, 20);
  const ids = withUpgradePolicy(() => true, () => model.ok({ type: "move_elements", ids: ["b3"], delta: { x: 700, y: 0 } } as never));
  index.apply(model.head.elements, ids);
  const after = readAll(index, 20);
  expect(after.flatMap((pieces, i) => (pieces === first[i] ? [] : [i]))).toEqual([3]);
  expect(Math.min(...(after[3]?.[0]?.points ?? []).map((p) => p.x)) - Math.min(...(first[3]?.[0]?.points ?? []).map((p) => p.x))).toBeCloseTo(700, 6);
});
