/**
 * @jest-environment node
 *
 * Showcase S-646: the Dutch hip's gablets are framed with studs on their break beams.
 */
import { sheetProof } from "@permitzip/bim-kernel";
import { withModelStatePacks } from "@permitzip/bim-kernel/packs";
import { roofFramingOf } from "@permitzip/bim-pack-structural";
import { guestStudy } from "../testing/showcase";
import { ROOF_SHAPES_GROUP, ROOF_SHAPES_SHEET } from "../src/seed/showcase-complex-framing";

const model = guestStudy("showcase-s646", ROOF_SHAPES_GROUP);

describe("Showcase S-646: studs in a Dutch hip's gablets", () => {
  it("stands studs in both gablets", () => {
    const framing = withModelStatePacks(model, () => roofFramingOf(model.elements, model.elements["s646-dutch-hip-framing"]!, "imperial")!);
    const studs = framing.members.filter((m) => m.role === "gablet_stud").map((m) => m.key.slice(0, 3));
    expect(new Set(studs)).toEqual(new Set(["GS1", "GS2"]));
    expect(framing.findings.filter((f) => f.severity === "error").map((f) => f.message)).toEqual([]);
  });
  it("prints clean on its sheet", () => {
    expect(sheetProof(model, ROOF_SHAPES_SHEET, { projectName: "Showcase" }).findings.map((f) => f.message)).toEqual([]);
  });
});
