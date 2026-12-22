import { describe, expect, it } from 'vitest';
import { undoWouldEmpty } from '../undoGuard';

// The architect's blank drawing (2026-12-22): one pen line, then Ctrl + Z.
const empty = { pieces: [], sketch: [], measures: [] };
const base = { tool: 'select', penPoints: [], pieces: [], sketch: [], measures: [] };

describe('undoWouldEmpty', () => {
  it('asks when the undo takes the only line off the drawing', () => {
    expect(undoWouldEmpty({ ...base, sketch: [{}], past: [empty] })).toBe(true);
  });

  it('does not ask when something stays on the drawing', () => {
    expect(undoWouldEmpty({ ...base, sketch: [{}, {}], past: [{ ...empty, sketch: [{}] }] })).toBe(false);
    expect(undoWouldEmpty({ ...base, sketch: [{}], past: [{ ...empty, pieces: [{}] }] })).toBe(false);
  });

  it('does not ask with nothing to undo, or on an already empty drawing', () => {
    expect(undoWouldEmpty({ ...base, sketch: [{}], past: [] })).toBe(false);
    expect(undoWouldEmpty({ ...base, past: [empty] })).toBe(false);
  });

  it('does not ask mid-line, where undo only takes back a point', () => {
    expect(undoWouldEmpty({ ...base, tool: 'pen', penPoints: [{}], sketch: [{}], past: [empty] })).toBe(false);
  });
});
