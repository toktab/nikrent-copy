import { describe, expect, it } from 'vitest';
import { autoBolts, claimMoved, isAutoBoltPiece, rememberGone, structureKey } from '../autoBolts';
import { isFrog } from '../clamps';
import { SEED_MATERIALS } from '../../data/seedCatalog';
import type { Piece } from '../../types';

/*
 * The ჭანჭიკები found by themselves while the scheme is drawn (the user,
 * 2026-12-12) - no reset button, deletions and moves by hand respected.
 */
const byId = new Map(SEED_MATERIALS.map((m) => [m.id, m]));
let n = 0;
const newId = () => `a${n++}`;
const put = (materialId: string, x: number, y: number): Piece => ({ id: `p${n++}`, materialId, x, y, rot: 0 });
const frogs = (pieces: Piece[]) => pieces.filter((p) => isFrog(byId.get(p.materialId)!));

// Two panels end to end on one face: a ბაყაყი goes across their joint.
const run = () => [put('panel-90x300', 0, 0), put('panel-90x300', 90, 0)];

describe('autoBolts', () => {
  it('puts a ბაყაყი on two panels side by side, tagged automatic', () => {
    const out = autoBolts(run(), byId, SEED_MATERIALS, [], newId);
    expect(frogs(out)).toHaveLength(1);
    expect(frogs(out).every((p) => isAutoBoltPiece(p, byId))).toBe(true);
  });

  it('changes nothing - the same array - when run again', () => {
    const once = autoBolts(run(), byId, SEED_MATERIALS, [], newId);
    expect(autoBolts(once, byId, SEED_MATERIALS, [], newId)).toBe(once);
  });

  it('takes its piece away again when the panels part', () => {
    const once = autoBolts(run(), byId, SEED_MATERIALS, [], newId);
    const moved = once.map((p) => (p.materialId === 'panel-90x300' && p.x === 90 ? { ...p, x: 300 } : p));
    expect(frogs(autoBolts(moved, byId, SEED_MATERIALS, [], newId))).toHaveLength(0);
  });

  it('does not put back one deleted by hand', () => {
    const once = autoBolts(run(), byId, SEED_MATERIALS, [], newId);
    const gone = new Set(frogs(once).map((p) => p.id));
    const after = rememberGone(once, gone, byId).filter((p) => !gone.has(p.id));
    expect(frogs(autoBolts(after, byId, SEED_MATERIALS, [], newId))).toHaveLength(0);
  });

  it('leaves one moved by hand where it was put, and none in its old place', () => {
    const once = autoBolts(run(), byId, SEED_MATERIALS, [], newId);
    const f = frogs(once)[0];
    const moved = claimMoved(once, once.map((p) => (p.id === f.id ? { ...p, y: p.y + 50 } : p)), byId);
    const again = autoBolts(moved, byId, SEED_MATERIALS, [], newId);
    expect(frogs(again)).toHaveLength(1);
    expect(frogs(again)[0].y).toBe(f.y + 50);
  });

  it('keys a pass on the panels only', () => {
    const pieces = run();
    const once = autoBolts(pieces, byId, SEED_MATERIALS, [], newId);
    expect(structureKey(once, byId)).toBe(structureKey(pieces, byId));
  });
});
