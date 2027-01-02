/**
 * @jest-environment node
 *
 * Showcase S-662: a hip roof on a ridge board, two hips braced to the partition under the ridge and two not.
 */
import { withModelStatePacks } from "@permitzip/bim-kernel/packs";
import { sheetProof } from "@permitzip/bim-kernel";
import { gravityTransferOf } from "@permitzip/bim-pack-structural";
import { HIP_BRACE_GROUP, HIP_BRACE_IDS, HIP_BRACE_SHEET } from "../src/seed/showcase-hip-braces";
import { guestStudy } from "../testing/showcase";

const model = guestStudy("showcase-s662", HIP_BRACE_GROUP);

describe("Showcase S-662: hips on a ridge board", () => {
  it("carries two braced hips to the partition and reports the two with no brace", () => {
    const r = withModelStatePacks(model, () => gravityTransferOf(model.elements, model.elements[HIP_BRACE_IDS.transfer]!))!;
    const unbraced = r.findings.filter((f) => f.code === "hip-on-ridge-board").map((f) => f.message);
    expect(unbraced).toEqual([expect.stringMatching(/^H3, H4 in s662-roof-framing /)]);
    expect(r.findings.filter((f) => f.severity === "error")).toEqual([]);
  });

  it("fits on its sheet", () => {
    const proof = withModelStatePacks(model, () => sheetProof(model, HIP_BRACE_SHEET, { projectName: "Showcase" }));
    expect(proof.findings.map((f) => f.message)).toEqual([]);
  });
});
