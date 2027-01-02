// SPDX-License-Identifier: Apache-2.0
/**
 * Two feeders from one switchboard section, each on its own connection.
 *
 * Most switchboard parts have one connection, and a connection takes one conduit. The library's distribution
 * section (480Y/277 V or 208Y/120 V) stands in the lineup with six feeder connections on top. The script turns a
 * section to face north, places two panels, runs a conduit from Feeder 1 and Feeder 2 to them, records each as a
 * circuit, and reads both ends back.
 *
 * The section's size and connection points are for coordination, not a manufacturer's. Its bus and short-circuit
 * ratings are left out, because nobody has given them. Run it: `npm run example -- switchgear-feeders`.
 */
import { building, defineScript, equipment, parts, routes, units } from "@permitzip/bim-script";

const ft = units.ft;
const at = (x: number, y: number) => ({ x: ft(x), y: ft(y) });

export default defineScript({
  kind: "layout",
  reads: { all: true },
  parameters: {},
  run(ctx) {
    const section = parts.starterTypes(ctx, "switchboard distribution section").find((t) => t.id === "builtin:switchboard-distribution-section-480@1");
    if (!section) throw new Error("The library has no 480 V distribution section");
    const level = building.level(ctx, { name: "Sample gear room", elevation: ft(0) });
    const gear = equipment.place(ctx, { level, type: section.id, at: at(0, 0), rotationDeg: 90, mark: "MDS-1", values: { panel_name: "MDS-1", circuits: 12 } });
    const system = { id: "sample-feeders", kind: "power", name: "Sample feeders" } as const;

    ["H1", "H2"].forEach((mark, i) => {
      const panel = equipment.place(ctx, { level, type: "builtin:panelboard-225-480@3", at: at(14, 8 + 6 * i), rotationDeg: 90, mark, values: { panel_name: mark } });
      const from = parts.connectorAt(ctx, gear.id, `feeder_${i + 1}`), to = parts.connectorAt(ctx, panel.id, "feeder");
      // Up out of the gear, across at its own height, and down into the panel.
      const height = ft(10 + i);
      const run = routes.along(ctx, {
        id: `sample-feeder-${i + 1}`, level, domain: "conduit", system, size: routes.conduit(units.in(2), "emt"),
        from: routes.atConnector(gear.id, `feeder_${i + 1}`), to: routes.atConnector(panel.id, "feeder"),
        height, points: [{ x: to.x, y: from.y }],
      });
      ctx.edit({
        type: "create_service_link", linkId: `sample-circuit-${i + 1}`, sourceId: gear.id, positions: [1, 3, 5].map((p) => p + 6 * i), members: [{ elementId: panel.id }],
        electrical: { ratingA: 100 }, description: `Feeder to ${mark}`,
      });
      routes.assignServiceRuns(ctx, `sample-circuit-${i + 1}`, [run.segment(1)]);
      ctx.report(`Feeder ${i + 1}`, { landsOn: parts.connectorAt(ctx, gear.id, `feeder_${i + 1}`).joinedTo, panelEnd: parts.connectorAt(ctx, panel.id, "feeder").joinedTo });
    });
    ctx.label("Two feeders on two connections");
  },
});
