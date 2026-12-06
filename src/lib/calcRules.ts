/**
 * The დათვლა window's general rules, made editable (the user, 2026-12-06):
 * "for Area we must be able to edit for example general rule for panel 75*300
 * and change the 0.75 × 3 to something else ... and for the amount too, if it
 * says × 5 we must be able to edit it for each different object ... which
 * applies to everything and everywhere".
 *
 * Two kinds of rule, both company-wide:
 * - area: m² one piece of a catalog part counts for, in place of its width ×
 *   height (`unitAreaM2`);
 * - each: how many parts one place on the plan stands for, by kind and by the
 *   number the program works out there - "შტირი, 5 by a 300" can become 4
 *   without touching "შტირი, 2 by a 150".
 *
 * Kept here, module-wide, because the counting functions are plain functions
 * with many callers (the list, the PDF, the Word file, ნაშთი, the ჭანჭიკები
 * menu): every one of them reads its rule from the same place, so they cannot
 * disagree. The store owns the value and sets it here (setCalcRules).
 */

export interface CalcRules {
  /** m² for one piece, by material id */
  area: Record<string, number>;
  /** parts at one place, by `${line}:${what the program works out}` */
  each: Record<string, number>;
}

export const EMPTY_RULES: CalcRules = { area: {}, each: {} };

/**
 * The lines an "each" rule can belong to: the ჭანჭიკი kinds of boltGroups,
 * then the ones counted on their own.
 */
export type EachLine =
  | 'connectors'
  | 'rods'
  | 'nuts'
  | 'latches'
  | 'holders'
  | 'crocodiles'
  | 'frogs'
  | 'props'
  | 'walers'
  | 'cc'
  | 'inner'
  | 'half'
  | 'full'
  | 'small';

let current: CalcRules = EMPTY_RULES;

export function setCalcRules(rules: CalcRules): void {
  current = rules;
}

export function getCalcRules(): CalcRules {
  return current;
}

export const eachKey = (line: EachLine, base: number) => `${line}:${base}`;

const valid = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0;

/** How many parts a place holds under the rules - `base` when there is none. */
export function ruledEach(line: EachLine, base: number): number {
  const v = current.each[eachKey(line, base)];
  return valid(v) ? v : base;
}

/** The m² one piece counts for under the rules, or null for no rule. */
export function areaRule(materialId: string): number | null {
  const v = current.area[materialId];
  return valid(v) ? v : null;
}

/**
 * Groups of places with the rule put on their "each", and what the program
 * worked out kept as `base`, so the დათვლა window can say ORIGINAL or CHANGED.
 */
export function ruleGroups<G extends { places: number; each: number }>(
  line: EachLine,
  groups: G[],
): Array<G & { base: number }> {
  return groups.map((g) => ({ ...g, base: g.each, each: ruledEach(line, g.each) }));
}

/** Whatever came from storage or a file, made safe to use. */
export function normalizeCalcRules(raw: unknown): CalcRules {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const clean = (o: unknown) => {
    const out: Record<string, number> = {};
    if (o && typeof o === 'object') {
      for (const [k, v] of Object.entries(o as Record<string, unknown>)) if (valid(v)) out[k] = v;
    }
    return out;
  };
  return { area: clean(r.area), each: clean(r.each) };
}

export function ruleCount(rules: CalcRules): number {
  return Object.keys(rules.area).length + Object.keys(rules.each).length;
}
