import { describe, expect, it } from 'vitest';
import { SEED_MATERIALS } from '../../data/seedCatalog';
import { NO_KINDS, EVERY_KIND } from '../boltKinds';
import { boltQuantities } from '../quantities';
import { boltInfoCounts } from '../boltInfo';
import type { Piece } from '../../types';

const byId = new Map(SEED_MATERIALS.map((m) => [m.id, m]));
const put = (id: string, materialId: string, x: number, y: number): Piece => ({ id, materialId, x, y, rot: 0, z: 0 });

/**
 * The user, 2026-12-05: a ვოლერი put down by hand brought walers onto every
 * lone panel. Placing by hand never adds anything - only ავტომატურად თავიდან
 * დასმა does - and what was placed is counted whatever the kind's switch says.
 */
describe('a hand-placed piece never brings worked-out ones with it', () => {
  // Two lone 300 panels; a waler by hand behind the first only.
  const lone = [put('a', 'panel-90x300', 0, -9), put('b', 'panel-90x300', 200, -9)];
  const waler = put('w', 'waler-100', 0, -21);

  it('counts the placed waler, and only it, with the kind off', () => {
    const q = boltQuantities([...lone, waler], byId, SEED_MATERIALS, NO_KINDS);
    // One piece by a 300 stands for 3 up it; the other lone panel adds none.
    expect(q.get('waler-100')).toBe(3);
    expect(boltInfoCounts([...lone, waler], byId, NO_KINDS).walers).toBe(3);
  });

  it('adds the worked-out ones only once the kind is on', () => {
    const q = boltQuantities([...lone, waler], byId, SEED_MATERIALS, EVERY_KIND);
    const all = [...q].filter(([id]) => byId.get(id)?.category === 'waler').reduce((n, [, c]) => n + c, 0);
    expect(all).toBe(3 + 3 + 3);
  });

  it('counts a hand-placed half head once, kind on or off', () => {
    const head = put('h', 'rod-40-half-head', 500, 500);
    expect(boltQuantities([head], byId, SEED_MATERIALS, NO_KINDS).get('rod-40-half-head')).toBe(2);
    expect(boltQuantities([head], byId, SEED_MATERIALS, EVERY_KIND).get('rod-40-half-head')).toBe(2);
  });
});
