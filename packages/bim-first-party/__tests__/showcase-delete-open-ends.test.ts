/**
 * @jest-environment node
 *
 * Idea 191 on Showcase sheet P-116: three cold-water mains whose extensions
 * were removed with the kernel's own delete and its `openEnds` choice. A's
 * end is capped, B's is left open on purpose, and C's removal is refused, so
 * its extension stays. The note on P-116 says the same.
 */
import { createShowcaseDemoModel } from "@permitzip/bim-first-party/seed";
import { asElementId, executeCommand, openEndsOf, sheetProof, validateModel, type RunFitting, type RunSegment } from "@permitzip/bim-kernel";
import {
  JOINED_PLAN,
  JOINED_RUNS,
  OPEN_ENDS_BRANCH,
  OPEN_ENDS_CAPPED,
  OPEN_ENDS_LEFT,
  OPEN_ENDS_PLAN,
  OPEN_ENDS_REFUSED,
  OPEN_ENDS_SHEET,
  openEndsExtension,
} from "../src/seed/showcase-delete-open-ends";

describe("Showcase P-116: the end a removal opens (idea 191)", () => {
  const m = createShowcaseDemoModel();
  const main = (prefix: string) => m.elements[`${prefix}-s1`] as RunSegment;
  const eastIsOpen = (prefix: string) => openEndsOf(m.elements, { ids: [asElementId(`${prefix}-s1`)] }).some((e) => e.port === "end");

  it("A: the extension is gone and the main's east end is capped", () => {
    expect(openEndsExtension(m, OPEN_ENDS_CAPPED)).toEqual([]);
    const cap = m.elements[main(OPEN_ENDS_CAPPED).links.end!.elementId] as RunFitting;
    expect(cap.fittingType).toBe("cap");
    expect(eastIsOpen(OPEN_ENDS_CAPPED)).toBe(false);
  });

  it("B: the extension is gone and the main's east end stays open on purpose", () => {
    expect(openEndsExtension(m, OPEN_ENDS_LEFT)).toEqual([]);
    expect(main(OPEN_ENDS_LEFT).links.end).toBeFalsy();
    expect(eastIsOpen(OPEN_ENDS_LEFT)).toBe(true);
  });

  it("C: removing the extension with openEnds refuse is refused and names the end; the extension stays", () => {
    const ext = openEndsExtension(m, OPEN_ENDS_REFUSED);
    expect(ext.length).toBeGreaterThan(0);
    const r = executeCommand(m, { type: "delete_elements", ids: ext, policy: "disconnect", openEnds: "refuse" });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error.message).toMatch(new RegExp(`^Nothing deleted: this would leave 1 open end: .*\\(${OPEN_ENDS_REFUSED}-s1\\) at its end\\.`));
  });

  it("a water branch and a drain drawn on their own systems are joined to their trunks (#276)", () => {
    for (const r of JOINED_RUNS) {
      const trunk = m.elements[`${r.id}-main-s1`] as RunSegment;
      const branch = m.elements[`${r.id}-branch-s1`] as RunSegment;
      expect(branch.systemId).toBe(trunk.systemId);
      expect(branch.links.end).toBeDefined();
      expect(trunk.branches).toHaveLength(1);
    }
    expect(m.elements["vp-p116-joined-systems"]).toMatchObject({ kind: "viewport", sheetId: OPEN_ENDS_SHEET, viewId: JOINED_PLAN });
    expect(sheetProof(m, OPEN_ENDS_SHEET, { projectName: "Showcase" }).findings).toEqual([]);
  });

  it("C: its branch is gone and the tee stays with that port open", () => {
    expect(m.elements[`${OPEN_ENDS_BRANCH}-s1`]).toBeUndefined();
    const [tee] = main(OPEN_ENDS_REFUSED).branches;
    expect(m.elements[tee!]).toMatchObject({ kind: "run_fitting", host: { segmentId: `${OPEN_ENDS_REFUSED}-s1` }, branchKept: true });
    expect(openEndsOf(m.elements, { ids: [tee!] })).toHaveLength(1);
  });

  it("the model holds the three mains and P-116 shows their plan and note", () => {
    expect(validateModel(m).filter((i) => i.elementIds.some((id) => String(id).startsWith("p116-")))).toEqual([]);
    expect(m.elements[OPEN_ENDS_SHEET]).toMatchObject({ number: "P-116" });
    expect(m.elements["vp-p116-open-ends"]).toMatchObject({ kind: "viewport", sheetId: OPEN_ENDS_SHEET, viewId: OPEN_ENDS_PLAN });
  });
});
