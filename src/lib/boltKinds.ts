/**
 * Every ჭანჭიკი kind the ჭანჭიკები menu lists.
 *
 * Since 2026-12-12 (the user) they are all found by the rules while the scheme
 * is drawn - see lib/autoBolts.ts - and the menu only shows or hides each kind
 * (its eye); hidden by default. There is no reset and no off.
 */
export type KindKey =
  | 'connectors'
  | 'rods'
  | 'nuts'
  | 'latches'
  | 'walers'
  | 'cornerConnectors'
  | 'halfHead'
  /** კონექტორი 20 სმ მთლიანი თავით - at an inside corner's leg end, worked out */
  | 'fullHead'
  | 'innerConnectors'
  /** ბარაშკა პატარა (გილზა + გაიკა) on each inside-corner 25 სმ connector - worked out */
  | 'smallNuts'
  /** პანელის ბეტონზე სამაგრი - placed by hand only, never by the reset */
  | 'holders'
  /** ნიანგი - panel, ჩაკერება, panel; placed by the reset and by hand */
  | 'crocodiles'
  /** ბაყაყი - panel against panel; placed by the reset and by hand */
  | 'frogs'
  /** დგარი და თავი - placed by the reset and by hand, stuck to a panel */
  | 'props';

export type KindsOn = Record<KindKey, boolean>;

export const KIND_KEYS: KindKey[] = [
  'connectors',
  'rods',
  'nuts',
  'latches',
  'walers',
  'cornerConnectors',
  'halfHead',
  'fullHead',
  'innerConnectors',
  'smallNuts',
  'holders',
  'crocodiles',
  'frogs',
  'props',
];

export const NO_KINDS: KindsOn = Object.fromEntries(KIND_KEYS.map((k) => [k, false])) as KindsOn;
export const EVERY_KIND: KindsOn = Object.fromEntries(KIND_KEYS.map((k) => [k, true])) as KindsOn;

/**
 * What a drawing has on - always the same now (the user, 2026-12-12): every
 * kind the rules can find is found while the scheme is drawn, and only its eye
 * hides it. No kind can be switched off. The ვოლერები and the დგარი have no
 * rule they are trusted to by (they are set by hand "99 percent" of the time,
 * 2026-12-05), so only what is put down of them is counted.
 * What an older drawing saved is no longer read.
 */
export const AUTO_KINDS: KindsOn = { ...EVERY_KIND, walers: false, props: false };

export function normalizeKindsOn(_raw?: unknown): KindsOn {
  return AUTO_KINDS;
}
