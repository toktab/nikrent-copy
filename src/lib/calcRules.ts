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
  /** the formula typed for it, "0.8 × 3", shown in its place (2026-12-06) */
  areaText?: Record<string, string>;
  /** parts at one place, by `${line}:${what the program works out}` */
  each: Record<string, number>;
  /** parts switched off in the area count - none of them adds to the area (2026-12-06) */
  areaOff?: Record<string, true>;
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
  const area = clean(r.area);
  const areaText: Record<string, string> = {};
  if (r.areaText && typeof r.areaText === 'object') {
    for (const [k, v] of Object.entries(r.areaText as Record<string, unknown>)) {
      if (k in area && typeof v === 'string' && v.trim()) areaText[k] = v.trim().slice(0, 80);
    }
  }
  const areaOff: Record<string, true> = {};
  if (r.areaOff && typeof r.areaOff === 'object') {
    for (const [k, v] of Object.entries(r.areaOff as Record<string, unknown>)) if (v === true) areaOff[k] = true;
  }
  return { area, areaText, each: clean(r.each), areaOff };
}

/** A part switched off in the area count: it adds nothing to any area total. */
export function isAreaOff(materialId: string): boolean {
  return current.areaOff?.[materialId] === true;
}

/** The formula typed for a part's area, if one was. */
export function areaRuleText(materialId: string): string | null {
  return current.area[materialId] !== undefined ? (current.areaText?.[materialId] ?? null) : null;
}

/**
 * A formula as people write it - "0.75 × 3", "(0.2 + 0.2) * 3", "0,8x3" -
 * worked out. Numbers, + - × x * / · and brackets only; null when it is not
 * one. No eval: a rule is typed by a person and kept for everyone.
 */
export function evalFormula(text: string): number | null {
  const src = text.replace(/,/g, '.').replace(/[×xX·]/g, '*').replace(/\s+/g, '');
  if (!src || /[^0-9.+\-*/()]/.test(src)) return null;
  let i = 0;
  const peek = () => src[i];
  const num = (): number | null => {
    if (peek() === '(') {
      i++;
      const v = sum();
      if (v === null || peek() !== ')') return null;
      i++;
      return v;
    }
    if (peek() === '-') {
      i++;
      const v = num();
      return v === null ? null : -v;
    }
    const m = /^\d*\.?\d+|^\d+\./.exec(src.slice(i));
    if (!m) return null;
    i += m[0].length;
    return Number(m[0]);
  };
  const product = (): number | null => {
    let v = num();
    while (v !== null && (peek() === '*' || peek() === '/')) {
      const op = src[i++];
      const r = num();
      if (r === null) return null;
      v = op === '*' ? v * r : r === 0 ? null : v / r;
    }
    return v;
  };
  const sum = (): number | null => {
    let v = product();
    while (v !== null && (peek() === '+' || peek() === '-')) {
      const op = src[i++];
      const r = product();
      if (r === null) return null;
      v = op === '+' ? v + r : v - r;
    }
    return v;
  };
  const v = sum();
  return v !== null && i === src.length && Number.isFinite(v) ? v : null;
}

export function ruleCount(rules: CalcRules): number {
  return Object.keys(rules.area).length + Object.keys(rules.each).length + Object.keys(rules.areaOff ?? {}).length;
}
