import type { Dim, LibraryEntry, ParamDef, PartConnector } from "@permitzip/bim-kernel";
import { ELECTRICAL_MATERIAL } from "../materials";

/**
 * An elevator controller cabinet: a place outside the hoistway for the elevator's feeder to end, with a separate
 * connection for the conductors that go on to the machine or car.
 *
 * It passes one supply through (`device_role: "motor_controller"`), so the elevator's load is read from the
 * elevator and counted once. The cabinet size and connection points are a start for coordination, not a
 * manufacturer's. Current, short-circuit rating and load have no defaults: they read as not given until entered.
 */
const IN = 25.4;
const length = (name: string, label: string): ParamDef => ({ name, label, kind: "length", unit: "mm", min: 1 });
const top = (id: string, label: string, across: number, out: boolean): PartConnector => ({
  id, label, domain: "electrical", systemKind: "power", shape: "none",
  position: [{ param: "width", scale: across }, { param: "depth", scale: 0.5 }, { param: "height" }], direction: [0, 0, 1],
  voltage: { param: "voltage" }, poles: 3, flow: 0, flowDirection: out ? "out" : "in", role: out ? "source" : "load",
});

const controller = (version: string, voltage: 208 | 480): LibraryEntry => {
  const middle: Dim = { param: "depth", scale: 0.5 };
  return {
    id: `builtin:elevator-controller-${voltage}@1`,
    definition: {
      familyName: "Elevator controller",
      typeName: `${voltage} V, three-phase`,
      category: "electrical_equipment",
      description: "The cabinet an elevator's feeder ends at, placed in the machine room, control room or control space. Feed its Line connection, then feed the elevator from it. Set the size and enter the ratings from the elevator maker's drawings. The elevator's disconnecting means is a separate part.",
      typeParams: [
        length("width", "Width"), length("height", "Height"), length("depth", "Depth"),
        { name: "voltage", label: "Voltage", kind: "number", unit: "v", min: 1 }, { name: "phases", label: "Phases", kind: "choice", choices: ["3"] },
        { name: "device_role", label: "Equipment role", kind: "choice", choices: ["motor_controller"] },
      ],
      typeValues: { width: 36 * IN, height: 72 * IN, depth: 16 * IN, voltage, phases: "3", device_role: "motor_controller" },
      instanceParams: [
        { name: "panel_name", label: "Name", kind: "text" },
        { name: "serves", label: "Elevator served", kind: "text" },
        { name: "rated_current", label: "Rated current", kind: "number", unit: "a", min: 0 },
        { name: "sccr", label: "Short-circuit current rating", kind: "number", unit: "a", min: 0 },
      ],
      connectors: [top("line", "Line (feeder)", -0.25, false), top("load", "Load (elevator)", 0.25, true)],
      hosting: "floor",
      geometry: [
        { kind: "box", center: [0, middle, { param: "height", scale: 0.5 }], size: [{ param: "width" }, { param: "depth" }, { param: "height" }], material: ELECTRICAL_MATERIAL.switchgearAnsi61 },
        { kind: "box", center: [0, 4, { param: "height", scale: 0.5 }], size: [{ param: "width", scale: 0.92 }, 8, { param: "height", scale: 0.92 }], material: ELECTRICAL_MATERIAL.emtConduit },
      ],
      symbol: [{ kind: "rect", center: [0, middle], size: [{ param: "width" }, { param: "depth" }], fill: "mask", pen: "medium" }, { kind: "text", at: [0, middle], text: "EC", heightMm: 180 }],
      tagFields: ["panel_name"],
      source: { kind: "builtin", libraryVersion: version },
    },
  };
};

export const motorControllers = (version: string): LibraryEntry[] => [controller(version, 480), controller(version, 208)];
