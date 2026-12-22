import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type DragEvent as ReactDragEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { cornerMarkAt, cornerMarks, tintSize } from '../lib/cornerFill';
import type { Material, Piece, SketchPath } from '../types';
import { holderReach, useEditorStore } from '../store/useEditorStore';
import { undoWithCheck } from '../lib/undoGuard';
import {
  computeEdgeSnap,
  drawStep,
  findOverlaps,
  isConnector,
  isPanelHolder,
  pieceBounds,
  planH,
  planW,
  snapValue,
  unionRect,
  WORLD_H,
  WORLD_W,
} from '../lib/geometry';
import {
  allGaps,
  componentThatFits,
  faceBands,
  isFace,
  nearestGap,
  voidKey,
  type Gap,
  type GapRect,
} from '../lib/gap';
import {
  depthRanks,
  hiddenSpan,
  isElevation,
  projectPiece,
  VIEW_HINT,
  type ViewAxis,
} from '../lib/projection';
import {
  closestOnLeg,
  connectedLines,
  orthogonal,
  pointOnLeg,
  segmentAt,
  segments,
  snapToSketch,
  sketchSnapTargets,
  type Point,
  type SegmentHit,
} from '../lib/sketch';
import { piecesOnLines } from '../lib/outerLines';
import { overrideHeld } from '../lib/platform';
import { createWheelClassifier } from '../lib/wheelInput';
import { ConnectorPieceSvg, PieceView } from './PieceView';
import {
  CONNECTOR_SNAP_PX,
  connectorMaterial,
  connectorsAtCorners,
  fittingCentre,
  isFitting,
  isLatch,
  isRod,
  rodPieceAt,
  rodStackOf,
  snapLatch,
  snapNut,
  snapConnector,
  snapRod,
  type Bolt,
  type LatchSpot,
  type Rod,
  type RodEnd,
} from '../lib/bolts';
import { boltKindOf } from '../lib/boltMarks';
import { isMaterialShown } from '../lib/objectVisibility';
import { isPost, snapPost } from '../lib/posts';
import { frogsAtOuterCorners, isCrocodile, isFrog, snapClamp } from '../lib/clamps';
import { legSpan, spanAt } from '../lib/span';
import { WalerLayer } from './WalerLayer';
import { CornerConnectorLayer } from './CornerConnectorLayer';
import { ElevationPieceView } from './ElevationPieceView';
import { PlacedShapeSvg, ShapeSvg, placedBox } from './ShapeSvg';
import { DimensionLayer } from './DimensionLayer';
import { BoltLayer } from './BoltLayer';
import { MeasureLayer } from './MeasureLayer';
import {
  collinearRun,
  formworkCorners,
  nearestCorner,
  firstPoint,
  freeAnchor,
  measureAt,
  pieceAt,
  referenceEdges,
  secondPoint,
  suggestEnd,
  suggestionCloseness,
  type MeasurePreview,
  type RefEdge,
} from '../lib/measure';
import { Rulers } from './Rulers';
import { EmptyDrawing } from './EmptyDrawing';
import { GapMark } from './GapMark';
import { GridLayer } from './GridLayer';
import { ContactLayer } from './ContactLayer';
import { SketchLayer } from './SketchLayer';
import { UnderlayLayer } from './UnderlayLayer';

/** What the pointer is currently doing on the stage. */
type Interaction =
  | { type: 'pan'; sx: number; sy: number; px: number; py: number }
  | {
      type: 'move';
      sx: number;
      sy: number;
      baseline: Piece[];
      /** drawn runs selected alongside the pieces, carried on the same delta */
      sketchBaseline: SketchPath[];
      moved: boolean;
    }
  | { type: 'marquee'; sx: number; sy: number }
  | {
      type: 'sketch';
      sx: number;
      sy: number;
      hit: SegmentHit;
      baseline: SketchPath;
      /** every selected run as it was, when the whole layout is being slid */
      baselines: SketchPath[] | null;
      /** pieces selected alongside, so grabbing a line moves them too */
      pieceBaseline: Piece[] | null;
      /**
       * A press on a line that is part of a bigger selection: dragged, it
       * moves the lot; let go where it was, it was a click, and a click picks
       * the one stretch under it (the user, 2026-12-21).
       */
      narrow: { world: Point } | null;
      moved: boolean;
    }
  | null;

/** A press has to travel this far before it counts as a drag rather than a click. */
const DRAG_THRESHOLD_PX = 3;


/**
 * Hold a drag to one axis while Shift is down.
 *
 * Whichever way it has travelled further wins, and the other component is
 * dropped — so a panel slid along a wall stays on the wall, instead of creeping
 * a centimetre off it on the way. Decided from the running total rather than
 * from the last mouse event, so the axis does not flip about while the hand
 * wobbles; committing to across or down and staying there is the whole point.
 *
 * Read live on every move, so Shift can be taken hold of part-way through a
 * drag and let go of again — which is how it is used: free to get near, then
 * straight to finish.
 */
export function straighten(dx: number, dy: number, on: boolean): { dx: number; dy: number } {
  if (!on) return { dx, dy };
  return Math.abs(dx) >= Math.abs(dy) ? { dx, dy: 0 } : { dx: 0, dy };
}

interface MarqueeBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * Middle of the placed work along the axis an elevation looks down, so a piece
 * dropped there lands among the others instead of at the world origin.
 */
function hiddenAxisDefault(pieces: Piece[], materials: Material[], view: ViewAxis): number {
  const byId = new Map(materials.map((m) => [m.id, m]));
  let min = Infinity;
  let max = -Infinity;
  for (const p of pieces) {
    const m = byId.get(p.materialId);
    if (!m) continue;
    const b = pieceBounds(p, m);
    // The front view looks along Y, the side view along X.
    const lo = view === 'front' ? b.y : b.x;
    const hi = lo + (view === 'front' ? b.h : b.w);
    min = Math.min(min, lo);
    max = Math.max(max, hi);
  }
  return Number.isFinite(min) ? (min + max) / 2 : 0;
}

/**
 * Where the წერტილები tool would put a dot: on the leg under the pointer, slid
 * to the drawing step along it, so a dot sits on a round number from the ends
 * the way the rest of the drawing does. None on either end - a dot is there
 * already.
 */
function dotTarget(sketch: SketchPath[], over: SegmentHit, world: Point, step: number): Point | null {
  const path = sketch.find((k) => k.id === over.pathId);
  const leg = path && segments(path)[over.index];
  if (!leg) return null;
  const at = pointOnLeg(leg[0], leg[1], world, step);
  const onEnd = leg.some((p) => Math.hypot(p.x - at.x, p.y - at.y) < 0.5);
  return onEnd ? null : at;
}

export function StageCanvas() {
  const stageRef = useRef<HTMLDivElement>(null);
  const interaction = useRef<Interaction>(null);
  const spaceRef = useRef(false);
  const wheelClassifier = useRef(createWheelClassifier());
  const [spaceDown, setSpaceDown] = useState(false);
  const [panning, setPanning] = useState(false);
  const [marquee, setMarquee] = useState<MarqueeBox | null>(null);
  /** Where the pen's next vertex would land, for the rubber-band preview. */
  const [penHover, setPenHover] = useState<{ x: number; y: number } | null>(null);
  /**
   * The part of the layout under the pointer, and where a new junction would go.
   *
   * Held here rather than in the store: it changes on every mouse move, and a
   * layout is not edited by the pointer passing over it.
   */
  const [sketchHover, setSketchHover] = useState<SegmentHit | null>(null);
  /** Where a click with the წერტილები tool would put a dot. */
  const [dotAt, setDotAt] = useState<Point | null>(null);
  const [addAt, setAddAt] = useState<{ x: number; y: number } | null>(null);
  /** What the measure tool would do with the next click; local for the same reason. */
  const [measurePreview, setMeasurePreview] = useState<MeasurePreview | null>(null);
  /** The saved measured line under the pointer, with the select tool. */
  const [measureHoverId, setMeasureHoverId] = useState<string | null>(null);
  /** The piece under the pointer, for lengths set to show on hover. */
  const [hoverPieceId, setHoverPieceId] = useState<string | null>(null);
  const [ghost, setGhost] = useState<{
    material: Material;
    x: number;
    y: number;
    w: number;
    h: number;
    /** a შტირი that has found its spot is turned to it */
    rot?: number;
  } | null>(null);

  const pieces = useEditorStore((s) => s.pieces);
  const materials = useEditorStore((s) => s.materials);
  const zoom = useEditorStore((s) => s.zoom);
  const panX = useEditorStore((s) => s.panX);
  const panY = useEditorStore((s) => s.panY);
  const selectedIds = useEditorStore((s) => s.selectedIds);
  const guideX = useEditorStore((s) => s.guideX);
  const guideY = useEditorStore((s) => s.guideY);
  const showOverlaps = useEditorStore((s) => s.showOverlaps);
  const tool = useEditorStore((s) => s.tool);
  const sketch = useEditorStore((s) => s.sketch);
  const underlay = useEditorStore((s) => s.underlay);
  const penPoints = useEditorStore((s) => s.penPoints);
  const showSketch = useEditorStore((s) => s.showSketch);
  const showGaps = useEditorStore((s) => s.showGaps);
  const showBolts = useEditorStore((s) => s.showBolts);
  const boltsShown = useEditorStore((s) => s.boltsShown);
  const templateEditing = useEditorStore((s) => !!s.templateEdit);
  const objectVisibility = useEditorStore((s) => s.objectVisibility);
  const snapStep = useEditorStore((s) => s.snapStep);
  const surfaceView = useEditorStore((s) => s.surfaceView);
  const measures = useEditorStore((s) => s.measures);
  const recommendPreview = useEditorStore((s) => s.recommendPreview);

  const byId = useMemo(() => new Map(materials.map((m) => [m.id, m])), [materials]);
  const selected = useMemo(() => new Set(selectedIds), [selectedIds]);
  const elevation = isElevation(surfaceView);
  const overlapping = useMemo(
    // Overlap highlighting is a plan check: two footprints sharing ground is a
    // mistake, but two pieces sharing a column of space at different heights
    // is a wall.
    () => (showOverlaps && !elevation ? findOverlaps(pieces, byId) : new Set<string>()),
    [showOverlaps, elevation, pieces, byId],
  );
  const atCorners = useMemo(
    // ...and the ბაყაყი on a გარე კუთხე 300, drawn red (the user, 2026-11-08).
    () =>
      elevation
        ? new Set<string>()
        : new Set([...connectorsAtCorners(pieces, byId), ...frogsAtOuterCorners(pieces, byId)]),
    [elevation, pieces, byId],
  );
  const ranks = useMemo(
    () => depthRanks(pieces, byId, surfaceView),
    [pieces, byId, surfaceView],
  );

  /**
   * Everything the measure tool can take a measurement off: drawn legs, every
   * edge of every piece, lines already measured. Plan only. Kept in a ref too,
   * because the pointer handlers are stable callbacks that read the latest.
   */
  const refEdges = useMemo(
    () => (elevation ? [] : referenceEdges(showSketch ? sketch : [], pieces, byId, measures)),
    [elevation, showSketch, sketch, pieces, byId, measures],
  );
  const edgesRef = useRef<RefEdge[]>(refEdges);
  edgesRef.current = refEdges;

  /**
   * Every face piece as the gap check sees it.
   *
   * Only the face. A waler crossing behind a panel, a tie rod through it, a
   * prop holding it up — none of those leave a hole the concrete escapes
   * through, so the clear air between them and a panel is not a gap and must
   * not be offered a filler.
   */
  const faceRects = useMemo(() => {
    const out: Array<GapRect & { id: string }> = [];
    for (const p of pieces) {
      const m = byId.get(p.materialId);
      if (!isFace(m) || !m) continue;
      const rect = projectPiece(p, m, surfaceView);
      out.push({
        ...rect,
        id: p.id,
        // The real height and the distance away from the camera both ride
        // along: a plan view projects a 90×300 panel to 90×9, so neither the
        // 300 that decides whether a filler fits nor the lift it stands on
        // survives the projection.
        heightCm: m.h,
        span: hiddenSpan(p, m, surfaceView),
        bands: faceBands(rect, m, p.rot, elevation),
      });
    }
    return out;
  }, [pieces, byId, surfaceView, elevation]);

  const withFill = useCallback(
    (g: Gap): Gap => ({ ...g, fill: componentThatFits(g.size, materials, g.againstHeight) }),
    [materials],
  );

  /**
   * The leftover beside whatever is selected.
   *
   * This is the number that decides a formwork run — you butt panels along a
   * wall until they stop fitting, and what is left has to be closed with a
   * filler or cut on site. Derived rather than tracked, so it is there while
   * dragging and still there after letting go.
   */
  const gap = useMemo(() => {
    if (!selectedIds.length) return null;
    const moving = faceRects.filter((r) => selected.has(r.id));
    const movingBox = unionRect(moving);
    if (!movingBox) return null;
    // The union of several courses spans all of them, which would defeat the
    // same-course test — so a multi-piece selection reports a gap only for the
    // range it actually occupies.
    const span: [number, number] = [
      Math.min(...moving.map((r) => r.span![0])),
      Math.max(...moving.map((r) => r.span![1])),
    ];
    // The union's own footprint says nothing about which planes it lies in —
    // several courses of a run stack into a box of any shape — so the selection
    // presents every plane its members do, and is measured against each.
    const found = nearestGap(
      {
        ...movingBox,
        span,
        bands: moving.some((r) => !r.bands)
          ? undefined
          : moving.flatMap((r) => r.bands ?? []),
      },
      faceRects.filter((r) => !selected.has(r.id)),
    );
    return found ? withFill(found) : null;
  }, [faceRects, selected, selectedIds.length, elevation, withFill]);

  /**
   * Every open hole at once — the pre-order check, behind its own toggle.
   *
   * Minus the one beside the selection, which is already drawn in full: left
   * in, it shaded the same void twice and stacked a bare number on top of the
   * part name.
   */
  const everyGap = useMemo(() => {
    if (!showGaps) return [];
    const selectedKey = gap && voidKey(gap);
    return allGaps(faceRects)
      .filter((g) => voidKey(g) !== selectedKey)
      .map(withFill);
  }, [showGaps, faceRects, withFill, gap]);

  // ── Keep the store's idea of the viewport size in sync ────────────────────
  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const publish = () => {
      const r = el.getBoundingClientRect();
      useEditorStore.getState().setStageSize(r.width, r.height);
    };
    publish();
    const ro = new ResizeObserver(publish);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // ── Wheel zoom (native listener so preventDefault actually works) ─────────
  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    /**
     * Wheel handling that serves a trackpad and a mouse at the same time, with
     * nothing to configure — see `lib/wheelInput.ts` for how the two are told
     * apart. Trackpad two-finger scroll pans, a mouse wheel zooms, a pinch or
     * ⌘/Ctrl+wheel always zooms.
     */
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const s = useEditorStore.getState();
      const r = el.getBoundingClientRect();
      const action = wheelClassifier.current.classify(e, el.clientHeight);

      if (action.kind === 'zoom') {
        s.zoomAt(action.factor, e.clientX - r.left, e.clientY - r.top);
      } else {
        s.setPan(s.panX - action.dx, s.panY - action.dy);
      }
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

  // ── Touch: two-finger pinch to zoom and drag to pan ──────────────────────
  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;

    let gesture: { dist: number; cx: number; cy: number } | null = null;
    const spread = (t: TouchList) => {
      const dx = t[0].clientX - t[1].clientX;
      const dy = t[0].clientY - t[1].clientY;
      return {
        dist: Math.hypot(dx, dy),
        cx: (t[0].clientX + t[1].clientX) / 2,
        cy: (t[0].clientY + t[1].clientY) / 2,
      };
    };

    const onStart = (e: TouchEvent) => {
      if (e.touches.length === 2) {
        gesture = spread(e.touches);
        // Cancel any single-finger piece drag that started first.
        interaction.current = null;
      }
    };

    const onMove = (e: TouchEvent) => {
      if (e.touches.length !== 2 || !gesture) return;
      e.preventDefault();
      const next = spread(e.touches);
      const rect = el.getBoundingClientRect();
      const store = useEditorStore.getState();

      if (gesture.dist > 0) {
        store.zoomAt(next.dist / gesture.dist, gesture.cx - rect.left, gesture.cy - rect.top);
      }
      // Panning the midpoint moves the view with the fingers.
      const moved = useEditorStore.getState();
      moved.setPan(moved.panX + (next.cx - gesture.cx), moved.panY + (next.cy - gesture.cy));
      gesture = next;
    };

    const onEnd = (e: TouchEvent) => {
      if (e.touches.length < 2) gesture = null;
    };

    el.addEventListener('touchstart', onStart, { passive: true });
    el.addEventListener('touchmove', onMove, { passive: false });
    el.addEventListener('touchend', onEnd);
    el.addEventListener('touchcancel', onEnd);
    return () => {
      el.removeEventListener('touchstart', onStart);
      el.removeEventListener('touchmove', onMove);
      el.removeEventListener('touchend', onEnd);
      el.removeEventListener('touchcancel', onEnd);
    };
  }, []);

  // ── Drag / pan / marquee tracking on the window ──────────────────────────
  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      const it = interaction.current;
      if (!it) return;
      const s = useEditorStore.getState();

      if (it.type === 'pan') {
        s.setPan(it.px + (e.clientX - it.sx), it.py + (e.clientY - it.sy));
        return;
      }
      if (it.type === 'move') {
        const raw = { dx: e.clientX - it.sx, dy: e.clientY - it.sy };
        if (!it.moved) {
          if (Math.hypot(raw.dx, raw.dy) < DRAG_THRESHOLD_PX) return;
          // Opened on the first real movement rather than on the press, so
          // clicking around to inspect pieces does not fill the undo history
          // with steps that changed nothing.
          s.beginDrag();
          it.moved = true;
        }
        const { dx, dy } = straighten(raw.dx, raw.dy, e.shiftKey);
        // Screen delta → surface delta is just a division by the zoom.
        // Alt held mid-drag turns every snap off, for the placement that is
        // deliberately not flush with anything.
        s.moveSelectionBy(dx / s.zoom, dy / s.zoom, it.baseline, it.sketchBaseline, overrideHeld(e));
        return;
      }
      if (it.type === 'sketch') {
        const raw = { dx: e.clientX - it.sx, dy: e.clientY - it.sy };
        if (!it.moved) {
          if (Math.hypot(raw.dx, raw.dy) < DRAG_THRESHOLD_PX) return;
          s.beginDrag();
          it.moved = true;
        }
        const { dx, dy } = straighten(raw.dx, raw.dy, e.shiftKey);
        if (it.baselines) {
          // Grabbing a line when pieces are selected too moves the lot, on the
          // one delta — the same path a piece drag takes, so the two can never
          // be computed differently.
          if (it.pieceBaseline) {
            s.moveSelectionBy(dx / s.zoom, dy / s.zoom, it.pieceBaseline, it.baselines);
          } else {
            s.dragSketchAll(dx / s.zoom, dy / s.zoom, it.baselines);
          }
        } else {
          s.dragSketch(it.hit, dx / s.zoom, dy / s.zoom, it.baseline);
        }
        return;
      }

      // marquee: track the rubber band in stage-relative screen pixels
      const rect = stageRef.current?.getBoundingClientRect();
      if (!rect) return;
      const x1 = e.clientX - rect.left;
      const y1 = e.clientY - rect.top;
      setMarquee({
        x: Math.min(it.sx, x1),
        y: Math.min(it.sy, y1),
        w: Math.abs(x1 - it.sx),
        h: Math.abs(y1 - it.sy),
      });
    };

    const onUp = (e: PointerEvent) => {
      const it = interaction.current;
      if (it?.type === 'marquee') {
        const rect = stageRef.current?.getBoundingClientRect();
        const s = useEditorStore.getState();
        if (rect) {
          const x1 = e.clientX - rect.left;
          const y1 = e.clientY - rect.top;
          const box = {
            x: Math.min(it.sx, x1),
            y: Math.min(it.sy, y1),
            w: Math.abs(x1 - it.sx),
            h: Math.abs(y1 - it.sy),
          };
          // A tiny box is a click, not a drag — leave the selection cleared.
          if (box.w > 3 || box.h > 3) {
            const lookup = new Map(s.materials.map((m) => [m.id, m]));
            // screen box → surface cm box
            const wx = (box.x - s.panX) / s.zoom;
            const wy = (box.y - s.panY) / s.zoom;
            const ww = box.w / s.zoom;
            const wh = box.h / s.zoom;
            const hits = s.pieces.filter((p) => {
              const m = lookup.get(p.materialId);
              if (!m) return false;
              // Nothing hidden is picked up: a band dragged over a wall must not
              // carry off კონექტორები nobody can see, to be deleted with it.
              const kind = boltKindOf(m);
              if (p.hidden && !useEditorStore.getState().templateEdit) return false;
              if (kind ? !s.boltsShown[kind] : !isMaterialShown(s.objectVisibility, m)) return false;
              // Tested against what the view actually shows, so a rubber band
              // in an elevation catches the course it was drawn around.
              const b = projectPiece(p, m, s.surfaceView);
              return b.x < wx + ww && b.x + b.w > wx && b.y < wy + wh && b.y + b.h > wy;
            });
            s.setSelection(hits.map((p) => p.id));

            /**
             * The rubber band catches drawn lines too.
             *
             * It is the only way to take hold of a whole layout at once — and
             * moving the layout, rather than one wall of it, is the thing
             * anybody does after setting a drawing out in the wrong place.
             * Plan only: in an elevation the lines are not what is on screen.
             */
            if (s.showSketch && !isElevation(s.surfaceView)) {
              const caught = s.sketch
                .filter((k) =>
                  k.points.some(
                    (pt) => pt.x >= wx && pt.x <= wx + ww && pt.y >= wy && pt.y <= wy + wh,
                  ),
                )
                .map((k) => k.id);
              s.selectSketchMany(caught);
            }
          }
        }
        setMarquee(null);
      }
      if ((it?.type === 'move' || it?.type === 'sketch') && it.moved) {
        useEditorStore.getState().endDrag();
      }
      if (it?.type === 'sketch' && !it.moved && it.narrow && it.hit.vertex === undefined) {
        const s = useEditorStore.getState();
        s.setSelection([]);
        s.selectSketch(it.hit.pathId);
        s.selectSketchPart({ pathId: it.hit.pathId, kind: 'leg', index: it.hit.index });
        s.setSelectedSpan(spanAt(it.hit.pathId, it.narrow.world, s.sketch, s.pieces, s.materials));
      }
      interaction.current = null;
      setPanning(false);
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
  }, []);

  // ── Keyboard shortcuts ────────────────────────────────────────────────────
  useEffect(() => {
    const isTyping = (target: EventTarget | null) => {
      const el = target as HTMLElement | null;
      if (!el) return false;
      return (
        el.tagName === 'INPUT' ||
        el.tagName === 'TEXTAREA' ||
        el.tagName === 'SELECT' ||
        el.isContentEditable
      );
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (isTyping(e.target)) return;
      const s = useEditorStore.getState();
      if (s.dialog) return; // modals own the keyboard while open

      const mod = e.metaKey || e.ctrlKey;

      // The measure tool: Escape lets go of a half-placed line first and puts
      // the tool down second; Backspace only ever lets go of the line.
      if (s.tool === 'measure' && !mod) {
        if (e.key === 'Escape') {
          e.preventDefault();
          if (s.measureFirst) s.measureCancel();
          else s.setTool('select');
          return;
        }
        if (e.key === 'Backspace' && s.measureFirst) {
          e.preventDefault();
          s.measureCancel();
          return;
        }
      }

      // The წერტილები tool: Escape puts it down; Delete still works on what
      // is picked, below.
      if (s.tool === 'dots' && !mod && e.key === 'Escape') {
        e.preventDefault();
        if (s.selectedSketchPart) s.selectSketch(null);
        else s.setTool('select');
        return;
      }

      // While the pen is drawing it owns these keys outright: Backspace has to
      // walk back a vertex rather than delete the selection, and Escape has to
      // abandon the path rather than clear a selection that is not the point.
      if (s.tool === 'pen' && !mod) {
        if (e.key === 'Escape') {
          e.preventDefault();
          if (s.penPoints.length) s.penCancel();
          else s.setTool('select');
          return;
        }
        if (e.key === 'Enter') {
          e.preventDefault();
          s.penFinish();
          return;
        }
        if (e.key === 'Backspace' || e.key === 'Delete') {
          e.preventDefault();
          s.penUndoPoint();
          return;
        }
      }

      if (mod) {
        switch (e.code) {
          case 'KeyZ':
            e.preventDefault();
            if (e.shiftKey) s.redo();
            else undoWithCheck();
            return;
          case 'KeyY':
            e.preventDefault();
            s.redo();
            return;
          case 'KeyD':
            e.preventDefault();
            s.duplicateSelected();
            return;
          case 'KeyC':
            e.preventDefault();
            s.copySelection();
            return;
          case 'KeyV':
            e.preventDefault();
            s.pasteClipboard();
            return;
          case 'KeyX':
            e.preventDefault();
            s.cutSelection();
            return;
          case 'KeyA':
            e.preventDefault();
            s.selectAll();
            return;
          default:
            return;
        }
      }

      if (e.code === 'Space') {
        if (!spaceRef.current) {
          spaceRef.current = true;
          setSpaceDown(true);
        }
        e.preventDefault();
        return;
      }
      // Arrow keys nudge: onto the next grid line (or one step, the old way -
      // პარამეტრები), or 1 cm with Shift for fine work.
      // Arrows move by the move step from პარამეტრები whether or not the grid
      // snap is on - it is how far a piece moves, not where it lands. Shift: 1 cm.
      const step = e.shiftKey ? 1 : s.snapStep;
      const nudge: Record<string, [number, number]> = {
        ArrowLeft: [-step, 0],
        ArrowRight: [step, 0],
        ArrowUp: [0, -step],
        ArrowDown: [0, step],
      };
      if (nudge[e.key]) {
        if (s.selectedIds.length) {
          e.preventDefault();
          s.nudgeSelection(...nudge[e.key], e.shiftKey);
        }
        return;
      }

      // e.code so the shortcut still works on a Georgian keyboard layout
      if (e.code === 'KeyR' || e.key.toLowerCase() === 'r') s.rotateSelected();
      // D is the master switch for every length. Ctrl+D never gets here -
      // duplicate took it in the modifier branch above.
      if (e.code === 'KeyD' || e.key.toLowerCase() === 'd') {
        s.setShowLengths(!s.showLengths);
      }
      // H switches the measuring helper, for the line it keeps getting wrong.
      if (e.code === 'KeyH' || e.key.toLowerCase() === 'h') {
        s.setMeasureStyle({ helper: !s.measureStyle.helper });
      }
      if (e.key === 'Delete' || e.key === 'Backspace') {
        // A junction is picked out of a run, so deleting means taking it out —
        // not throwing away the wall it was a corner of.
        const part = s.selectedSketchPart;
        if (part?.kind === 'vertex' && !s.selectedIds.length) {
          s.removeSketchVertex(part.pathId, part.index);
        } else if (
          part?.kind === 'leg' &&
          !s.selectedIds.length &&
          s.selectedSketchIds.length === 1 &&
          s.selectedSketchIds[0] === part.pathId
        ) {
          // One stretch picked, dot to dot: that stretch is what goes, not
          // the whole line it is part of (the user, 2026-12-21). A double
          // click picks the whole line, and Delete then takes all of it.
          s.cutSketchLeg(part.pathId, part.index);
        } else {
          s.deleteSelected();
        }
        e.preventDefault();
      }
      if (e.key === 'Escape') {
        s.setSelection([]);
        s.selectSketch(null);
      }
      /**
       * The two tools, each on its own key rather than sharing a toggle.
       *
       * A toggle makes the key mean different things depending on a mode you
       * cannot see from the keyboard, so you press it and find out. One key per
       * tool always lands where it says, which is what makes it usable without
       * looking. `code` first so the physical key works on a Georgian layout.
       */
      // Shift picks the pen up on the inside of the pour: same tool, other
      // face, and the two are told apart by which one they draw.
      if (e.code === 'KeyG' || e.key.toLowerCase() === 'g') {
        s.setTool('pen', e.shiftKey ? 'inner' : 'outer');
      }
      if (e.code === 'KeyV' || e.key.toLowerCase() === 'v') s.setTool('select');
      // M for the measure tool - plan only, where there is something to measure off.
      if (
        (e.code === 'KeyM' || e.key.toLowerCase() === 'm') &&
        s.viewMode === '2d' &&
        !isElevation(s.surfaceView)
      ) {
        s.setTool('measure');
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space') {
        spaceRef.current = false;
        setSpaceDown(false);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, []);

  // ── Pointer handlers ──────────────────────────────────────────────────────
  const onPiecePointerDown = useCallback((e: ReactPointerEvent, id: string) => {
    // space / middle-button gestures belong to the pan handler below
    if (e.button !== 0 || spaceRef.current) return;
    const s = useEditorStore.getState();
    // The measure tool owns the surface: a click on a panel's end is where a
    // check line starts, not a selection. Let it through to the stage.
    if (s.tool === 'measure') return;
    // So does the წერტილები tool: a panel stands right against the line, and
    // a click meant for the line must not pick the panel instead.
    if (s.tool === 'dots') return;
    e.stopPropagation();

    if (e.shiftKey && !e.metaKey && !e.ctrlKey) {
      /**
       * Shift + click on a piece standing on a drawn line picks up the whole
       * built wall, the same as Shift + click on the line: the lines joined to
       * it and every piece on them. Panels cover the line they stand on, so
       * this is where the click usually lands.
       */
      const piece = s.pieces.find((p) => p.id === id);
      const under = piece ? s.sketch.filter((k) => piecesOnLines([k], [piece], s.materials).length > 0) : [];
      if (under.length) {
        const lines = [...new Set(under.flatMap((k) => connectedLines(s.sketch, k.id)))];
        s.selectSketchMany(lines);
        s.selectSketchPart(null);
        s.setSelection(piecesOnLines(s.sketch.filter((k) => lines.includes(k.id)), s.pieces, s.materials));
        return;
      }
    }
    if (e.shiftKey || e.metaKey || e.ctrlKey) {
      // A stack of rods, nuts or clamps is one thing on the plan: in or out together.
      const piece = s.pieces.find((p) => p.id === id);
      const stack = piece ? rodStackOf(piece, s.pieces, new Map(s.materials.map((m) => [m.id, m]))) : [];
      if (stack.length > 1) {
        const ids = stack.map((p) => p.id);
        const all = ids.every((x) => s.selectedIds.includes(x));
        s.setSelection(all ? s.selectedIds.filter((x) => !ids.includes(x)) : [...new Set([...s.selectedIds, ...ids])]);
      } else s.toggleSelect(id);
      return; // modifier-click adjusts the selection, it does not start a drag
    }
    // Clicking an already-selected piece keeps the group so it can be dragged.
    if (!s.selectedIds.includes(id)) {
      // Rods one above the other are one thing on the plan: take them all.
      const piece = s.pieces.find((p) => p.id === id);
      const stack = piece ? rodStackOf(piece, s.pieces, new Map(s.materials.map((m) => [m.id, m]))) : [];
      // A template dropped in (or a column from the კოლონა button) is one
      // object (the user, 2026-12-05): any piece of it picks the whole drop,
      // so a stray click and drag moves all of it. Ctrl + click still takes
      // a single piece out of it to change.
      const drop = piece?.tplInst ? s.pieces.filter((p) => p.tplInst === piece.tplInst).map((p) => p.id) : [];
      if (drop.length > 1) s.setSelection(drop);
      else if (stack.length > 1) s.setSelection(stack.map((p) => p.id));
      else s.select(id);
    }

    const after = useEditorStore.getState();
    interaction.current = {
      type: 'move',
      sx: e.clientX,
      sy: e.clientY,
      baseline: after.pieces,
      // Anything drawn that is also selected travels with them.
      sketchBaseline: after.sketch.filter((k) => after.selectedSketchIds.includes(k.id)),
      moved: false,
    };
  }, []);

  /**
   * A press on a worked-out კონექტორი mark: a real კუთხის კონექტორი goes
   * there, selected, and the press carries on as a drag of it - so the mark
   * moves under the pointer like any piece, and lets go onto another joint.
   */
  const onBoltPointerDown = useCallback((e: ReactPointerEvent, bolt: Bolt) => {
    if (e.button !== 0 || spaceRef.current) return;
    const s = useEditorStore.getState();
    if (s.tool !== 'select') return;
    const m = connectorMaterial(s.materials);
    if (!m) return; // a catalog without one has nothing to place
    e.stopPropagation();
    // With Ctrl it joins the selection - picking pieces to replace - and stays put.
    const add = e.ctrlKey || e.metaKey || e.shiftKey;
    s.takeBolt(bolt, m.id, add);
    if (add) return;
    const after = useEditorStore.getState();
    interaction.current = {
      type: 'move',
      sx: e.clientX,
      sy: e.clientY,
      baseline: after.pieces,
      sketchBaseline: [],
      moved: false,
    };
  }, []);

  /** The same for a worked-out შტირი: a real rod of the right length, dragged. */
  const onRodPointerDown = useCallback((e: ReactPointerEvent, rod: Rod) => {
    if (e.button !== 0 || spaceRef.current) return;
    const s = useEditorStore.getState();
    if (s.tool !== 'select') return;
    e.stopPropagation();
    const before = s.pieces.length;
    const add = e.ctrlKey || e.metaKey || e.shiftKey;
    s.takeRod(rod, add);
    const after = useEditorStore.getState();
    if (add || after.pieces.length === before) return; // a catalog without rods has none to place
    interaction.current = {
      type: 'move',
      sx: e.clientX,
      sy: e.clientY,
      baseline: after.pieces,
      sketchBaseline: [],
      moved: false,
    };
  }, []);

  /** The same for a worked-out ჩამკეტი fix: its column of real ones, dragged. */
  const onLatchPointerDown = useCallback((e: ReactPointerEvent, spot: LatchSpot) => {
    if (e.button !== 0 || spaceRef.current) return;
    const s = useEditorStore.getState();
    if (s.tool !== 'select') return;
    e.stopPropagation();
    const before = s.pieces.length;
    const add = e.ctrlKey || e.metaKey || e.shiftKey;
    s.takeLatch(spot, add);
    const after = useEditorStore.getState();
    if (add || after.pieces.length === before) return; // a catalog without one has none to place
    interaction.current = {
      type: 'move',
      sx: e.clientX,
      sy: e.clientY,
      baseline: after.pieces,
      sketchBaseline: [],
      moved: false,
    };
  }, []);

  /** The same for a worked-out ქანჩი + დისკო: one up every rod at its end. */
  const onNutPointerDown = useCallback((e: ReactPointerEvent, end: RodEnd) => {
    if (e.button !== 0 || spaceRef.current) return;
    const s = useEditorStore.getState();
    if (s.tool !== 'select') return;
    e.stopPropagation();
    const before = s.pieces.length;
    const add = e.ctrlKey || e.metaKey || e.shiftKey;
    s.takeNut(end, add);
    const after = useEditorStore.getState();
    if (add || after.pieces.length === before) return;
    interaction.current = {
      type: 'move',
      sx: e.clientX,
      sy: e.clientY,
      baseline: after.pieces,
      sketchBaseline: [],
      moved: false,
    };
  }, []);

  /** Pointer position in plan world cm. */
  const worldAt = useCallback((clientX: number, clientY: number) => {
    const el = stageRef.current;
    if (!el) return null;
    const s = useEditorStore.getState();
    const r = el.getBoundingClientRect();
    return {
      x: (clientX - r.left - s.panX) / s.zoom,
      y: (clientY - r.top - s.panY) / s.zoom,
    };
  }, []);

  /**
   * Where the next vertex would go: square to the last one, then on the grid.
   *
   * That order matters. Snapping first and squaring after can move the point
   * off the grid again, because squaring replaces one coordinate with the
   * previous vertex's — which is only on the grid if that one was.
   */
  const penTarget = useCallback(
    (clientX: number, clientY: number, free = false) => {
      const at = worldAt(clientX, clientY);
      if (!at) return null;
      const s = useEditorStore.getState();
      /**
       * A vertex lands on a corner of the grid, and the grid is fives.
       *
       * The floor holds with snapping off as well — see `drawStep`. Without it
       * the pointer's own position, a screen pixel divided by the zoom, became
       * the wall length, and a leg drawn as 180 was stored as 180.2. Nobody
       * dimensions a wall to a fifth of a millimetre.
       */
      const step = drawStep(s.snap, s.snapStep);
      const round = (v: number) => Math.round(v / step) * step;

      /**
       * Meeting the layout beats everything else.
       *
       * Ahead of the grid and ahead of the right-angle lock, both on purpose: a
       * run drawn to join another one is trying to JOIN it, and a wall that
       * lands two centimetres off is not a wall that meets. Landing on a round
       * number matters less than landing on the thing you aimed at.
       */
      if (s.showSketch) {
        // The run being drawn counts as much as the ones already finished —
        // more, in fact: its own first point is what a loop has to come back
        // to, and landing near it is not the same as landing on it.
        const targets = s.penPoints.length
          ? [...s.sketch, { id: 'draft', points: s.penPoints }]
          : s.sketch;
        const onto = snapToSketch(targets, at, 10 / s.zoom, step);
        if (onto) return onto.point;
      }

      // ...and the corners of the formwork, exactly: a line drawn to measure a
      // wall for the PDF starts and ends on a panel's or a corner profile's
      // corner, which is rarely on the 5 cm grid (the user, 2026-11-19).
      const byId = new Map(s.materials.map((m) => [m.id, m]));
      const corners = formworkCorners(s.pieces, byId);
      const corner = free ? null : nearestCorner(corners, at, 12 / s.zoom);
      if (corner) return { ...corner };

      const last = s.penPoints[s.penPoints.length - 1];
      if (!last) return { x: round(at.x), y: round(at.y) };

      /**
       * A leg that does not have to lie on an axis.
       *
       * Both ends still land on whole centimetres, so the run is dimensioned
       * even though its length is now a diagonal and rarely a round number.
       * Nothing downstream can build it — the generator says so rather than
       * guessing — but a layout has to be able to describe the wall that is
       * actually there before anyone can decide what to do about it.
       */
      if (free || !s.orthoLock) return { x: round(at.x), y: round(at.y) };

      /**
       * Round the LENGTH of the leg, not the coordinate it ends at.
       *
       * The same thing while the run starts on the grid, and the only one of
       * the two that keeps a dimension round once it does not: rounding the
       * coordinate measures the leg from wherever the previous vertex happened
       * to land, so an off-grid start made every leg after it off-grid too. The
       * shared coordinate is carried across untouched, so the leg stays exactly
       * square rather than nearly.
       */
      const squared = orthogonal(last, at);
      const across = squared.y === last.y;
      // Level with a corner on the way: the leg stops exactly beside it, the
      // way the measure tool does, instead of a few cm short or past.
      const along = across ? squared.x : squared.y;
      const reachCm = 8 / s.zoom;
      let level: number | null = null;
      for (const c of corners) {
        const v = across ? c.x : c.y;
        if (Math.abs(v - along) <= reachCm && (level === null || Math.abs(v - along) < Math.abs(level - along))) level = v;
      }
      if (level !== null) return across ? { x: level, y: last.y } : { x: last.x, y: level };
      const length = round(across ? squared.x - last.x : squared.y - last.y);
      return across
        ? { x: last.x + length, y: last.y }
        : { x: last.x, y: last.y + length };
    },
    [worldAt],
  );

  /**
   * What the measure tool would do with a click here.
   *
   * Before the first click: held off the nearest edge. After it: the matching
   * point at the far end of that same edge is offered, and taken if the pointer
   * is near it - see `lib/measure.ts` for the order the snaps are tried in.
   */
  const measureTarget = useCallback(
    (clientX: number, clientY: number, shift: boolean, free: boolean): MeasurePreview | null => {
      const at = worldAt(clientX, clientY);
      if (!at) return null;
      const s = useEditorStore.getState();
      const step = drawStep(s.snap, s.snapStep);
      const edges = edgesRef.current;
      const first = s.measureFirst;
      // Alt holds the helper off for this one move, without touching the setting.
      const helper = s.measureStyle.helper && !free;

      if (!first) {
        const r = firstPoint(at, { edges, measures: s.measures, zoom: s.zoom, step, helper });
        return {
          point: r.point,
          helper: r.helper,
          suggestion: null,
          onSuggestion: false,
          via: r.via,
          closeness: 0,
        };
      }
      const edge = first.edgeKey ? edges.find((k) => k.key === first.edgeKey) : undefined;
      // Offered off the whole straight run the edge belongs to - the end of the
      // wall, not of its first panel. Off a measured line too, when the first
      // point is held some way off it: the suggestion is then a parallel copy.
      // Standing ON a measured line, its far end would only measure it again.
      const suggestion =
        helper && edge && (!edge.key.startsWith('ms:') || Math.abs(first.offsetCm) > 0.01)
          ? suggestEnd(collinearRun(edge, edges), first)
          : null;
      const r = secondPoint(at, {
        first: first.point,
        firstEdge: edge ?? null,
        suggestion,
        edges,
        measures: s.measures,
        zoom: s.zoom,
        step,
        shift,
        helper,
      });
      return {
        point: r.point,
        helper: r.helper,
        suggestion,
        onSuggestion: r.via === 'suggestion',
        via: r.via,
        closeness: suggestionCloseness(at, suggestion, s.zoom),
      };
    },
    [worldAt],
  );

  const onStagePointerDown = useCallback((e: ReactPointerEvent) => {
    const s = useEditorStore.getState();

    // ── the measure tool owns the surface while it is out, like the pen ──
    if (s.tool === 'measure' && !spaceRef.current && (e.button === 0 || e.button === 2)) {
      e.preventDefault();
      if (e.button === 2) {
        s.measureCancel();
        return;
      }
      const target = measureTarget(e.clientX, e.clientY, e.shiftKey, overrideHeld(e));
      if (!target) return;
      if (!s.measureFirst) {
        // The anchor carries the edge it was held off, which is what lets the
        // second click be offered the matching end.
        s.measureStart(target.helper ?? freeAnchor(target.point));
      } else {
        s.measureFinish(target.point);
      }
      setMeasurePreview(measureTarget(e.clientX, e.clientY, e.shiftKey, overrideHeld(e)));
      return;
    }

    // ── the წერტილები tool: a dot on a line, or the stretch between two out ──
    if (s.tool === 'dots' && e.button === 0 && !spaceRef.current) {
      e.preventDefault();
      const world = worldAt(e.clientX, e.clientY);
      const over = world && !isElevation(s.surfaceView) ? segmentAt(s.sketch, world, 7 / s.zoom) : null;
      if (!world || !over) {
        s.selectSketch(null);
        return;
      }
      // On a dot already there: pick it, so Delete takes it out again.
      if (over.vertex !== undefined) {
        s.selectSketchPart({ pathId: over.pathId, kind: 'vertex', index: over.vertex });
        return;
      }
      if (s.dotCut) {
        s.cutSketchLeg(over.pathId, over.index);
        setDotAt(null);
        return;
      }
      const at = dotTarget(s.sketch, over, world, drawStep(s.snap, s.snapStep));
      if (at) s.insertSketchVertex(over.pathId, over.index, at, false);
      setDotAt(null);
      return;
    }

    // ── კუთხეები open: a click on a corner's tint turns it green or red ──
    // (the user, 2026-12-21). Only on the tint itself; anywhere else the
    // surface does what it always does.
    if (
      s.inspectorOpen &&
      s.inspectorTab === 'corners' &&
      s.tool === 'select' &&
      e.button === 0 &&
      !spaceRef.current &&
      !isElevation(s.surfaceView)
    ) {
      const world = worldAt(e.clientX, e.clientY);
      const mark = world ? cornerMarkAt(cornerMarks(s.sketch, s.cornerColors), world, tintSize(1.5 / s.zoom)) : null;
      // A piece standing there (the profile once it is in) is picked as usual.
      const byId = new Map(s.materials.map((m) => [m.id, m]));
      const onPiece =
        !!world &&
        s.pieces.some((p) => {
          const m = byId.get(p.materialId);
          if (!m) return false;
          const r = pieceBounds(p, m);
          return world.x >= r.x && world.x <= r.x + r.w && world.y >= r.y && world.y <= r.y + r.h;
        });
      if (mark && !onPiece) {
        e.preventDefault();
        s.turnCorner(mark.key, !mark.green);
        return;
      }
    }

    // ── the pen owns the surface while it is active ──
    if (s.tool === 'pen' && e.button === 0 && !spaceRef.current) {
      e.preventDefault();

      // Nothing drawn yet and the pointer is on a line: put a junction there.
      // Mid-run the click has to mean "next vertex", or a run could not be
      // drawn across one already on the drawing.
      if (!s.penPoints.length) {
        const world = worldAt(e.clientX, e.clientY);
        const over = world && s.showSketch ? segmentAt(s.sketch, world, 7 / s.zoom) : null;
        // On a junction, the run simply starts there — `penTarget` has already
        // snapped the point onto it exactly, so the two are joined and not
        // merely touching.
        if (world && over && over.vertex === undefined) {
          const path = s.sketch.find((k) => k.id === over.pathId);
          const leg = path && segments(path)[over.index];
          if (leg) {
            s.insertSketchVertex(over.pathId, over.index, closestOnLeg(leg[0], leg[1], world));
            setAddAt(null);
            return;
          }
        }
      }

      const at = penTarget(e.clientX, e.clientY, overrideHeld(e));
      if (!at) return;
      // Landing back on the first vertex closes the loop, which is how a room
      // outline gets drawn without a separate command for it.
      const first = s.penPoints[0];
      const closes =
        s.penPoints.length > 2 &&
        first &&
        Math.hypot(at.x - first.x, at.y - first.y) * s.zoom < 10;
      if (closes) s.penFinish(true);
      else s.penAddPoint(at.x, at.y);
      return;
    }

    if (spaceRef.current || e.button === 1) {
      e.preventDefault();
      interaction.current = { type: 'pan', sx: e.clientX, sy: e.clientY, px: s.panX, py: s.panY };
      setPanning(true);
      return;
    }
    if (e.button !== 0) return;

    // A drawn line has no area, so it is picked by proximity rather than by
    // being hit. Tolerance is a screen distance turned back into world cm, so
    // it feels the same at every zoom.
    const world = worldAt(e.clientX, e.clientY);

    // A measured line is picked the same way, and ahead of the layout: it is
    // usually drawn just off a wall, well inside the reach of that wall's line.
    if (world && !isElevation(s.surfaceView) && s.measures.length) {
      const hit = measureAt(s.measures, world, 7 / s.zoom);
      if (hit) {
        s.selectMeasure(hit);
        return;
      }
    }

    // Hidden means gone: a line nobody can see must not take the click that
    // was meant for the panel sitting on top of it.
    if (world && s.showSketch && !isElevation(s.surfaceView)) {
      const grab = segmentAt(s.sketch, world, 7 / s.zoom);
      const path = grab && s.sketch.find((k) => k.id === grab.pathId);
      if (grab && path) {
        /**
         * Picking lines rather than grabbing one: Shift + click takes the line
         * and every line joined to it, Ctrl (Cmd) + click adds or takes off
         * just this one, and both together add the joined lines to what is
         * already picked. Nothing is dragged - the press was for choosing.
         */
        const mod = e.ctrlKey || e.metaKey;
        if (e.shiftKey && !mod && grab.vertex === undefined) {
          // Shift + click on a side: that side alone, corner to corner, and
          // the recommendation for it (the user, 2026-12-12). The whole built
          // wall is Shift + Ctrl + click, or Shift + click on a panel.
          s.selectSketch(path.id);
          s.setSelection([]);
          s.selectSketchPart({ pathId: path.id, kind: 'leg', index: grab.index });
          s.setSelectedSpan(legSpan(path.id, world, s.sketch));
          s.setInspectorOpen(true);
          s.setInspectorTab('recommend');
          return;
        }
        if (e.shiftKey || mod) {
          if (e.shiftKey) {
            // The joined lines and everything standing on them: the built wall,
            // panels and all, is what Shift + click picks up.
            const lines = connectedLines(s.sketch, path.id);
            s.selectSketchMany(lines, mod);
            const onThem = piecesOnLines(
              s.sketch.filter((k) => lines.includes(k.id)),
              s.pieces,
              s.materials,
            );
            s.setSelection(mod ? [...new Set([...s.selectedIds, ...onThem])] : onThem);
          } else {
            s.selectSketch(path.id, true);
            s.setSelection([]);
          }
          s.selectSketchPart(null);
          return;
        }
        /**
         * Whether this drag moves the whole layout or one part of it.
         *
         * Grabbing a run that is already part of a bigger selection moves all
         * of them — that is what selecting several was for. Alt does the same
         * for a single run, so a wall can be slid without first selecting it in
         * some other way.
         */
        const alsoPieces = s.selectedIds.length > 0 && s.selectedSketchIds.includes(path.id);
        const many =
          (s.selectedSketchIds.length > 1 || alsoPieces) && s.selectedSketchIds.includes(path.id);
        const whole = many || e.altKey;
        if (!many) {
          s.selectSketch(path.id);
          s.selectSketchPart(
            whole
              ? null
              : {
                  pathId: path.id,
                  kind: grab.vertex !== undefined ? 'vertex' : 'leg',
                  index: grab.vertex ?? grab.index,
                },
          );
          // A click on an empty stretch of a line that has pieces on it picks
          // that stretch, corner to corner - see `spanAt`.
          s.setSelectedSpan(
            !whole && grab.vertex === undefined ? spanAt(path.id, world, s.sketch, s.pieces, s.materials) : null,
          );
        }
        // Selecting and grabbing are the same press: a layout is adjusted by
        // pushing a wall, and asking for a click first would only be ceremony.
        interaction.current = {
          type: 'sketch',
          sx: e.clientX,
          sy: e.clientY,
          hit: grab,
          baseline: path,
          baselines: many
            ? s.sketch.filter((k) => s.selectedSketchIds.includes(k.id))
            : whole
              ? [path]
              : null,
          pieceBaseline: alsoPieces ? s.pieces : null,
          narrow: many && !e.altKey ? { world } : null,
          moved: false,
        };
        return;
      }
    }

    // Empty-surface press: clear the selection and start a rubber band.
    const rect = stageRef.current?.getBoundingClientRect();
    if (!rect) return;
    if (!e.shiftKey) {
      s.setSelection([]);
      s.selectSketch(null);
    }
    interaction.current = {
      type: 'marquee',
      sx: e.clientX - rect.left,
      sy: e.clientY - rect.top,
    };
  }, [penTarget, measureTarget, worldAt]);

  /**
   * Where a dragged material would land, in surface cm plus the world position
   * that surface point means.
   *
   * One function serves both the live preview and the actual drop, so the ghost
   * can never disagree with the placed piece. The piece is centred on the
   * cursor using its size *in the current view* — using `m.h` in plan put a
   * 300 cm panel 150 cm away from the pointer, and using the plan depth in an
   * elevation would do the same thing vertically.
   */
  const dropPosition = useCallback((material: Material, clientX: number, clientY: number) => {
    const el = stageRef.current;
    if (!el) return null;
    const s = useEditorStore.getState();
    const r = el.getBoundingClientRect();
    const view = s.surfaceView;

    // Size on the surface: a probe piece at the origin, projected.
    const probe: Piece = { id: '', materialId: material.id, x: 0, y: 0, rot: 0, z: 0 };
    const box = projectPiece(probe, material, view);
    const pw = box.w;
    const ph = box.h;

    /**
     * A კონექტორი goes ON a joint, between two pieces, not beside them: it
     * snaps to the nearest one in reach, and only lands loose where there is
     * none. Plan only - a joint is a place in plan.
     */
    /**
     * A შტირი goes through a pair of joints facing each other across a wall,
     * turned to run across it - see `findRods`. Where there is none in reach
     * it lands loose, the way any other piece does.
     */
    // A დგარი goes on the outside of a panel face, square to it, head on the
    // face - on whichever side of the panel it was let go.
    if (view === 'plan' && isPost(material)) {
      const at = { x: (clientX - r.left - s.panX) / s.zoom, y: (clientY - r.top - s.panY) / s.zoom };
      const lookup = new Map(s.materials.map((mm) => [mm.id, mm]));
      const spot = snapPost(at, material, s.pieces, lookup, Math.max(40, 60 / s.zoom), s.snapStep);
      if (spot) {
        return { u: spot.x, v: spot.y, w: pw, h: ph, world: { x: spot.x, y: spot.y, z: 0 }, rot: spot.rot, guideX: null, guideY: null };
      }
    }

    // A პანელის ბეტონზე სამაგრი the same way, on the face it is let go by.
    if (view === 'plan' && isPanelHolder(material)) {
      const at = { x: (clientX - r.left - s.panX) / s.zoom, y: (clientY - r.top - s.panY) / s.zoom };
      const lookup = new Map(s.materials.map((mm) => [mm.id, mm]));
      const spot = snapPost(at, material, s.pieces, lookup, holderReach(s.zoom), s.snap ? s.snapStep : 0);
      if (spot) {
        return { u: spot.x, v: spot.y, w: pw, h: ph, world: { x: spot.x, y: spot.y, z: 0 }, rot: spot.rot, guideX: null, guideY: null };
      }
    }

    // A ნიანგი or ბაყაყი onto the nearest place the rule names for it.
    const clampKind = isCrocodile(material) ? 'crocodiles' : isFrog(material) ? 'frogs' : null;
    if (view === 'plan' && clampKind) {
      const at = { x: (clientX - r.left - s.panX) / s.zoom, y: (clientY - r.top - s.panY) / s.zoom };
      const lookup = new Map(s.materials.map((mm) => [mm.id, mm]));
      const spot = snapClamp(at, material, s.pieces, lookup, clampKind, holderReach(s.zoom), s.sketch);
      if (spot) {
        const u = spot.x - pw / 2;
        const v = spot.y - ph / 2;
        return { u, v, w: pw, h: ph, world: { x: u, y: v, z: spot.z }, rot: spot.rot, guideX: null, guideY: null };
      }
    }

    if (view === 'plan' && isRod(material)) {
      const at = { x: (clientX - r.left - s.panX) / s.zoom, y: (clientY - r.top - s.panY) / s.zoom };
      const lookup = new Map(s.materials.map((mm) => [mm.id, mm]));
      const spot = snapRod(at, s.pieces, lookup, CONNECTOR_SNAP_PX / s.zoom);
      if (spot) {
        const p = rodPieceAt(material, spot, '');
        return { u: p.x, v: p.y, w: pw, h: ph, world: { x: p.x, y: p.y, z: p.z ?? 0 }, rot: p.rot, guideX: null, guideY: null };
      }
    }

    // A ჩამკეტი fix finds the panel joint it belongs on, facing out of the face.
    if (view === 'plan' && isLatch(material)) {
      const at = { x: (clientX - r.left - s.panX) / s.zoom, y: (clientY - r.top - s.panY) / s.zoom };
      const lookup = new Map(s.materials.map((mm) => [mm.id, mm]));
      const spot = snapLatch(at, s.pieces, lookup, CONNECTOR_SNAP_PX / s.zoom);
      if (spot) {
        const u = spot.x - pw / 2;
        const v = spot.y - ph / 2;
        return { u, v, w: pw, h: ph, world: { x: u, y: v, z: 0 }, rot: spot.rot, guideX: null, guideY: null };
      }
    }

    // A nut finds the rod end it belongs on, facing out.
    if (view === 'plan' && isFitting(material)) {
      const at = { x: (clientX - r.left - s.panX) / s.zoom, y: (clientY - r.top - s.panY) / s.zoom };
      const lookup = new Map(s.materials.map((mm) => [mm.id, mm]));
      const end = snapNut(at, s.pieces, lookup, CONNECTOR_SNAP_PX / s.zoom);
      if (end) {
        const c = fittingCentre(end, material);
        const u = c.x - pw / 2;
        const v = c.y - ph / 2;
        return { u, v, w: pw, h: ph, world: { x: u, y: v, z: 0 }, rot: end.rot, guideX: null, guideY: null };
      }
    }

    if (view === 'plan' && isConnector(material)) {
      const at = { x: (clientX - r.left - s.panX) / s.zoom, y: (clientY - r.top - s.panY) / s.zoom };
      const lookup = new Map(s.materials.map((mm) => [mm.id, mm]));
      const hit = snapConnector(at, s.pieces, lookup, CONNECTOR_SNAP_PX / s.zoom);
      const cx = hit ? hit.x : snapValue(at.x, s.snapStep, s.snap);
      const cy = hit ? hit.y : snapValue(at.y, s.snapStep, s.snap);
      const u = cx - pw / 2;
      const v = cy - ph / 2;
      return { u, v, w: pw, h: ph, world: { x: u, y: v, z: hit?.z ?? 0 }, guideX: null, guideY: null };
    }

    let u = snapValue((clientX - r.left - s.panX) / s.zoom - pw / 2, s.snapStep, s.snap);
    let v = snapValue((clientY - r.top - s.panY) / s.zoom - ph / 2, s.snapStep, s.snap);
    let guideX: number | null = null;
    let guideY: number | null = null;

    // Butt the new piece against whatever is already there, same as dragging.
    if (s.edgeSnap) {
      const lookup = new Map(s.materials.map((mm) => [mm.id, mm]));
      const targets = s.pieces
        .map((p) => {
          const mm = lookup.get(p.materialId);
          return mm ? projectPiece(p, mm, view) : null;
        })
        .filter((b): b is NonNullable<typeof b> => b !== null);
      // ...and against the drawn lines, as a drag does (moveSelectionBy): a
      // panel let go beside its line used to stay where it fell, and only
      // snapped onto it once dragged again.
      const lines = view === 'plan' && s.showSketch ? sketchSnapTargets(s.sketch) : [];
      const snap = computeEdgeSnap({ x: u, y: v, w: pw, h: ph }, [...targets, ...lines], 12 / s.zoom);
      u += snap.dx;
      v += snap.dy;
      guideX = snap.guideX;
      guideY = snap.guideY;
    }

    if (view === 'plan') {
      return { u, v, w: pw, h: ph, world: { x: u, y: v, z: 0 }, guideX, guideY };
    }

    /**
     * An elevation says nothing about the axis it looks along, so that one has
     * to be chosen. The middle of what is already placed is the least
     * surprising answer: the piece lands inside the assembly being worked on
     * rather than at the origin, which on a drawing laid out away from 0,0
     * would drop it somewhere off in the distance.
     */
    const hidden = hiddenAxisDefault(s.pieces, s.materials, view);
    // projectPiece puts the TOP edge at -(z + height), so invert that.
    const z = Math.max(0, -v - material.h);
    return view === 'front'
      ? { u, v, w: pw, h: ph, world: { x: u, y: hidden, z }, guideX, guideY }
      : { u, v, w: pw, h: ph, world: { x: hidden, y: u, z }, guideX, guideY };
  }, []);

  const onDragOver = useCallback(
    (e: ReactDragEvent) => {
      e.preventDefault();
      e.dataTransfer.dropEffect = 'copy';
      const s = useEditorStore.getState();
      const material = s.materials.find((m) => m.id === s.draggingMaterialId);
      if (!material) return;
      const at = dropPosition(material, e.clientX, e.clientY);
      if (at) setGhost({ material, x: at.u, y: at.v, w: at.w, h: at.h, rot: 'rot' in at ? at.rot : 0 });
    },
    [dropPosition],
  );

  const onDrop = useCallback(
    (e: ReactDragEvent) => {
      e.preventDefault();
      setGhost(null);
      const s = useEditorStore.getState();
      // dataTransfer is authoritative; the store value is the dragover fallback.
      const materialId = e.dataTransfer.getData('text/plain') || s.draggingMaterialId;
      const material = s.materials.find((m) => m.id === materialId);
      if (!material) return;
      // A ჩამკეტი fix let go near a panel joint goes on it, every one the joint takes.
      if (s.surfaceView === 'plan' && isLatch(material)) {
        const r = stageRef.current?.getBoundingClientRect();
        const spot =
          r &&
          snapLatch(
            { x: (e.clientX - r.left - s.panX) / s.zoom, y: (e.clientY - r.top - s.panY) / s.zoom },
            s.pieces,
            new Map(s.materials.map((mm) => [mm.id, mm])),
            CONNECTOR_SNAP_PX / s.zoom,
          );
        if (spot) {
          s.placeLatchStack(material.id, spot);
          s.setDraggingMaterial(null);
          return;
        }
      }
      // A nut let go near a rod end goes on it, one for every rod up it.
      if (s.surfaceView === 'plan' && isFitting(material)) {
        const r = stageRef.current?.getBoundingClientRect();
        const end =
          r &&
          snapNut(
            { x: (e.clientX - r.left - s.panX) / s.zoom, y: (e.clientY - r.top - s.panY) / s.zoom },
            s.pieces,
            new Map(s.materials.map((mm) => [mm.id, mm])),
            CONNECTOR_SNAP_PX / s.zoom,
          );
        if (end) {
          s.placeNutStack(material.id, end);
          s.setDraggingMaterial(null);
          return;
        }
      }
      // A rod let go on a rod spot is the whole stack that spot takes.
      if (s.surfaceView === 'plan' && isRod(material)) {
        const r = stageRef.current?.getBoundingClientRect();
        const spot =
          r &&
          snapRod(
            { x: (e.clientX - r.left - s.panX) / s.zoom, y: (e.clientY - r.top - s.panY) / s.zoom },
            s.pieces,
            new Map(s.materials.map((mm) => [mm.id, mm])),
            CONNECTOR_SNAP_PX / s.zoom,
          );
        if (spot) {
          s.placeRodStack(material.id, spot);
          s.setDraggingMaterial(null);
          return;
        }
      }
      const at = dropPosition(material, e.clientX, e.clientY);
      if (at) s.addPiece(material.id, at.world.x, at.world.y, at.world.z, 'rot' in at ? at.rot : 0);
      s.setDraggingMaterial(null);
    },
    [dropPosition],
  );

  const cursor = panning
    ? 'grabbing'
    : spaceDown
      ? 'grab'
      : tool !== 'select'
        ? 'crosshair'
        : 'default';

  return (
    <main
      ref={stageRef}
      className={`stage${tool !== 'select' ? ' drawing' : ''}`}
      style={{ cursor }}
      onPointerDown={onStagePointerDown}
      // Right-click lets go of a half-placed measured line; the browser's own
      // menu would open over the drawing instead.
      onContextMenu={(e) => {
        if (tool === 'measure') e.preventDefault();
      }}
      onPointerMove={(e) => {
        if (interaction.current) return;
        const s = useEditorStore.getState();
        const live = s.showSketch && !isElevation(s.surfaceView);
        const world = live ? worldAt(e.clientX, e.clientY) : null;
        const over = world ? segmentAt(s.sketch, world, 7 / s.zoom) : null;
        setSketchHover(over);

        // On a leg with the pen out, show the junction that a click would add,
        // sitting on the line rather than under the cursor — it is going ON the
        // wall, and it should look like it before it is committed.
        if (tool === 'pen' && world && over && over.vertex === undefined) {
          const path = s.sketch.find((k) => k.id === over.pathId);
          const leg = path && segments(path)[over.index];
          setAddAt(leg ? closestOnLeg(leg[0], leg[1], world) : null);
        } else {
          setAddAt(null);
        }
        // The წერტილები tool shows the dot a click would put down, on the 5 cm
        // step along the line, with the length either side of it.
        setDotAt(
          tool === 'dots' && !s.dotCut && world && over && over.vertex === undefined
            ? dotTarget(s.sketch, over, world, drawStep(s.snap, s.snapStep))
            : null,
        );

        const plan = !isElevation(s.surfaceView);
        const pointer = plan ? worldAt(e.clientX, e.clientY) : null;
        setMeasureHoverId(
          tool === 'select' && pointer && s.measures.length
            ? measureAt(s.measures, pointer, 7 / s.zoom)
            : null,
        );
        setHoverPieceId(pointer ? pieceAt(s.pieces, byId, pointer) : null);
        if (tool === 'measure') {
          setMeasurePreview(
            plan ? measureTarget(e.clientX, e.clientY, e.shiftKey, overrideHeld(e)) : null,
          );
          return;
        }

        if (tool !== 'pen') return;
        setPenHover(penTarget(e.clientX, e.clientY, overrideHeld(e)));
      }}
      onPointerLeave={() => {
        setPenHover(null);
        setSketchHover(null);
        setAddAt(null);
        setDotAt(null);
        setMeasurePreview(null);
        setMeasureHoverId(null);
        setHoverPieceId(null);
      }}
      onDoubleClick={(e) => {
        // A double click on a saved check line (გაზომვა), on an end above all:
        // that end comes loose and is placed again with the tool's snaps -
        // longer, shorter, another angle (the user, 2026-11-16).
        if (tool === 'select' || tool === 'measure') {
          const s = useEditorStore.getState();
          const world = worldAt(e.clientX, e.clientY);
          if (world && !isElevation(s.surfaceView) && s.measures.length) {
            const reachCm = 9 / s.zoom;
            const nearEnd = s.measures.find(
              (m) =>
                Math.hypot(world.x - m.a.x, world.y - m.a.y) <= reachCm ||
                Math.hypot(world.x - m.b.x, world.y - m.b.y) <= reachCm,
            );
            // With the measure tool out only an end will do - the line itself
            // is where new lines start from.
            const id = nearEnd?.id ?? (tool === 'select' ? measureAt(s.measures, world, 7 / s.zoom) : null);
            if (id) {
              e.preventDefault();
              // The first click of the pair started a new line there: not wanted.
              if (s.measureFirst && !s.measureReopened) s.measureCancel();
              s.reopenMeasure(id, world);
              setMeasurePreview(measureTarget(e.clientX, e.clientY, e.shiftKey, overrideHeld(e)));
              return;
            }
          }
        }
        // A click picks one stretch of a line, dot to dot; a double click
        // picks the whole line - every line joined to it as well (the user,
        // 2026-12-21). It used to open the leg's length field; that field is
        // still in the recommendation tab, picked by the single click.
        if (tool === 'select') {
          const s = useEditorStore.getState();
          const part = s.selectedSketchPart;
          if (part?.kind !== 'leg' || e.shiftKey || e.ctrlKey || e.metaKey) return;
          e.preventDefault();
          s.selectSketchMany(connectedLines(s.sketch, part.pathId));
          s.setSelectedSpan(null);
          return;
        }
        // Finishing an open run, the way every polyline tool ends one.
        if (tool !== 'pen') return;
        e.preventDefault();
        useEditorStore.getState().penFinish();
      }}
      onDragOver={onDragOver}
      onDragLeave={(e) => {
        // Only clear when the pointer actually leaves the stage, not when it
        // crosses onto a child piece.
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setGhost(null);
      }}
      onDrop={onDrop}
    >
      <Rulers />

      {/* The squares, in screen pixels under the world layer - GridLayer.tsx. */}
      <GridLayer elevation={elevation} />

      {/* World layer: 1 cm = 1 px, then translate+scale. --z lets CSS keep
          selection outlines exactly 1–2 screen px at any zoom. */}
      <div
        className="world"
        style={
          {
            transform: `translate(${panX}px, ${panY}px) scale(${zoom})`,
            '--z': zoom,
          } as CSSProperties
        }
      >

        {/* Ground level. In an elevation this is the slab everything stands on,
            and the one line that makes a height readable at a glance. */}
        {elevation && <div className="ground-line" style={{ width: WORLD_W }} />}

        {/* The architect's PDF, faint, to draw on top of. Plan only: it is a
            plan view of a building, and under an elevation it would mean
            nothing. Above the grid so the ruling does not show through it,
            below everything that is actually the drawing. */}
        {!elevation && <UnderlayLayer />}

        {/* The drawn layout, under everything: the formwork is set out to it. */}
        {!elevation && showSketch && (
          <SketchLayer
            worldW={WORLD_W}
            worldH={WORLD_H}
            top={0}
            preview={tool === 'pen' ? penHover : null}
          hover={sketchHover}
          addAt={addAt ?? dotAt}
          />
        )}

        {/* Live drop preview: exactly where the piece will land, snapping included. */}
        {ghost &&
          (elevation ? (
            <div
              className="drop-ghost"
              style={{ left: ghost.x, top: ghost.y, width: ghost.w, height: ghost.h }}
            />
          ) : (
            (() => {
              // Drawn the way the piece will be, so the preview is as exact as
              // the drop.
              const probe = { id: '', materialId: ghost.material.id, x: ghost.x, y: ghost.y, rot: ghost.rot ?? 0, z: 0 };
              const box = placedBox(probe, ghost.material);
              const connector = isConnector(ghost.material);
              return (
                <div
                  className={`drop-ghost${connector ? ' connector' : ''}`}
                  style={{ left: box.x, top: box.y, width: box.w, height: box.h }}
                >
                  {connector ? (
                    <ConnectorPieceSvg piece={probe} material={ghost.material} box={box} zoom={zoom} />
                  ) : (
                    <PlacedShapeSvg piece={probe} material={ghost.material} box={box} strokeWidth={1 / zoom} />
                  )}
                </div>
              );
            })()
          ))}
        {pieces.map((piece) => {
          const material = byId.get(piece.materialId);
          if (!material) return null;
          // A ჭანჭიკი kind switched off in its menu is hidden placed or not -
          // the menu's switch is about seeing the kind, not where it came from.
          const kind = boltKindOf(material);
          // A piece hidden on its own (a template's unseen part) - not drawn,
          // still counted (Piece.hidden).
          // While a template is being edited its unseen parts show faintly, so
          // they can be found, moved and shown again from the inspector.
          if (piece.hidden && !templateEditing) return null;
          if (!piece.hidden && (kind ? !boltsShown[kind] : !isMaterialShown(objectVisibility, material))) return null;
          const view = elevation ? (
            <ElevationPieceView
              key={piece.id}
              piece={piece}
              material={material}
              selected={selected.has(piece.id)}
              view={surfaceView}
              rank={ranks.get(piece.id) ?? 0}
              onPointerDown={onPiecePointerDown}
            />
          ) : (
            <PieceView
              key={piece.id}
              piece={piece}
              material={material}
              selected={selected.has(piece.id)}
              overlapping={overlapping.has(piece.id)}
              zoom={zoom}
              atCorner={atCorners.has(piece.id)}
              onPointerDown={onPiecePointerDown}
            />
          );
          return piece.hidden ? (
            <div key={piece.id} className="piece-unseen">
              {view}
            </div>
          ) : (
            view
          );
        })}

        {/* A recommendation being looked at, faint and untouchable: it is not
            on the drawing until it is applied. */}
        {!elevation &&
          recommendPreview?.map((piece) => {
            const material = byId.get(piece.materialId);
            if (!material) return null;
            const box = placedBox(piece, material);
            return (
              <div
                key={`preview-${piece.id}`}
                className="piece preview-piece"
                style={{ left: box.x, top: box.y, width: box.w, height: box.h }}
              >
                <PlacedShapeSvg piece={piece} material={material} box={box} strokeWidth={1 / zoom} />
              </div>
            );
          })}

        {/* Measured lines over the work, not under it: a check dimension is
            read across the panels it measures. */}
        {!elevation && (
          <MeasureLayer
            worldW={WORLD_W}
            worldH={WORLD_H}
            preview={tool === 'measure' ? measurePreview : null}
            hoverMeasureId={measureHoverId}
            edges={refEdges}
          />
        )}
      </div>

      {/* Lengths are measured off the plan footprint, so they would sit in the
          wrong place over an elevation. */}
      {!elevation && (
        <DimensionLayer
          hoverLeg={sketchHover && sketchHover.vertex === undefined ? sketchHover : null}
          hoverMeasureId={measureHoverId}
          hoverPieceId={hoverPieceId}
        />
      )}

      {/* კონექტორები on the plan: a joint is a place in plan, not on a face. */}
      {/* Where pieces touch (green) or stop just short (red) - see contacts.ts. */}
      {!elevation && <ContactLayer />}
      {/* The worked-out ვოლერები, behind panels nothing faces - see walers.ts. */}
      {!elevation && showBolts && <WalerLayer />}
      {!elevation && showBolts && <CornerConnectorLayer />}
      {!elevation && showBolts && <BoltLayer onGrab={onBoltPointerDown} onGrabRod={onRodPointerDown} onGrabLatch={onLatchPointerDown} onGrabNut={onNutPointerDown} />}

      {/* Open gaps, in screen space so the strokes stay one pixel and the text
          stays readable at any zoom. Amber, because an unclosed gap is
          provisional — the drawing is not finished while it is there. */}
      {everyGap.map((g, i) => (
        <GapMark
          key={`all-${i}`}
          gap={g}
          zoom={zoom}
          panX={panX}
          panY={panY}
          detailed={false}
        />
      ))}
      {gap && <GapMark gap={gap} zoom={zoom} panX={panX} panY={panY} />}

      {/* Alignment guides from edge snapping, drawn in screen space. */}
      {guideX !== null && (
        <div className="guide guide-v" style={{ left: guideX * zoom + panX }} />
      )}
      {guideY !== null && (
        <div className="guide guide-h" style={{ top: guideY * zoom + panY }} />
      )}

      {marquee && (
        <div
          className="marquee"
          style={{ left: marquee.x, top: marquee.y, width: marquee.w, height: marquee.h }}
        />
      )}

      {/* A drawn layout is not an empty drawing. Someone who has set the walls
          out has started; putting a "nothing here yet" card over their lines
          would be the app disagreeing with what is plainly on screen. */}
      {/* ...and neither is a sheet laid out to trace. The card would cover the
          drawing somebody just put there to work from. */}
      {pieces.length === 0 &&
        sketch.length === 0 &&
        measures.length === 0 &&
        penPoints.length === 0 &&
        !(underlay?.visible && !elevation) &&
        tool !== 'measure' && <EmptyDrawing />}

      {elevation && <div className="surface-hint">{VIEW_HINT[surfaceView]}</div>}
    </main>
  );
}
