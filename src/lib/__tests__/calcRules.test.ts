import { afterEach, describe, expect, it } from 'vitest';
import { SEED_MATERIALS } from '../../data/seedCatalog';
import { explainArea } from '../explain';
import { unitAreaM2 } from '../bom';
import { EMPTY_RULES, eachKey, normalizeCalcRules, ruleGroups, ruledEach, setCalcRules } from '../calcRules';
import { walerTotals } from '../walers';
import type { Piece } from '../../types';

const byId = new Map(SEED_MATERIALS.map((m) => [m.id, m]));
const panel75 = byId.get('panel-75x300')!;

afterEach(() => setCalcRules(EMPTY_RULES));

describe('დათვლა - editable general rules (2026-12-06)', () => {
  it('an area rule replaces 0.75 × 3 for that part, everywhere it is counted', () => {
    expect(unitAreaM2(panel75)).toBeCloseTo(2.25);
    setCalcRules({ area: { 'panel-75x300': 2 }, each: {} });
    expect(unitAreaM2(panel75)).toBe(2);
    const pieces: Piece[] = Array.from({ length: 35 }, (_, i) => ({ id: `p${i}`, materialId: 'panel-75x300', x: i * 80, y: 0, rot: 0 }));
    const { lines, total } = explainArea(pieces, byId);
    expect(total).toBe(70);
    expect(lines[0].factors[0].text).toBe('2');
    expect(lines[0].rule).toMatchObject({ kind: 'area', base: 2.25, value: 2 });
  });

  it('an each rule changes only its kind and height', () => {
    setCalcRules({ area: {}, each: { [eachKey('rods', 5)]: 4 } });
    expect(ruledEach('rods', 5)).toBe(4);
    expect(ruledEach('rods', 2)).toBe(2);
    expect(ruledEach('connectors', 5)).toBe(5);
    expect(ruleGroups('rods', [{ places: 47, each: 5 }])).toEqual([{ places: 47, each: 4, base: 5 }]);
  });

  it('walers count by the rule, and keep what the program worked out', () => {
    setCalcRules({ area: {}, each: { [eachKey('walers', 3)]: 4 } });
    const t = walerTotals([], [{ each: 3 }, { each: 3 }, { each: 2 }]);
    expect(t.walers).toBe(4 + 4 + 2);
    expect(t.groups).toEqual([
      { places: 2, each: 4, base: 3 },
      { places: 1, each: 2, base: 2 },
    ]);
  });

  it('junk from storage or a file is dropped', () => {
    expect(normalizeCalcRules({ area: { a: -1, b: 2, c: 'x' }, each: null })).toEqual({ area: { b: 2 }, areaText: {}, each: {}, areaOff: {} });
  });
});

describe('a typed area formula (2026-12-06)', () => {
  it('works out what people write', async () => {
    const { evalFormula } = await import('../calcRules');
    expect(evalFormula('0.75 × 3')).toBeCloseTo(2.25);
    expect(evalFormula('0,8x3')).toBeCloseTo(2.4);
    expect(evalFormula('(0.2 + 0.2) * 3')).toBeCloseTo(1.2);
    expect(evalFormula('2.25')).toBe(2.25);
    expect(evalFormula('3 / 0')).toBeNull();
    expect(evalFormula('alert(1)')).toBeNull();
    expect(evalFormula('0.75 ×')).toBeNull();
  });
  it('the line shows the typed formula', () => {
    setCalcRules({ area: { 'panel-75x300': 2.4 }, areaText: { 'panel-75x300': '0.8 × 3' }, each: {} });
    const { lines } = explainArea([{ id: 'p', materialId: 'panel-75x300', x: 0, y: 0, rot: 0 }], byId);
    expect(lines[0].factors[0].text).toBe('0.8 × 3');
    expect(lines[0].rule).toMatchObject({ kind: 'area', text: '0.8 × 3', baseText: '0.75 × 3', value: 2.4 });
  });
});

describe('a part switched off in the area count (2026-12-06)', () => {
  it('stays on the list, grey, and adds nothing to the total or the area anywhere', () => {
    setCalcRules({ area: {}, each: {}, areaOff: { 'panel-75x300': true } });
    const pieces: Piece[] = [
      { id: 'a', materialId: 'panel-75x300', x: 0, y: 0, rot: 0 },
      { id: 'b', materialId: 'panel-90x300', x: 100, y: 0, rot: 0 },
    ];
    const { lines, total } = explainArea(pieces, byId);
    expect(lines.find((l) => l.name.includes('75'))?.off).toBe(true);
    expect(total).toBeCloseTo(2.7);
    expect(unitAreaM2(panel75)).toBe(0);
  });
});
