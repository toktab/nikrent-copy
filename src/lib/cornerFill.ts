import type { Material, Piece, SketchPath } from '../types';
import { uid } from './ids';
import { pieceBounds, planH, planW, rotatedExtent } from './geometry';
import { placeAt } from './formwork';
import { cornerRot, innerCorner, sidesFromNeighbours } from './sketchFill';
import { cornerKinds, type CornerKind } from './span';

/**
 * კუთხეები as one button (the user, 2026-12-21): with the tab open every
 * corner of the drawing is tinted - green where a შიდა კუთხე goes, red where
 * it does not. The colour is worked out (`cornerKinds`) and can be turned by
 * a click; then one button puts a შიდა კუთხე profile, 300 or 150 high, into
 * every green corner.
 */

/** One tinted corner: where it is, which quarter the tint fills, and its colour. */
export interface CornerMark extends CornerKind {
  key: string;
  pathId: string;
  /** green: filled by the button - worked out, or turned by hand */
  green: boolean;
  /** the quarter the line's panels stand in, as a diagonal (±1, ±1) - where the profile goes */
  diag: { x: number; y: number };
}

/** The key a corner's hand-turned colour is kept under. */
export const cornerKey = (pathId: string, x: number, y: number) => `${pathId}:${x}:${y}`;

/** Every corner of the drawing, coloured, with `turned` (key → green) laid over the worked-out colour. */
export function cornerMarks(sketch: SketchPath[], turned: Record<string, boolean>): CornerMark[] {
  const sides = sidesFromNeighbours(sketch, { height: 1, includeCorners: true });
  const out: CornerMark[] = [];
  sketch.forEach((path, i) => {
    for (const c of cornerKinds(path, sides[i] ?? 1)) {
      const key = cornerKey(path.id, c.x, c.y);
      // The panels' quarter: inside the bend at a შიდა კუთხე, outside it
      // at a გარე one - the tint and the profile both go there.
      const k = c.works ? 1 : -1;
      const dx = Math.sign(c.back.x + c.on.x) * k;
      const dy = Math.sign(c.back.y + c.on.y) * k;
      out.push({ ...c, key, pathId: path.id, green: turned[key] ?? c.works, diag: { x: dx, y: dy } });
    }
  });
  return out;
}

/** The size of a tint square, cm - 25, never under a few pixels. */
export const tintSize = (hair: number) => Math.max(25, hair * 14);

/** The tinted corner under `at`, if any - a click there turns its colour. */
export function cornerMarkAt(marks: CornerMark[], at: { x: number; y: number }, size: number): CornerMark | null {
  for (const m of marks) {
    const fx = (at.x - m.x) * m.diag.x;
    const fy = (at.y - m.y) * m.diag.y;
    if (fx >= -2 && fy >= -2 && fx <= size && fy <= size) return m;
  }
  return null;
}

/**
 * The შიდა კუთხე profiles the button puts down: one in every green corner, in
 * the panels' quarter, standing in the notch exactly as the fill sets one
 * (`fillSketch`), at `height`. A corner that already has a corner profile in
 * that quarter is left as it is. Only square corners - the catalog has
 * nothing else.
 */
export function innerCornerPieces(
  marks: CornerMark[],
  materials: Material[],
  pieces: Piece[],
  height: number,
): { add: Piece[]; missing: boolean } {
  const inner = innerCorner(materials, height);
  if (!inner) return { add: [], missing: true };
  const byId = new Map(materials.map((m) => [m.id, m]));
  const cw = planW(inner.material);
  const ch = planH(inner.material);
  const add: Piece[] = [];
  const taken = (x: number, y: number) =>
    pieces.some((p) => {
      const m = byId.get(p.materialId);
      if (!m || m.category !== 'corner' || m.shape !== 'L') return false;
      const b = pieceBounds(p, m);
      return x > b.x && x < b.x + b.w && y > b.y && y < b.y + b.h;
    });
  for (const m of marks) {
    if (!m.green || !m.diag.x || !m.diag.y) continue;
    const square = Math.abs(m.back.x * m.on.x + m.back.y * m.on.y) < 1e-6;
    if (!square) continue;
    // A point just inside the quarter: a profile already there owns it.
    if (taken(m.x + m.diag.x * 3, m.y + m.diag.y * 3)) continue;
    const rot = (cornerRot(m.diag) + 180) % 360;
    const box = rotatedExtent(cw, ch, rot);
    const { x, y } = placeAt(m.diag.x > 0 ? m.x : m.x - box.w, m.diag.y > 0 ? m.y : m.y - box.h, cw, ch, rot);
    add.push({ id: uid(), materialId: inner.material.id, x, y, rot, z: 0 });
  }
  return { add, missing: false };
}
