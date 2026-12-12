import type { Material, Piece } from '../types';
import { pieceBounds, planW, type Rect } from './geometry';

/**
 * The architect's way of writing sizes on a sheet (the user, 2026-12-12, his
 * notebook): not a letter per panel size, but a letter per STRETCH of wall -
 * every panel and ჩაკერება standing end to end on one face, corner to corner -
 * and in the top right corner what each letter is:
 *
 *   4 x a = 2.1 = 30 x 1 + 90 x 1
 *
 * how many such stretches the job has, the letter, the stretch's length in
 * metres, and what it is made of: each width (cm) times how many of it.
 * Stretches made of the same pieces share a letter, whatever their order.
 */
export interface FaceRun {
  /** the pieces along it, first to last */
  items: Array<{ piece: Piece; material: Material }>;
  box: Rect;
  /** its long side runs along x */
  across: boolean;
  /** width (cm) -> how many */
  parts: Map<number, number>;
  /** cm */
  total: number;
  /** the same for every stretch made of the same pieces */
  key: string;
}

const RUN_CATEGORIES = new Set(['panel', 'filler']);
/** Two pieces this close end to end are one stretch, cm. */
const TOUCH_CM = 1.5;

const upright = (p: Piece) => {
  const r = ((p.rot % 90) + 90) % 90;
  return r < 0.5 || r > 89.5;
};

/** Every stretch of panels and fillers end to end on one face. */
export function faceRuns(items: Array<{ piece: Piece; material: Material }>): FaceRun[] {
  const list = items
    .filter(({ piece, material }) => RUN_CATEGORIES.has(material.category) && upright(piece))
    .map((it) => {
      const r = pieceBounds(it.piece, it.material);
      const across = r.w >= r.h;
      return { ...it, r, across, lo: across ? r.x : r.y, hi: across ? r.x + r.w : r.y + r.h, near: across ? r.y : r.x, far: across ? r.y + r.h : r.x + r.w };
    });
  // Union by "end to end on the same face line".
  const parent = list.map((_, i) => i);
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  for (let i = 0; i < list.length; i++) {
    for (let j = i + 1; j < list.length; j++) {
      const a = list[i];
      const b = list[j];
      if (a.across !== b.across) continue;
      const sameLine = Math.abs(a.near - b.near) <= 1 || Math.abs(a.far - b.far) <= 1;
      const touch = Math.abs(a.hi - b.lo) <= TOUCH_CM || Math.abs(b.hi - a.lo) <= TOUCH_CM;
      if (sameLine && touch) parent[find(i)] = find(j);
    }
  }
  const groups = new Map<number, typeof list>();
  list.forEach((it, i) => {
    const g = groups.get(find(i)) ?? [];
    g.push(it);
    groups.set(find(i), g);
  });
  const out: FaceRun[] = [];
  for (const g of groups.values()) {
    g.sort((a, b) => a.lo - b.lo);
    const parts = new Map<number, number>();
    let total = 0;
    for (const it of g) {
      const w = Math.round(planW(it.material));
      parts.set(w, (parts.get(w) ?? 0) + 1);
      total += w;
    }
    const x0 = Math.min(...g.map((it) => it.r.x));
    const y0 = Math.min(...g.map((it) => it.r.y));
    const x1 = Math.max(...g.map((it) => it.r.x + it.r.w));
    const y1 = Math.max(...g.map((it) => it.r.y + it.r.h));
    const key = [...parts].sort((a, b) => a[0] - b[0]).map(([w, n]) => `${w}x${n}`).join('+');
    out.push({ items: g, box: { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }, across: g[0].across, parts, total, key });
  }
  return out;
}

/** "2.1" - metres, as few decimals as it needs. */
const metres = (cm: number) => String(Math.round(cm) / 100);

/**
 * A letter for each kind of stretch - a, b, c, ... the commonest first - and
 * the key: "4 x a = 2.1 = 30 x 1 + 90 x 1".
 */
export function runLetters(runs: FaceRun[]): {
  letterOf: Map<FaceRun, string>;
  key: Array<{ letter: string; text: string; count: number }>;
} {
  const by = new Map<string, FaceRun[]>();
  for (const r of runs) by.set(r.key, [...(by.get(r.key) ?? []), r]);
  const kinds = [...by.values()].sort((a, b) => b.length - a.length || b[0].total - a[0].total);
  const letterOf = new Map<FaceRun, string>();
  const key: Array<{ letter: string; text: string; count: number }> = [];
  kinds.forEach((list, i) => {
    const letter = i < 26 ? String.fromCharCode(97 + i) : `a${i - 25}`;
    for (const r of list) letterOf.set(r, letter);
    const r = list[0];
    const parts = [...r.parts].sort((a, b) => a[0] - b[0]).map(([w, n]) => `${w} x ${n}`).join(' + ');
    key.push({ letter, text: `${metres(r.total)} = ${parts}`, count: list.length });
  });
  return { letterOf, key };
}
