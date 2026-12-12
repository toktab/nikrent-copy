import type { Category, Material, Shape } from '../types';
import { categoryColor } from './categories';
import { DEFAULT_WAREHOUSE } from '../lib/inventory';

/**
 * The 41 built-in Du column-formwork materials, extracted verbatim from the v1
 * prototype (`Du-Formwork-Editor.html`). Names, categories and cm dimensions are
 * unchanged; only stable ids and a draw `shape` have been added.
 *
 * Sizes are approximate, derived from the material names
 * (e.g. "პანელი 45*300" = 45 × 300 cm). Walers / tie rods are sized by their
 * length with a thin profile; small hardware uses representative sizes.
 * Everything here is editable at runtime through the catalog UI.
 */
type Seed = [id: string, name: string, category: Category, w: number, h: number, shape: Shape, leg?: number];

const SEEDS: Seed[] = [
  // ---- Panels (w × h in cm) ------------------------------------------------
  ['panel-30x300', 'პანელი 30*300', 'panel', 30, 300, 'rect'],
  ['panel-45x150', 'პანელი 45*150', 'panel', 45, 150, 'rect'],
  ['panel-45x300', 'პანელი 45*300', 'panel', 45, 300, 'rect'],
  ['panel-60x150', 'პანელი 60*150', 'panel', 60, 150, 'rect'],
  ['panel-60x300', 'პანელი 60*300', 'panel', 60, 300, 'rect'],
  ['panel-75x090', 'პანელი 75*090', 'panel', 75, 90, 'rect'],
  ['panel-75x150', 'პანელი 75*150', 'panel', 75, 150, 'rect'],
  ['panel-75x300', 'პანელი 75*300', 'panel', 75, 300, 'rect'],
  ['panel-90x300', 'პანელი 90*300', 'panel', 90, 300, 'rect'],

  // ---- Walers (length × profile) ------------------------------------------
  ['waler-100', 'waler 100', 'waler', 100, 12, 'line'],
  ['waler-120', 'waler 120', 'waler', 120, 12, 'line'],
  ['waler-150', 'waler 150', 'waler', 150, 12, 'line'],
  ['waler-300', 'waler 300', 'waler', 300, 12, 'line'],
  ['waler-600', 'waler 600', 'waler', 600, 12, 'line'],

  // ---- Corners -------------------------------------------------------------
  // The outer corner is a thin steel angle: two 10 cm legs, 0.1 cm thick, as
  // the architect drew it - not the solid 24 cm profile the v1 port guessed.
  // The 0.1 is a default; the component form changes it.
  ['corner-outer-300', 'გარე კუთხე 300', 'corner', 10, 300, 'L', 0.1],
  ['corner-inner-20x20x150', 'შიდა კუთხე 20*20*150', 'corner', 20, 150, 'L'],
  ['corner-inner-20x20x300', 'შიდა კუთხე 20*20*300', 'corner', 20, 300, 'L'],
  ['corner-inner-20x20x300-joni', 'შიდა კუთხე 20*20*300 ჯონი', 'corner', 20, 300, 'L'],
  ['corner-plate', 'კუთხის თეფში', 'corner', 15, 15, 'rect'],
  ['corner-connector', 'კუთხის კონექტორი', 'corner', 8, 8, 'rect'],
  // Was "კუთხის კონექტორი 40სმ": it is the whole-head შტირი 40 სმ, drawn as
  // its disc (the user, 2026-11-07). Kept at its place - old files count by it.
  ['corner-connector-40', 'კონექტორი 20 სმ მთლიანი თავით (წაჭრის გარეშე)', 'acc', 8, 8, 'rect'],

  // ---- Posts ---------------------------------------------------------------
  // დგარი და თავი - a ჭანჭიკი kind since 2026-11-07: the small one for a 150
  // or 90 panel, the big one for a 300.
  // The დგარი is parts (the user, 2026-12-05): a ძირი, a 100 and a 200 one
  // on the other, and a თავი on each - every one its own object. These two
  // are the 100 and the 200; the ძირი and the თავი are at the end of the list.
  ['post-100', 'დგარი 100', 'post', 10, 100, 'line'],
  ['post-200', 'დგარი 200', 'post', 10, 200, 'line'],

  // ---- Fillers -------------------------------------------------------------
  ['filler-5x150', 'ჩაკერება 5*150', 'filler', 5, 150, 'rect'],
  ['filler-5x300', 'ჩაკერება 5*300', 'filler', 5, 300, 'rect'],
  ['filler-10x150', 'ჩაკერება 10*150', 'filler', 10, 150, 'rect'],
  ['filler-10x300', 'ჩაკერება 10*300', 'filler', 10, 300, 'rect'],

  // ---- Tie rods / studs ----------------------------------------------------
  ['rod-60', 'ჭანჭიკი (შტირი 0,60 სმ)', 'rod', 60, 3, 'line'],
  ['rod-80', 'ჭანჭიკი (შტირი 0,80 სმ)', 'rod', 80, 3, 'line'],
  ['rod-100', 'ჭანჭიკი (შტირი 100 სმ)', 'rod', 100, 3, 'line'],
  ['rod-150', 'ჭანჭიკი (შტირი 150 სმ)', 'rod', 150, 3, 'line'],

  // ---- Accessories ---------------------------------------------------------
  ['acc-crane-hook', 'კაუჭი ამწესთვის', 'acc', 15, 25, 'rect'],
  ['acc-panel-clamp-set', 'პანელზე სამაგრი კომპლექტი', 'acc', 12, 12, 'rect'],
  // Drawn as the user sketched it, a 6 cm tube out from the panel face
  // (2026-11-07) - a ჭანჭიკი kind of its own, placed by hand.
  ['acc-panel-concrete-anchor', 'პანელის ბეტონზე სამაგრი', 'acc', 6, 6, 'rect'],
  ['acc-nut-washer', 'ქანჩი + დისკო', 'acc', 8, 8, 'rect'],
  ['acc-latch-fix', 'ჩამკეტი fix', 'acc', 10, 20, 'rect'],
  // ნიანგი across panel, ჩაკერება, panel; ბაყაყი across two panels - each
  // drawn along the back of the face (the user, 2026-11-07).
  ['acc-latch-adjustable', 'ნიანგი (ჩამკეტი რეგულირებადი)', 'acc', 24, 4, 'rect'],
  ['acc-frog', 'ბაყაყი (სამაგრი ფიქსი)', 'acc', 14, 4, 'rect'],
  ['acc-base-clamp', 'ძირის სამაგრი', 'acc', 15, 15, 'rect'],
  ['acc-scaffold-foot', 'ხარაჩოს ფეხი', 'acc', 20, 30, 'rect'],
  ['acc-fixator-sleeve', 'გილზა ფიქსატორის', 'acc', 5, 15, 'rect'],
  ['acc-fixator-nut', 'ქანჩი (გაიკა) ფიქსატორის', 'acc', 6, 6, 'rect'],

  // ---- The parts the ჭანჭიკები count names (the user, 2026-11-04) -------------
  // Kept out of the rod and nut rules on purpose: drawn as small pieces, not
  // lines, so a 40 cm rod here is never taken for a tie rod across a wall.

  ['waler-rod-lock', 'ვოლერის შტირის თავის ჩასაკეტი', 'acc', 6, 6, 'rect'],
  // The two 40 სმ heads, drawn as their discs (the user, 2026-11-07).
  ['rod-40-half-head', 'კონექტორი 40 სმ ნახევარი თავით (წაჭრილი გაიკა)', 'acc', 8, 8, 'rect'],
  ['acc-small-barashka', 'ბარაშკა პატარა (გილზა + გაიკა)', 'acc', 6, 6, 'rect'],
  // The short 45 (the user, 2026-12-05): 45 × 90, 0.405 მ². At the end, so the
  // order old files count by is kept.
  ['panel-45x090', 'პანელი 45*090', 'panel', 45, 90, 'rect'],
  ['post-base', 'დგარის ძირი', 'post', 20, 20, 'rect'],
  ['post-head', 'დგარის თავი', 'post', 12, 12, 'rect'],
  // The three დგარი kits (the user, 2026-12-12) - each one object on the plan,
  // never taken apart: what it is made of is `POST_KIT_PARTS` in posts.ts.
  // As long as the 200 one (the user, 2026-12-12).
  ['post-kit-full', 'დგარი სრული kit', 'post', 10, 200, 'line'],
  ['post-kit-200', 'დგარი 200-იანით kit', 'post', 10, 200, 'line'],
  ['post-kit-100', 'დგარი 100-იანით kit', 'post', 10, 100, 'line'],
];

/**
 * Colours that are not their category's - as the company's catalog has them
 * (its export of 2026-12-12, which the user made the built-in default).
 */
const SEED_COLORS: Record<string, string> = {
  'corner-connector-40': '#93c47d',
};

/** Du panels are always 9 cm thick. */
export const PANEL_DEPTH_CM = 9;

/**
 * On-screen thickness of a material in the PLAN view.
 *
 * The name "პანელი 30*300" means 30 cm wide and 300 cm tall — the 300 is
 * height, not a plan dimension, so a panel is drawn 30 × 9.
 *  - panels and fillers: the fixed 9 cm system thickness
 *  - corners and posts: a square cross-section, so the width again
 *  - walers, tie rods, accessories: `h` is already their plan profile
 */
export function defaultDepth(category: Category, w: number, h: number): number {
  switch (category) {
    case 'panel':
    case 'filler':
      return PANEL_DEPTH_CM;
    case 'corner':
    case 'post':
      return w;
    default:
      return h;
  }
}

/**
 * Freshly built built-in catalog.
 *
 * Stock, price and weight all start at 0 — they are company data, not product
 * data. Weight in particular is deliberately left unset rather than estimated:
 * these numbers feed crane and truck load figures, and a plausible-looking
 * guess there is worse than an obvious blank.
 */
export function createSeedMaterials(): Material[] {
  return SEEDS.map(([id, name, category, w, h, shape, leg]) => ({
    id,
    name,
    category,
    w,
    h,
    depth: defaultDepth(category, w, h),
    shape,
    ...(leg !== undefined ? { leg } : {}),
    color: SEED_COLORS[id] ?? categoryColor(category),
    builtin: true,
    stock: { [DEFAULT_WAREHOUSE.id]: 0 },
    weight: 0,
    article: '',
    supplier: '',
  }));
}

export const SEED_MATERIALS: Material[] = createSeedMaterials();

/** Ids in seed order — used to import v1 prototype layouts that stored `matIndex`. */
export const SEED_IDS_IN_ORDER: string[] = SEEDS.map(([id]) => id);
