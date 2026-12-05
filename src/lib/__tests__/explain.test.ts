import { describe, expect, it } from 'vitest';
import { SEED_MATERIALS } from '../../data/seedCatalog';
import { explainArea } from '../explain';
import type { Piece } from '../../types';

const byId = new Map(SEED_MATERIALS.map((m) => [m.id, m]));

describe('დათვლა - the area, line by line (2026-12-05)', () => {
  it('an inner corner is (0.2 + 0.2) × 3 × how many there are', () => {
    const pieces: Piece[] = Array.from({ length: 14 }, (_, i) => ({ id: `c${i}`, materialId: 'corner-inner-20x20x300', x: i * 50, y: 0, rot: 0 }));
    const { lines, total } = explainArea(pieces, byId);
    expect(lines[0].factors.map((f) => f.text)).toEqual(['(0.2 + 0.2) × 3', '× 14']);
    expect(lines[0].result).toBe('16.8 მ²');
    expect(total).toBeCloseTo(16.8);
  });
  it('the new 45 × 90 panel is 0.405 მ²', () => {
    const { total } = explainArea([{ id: 'p', materialId: 'panel-45x090', x: 0, y: 0, rot: 0 }], byId);
    expect(total).toBeCloseTo(0.41, 2);
  });
  it('no area for a connector or a post', () => {
    const { lines } = explainArea([{ id: 'k', materialId: 'corner-connector', x: 0, y: 0, rot: 0 }, { id: 'd', materialId: 'post-100', x: 0, y: 0, rot: 0 }], byId);
    expect(lines).toHaveLength(0);
  });
});
