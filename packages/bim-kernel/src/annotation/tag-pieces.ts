import { fieldProviderRegistry } from "../fields/providers";
import { planPiecesOf, type PlanPiece } from "../registry/class-plan-graphics-point";
import type { BimElement, ModelState, Vec2 } from "../types";
import type { TagPiece } from "./annotations";

/**
 * A tag on one piece of a layout: a joist its floor framing worked out, which
 * is drawn and is not an element of its own. The layout names its pieces by
 * keys, and numbers them again when it is laid again, so a key alone could
 * come to mean another piece. A tag keeps the key and where the piece stood.
 * It reads the piece only while both still agree. Otherwise it names nothing,
 * prints "?" and is reported: it is never moved to whatever piece took the key
 * or the place.
 */

type Elements = Readonly<Record<string, BimElement>>;
type Model = Pick<ModelState, "elements">;

/** How far a piece may sit from where its tag last had it. Rounding is far under this, and two pieces are never this close. */
export const TAG_PIECE_REACH_MM = 10;
/** Pieces this far out of line are not the same piece: the sine of half a degree. */
const TURNED = Math.sin(Math.PI / 360);

const middle = (p: PlanPiece): Vec2 => ({ x: (p.a.x + p.b.x) / 2, y: (p.a.y + p.b.y) / 2 });
const round = (v: number): number => Math.round(v * 10) / 10;
const lengthOf = (p: PlanPiece): number => Math.hypot(p.b.x - p.a.x, p.b.y - p.a.y);

/** The pieces an element is laid out as, by its class. Empty for an element that is one thing. */
export const tagPiecesOf = (elements: Elements, elementId: string): readonly PlanPiece[] => {
  const el = elements[elementId];
  return !el || ("deleted" in el && el.deleted) ? [] : planPiecesOf(el, elements, fieldProviderRegistry());
};

/** What a new tag stores about a piece. */
export function tagPieceStamp(piece: PlanPiece): TagPiece {
  const [at, long] = [middle(piece), lengthOf(piece)];
  return {
    key: piece.key, role: piece.role, at: { x: round(at.x), y: round(at.y) },
    ...(long > 1 ? { dir: { x: Math.round(((piece.b.x - piece.a.x) / long) * 1e6) / 1e6, y: Math.round(((piece.b.y - piece.a.y) / long) * 1e6) / 1e6 } } : {}),
    ...(piece.frame ? { frame: { at: { x: round(piece.frame.at.x), y: round(piece.frame.at.y) }, shape: piece.frame.shape } } : {}),
  };
}

/** Where the piece should be now: with its layout, when that was moved whole and kept its shape, else where it was. */
function expected(stored: TagPiece, piece: PlanPiece): Vec2 | null {
  if (!stored.at) return null;
  if (!stored.frame || !piece.frame || stored.frame.shape !== piece.frame.shape) return stored.at;
  return { x: stored.at.x + piece.frame.at.x - stored.frame.at.x, y: stored.at.y + piece.frame.at.y - stored.frame.at.y };
}

function standsAt(stored: TagPiece, piece: PlanPiece): boolean {
  const at = expected(stored, piece);
  if (!at || stored.role !== piece.role) return false;
  const long = lengthOf(piece);
  if (long <= 1 || !stored.dir) return long <= 1 && !stored.dir && Math.hypot(piece.a.x - at.x, piece.a.y - at.y) <= TAG_PIECE_REACH_MM;
  const u = { x: (piece.b.x - piece.a.x) / long, y: (piece.b.y - piece.a.y) / long };
  if (Math.abs(u.x * stored.dir.y - u.y * stored.dir.x) > TURNED) return false;
  const v = { x: at.x - piece.a.x, y: at.y - piece.a.y };
  // Its middle still lies on it: it can be cut longer or shorter and be the same piece.
  const along = v.x * u.x + v.y * u.y;
  return Math.abs(v.x * u.y - v.y * u.x) <= TAG_PIECE_REACH_MM && along >= -TAG_PIECE_REACH_MM && along <= long + TAG_PIECE_REACH_MM;
}

export type TagPieceRead =
  | { readonly state: "found"; readonly piece: PlanPiece }
  /** `gone`: no piece has the key. `moved`: another piece has it now. `now`: the piece that stands where the tagged one did, to look at and never to use. */
  | { readonly state: "gone" | "moved"; readonly now: PlanPiece | null };

/** The piece a tag names, checked against where it stood. */
export function readTagPiece(model: Model, elementId: string, stored: TagPiece): TagPieceRead {
  const pieces = tagPiecesOf(model.elements, elementId);
  const own = pieces.find((p) => p.key === stored.key);
  if (own && standsAt(stored, own)) return { state: "found", piece: own };
  return { state: own ? "moved" : "gone", now: pieces.find((p) => standsAt(stored, p)) ?? null };
}

/** Why a tag no longer names its piece, in words; null while it does, and for a tag on a whole element. */
export function tagPieceProblem(model: Model, spec: { readonly elementId: string; readonly piece?: TagPiece }): string | null {
  if (!spec.piece) return null;
  const read = readTagPiece(model, spec.elementId, spec.piece);
  if (read.state === "found") return null;
  const why = read.state === "gone" ? `${spec.piece.key} is no longer in the layout` : `the layout was numbered again and ${spec.piece.key} is now another piece`;
  return `${why}${read.now ? `. ${read.now.key} stands where it was` : ""}`;
}
