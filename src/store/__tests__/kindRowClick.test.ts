import { beforeEach, describe, expect, it } from 'vitest';
import { useEditorStore } from '../useEditorStore';
import { createSeedMaterials } from '../../data/seedCatalog';
import { findRods, handPlacedOfKind } from '../../lib/bolts';
import { soloPanels } from '../../lib/walers';
import type { Piece } from '../../types';

/*
 * The user, 2026-12-09: clicking a kind's row in ჭანჭიკები puts that kind down
 * by its rules right then - on ნახაზი 16, all of it put down since the last
 * reset, the შტირები row found none. And where some of the kind was put down
 * by hand, the row asks before it overwrites it.
 */
const materials = createSeedMaterials();
const byId = new Map(materials.map((m) => [m.id, m]));
let n = 0;
const put = (materialId: string, x: number, y: number, extra: Partial<Piece> = {}): Piece => ({
  id: `k${n++}`,
  materialId,
  x,
  y,
  rot: 0,
  fresh: true,
  ...extra,
});
// Two faces of a wall along x, joints across from each other at x 90 - and a
// lone panel far off that would take a ვოლერი.
const drawing = () => [
  put('panel-90x300', 0, 0),
  put('panel-90x300', 90, 0),
  put('panel-90x300', 0, 30),
  put('panel-90x300', 90, 30),
  put('panel-90x300', 1000, 1000),
];

beforeEach(() => {
  useEditorStore.setState({ materials, pieces: drawing(), selectedIds: [] });
});

describe('a ჭანჭიკები row click', () => {
  it('finds the შტირები on pieces put down since the last reset', () => {
    expect(findRods(useEditorStore.getState().pieces, byId)).toHaveLength(0);
    useEditorStore.getState().setKindOn('rods', true);
    expect(findRods(useEditorStore.getState().pieces, byId)).toHaveLength(1);
  });

  it('lets only its own kind see them - no ვოლერი comes with the შტირები', () => {
    useEditorStore.getState().setKindOn('rods', true);
    expect(soloPanels(useEditorStore.getState().pieces, byId)).toHaveLength(0);
    useEditorStore.getState().setKindOn('walers', true);
    expect(soloPanels(useEditorStore.getState().pieces, byId)).toHaveLength(1);
  });

  it('marks what it puts down as the rule’s, and the full reset clears the new tag', () => {
    useEditorStore.getState().setKindOn('frogs', true);
    const frogs = useEditorStore.getState().pieces.filter((p) => p.materialId === 'acc-frog');
    expect(frogs.length).toBeGreaterThan(0);
    expect(frogs.every((p) => p.byRule && !p.fresh)).toBe(true);
    expect(handPlacedOfKind(useEditorStore.getState().pieces, byId, 'frogs')).toHaveLength(0);
    useEditorStore.getState().resetBolts({ frogs: true });
    expect(useEditorStore.getState().pieces.some((p) => p.fresh || p.settled)).toBe(false);
  });

  it('overwrites a hand-placed piece, or keeps it when asked to', () => {
    const hand = put('acc-frog', 500, 500, { fresh: undefined });
    useEditorStore.setState({ pieces: [...drawing(), hand] });
    expect(handPlacedOfKind(useEditorStore.getState().pieces, byId, 'frogs')).toHaveLength(1);

    useEditorStore.getState().setKindOn('frogs', true, { keepHand: true });
    expect(useEditorStore.getState().pieces.some((p) => p.id === hand.id)).toBe(true);

    useEditorStore.getState().setKindOn('frogs', true);
    expect(useEditorStore.getState().pieces.some((p) => p.id === hand.id)).toBe(false);
    expect(useEditorStore.getState().pieces.some((p) => p.materialId === 'acc-frog')).toBe(true);
  });

  it('off takes the kind away', () => {
    useEditorStore.getState().setKindOn('frogs', true);
    useEditorStore.getState().setKindOn('frogs', false);
    expect(useEditorStore.getState().pieces.some((p) => p.materialId === 'acc-frog')).toBe(false);
  });
});
