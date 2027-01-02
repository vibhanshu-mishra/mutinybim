// SPDX-License-Identifier: Apache-2.0
/**
 * Run with npm run example -- conduit-drop-to-panel
 * Drops a feeder conduit straight down into the panel under its open end: one 90° elbow on the end, and no dogleg.
 * Synthetic. Conductor fill, supports and the bends between real pull points aren't checked for a permit.
 */
import { building, defineScript, equipment, parts, routes, units } from "@permitzip/bim-script";

const { ft } = units;

export default defineScript({
  kind: "layout",
  reads: { all: true },
  parameters: {},
  run(ctx) {
    ctx.note({ publicNote: "Drop a feeder straight down from the open end of an overhead conduit into a panel." });
    const level = building.level(ctx, { name: "Panel drop study", elevation: ft(480), buildingStory: false });
    const panel = equipment.place(ctx, { level, type: "builtin:panelboard-225@1", at: { x: ft(20), y: ft(0) }, mark: "LP-S1" });
    const feeder = { level, domain: "conduit", size: routes.conduit(units.in(2), "emt"), system: { id: "study-drop", kind: "power", name: "Feeder (study)" } } as const;

    // The overhead run stops right over the panel's feeder opening, its end still open.
    const over = parts.connectorAt(ctx, panel.id, "feeder");
    const overhead = routes.along(ctx, { ...feeder, height: ft(10), points: [{ x: ft(0), y: over.y }, { x: over.x, y: over.y }] });

    // turnAtStart puts the elbow on that open end. With no points between, the conduit goes straight down into the panel.
    const drop = routes.along(ctx, { ...feeder, from: routes.atRunEnd(overhead.segment(1), "end"), turnAtStart: true, to: panel.connector("feeder"), points: [] });

    ctx.report("Drop", { piece: drop.segment(1), bendsAdded: 1 });
    ctx.label("Conduit dropped into a panel");
  },
});
