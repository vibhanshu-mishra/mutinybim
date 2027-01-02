// SPDX-License-Identifier: Apache-2.0
import { builtinPartType, partConnector, type Command, type ModelState } from "@permitzip/bim-kernel";
import { showcaseTable } from "./showcase-table";

/**
 * E-160 (#353): a library distribution section, turned a quarter, with a conduit on Feeder 1 and one on Feeder 2.
 * Synthetic, in its own group, shown only on E-160. Its ratings are left out because nobody has given them.
 */
export const SWITCHGEAR_FEEDERS = { sheetId: "sheet-e160", viewId: "view-e160-plan", groupId: "group-e160", gearId: "e160-gear", panels: ["e160-h1", "e160-h2"] } as const;
const { sheetId, viewId, groupId, gearId, panels } = SWITCHGEAR_FEEDERS;
const at = (x: number, y: number) => ({ x: 520_000 + x, y: 600_000 + y });
const SYSTEM = { id: "sys-e160-feeders", kind: "power" as const, name: "Sample feeders (E-160)" };

const place = (partId: string, typeId: string, mark: string, x: number, y: number): Command => {
  const partType = builtinPartType(typeId);
  if (!partType) throw new Error(`Showcase E-160: ${typeId} isn't in the library`);
  return { type: "place_part", partId, typeId, partType: partType.definition, levelId: "L1", position: at(x, y), offsetMm: 0, rotationDeg: 90, mark, values: { panel_name: mark } };
};

export function showcaseSwitchgearFeeders(): readonly Command[] {
  return [
    place(gearId, "builtin:switchboard-distribution-section-480@1", "MDS-1", 0, 0),
    ...panels.map((id, i) => place(id, "builtin:panelboard-225-480@3", `HF-${i + 1}`, 5000, 2400 + 1800 * i)),
  ];
}

/** One conduit per panel, once the parts stand in the model: both ends are read from them. */
export function showcaseSwitchgearFeederRuns(model: ModelState): readonly Command[] {
  const spot = (id: string, port: string) => {
    const part = model.elements[id], type = part?.kind === "part" ? model.elements[part.typeId] : undefined;
    const c = part?.kind === "part" && type?.kind === "part_type" ? partConnector(part, type, port) : null;
    if (!c) throw new Error(`Showcase E-160: ${id} has no ${port}`);
    return c.position;
  };
  return panels.map((id, i): Command => ({
    type: "route_run", idPrefix: `e160-feeder-${i + 1}`, levelId: "L1", domain: "conduit", system: SYSTEM, size: { shape: "conduit", tradeSizeMm: 50.8, conduitType: "emt" }, elevationMm: 3000 + 300 * i,
    points: [{ x: spot(id, "feeder").x, y: spot(gearId, `feeder_${i + 1}`).y }],
    from: { kind: "part", partId: gearId, connectorId: `feeder_${i + 1}` }, to: { kind: "part", partId: id, connectorId: "feeder" },
  }));
}

export function showcaseSwitchgearFeedersSheet(model: ModelState): readonly Command[] {
  const gear = model.elements[gearId], taken = gear?.kind === "part" ? gear.links ?? {} : {};
  const ids = Object.values(model.elements).filter((el) => el.id.startsWith("e160-")).map((el) => el.id);
  return [
    { type: "create_group", groupId, name: "E-160 Switchgear feeders", description: "Synthetic gear shown only on E-160.", defaultVisibility: "hide" },
    { type: "assign_elements_to_group", ids, groupId },
    {
      type: "create_view", viewId, name: "Two feeders from one section", viewType: "floor_plan", crop: { min: at(-2200, -1400), max: at(6200, 5400) },
      props: { level: "Level 1", scale: 48, discipline: "electrical", groupDisplay: { [groupId]: "show" } },
    },
    { type: "create_sheet", sheetId, number: "E-160", name: "SWITCHGEAR FEEDERS", discipline: "electrical", group: "Electrical", sortOrder: 160, titleBlock: "ansi_b_mutinybim" },
    { type: "place_viewport", viewportId: "vp-e160-plan", sheetId, viewId, center: { x: 110, y: 110 }, scale: 48 },
    showcaseTable(sheetId, "note-e160-ends", 2.4, 200, 40, 145, "MDS-1 CONNECTIONS, READ FROM THE MODEL", [
      "Connection | Conduit",
      ...["line", ...[1, 2, 3, 4, 5, 6].map((n) => `feeder_${n}`)].map((port, n) => `${n === 0 ? "Incoming bus or feeder" : `Feeder ${n}`} | ${taken[port] ? "Joined" : "Open"}`),
      "Bus and short-circuit ratings | Not given",
    ]),
  ];
}
