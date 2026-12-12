import { describe, expect, it } from 'vitest';
import { contactBetween, cornerContacts, sketchEndContacts } from '../contacts';
import type { Material, Piece } from '../../types';

describe('contacts - touching or nearly', () => {
  it('two panels side by side with no gap touch along their shared height', () => {
    const c = contactBetween({ x: 0, y: 0, w: 60, h: 10 }, { x: 60, y: 0, w: 90, h: 10 });
    expect(c).toMatchObject({ kind: 'touch', x1: 60, x2: 60, y1: 0, y2: 10 });
  });
  it('a 2 cm gap is nearly touching, red', () => {
    const c = contactBetween({ x: 0, y: 0, w: 60, h: 10 }, { x: 62, y: 0, w: 90, h: 10 });
    expect(c).toMatchObject({ kind: 'near', gap: 2 });
  });
  it('far apart or only corner to corner is nothing', () => {
    expect(contactBetween({ x: 0, y: 0, w: 60, h: 10 }, { x: 70, y: 0, w: 90, h: 10 })).toBeNull();
    expect(contactBetween({ x: 0, y: 0, w: 60, h: 10 }, { x: 60, y: 10, w: 10, h: 60 })).toBeNull();
  });
  it('a drawn line ending on another touches; one stopping short is near', () => {
    const wall = { id: 'a', points: [{ x: 0, y: 0 }, { x: 300, y: 0 }], closed: false };
    const onIt = { id: 'b', points: [{ x: 100, y: 0 }, { x: 100, y: 200 }], closed: false };
    const short = { id: 'c', points: [{ x: 200, y: 3 }, { x: 200, y: 200 }], closed: false };
    const ends = sketchEndContacts([wall, onIt, short] as never);
    expect(ends.find((e) => e.x === 100 && e.y === 0)?.kind).toBe('touch');
    expect(ends.find((e) => e.x === 200 && e.y === 3)?.kind).toBe('near');
  });
  it('a panel across a niche, its ends over two corners below, is marked in line (pic 6)', () => {
    const panel = { id: 'p', w: 90, h: 300, depth: 9, category: 'panel', name: 'პანელი 90*300' } as unknown as Material;
    const corner = { id: 'c', w: 10, h: 300, depth: 10, category: 'corner', name: 'შიდა კუთხე' } as unknown as Material;
    const byId = new Map([
      ['p', panel],
      ['c', corner],
    ]);
    const pieces = [
      { id: '1', materialId: 'p', x: 100, y: 0, rot: 0 },
      // the corners' outer sides exactly under the panel's two ends
      { id: '2', materialId: 'c', x: 90, y: 9, rot: 0 },
      { id: '3', materialId: 'c', x: 190, y: 9, rot: 0 },
    ] as unknown as Piece[];
    const dots = cornerContacts(pieces, byId);
    expect(dots.filter((d) => d.kind === 'touch').map((d) => d.x).sort((a, b) => a - b)).toEqual([100, 190]);
    // one 2 cm off is red
    pieces[2] = { ...pieces[2], x: 192 } as Piece;
    expect(cornerContacts(pieces, byId).some((d) => d.kind === 'near')).toBe(true);
  });
});
