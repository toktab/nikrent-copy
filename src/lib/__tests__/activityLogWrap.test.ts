import { describe, expect, it, vi } from 'vitest';

/**
 * The wrapper on the real store, with the server swapped for a list: what a
 * person does in the editor arrives as log rows, a drag as one row, and the
 * name a caller gives (ყველას შევსება) wins over the action's own.
 */

const inserted: unknown[][] = [];
vi.mock('../supabase', () => ({
  isConfigured: false,
  initialUrlHash: '',
  supabase: {
    from: () => ({
      insert: async (rows: unknown[]) => {
        inserted.push(rows);
        return { error: null };
      },
    }),
    auth: { getSession: async () => ({ data: { session: null } }) },
  },
  requireSupabase: () => {
    throw new Error('not in tests');
  },
  isRemembered: () => true,
  setRemembered: () => {},
}));

const { useEditorStore } = await import('../../store/useEditorStore');
const { installActivityLog, flushActivity, withActivityLabel } = await import('../activityLog');

describe('the activity log on the store', () => {
  it('logs an add, merges a drag into one move, and names a fill-all as such', async () => {
    installActivityLog(useEditorStore);
    const s = () => useEditorStore.getState();
    const panel = s().materials.find((m) => m.name === 'პანელი 90*300') ?? s().materials[0];

    s().addPiece(panel.id, 0, 0);
    const id = s().pieces[s().pieces.length - 1].id;
    s().setSelection([id]);
    for (let i = 0; i < 10; i++) s().nudgeSelection(5, 0);
    // a Delete with nothing selected changes nothing and is not logged
    s().setSelection([]);
    s().deleteSelected();
    withActivityLabel('ყველას შევსება', () => s().applyLayout([], [id]));
    await flushActivity();

    const rows = inserted.flat() as Array<{ action: string; label: string; summary: string; details: { count?: number } }>;
    expect(rows.map((r) => r.label)).toEqual(['ელემენტის დამატება', 'გადაადგილება', 'ყველას შევსება']);
    expect(rows[0].summary).toBe(`დაემატა 1: ${panel.name} × 1`);
    expect(rows[1].details.count).toBe(10);
    expect(rows[1].summary).toMatch(/^გადაადგილდა 1 ელემენტი/);
    expect(rows[2].summary).toBe(`წაიშალა 1: ${panel.name} × 1`);
  });
});
