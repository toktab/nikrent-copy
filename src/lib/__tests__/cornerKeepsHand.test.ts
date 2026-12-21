import { describe, expect, it } from 'vitest';
import type { Piece, SketchPath } from '../../types';
import { createSeedMaterials } from '../../data/seedCatalog';
import { solveLayout, EDITOR_LAYOUT_FILTERS } from '../layoutSolver';
import { cornerSpan, handSide, spanPath, type LineSpan } from '../span';
import { pieceBounds } from '../geometry';

/**
 * კუთხეები keeps what was placed by hand (the user, 2026-12-19): a panel he
 * set on one side of a corner stays exactly where it is in EVERY suggestion,
 * and the suggestions only offer the other side / the rest.
 */
const materials = createSeedMaterials();
const byId = new Map(materials.map((m) => [m.id, m]));
const room: SketchPath = {
  id: 'r',
  closed: true,
  perimeter: 'outer',
  points: [{ x: 0, y: 0 }, { x: 400, y: 0 }, { x: 400, y: 300 }, { x: 0, y: 300 }],
} as SketchPath;

const overlaps = (a: Piece, b: Piece) => {
  const p = pieceBounds(a, byId.get(a.materialId)!);
  const q = pieceBounds(b, byId.get(b.materialId)!);
  return Math.min(p.x + p.w, q.x + q.w) - Math.max(p.x, q.x) > 1 && Math.min(p.y + p.h, q.y + q.h) - Math.max(p.y, q.y) > 1;
};
// As the panel does it: keepPlaced forced on for a corner span.
const suggest = (s: LineSpan, pieces: Piece[]) =>
  solveLayout({
    paths: [spanPath(s)],
    height: 300,
    includeCorners: true,
    materials,
    pieces,
    filters: { ...EDITOR_LAYOUT_FILTERS, keepPlaced: true, overhangEnds: 'none' },
    sides: { [spanPath(s).id]: s.side },
    limit: 8,
  }).variants;

describe('კუთხეები keeps hand-placed pieces', () => {
  it('marks a corner span so the switch cannot drop his pieces', () => {
    expect(cornerSpan('r', { x: 400, y: 0 }, [room], 90)!.corner).toBe(true);
  });

  // Top leg runs along y = 0, panels above it (y < 0, გარე). The tab now opens
  // on the შიდა კუთხე side (2026-12-21); these hold the გარე კუთხე side to it.
  const gare = (reach: number): LineSpan => {
    const s = cornerSpan('r', { x: 400, y: 0 }, [room], reach)!;
    return { ...s, side: s.outer };
  };
  const top = (id: string, materialId: string, x: number): Piece => ({ id, materialId, x, y: -9, rot: 0, z: 0 });

  it.each([
    ['ending at the corner', top('mine', 'panel-60x300', 340)],
    ['running past the corner (lap)', top('mine', 'panel-60x300', 370)],
    ['placed by eye, 9 cm past', top('mine', 'panel-60x300', 349)],
    ['starting before the stretch', top('mine', 'panel-90x300', 250)],
  ])('a panel %s stays in every suggestion, nothing on top of it', (_n, mine) => {
    for (const reach of [60, 90, 150]) {
      const s = gare(reach);
      const variants = suggest(s, [mine]);
      expect(variants.length).toBeGreaterThan(0);
      for (const v of variants) {
        expect(v.remove).toEqual([]);
        expect(v.add.filter((p) => overlaps(p, mine))).toEqual([]);
      }
    }
  });

  it('a panel on the other leg at the corner, either way, is kept too', () => {
    for (const reach of [60, 90, 150]) {
      const s = gare(reach);
      // The solver's own pieces on the right leg (x = 400), set down as his.
      const free = suggest(s, []).flatMap((v) => v.add).filter((p) => pieceBounds(p, byId.get(p.materialId)!).x >= 399);
      expect(free.length).toBeGreaterThan(0);
      for (const c of free) {
        const mine = { ...c, id: 'mine' };
        for (const v of suggest(s, [mine])) {
          expect(v.remove).toEqual([]);
          expect(v.add.filter((p) => overlaps(p, mine))).toEqual([]);
        }
      }
    }
  });

  it('opens on the side he placed on', () => {
    const s = cornerSpan('r', { x: 400, y: 0 }, [room], 90)!;
    expect(handSide(s, [], materials)).toBeNull();
    expect(handSide(s, [top('a', 'panel-60x300', 340)], materials)).toBe(s.outer);
    // inside the room, under the top leg
    const inside: Piece = { id: 'b', materialId: 'panel-60x300', x: 330, y: 0, rot: 0, z: 0 };
    expect(handSide(s, [inside], materials)).toBe(-s.outer);
    expect(handSide(s, [top('a', 'panel-60x300', 340), inside], materials)).toBeNull();
    // a piece the fill put there says nothing
    expect(handSide(s, [{ ...top('a', 'panel-60x300', 340), auto: true }], materials)).toBeNull();
  });
});

describe('inside corner held by a hand-placed panel (the user, 2026-12-19, screenshots)', () => {
  // An inner line: panels inside the room. His 90 panel on the left leg (x = 0),
  // inside, its top end right at the corner (0, 0), running down.
  const inner: SketchPath = { ...room, id: 'i', perimeter: 'inner' } as SketchPath;
  const mine: Piece = { id: 'mine', materialId: 'panel-90x300', x: -40.5, y: 40.5, rot: 90, z: 0 };

  it('is where the screenshot has it', () => {
    expect(pieceBounds(mine, byId.get(mine.materialId)!)).toMatchObject({ y: 0, h: 90 });
    expect(Math.abs(pieceBounds(mine, byId.get(mine.materialId)!).x)).toBeLessThan(1e-9);
  });

  it('every suggestion keeps it, with no corner profile or panel on top of it', () => {
    for (const reach of [60, 90, 150]) {
      const made = cornerSpan('i', { x: 0, y: 0 }, [inner], reach)!;
      // the tab opens on his side - inside the room, not გარე
      const hand = handSide(made, [mine], materials);
      expect(hand).toBe(-made.outer);
      const s = { ...made, side: hand! };
      const variants = suggest(s, [mine]);
      expect(variants.length).toBeGreaterThan(0);
      for (const v of variants) {
        expect(v.remove).toEqual([]);
        expect(v.add.filter((p) => overlaps(p, mine))).toEqual([]);
        // the other leg is filled, butting his panel's face
        const top = v.add.filter((p) => {
          const b = pieceBounds(p, byId.get(p.materialId)!);
          return b.y < 1 && b.w > b.h;
        });
        expect(top.length).toBeGreaterThan(0);
        expect(Math.min(...top.map((p) => pieceBounds(p, byId.get(p.materialId)!).x))).toBeGreaterThanOrEqual(8.9);
      }
    }
  });

  it('the same with his panel on the other leg', () => {
    const flat: Piece = { id: 'mine', materialId: 'panel-60x300', x: 0, y: 0, rot: 0, z: 0 };
    const made = cornerSpan('i', { x: 0, y: 0 }, [inner], 90)!;
    const s = { ...made, side: handSide(made, [flat], materials)! };
    expect(s.side).toBe(-made.outer);
    for (const v of suggest(s, [flat])) {
      expect(v.remove).toEqual([]);
      expect(v.add.filter((p) => overlaps(p, flat))).toEqual([]);
    }
  });
});
