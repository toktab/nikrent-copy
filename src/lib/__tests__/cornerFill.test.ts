import { describe, expect, it } from 'vitest';
import type { SketchPath } from '../../types';
import { createSeedMaterials } from '../../data/seedCatalog';
import { cornerKey, cornerMarkAt, cornerMarks, innerCornerPieces } from '../cornerFill';
import { pieceBounds } from '../geometry';

/** კუთხეები as one button (the user, 2026-12-21). */
const materials = createSeedMaterials();
const byId = new Map(materials.map((m) => [m.id, m]));
// One wall drawn as its two faces, 20 cm apart.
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
const sketch = [face('o', 0), face('i', 20)];

describe('კუთხეები fill button', () => {
  it('green on the inner face, red on the outer, until a click turns one', () => {
    const marks = cornerMarks(sketch, {});
    expect(marks.filter((m) => m.green).map((m) => m.pathId)).toEqual(['i', 'i', 'i', 'i']);
    const turned = cornerMarks(sketch, { [cornerKey('i', 20, 20)]: false, [cornerKey('o', 0, 0)]: true });
    expect(turned.find((m) => m.key === cornerKey('i', 20, 20))!.green).toBe(false);
    expect(turned.find((m) => m.key === cornerKey('o', 0, 0))!.green).toBe(true);
  });

  it('puts a შიდა კუთხე 300 in every green corner, inside the room, at the vertex', () => {
    const { add } = innerCornerPieces(cornerMarks(sketch, {}), materials, [], 300);
    expect(add).toHaveLength(4);
    for (const p of add) {
      const m = byId.get(p.materialId)!;
      expect(m.name).toBe('შიდა კუთხე 20*20*300');
      const b = pieceBounds(p, m);
      // inside the inner face, never back across it into the pour
      expect(b.x).toBeGreaterThanOrEqual(20 - 0.01);
      expect(b.y).toBeGreaterThanOrEqual(20 - 0.01);
      expect(b.x + b.w).toBeLessThanOrEqual(380 + 0.01);
      expect(b.y + b.h).toBeLessThanOrEqual(280 + 0.01);
    }
    // each in its own corner, touching it
    const corners = add.map((p) => pieceBounds(p, byId.get(p.materialId)!));
    expect(corners.some((b) => b.x === 20 && b.y === 20)).toBe(true);
    expect(corners.some((b) => b.x + b.w === 380 && b.y + b.h === 280)).toBe(true);
  });

  it('150 when asked, and a corner that has one already is left', () => {
    const marks = cornerMarks(sketch, {});
    const first = innerCornerPieces(marks, materials, [], 150).add;
    expect(byId.get(first[0].materialId)!.name).toBe('შიდა კუთხე 20*20*150');
    expect(innerCornerPieces(marks, materials, first, 300).add).toHaveLength(0);
  });

  it('a red corner gets nothing', () => {
    const marks = cornerMarks(sketch, { [cornerKey('i', 20, 20)]: false });
    expect(innerCornerPieces(marks, materials, [], 300).add).toHaveLength(3);
  });

  it('a click finds the tint in the corner quarter', () => {
    const marks = cornerMarks(sketch, {});
    expect(cornerMarkAt(marks, { x: 30, y: 30 }, 25)!.key).toBe(cornerKey('i', 20, 20));
    expect(cornerMarkAt(marks, { x: -10, y: -10 }, 25)!.key).toBe(cornerKey('o', 0, 0));
    expect(cornerMarkAt(marks, { x: 200, y: 150 }, 25)).toBeNull();
  });
});
