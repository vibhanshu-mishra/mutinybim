/** @jest-environment node */
import { installFirstPartyAddOns } from "@permitzip/bim-first-party";
import { buildSheetSceneFor, sceneToSvg } from "@permitzip/bim-kernel";
import { withModelStatePacks } from "@permitzip/bim-kernel/packs";
import { cfsDeckOf } from "@permitzip/bim-pack-structural";
import { createShowcaseDemoModel } from "../src/seed/showcase";
import { BEARING_HEIGHTS_SHEET } from "../src/seed/showcase-bearing-heights";

installFirstPartyAddOns();

it("frames bay A of S-551, prints how far bay B's low wall is from its joists, and seats bay C on its core's ledger", () => {
  const model = createShowcaseDemoModel("bearing-heights");
  withModelStatePacks(model, () => {
    const read = (id: string) => { const el = model.elements[id]; const r = el && cfsDeckOf(model.elements, el); if (!r) throw new Error(id); return r; };
    expect(read("s551-set-A")).toMatchObject({ complete: true, bearings: [{ state: "carries" }, { state: "carries" }] });
    expect(read("s551-set-B")).toMatchObject({ complete: false, bearings: [{ state: "carries" }, { id: "s551-w-east-B", state: "too_low", offsetMm: -51.2 }] });
    expect(read("s551-set-C")).toMatchObject({ complete: true, bearings: [{ state: "carries" }, { id: "s551-ledger-C", state: "carries", by: "seat", offsetMm: 0 }] });
    const printed = sceneToSvg(buildSheetSceneFor(model, BEARING_HEIGHTS_SHEET, { projectName: "Showcase" })).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
    expect(printed).toMatch(/NOT BEARING: S551-W-EAST-B/);
    expect(printed).toMatch(/TOO LOW/);
  });
});
