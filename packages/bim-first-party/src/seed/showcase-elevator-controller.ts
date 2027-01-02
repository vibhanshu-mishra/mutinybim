// SPDX-License-Identifier: Apache-2.0
import { builtinPartType, partConnector, type Command, type ModelState } from "@permitzip/bim-kernel";
import { showcaseTable } from "./showcase-table";

/**
 * E-161 (#354): an elevator fed through a controller outside the hoistway. Synthetic, in its own group, shown only on
 * E-161. The elevator machine is a stand-in with a made-up load.
 */
export const ELEVATOR_CONTROLLER = { sheetId: "sheet-e161", viewId: "view-e161-plan", groupId: "group-e161", panel: "e161-panel", controller: "e161-controller", machine: "e161-machine" } as const;
const { sheetId, viewId, groupId, panel, controller, machine } = ELEVATOR_CONTROLLER;
const at = (x: number, y: number) => ({ x: 560_000 + x, y: 600_000 + y });
const SYSTEM = { id: "sys-e161-elevator", kind: "power" as const, name: "Sample elevator power (E-161)" };

const place = (partId: string, typeId: string, mark: string, x: number, y: number, rotationDeg: number, values: Readonly<Record<string, string | number>>): Command => {
  const partType = builtinPartType(typeId);
  if (!partType) throw new Error(`Showcase E-161: ${typeId} isn't in the library`);
  return { type: "place_part", partId, typeId, partType: partType.definition, levelId: "L1", position: at(x, y), offsetMm: 0, rotationDeg, mark, values: { ...values } };
};

export function showcaseElevatorController(): readonly Command[] {
  return [
    place(panel, "builtin:panelboard-225-480@3", "H-E161", 0, 0, 90, { panel_name: "H-E161" }),
    place(controller, "builtin:elevator-controller-480@1", "C1", 3600, 1500, 90, { panel_name: "C1", serves: "E1" }),
    place(machine, "builtin:equipment-connection-3p@2", "E1", 6000, 3600, 0, { voltage: 480, load: 20_000 }),
  ];
}

/** Both circuits and their conduits, once the parts stand in the model. */
export function showcaseElevatorControllerRuns(model: ModelState): readonly Command[] {
  const spot = (id: string, port: string) => {
    const part = model.elements[id], type = part?.kind === "part" ? model.elements[part.typeId] : undefined;
    const c = part?.kind === "part" && type?.kind === "part_type" ? partConnector(part, type, port) : null;
    if (!c) throw new Error(`Showcase E-161: ${id} has no ${port}`);
    return c.position;
  };
  const conduit = { type: "route_run", levelId: "L1", domain: "conduit", system: SYSTEM, size: { shape: "conduit", tradeSizeMm: 38.1, conduitType: "emt" } } as const;
  const line = spot(controller, "line"), load = spot(controller, "load"), power = spot(machine, "power");
  return [
    { ...conduit, idPrefix: "e161-feeder", elevationMm: 3000, points: [at(0, 0), { x: line.x, y: at(0, 0).y }], to: { kind: "part", partId: controller, connectorId: "line" } },
    { ...conduit, idPrefix: "e161-load", elevationMm: 3300, points: [{ x: power.x, y: load.y }], from: { kind: "part", partId: controller, connectorId: "load" }, to: { kind: "part", partId: machine, connectorId: "power" } },
    { type: "create_service_link", linkId: "e161-c1", sourceId: panel, positions: [1, 3, 5], members: [{ elementId: controller, connector: "line" }], electrical: { ratingA: 60 } },
    { type: "create_service_link", linkId: "e161-c2", sourceId: controller, members: [{ elementId: machine, connector: "power" }], electrical: { ratingA: 60 } },
  ];
}

export function showcaseElevatorControllerSheet(model: ModelState): readonly Command[] {
  const part = model.elements[controller], joined = part?.kind === "part" ? part.links ?? {} : {};
  const ids = Object.values(model.elements).filter((el) => el.id.startsWith("e161-") && el.kind !== "service_link").map((el) => el.id);
  return [
    { type: "create_group", groupId, name: "E-161 Elevator controller", description: "Synthetic gear shown only on E-161.", defaultVisibility: "hide" },
    { type: "assign_elements_to_group", ids, groupId },
    {
      type: "create_view", viewId, name: "Elevator fed through its controller", viewType: "floor_plan", crop: { min: at(-1200, -1200), max: at(7400, 4800) },
      props: { level: "Level 1", scale: 48, // The conduit size would print over the circuit\'s name at the elevator.
        hideDrafting: ["run_labels"], discipline: "electrical", groupDisplay: { [groupId]: "show" } },
    },
    { type: "create_sheet", sheetId, number: "E-161", name: "ELEVATOR CONTROLLER", discipline: "electrical", group: "Electrical", sortOrder: 161, titleBlock: "ansi_b_mutinybim" },
    { type: "place_viewport", viewportId: "vp-e161-plan", sheetId, viewId, center: { x: 110, y: 115 }, scale: 48 },
    showcaseTable(sheetId, "note-e161-ends", 2.4, 214, 40, 130, "CONTROLLER C1, READ FROM THE MODEL", [
      "Item | Value",
      `Feeder to line side | ${joined.line ? "Joined" : "Open"}`,
      `Load side to elevator | ${joined.load ? "Joined" : "Open"}`,
      "Short-circuit rating | Not given",
      "Disconnecting means | Not placed",
      "NEC 620 rules | Not checked",
    ]),
  ];
}
