// SPDX-License-Identifier: Apache-2.0
/**
 * Portal frames beside a garage door, by IRC 2021 R602.10.6
 * (structural.wallBracing): what to do when the piers are too short for an
 * ordinary braced panel.
 *
 * 1. The IRC Code of Record. A model with none gets a SAMPLE IRC 2021 record.
 * 2. A 20 ft x 22 ft garage with 9 ft walls and a 16 ft door: 24 in. piers.
 * 3. The front line four ways: wood structural panels (WSP), a portal frame
 *    with hold-downs (PFH), one at a garage door (PFG), and a continuously
 *    sheathed one (CS-PF). Same piers, different length counted.
 * 4. Widen the door to 17 ft. The strap was read for 16 ft, so the piers stop
 *    counting until Table R602.10.6.4 is read again. Nothing is swapped.
 *    The model is left with the 16 ft door.
 *
 * The forces and table lengths are SAMPLE numbers. The figure's header, studs,
 * nailing, bolts and footing are stated, not checked.
 *
 * Run it: `npm run example -- residential-portal-frames`.
 */
import { building, defineScript, structural, units, type WallBracingSpec } from "@permitzip/bim-script";

const { ft, in: inch } = units;
const SAMPLE = "SAMPLE: replace with your own reading of the 2021 IRC";
const [X0, Y0] = [1500, -420];
const at = (x: number, y: number) => ({ x: ft(X0 + x), y: ft(Y0 + y) });
type Line = WallBracingSpec["lines"][number];

export default defineScript({
  kind: "layout",
  reads: { levels: true, kinds: ["wall", "opening", "component", "determination"] },
  parameters: {},
  notes: { publicNote: "Brace a wood garage's 24 in. piers by the portal frame methods of IRC 2021 R602.10.6, on SAMPLE lengths and forces, then widen the door." },
  run(ctx) {
    const isIrc = (d: unknown) => typeof d === "object" && d !== null && "determination" in d && (d.determination as { readonly key?: unknown }).key === "code_of_record.structural.irc";
    if (!ctx.model.ofKind("determination").some(isIrc)) {
      ctx.edit({
        type: "record_determination", determinationId: "det-code-structural-irc-sample", subject: { kind: "model" }, key: "code_of_record.structural.irc",
        title: "Structural Code of Record: IRC 2021 (SAMPLE)", value: "IRC 2021",
        inputs: [{ key: "instrument", value: "IRC" }, { key: "edition", value: "2021" }, { key: "source_reference", value: "SAMPLE record for the portal frame example; replace with the project's adoption record" }],
        reasoning: "SAMPLE record so the example runs on a model with no IRC Code of Record. Not an adoption finding.",
        decidedBy: "Example script", decidedAt: "2026-12-26T00:00:00Z", edition: "2021", confidence: "low",
      });
    }
    const level = building.level(ctx, { name: "Garage Level", elevation: ft(0) });
    const wall = (from: [number, number], to: [number, number]) => building.wall(ctx, { level, from: at(...from), to: at(...to), thickness: inch(5.5), height: ft(9) });
    const front = wall([0, 0], [20, 0]), back = wall([0, 22], [20, 22]), left = wall([0, 0], [0, 22]), right = wall([20, 0], [20, 22]);
    const door = building.wallOpening(ctx, { wall: front, along: ft(10), width: ft(16), height: ft(7), sill: ft(0) });

    const alternate: NonNullable<Line["walls"][number]["alternate"]> = {
      headerFt: 8, garageDoor: true,
      holdDown: { needLb: 3000, wallFt: 9, haveLb: 3300, source: SAMPLE },
      strap: { needLb: 1100, openingFt: 16, wallFt: 9, ponyFt: 1, haveLb: 1500, source: SAMPLE },
      figure: { text: "header, studs, nailing, bolts and footing by the method's figure", source: SAMPLE },
    };
    const line = (id: string, direction: "x" | "y", walls: Line["walls"], tableFt: number, spacingFt: number): Line =>
      ({ id, direction, walls, wind: { ft: tableFt, spacingFt, source: SAMPLE }, gypsumInside: true, blocked: true, ends: { as: "hold_down", source: SAMPLE } });
    let set: string | undefined;
    const brace = (method: string) => {
      set = structural.wallBracing(ctx, {
        ...(set ? { id: set } : {}),
        basis: {
          dwelling: { kind: "detached", source: SAMPLE }, wind: { mph: 115, exposure: "B", source: SAMPLE }, seismic: { sdc: "B", source: SAMPLE }, veneer: { kind: "none", source: SAMPLE },
          upliftPath: { text: "roof ties at each rafter", source: SAMPLE },
        },
        stories: [{ level, supports: "roof", heightFt: 9, eaveToRidgeFt: 6, source: SAMPLE }],
        lines: [line("A", "x", [{ wall: front, method, ...(method === "WSP" ? {} : { alternate }) }], 4.5, 22), line("B", "x", [{ wall: back, method: "WSP" }], 4.5, 22), line("1", "y", [{ wall: left, method: "WSP" }], 4, 20), line("2", "y", [{ wall: right, method: "WSP" }], 4, 20)],
      });
      return set;
    };
    const inches = (m: { readonly value: number } | null) => (m === null ? null : `${Math.round(m.value / 0.0254)} in`);
    const show = (id: string) => {
      const r = structural.wallBracingOf(ctx, id);
      const l = r.lines[0];
      return {
        status: l?.status, needed: inches(l?.required ?? null), provided: inches(l?.provided ?? null),
        piers: l?.panels.map((p) => ({ length: inches(p.length), least: inches(p.least), countsFor: inches(p.countsFor), why: p.why })),
        findings: r.findings.filter((f) => f.line === "A" && f.severity === "error").map((f) => f.message),
      };
    };
    for (const method of ["WSP", "PFG", "CS-PF", "PFH"]) ctx.report(`3. The front line as ${method}`, show(brace(method)));

    ctx.edit({ type: "set_opening_size", elementIds: [door], widthMm: 17 * 304.8 });
    ctx.report("4. PFH with a 17 ft door", show(brace("PFH")));
    // The model is left as it passed: a 16 ft door and the PFH frames read for it.
    ctx.edit({ type: "set_opening_size", elementIds: [door], widthMm: 16 * 304.8 });
    brace("PFH");
    ctx.label("Portal frames by IRC 2021 R602.10.6. SAMPLE lengths and forces, not for construction.");
  },
});
