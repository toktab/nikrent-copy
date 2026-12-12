import type { Material, Piece } from '../types';
import type { KindsOn } from './boltKinds';
import { boltGroups, type BoltGroup } from './boltMarks';
import { fullHeadTotals } from './bolts';
import { cornerConnectorSpots, cornerConnectorTotals, kindSpots, smallNutTotals } from './cornerConnectors';
import { baseAreaM2, isInnerCornerMaterial, ruledAreaM2 } from './bom';
import { areaRuleText, eachKey, isAreaOff, type EachLine } from './calcRules';
import { pieceQty } from './geometry';
import { placedWalers, soloPanels, walerTotals } from './walers';

/**
 * The დათვლა window (the user, 2026-12-05): how the program reaches every
 * number - the area line by line, and every amount where one mark on the plan
 * means several parts - each factor with a sentence saying where it comes
 * from, shown when the pointer is on it.
 */

/** One factor of a line, with what it means. */
export interface Factor {
  text: string;
  tip: string;
  /** 'rule' - a per-part formula or per-place multiplier; 'count' - read off the plan. Picks the chip colour. */
  kind: 'rule' | 'count';
}

/**
 * The general rule a line is counted by, which the დათვლა window lets you
 * change for everything (2026-12-06): the m² of one piece, or how many parts
 * one place holds.
 */
export type LineRule =
  | {
      kind: 'area';
      materialId: string;
      base: number;
      value: number;
      /** the general formula, "0.75 × 3" */
      baseText: string;
      /** the formula in use - the typed one, or the general one */
      text: string;
    }
  | { kind: 'each'; key: string; base: number; value: number };

export interface ExplainLine {
  name: string;
  factors: Factor[];
  result: string;
  rule?: LineRule;
  /** switched off in the area count - shown grey, left out of the total (2026-12-06) */
  off?: boolean;
  /**
   * The part an area line counts, and how many the drawing really has - the
   * count can be typed over for this drawing (DrawingInfo.qtyOverrides, the
   * user, 2026-12-12: "every value editable there").
   */
  materialId?: string;
  counted?: number;
  count?: number;
}

const num = (v: number) => (Math.round(v * 1000) / 1000).toString();

/** Area: every panel, ჩაკერება and შიდა კუთხე, one line per part. */
export function explainArea(
  pieces: Piece[],
  byId: Map<string, Material>,
  overrides: Record<string, number> = {},
): { lines: ExplainLine[]; total: number } {
  const count = new Map<string, number>();
  for (const p of pieces) {
    const m = byId.get(p.materialId);
    if (!m || ruledAreaM2(m) <= 0) continue;
    count.set(m.id, (count.get(m.id) ?? 0) + pieceQty(p));
  }
  const lines: ExplainLine[] = [];
  let total = 0;
  for (const [id, counted] of [...count].sort((a, b) => b[1] - a[1])) {
    const m = byId.get(id)!;
    const set = overrides[id];
    const n = typeof set === 'number' && Number.isFinite(set) && set >= 0 ? set : counted;
    const h = m.h / 100;
    const each = ruledAreaM2(m);
    const off = isAreaOff(m.id);
    const base = baseAreaM2(m);
    const changed = Math.abs(each - base) > 1e-9;
    const sum = Math.round(each * n * 100) / 100;
    if (!off) total += each * n;
    const inner = isInnerCornerMaterial(m);
    const width = inner ? `(${num(m.w / 100)} + ${num(m.w / 100)})` : num(m.w / 100);
    lines.push({
      name: m.name,
      off,
      materialId: m.id,
      counted,
      count: n,
      factors: [
        {
          text: changed ? (areaRuleText(m.id) ?? num(each)) : `${width} × ${num(h)}`,
          kind: 'rule',
          tip: changed
            ? `ხელით შეცვლილი წესი: თითო ${m.name} ითვლება ${areaRuleText(m.id) ? `${areaRuleText(m.id)} = ` : ''}${num(each)} მ². ორიგინალი ფორმულა - ${width} × ${num(h)} = ${num(base)} მ²`
            : inner
            ? `ზოგადი ფორმულა თითო ${m.name}-ის დასათვლელად: ორივე ფეხი ეხება ბეტონს - ${m.w} + ${m.w} სმ = ${num((2 * m.w) / 100)} მ სიგანე × ${m.h} სმ = ${num(h)} მ სიმაღლე`
            : `ზოგადი ფორმულა თითო ${m.name}-ის დასათვლელად: სიგანე ${m.w} სმ = ${num(m.w / 100)} მ × სიმაღლე ${m.h} სმ = ${num(h)} მ`,
        },
        {
          text: `× ${n}`,
          kind: 'count',
          tip:
            n === counted
              ? `ეს ${m.name} ნახაზში სულ ${n}-ია, ამიტომ წერია ${n}`
              : `ხელით ჩაწერილი რაოდენობა ამ ნახაზისთვის - ${n}. პროგრამამ დაითვალა ${counted}`,
        },
      ],
      result: `${num(sum)} მ²`,
      rule: {
        kind: 'area',
        materialId: m.id,
        base,
        value: each,
        baseText: `${width} × ${num(h)}`,
        text: changed ? (areaRuleText(m.id) ?? num(each)) : `${width} × ${num(h)}`,
      },
    });
  }
  return { lines, total: Math.round(total * 100) / 100 };
}

/** Why one place holds this many - read off how many and what kind. */
function eachTip(kind: string, each: number): string {
  if (kind === 'full' && (each === 6 || each === 4)) {
    return `ვოლერის კონექტორები: თითო ვოლერზე 2 ცალი × ${each / 2} ვოლერი სიმაღლეში (${each === 6 ? '300-იან პანელზე 3' : '150 / 90-იანზე 2'}) = ${each}`;
  }
  if (kind === 'connectors' || kind === 'rods' || kind === 'half' || kind === 'full' || kind === 'small') {
    if (each >= 5) return `პანელების სიმაღლე 300-ია - ზემოდან ხედში ერთი ნიშანი სინამდვილეში ${each} ცალია, ერთმანეთზე სიმაღლეში. ამიტომ ვამრავლებთ ${each}-ზე`;
    if (each === 2) return 'პანელების სიმაღლე 150 / 90-ია - ერთ ადგილზე სიმაღლეში 2 ცალია, ამიტომ ვამრავლებთ 2-ზე';
  }
  if (kind === 'latches') {
    if (each >= 4) return `ერთ ადგილზე, 300-იან სიმაღლეზე, შტირებს შორის ${each} ჩამკეტია - ამიტომ ${each}`;
    return `150 / 90-იან სიმაღლეზე ერთ ადგილზე ${each} ჩამკეტია - ამიტომ ${each}`;
  }
  if (kind === 'clamps') {
    if (each === 12) return 'გარე კუთხე 300-ზე სიმაღლეში 12 ბაყაყია - ამიტომ 12';
    if (each >= 4) return '300-იან სიმაღლეზე ერთ ადგილზე 4 ცალია - ამიტომ 4';
    return '150 / 90-იან სიმაღლეზე ერთ ადგილზე 2 ცალია - ამიტომ 2';
  }
  if (kind === 'walers') {
    if (each >= 3) return '300-იან პანელზე სიმაღლეში 3 ვოლერია - ნახაზზე ერთი ჩანს, ამიტომ ვამრავლებთ 3-ზე';
    if (each === 2) return '150 / 90-იან პანელზე სიმაღლეში 2 ვოლერია - ამიტომ 2';
  }
  if (kind === 'nuts') return `თითო ადგილზე ${each} ქანჩი + დისკო: შტირის ორივე ბოლოზე, თითოეულ შტირზე სიმაღლეში`;
  if (each === 1) return 'ერთი ნიშანი - ერთი ცალი';
  return `ერთი ნიშანი ნახაზზე სინამდვილეში ${each} ცალს ნიშნავს`;
}

const KIND_NAME: Record<string, string> = {
  connectors: 'კონექტორი 25 სმ',
  rods: 'შტირი',
  nuts: 'ქანჩი + დისკო',
  latches: 'ჩამკეტი fix',
  holders: 'პანელის ბეტონზე სამაგრი',
  crocodiles: 'ნიანგი',
  frogs: 'ბაყაყი',
  props: 'დგარი (ნაწილები)',
};

const TIP_KIND: Record<string, string> = {
  connectors: 'connectors',
  rods: 'rods',
  nuts: 'nuts',
  latches: 'latches',
  holders: 'one',
  crocodiles: 'clamps',
  frogs: 'clamps',
  props: 'one',
};

/** Amounts: every ჭანჭიკი kind, one line per group of places holding as many. */
export function explainAmounts(
  pieces: Piece[],
  byId: Map<string, Material>,
  on: KindsOn,
): { lines: ExplainLine[] } {
  const lines: ExplainLine[] = [];
  const push = (name: string, kind: string, line: EachLine, groups: BoltGroup[], placeWord = 'ადგილი') => {
    for (const g of groups) {
      if (!g.places) continue;
      const base = g.base ?? g.each;
      const changed = g.each !== base;
      lines.push({
        name,
        factors: [
          {
            text: `${g.places}`,
            kind: 'count',
            tip: `ნახაზზე (ზემოდან ხედში) ${g.places} ${placeWord}ა, სადაც ${name} დგას`,
          },
          {
            text: `× ${g.each}`,
            tip: changed
              ? `ხელით შეცვლილი წესი: ერთ ადგილზე ${g.each} ცალი. ორიგინალი - ${base}: ${eachTip(kind, base)}`
              : eachTip(kind, base),
            kind: 'rule',
          },
        ],
        result: `${g.places * g.each} ც.`,
        rule: { kind: 'each', key: eachKey(line, base), base, value: g.each },
      });
    }
  };
  const groups = boltGroups(pieces, byId, on);
  for (const k of Object.keys(KIND_NAME)) push(KIND_NAME[k], TIP_KIND[k], k as EachLine, groups[k as keyof typeof groups] ?? []);

  const solo = on.walers ? soloPanels(pieces, byId) : [];
  const walers = walerTotals(solo, placedWalers(pieces, byId));
  push('ვოლერი', 'walers', 'walers', walers.groups, 'ადგილი');

  const spots = cornerConnectorSpots(pieces, byId);
  const cc = cornerConnectorTotals(kindSpots(spots, on));
  push('კონექტორი 25 სმ - გარე კუთხე', 'connectors', 'cc', on.cornerConnectors ? cc.groups : []);
  push('კონექტორი 25 სმ - შიდა კუთხე', 'connectors', 'inner', on.innerConnectors ? cc.innerGroups : []);
  push('კონექტორი 40 სმ ნახევარი თავით', 'half', 'half', cc.halfGroups);
  push('კონექტორი 20 სმ მთლიანი თავით', 'full', 'full', fullHeadTotals(pieces, byId, { fullHead: true, walers: on.walers }).groups);
  if (on.smallNuts) push('ბარაშკა პატარა', 'small', 'small', smallNutTotals(spots, pieces, byId).groups);
  return { lines };
}
