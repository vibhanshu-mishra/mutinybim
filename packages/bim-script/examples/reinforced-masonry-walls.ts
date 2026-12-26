// SPDX-License-Identifier: Apache-2.0
/**
 * Reinforced masonry walls on footings, laid block by block and checked from
 * stated loads, with one low wall under a wood-framed one.
 *
 * A 24 ft x 16 ft garage in 8 in concrete masonry, 10 ft high. The south wall
 * has a door and a window, the west wall a window under a precast lintel. The
 * east wall is 4 ft of masonry with a wood wall bolted on top.
 *
 * 1. Record: TMS 402-16, a SAMPLE one where the model has none. Without it the
 *    walls are laid and nothing is checked.
 * 2. Footings, walls and openings. The walls run between the corners' centre
 *    lines, so their outside faces land on the 8 in module.
 * 3. Masonry (structural.masonryWall): the engineer states units, grout,
 *    bars, lintels, support, bearing and loads. Units and cuts follow.
 *    masonryModule gives the sizes that need no cut unit.
 * 4. A lintel, a taller wall and a special shear wall compared
 *    (structural.masonryCheck).
 * 5. The south wall is accepted (structural.acceptMasonryWall). It takes
 *    a reason, because the unit is not compared with its maker yet. More wind
 *    makes the acceptance stale; the first load put back makes it current.
 *
 * Every load, strength and unit dimension is a SAMPLE number.
 *
 * Run it: `npm run example -- reinforced-masonry-walls`.
 */
import { building, defineScript, structural, units } from "@permitzip/bim-script";

const { ft, in: inch } = units;
const IN = 25.4;
// Away from anything else, so it also runs on a model that already has a building (the Showcase).
const X0 = 1500 * 12;
const Y0 = -640 * 12;
const at = (xIn: number, yIn: number) => ({ x: inch(X0 + xIn), y: inch(Y0 + yIn) });
/** Outside to outside, 24 ft and 16 ft less one joint, and half a unit's thickness. */
const W = 287.625;
const D = 191.625;
const T = 7.625 / 2;
const SAMPLE = "SAMPLE: stated by the engineer for this example";

export default defineScript({
  kind: "layout",
  reads: { levels: true, kinds: ["wall", "opening", "slab", "beam", "column", "component", "part", "determination"] },
  parameters: {},
  notes: { publicNote: "Build a small garage in reinforced concrete masonry on strip footings, with a low wall under a wood-framed one, and check it to TMS 402-16 from stated SAMPLE loads." },
  run(ctx) {
    // 1. The Code of Record. Only a model without one gets a SAMPLE.
    const has = ctx.model.ofKind("determination").some((d) => "determination" in d && (d.determination as { readonly key?: unknown }).key === "code_of_record.structural.tms402");
    if (!has) ctx.edit({
      type: "record_determination", determinationId: "det-code-structural-tms402-sample", subject: { kind: "model" }, key: "code_of_record.structural.tms402", title: "Structural Code of Record: TMS 402-16 (SAMPLE)", value: "TMS 402-16",
      inputs: [{ key: "instrument", value: "TMS 402" }, { key: "edition", value: "2016" }, { key: "source_reference", value: "SAMPLE record for this example; replace with the project's adoption record" }],
      reasoning: "SAMPLE record so the example runs on a model with none. Not an adoption finding.", decidedBy: "Example script", decidedAt: "2026-12-26T00:00:00Z", edition: "2016", confidence: "low",
    });

    // 2. Footings with their tops at the walls' base, then the walls.
    const l1 = building.level(ctx, { name: "Masonry Level 1", elevation: ft(0) });
    const footing = (mark: string, x: number, y: number, long: number, turn: boolean) => building.footing(ctx, { level: l1, at: at(x, y), width: inch(long), depth: inch(24), thickness: inch(12), rotationDeg: turn ? 90 : 0, mark });
    const fSouth = footing("MF1", W / 2, T, W + 16, false);
    const fNorth = footing("MF2", W / 2, D - T, W + 16, false);
    const fWest = footing("MF3", T, D / 2, D + 16, true);
    const fEast = footing("MF4", W - T, D / 2, D + 16, true);
    const wall = (from: [number, number], to: [number, number], heightIn: number) => building.wall(ctx, { level: l1, from: at(...from), to: at(...to), thickness: inch(2 * T), height: inch(heightIn), material: "architecture.cmu" });
    const south = wall([T, T], [W - T, T], 120);
    const north = wall([T, D - T], [W - T, D - T], 120);
    const west = wall([T, T], [T, D - T], 120);
    const east = wall([W - T, T], [W - T, D - T], 48);
    const wood = building.wall(ctx, { level: l1, from: at(W - T, 2 * T), to: at(W - T, D - 2 * T), thickness: inch(5.5), height: inch(72), base: { offset: inch(48) } });
    const door = building.wallOpening(ctx, { wall: south, along: inch(68), sill: inch(0), width: inch(40.375), height: inch(88), mark: "MD1" });
    const window = building.wallOpening(ctx, { wall: south, along: inch(188), sill: inch(40), width: inch(48.375), height: inch(48), mark: "MN1" });

    const small = building.wallOpening(ctx, { wall: west, along: inch(72), sill: inch(64), width: inch(24.375), height: inch(24), mark: "MN2" });
    const module = structural.masonryModule("height", ft(9));
    ctx.report("2. A 9 ft wall in courses", { on: module.onModule, under: module.under, over: module.over });

    // 3. The masonry. Bearing, support and every bar are stated.
    const layout = {
      unit: { nominalThicknessIn: 8 as const, faceShellIn: 1.25, webIn: 1, densityPcf: 115, source: "SAMPLE: a unit data sheet", status: "unverified" as const },
      bearing: "bearing" as const, grout: "partial" as const, vertical: { size: 5, spacingIn: 32 }, jambCells: 1, bondBeams: [{ at: "top" as const, bars: { size: 5, count: 2 } }], cornerBars: { legIn: 30 },
      lintel: { courses: 2, bearingIn: 7.625, bars: { size: 5, count: 1 }, barDepthIn: 12.5 }, dowels: { size: 5, embedIn: 9, projectIn: 24 }, lapIn: 24, longestBarFt: 20, groutPcf: 140, wastePct: { units: 5, mortar: 10, grout: 10, bars: 5 },
    };
    const design = (transversePsf: number) => ({
      method: "strength" as const, combination: "SAMPLE: 0.9D + 1.0W and 1.2D + 1.0W + L taken together", loadSource: SAMPLE, material: { fmPsi: 2000, fyPsi: 60_000, ruptureFrPsi: 84, source: "SAMPLE: strengths stated for this example" },
      wall: { axialPlf: 900, eccentricityIn: 1, wallPsf: 55, transversePsf, ductilityAxialPlf: 1200, service: { axialPlf: 700, wallPsf: 46, transversePsf: 15 }, ends: "pinned" as const },
      // Each strip beside an opening takes half of what the opening sheds.
      strips: { widthIn: 48, source: SAMPLE },
      // What this can't work out, and where it is worked out.
      separately: {
        base: "SAMPLE: footing and dowel calculation F-1", top: "SAMPLE: roof diaphragm calculation R-2", anchors: "SAMPLE: bolt calculation A-1",
        movement_joints: "SAMPLE: none in walls this short, note 4 on S-501", lateral: "SAMPLE: lateral calculation L-1",
      },
    });
    // The low wall's top beam has none to meet in the tall walls, so how it is tied there is stated.
    const junctions = { [east]: { how: "tied" as const, detail: "SAMPLE: bent dowels lap the low wall's top beam" } };
    const masonry = structural.masonryWall(ctx, {
      wallId: south, layout: { ...layout, supportId: fSouth, junctions },
      design: {
        ...design(25),
        segments: [{ name: "east of the window", fromIn: 216, toIn: 287.625, axialLb: 6000, shearLb: 2500, momentLbFt: 12_000, ductilityAxialLb: 6500, type: "ordinary", frictionMu: 0.7 }],
        lintels: { "*": { uniformPlf: 1100, service: { uniformPlf: 800, spanOver: 600 } } },
      },
    });
    structural.masonryWall(ctx, { wallId: north, layout: { ...layout, supportId: fNorth, junctions }, design: design(25) });
    structural.masonryWall(ctx, {
      // Solid, with its bars clear of the lintel's bearings: a precast piece can't take a bar through it.
      wallId: west,
      layout: {
        ...layout, grout: "solid", vertical: { size: 5, spacingIn: 48 }, jambCells: 0, supportId: fWest,
        openings: { [small]: { lintel: { type: "precast", courses: 1, bearingIn: 7.625, product: "SAMPLE 8 in precast lintel", source: "SAMPLE: its maker's load table", capacityPlf: 2000, weightPlf: 60 } } },
      },
      design: { ...design(25), lintels: { "*": { uniformPlf: 1100 } } },
    });
    const low = structural.masonryWall(ctx, {
      wallId: east,
      layout: { ...layout, supportId: fEast, aboveId: wood, anchors: { diameterIn: 0.5, spacingIn: 48, embedIn: 7, projectIn: 2.5, endIn: 10, source: "SAMPLE: bolts stated by the engineer" } },
      design: design(25),
    });
    structural.frameWall(ctx, { wall: wood, studSize: "2x6", studSpacing: inch(16), topPlates: 2, bearing: "bearing", headerSize: "2-2x10", jacksPerSide: 1 });
    const read = structural.masonryWallOf(ctx, masonry);
    const q = read.quantities;
    ctx.report("3. South wall", {
      code: read.code, complete: read.complete, courses: read.courses, support: read.support.why,
      units: q.units.map((u) => `${u.pieces} ${u.kind} (${u.sizeIn}), ${u.toOrder} to order`),
      bars: q.bars.map((b) => `No. ${b.size}: ${Math.round(b.lengthFt)} ft in ${b.pieces} pieces, ${Math.round(b.weightLb)} lb`),
      mortar: `${q.mortarFt3.toFixed(1)} cu ft`, grout: `${q.groutFt3.toFixed(1)} cu ft`, weight: `${Math.round(q.weightLb ?? 0)} lb, ${Math.round(q.facePsf ?? 0)} psf`,
      lintels: read.lintels.map((p) => `${p.openingId === door ? "door" : p.openingId === window ? "window" : "other"}: ${(p.clearMm / IN).toFixed(1)} in clear, bears ${p.bearingMm.map((b) => (b / IN).toFixed(2)).join(" and ")} in`),
      engineering: read.engineering, checks: read.design.map((d) => `${d.target}: ${d.status}, ${d.why}`), findings: read.findings.map((f) => `${f.severity}: ${f.message}`),
    });
    const under = structural.masonryWallOf(ctx, low);
    ctx.report("3. Low wall under the wood wall", { courses: under.courses, bolts: under.quantities.anchors, findings: under.findings.map((f) => `${f.severity}: ${f.message}`) });

    // 4. The same checks by themselves.
    const words = { unit: layout.unit, material: design(0).material, combination: "SAMPLE: 1.2D + 1.6L", loadSource: SAMPLE };
    const lintel = structural.masonryCheck({ lintel: { ...words, clearSpanIn: 96, depthIn: 15.625, barDepthIn: 12.5, bar: 5, count: 1, bearingIn: 7.625, uniformPlf: 1100, lateralSupportIn: 96, service: { uniformPlf: 800, spanOver: 600 } } });
    const tall = structural.masonryCheck({ wall: { ...words, grout: "partial", bar: 5, spacingIn: 32, lapIn: 24, heightFt: 20, ...design(25).wall } });
    // A special shear wall is held to the shear that goes with 1.25 times its own bending strength.
    const special = structural.masonryCheck({ shearWall: {
      ...words, grout: "solid", lengthIn: 119.625, heightFt: 10, bars: [4, 28, 60, 92, 116].map((atIn) => ({ atIn, size: 5 })), horizontal: { size: 5, count: 2, spacingIn: 32, fromTopIn: 4, hooked: true },
      axialLb: 9000, shearLb: 20_000, momentLbFt: 200_000, ductilityAxialLb: 10_000, type: "special", frictionMu: 0.7,
    } });
    ctx.report("4. A lintel, a taller wall and a special shear wall", {
      special: special.checks.map((c) => `${c.label}: ${c.ratio === null ? c.status : c.ratio.toFixed(2)}`),
      lintel: lintel.checks.map((c) => `${c.label}: ${c.ratio === null ? c.status : c.ratio.toFixed(2)}`), tallWall: tall.checks.map((c) => `${c.label}: ${c.ratio === null ? c.status : c.ratio.toFixed(2)}`) });

    // 5. An acceptance is for these loads only. Anything still open needs a reason, which stays with the wall.
    ctx.report("5. Open before acceptance", [...read.unresolved]);
    const reason = { despite: "SAMPLE: unit dimensions are compared with the maker's sheet before ordering" };
    structural.acceptMasonryWall(ctx, masonry, reason);
    const accepted = structural.masonryWallOf(ctx, masonry).choice;
    const write = (psf: number) => structural.masonryWall(ctx, { wallId: south, layout: { ...layout, supportId: fSouth, junctions }, design: { ...design(psf), segments: [{ name: "east of the window", fromIn: 216, toIn: 287.625, axialLb: 6000, shearLb: 2500, momentLbFt: 12_000, ductilityAxialLb: 6500, type: "ordinary", frictionMu: 0.7 }], lintels: { "*": { uniformPlf: 1100, service: { uniformPlf: 800, spanOver: 600 } } } } });
    write(30);
    const moreWind = structural.masonryWallOf(ctx, masonry).choice;
    write(25);
    ctx.report("5. Acceptance", { accepted, moreWind, putBack: structural.masonryWallOf(ctx, masonry).choice });
    ctx.label(`Masonry: ${read.units.length} units in the south wall, ${q.groutFt3.toFixed(0)} cu ft of grout. SAMPLE values, not for construction.`);
  },
});
