import { describe, expect, it } from 'vitest';
import type { SketchPath } from '../../types';
import { createSeedMaterials } from '../../data/seedCatalog';
import { planSketchFillAll } from '../sketchFill';
import { solveLayout, EDITOR_LAYOUT_FILTERS } from '../layoutSolver';
import { findProblems } from '../problems';
import { SCENARIOS } from './scenarios';

/**
 * Panels a change left behind (the test report, 2026-12-17, bug 2): the old
 * side after a flip and refill, and the panels past a shortened end. Neither
 * counted in any line's ცდომილება, so the problems list stayed empty.
 */
const materials = createSeedMaterials();
const SPEC = { height: 300, includeCorners: true };
const strays = (sketch: SketchPath[], pieces: ReturnType<typeof planSketchFillAll>['pieces']) =>
  findProblems({ materials, pieces, sketch }).problems.filter((p) => p.kind === 'stray');

describe('stray face pieces', () => {
  it.each(SCENARIOS.map((s) => [s.name, s] as const))('a fresh fill leaves none: %s', (_n, s) => {
    expect(strays(s.paths, planSketchFillAll(s.paths, SPEC, materials).pieces)).toEqual([]);
  });

  it.each(SCENARIOS.map((s) => [s.name, s] as const))('a solver fill leaves none: %s', (_n, s) => {
    const r = solveLayout({ paths: s.paths, height: 300, includeCorners: true, materials, filters: EDITOR_LAYOUT_FILTERS, limit: 1 });
    expect(strays(s.paths, r.variants[0]?.add ?? [])).toEqual([]);
  });

  const line = (len: number): SketchPath => ({ id: 'a', points: [{ x: 0, y: 0 }, { x: len, y: 0 }] });

  it('flags the panels past the end of a shortened line', () => {
    const pieces = solveLayout({ paths: [line(450)], height: 300, includeCorners: true, materials, limit: 1 }).variants[0].add;
    expect(strays([line(450)], pieces)).toEqual([]);
    const found = strays([line(300)], pieces);
    expect(found).toHaveLength(1);
    expect(found[0].pieceIds!.length).toBeGreaterThan(0);
  });

  it('flags the old side after the line is flipped and refilled', () => {
    const before = solveLayout({ paths: [line(450)], height: 300, includeCorners: true, materials, limit: 1 }).variants[0].add;
    const flipped: SketchPath = { ...line(450), perimeter: 'inner' };
    const after = solveLayout({ paths: [flipped], height: 300, includeCorners: true, materials, limit: 1, pieces: before, filters: { keepPlaced: true } }).variants[0];
    const kept = [...before.filter((p) => !after.remove.includes(p.id)), ...after.add];
    expect(strays([flipped], kept)).toHaveLength(1);
  });
});
