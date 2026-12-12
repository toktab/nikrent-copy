import { describe, expect, it } from 'vitest';
import { buildBom } from '../bom';
import { countPieces } from '../inventory';
import { createSeedMaterials } from '../../data/seedCatalog';
import type { Piece } from '../../types';

describe('დგარი kits count as their parts (2026-12-12)', () => {
  const materials = createSeedMaterials();
  const pieces = [
    { id: 'a', materialId: 'post-kit-full', x: 0, y: 0, rot: 0 },
    { id: 'b', materialId: 'post-kit-100', x: 50, y: 0, rot: 0 },
    { id: 'c', materialId: 'post-kit-200', x: 100, y: 0, rot: 0 },
  ] as Piece[];
  it('the bill of materials lists the parts, not the kits', () => {
    const rows = new Map(buildBom(materials, pieces).groups.flatMap((g) => g.rows.map((r) => [r.material.id, r.used])));
    expect(rows.get('post-100')).toBe(2);
    expect(rows.get('post-200')).toBe(2);
    expect(rows.get('post-head')).toBe(4);
    expect(rows.get('post-base')).toBe(3);
    expect(rows.has('post-kit-full')).toBe(false);
  });
  it('stock is reserved by the parts', () => {
    const c = countPieces(pieces);
    expect(c.get('post-head')).toBe(4);
    expect(c.get('post-kit-100')).toBeUndefined();
  });
  it('the full kit is as long as the 200 one', () => {
    expect(materials.find((m) => m.id === 'post-kit-full')!.h).toBe(200);
  });
});
