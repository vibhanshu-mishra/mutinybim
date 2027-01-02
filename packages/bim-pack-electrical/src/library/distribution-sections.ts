import type { LibraryEntry, ParamDef, PartConnector, PartPrimitive } from "@permitzip/bim-kernel";
import { ELECTRICAL_MATERIAL } from "../materials";

/**
 * A distribution section for a switchboard lineup: one place for the incoming bus or feeder and six separate
 * places for outgoing feeders. A connector takes one conduit, so gear with a single connector can't take a second.
 *
 * The cabinet size is a starting size for coordination and the connection points are spread over its top. Neither
 * is a manufacturer's. The bus rating, short-circuit rating and breaker positions have no defaults, so they read
 * as not given until the project enters them.
 */
const IN = 25.4;
export const FEEDERS_PER_SECTION = 6;
/** Where each feeder leaves, as a share of the width and depth: two rows of three, clear of the incoming side. */
const COLUMNS = [-0.1, 0.125, 0.35] as const;
const ROWS = [0.3, 0.7] as const;

const length = (name: string, label: string): ParamDef => ({ name, label, kind: "length", unit: "mm", min: 1 });
const top = (id: string, label: string, across: number, back: number, out: boolean): PartConnector => ({
  id, label, domain: "electrical", systemKind: "power", shape: "none",
  position: [{ param: "width", scale: across }, { param: "depth", scale: back }, { param: "height" }], direction: [0, 0, 1],
  voltage: { param: "voltage" }, poles: 3, flow: 0, flowDirection: out ? "out" : "in", role: out ? "source" : "load",
});

function geometry(): PartPrimitive[] {
  const finish = ELECTRICAL_MATERIAL.switchgearAnsi61, steel = ELECTRICAL_MATERIAL.emtConduit;
  return [
    { kind: "box", center: [0, { param: "depth", scale: 0.5 }, 38], size: [{ param: "width" }, { param: "depth" }, 76], material: ELECTRICAL_MATERIAL.rmcConduit },
    { kind: "box", center: [0, { param: "depth", scale: 0.5, add: 6 }, { param: "height", scale: 0.5, add: 38 }], size: [{ param: "width" }, { param: "depth", add: -12 }, { param: "height", add: -76 }], material: finish },
    { kind: "box", center: [0, 8, { param: "height", scale: 0.5, add: 38 }], size: [{ param: "width", add: -40 }, 8, { param: "height", scale: 0.86 }], material: finish },
    // A door over each row of breakers, so the section reads apart from the main section beside it.
    ...[0.24, 0.42, 0.6, 0.78].map((level): PartPrimitive => ({ kind: "box", center: [0, 2, { param: "height", scale: level }], size: [{ param: "width", scale: 0.8 }, 4, { param: "height", scale: 0.14 }], material: steel })),
  ];
}

const section = (version: string, voltage: 208 | 480): LibraryEntry => ({
  id: `builtin:switchboard-distribution-section-${voltage}@1`,
  definition: {
    familyName: "Switchboard distribution section",
    typeName: voltage === 208 ? "208Y/120V, six feeders" : "480Y/277V, six feeders",
    category: "electrical_equipment",
    description: "A section for the feeders of a switchboard or switchgear lineup. Each of its six outgoing feeders has its own connection. Enter the bus rating, short-circuit rating and breaker positions, and set the size, from the project's equipment.",
    typeParams: [
      length("width", "Width"), length("height", "Height"), length("depth", "Depth"),
      { name: "voltage", label: "Voltage", kind: "number", unit: "v", min: 1 }, { name: "phases", label: "Phases", kind: "choice", choices: ["3"] },
    ],
    typeValues: { width: 40 * IN, height: 90 * IN, depth: 36 * IN, voltage, phases: "3" },
    instanceParams: [
      { name: "panel_name", label: "Panel name", kind: "text" },
      { name: "bus_rating", label: "Bus rating", kind: "number", unit: "a", min: 0 },
      { name: "circuits", label: "Breaker positions", kind: "number", unit: "count", min: 0 },
      { name: "aic", label: "Short-circuit rating", kind: "number", unit: "a", min: 0 },
    ],
    connectors: [
      top("line", "Incoming bus or feeder", -0.375, 0.5, false),
      ...ROWS.flatMap((back, row) => COLUMNS.map((across, column) => top(`feeder_${row * COLUMNS.length + column + 1}`, `Feeder ${row * COLUMNS.length + column + 1}`, across, back, true))),
    ],
    geometry: geometry(),
    symbol: [{ kind: "rect", center: [0, { param: "depth", scale: 0.5 }], size: [{ param: "width" }, { param: "depth" }], fill: "mask", pen: "medium" }, { kind: "text", at: [0, { param: "depth", scale: 0.5 }], text: "DIST", heightMm: 200 }],
    tagFields: ["panel_name"],
    source: { kind: "builtin", libraryVersion: version },
  },
});

export const distributionSections = (version: string): LibraryEntry[] => [section(version, 480), section(version, 208)];
