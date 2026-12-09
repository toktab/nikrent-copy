import type { FreshGroup, Piece } from '../types';
import type { KindKey } from './boltKinds';

/**
 * Whether a worked-out rule must still leave this piece alone (Piece.fresh).
 *
 * A piece put down since the last ავტომატურად თავიდან დასმა is fresh: no
 * შტირი, ვოლერი or corner connector is worked out for it by itself (the user,
 * 2026-12-05). Clicking a kind's row in ჭანჭიკები lets that one kind's rule
 * see it (Piece.settled, the user 2026-12-09) - the others still wait.
 */
export function isFreshFor(p: Piece, group: FreshGroup): boolean {
  return !!p.fresh && !p.settled?.includes(group);
}

/** Which worked-out rule a ჭანჭიკები kind hangs on, if it is a worked-out one. */
export function freshGroupOf(kind: KindKey): FreshGroup | null {
  switch (kind) {
    // ქანჩი + დისკო and ჩამკეტი fix sit on the ends of the შტირები.
    case 'rods':
    case 'nuts':
    case 'latches':
      return 'rods';
    case 'walers':
      return 'walers';
    case 'cornerConnectors':
    case 'halfHead':
    case 'innerConnectors':
    case 'smallNuts':
    case 'fullHead':
      return 'cc';
    default:
      return null;
  }
}

/** The fresh pieces let into `group`'s rule; the same array when nothing changes. */
export function settleFor(pieces: Piece[], group: FreshGroup): Piece[] {
  if (!pieces.some((p) => isFreshFor(p, group))) return pieces;
  return pieces.map((p) => (isFreshFor(p, group) ? { ...p, settled: [...(p.settled ?? []), group] } : p));
}
