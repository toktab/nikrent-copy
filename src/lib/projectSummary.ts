import type { DrawingDoc, Material } from '../types';
import { CATEGORY_ORDER } from '../data/categories';
import { countPieces } from './inventory';
import { boltQuantities, isCountedPart } from './quantities';
import { normalizeKindsOn } from './boltKinds';

/**
 * One drawing in a few numbers: what it uses and how much of it.
 *
 * For the drawings menu - the hover line and the details window - which look
 * at drawings other than the open one, so this works from a `DrawingDoc` and
 * never from the store's mirrored `pieces`.
 */
export interface ProjectPart {
  material: Material;
  count: number;
}

export interface ProjectSummary {
  /** pieces placed */
  pieces: number;
  /** distinct components */
  kinds: number;
  /** kg, over the parts whose weight is known */
  weightKg: number;
  /** most-used first, then by category order and name - the hover reads the top */
  parts: ProjectPart[];
  /** pieces whose material has left the catalog */
  orphans: number;
}

export function projectSummary(doc: DrawingDoc, materials: Material[]): ProjectSummary {
  const byId = new Map(materials.map((m) => [m.id, m]));
  const rank = new Map(CATEGORY_ORDER.map((c, i) => [c, i]));
  const parts: ProjectPart[] = [];
  let orphans = 0;
  let weightKg = 0;
  // Every ჭანჭიკი, ვოლერი and შტირი at its real quantity, as the list, the
  // PDF and the info window count it - not one per mark: a ბაყაყი mark up a
  // 300 is four, and the details window said 8 where the list said 32.
  const real = boltQuantities(doc.pieces, byId, materials, normalizeKindsOn(doc.info?.bolts));
  const counts = new Map<string, number>();
  for (const [id, count] of countPieces(doc.pieces)) {
    const material = byId.get(id);
    if (!material) {
      orphans += count;
      continue;
    }
    if (!isCountedPart(material)) counts.set(id, count);
  }
  for (const m of materials) if (isCountedPart(m) && (real.get(m.id) ?? 0) > 0) counts.set(m.id, real.get(m.id)!);
  for (const [id, count] of counts) {
    const material = byId.get(id)!;
    parts.push({ material, count });
    weightKg += count * material.weight;
  }
  parts.sort(
    (a, b) =>
      b.count - a.count ||
      (rank.get(a.material.category) ?? 0) - (rank.get(b.material.category) ?? 0) ||
      a.material.name.localeCompare(b.material.name, 'ka'),
  );
  return { pieces: doc.pieces.length, kinds: parts.length, weightKg, parts, orphans };
}
