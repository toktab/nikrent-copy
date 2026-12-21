import type { Material, Piece, SketchPath } from '../types';
import { pieceBounds } from './geometry';
import { joinLines } from './layoutSolver';
import { outwardSide, sidesFromNeighbours } from './sketchFill';

type Point = { x: number; y: number };

/**
 * One empty stretch of a drawn line, from the piece standing on it on one side
 * to the piece standing on it on the other - "corner to corner".
 *
 * The way the architect works (the user, 2026-10-31): draw the line, set the
 * corners by hand, then have the system fill between them one stretch at a
 * time, choosing a pattern for each. So a click on an empty part of a line
 * that already has pieces on it picks that part only, and the recommendation
 * tab fills that part only.
 */
export interface LineSpan {
  /** the drawn line that was clicked */
  pathId: string;
  /** the stretch, as a line of its own, in the line's own direction */
  points: Point[];
  /** which side of it the panels stand - the whole line's side, see below */
  side: 1 | -1;
  /**
   * The side that is გარე for this line - away from what it goes round. The
   * stretch can be turned to the other side by hand; this names the two.
   */
  outer: 1 | -1;
  /** its length along the line, cm */
  length: number;
  /** a whole side picked with Shift + click (legSpan), not an empty stretch between pieces */
  whole?: boolean;
  /**
   * a corner and a stretch of each leg (`cornerSpan`, the კუთხეები tab): what
   * was placed by hand on it always stays - the suggestions only fill round it
   * (the user, 2026-12-19)
   */
  corner?: boolean;
  /**
   * For a corner: the side inside its bend - where a შიდა კუთხე profile
   * stands. The კუთხეები tab works on that side first (the user, 2026-12-21);
   * it is the outline's inner side at an ordinary corner and its outer side
   * at a re-entrant one, which is why it is read from the bend, not the line.
   */
  inside?: 1 | -1;
}

/** Shorter than this between two pieces is a placing error, not a stretch to fill. */
const MIN_SPAN_CM = 2.5;
/** A stretch end this close to the 5 cm module is read as on it, cm - as the solver reads hand-placed pieces. */
const HAND_SNAP_CM = 1.5;
const onModule = (v: number) => {
  const m = Math.round(v / 5) * 5;
  return Math.abs(v - m) <= HAND_SNAP_CM ? m : v;
};

/** How close a piece has to come to a line to count as standing on it, cm. */
const TOUCH_CM = 0.6;

/**
 * The empty stretch of `pathId` around `at`, or null when there is nothing to
 * pick out: no piece on the line at all (the whole line is the stretch), or
 * `at` lands on a piece.
 *
 * Worked on the line as the fill sees it - lines that meet end to end joined
 * into one (`joinLines`), so a stretch carries on round a corner and across
 * the join of two drawn lines. Which side the panels go is read off that whole
 * line in the whole drawing and handed on, because a stretch on its own is an
 * open fragment whose winding says nothing.
 */
export function spanAt(
  pathId: string,
  at: Point,
  sketch: SketchPath[],
  pieces: Piece[],
  materials: Material[],
): LineSpan | null {
  const chains = joinLines(sketch);
  const index = chains.findIndex((c) => c.sources.includes(pathId));
  if (index < 0) return null;
  const chain = chains[index].path;
  const side = sidesFromNeighbours(
    chains.map((c) => c.path),
    { height: 300, includeCorners: true },
  )[index];

  const pts = chain.points;
  const closed = !!chain.closed && pts.length > 2;
  const legCount = closed ? pts.length : pts.length - 1;
  const legs: Array<{ a: Point; b: Point; s0: number; len: number }> = [];
  let total = 0;
  for (let i = 0; i < legCount; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    legs.push({ a, b, s0: total, len });
    total += len;
  }
  if (!(total > 0)) return null;

  // Where along the line the click is.
  let click = -1;
  let best = Infinity;
  for (const leg of legs) {
    if (!leg.len) continue;
    const t = Math.max(
      0,
      Math.min(1, ((at.x - leg.a.x) * (leg.b.x - leg.a.x) + (at.y - leg.a.y) * (leg.b.y - leg.a.y)) / leg.len ** 2),
    );
    const px = leg.a.x + (leg.b.x - leg.a.x) * t;
    const py = leg.a.y + (leg.b.y - leg.a.y) * t;
    const d = Math.hypot(at.x - px, at.y - py);
    if (d < best) {
      best = d;
      click = leg.s0 + t * leg.len;
    }
  }
  if (click < 0) return null;

  // What stands on it: every panel, filler and corner touching a leg, as
  // stretches of the line's length.
  const byId = new Map(materials.map((m) => [m.id, m]));
  const taken: Array<[number, number]> = [];
  for (const p of pieces) {
    const m = byId.get(p.materialId);
    if (!m || (m.category !== 'panel' && m.category !== 'filler' && m.category !== 'corner')) continue;
    const r = pieceBounds(p, m);
    for (const leg of legs) {
      const across = leg.a.y === leg.b.y;
      const along = leg.a.x === leg.b.x;
      if (!across && !along) continue;
      const c = across ? leg.a.y : leg.a.x;
      const lo = across ? r.y : r.x;
      const hi = across ? r.y + r.h : r.x + r.w;
      if (lo > c + TOUCH_CM || hi < c - TOUCH_CM) continue;
      // Along the leg, measured from its start in its own direction.
      const start = across ? leg.a.x : leg.a.y;
      const dir = across ? Math.sign(leg.b.x - leg.a.x) : Math.sign(leg.b.y - leg.a.y);
      const from = across ? r.x : r.y;
      const to = across ? r.x + r.w : r.y + r.h;
      const u0 = Math.max(0, Math.min((from - start) * dir, (to - start) * dir));
      const u1 = Math.min(leg.len, Math.max((from - start) * dir, (to - start) * dir));
      if (u1 - u0 > TOUCH_CM) taken.push([leg.s0 + u0, leg.s0 + u1]);
    }
  }
  if (!taken.length) return null;

  // A closed line goes round: the stretches are read twice over so one that
  // runs across the start is still found whole.
  const all = closed ? [...taken, ...taken.map(([a, b]): [number, number] => [a + total, b + total])] : taken;
  all.sort((p, q) => p[0] - q[0]);
  const at0 = closed && click < Math.min(...taken.map((t) => t[0])) ? click + total : click;
  if (all.some(([a, b]) => at0 >= a - TOUCH_CM && at0 <= b + TOUCH_CM)) return null;
  let lo = closed ? -Infinity : 0;
  let hi = closed ? Infinity : total;
  for (const [a, b] of all) {
    if (b <= at0) lo = Math.max(lo, b);
    if (a >= at0) hi = Math.min(hi, a);
  }
  if (!Number.isFinite(lo) || !Number.isFinite(hi) || hi - lo < MIN_SPAN_CM) return null;

  // The ends where the pieces either side stand, read onto the 5 cm module
  // when they are within a hand's error of it: his corner panel 1 cm off made
  // a 549 cm stretch that no set of parts closes, and the recommendation came
  // back empty (ნახაზი 4, 2026-11-01).
  const points = slice(legs, total, closed, lo, hi);
  const ends = [0, points.length - 1];
  for (const k of ends) points[k] = { x: onModule(points[k].x), y: onModule(points[k].y) };
  let length = 0;
  for (let i = 1; i < points.length; i++) {
    length += Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y);
  }
  const outer = outwardSide({ ...chain, perimeter: 'outer' });
  return { pathId, points, side, outer, length: Math.round(length * 10) / 10 };
}

/** The line between two lengths along it, its corners included. */
function slice(
  legs: Array<{ a: Point; b: Point; s0: number; len: number }>,
  total: number,
  closed: boolean,
  lo: number,
  hi: number,
): Point[] {
  const pointAt = (s: number): Point => {
    const t = closed ? ((s % total) + total) % total : s;
    for (const leg of legs) {
      if (t <= leg.s0 + leg.len + 1e-6) {
        const k = leg.len ? (t - leg.s0) / leg.len : 0;
        return { x: leg.a.x + (leg.b.x - leg.a.x) * k, y: leg.a.y + (leg.b.y - leg.a.y) * k };
      }
    }
    const last = legs[legs.length - 1];
    return { ...last.b };
  };
  const round = (p: Point) => ({ x: Math.round(p.x * 10) / 10, y: Math.round(p.y * 10) / 10 });
  const out: Point[] = [round(pointAt(lo))];
  // Every corner strictly inside the stretch, going round as often as needed.
  const turns = closed ? [0, total] : [0];
  const corners: number[] = [];
  for (const base of turns) for (const leg of legs) corners.push(base + leg.s0);
  for (const s of corners.sort((a, b) => a - b)) {
    if (s > lo + 1e-6 && s < hi - 1e-6) out.push(round(pointAt(s)));
  }
  out.push(round(pointAt(hi)));
  return out;
}

/** The stretch as a line the solver can fill - with its side fixed. */
export function spanPath(span: LineSpan): SketchPath {
  return { id: `span:${span.pathId}`, points: span.points };
}

/**
 * One whole side of a drawn line - the leg nearest `at`, corner to corner -
 * as a stretch of its own, whatever stands on it.
 *
 * Shift + click on a side (the user, 2026-12-12): "give me the recommendation
 * for only that side". Unlike `spanAt` it does not stop at pieces already
 * there - the side is the question, and the recommendation replaces what is on
 * it. The panels' side is the whole line's, read as `spanAt` reads it.
 */
export function legSpan(
  pathId: string,
  at: Point,
  sketch: SketchPath[],
): LineSpan | null {
  const chains = joinLines(sketch);
  const index = chains.findIndex((c) => c.sources.includes(pathId));
  if (index < 0) return null;
  const chain = chains[index].path;
  const side = sidesFromNeighbours(
    chains.map((c) => c.path),
    { height: 300, includeCorners: true },
  )[index];
  const pts = chain.points;
  const closed = !!chain.closed && pts.length > 2;
  const legCount = closed ? pts.length : pts.length - 1;
  let best: { a: Point; b: Point } | null = null;
  let bestD = Infinity;
  for (let i = 0; i < legCount; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    const len2 = (b.x - a.x) ** 2 + (b.y - a.y) ** 2;
    if (!len2) continue;
    const t = Math.max(0, Math.min(1, ((at.x - a.x) * (b.x - a.x) + (at.y - a.y) * (b.y - a.y)) / len2));
    const d = Math.hypot(at.x - (a.x + (b.x - a.x) * t), at.y - (a.y + (b.y - a.y) * t));
    if (d < bestD) {
      bestD = d;
      best = { a, b };
    }
  }
  if (!best) return null;
  const length = Math.hypot(best.b.x - best.a.x, best.b.y - best.a.y);
  const outer = outwardSide({ ...chain, perimeter: 'outer' });
  return {
    pathId,
    points: [{ ...best.a }, { ...best.b }],
    side,
    outer,
    length: Math.round(length * 10) / 10,
    whole: true,
  };
}

/**
 * A corner of a drawn line and a stretch either side of it, as one stretch to
 * fill - the კუთხეები tab (the user, 2026-12-12): draw, then go round the
 * corners one at a time, each with its own suggestions.
 *
 * `reach` is how far along each leg from the corner, cm; a leg shorter than
 * that is taken whole. Null when the point is not a corner - an open line's
 * end has one leg only. The panels go გარე by default (`outer`), the user
 * turns them შიდა by hand.
 */
export function cornerSpan(
  pathId: string,
  at: Point,
  sketch: SketchPath[],
  reach: number,
): LineSpan | null {
  const chains = joinLines(sketch);
  const index = chains.findIndex((c) => c.sources.includes(pathId));
  if (index < 0) return null;
  const chain = chains[index].path;
  const pts = chain.points;
  const closed = !!chain.closed && pts.length > 2;
  let vi = -1;
  let best = Infinity;
  pts.forEach((p, i) => {
    const d = Math.hypot(p.x - at.x, p.y - at.y);
    if (d < best) {
      best = d;
      vi = i;
    }
  });
  if (vi < 0 || best > 1) return null;
  if (!closed && (vi === 0 || vi === pts.length - 1)) return null;
  const v = pts[vi];
  const prev = pts[(vi - 1 + pts.length) % pts.length];
  const next = pts[(vi + 1) % pts.length];
  const back = (from: Point, to: Point): Point => {
    const len = Math.hypot(to.x - from.x, to.y - from.y);
    const d = Math.min(len, Math.max(5, Math.round(reach / 5) * 5));
    const k = len ? d / len : 0;
    return { x: Math.round((from.x + (to.x - from.x) * k) * 10) / 10, y: Math.round((from.y + (to.y - from.y) * k) * 10) / 10 };
  };
  const a = back(v, prev);
  const b = back(v, next);
  const outer = outwardSide({ ...chain, perimeter: 'outer' });
  const length = Math.hypot(v.x - a.x, v.y - a.y) + Math.hypot(b.x - v.x, b.y - v.y);
  // The bend turns toward its inside: the second leg's direction against the
  // first leg's left normal (dy, -dx) - the same left normal `side` counts
  // from. A point with no turn falls back to the line's inner side.
  const turn = (next.x - v.x) * (v.y - prev.y) - (next.y - v.y) * (v.x - prev.x);
  const inside = (turn > 0 ? 1 : turn < 0 ? -1 : -outer) as 1 | -1;
  return {
    pathId,
    points: [a, { ...v }, b],
    side: inside,
    outer,
    inside,
    length: Math.round(length * 10) / 10,
    whole: true,
    corner: true,
  };
}

/** The corners of a drawn line, as points - what the კუთხეები tab lists to pick from. */
export function lineCorners(path: SketchPath): Point[] {
  const pts = path.points;
  const closed = !!path.closed && pts.length > 2;
  return closed ? pts.map((p) => ({ ...p })) : pts.slice(1, -1).map((p) => ({ ...p }));
}

/**
 * Which side of `span` the pieces placed by hand on it stand - the side the
 * user has already started, so a corner's suggestions open on it (the user,
 * 2026-12-19: "detect manually placed objects near it"). Null when nothing was
 * placed by hand on it, or there is some on both sides.
 */
export function handSide(span: LineSpan, pieces: Piece[], materials: Material[]): 1 | -1 | null {
  const byId = new Map(materials.map((m) => [m.id, m]));
  const found = new Set<1 | -1>();
  for (const p of pieces) {
    if (p.auto) continue;
    const m = byId.get(p.materialId);
    if (!m || (m.category !== 'panel' && m.category !== 'filler' && m.category !== 'corner')) continue;
    const r = pieceBounds(p, m);
    for (let i = 1; i < span.points.length; i++) {
      const a = span.points[i - 1];
      const b = span.points[i];
      const across = a.y === b.y;
      if (!across && a.x !== b.x) continue;
      const c = across ? a.y : a.x;
      const lo = across ? r.y : r.x;
      const hi = across ? r.y + r.h : r.x + r.w;
      // flush against the line on one side of it
      const after = Math.abs(lo - c) <= TOUCH_CM && hi > c + TOUCH_CM;
      const before = Math.abs(hi - c) <= TOUCH_CM && lo < c - TOUCH_CM;
      if (!after && !before) continue;
      const s0 = across ? Math.min(a.x, b.x) : Math.min(a.y, b.y);
      const s1 = across ? Math.max(a.x, b.x) : Math.max(a.y, b.y);
      const f0 = across ? r.x : r.y;
      const f1 = across ? r.x + r.w : r.y + r.h;
      if (Math.min(s1, f1) - Math.max(s0, f0) <= TOUCH_CM) continue;
      // The panels' side is the one the leg's left normal points to, times side.
      const dx = Math.sign(b.x - a.x);
      const dy = Math.sign(b.y - a.y);
      const normal = across ? -dx : dy; // leftNormal = (dy, -dx), along the axis across the leg
      found.add(((after ? 1 : -1) * normal > 0 ? 1 : -1) as 1 | -1);
    }
  }
  return found.size === 1 ? [...found][0] : null;
}

/**
 * One corner of a drawn line, and whether the კუთხეები tab works on it.
 * `works` is a შიდა კუთხე: the line's panels stand inside its bend. Where they
 * stand outside it the corner is a გარე კუთხე - its other side is the
 * concrete - and the tab leaves it alone (the user, 2026-12-21: "it should work
 * on the inside parts, not on the next outside corner").
 */
export interface CornerKind {
  x: number;
  y: number;
  works: boolean;
  /** unit directions along each leg away from the corner: back to the one before, on to the one after */
  back: Point;
  on: Point;
}

/**
 * The corners of `path`, sorted into those the კუთხეები tab fills and those it
 * does not. `side` is the side its panels stand on, as `sidesFromNeighbours`
 * counts it for this path in its own direction. A point the line runs straight
 * through is no corner and is left out.
 */
export function cornerKinds(path: SketchPath, side: 1 | -1): CornerKind[] {
  const pts = path.points;
  const n = pts.length;
  const closed = !!path.closed && n > 2;
  const out: CornerKind[] = [];
  const unit = (from: Point, to: Point): Point => {
    const len = Math.hypot(to.x - from.x, to.y - from.y) || 1;
    return { x: (to.x - from.x) / len, y: (to.y - from.y) / len };
  };
  for (let i = closed ? 0 : 1; i < (closed ? n : n - 1); i++) {
    const v = pts[i];
    const prev = pts[(i - 1 + n) % n];
    const next = pts[(i + 1) % n];
    // Against the first leg's left normal (dy, -dx), as `cornerSpan` reads it.
    const turn = (next.x - v.x) * (v.y - prev.y) - (next.y - v.y) * (v.x - prev.x);
    if (Math.abs(turn) < 1e-6) continue;
    const inside = turn > 0 ? 1 : -1;
    out.push({ x: v.x, y: v.y, works: inside === side, back: unit(v, prev), on: unit(v, next) });
  }
  return out;
}
