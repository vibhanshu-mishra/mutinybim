// SPDX-License-Identifier: Apache-2.0
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { ENGINEERED_PIECES } from "../src/visual-assets/engineered";
import { HARDWARE_PIECES } from "../src/visual-assets/hardware";
import { LUMBER_PIECES } from "../src/visual-assets/lumber";
import { TRUSS_PIECES } from "../src/visual-assets/trusses";
import { TAKEOFF_GROUP_LABELS } from "../src/wood-house/house-takeoff";

const text = readFileSync(resolve(__dirname, "../../../docs/structural-decisions/visual-assets.md"), "utf8");
const table = text.split("## What of a wood takeoff has a picture")[1] ?? "";
const rows = table.split("\n").filter((line) => line.startsWith("| ")).slice(2).map((line) => line.split("|").slice(1, -1).map((cell) => cell.trim()));
const pictured = rows.flatMap(([, , by = ""]) => [...by.matchAll(/`([a-z0-9-]+)`/g)].map((m) => m[1]));

describe("the wood takeoff's picture coverage table", () => {
  const library = [...LUMBER_PIECES, ...ENGINEERED_PIECES, ...TRUSS_PIECES, ...HARDWARE_PIECES].map((piece) => piece.slug);

  it("names only pieces in the library, and every wood piece in it", () => {
    expect([...new Set(pictured)].sort()).toEqual([...library].sort());
  });

  it("has a row for every takeoff group", () => {
    expect(new Set(rows.map(([group]) => group))).toEqual(new Set(Object.values(TAKEOFF_GROUP_LABELS)));
  });
});
