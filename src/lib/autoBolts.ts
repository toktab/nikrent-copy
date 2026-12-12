import type { Material, Piece, SketchPath } from '../types';
import { boltKindOf, type BoltKindName } from './boltMarks';
import { materializeBolts } from './replace';
import { pieceCentre } from './bolts';

/**
 * The ჭანჭიკები found by themselves while the scheme is drawn (the user,
 * 2026-12-12): "the program should IDENTIFY them by the rules, like
 * ავტომატურად თავიდან დასმა did" - with no button to press, and hidden until
 * their eye is turned on.
 *
 * Most kinds are worked out live from the panels and need nothing here: rods,
 * nuts, latches, the corner connectors, the 40 / 20 სმ heads, ბარაშკა. The
 * ones the reset used to put down as real pieces - კონექტორები at T-joints,
 * ნიანგი, ბაყაყი - are put down here, tagged `auto`, every time the panels
 * change. Each pass takes its own earlier pieces away first, so a panel moved
 * or deleted never leaves one behind.
 *
 * What a person did to one of them stays done:
 *   - deleted: its place is remembered as a `gone:` tag (`GONE`) on the
 *     nearest panel, and nothing is put there again;
 *   - moved: it stops being `auto` - it is theirs now, kept like any piece
 *     put down by hand.
 * ვოლერები and დგარი are not here: set by hand (see AUTO_KINDS).
 */
export const AUTO_PIECE_KINDS: BoltKindName[] = ['connectors', 'crocodiles', 'frogs'];

/** The boltsOff entry for an automatic piece a person deleted: `gone:x,y,z`, world cm. */
export const GONE = 'gone:';

const STRUCTURE = new Set(['panel', 'filler', 'corner']);

/** A pass is due when this changes: the panels, fillers and corners, where they stand. */
export function structureKey(pieces: Piece[], byId: Map<string, Material>): string {
  const parts: string[] = [];
  for (const p of pieces) {
    const m = byId.get(p.materialId);
    if (!m || !STRUCTURE.has(m.category)) continue;
    parts.push(`${p.id}|${p.materialId}|${Math.round(p.x * 10)}|${Math.round(p.y * 10)}|${p.rot}|${Math.round(p.z ?? 0)}`);
  }
  return parts.sort().join(';');
}

/** One of the pieces this pass puts down and takes away. */
export function isAutoBoltPiece(p: Piece, byId: Map<string, Material>): boolean {
  if (!p.auto) return false;
  const m = byId.get(p.materialId);
  const kind = m && boltKindOf(m);
  return !!kind && AUTO_PIECE_KINDS.includes(kind);
}

const spotKey = (x: number, y: number, z: number) => `${Math.round(x)},${Math.round(y)},${Math.round(z)}`;

/** The places of automatic pieces a person deleted. */
function goneSpots(pieces: Piece[]): Array<{ x: number; y: number; z: number }> {
  const out: Array<{ x: number; y: number; z: number }> = [];
  for (const p of pieces) {
    for (const t of p.boltsOff ?? []) {
      if (!t.startsWith(GONE)) continue;
      const [x, y, z] = t.slice(GONE.length).split(',').map(Number);
      if ([x, y, z].every(Number.isFinite)) out.push({ x, y, z });
    }
  }
  return out;
}

/**
 * `pieces` with the automatic ჭანჭიკები redone. Returns the same array when
 * nothing changed, so a caller can tell.
 */
export function autoBolts(
  pieces: Piece[],
  byId: Map<string, Material>,
  materials: Material[],
  sketch: SketchPath[],
  newId: () => string,
): Piece[] {
  const old = pieces.filter((p) => isAutoBoltPiece(p, byId));
  // Nothing is "fresh" any more: everything is worked out as it is drawn.
  let base = pieces
    .filter((p) => !isAutoBoltPiece(p, byId))
    .map((p) => {
      if (!p.fresh) return p;
      const { fresh: _f, ...rest } = p;
      return rest;
    });
  const gone = goneSpots(base);
  const made: Piece[] = [];
  let seen = base;
  for (const kind of AUTO_PIECE_KINDS) {
    const before = seen.length;
    const r = materializeBolts(seen, byId, materials, kind, newId, sketch, false);
    const kindMade: Piece[] = [];
    for (const p of r.pieces.slice(before)) {
      const m = byId.get(p.materialId);
      if (!m) continue;
      const c = pieceCentre(p, m);
      const z = p.z ?? 0;
      if (gone.some((g) => Math.abs(g.z - z) <= 1 && Math.hypot(g.x - c.x, g.y - c.y) <= 3)) continue;
      kindMade.push({ ...p, auto: true });
    }
    made.push(...kindMade);
    // The next kind looks at the drawing with these on it, as the reset did.
    seen = [...seen, ...kindMade];
  }
  // Keep the ids of the ones that are back where they were, so a selection
  // and the undo history do not churn on every pass.
  const oldAt = new Map<string, Piece>();
  for (const p of old) {
    const m = byId.get(p.materialId);
    if (m) oldAt.set(`${p.materialId}@${spotKey(pieceCentre(p, m).x, pieceCentre(p, m).y, p.z ?? 0)}@${p.rot}`, p);
  }
  let same = made.length === old.length;
  const placed = made.map((p) => {
    const m = byId.get(p.materialId)!;
    const c = pieceCentre(p, m);
    const was = oldAt.get(`${p.materialId}@${spotKey(c.x, c.y, p.z ?? 0)}@${p.rot}`);
    if (!was) {
      same = false;
      return p;
    }
    oldAt.delete(`${p.materialId}@${spotKey(c.x, c.y, p.z ?? 0)}@${p.rot}`);
    return was;
  });
  const freshCleared = pieces.some((p) => p.fresh);
  if (same && !freshCleared) return pieces;
  return [...base, ...placed];
}

/**
 * Before automatic pieces are deleted by hand: the `gone:` tag for each, put
 * on the panel / filler / corner nearest it, so the next pass leaves its place
 * empty.
 */
export function rememberGone(pieces: Piece[], removed: Set<string>, byId: Map<string, Material>): Piece[] {
  const tags = new Map<string, string[]>();
  const structure = pieces.filter((p) => !removed.has(p.id) && STRUCTURE.has(byId.get(p.materialId)?.category ?? ''));
  if (!structure.length) return pieces;
  for (const p of pieces) {
    if (!removed.has(p.id) || !isAutoBoltPiece(p, byId)) continue;
    const m = byId.get(p.materialId)!;
    const c = pieceCentre(p, m);
    let best = structure[0];
    let bestD = Infinity;
    for (const q of structure) {
      const qm = byId.get(q.materialId)!;
      const qc = pieceCentre(q, qm);
      const d = Math.hypot(qc.x - c.x, qc.y - c.y);
      if (d < bestD) {
        bestD = d;
        best = q;
      }
    }
    const list = tags.get(best.id) ?? [];
    list.push(GONE + spotKey(c.x, c.y, p.z ?? 0));
    tags.set(best.id, list);
  }
  if (!tags.size) return pieces;
  return pieces.map((p) => (tags.has(p.id) ? { ...p, boltsOff: [...(p.boltsOff ?? []), ...tags.get(p.id)!] } : p));
}

/**
 * Automatic pieces a person takes hold of (moves, turns) become theirs: no
 * longer `auto`, and their old place is remembered as gone, so the next pass
 * does not put another one there.
 */
export function claimAutoBolts(pieces: Piece[], ids: Set<string>, byId: Map<string, Material>): Piece[] {
  const taking = new Set(pieces.filter((p) => ids.has(p.id) && isAutoBoltPiece(p, byId)).map((p) => p.id));
  if (!taking.size) return pieces;
  return rememberGone(pieces, taking, byId).map((p) => {
    if (!taking.has(p.id)) return p;
    const { auto: _a, ...rest } = p;
    return rest;
  });
}

/**
 * `after` with every automatic piece that moved or turned since `before`
 * claimed (see `claimAutoBolts`) - its old place the one remembered.
 */
export function claimMoved(before: Piece[], after: Piece[], byId: Map<string, Material>): Piece[] {
  const was = new Map(before.map((p) => [p.id, p]));
  const moved = new Set<string>();
  for (const p of after) {
    if (!isAutoBoltPiece(p, byId)) continue;
    const b = was.get(p.id);
    if (b && (Math.abs(b.x - p.x) > 0.01 || Math.abs(b.y - p.y) > 0.01 || b.rot !== p.rot)) moved.add(p.id);
  }
  if (!moved.size) return after;
  const tagged = new Map(claimAutoBolts(before, moved, byId).map((p) => [p.id, p]));
  return after.map((p) => {
    if (moved.has(p.id)) {
      const { auto: _a, ...rest } = p;
      return rest;
    }
    const t = tagged.get(p.id);
    const b = was.get(p.id);
    const extra = (t?.boltsOff ?? []).filter((x) => !(b?.boltsOff ?? []).includes(x));
    return extra.length ? { ...p, boltsOff: [...(p.boltsOff ?? []), ...extra] } : p;
  });
}
