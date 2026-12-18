import { describe, expect, it } from 'vitest';
import type { DrawingDoc, Piece } from '../../types';
import { createSeedMaterials } from '../../data/seedCatalog';
import { solveLayout, EDITOR_LAYOUT_FILTERS } from '../layoutSolver';
import { recommendFills } from '../fillOptions';
import { normalizePdfVisibility } from '../dimensions';
import { scaleSketch } from '../scaleSketch';
import { boltGroups } from '../boltMarks';
import { AUTO_KINDS } from '../boltKinds';
import { projectSummary } from '../projectSummary';
import { saveErrorText } from '../syncEngine';

/**
 * The friend's test report of 2026-12-17: each fix held to what the report
 * saw go wrong.
 */
const materials = createSeedMaterials();
const byId = new Map(materials.map((m) => [m.id, m]));
const line = (len: number) => [{ id: 'a', points: [{ x: 0, y: 0 }, { x: len, y: 0 }] }];
const parts = (v: { walls: Array<{ faces: Array<{ parts: string[] }> }> }) =>
  v.walls.flatMap((w) => w.faces.flatMap((f) => f.parts));

describe('recommendations', () => {
  it('never offers one ჩაკერება against another (FILL-19)', () => {
    for (const len of [15, 20]) {
      const r = solveLayout({ paths: line(len), height: 300, includeCorners: true, materials, limit: 8 });
      for (const v of r.variants) {
        const p = parts(v);
        expect(p.some((x, i) => x.startsWith('ჩ') && p[i - 1]?.startsWith('ჩ'))).toBe(false);
      }
      const old = recommendFills({ length: len, height: 300, materials });
      for (const v of old.variants) {
        for (const c of v.courses) expect(c.sequence.some((x, i) => x.filler && c.sequence[i - 1]?.filler)).toBe(false);
      }
    }
  });

  it('an answer that adds nothing says how much is left open (FILL-07)', () => {
    const r = solveLayout({ paths: line(25), height: 300, includeCorners: true, materials, limit: 8 });
    expect(r.variants[0].add).toHaveLength(0);
    expect(r.variants[0].openCm).toBe(25);
    expect(r.variants[0].reasons.join(' ')).toContain('ღია 25 სმ');
    expect(r.warnings.some((w) => w.includes('25 სმ'))).toBe(true);
    const none = solveLayout({ paths: line(455), height: 300, includeCorners: true, materials, limit: 8, filters: { maxFillers: 0 } });
    expect(none.variants[0].openCm).toBe(455);
  });

  it('with the editor default the short lines are still filled by a panel', () => {
    const r = solveLayout({ paths: line(15), height: 300, includeCorners: true, materials, filters: EDITOR_LAYOUT_FILTERS, limit: 4 });
    expect(r.variants[0].openCm).toBe(0);
    expect(r.variants[0].add.length).toBeGreaterThan(0);
  });

  it('searches again without a width that is short (FILL-13)', () => {
    const free = new Map(materials.map((m) => [m.id, 100]));
    free.set('panel-90x300', 2);
    const r = solveLayout({ paths: line(900), height: 300, includeCorners: true, materials, free, limit: 8 });
    expect(r.variants[0].feasible).toBe(true);
    expect(parts(r.variants[0])).toEqual(Array(12).fill('75'));
  });
});

describe('PDF connectors are one switch (PDF-10)', () => {
  it('a saved mix of the three comes back as one', () => {
    const v = normalizePdfVisibility({ connectors: true, cornerConnectors: false, innerConnectors: false });
    expect([v.connectors, v.cornerConnectors, v.innerConnectors]).toEqual([true, true, true]);
    const off = normalizePdfVisibility({ connectors: false, cornerConnectors: false, innerConnectors: false });
    expect(off.cornerConnectors).toBe(false);
  });
});

describe('ნახაზის ზომა stays on the 5 cm grid (SET-09)', () => {
  it('400 → 625 puts every corner on a multiple of 5', () => {
    const square = [{ id: 's', closed: true, points: [{ x: 0, y: 0 }, { x: 400, y: 0 }, { x: 400, y: 300 }, { x: 0, y: 300 }] }];
    const out = scaleSketch(square, 625 / 400, { x: 0, y: 0, w: 400, h: 300 });
    for (const p of out[0].points) {
      expect(p.x % 5).toBe(0);
      expect(p.y % 5).toBe(0);
    }
  });
});

describe('placed დგარი kits are counted (BOLT-20)', () => {
  it('without the kind switched on', () => {
    const kit: Piece = { id: 'k', materialId: 'post-kit-full', x: 0, y: 0, rot: 0 };
    const g = boltGroups([kit], byId, AUTO_KINDS);
    expect(g.props.reduce((n, x) => n + x.places * x.each, 0)).toBe(1);
  });
});

describe('drawing details count real quantities (S7)', () => {
  it('a ბაყაყი mark beside two 300 panels is four, not one', () => {
    const pieces: Piece[] = [
      { id: 'a', materialId: 'panel-90x300', x: 0, y: 0, rot: 0 },
      { id: 'b', materialId: 'panel-90x300', x: 90, y: 0, rot: 0 },
      { id: 'f', materialId: 'acc-frog', x: 83, y: 9, rot: 0 },
    ];
    const doc = { id: 'd', name: 'x', pieces, sketch: [], measures: [] } as unknown as DrawingDoc;
    const frog = projectSummary(doc, materials).parts.find((p) => p.material.id === 'acc-frog');
    expect(frog?.count).toBeGreaterThan(1);
  });
});

describe('a save that never reached the server is said in Georgian (L2)', () => {
  it('Chrome, Firefox and Safari wording alike', () => {
    for (const msg of ['Failed to fetch', 'NetworkError when attempting to fetch resource.', 'Load failed']) {
      expect(saveErrorText(new TypeError(msg))).not.toMatch(/fetch|failed/i);
    }
    expect(saveErrorText(new Error('column x does not exist'))).toBe('column x does not exist');
  });
});
