import { addCounted } from './postKits';
import type { Material, Piece } from '../types';
import { boltInfoOf } from './boltInfo';
import { pieceQty } from './geometry';
import { boltTotals } from './boltMarks';
import type { KindsOn } from './boltKinds';
import { CONNECTORS_PER_JOINT, connectorMaterial, fullHeadTotals, isRod, rodSizes } from './bolts';
import { clampEach, isCrocodile, isFrog } from './clamps';
import {
  cornerConnectorSpots,
  cornerConnectorTotals,
  isFullHeadPart,
  isHalfHeadPart,
  isSmallNutPart,
  kindSpots,
  placedHeadCount,
  smallNutTotals,
} from './cornerConnectors';
import { isConnector, isLatch, isNut, isPanelHolder } from './geometry';
import { placedWalers, soloPanels, walerSizes, walerTotals } from './walers';

/**
 * The REAL quantity of every ჭანჭიკი the drawing needs, by catalog part.
 *
 * One mark on the plan is often several on site - five კონექტორები up a 300,
 * three ვოლერები, four ბაყაყი - and the delivery list counted the marks: two
 * კონექტორი symbols went out as "2" instead of 2 × 5 (the user, 2026-11-16 -
 * "don't let this kind of error occur again"). This is the one place that
 * turns marks into parts, worked out and placed together, the way the
 * ჭანჭიკები menu counts them, and the list, the PDF and the stock check all
 * read it.
 *
 * Keyed by material id. A material in it is counted from here and never from
 * its pieces on the plan; see `isCountedPart`.
 */
export function boltQuantities(
  pieces: Piece[],
  byId: Map<string, Material>,
  materials: Material[],
  on: KindsOn,
): Map<string, number> {
  const out = new Map<string, number>();
  const add = (m: Material | undefined, n: number) => {
    if (!m || !(n > 0)) return;
    out.set(m.id, (out.get(m.id) ?? 0) + n);
  };
  const first = (is: (m: Material) => boolean, id?: string) =>
    (id ? materials.find((m) => m.id === id) : undefined) ?? materials.find(is);

  const totals = boltTotals(pieces, byId, on);
  const spots = cornerConnectorSpots(pieces, byId);
  const cc = cornerConnectorTotals(kindSpots(spots, on));

  // კონექტორი 25 სმ: the T-joint ones and the corner ones are one part (2026-11-07).
  add(
    connectorMaterial(materials),
    totals.connectors + (on.cornerConnectors ? cc.connectors : 0) + (on.innerConnectors ? cc.innerConnectors : 0),
  );

  // შტირი by length - by the wall it goes through (rodSizes), or as placed.
  if (on.rods) for (const s of rodSizes(pieces, byId, materials)) add(s.material, s.count);
  else
    for (const p of pieces) {
      const m = byId.get(p.materialId);
      if (m && isRod(m)) add(m, pieceQty(p));
    }

  add(first(isNut, 'acc-nut-washer'), totals.nuts);
  add(first(isLatch, 'acc-latch-fix'), totals.latches);
  add(first(isPanelHolder, 'acc-panel-concrete-anchor'), totals.holders);
  add(first(isCrocodile, 'acc-latch-adjustable'), totals.crocodiles);
  add(first(isFrog, 'acc-frog'), totals.frogs);

  // დგარი და თავი: real pieces, one each - by which one.
  for (const p of pieces) {
    const m = byId.get(p.materialId);
    // A kit as what is in it (POST_KIT_PARTS).
    if (m?.category === 'post') {
      const parts = new Map<string, number>();
      addCounted(parts, m.id, pieceQty(p), (id) => byId.has(id));
      for (const [id, n] of parts) add(byId.get(id), n);
    }
  }

  // ვოლერი by size, and what each one takes.
  const solo = on.walers ? soloPanels(pieces, byId) : [];
  const placed = placedWalers(pieces, byId);
  for (const s of walerSizes(solo, placed, materials)) add(s.material, s.count);
  const w = walerTotals(solo, placed);
  add(first((m) => m.name.includes('ჩასაკეტი'), 'waler-rod-lock'), w.locks);

  // The two 40 სმ heads and the small ბარაშკა.
  add(
    materials.find((m) => m.id === 'corner-connector-40'),
    fullHeadTotals(pieces, byId, { fullHead: true, walers: on.walers }).total,
  );
  let smallPlaced = 0;
  for (const p of pieces) {
    const m = byId.get(p.materialId);
    if (m && isSmallNutPart(m)) smallPlaced += pieceQty(p); // dragged in just to be counted (2026-12-05): its own amount
  }
  // Hand-placed half heads are spots too (kindSpots keeps them): counted once.
  add(first(isHalfHeadPart, 'rod-40-half-head'), cc.halfHead);
  const small = on.smallNuts ? smallNutTotals(spots, pieces, byId).total : smallPlaced;
  add(first(isSmallNutPart, 'acc-small-barashka'), small);

  return out;
}

/**
 * A part whose quantity is `boltQuantities`', not the number of its pieces on
 * the plan: every ჭანჭიკი kind, the ვოლერი beams and the შტირი.
 */
export function isCountedPart(m: Material): boolean {
  return boltInfoOf(m) !== null || m.category === 'waler' || isRod(m);
}

/**
 * How many real parts one mark on the plan stands for, and why - what the
 * right-hand card says when a ჭანჭიკი is clicked (the user, 2026-12-05: "I
 * want to be able to check how much of a height is meant"). Null for a part
 * that is just itself.
 */
export function perMark(
  p: Piece,
  m: Material,
  pieces: Piece[],
  byId: Map<string, Material>,
): { each: number; why: string } | null {
  const qty = pieceQty(p);
  const times = qty > 1 ? ` × ${qty} (ამ ნიშნის რაოდენობა)` : '';
  if (isConnector(m)) {
    return { each: CONNECTORS_PER_JOINT * qty, why: `T-შეერთებაზე ${CONNECTORS_PER_JOINT} ცალი სიმაღლეზე${times}` };
  }
  if (isCrocodile(m) || isFrog(m)) {
    const each = clampEach(p, m, pieces, byId);
    const why =
      each === 12
        ? 'გარე კუთხე 300-ზე - 12 ცალი'
        : each >= 4
          ? '300-იან პანელზე - 4 ცალი სიმაღლეზე'
          : '150 / 90-იან პანელზე - 2 ცალი სიმაღლეზე';
    return { each: each * qty, why: why + times };
  }
  if (isHalfHeadPart(m) || isFullHeadPart(m)) {
    const each = placedHeadCount(p, m, pieces, byId);
    return {
      each: each * qty,
      why: (each >= 5 ? '300-იან პანელთან - 5 ცალი სიმაღლეზე' : '150 / 90-იან პანელთან (ან ცალკე) - 2 ცალი') + times,
    };
  }
  if (m.category === 'post' || isSmallNutPart(m) || isPanelHolder(m)) {
    return qty > 1 ? { each: qty, why: 'ამ ნიშნის რაოდენობა' } : null;
  }
  if (isRod(m) || isNut(m) || isLatch(m)) {
    // One rod (nut, fix) per piece, stacked up the height: the stack is the count.
    return qty > 1 ? { each: qty, why: 'ამ ნიშნის რაოდენობა' } : null;
  }
  return qty > 1 ? { each: qty, why: 'ამ ნიშნის რაოდენობა' } : null;
}
