import { describe, expect, it } from 'vitest';
import { useEditorStore } from '../../store/useEditorStore';
import { LOGGED_ACTIONS, describeChange, type Snapshot } from '../activityLog';
import { GAP_MS, groupActivity, groupVerb, type ActivityEntry } from '../activityGroups';

const base: Snapshot = {
  pieces: [],
  sketch: [],
  measures: [],
  documents: [{ id: 'd1', name: 'ბლოკი 2', status: 'active' }],
  materials: [
    { id: 'p90', name: 'პანელი 90*300' },
    { id: 'p45', name: 'პანელი 45*300' },
  ],
  warehouses: [],
  activeDocId: 'd1',
};

describe('the activity log', () => {
  it('wraps only actions the store really has - a renamed action would silently stop being logged', () => {
    const state = useEditorStore.getState() as unknown as Record<string, unknown>;
    const missing = LOGGED_ACTIONS.filter((name) => typeof state[name] !== 'function');
    expect(missing).toEqual([]);
  });

  it('names what was added and deleted, by catalog name and count', () => {
    const before = { ...base, pieces: [{ id: 'a', materialId: 'p45', x: 0, y: 0, rot: 0 }] };
    const after = {
      ...base,
      pieces: [
        { id: 'b', materialId: 'p90', x: 0, y: 0, rot: 0 },
        { id: 'c', materialId: 'p90', x: 90, y: 0, rot: 0 },
      ],
    };
    expect(describeChange(before, after)).toEqual([
      'დაემატა 2: პანელი 90*300 × 2',
      'წაიშალა 1: პანელი 45*300 × 1',
    ]);
  });

  it('counts moves and rotations, and says by how much it moved', () => {
    const p = { id: 'a', materialId: 'p90', x: 0, y: 0, rot: 0 };
    const lines = describeChange(
      { ...base, pieces: [p] },
      { ...base, pieces: [{ ...p, x: 15, y: -5, rot: 90 }] },
    );
    expect(lines).toEqual(['გადაადგილდა 1 ელემენტი (15, -5 სმ)', 'მოტრიალდა 1 ელემენტი']);
  });

  it('says which way a line changed side', () => {
    const line = { id: 'l', points: [{ x: 0, y: 0 }, { x: 100, y: 0 }], perimeter: 'inner' as const };
    const lines = describeChange(
      { ...base, sketch: [line] },
      { ...base, sketch: [{ ...line, perimeter: 'outer' }] },
    );
    expect(lines).toEqual(['მხარე: შიდა → გარე (1 ხაზი)']);
  });

  it('reads switching drawings as opening one, not as deleting every piece', () => {
    const docs = [...base.documents, { id: 'd2', name: 'ბლოკი 3' }];
    const lines = describeChange(
      { ...base, documents: docs, pieces: [{ id: 'a', materialId: 'p90', x: 0, y: 0, rot: 0 }] },
      { ...base, documents: docs, activeDocId: 'd2', pieces: [] },
    );
    expect(lines).toEqual(['გაიხსნა „ბლოკი 3“']);
  });
});

function row(id: number, minutesAgo: number, user: string, doc: string | null, action = 'deleteSelected'): ActivityEntry {
  return {
    id,
    occurred_at: new Date(Date.UTC(2026, 11, 8, 12, 0) - minutesAgo * 60_000).toISOString(),
    user_id: user,
    user_email: `${user}@x.ge`,
    user_name: user === 'u1' ? 'ბადრი' : '',
    ip: '10.0.0.1',
    action,
    label: '',
    summary: '',
    details: null,
    doc_id: doc,
    doc_name: doc,
  };
}

describe('the ლოგები page grouping', () => {
  it('keeps one person on one drawing together, and splits on another person, drawing or a long pause', () => {
    const gapMin = GAP_MS / 60_000;
    const groups = groupActivity([
      row(6, 0, 'u1', 'd1'),
      row(5, 2, 'u1', 'd1'),
      row(4, 3, 'u2', 'd1'),
      row(3, 4, 'u1', 'd2'),
      row(2, 5, 'u1', 'd2'),
      row(1, 6 + gapMin, 'u1', 'd2'),
    ]);
    expect(groups.map((g) => g.entries.map((e) => e.id))).toEqual([[6, 5], [4], [3, 2], [1]]);
    expect(groups[0].userName).toBe('ბადრი');
    // no name on the profile: the email stands in
    expect(groups[1].userName).toBe('u2@x.ge');
  });

  it('calls a sign-in a sign-in, not an edit', () => {
    const [g] = groupActivity([row(1, 0, 'u1', null, 'sign_in')]);
    expect(groupVerb(g)).toBe('შევიდა სისტემაში');
  });
});
