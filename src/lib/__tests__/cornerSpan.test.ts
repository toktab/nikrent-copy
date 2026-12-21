import { describe, expect, it } from 'vitest';
import { cornerKinds, cornerSpan, legSpan, lineCorners } from '../span';
import { sidesFromNeighbours } from '../sketchFill';
import type { SketchPath } from '../../types';

const room: SketchPath = {
  id: 'r',
  closed: true,
  perimeter: 'outer',
  points: [
    { x: 0, y: 0 },
    { x: 400, y: 0 },
    { x: 400, y: 300 },
    { x: 0, y: 300 },
  ],
} as SketchPath;

describe('კუთხეები and one side (2026-12-12)', () => {
  it('a corner is the corner and a stretch of each leg', () => {
    const s = cornerSpan('r', { x: 400, y: 0 }, [room], 90)!;
    expect(s.points).toHaveLength(3);
    expect(s.points[1]).toEqual({ x: 400, y: 0 });
    expect(s.length).toBe(180);
    expect(s.whole).toBe(true);
  });
  it('a leg shorter than the reach is taken whole', () => {
    expect(cornerSpan('r', { x: 400, y: 0 }, [room], 500)!.length).toBe(700);
  });
  it('an open line has no corner at its ends', () => {
    const open = { id: 'o', points: [{ x: 0, y: 0 }, { x: 200, y: 0 }, { x: 200, y: 200 }] } as SketchPath;
    expect(cornerSpan('o', { x: 0, y: 0 }, [open], 90)).toBeNull();
    expect(lineCorners(open)).toEqual([{ x: 200, y: 0 }]);
    expect(lineCorners(room)).toHaveLength(4);
  });
  it('Shift + click picks the side under the click, corner to corner', () => {
    const s = legSpan('r', { x: 402, y: 150 }, [room])!;
    expect(s.length).toBe(300);
    expect(s.whole).toBe(true);
  });
});

describe('კუთხეები works on the შიდა კუთხე (2026-12-21)', () => {
  it('opens on the side inside the bend - the room side at an ordinary corner', () => {
    const s = cornerSpan('r', { x: 400, y: 0 }, [room], 90)!;
    expect(s.inside).toBe(-s.outer);
    expect(s.side).toBe(s.inside);
  });
  it('at a re-entrant corner the inside of the bend is the outline outer side', () => {
    // An L: the notch corner at (200, 150) turns the other way.
    const l: SketchPath = {
      id: 'l',
      closed: true,
      perimeter: 'outer',
      points: [
        { x: 0, y: 0 },
        { x: 200, y: 0 },
        { x: 200, y: 150 },
        { x: 400, y: 150 },
        { x: 400, y: 300 },
        { x: 0, y: 300 },
      ],
    } as SketchPath;
    const ordinary = cornerSpan('l', { x: 200, y: 0 }, [l], 90)!;
    const notch = cornerSpan('l', { x: 200, y: 150 }, [l], 90)!;
    expect(ordinary.inside).toBe(-ordinary.outer);
    expect(notch.inside).toBe(notch.outer);
  });
});

describe('which corners კუთხეები fills (2026-12-21)', () => {
  // One wall drawn as its two faces: the outer face round the outside, the
  // inner face 20 cm in. Panels stand outside the outer face and inside the
  // inner one, so only the inner face's corners are შიდა კუთხე.
  const face = (id: string, d: number): SketchPath =>
    ({
      id,
      closed: true,
      points: [
        { x: d, y: d },
        { x: 400 - d, y: d },
        { x: 400 - d, y: 300 - d },
        { x: d, y: 300 - d },
      ],
    }) as SketchPath;
  it('green on the inner face, red on the outer face', () => {
    const outerFace = face('o', 0);
    const innerFace = face('i', 20);
    const sides = sidesFromNeighbours([outerFace, innerFace], { height: 1, includeCorners: true });
    expect(cornerKinds(outerFace, sides[0]).every((c) => !c.works)).toBe(true);
    expect(cornerKinds(innerFace, sides[1]).every((c) => c.works)).toBe(true);
    expect(cornerKinds(innerFace, sides[1])).toHaveLength(4);
  });
  it('a point the line runs straight through is no corner', () => {
    const open = { id: 'o', points: [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 200, y: 0 }, { x: 200, y: 100 }] } as SketchPath;
    expect(cornerKinds(open, 1).map((c) => c.x)).toEqual([200]);
  });
});
