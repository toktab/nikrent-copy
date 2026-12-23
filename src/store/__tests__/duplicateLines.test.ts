import { beforeEach, describe, expect, it } from 'vitest';
import { useEditorStore } from '../useEditorStore';
import type { SketchPath } from '../../types';

/** დუბლირება on drawn lines, not only on pieces (the user, 2026-12-23). */
const L = (): SketchPath => ({
  id: 'k',
  perimeter: 'inner',
  points: [
    { x: 0, y: 0 },
    { x: 400, y: 0 },
    { x: 400, y: 300 },
  ],
});

const st = () => useEditorStore.getState();

describe('duplicateSelected with lines', () => {
  beforeEach(() => {
    useEditorStore.setState({
      sketch: [L()],
      pieces: [],
      selectedIds: [],
      selectedSketchIds: ['k'],
      selectedSketchPart: { pathId: 'k', kind: 'leg', index: 0 },
      past: [],
      future: [],
    });
  });

  it('copies a picked line, clear of the original, and picks the copy', () => {
    st().duplicateSelected();
    expect(st().sketch).toHaveLength(2);
    const copy = st().sketch[1];
    expect(copy.id).not.toBe('k');
    expect(copy.perimeter).toBe('inner');
    // 400 wide + 100 gap, on the 5 cm grid, straight to the right.
    expect(copy.points).toEqual([
      { x: 500, y: 0 },
      { x: 900, y: 0 },
      { x: 900, y: 300 },
    ]);
    expect(st().selectedSketchIds).toEqual([copy.id]);
    expect(st().selectedSketchPart).toBeNull();
    // The original is untouched.
    expect(st().sketch[0].points[0]).toEqual({ x: 0, y: 0 });
  });

  it('is one undo step', () => {
    st().duplicateSelected();
    st().undo();
    expect(st().sketch).toHaveLength(1);
  });

  it('moves pieces picked with the lines by the same amount', () => {
    const material = st().materials.find((m) => m.category === 'panel')!;
    useEditorStore.setState({
      pieces: [{ id: 'p', materialId: material.id, x: 0, y: -9, rot: 0 }],
      selectedIds: ['p'],
    });
    st().duplicateSelected();
    const copy = st().pieces.find((p) => p.id !== 'p')!;
    const line = st().sketch[1];
    expect(copy.x - 0).toBe(line.points[0].x - 0);
    expect(copy.y).toBe(-9);
  });

  it('does nothing with nothing picked', () => {
    useEditorStore.setState({ selectedSketchIds: [], selectedSketchPart: null });
    st().duplicateSelected();
    expect(st().sketch).toHaveLength(1);
  });
});
