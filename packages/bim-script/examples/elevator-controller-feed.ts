// SPDX-License-Identifier: Apache-2.0
/**
 * An elevator fed through its controller, so the feeder ends outside the hoistway.
 *
 * The controller cabinet has a Line connection for the feeder and a Load connection for the conductors that go on to
 * the elevator. Two circuits record the relationship: panel to controller, and controller to elevator. The elevator's
 * load stays on the elevator and reaches the panel once, through the controller.
 *
 * The elevator machine here is a stand-in with a made-up 20 kVA load. The cabinet size is for coordination. The
 * script doesn't place the elevator's disconnecting means or check NEC 620: where the controller may stand, sight
 * lines, short-circuit ratings and shutdown are for the project. Run it: `npm run example -- elevator-controller-feed`.
 */
import { building, defineScript, equipment, parts, routes, units, type PlacedPart } from "@permitzip/bim-script";

const ft = units.ft;
const at = (x: number, y: number) => ({ x: ft(x), y: ft(y) });

export default defineScript({
  kind: "layout",
  reads: { all: true },
  parameters: {},
  run(ctx) {
    const level = building.level(ctx, { name: "Sample machine room", elevation: ft(0) });
    const panel = equipment.place(ctx, { level, type: "builtin:panelboard-225-480@3", at: at(0, 0), rotationDeg: 90, mark: "H1", values: { panel_name: "H1" } });
    const controller = equipment.place(ctx, { level, type: "builtin:elevator-controller-480@1", at: at(14, 6), rotationDeg: 90, mark: "EC-1", values: { panel_name: "EC-1", serves: "ELEV-1" } });
    const machine = equipment.place(ctx, { level, type: "builtin:equipment-connection-3p@2", at: at(24, 12), mark: "ELEV-1", values: { voltage: 480, load: 20_000 } });
    const system = { id: "sample-elevator", kind: "power", name: "Sample elevator power" } as const;

    const feed = (id: string, from: PlacedPart, to: PlacedPart, into: string, heightFt: number, route: Pick<Parameters<typeof routes.along>[1], "from" | "points">, positions?: number[]) => {
      const run = routes.along(ctx, { id, level, domain: "conduit", system, size: routes.conduit(units.in(1.5), "emt"), height: ft(heightFt), to: routes.atConnector(to.id, into), ...route });
      ctx.edit({ type: "create_service_link", linkId: `${id}-circuit`, sourceId: from.id, ...(positions ? { positions } : {}), members: [{ elementId: to.id, connector: into }], electrical: { ratingA: 60 } });
      routes.assignServiceRuns(ctx, `${id}-circuit`, [run.segment(1)]);
    };
    // The panel's one connection is its own supply, so the feeder starts above the panel.
    const line = parts.connectorAt(ctx, controller.id, "line"), load = parts.connectorAt(ctx, controller.id, "load"), power = parts.connectorAt(ctx, machine.id, "power");
    feed("sample-elev-feeder", panel, controller, "line", 10, { points: [at(0, 0), { x: line.x, y: ft(0) }] }, [1, 3, 5]);
    feed("sample-elev-load", controller, machine, "power", 11, { from: routes.atConnector(controller.id, "load"), points: [{ x: power.x, y: load.y }] });

    ctx.report("Controller", { line: parts.connectorAt(ctx, controller.id, "line").joinedTo, load: parts.connectorAt(ctx, controller.id, "load").joinedTo });
    ctx.label("Elevator fed through a controller outside the hoistway");
  },
});
