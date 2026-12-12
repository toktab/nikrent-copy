import type { Material, Piece, ViewTransform } from '../types';

/**
 * ── Canvas maths ──────────────────────────────────────────────────────────────
 *
 * World units are CENTIMETRES. The `#world` layer is drawn at 1 cm = 1 CSS px
 * and then transformed with `translate(panX, panY) scale(zoom)`, so:
 *
 *     screen = world * zoom + pan
 *     world  = (screen - pan) / zoom
 *
 * `zoom` is therefore literally "screen pixels per centimetre". All screen
 * coordinates below are relative to the stage element's top-left corner.
 */

export const WORLD_W = 4000; // cm
export const WORLD_H = 3000; // cm
export const MIN_ZOOM = 0.08;
export const MAX_ZOOM = 8;

/**
 * ── Plan view ────────────────────────────────────────────────────────────────
 *
 * The surface is a PLAN (looking down on the column), so a piece occupies
 * `w × depth` on screen. Its `h` is the vertical height and points out of the
 * page — a "პანელი 30*300" is drawn 30 cm wide and 9 cm thick, not 30 × 300.
 * Everything that positions or hit-tests a piece must go through these two.
 */
export const planW = (m: Material): number => m.w;
export const planH = (m: Material): number =>
  panelDepthOverride !== null && (m.category === 'panel' || m.category === 'filler')
    ? panelDepthOverride
    : m.category === 'post'
      ? // A დგარი is drawn as the strut it is, out from the face to its foot -
        // see `postReach` in posts.ts, which this has to agree with.
        Math.max(m.depth, Math.round(Math.max(m.w, m.h) / 2))
      : m.depth;

/**
 * The thickness every panel and ჩაკერება is drawn at, whatever its catalog
 * entry says - the პარამეტრები window's "ელემენტის სისქე" (10 cm unless
 * changed). Null means each material's own `depth`, which is what the tests
 * and the pure library code see unless they set it.
 *
 * A module setting rather than an edit to the catalog: the catalog is the
 * company's and syncs to everyone, this is how one person wants the plan
 * drawn, and every plan size already goes through `planH`.
 */
let panelDepthOverride: number | null = null;

export function setPanelDepthOverride(cm: number | null): void {
  panelDepthOverride = cm !== null && Number.isFinite(cm) && cm > 0 ? cm : null;
}

export function worldToScreen(wx: number, wy: number, v: ViewTransform) {
  return { x: wx * v.zoom + v.panX, y: wy * v.zoom + v.panY };
}

export function screenToWorld(sx: number, sy: number, v: ViewTransform) {
  return { x: (sx - v.panX) / v.zoom, y: (sy - v.panY) / v.zoom };
}

export function clampZoom(z: number): number {
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, z));
}

export function snapValue(value: number, step: number, enabled: boolean): number {
  return enabled && step > 0 ? Math.round(value / step) * step : value;
}

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * Axis-aligned bounding box of a placed piece, in world cm.
 * A piece is rotated about its own centre, so at 90°/270° the box simply swaps
 * width and height while the centre stays put.
 */
/** Normalised rotation in [0, 360). */
export function normalizeRot(rot: number): number {
  return ((rot % 360) + 360) % 360;
}

/**
 * On-screen extents of a piece rotated by any angle, about its own centre.
 * At 0/90/180/270 this reduces to swapping w and h; at other angles it is the
 * usual rotated-rectangle bounding box.
 */
export function rotatedExtent(pw: number, ph: number, rot: number): { w: number; h: number } {
  const rad = (normalizeRot(rot) * Math.PI) / 180;
  const cos = Math.abs(Math.cos(rad));
  const sin = Math.abs(Math.sin(rad));
  return { w: pw * cos + ph * sin, h: pw * sin + ph * cos };
}

export function pieceBounds(piece: Piece, m: Material): Rect {
  const pw = planW(m);
  const ph = planH(m);
  const cx = piece.x + pw / 2;
  const cy = piece.y + ph / 2;
  const { w, h } = rotatedExtent(pw, ph, piece.rot);
  return { x: cx - w / 2, y: cy - h / 2, w, h };
}

/**
 * A piece turned to `rot`, about its centre, and then settled onto whole cm.
 *
 * Turning about the centre is right, but it moves the footprint by half the
 * difference between width and thickness - 25.5 cm for a 60 × 9 panel. Every
 * panel turned on its side came to rest half a centimetre off the grid and off
 * every square piece beside it, and from there edge snapping pulled the next
 * piece onto the stray half too. Only a square turn is settled: at any other
 * angle the footprint is not a box that has edges to put on the grid.
 */
export function rotatedOnGrid(piece: Piece, m: Material, rot: number): Piece {
  const turned = { ...piece, rot: normalizeRot(rot) };
  if (turned.rot % 90 !== 0) return turned;
  // Exact at a square turn - the trigonometric extent carries 1e-15 of noise
  // that would leave the result a hair off the whole number it is meant to be.
  const pw = planW(m);
  const ph = planH(m);
  const onSide = turned.rot % 180 === 90;
  const bx = piece.x + pw / 2 - (onSide ? ph : pw) / 2;
  const by = piece.y + ph / 2 - (onSide ? pw : ph) / 2;
  return { ...turned, x: piece.x + Math.round(bx) - bx, y: piece.y + Math.round(by) - by };
}

/** Bounding box that contains every placed piece (null when nothing is placed). */
export function contentBounds(
  pieces: Piece[],
  byId: Map<string, Material>,
): Rect | null {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of pieces) {
    const m = byId.get(p.materialId);
    if (!m) continue;
    const b = pieceBounds(p, m);
    minX = Math.min(minX, b.x);
    minY = Math.min(minY, b.y);
    maxX = Math.max(maxX, b.x + b.w);
    maxY = Math.max(maxY, b.y + b.h);
  }
  if (!Number.isFinite(minX)) return null;
  return { x: minX, y: minY, w: Math.max(1, maxX - minX), h: Math.max(1, maxY - minY) };
}

export function rectsOverlap(a: Rect, b: Rect, tolerance = 0.5): boolean {
  return (
    a.x + a.w > b.x + tolerance &&
    b.x + b.w > a.x + tolerance &&
    a.y + a.h > b.y + tolerance &&
    b.y + b.h > a.y + tolerance
  );
}

/**
 * Ids of pieces whose footprints clash. Formwork panels butt against each
 * other, so two panels in the same place almost always means a mistake.
 *
 * Linear materials are excluded: walers, tie rods and posts are *meant* to lie
 * across panels, and flagging those would paint a correct column entirely red.
 * Only sheet-like materials (rect and L) are checked against each other.
 *
 * A small tolerance keeps exact edge-to-edge contact from counting as overlap.
 */
export function findOverlaps(pieces: Piece[], byId: Map<string, Material>): Set<string> {
  const boxes = pieces
    .map((p) => {
      const m = byId.get(p.materialId);
      // A კონექტორი sits ON the joint, over both of the pieces it joins, and
      // the nuts up a rod end stand one above the other.
      // ...and a ბეტონზე სამაგრი stands at the foot of the panel it holds.
      // ...and a ნიანგი or ბაყაყი clamps the pieces it is on.
      if (
        !m ||
        isLinear(m) ||
        isConnector(m) ||
        isNut(m) ||
        isLatch(m) ||
        isPanelHolder(m) ||
        m.name.includes('ნიანგ') ||
        m.name.includes('ბაყაყ')
      )
        return null;
      return { id: p.id, box: pieceBounds(p, m) };
    })
    .filter((v): v is { id: string; box: Rect } => v !== null);

  const hits = new Set<string>();
  // Sort by x so we can stop comparing once boxes are past each other.
  boxes.sort((a, b) => a.box.x - b.box.x);
  for (let i = 0; i < boxes.length; i++) {
    for (let j = i + 1; j < boxes.length; j++) {
      if (boxes[j].box.x >= boxes[i].box.x + boxes[i].box.w) break;
      if (rectsOverlap(boxes[i].box, boxes[j].box)) {
        hits.add(boxes[i].id);
        hits.add(boxes[j].id);
      }
    }
  }
  return hits;
}

/**
 * A box to align, plus any line inside it that is worth aligning to.
 *
 * The bounding box is not the whole story for every piece. An L-profile's legs
 * lie nine centimetres inside two of its four edges, and those leg faces are
 * exactly what has to end up flush with a panel or with another corner — so
 * aligning one corner to another by its box alone is impossible from the two
 * sides where the box is not the piece.
 */
export interface SnapRect extends Rect {
  /** extra vertical lines to align on, in world cm */
  xLines?: number[];
  /** extra horizontal lines to align on */
  yLines?: number[];
}

export interface EdgeSnap {
  dx: number;
  dy: number;
  /** world x of the alignment line to draw, if any */
  guideX: number | null;
  guideY: number | null;
}

/**
 * Nudges a dragged bounding box so its edges (or centre) line up with a nearby
 * piece — the behaviour that lets panels butt together exactly instead of
 * landing 2 cm apart. Grid snapping alone cannot do this because panel widths
 * are not multiples of the grid step.
 */
export function computeEdgeSnap(
  moving: SnapRect,
  targets: SnapRect[],
  tolerance: number,
): EdgeSnap {
  /**
   * Edges meet edges and centres meet centres - never one with the other.
   *
   * Pairing every line with every line made centres into traps. An inner panel
   * dragged down to a 20 × 20 corner caught its top edge on the corner's
   * centre, 1 cm short of the leg it has to sit flush with, and a panel run
   * along a drawn line caught its centre on the line and sat half inside the
   * pour. Each was "snapped", so nothing looked wrong until the joints were
   * compared, and once one piece was off the next one snapped to it. A face
   * never belongs on another piece's middle; only middle to middle means
   * something - centring one thing on another, which needs the two to share a
   * run. Centred on a panel at the far end of the drawing, it is just one more
   * stray line to land on.
   *
   * On an equal pull an edge beats a centre.
   */
  const movingX = { edges: [moving.x, moving.x + moving.w, ...(moving.xLines ?? [])], centre: moving.x + moving.w / 2 };
  const movingY = { edges: [moving.y, moving.y + moving.h, ...(moving.yLines ?? [])], centre: moving.y + moving.h / 2 };

  let bestX: { delta: number; line: number; centre: boolean } | null = null;
  let bestY: { delta: number; line: number; centre: boolean } | null = null;

  const better = (
    best: { delta: number; centre: boolean } | null,
    delta: number,
    centre: boolean,
  ): boolean => {
    if (Math.abs(delta) > tolerance) return false;
    if (!best) return true;
    const d = Math.abs(delta) - Math.abs(best.delta);
    return d < -1e-9 || (Math.abs(d) <= 1e-9 && best.centre && !centre);
  };

  for (const t of targets) {
    // A drawn leg is a zero-thickness rectangle: its middle is a point half
    // way along a wall, not a line anything is set out from.
    const solid = t.w > 0 && t.h > 0;
    const besideX = t.y < moving.y + moving.h + tolerance && moving.y < t.y + t.h + tolerance;
    const besideY = t.x < moving.x + moving.w + tolerance && moving.x < t.x + t.w + tolerance;
    const targetX = {
      edges: [t.x, t.x + t.w, ...(t.xLines ?? [])],
      centre: solid && besideX ? t.x + t.w / 2 : null,
    };
    const targetY = {
      edges: [t.y, t.y + t.h, ...(t.yLines ?? [])],
      centre: solid && besideY ? t.y + t.h / 2 : null,
    };

    for (const mx of movingX.edges) {
      for (const tx of targetX.edges) {
        if (better(bestX, tx - mx, false)) bestX = { delta: tx - mx, line: tx, centre: false };
      }
    }
    if (targetX.centre !== null && better(bestX, targetX.centre - movingX.centre, true)) {
      bestX = { delta: targetX.centre - movingX.centre, line: targetX.centre, centre: true };
    }
    for (const my of movingY.edges) {
      for (const ty of targetY.edges) {
        if (better(bestY, ty - my, false)) bestY = { delta: ty - my, line: ty, centre: false };
      }
    }
    if (targetY.centre !== null && better(bestY, targetY.centre - movingY.centre, true)) {
      bestY = { delta: targetY.centre - movingY.centre, line: targetY.centre, centre: true };
    }
  }

  return {
    dx: bestX?.delta ?? 0,
    dy: bestY?.delta ?? 0,
    guideX: bestX?.line ?? null,
    guideY: bestY?.line ?? null,
  };
}

/** Union of several rectangles (the bounding box of a multi-selection). */
export function unionRect(rects: Rect[]): Rect | null {
  if (!rects.length) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const r of rects) {
    minX = Math.min(minX, r.x);
    minY = Math.min(minY, r.y);
    maxX = Math.max(maxX, r.x + r.w);
    maxY = Math.max(maxY, r.y + r.h);
  }
  return { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
}

/**
 * A კუთხის კონექტორი - the clamp that joins two pieces at a joint.
 *
 * Found by name, like the inner corner, because a company's own catalog has
 * its own ids, and its own idea of which group it belongs in. A bar with the
 * word in its name is not one - a connector is a fitting, not a length.
 */
export function isConnector(m: Material): boolean {
  // Not a 40 სმ one: those are the 40 სმ heads (კონექტორი 40 სმ მთლიანი /
  // ნახევარი თავით), not the 25 სმ connector. "40 სმ" with its space too -
  // the old pattern only caught "40სმ".
  return m.name.includes('კონექტორ') && !isLinear(m) && !/(20|40)\s?სმ/.test(m.name);
}

/** A ქანჩი + დისკო - the nut and washer on a შტირი end; see `lib/bolts.ts`. */
export function isNut(m: Material): boolean {
  return m.name.includes('ქანჩი') && m.name.includes('დისკო');
}

/**
 * A ჩამკეტი fix - the wing nut that locks a ქანჩი + დისკო on a შტირი. Not
 * the adjustable one, which is a different fitting.
 */
export function isLatch(m: Material): boolean {
  return m.name.includes('ჩამკეტი') && m.name.toLowerCase().includes('fix');
}

/**
 * A პანელის ბეტონზე სამაგრი - the small fixing at the foot of a panel that
 * stands on its own, with no panel facing it across the wall, holding it down
 * to the concrete (the user, 2026-11-07). Placed by hand only: the architect
 * decides where one goes, nothing works it out or puts it back.
 *
 * Found by name like the other fittings. For a while it was a separate
 * "ბეტონზე პანელის დამჭერი"; the user then said the two are one part, so that
 * name is still taken for it.
 */
export function isPanelHolder(m: Material): boolean {
  return (
    m.name.includes('ბეტონზე') && (m.name.includes('სამაგრ') || m.name.includes('დამჭერ')) && !isLinear(m)
  );
}

/** True for materials measured by length (walers, tie rods, posts). */
export function isLinear(m: Material): boolean {
  return m.shape === 'line';
}

/** Longer side in cm — the "length" of a linear material. */
export function lengthCm(m: Material): number {
  return Math.max(m.w, m.h);
}

/** The heavy grid line, in cm. A metre, so the squares can be counted. */
export const GRID_MAJOR_CM = 100;

/**
 * The finest the layout is ever drawn to, in cm.
 *
 * Five is enough for any scheme: it is the module the catalog steps in, the
 * square the surface is ruled in, and therefore the square the pen lands on.
 * Anything finer was only ever a way to end up with a 180.2 leg and a joint
 * that does not close, so there is no longer an option for it.
 */
export const DRAW_STEP_CM = 5;

/** The step the pen and the layout's own handles move in - never finer. */
export function drawStep(snap: boolean, snapStep: number): number {
  return Math.max(snap ? snapStep : 0, DRAW_STEP_CM);
}

/**
 * The fine grid square, in cm, at the current zoom.
 *
 * Five where five will read, because five is what the drawing snaps to and a
 * square you cannot land on is a square in the way: three out of every four
 * snap positions had no line under them on the old fixed 20 cm grid, so setting
 * a corner out meant counting in the head instead of counting squares.
 *
 * It steps up as the drawing is zoomed out, at the point where the lines would
 * be closer together than they are wide and the surface would go grey.
 *
 * `base` is the move step from პარამეტრები: one square is one step (the
 * user, 2026-10-30 - "one box on the scheme is 5 cm"), so the square is that
 * size for as long as it can be seen at all.
 */
export function gridStep(zoom: number, base: number = DRAW_STEP_CM): number {
  const first = Math.max(DRAW_STEP_CM, base);
  const steps = [1, 2, 4, 10, 20, 40, 100].map((k) => first * k);
  const target = 3 / zoom;
  return steps.find((s) => s >= target) ?? steps[steps.length - 1];
}

/** Ruler step that keeps ticks ≈70 px apart at the current zoom. */
export function niceStep(zoom: number): number {
  const target = 70 / zoom;
  const steps = [10, 20, 50, 100, 200, 500, 1000, 2000];
  return steps.find((s) => s >= target) ?? 2000;
}

/** Drop trailing ".0" from computed cm values. */
export function fmtCm(n: number): string {
  return Number.isInteger(n) ? String(n) : String(Math.round(n * 10) / 10);
}

/**
 * Where to drop a freshly generated assembly, in world cm.
 *
 * The wizards used to place their output at the world point behind the stage's
 * top-left pixel, plus 40 cm. Three things were wrong with that: the top-left
 * pixel is under the ruler gutter, 40 cm is 8 px at 20% zoom and 224 px at
 * 560%, and a column is built *outwards* from its origin — the walers sit at
 * origin − panelDepth − walerDepth — so the assembly reached back past the
 * corner it was measured from and off the screen.
 *
 * The middle of what the user is looking at has none of those problems, and it
 * is where anyone would expect a thing they just asked for to appear. The
 * caller passes the assembly's own plan size so the box is centred rather than
 * hung off its corner.
 */
export function dropOrigin(
  view: { panX: number; panY: number; zoom: number; stageW: number; stageH: number },
  sizeX: number,
  sizeY: number,
): { x: number; y: number } {
  const { panX, panY, zoom, stageW, stageH } = view;
  // A zero stage means the canvas has not been measured yet — on the very
  // first render, before the ResizeObserver reports. The world origin is a
  // better answer than dividing by nothing.
  if (!(zoom > 0) || !(stageW > 0) || !(stageH > 0)) return { x: 0, y: 0 };
  const centreX = (stageW / 2 - panX) / zoom;
  const centreY = (stageH / 2 - panY) / zoom;
  return {
    x: Math.round(centreX - (Number.isFinite(sizeX) ? sizeX : 0) / 2),
    y: Math.round(centreY - (Number.isFinite(sizeY) ? sizeY : 0) / 2),
  };
}

/** How a piece moves - onto the squares, or by a step from where it stands. */
export type MoveMode = 'grid' | 'step';

/**
 * The next grid line from `pos` in the direction of `delta`, the square being
 * `|delta|` cm: 7 → 10 and 10 → 15 to the right, 7 → 5 and 10 → 5 to the left.
 * A piece between the squares goes onto the nearest one that way, never past it.
 */
export function nextGridLine(pos: number, delta: number): number {
  const step = Math.abs(delta);
  if (!step) return pos;
  const eps = 1e-6;
  return delta > 0
    ? Math.floor(pos / step + eps) * step + step
    : Math.ceil(pos / step - eps) * step - step;
}

/** How many a placed mark stands for - its own amount, or 1 (Piece.qty). */
export function pieceQty(p: { qty?: number }): number {
  return typeof p.qty === 'number' && Number.isFinite(p.qty) && p.qty > 0 ? Math.round(p.qty) : 1;
}
