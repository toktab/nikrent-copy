import { describe, expect, it } from 'vitest';
import { cornerSpan, legSpan, lineCorners } from '../span';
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
