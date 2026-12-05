import type { Material, Piece } from '../types';
import type { KindsOn } from './boltKinds';
import { boltGroups, type BoltGroup } from './boltMarks';
import { fullHeadTotals } from './bolts';
import { cornerConnectorSpots, cornerConnectorTotals, kindSpots, smallNutTotals } from './cornerConnectors';
import { isInnerCornerMaterial, unitAreaM2 } from './bom';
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

export interface ExplainLine {
  name: string;
  factors: Factor[];
  result: string;
}

const num = (v: number) => (Math.round(v * 1000) / 1000).toString();

/** Area: every panel, ჩაკერება and შიდა კუთხე, one line per part. */
export function explainArea(
  pieces: Piece[],
  byId: Map<string, Material>,
): { lines: ExplainLine[]; total: number } {
  const count = new Map<string, number>();
  for (const p of pieces) {
    const m = byId.get(p.materialId);
    if (!m || unitAreaM2(m) <= 0) continue;
    count.set(m.id, (count.get(m.id) ?? 0) + pieceQty(p));
  }
  const lines: ExplainLine[] = [];
  let total = 0;
  for (const [id, n] of [...count].sort((a, b) => b[1] - a[1])) {
    const m = byId.get(id)!;
    const h = m.h / 100;
    const each = unitAreaM2(m);
    const sum = Math.round(each * n * 100) / 100;
    total += each * n;
    const inner = isInnerCornerMaterial(m);
    const width = inner ? `(${num(m.w / 100)} + ${num(m.w / 100)})` : num(m.w / 100);
    lines.push({
      name: m.name,
      factors: [
        {
          text: `${width} × ${num(h)}`,
          kind: 'rule',
          tip: inner
            ? `ზოგადი ფორმულა თითო ${m.name}-ის დასათვლელად: ორივე ფეხი ეხება ბეტონს - ${m.w} + ${m.w} სმ = ${num((2 * m.w) / 100)} მ სიგანე × ${m.h} სმ = ${num(h)} მ სიმაღლე`
            : `ზოგადი ფორმულა თითო ${m.name}-ის დასათვლელად: სიგანე ${m.w} სმ = ${num(m.w / 100)} მ × სიმაღლე ${m.h} სმ = ${num(h)} მ`,
        },
        {
          text: `× ${n}`,
          kind: 'count',
          tip: `ეს ${m.name} ნახაზში სულ ${n}-ია, ამიტომ წერია ${n}`,
        },
      ],
      result: `${num(sum)} მ²`,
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
  const push = (name: string, kind: string, groups: BoltGroup[], placeWord = 'ადგილი') => {
    for (const g of groups) {
      if (!g.places) continue;
      lines.push({
        name,
        factors: [
          {
            text: `${g.places}`,
            kind: 'count',
            tip: `ნახაზზე (ზემოდან ხედში) ${g.places} ${placeWord}ა, სადაც ${name} დგას`,
          },
          { text: `× ${g.each}`, tip: eachTip(kind, g.each), kind: 'rule' },
        ],
        result: `${g.places * g.each} ც.`,
      });
    }
  };
  const groups = boltGroups(pieces, byId, on);
  for (const k of Object.keys(KIND_NAME)) push(KIND_NAME[k], TIP_KIND[k], groups[k as keyof typeof groups] ?? []);

  const solo = on.walers ? soloPanels(pieces, byId) : [];
  const walers = walerTotals(solo, placedWalers(pieces, byId));
  push('ვოლერი', 'walers', walers.groups, 'ადგილი');

  const spots = cornerConnectorSpots(pieces, byId);
  const cc = cornerConnectorTotals(kindSpots(spots, on));
  push('კონექტორი 25 სმ - გარე კუთხე', 'connectors', on.cornerConnectors ? cc.groups : []);
  push('კონექტორი 25 სმ - შიდა კუთხე', 'connectors', on.innerConnectors ? cc.innerGroups : []);
  push('კონექტორი 40 სმ ნახევარი თავით', 'half', cc.halfGroups);
  push('კონექტორი 40 სმ მთლიანი თავით', 'full', fullHeadTotals(pieces, byId, { fullHead: true, walers: on.walers }).groups);
  if (on.smallNuts) push('ბარაშკა პატარა', 'small', smallNutTotals(spots, pieces, byId).groups);
  return { lines };
}
