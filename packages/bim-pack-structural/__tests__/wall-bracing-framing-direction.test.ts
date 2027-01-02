// SPDX-License-Identifier: Apache-2.0
import { runOf } from "../src/wall-bracing/framing-direction";

const line = (x0: number, y0: number, x1: number, y1: number) => [{ x: x0, y: y0 }, { x: x1, y: y1 }] as const;
const wall = line(0, 0, 6000, 0);

it("says which way the framing at a wall runs, only where it all runs one way", () => {
  // Joists landing on the wall, and one lying along it.
  expect(runOf([line(1000, -50, 1000, 4000), line(1400, -50, 1400, 4000)], wall)).toBe("perpendicular");
  expect(runOf([line(0, 100, 6000, 100)], wall)).toBe("parallel");
  expect(runOf([line(0, 100, 6000, 100), line(1000, -50, 1000, 4000)], wall)).toBeNull();
  expect(runOf([line(0, 0, 3000, 3000)], wall)).toBeNull();
  // Framing far from the wall says nothing about it.
  expect(runOf([line(0, 2000, 6000, 2000)], wall)).toBeNull();
  // A member that crosses the wall is at it.
  expect(runOf([line(3000, -2000, 3000, 2000)], wall)).toBe("perpendicular");
});
