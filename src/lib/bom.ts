import { addCounted } from './postKits';
import type { Category, DrawingDoc, Material, Piece } from '../types';
import { boltQuantities, isCountedPart } from './quantities';
import { pieceQty } from './geometry';
import type { KindsOn } from './boltKinds';
import { areaRule, isAreaOff } from './calcRules';
import { CATEGORIES, CATEGORY_ORDER } from '../data/categories';
import { isLinear, lengthCm } from './geometry';
import {
  OPEN_YARD,
  availableFor,
  commitmentsByMaterial,
  emptyCommitment,
  stockView,
  totalStock,
  type Commitment,
} from './inventory';

export interface BomRow {
  material: Material;
  /** how many of this material are placed on the current drawing */
  used: number;
  /** what was counted, when an amount typed in for the drawing replaced it */
  counted?: number;
  /** owned across every warehouse */
  stock: number;
  /** what this drawing may draw on (owned less other active jobs) − used; negative means shortage */
  remaining: number;
  /** placed across every drawing in the project */
  committed: number;
  /** stock − committed everywhere (negative means over-committed) */
  available: number;
  shortage: boolean;
  /** total length in metres (linear materials only) */
  lengthM: number;
  /** total area in m² (non-linear materials only) */
  areaM2: number;
  /** used × unit weight, kg */
  weightKg: number;
  weightMissing: boolean;
}

export interface BomGroup {
  category: Category;
  label: string;
  color: string;
  rows: BomRow[];
  pieces: number;
  lengthM: number;
  areaM2: number;
  weightKg: number;
  shortages: number;
}

export interface Bom {
  groups: BomGroup[];
  totalPieces: number;
  totalLengthM: number;
  totalAreaM2: number;
  totalWeightKg: number;
  shortageCount: number;
  /** rows whose weight is unset, so the total is a lower bound */
  unweighedRows: number;
  /** pieces whose material no longer exists in the catalog */
  orphanPieces: number;
}

/**
 * Length in metres for one piece of this material.
 *
 * Every structural element has a real length: a "პანელი 30*300" is 3 m long,
 * exactly like a 3 m waler. Length used to be counted only for `shape: 'line'`
 * materials, so panels, corners and fillers — most of a real order — reported
 * nothing and the total read far too low.
 *
 * Accessories are the exception: a nut or a clamp is ordered by the piece, and
 * neither a length nor an area means anything for it.
 */
export function unitLengthM(m: Material): number {
  // A length means something for a bar or a beam, and for the faces' height;
  // never for a fitting - 130 კონექტორები came out as "10.40 მ" (2026-12-05).
  if (m.category === 'acc') return 0;
  if (m.category === 'corner' && m.shape !== 'L') return 0;
  return lengthCm(m) / 100;
}

/**
 * Formwork face area in m² for one piece — only the materials that actually
 * form the concrete face (panels, fillers, corners). Linear members have a
 * profile, not a face, and accessories have neither.
 */
/**
 * The m² one piece counts for: the rule set in დათვლა when there is one
 * (2026-12-06), else the general formula (`baseAreaM2`).
 */
export function unitAreaM2(m: Material): number {
  // Switched off in დათვლა: adds nothing to any area (2026-12-06).
  return isAreaOff(m.id) ? 0 : ruledAreaM2(m);
}

/** The m² of one piece by the rule or the formula, whether or not it is switched off. */
export function ruledAreaM2(m: Material): number {
  return areaRule(m.id) ?? baseAreaM2(m);
}

/** The general formula: width × height, both legs for an inside corner. */
export function baseAreaM2(m: Material): number {
  // Only what forms the concrete face counts (the user, 2026-12-05): every
  // panel, every ჩაკერება and every შიდა კუთხე - nothing else, not a გარე
  // კუთხე, a კონექტორი or a დგარი.
  if (m.category === 'panel' || m.category === 'filler') return (m.w * m.h) / 10000;
  if (isInnerCornerMaterial(m)) {
    // Both legs face the concrete: a 20 × 20 profile is 0.2 + 0.2 = 0.4 m
    // wide, times its height - 0.4 × 3 for a 300 (it was 0.2 × 3).
    return (2 * m.w * m.h) / 10000;
  }
  return 0;
}

/** A შიდა კუთხე profile. */
export function isInnerCornerMaterial(m: Material): boolean {
  return m.category === 'corner' && m.shape === 'L' && m.name.includes('შიდა');
}

/**
 * Live bill of materials for the pieces passed in (normally the active drawing).
 *
 * Each row carries both a length and an area; see `unitLengthM` / `unitAreaM2`
 * for which materials get which.
 *
 * `documents` is optional: when supplied, each row also reports how much of the
 * stock is committed across every drawing, not just this one, and shortages
 * are counted against what the other active drawings leave free - or not at
 * all, when the open drawing is unimportant.
 */
export function buildBom(
  materials: Material[],
  pieces: Piece[],
  documents: DrawingDoc[] = [],
  activeDocId = '',
  /**
   * The ჭანჭიკი kinds the drawing has on. Given, every ჭანჭიკი, ვოლერი and
   * შტირი is listed at its real quantity - five კონექტორები for one mark up a
   * 300, worked-out ones too - not as the number of marks (see quantities.ts).
   */
  kinds?: KindsOn,
): Bom {
  const byId = new Map(materials.map((m) => [m.id, m]));
  const real = kinds ? boltQuantities(pieces, byId, materials, kinds) : null;
  // Amounts typed in for this drawing win over the counted ones (DrawingInfo.qtyOverrides).
  const overrides = documents.find((d) => d.id === activeDocId)?.info?.qtyOverrides ?? {};
  const commitments: Map<string, Commitment> = documents.length
    ? commitmentsByMaterial(documents, activeDocId)
    : new Map();
  const view = documents.length ? stockView(documents, activeDocId) : OPEN_YARD;

  const used = new Map<string, number>();
  let orphanPieces = 0;
  for (const p of pieces) {
    if (!byId.has(p.materialId)) {
      orphanPieces++;
      continue;
    }
    // A დგარი kit counts as its parts (POST_KIT_PARTS).
    addCounted(used, p.materialId, pieceQty(p), (id) => byId.has(id));
  }

  const groups: BomGroup[] = [];
  let totalPieces = 0;
  let totalLengthM = 0;
  let totalAreaM2 = 0;
  let totalWeightKg = 0;
  let shortageCount = 0;
  let unweighedRows = 0;

  for (const category of CATEGORY_ORDER) {
    const rows: BomRow[] = [];
    let pieceCount = 0;
    let lengthM = 0;
    let areaM2 = 0;
    let weightKg = 0;
    let shortages = 0;

    for (const m of materials) {
      if (bomGroupOf(m) !== category) continue;
      const counted = real && isCountedPart(m) ? (real.get(m.id) ?? 0) : (used.get(m.id) ?? 0);
      const set = overrides[m.id];
      const count = typeof set === 'number' && Number.isFinite(set) && set >= 0 ? set : counted;
      if (count === 0) continue; // BOM only lists what is actually used

      const rowLength = count * unitLengthM(m);
      const rowArea = count * unitAreaM2(m);
      const stock = totalStock(m);
      const commitment = commitments.get(m.id) ?? emptyCommitment();
      const rowWeight = count * m.weight;
      const free = availableFor(m, view);
      // A ჭანჭიკი nobody has entered stock for is not short (see remaining.ts).
      const shortage = !view.unlimited && count > free && !(real && isCountedPart(m) && stock <= 0);

      rows.push({
        material: m,
        used: count,
        ...(count !== counted ? { counted } : {}),
        stock,
        remaining: free - count,
        committed: commitment.committed,
        available: stock - commitment.committed,
        shortage,
        lengthM: rowLength,
        areaM2: rowArea,
        weightKg: rowWeight,
        weightMissing: m.weight <= 0,
      });

      pieceCount += count;
      lengthM += rowLength;
      areaM2 += rowArea;
      weightKg += rowWeight;
      if (shortage) shortages++;
      if (m.weight <= 0) unweighedRows++;
    }

    if (!rows.length) continue;
    rows.sort((a, b) => b.used - a.used || a.material.name.localeCompare(b.material.name, 'ka'));

    groups.push({
      category,
      label: CATEGORIES[category].name,
      color: CATEGORIES[category].color,
      rows,
      pieces: pieceCount,
      lengthM,
      areaM2,
      weightKg,
      shortages,
    });

    totalPieces += pieceCount;
    totalLengthM += lengthM;
    totalAreaM2 += areaM2;
    totalWeightKg += weightKg;
    shortageCount += shortages;
  }

  return {
    groups,
    totalPieces,
    totalLengthM,
    totalAreaM2,
    totalWeightKg,
    shortageCount,
    unweighedRows,
    orphanPieces,
  };
}

/**
 * The list group a part goes in. Every ჭანჭიკი - the old აქსესუარები, the
 * tie rods, the counted parts, the კუთხის კონექტორები wherever a catalog
 * filed them - is one ჭანჭიკები group (the user, 2026-12-12).
 */
export function bomGroupOf(m: Material): Material['category'] {
  // The walers keep their own group - ვოლერები / სამაგრები.
  if (m.category === 'waler') return 'waler';
  if (m.category === 'acc' || m.category === 'rod' || isCountedPart(m) || m.name.includes('კონექტორ')) return 'acc';
  return m.category;
}

/** Used-count per material id — handy for the palette and inventory panels. */
export function usageByMaterial(pieces: Piece[]): Map<string, number> {
  const map = new Map<string, number>();
  for (const p of pieces) map.set(p.materialId, (map.get(p.materialId) ?? 0) + 1);
  return map;
}

/** "45 × 300" — plain size for tables (the column header carries the unit). */
export function sizeLabel(m: Material): string {
  // A waler or a rod is a length: "300", not "300 × 12" (the user, 2026-12-12).
  if (m.category === 'waler' || isLinear(m)) return `${lengthCm(m)}`;
  return `${m.w} × ${m.h}`;
}

/**
 * Size as it appears on the drawing: linear materials (walers, rods, posts) are
 * labelled with their length alone, everything else with width × height.
 */
export function drawingSizeLabel(m: Material): string {
  return isLinear(m) ? `${lengthCm(m)} სმ` : `${m.w} × ${m.h}`;
}

export function fmtNum(n: number, digits = 2): string {
  if (!Number.isFinite(n)) return '0';
  const rounded = Math.round(n * 10 ** digits) / 10 ** digits;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(digits);
}

