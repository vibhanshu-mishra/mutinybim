import { gridLocationOf, memberSectionOutline, paperLengthText, sectionOutlineBox, type BimElement, type Column, type ModelState, type UnitSystem } from "@permitzip/bim-kernel";
import { frameSupportsOf, sectionNameOf, type FrameFooting } from "./frame";
import { foundationCandidates, foundationPad } from "./load-path";

/**
 * Which footing a column stands on, and what the column's own key says.
 *
 * Which footing a column stands on:
 * 1. the footing the engineer named on the column (`struct.footing`, an element id), when it exists; else
 * 2. the unique supporting pad, directly or through a pedestal, by the load path’s bearing test, or
 * 3. no answer: "none" when nothing is under it, "ambiguous" when two or more footings qualify. Proximity alone
 *    is never enough, and an ambiguous column is left for a person to settle.
 *
 * The footing prints its own key off its own edge, so the column's key never repeats it.
 */

export type FootingChoice =
  | { readonly kind: "ok"; readonly footingId: string; readonly how: "named" | "geometry" }
  | { readonly kind: "none" }
  | { readonly kind: "ambiguous"; readonly candidateIds: readonly string[] }
  | { readonly kind: "named_missing"; readonly name: string };

const own = (el: BimElement, key: string): unknown => (el as { readonly values?: Readonly<Record<string, unknown>> }).values?.[key];
const textOf = (v: unknown): string => (typeof v === "string" ? v.trim() : "");

/** The footings that could be under a column by the load path's own test. */
export function footingCandidates(model: Pick<ModelState, "elements">, columnId: string): readonly FrameFooting[] {
  const supports = frameSupportsOf(model);
  const col = supports.columnById.get(columnId);
  if (!col) return [];
  return foundationCandidates(supports.footings, col);
}

export function footingFor(model: Pick<ModelState, "elements">, column: BimElement): FootingChoice {
  const named = textOf(own(column, "struct.footing"));
  if (named) {
    const f = model.elements[named];
    return f?.kind === "component" && !("deleted" in f && f.deleted) && foundationPad(frameSupportsOf(model).footings, named) ? { kind: "ok", footingId: named, how: "named" } : { kind: "named_missing", name: named };
  }
  const found = footingCandidates(model, column.id);
  if (found.length === 1 && found[0]) return { kind: "ok", footingId: found[0].id, how: "geometry" };
  if (found.length > 1) return { kind: "ambiguous", candidateIds: found.map((f) => f.id) };
  return { kind: "none" };
}

/** A rolled steel shape by name: `W10X33`, `HP12X53`, `HSS6X6X1/4`, `PIPE4STD`. */
const STEEL_NAME = /^(?:W|HP|HSS|PIPE)\s*\d/i;

/** Steel by its material or class, or by the section it names: a column drawn without either still says `W10X33`. */
const isSteelColumn = (elements: ModelState["elements"], el: Column): boolean =>
  el.material === "steel" || el.classId === "struct.column_steel" || STEEL_NAME.test(sectionNameOf(elements, el) ?? "");

/** A column drawn round: every corner of its own outline is the same distance from the middle. */
function roundDiameterMm(el: Column): number | null {
  const ring = memberSectionOutline(el);
  if (!ring || ring.length < 12) return null;
  const { minX, maxX, minY, maxY } = sectionOutlineBox(ring);
  const r = (maxX - minX) / 2;
  const centre = { x: (minX + maxX) / 2, y: (minY + maxY) / 2 };
  return ring.every((p) => Math.abs(Math.hypot(p.x - centre.x, p.y - centre.y) - r) <= r * 0.02) ? 2 * r : null;
}

/** One side of a column with no unit on it, as a section name gives it: `24`, `17 1/2`, or `600` in a metric model. */
const sideText = (mm: number, units: UnitSystem): string => paperLengthText(mm, units).replace(/\s*(?:"|mm)$/, "");

/**
 * A column's size, the only name a drawing gives it: a steel or wood column's section (`W10X33`, `HSS6X6X1/4`), and a
 * concrete column's width by depth (`24x24`, or `24 DIA` for a round one). A steel column with no section has no size to
 * print: its width and depth are only the box round a shape nobody named.
 */
export function columnSizeText(elements: ModelState["elements"], el: BimElement, units: UnitSystem = "imperial"): string {
  if (el.kind !== "column") return "";
  const section = sectionNameOf(elements, el);
  if (isSteelColumn(elements, el)) return section ?? "";
  if (section && el.material !== "concrete") return section;
  const round = roundDiameterMm(el);
  if (round !== null) return `${sideText(round, units)} DIA`;
  const { x, y } = el.size;
  return x > 0 && y > 0 && Number.isFinite(x + y) ? `${sideText(x, units)}x${sideText(y, units)}` : "";
}

/**
 * A column key's two lines: its size, then a steel column's base plate mark with any comment typed for it
 * (`BP9 - 65 KSI`). The comment is the column's grade note, then its foundation note; without a base plate mark the
 * comment stands alone, and with neither nothing prints. A plate's dimensions stay in the base plate schedule.
 */
export function columnKeyLines(elements: ModelState["elements"], column: BimElement, units: UnitSystem = "imperial"): { readonly section: string; readonly plate: string } {
  const plate = column.kind === "column" && isSteelColumn(elements, column) ? textOf(own(column, "struct.base_plate")) : "";
  return { section: columnSizeText(elements, column, units), plate: [plate, textOf(own(column, "struct.grade_note")), textOf(own(column, "struct.base_note"))].filter(Boolean).join(" - ") };
}

/**
 * A column's mark, for a tag that asks for one: the grid intersection it stands on, `C1A` at lines 1 and A. It is read
 * from the grid each time, so it follows a moved column or a renamed line, and a mark typed on the column plays no
 * part. Off an intersection (no crossing within the column's own body) it has none: the nearest one would name another
 * column's place. Two labels that would run together keep a dash, `C1-12`.
 */
export function columnGridMark(elements: ModelState["elements"], el: BimElement): string {
  if (el.kind !== "column") return "";
  const crossing = gridLocationOf(elements, el);
  if (!crossing || Math.hypot(crossing.point.x - el.position.x, crossing.point.y - el.position.y) > Math.hypot(el.size.x, el.size.y) / 2) return "";
  const [a, b] = crossing.labels;
  const runTogether = (/\d$/.test(a) && /^\d/.test(b)) || (/\p{L}$/u.test(a) && /^\p{L}/u.test(b));
  return `C${a}${runTogether ? "-" : ""}${b}`;
}

const SIZE_FIELDS = ["size", "section", "struct.section"] as const;

/**
 * What a column tag's fields read when somebody set it to show the mark and the size: the grid mark, the size, and
 * `base_plate` for the line under it. Null for a tag that doesn't name both: a column is labelled by its size alone.
 */
export function askedColumnTagFields(elements: ModelState["elements"], el: BimElement, units: UnitSystem, named: ReadonlySet<string>): Readonly<Record<string, string>> | null {
  if (!named.has("mark") || !SIZE_FIELDS.some((f) => named.has(f))) return null;
  const { section, plate } = columnKeyLines(elements, el, units);
  return { mark: columnGridMark(elements, el), ...Object.fromEntries(SIZE_FIELDS.map((f) => [f, section])), base_plate: plate };
}
