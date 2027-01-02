// SPDX-License-Identifier: Apache-2.0
import { elementsOfKind, levelOf, type BimElement, type UnitSystem, type Vec2 } from "@permitzip/bim-kernel";
import { floorFramingOf } from "../wood-floor/floor-framing-from-model";
import { isFloorFraming } from "../wood-floor/floor-framing-settings";
import { roofFramingOf } from "../wood-roof/roof-framing-from-model";
import { isRoofFraming } from "../wood-roof/roof-framing-settings";
import type { PanelConnection } from "./panel-connections";
import type { PanelCheck } from "./panel-construction";

/**
 * Which way the framed joists and rafters at a braced wall panel run, against
 * what is stated for its connections. Only a disagreement is reported: where
 * nothing is framed there, or members run both ways or at an angle, the model
 * says nothing and the statement stands. Rim, blocking and nailing are not read.
 */
type Elements = Readonly<Record<string, BimElement>>;
type Run = "parallel" | "perpendicular";
type Segment = readonly [Vec2, Vec2];
/** How near in plan a member comes to the wall's line to be at it. */
const NEAR_MM = 300;
/** How far over a wall's height the level it carries may be: the joists' own depth and the plates. */
const STORY_SLACK_MM = 600;

const sub = (a: Vec2, b: Vec2) => ({ x: a.x - b.x, y: a.y - b.y });
function distance(p: Vec2, [a, b]: Segment): number {
  const d = sub(b, a), l2 = d.x * d.x + d.y * d.y;
  const t = l2 ? Math.max(0, Math.min(1, ((p.x - a.x) * d.x + (p.y - a.y) * d.y) / l2)) : 0;
  return Math.hypot(p.x - a.x - d.x * t, p.y - a.y - d.y * t);
}
const apart = (m: Segment, w: Segment) => {
  const side = (a: Vec2, b: Vec2, p: Vec2) => (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x);
  const crosses = side(m[0], m[1], w[0]) * side(m[0], m[1], w[1]) < 0 && side(w[0], w[1], m[0]) * side(w[0], w[1], m[1]) < 0;
  return crosses ? 0 : Math.min(distance(m[0], w), distance(m[1], w), distance(w[0], m), distance(w[1], m));
};

/** The one way every member near the wall runs, or null. */
export function runOf(members: readonly Segment[], wall: Segment): Run | null {
  const w = sub(wall[1], wall[0]), wl = Math.hypot(w.x, w.y);
  const ways = new Set<Run | null>();
  for (const m of members) {
    const d = sub(m[1], m[0]), l = Math.hypot(d.x, d.y);
    if (!l || !wl || apart(m, wall) > NEAR_MM) continue;
    const cos = Math.abs((d.x * w.x + d.y * w.y) / (l * wl));
    ways.add(cos > 0.94 ? "parallel" : cos < 0.34 ? "perpendicular" : null);
  }
  const [only] = ways;
  return ways.size === 1 ? only ?? null : null;
}

/** The long centre line of a plan outline of four corners. */
const centreLine = (o: readonly Vec2[]): Segment | null => {
  const [a, b, c, d] = o;
  if (!a || !b || !c || !d) return null;
  const mid = (p: Vec2, q: Vec2) => ({ x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 });
  return Math.hypot(b.x - a.x, b.y - a.y) >= Math.hypot(d.x - a.x, d.y - a.y) ? [mid(a, d), mid(b, c)] : [mid(a, b), mid(d, c)];
};

export function framingDirectionChecks(elements: Elements, wall: BimElement, stated: PanelConnection | undefined, reads: string[], units?: UnitSystem): readonly PanelCheck[] {
  if (!stated || wall.kind !== "wall") return [];
  const here = levelOf(elements, wall);
  if (!here) return [];
  // The floor over the wall need not be on the very next level: a level between them may hold nothing.
  const reach = here.elevationMm + wall.height + STORY_SLACK_MM;
  const above = elementsOfKind(elements, "level").flatMap((l) => (l.kind === "level" && l.elevationMm > here.elevationMm && l.elevationMm <= reach ? [l] : [])).sort((a, b) => a.elevationMm - b.elevationMm);
  const components = elementsOfKind(elements, "component");
  const line: Segment = [wall.start, wall.end];
  const joists = (level: string): Segment[] => components.filter((c) => isFloorFraming(c) && levelOf(elements, c)?.id === level).flatMap((c) => {
    reads.push(c.id);
    return (floorFramingOf(elements, c, units)?.members ?? []).flatMap((m) => { const s = m.role === "joist" || m.role === "tail_joist" ? centreLine(m.outline) : null; return s ? [s] : []; });
  });
  const rafters = (): Segment[] => components.filter(isRoofFraming).flatMap((c) => {
    reads.push(c.id);
    return (roofFramingOf(elements, c, units)?.members ?? []).flatMap((m) => (m.role === "rafter" ? [[m.a, m.b] as const] : []));
  });
  const out: PanelCheck[] = [];
  const compare = (key: string, what: string, said: Run, framed: Run | null, clause: string) => {
    if (framed && framed !== said) out.push({ group: "detailing", key, what, need: "stated as framed", have: `stated ${said}, framed ${framed}`, from: "model", status: "not_met", clause });
  };
  if (stated.bottom?.to === "floor") compare("bottom-framed", "joists under the panel", stated.bottom.joists, runOf(joists(here.id), line), "R602.10.8");
  if (stated.top?.to === "floor") {
    const over = above.map((l) => joists(l.id)).find((m) => m.some((s) => apart(s, line) <= NEAR_MM)) ?? [];
    compare("top-framed", "joists over the panel", stated.top.joists, runOf(over, line), "R602.10.8");
  }
  if (stated.top?.to === "roof") compare("top-framed", "rafters over the panel", stated.top.rafters, runOf(rafters(), line), "R602.10.8.2");
  return out;
}
