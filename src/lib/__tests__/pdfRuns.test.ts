import { describe, expect, it } from 'vitest';
import { faceRuns, runLetters } from '../pdfRuns';
import { SEED_MATERIALS } from '../../data/seedCatalog';
import type { Piece } from '../../types';

// The architect's notebook key (the user, 2026-12-12): "4 x a = 2.1 = 30 x 1 + 90 x 1".
const byId = new Map(SEED_MATERIALS.map((m) => [m.id, m]));
let n = 0;
const put = (materialId: string, x: number, y: number): { piece: Piece; material: (typeof SEED_MATERIALS)[number] } => ({
  piece: { id: `p${n++}`, materialId, x, y, rot: 0 },
  material: byId.get(materialId)!,
});

describe('faceRuns / runLetters', () => {
  it('makes one stretch of panels and fillers end to end, and writes it the way he does', () => {
    const a = [put('panel-90x300', 0, 0), put('filler-10x300', 90, 0), put('panel-75x300', 100, 0)];
    const runs = faceRuns(a);
    expect(runs).toHaveLength(1);
    expect(runs[0].total).toBe(175);
    expect(runLetters(runs).key).toEqual([{ letter: 'a', text: '1.75 = 10 x 1 + 75 x 1 + 90 x 1', count: 1 }]);
  });

  it('gives the same letter to stretches made of the same pieces, the commonest first', () => {
    const items = [
      put('panel-90x300', 0, 0),
      put('panel-30x300', 90, 0),
      put('panel-30x300', 0, 200),
      put('panel-90x300', 30, 200),
      put('panel-75x300', 0, 400),
    ];
    const { key } = runLetters(faceRuns(items));
    expect(key[0]).toEqual({ letter: 'a', text: '1.2 = 30 x 1 + 90 x 1', count: 2 });
    expect(key[1].letter).toBe('b');
  });
});
