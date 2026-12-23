import { useMemo } from 'react';
import { cornerMarks, innerCornerPieces } from '../lib/cornerFill';
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import type {
  Category,
  ArrayOptions,
  ColumnSpec,
  WallRunSpec,
  DialogState,
  DocSnapshot,
  DrawingDoc,
  DrawingInfo,
  DrawingStatus,
  HiddenLineMode,
  InspectorTab,
  Material,
  MaterialDraft,
  MeasureLine,
  Piece,
  SketchPath,
  Warehouse,
} from '../types';
import { SEED_MATERIALS, createSeedMaterials, defaultDepth } from '../data/seedCatalog';
import { COMPANY_WEIGHTS, withCompanyWeights } from '../data/companyWeights';
import { findWallMate, flipWall } from '../lib/wallPen';
import type { LineSpan } from '../lib/span';
import { alignPieces, gridAnchor } from '../lib/gridAlign';
import { EVERY_KIND, KIND_KEYS, normalizeKindsOn, type KindKey, type KindsOn } from '../lib/boltKinds';
import { sanitizeMaterial, type ParsedLayout } from '../lib/catalogFile';
import { columnTypeId, freshTemplateInstances, type Template } from '../lib/templates';
import { freshGroupOf, settleFor } from '../lib/fresh';
import {
  clampZoom,
  computeEdgeSnap,
  DRAW_STEP_CM,
  drawStep,
  isConnector,
  isPanelHolder,
  MAX_ZOOM,
  MIN_ZOOM,
  type MoveMode,
  nextGridLine,
  normalizeRot,
  planH,
  planW,
  rotatedOnGrid,
  setPanelDepthOverride,
  snapValue,
  unionRect,
} from '../lib/geometry';
import { makeMaterialId, uid } from '../lib/ids';
import { snapPost } from '../lib/posts';
import { isCrocodile, isFrog, snapClamp } from '../lib/clamps';
import { DEFAULT_WAREHOUSE, normalizeStock, withStockIn } from '../lib/inventory';
import { planColumn } from '../lib/columnWizard';
import {
  cutLeg,
  insertVertex,
  moveSegment,
  moveVertex,
  segments,
  removeVertex,
  setLegAngle,
  setLegLength as setLegLengthOn,
  sketchSnapTargets,
  translatePath,
  type Point,
  type SegmentHit,
} from '../lib/sketch';
import {
  legDir,
  planSketchFillAll,
  wallFaces,
  type SketchFillSpec,
} from '../lib/sketchFill';
import { faceBands } from '../lib/gap';
import {
  CONNECTOR_SNAP_PX,
  fittingStack,
  isFitting,
  isLatch,
  isPieceOfKind,
  isRod,
  latchMaterial,
  latchStack,
  nutMaterial,
  pieceCentre,
  resetBolts,
  rodMaterialForRod,
  rodSpot,
  rodStack,
  rodStackOf,
  snapConnector,
  snapLatch,
  snapNut,
  snapRod,
  withBoltOff,
  withRodOff,
  ALL_BOLT_KINDS,
  type Bolt,
  type BoltKinds,
  type LatchSpot,
  type Rod,
  type RodEnd,
  type RodSpot,
} from '../lib/bolts';
import { boltKindOf, normalizeBoltKinds } from '../lib/boltMarks';
import {
  DEFAULT_PANEL_DEPTH_CM,
  isMaterialShown,
  normalizeObjectVisibility,
  normalizePanelDepth,
  type ObjectVisibility,
} from '../lib/objectVisibility';
import { materializeBolts, replacePieces, type SelectTarget } from '../lib/replace';
import { autoBolts, claimAutoBolts, claimMoved, rememberGone, structureKey } from '../lib/autoBolts';
import { choiceFromVariant, type Variant } from '../lib/fillOptions';
import { DEFAULT_LAYOUT_FILTERS, EDITOR_LAYOUT_FILTERS, normalizeLayoutFilters, type LayoutFilters } from '../lib/layoutSolver';
import {
  isElevation,
  projectPiece,
  projectedContentBounds,
  unprojectDelta,
  type ViewAxis,
} from '../lib/projection';
import { isConfigured } from '../lib/supabase';
import type { DataSnapshot } from '../lib/syncDiff';
import {
  DEFAULT_LENGTH_VISIBILITY,
  DEFAULT_PDF_VISIBILITY,
  LENGTH_KINDS,
  normalizeLengthVisibility,
  normalizePdfVisibility,
  normalizePdfSizes,
  DEFAULT_PDF_SIZES,
  type PdfSizes,
  type LengthKind,
  type LengthVisibility,
  type PdfVisibility,
} from '../lib/dimensions';
import {
  DEFAULT_MEASURE_STYLE,
  formworkCorners,
  freeAnchor,
  nearestCorner,
  normalizeMeasureStyle,
  type MeasureAnchor,
  type MeasureStyle,
} from '../lib/measure';
import { patchUnderlay, type Underlay } from '../lib/underlay';
import { setCalcRules, type CalcRules } from '../lib/calcRules';
import { readLocalRules, saveServerRules, writeLocalRules } from '../lib/calcRulesRepo';
import { scaleMeasures, scaleSketch, sketchBounds } from '../lib/scaleSketch';
import {
  DEFAULT_JSON_EXPORT,
  normalizeJsonExport,
  normalizePdfScale,
  normalizeSheetSize,
  type JsonExportOptions,
  type SheetSize,
} from '../lib/exportOptions';

export const STORAGE_KEY = 'du-formwork-v2';

/**
 * Where preferences go once the backend is in use.
 *
 * Deliberately a different key from `STORAGE_KEY`. With a server, company data
 * is no longer persisted locally, so writing preferences back to the old key
 * would overwrite the saved catalog and drawings with a file containing
 * nothing but zoom and toggle states — destroying the very data the migration
 * exists to import. Leaving that key untouched also keeps it as an on-disk
 * backup of everything from before the move.
 */
export const PREFS_KEY = 'du-formwork-prefs';

const HISTORY_LIMIT = 80;

/**
 * How far the pointer has to travel before it counts as having gone somewhere.
 *
 * The same figure the stage uses to tell a click from a drag, and it means the
 * same thing here — see `penAddPoint`.
 */
const DRAG_THRESHOLD_PX = 3;

/**
 * How close an edge has to come before the drag latches onto it, in screen px.
 *
 * Generous on purpose. This is the only thing that puts a piece exactly against
 * another one, and being a few pixels out is not a decision anybody made — it
 * is a hand on a mouse. Too wide and a piece refuses to sit near a neighbour
 * without touching it; twelve pixels leaves plenty of room to mean it.
 */
const EDGE_SNAP_PX = 12;

/** The persisted state's version - see migratePersisted. */
const PERSIST_VERSION = 7;

/** Every ჭანჭიკი eye off: how a device starts (the user, 2026-12-12). */
const BOLT_EYES_HIDDEN = {
  boltsShown: Object.fromEntries(Object.keys(ALL_BOLT_KINDS).map((k) => [k, false])) as unknown as typeof ALL_BOLT_KINDS,
  walersShown: false,
  cornerConnectorsShown: false,
  halfHeadShown: false,
  fullHeadShown: false,
  innerConnectorsShown: false,
  smallNutsShown: false,
};

/** The pieces a rule just put down, tagged as the rule's (Piece.byRule) - not by hand. */
/** How far past the selection's right edge a duplicate holding lines lands. */
const DUPLICATE_GAP_CM = 100;

/**
 * The plan box of what is being duplicated: the lines' corners and each
 * piece's footprint. A turned piece is taken at its longer side both ways -
 * the box only decides where the copy goes, so a little extra room is harmless.
 */
function duplicateBounds(lines: SketchPath[], pieces: Piece[], materials: Material[]) {
  const byId = new Map(materials.map((m) => [m.id, m]));
  let minX = Infinity;
  let maxX = -Infinity;
  for (const k of lines) {
    for (const p of k.points) {
      minX = Math.min(minX, p.x);
      maxX = Math.max(maxX, p.x);
    }
  }
  for (const p of pieces) {
    const m = byId.get(p.materialId);
    const size = m ? Math.max(planW(m), planH(m)) : 0;
    minX = Math.min(minX, p.x);
    maxX = Math.max(maxX, p.x + size);
  }
  return { minX, maxX };
}

function byRuleAdded(r: { pieces: Piece[]; added: string[] }): Piece[] {
  if (!r.added.length) return r.pieces;
  const added = new Set(r.added);
  return r.pieces.map((p) => (added.has(p.id) ? { ...p, byRule: true as const } : p));
}

/** True while "ავტომატურად თავიდან დასმა" commits - its pieces are not fresh (Piece.fresh). */
let boltingNow = false;

/** Settings that belong to one person on one machine, not to the company. */
const PREF_KEYS = [
  'zoom',
  'panX',
  'panY',
  'snap',
  'snapStep',
  'moveMode',
  'orthoLock',
  'edgeSnap',
  'showLengths',
  'lengthVisibility',
  'pdfVisibility',
  'pdfSizes',
  'pdfSheet',
  'pdfScale',
  'jsonExport',
  'showNames',
  'forceLabels',
  'showOverlaps',
  'showContacts',
  'showGaps',
  'showBolts',
  'boltsShown',
  'materialScale',
  'walersShown',
  'cornerConnectorsShown',
  'halfHeadShown',
  'fullHeadShown',
  'innerConnectorsShown',
  'smallNutsShown',
  'objectVisibility',
  'panelDepth',
  'showSketch',
  'measureStyle',
  'viewMode',
  'surfaceView',
  'hiddenLines',
  'paletteOpen',
  'paletteHidden',
  'paletteOrder',
  'inspectorOpen',
  'inspectorTab',
  'simpleMode',
  'fillDefaults',
  'layoutFilters',
  'tourSeen',
] as const;

/**
 * One-off corrections to built-in sizes that were wrong in the v1 port.
 *
 * Applied only where the stored value still matches the wrong one, so a company
 * that has already entered its own size keeps it. Without this, a saved catalog
 * would carry the broken dimension forever — stored materials always win over
 * the seed, which is what makes user edits stick.
 *
 * Must stay ABOVE `create()`: rehydration runs while the store is being built,
 * so anything it reaches has to be initialised by then. A `const` declared
 * further down the file is still in its temporal dead zone at that moment, and
 * the ReferenceError is swallowed by the persist middleware — the saved drawing
 * is silently dropped and then overwritten with an empty one.
 */
const BUILTIN_SIZE_FIXES: Array<{ id: string; fromW: number; toW: number; toH?: number; leg?: number }> = [
  // The ჩამკეტი რეგულირებადი became the ნიანგი, drawn along the back of a
  // face across panel, ჩაკერება and panel (the user, 2026-11-07).
  { id: 'acc-latch-adjustable', fromW: 10, toW: 24, toH: 4 },
  // The წაჭრილი გაიკა drawn as its disc (2026-11-07).
  { id: 'rod-40-half-head', fromW: 5, toW: 8, toH: 8 },
  // The პანელის ბეტონზე სამაგრი drawn as the user sketched it (2026-11-07).
  { id: 'acc-panel-concrete-anchor', fromW: 12, toW: 6, toH: 6 },
  // A 15 cm outer-corner leg cannot both wrap a 9 cm panel and cover 15 cm of
  // concrete face. The mismatch left a hole beside every corner and made the
  // column wizard lay panels that did not reach the corner profile.
  { id: 'corner-outer-300', fromW: 15, toW: 24 },
  // ...and the 24 was still a guess. The architect's drawing: a thin angle,
  // two 10 cm legs 0.1 cm thick. Listed after the 15 → 24 fix so a catalog
  // saved before either goes all the way in one load.
  { id: 'corner-outer-300', fromW: 24, toW: 10, leg: 0.1 },
];

/**
 * How far from a panel face a პანელის ბეტონზე სამაგრი being moved or dropped
 * still finds it, cm: 20, or 40 screen pixels when zoomed out further.
 */
export function holderReach(zoom: number): number {
  return Math.max(20, 40 / zoom);
}

/**
 * Built-ins folded into another (the user, 2026-11-07): the ბეტონზე პანელის
 * დამჭერი, live for an hour, is the პანელის ბეტონზე სამაგრი. Its catalog entry
 * goes and every piece of it becomes the one kept.
 */
const RETIRED_BUILTINS: Record<string, string> = {
  'acc-panel-holder': 'acc-panel-concrete-anchor',
  // The whole-head 40 სმ added for an hour; the catalog's own
  // "კუთხის კონექტორი 40სმ" is that part (the user, 2026-11-07).
  'rod-40-full-head': 'corner-connector-40',
  // The waler's own 40 სმ rod is that same part (the user, 2026-11-08).
  'waler-rod-40': 'corner-connector-40',
  // There is no 90 სმ შტირი (the user, 2026-12-12): its pieces take the 100.
  'rod-90': 'rod-100',
  // The ჯონი corner is out of the defaults (the user, 2026-12-21): the same
  // 20*20*300 inner profile as the plain one, so its pieces become that.
  'corner-inner-20x20x300-joni': 'corner-inner-20x20x300',
  // waler 600 is out of the defaults too (the user, 2026-12-21); the longest
  // one left takes its pieces.
  'waler-600': 'waler-300',
  // ჩამკეტი fix and ბაყაყი are one part with two names (the user,
  // 2026-12-21): the ჩამკეტი fix goes, its pieces become ბაყაყი.
  'acc-latch-fix': 'acc-frog',
};

/**
 * A company's own "კუთხის კონექტორი 40სმ (წაჭრილი)" is the წაჭრილი გაიკა (the
 * user, 2026-11-07): folded into the built-in one like a retired built-in.
 */
const isCutConnector40 = (m: Material) =>
  !m.builtin && m.name.includes('კონექტორ') && /40s?სმ/.test(m.name) && m.name.includes('წაჭრ');

/** Drops the retired built-ins from `materials` in place; the pieces, moved over. Exported for testing. */
export function retireBuiltins(materials: Material[]): void {
  for (let i = materials.length - 1; i >= 0; i--) {
    const m = materials[i];
    if (isCutConnector40(m)) RETIRED_BUILTINS[m.id] = 'rod-40-half-head';
    if (RETIRED_BUILTINS[m.id]) materials.splice(i, 1);
  }
}

export function retiredPieces(pieces: Piece[]): Piece[] {
  if (!pieces.some((p) => RETIRED_BUILTINS[p.materialId])) return pieces;
  return pieces.map((p) => (RETIRED_BUILTINS[p.materialId] ? { ...p, materialId: RETIRED_BUILTINS[p.materialId] } : p));
}

function retiredDocuments<T extends { pieces: Piece[] }>(documents: T[]): T[] {
  return documents.map((d) => {
    const pieces = retiredPieces(d.pieces ?? []);
    return pieces === d.pieces ? d : { ...d, pieces };
  });
}

/** Built-ins renamed by the user: a saved catalog with the old name takes the new one. */
const BUILTIN_RENAMES: Array<{ id: string; from: string; to: string }> = [
  // The დგარი kits say they are kits (the user, 2026-12-12).
  { id: 'post-kit-full', from: 'დგარი სრული', to: 'დგარი სრული kit' },
  { id: 'post-kit-200', from: 'დგარი 200-იანით', to: 'დგარი 200-იანით kit' },
  { id: 'post-kit-100', from: 'დგარი 100-იანით', to: 'დგარი 100-იანით kit' },
  // Back to the parts they are (2026-12-05): the თავი is an object of its own now.
  { id: 'post-100', from: 'დგარი და თავი - პატარა (150 / 90)', to: 'დგარი 100' },
  { id: 'post-200', from: 'დგარი და თავი - დიდი (300)', to: 'დგარი 200' },
  // The whole-head one is a 20 სმ (the user, 2026-12-12).
  {
    id: 'corner-connector-40',
    from: 'კონექტორი 40 სმ მთლიანი თავით (წაჭრის გარეშე)',
    to: 'კონექტორი 20 სმ მთლიანი თავით (წაჭრის გარეშე)',
  },
  { id: 'acc-latch-adjustable', from: 'ჩამკეტი რეგულირებადი', to: 'ნიანგი (ჩამკეტი რეგულირებადი)' },
  // Not შტირი at all - კონექტორები (the user, 2026-11-16).
  {
    id: 'corner-connector-40',
    from: 'შტირი 40 სმ მთლიანი თავით (წაჭრის გარეშე)',
    to: 'კონექტორი 20 სმ მთლიანი თავით (წაჭრის გარეშე)',
  },
  {
    id: 'rod-40-half-head',
    from: 'შტირი 40 სმ ნახევარი თავით (წაჭრილი გაიკა)',
    to: 'კონექტორი 40 სმ ნახევარი თავით (წაჭრილი გაიკა)',
  },
];

/** ...and the one that changed what it is: the 40 სმ corner connector, the whole-head შტირი 40 სმ. */
function fixFullHead40(materials: Material[]): void {
  const m = materials.find((x) => x.id === 'corner-connector-40');
  if (!m || !m.builtin || m.name !== 'კუთხის კონექტორი 40სმ') return;
  m.name = 'კონექტორი 20 სმ მთლიანი თავით (წაჭრის გარეშე)';
  m.category = 'acc';
  m.w = 8;
  m.h = 8;
  m.depth = defaultDepth('acc', 8, 8);
}

/** Applies `BUILTIN_SIZE_FIXES` and `BUILTIN_RENAMES` in place. Exported for testing. */
/**
 * Set from the signed-in role (App.tsx): a viewer may look, not change. Module
 * state rather than store state, so it is never saved, synced or undone.
 */
let drawingReadOnly = false;
let readOnlyToldAt = 0;
export function setDrawingReadOnly(readOnly: boolean): void {
  drawingReadOnly = readOnly;
}

export function applySizeFixes(materials: Material[]): void {
  fixFullHead40(materials);
  // The company's own unit weights (its workbook, COMPANY_WEIGHTS) into every
  // blank one, on every load: the PDF said "სულ წონა 0 კგ" because they were
  // only filled in by a button nobody pressed (the user, 2026-11-16). Never
  // over a weight somebody typed.
  for (const m of materials) {
    const w = COMPANY_WEIGHTS[m.id];
    if (!(m.weight > 0) && w) m.weight = w;
  }
  for (const r of BUILTIN_RENAMES) {
    const m = materials.find((x) => x.id === r.id);
    if (m && m.builtin && m.name === r.from) m.name = r.to;
  }
  // დგარი სრული is as long as the 200 one (the user, 2026-12-12); it was first 300.
  const fullKit = materials.find((x) => x.id === 'post-kit-full');
  if (fullKit?.builtin && fullKit.h === 300) fullKit.h = 200;
  for (const fix of BUILTIN_SIZE_FIXES) {
    const m = materials.find((x) => x.id === fix.id);
    if (!m || !m.builtin) continue;
    if (m.w === fix.fromW) {
      m.w = fix.toW;
      if (fix.toH !== undefined) m.h = fix.toH;
      m.depth = defaultDepth(m.category, m.w, m.h);
      if (fix.leg !== undefined) m.leg = fix.leg;
    } else if (m.w === fix.toW && fix.leg !== undefined && m.leg === undefined) {
      // Already resized, but the leg did not survive: a server one migration
      // behind saves the 10 and drops the 0.1, and without this the corner
      // would come back on the next load with the 4.5 cm panel-rule leg.
      m.leg = fix.leg;
    }
  }
}

export interface SelectedMark {
  kind: 'waler' | 'cc';
  /** which one on the plan */
  key: string;
  targets: Array<{ id: string; tag: string }>;
  /** which ჭანჭიკი card it opens in the რეკომენდაცია tab - see lib/boltInfo.ts */
  info?: string;
}

export interface EditorState {
  // ── data ──
  materials: Material[];
  /** placed pieces of the active drawing (mirrored into `documents`) */
  pieces: Piece[];
  /** the drawn layout the formwork is being set out to (also mirrored) */
  sketch: SketchPath[];
  /** measured check lines of the active drawing (also mirrored) */
  measures: MeasureLine[];
  removedBuiltins: string[];
  documents: DrawingDoc[];
  activeDocId: string;
  warehouses: Warehouse[];
  /**
   * False until the server's data has been loaded. The sync engine watches
   * this: pushing before it is true would upload the seed catalog and the
   * empty starter drawing over whatever the company actually has.
   */
  dataLoaded: boolean;

  // ── history ──
  past: DocSnapshot[];
  future: DocSnapshot[];

  // ── view ──
  zoom: number;
  panX: number;
  panY: number;
  stageW: number;
  stageH: number;

  // ── editor settings ──
  snap: boolean;
  snapStep: number;
  /**
   * How a piece moves (the user, 2026-11-16): 'grid' - onto the squares, every
   * arrow press lands its edge on the next grid line and a drag drops it on
   * one; 'step' - the old way, the step counted from wherever it stood, so a
   * piece that started between the squares stayed between them.
   */
  moveMode: MoveMode;
  /** snap dragged pieces to the edges of nearby pieces, not just the grid */
  edgeSnap: boolean;
  /**
   * Hold the pen to right angles.
   *
   * On by default, because formwork is built square and a layout that is not
   * describes something the catalog cannot close. Off for the wall that does
   * not obey — a splayed bay, a site boundary — which the tool should be able
   * to draw even though it cannot fill it.
   */
  orthoLock: boolean;
  /** The master switch for every length on screen (D). */
  showLengths: boolean;
  /**
   * When each kind of thing shows its length: always, on hover, on click, or
   * never. One mode for everything gave a busy layout nothing in between.
   */
  lengthVisibility: Record<LengthKind, LengthVisibility>;
  /** what the printed sheet shows - see `PdfVisibility` */
  pdfVisibility: PdfVisibility;
  /** where and how the PDF writes piece sizes (dimensions.ts PdfSizes) */
  pdfSizes: PdfSizes;
  /** the დათვლა window's general rules, company-wide (calcRules.ts) */
  calcRules: CalcRules;
  /** where the last rules change was saved, or why it failed */
  calcRulesSaved: 'server' | 'local' | 'error' | null;
  /** the paper the drawing is exported on */
  pdfSheet: SheetSize;
  /** the scale it is printed at; 0 = ავტომატური, fitted to the sheet */
  pdfScale: number;
  /** what the exported drawing file carries - see `JsonExportOptions` */
  jsonExport: JsonExportOptions;
  showNames: boolean;
  forceLabels: boolean;
  /** highlight pieces whose footprints intersect */
  showOverlaps: boolean;
  /** mark where pieces (and drawn line ends) touch, green, and nearly touch, red */
  showContacts: boolean;
  /** 2D plan editor, or the read-only 3D visualisation */
  viewMode: '2d' | '3d';
  /** Which orthographic view the 2D surface is showing. */
  surfaceView: ViewAxis;
  /** what the 3D view does with edges that sit behind other pieces */
  hiddenLines: HiddenLineMode;
  /** side panels can be folded away to give the canvas room on small screens */
  paletteOpen: boolean;
  /**
   * The left list as the user arranged it (2026-12-21): ids hidden from it
   * with ⋯ → დამალვა, and ids in the order ⋯ → ზემოთ / ქვემოთ put them (a
   * group's own order where an id is missing). A view setting, kept with the
   * other preferences; the catalog itself is untouched.
   */
  paletteHidden: string[];
  paletteOrder: string[];
  inspectorOpen: boolean;
  /** which inspector tab is showing — in the store so the shortage bar can
      open the drawing's bill of materials on the row that is short */
  inspectorTab: InspectorTab;
  /** mark every open gap, not only the one beside the selection */
  showGaps: boolean;
  /** mark where a კონექტორი goes - T-joints, inner corners on a ჩაკერება 5 / 10 */
  showBolts: boolean;
  /** each ჭანჭიკი kind shown on the plan or not - marks and placed pieces alike */
  boltsShown: BoltKinds;
  /**
   * How big each kind of piece is drawn, by material id - 1 is its catalog
   * size (the user, 2026-11-08: a size adjuster in the inspector that resizes
   * every piece of that kind). Looks only: counts, stock and the fill are
   * untouched.
   */
  materialScale: Record<string, number>;
  setMaterialScale: (materialId: string, scale: number) => void;
  /** the worked-out ვოლერები drawn behind panels with nothing facing them - see walers.ts */
  walersShown: boolean;
  /** the worked-out კუთხის კონექტორი 25 სმ at outside corners - see cornerConnectors.ts */
  cornerConnectorsShown: boolean;
  /** the worked-out half-head შტირი 40 სმ at ჩ10 outside corners */
  halfHeadShown: boolean;
  /** the worked-out whole-head შტირი 40 სმ at inside corner leg ends */
  fullHeadShown: boolean;
  /** the worked-out 25 cm connectors at inside corners */
  innerConnectorsShown: boolean;
  /** the worked-out ბარაშკა პატარა on the inside-corner connectors */
  smallNutsShown: boolean;
  /** which kinds of thing the plan draws - see `ObjectVisibility` */
  objectVisibility: ObjectVisibility;
  /**
   * A შაბლონი being edited: its pieces sit on a temporary drawing of their
   * own, drawn like any other, until შენახვა or გაუქმება hands the user back
   * to the drawing they came from. Never persisted.
   */
  templateEdit: { templateId: string; name: string; docId: string; returnDocId: string } | null;
  /** the thickness every panel and ჩაკერება is drawn at, cm - see `setPanelDepthOverride` */
  panelDepth: number;
  /**
   * Simple mode: only what drawing and filling need stays on screen - drawing,
   * measuring, the parts, the recommendation tab. Everything else comes back
   * when it is switched off.
   */
  simpleMode: boolean;
  /** the pour height and corner setting fills open with - see `lib/fillDefaults` */
  fillDefaults: { height: number; includeCorners: boolean };
  /**
   * The layout solver's filters - crossing line ends, lapping outside
   * corners, sizes to spare, keeping placed pieces. Shared by the
   * recommendation tab and ყველას შევსება, remembered like `fillDefaults`.
   */
  layoutFilters: LayoutFilters;
  /** the pen draws both faces of a wall this thick apart; null draws single lines */
  wallThickness: number | null;
  /** the first-visit tour has been seen (or closed) */
  tourSeen: boolean;
  /**
   * Show the drawn layout.
   *
   * Off hides it completely: not drawn, not snapped to, not clickable. A line
   * you cannot see must not grab the pointer or pull a panel towards itself —
   * that is a layout haunting the drawing rather than guiding it.
   */
  showSketch: boolean;

  // ── transient UI ──
  selectedIds: string[];
  /** selected reference lines — kept apart from `selectedIds`, which is pieces */
  selectedSketchIds: string[];
  /**
   * The one part of a run being worked on: a leg, or a junction.
   *
   * Separate from `selectedSketchIds`, which is whole runs. Both are real
   * selections and they answer different questions — "which walls am I moving"
   * against "which wall am I dimensioning" — so collapsing them into one would
   * mean picking a leg could not also mean picking up the run it belongs to.
   */
  selectedSketchPart: { pathId: string; kind: 'leg' | 'vertex'; index: number } | null;
  /**
   * The empty stretch of the selected line that was clicked, between the
   * pieces standing either side of it - see `spanAt`. The recommendation tab
   * fills only this while it is set.
   */
  selectedSpan: LineSpan | null;
  /**
   * კუთხეები corners whose colour was turned by a click, key (`cornerKey`) to
   * green. Not saved: it is the question of one sitting, and the profiles the
   * button puts down are what stays (the user, 2026-12-21).
   */
  cornerColors: Record<string, boolean>;
  /**
   * What a press on the surface does. The pen draws the layout; select does
   * everything else. Deliberately not persisted: reopening the app in a mode
   * that swallows clicks would be baffling.
   *
   * `dots` is the წერტილები tool (the user, 2026-12-21): a click on a drawn
   * line puts a dot (a junction) on it, and with `dotCut` a click takes out
   * the stretch between two dots.
   */
  tool: 'select' | 'pen' | 'measure' | 'dots';
  /** the წერტილები tool cuts the stretch between two dots instead of placing a dot */
  dotCut: boolean;
  /** the measure tool's first click, while the second is being placed */
  measureFirst: MeasureAnchor | null;
  /**
   * A saved line taken up again to be changed (double click on it): put back
   * as it was if the change is abandoned with Escape.
   */
  measureReopened: MeasureLine | null;
  /** a measured line picked out on its own - kept apart from pieces and runs */
  selectedMeasureId: string | null;
  /**
   * A worked-out ჭანჭიკი mark picked on the plan - a ვოლერი or a კუთხის
   * კონექტორი - with what to mark (`Piece.boltsOff`) to take it off when it
   * is deleted. Not a piece, so never in `selectedIds`.
   */
  selectedMark: SelectedMark | null;
  selectMark: (mark: SelectedMark | null) => void;
  /** how measured lines look; a per-person preference, not part of the drawing */
  measureStyle: MeasureStyle;
  /**
   * Which face of the pour the pen is drawing — see `SketchPath.perimeter`.
   *
   * Asked at the pen rather than at the fill because it is known at the pen and
   * guessed at the fill: the person chalking a layout knows they are round the
   * outside of the slab or inside a lift shaft, and the coordinates that come
   * out are identical either way. Starts on the outside every time, which is
   * the order a layout is actually drawn in.
   *
   * `free` is the კედელი pen: one line, its face left unsaid until it is
   * picked in the line's details (the user, 2026-10-31) - read as outer
   * meanwhile, like every line drawn before `perimeter` existed.
   */
  penPerimeter: 'outer' | 'inner' | 'free';
  /** vertices of the path being drawn, before it is committed */
  penPoints: Array<{ x: number; y: number }>;
  /**
   * Points taken back off the line being drawn, newest last, for redo to put
   * back. A line still being drawn is not in the history yet - it goes in as
   * one step when it is finished - so undo and redo walk its points first.
   */
  penRedo: Array<{ x: number; y: number }>;
  clipboard: Piece[];
  paletteQuery: string;
  dialog: DialogState;
  toast: string | null;
  storageError: string | null;
  /** world-space alignment lines shown during an edge-snapped drag */
  guideX: number | null;
  guideY: number | null;
  /** material being dragged in from the palette, for the drop preview */
  draggingMaterialId: string | null;
  /**
   * Pieces a recommendation would place, drawn faint on the surface while it is
   * being looked at. Never part of the drawing, its history or what is saved.
   */
  recommendPreview: Piece[] | null;
  /**
   * The architect's PDF, faint under the drawing, to draw on top of - see
   * `lib/underlay.ts`. Session only, like the preview above: it is a backdrop
   * to work against, not part of the drawing, and a rendered page is a
   * thousand times the size of the drawing it would be saved with.
   */
  underlay: Underlay | null;

  // ── actions: data ──
  /** Replace all company data with what the server holds. */
  /**
   * Fill the store from the server. `restoreBuiltins`: put back every built-in
   * the company's catalog is missing - only for someone who may save the
   * catalog, since putting them back is a change that is then uploaded.
   */
  hydrateFromServer: (snapshot: DataSnapshot, options?: { restoreBuiltins?: boolean }) => void;
  /** Mark the local-only path as ready, when there is no server to wait for. */
  markLoadedOffline: () => void;

  // ── actions: view ──
  setStageSize: (w: number, h: number) => void;
  setPan: (panX: number, panY: number) => void;
  zoomAt: (factor: number, screenX: number, screenY: number) => void;
  zoomBy: (factor: number) => void;
  fitToContent: () => void;
  /**
   * Find pieces: select them, frame them on screen and make them flash (the
   * user, 2026-12-05: "show really highlighted where auto put them").
   */
  findPieces: (ids: string[]) => void;
  /**
   * The ძებნა menu (the user, 2026-12-06): parts lit up on the drawing, by
   * material. A click turns one on - framed and highlighted - and it stays lit
   * whatever else is clicked, until the same button in ძებნა turns it off.
   */
  foundMaterialIds: string[];
  toggleFound: (materialId: string) => void;
  clearFound: () => void;
  resetView: () => void;

  // ── actions: selection ──
  select: (id: string | null) => void;
  toggleSelect: (id: string) => void;
  setSelection: (ids: string[]) => void;
  selectAll: () => void;

  // ── actions: pieces ──
  addPiece: (materialId: string, worldX: number, worldY: number, worldZ?: number, rot?: number) => void;
  /** mark the selected pieces as placed by hand (false) or by the fill (true) - see `Piece.auto` */
  setSelectedAuto: (auto: boolean) => void;
  /** a template's unseen parts: kept and counted, not drawn when dropped (Piece.hidden) */
  setSelectedHidden: (hidden: boolean) => void;
  setDraggingMaterial: (materialId: string | null) => void;
  beginDrag: () => void;
  /**
   * Live drag on the 2D surface, in surface centimetres. Which world axes
   * those are is `surfaceView`'s business, not the caller's.
   */
  /**
   * Move the selection, whatever is in it.
   *
   * Pieces and drawn runs travel on ONE delta, computed once and applied to
   * both. Moving them separately — even by the same drag — is how they drift
   * apart: the pieces snap to a neighbour's edge and the layout rounds to the
   * grid, and the wall ends up a centimetre off the line it was set out to.
   */
  moveSelectionBy: (
    duCm: number,
    dvCm: number,
    baseline: Piece[],
    sketchBaseline?: SketchPath[],
    /**
     * Put the piece exactly where the pointer is, snapping to nothing.
     *
     * The way out of a snap that is being helpful at the wrong moment. Making
     * an edge win its axis is right nearly always and wrong when the whole job
     * is to sit one centimetre off one — turning a 4 cm leftover the catalog
     * cannot close into a 5 cm one it can.
     */
    freehand?: boolean,
  ) => void;
  /** Arrow-key nudge, also in surface centimetres. */
  nudgeSelection: (duCm: number, dvCm: number, fine?: boolean) => void;
  /** Live drag from the 3D view, which can also move a piece up and down. */
  moveSelectionSpatially: (
    dxCm: number,
    dyCm: number,
    dzCm: number,
    baseline: Piece[],
  ) => void;
  endDrag: () => void;
  /** Put the selection at an exact elevation, from the inspector field. */
  setElevation: (zCm: number) => void;
  /**
   * Put the one selected piece at an exact spot.
   *
   * Rotation and elevation could both be typed and position could not, which
   * left the most ordinary precise instruction there is — "a centimetre that
   * way, so the leftover beside it becomes a size the catalog stocks" — with no
   * way to say it. Dragging cannot: a snap that is right nearly always is
   * wrong exactly when the point is to sit just off something.
   */
  setPosition: (x: number, y: number) => void;
  /** Raise or lower the selection, from a keyboard nudge. */
  nudgeElevation: (dzCm: number) => void;
  rotateSelected: (step?: number) => void;
  setRotation: (deg: number) => void;
  deleteSelected: () => void;
  duplicateSelected: () => void;
  copySelection: () => void;
  pasteClipboard: () => void;
  arraySelection: (options: ArrayOptions) => void;
  generateColumn: (spec: ColumnSpec) => { added: number; warnings: string[] };
  /**
   * A straight wall, drawn and filled in one step.
   *
   * The line goes onto the layout as well as the panels, so a wall typed in as
   * a length still leaves the setting-out behind it — and it is built by the
   * same generator as everything else, rather than by a second one that would
   * quietly disagree with it.
   */
  generateWallRun: (spec: WallRunSpec) => { added: number; warnings: string[] };
  /** Drop a saved assembly's pieces onto the surface, already positioned. */
  insertPieces: (pieces: Piece[], sketch?: SketchPath[]) => void;
  clearPieces: () => void;
  replaceLayout: (pieces: Piece[]) => void;
  /**
   * Open a drawing file as a new drawing, exactly as it was exported.
   *
   * A new drawing rather than a replacement, so nothing already on screen is
   * at risk. Materials the file uses and this catalog lacks are added under
   * their own ids when the caller may change the catalog; otherwise the pieces
   * that need them are dropped and counted, never silently.
   */
  importDrawing: (
    parsed: ParsedLayout,
    options: { addMissingMaterials: boolean },
  ) => {
    created: boolean;
    added: number;
    droppedPieces: number;
    addedMaterials: number;
    mismatched: number;
  };
  /** Add drawn runs to the active drawing as one undoable step (detection import). */
  appendSketch: (paths: SketchPath[]) => void;
  /**
   * Take the server's copy of a drawing after a conflict, or drop the drawing
   * when the server no longer has it.
   *
   * All three mirrors move with it. Setting only `pieces` left the rejected
   * lines and measurements on screen, and the next edit wrote them back over
   * the version that had just been accepted - silently, since that write then
   * matched the server's version number.
   */
  adoptServerDocument: (docId: string, fresh: DrawingDoc | null) => void;

  // ── actions: history ──
  undo: () => void;
  redo: () => void;

  // ── actions: documents ──
  newDocument: (name?: string) => void;
  switchDocument: (id: string) => void;
  renameDocument: (id: string, name: string) => void;
  /** finished hands the drawing's parts back to every other drawing at once */
  setDocumentStatus: (id: string, status: DrawingStatus) => void;
  duplicateDocument: (id: string) => void;
  deleteDocument: (id: string) => void;
  /** open a template on a temporary drawing to edit it like a drawing */
  startTemplateEdit: (t: Template) => void;
  /** leave template editing: back to the drawing it came from, the temporary one gone */
  endTemplateEdit: () => void;
  setTitleBlock: (patch: Partial<Pick<DrawingDoc, 'projectName' | 'revision' | 'scale'>>) => void;
  /** the open drawing's own details - see `DrawingInfo` */
  setDrawingInfo: (patch: Partial<DrawingInfo>) => void;

  // ── actions: warehouses ──
  addWarehouse: (name: string) => void;
  renameWarehouse: (id: string, name: string) => void;
  deleteWarehouse: (id: string) => void;

  // ── actions: settings ──
  setSnap: (on: boolean) => void;
  setSnapStep: (step: number) => void;
  setMoveMode: (mode: MoveMode) => void;
  /** show or hide a whole category, or one material, on the plan */
  setObjectShown: (target: { category: Category } | { materialId: string }, shown: boolean) => void;
  resetObjectVisibility: () => void;
  setPanelDepth: (cm: number) => void;
  setWalersShown: (on: boolean) => void;
  /** put every piece whose outline is off whole centimetres back on them - see `alignPieces`; returns how many moved */
  alignToGrid: () => number;
  setCornerConnectorsShown: (on: boolean) => void;
  setHalfHeadShown: (on: boolean) => void;
  setFullHeadShown: (on: boolean) => void;
  setInnerConnectorsShown: (on: boolean) => void;
  setSmallNutsShown: (on: boolean) => void;
  setEdgeSnap: (on: boolean) => void;
  setOrthoLock: (on: boolean) => void;
  setShowLengths: (on: boolean) => void;
  setLengthVisibility: (kind: LengthKind, visibility: LengthVisibility) => void;
  setPdfVisibility: (patch: Partial<PdfVisibility>) => void;
  setPdfSizes: (patch: Partial<PdfSizes>) => void;
  /** one rule set (a number) or back to the program's own (null) - see calcRules.ts */
  setCalcRule: (rule: { kind: 'area' | 'each'; key: string; value: number | null; text?: string }) => void;
  /** a part in or out of the area count */
  setAreaOff: (materialId: string, off: boolean) => void;
  /** every rule back to the program's own */
  resetCalcRules: () => void;
  /** rules read from the server or a backup, taken without saving them again */
  adoptCalcRules: (rules: CalcRules) => void;
  /** the screen table, the master switch and the measured-line settings */
  resetScreenDisplay: () => void;
  resetPdfVisibility: () => void;
  setPdfSheet: (sheet: SheetSize) => void;
  setPdfScale: (scale: number) => void;
  setJsonExport: (patch: Partial<JsonExportOptions>) => void;
  resetJsonExport: () => void;
  setShowNames: (on: boolean) => void;
  setForceLabels: (on: boolean) => void;
  setShowOverlaps: (on: boolean) => void;
  setShowContacts: (on: boolean) => void;
  setShowGaps: (on: boolean) => void;
  setShowBolts: (on: boolean) => void;
  toggleBoltKind: (kind: keyof BoltKinds) => void;
  /**
   * Take hold of a worked-out კონექტორი mark: a real connector goes on that
   * spot, selected, and the joint stops making a mark of its own - so moving
   * the connector moves it, and deleting it removes it. One undo step.
   * `add` keeps what was selected and adds the new piece - Ctrl + click.
   */
  takeBolt: (bolt: Bolt, materialId: string, add?: boolean) => void;
  /** The same for a worked-out შტირი: a real rod of the length it needs goes there. */
  takeRod: (rod: Rod, add?: boolean) => void;
  /** The same for a worked-out ჩამკეტი fix: its column of real ones goes there. */
  takeLatch: (spot: LatchSpot, add?: boolean) => void;
  /** The same for a worked-out ქანჩი + დისკო: one for every rod up its end. */
  takeNut: (end: RodEnd, add?: boolean) => void;
  /**
   * ჩანაცვლება -> select every piece of a catalog item, or every one of a
   * ჭანჭიკი kind (its marks made real pieces first, so they can be). One undo step.
   */
  selectAllOf: (target: SelectTarget) => void;
  /** ჩანაცვლება: the selected pieces become `materialId`, where they stand. */
  replaceSelected: (materialId: string) => void;
  /** Copy the selection and take it off the drawing, as one undo step. */
  cutSelection: () => void;
  /** A catalog rod let go on a rod spot: the whole stack that spot takes. */
  placeRodStack: (materialId: string, spot: RodSpot) => void;
  /** A catalog ქანჩი + დისკო let go on a rod end: one for every rod up it. */
  placeNutStack: (materialId: string, end: RodEnd) => void;
  /** A catalog ჩამკეტი fix let go on a panel joint: every one that joint takes. */
  placeLatchStack: (materialId: string, spot: LatchSpot) => void;
  /** ჭანჭიკები -> ავტომატურად თავიდან დასმა: the kinds asked, back where the rule puts them. */
  resetBolts: (kinds?: Partial<KindsOn>) => void;
  /** The automatic ჭანჭიკები pass's result - no undo step of its own (lib/autoBolts.ts). */
  applyAutoBolts: (pieces: Piece[]) => void;
  /**
   * Switch one ჭანჭიკი kind wholly on or off on the open drawing - counted and
   * drawn, or neither (lib/boltKinds.ts). Off takes away what of it was placed.
   */
  /**
   * A ჭანჭიკები row: on puts the kind down by its rules now, off takes it away.
   * `keepHand` keeps the pieces of it put down by hand (Piece.byRule absent).
   */
  setKindOn: (kind: KindKey, on: boolean, opts?: { keepHand?: boolean }) => void;
  /** switch simple mode; switching it on also brings the view back to the plan */
  setSimpleMode: (on: boolean) => void;
  setFillDefaults: (defaults: { height: number; includeCorners: boolean }) => void;
  setLayoutFilters: (filters: LayoutFilters) => void;
  /** a wall thickness for the pen to draw both faces with, or null for single lines */
  setWallThickness: (thickness: number | null) => void;
  setTourSeen: (seen: boolean) => void;
  setShowSketch: (on: boolean) => void;
  setViewMode: (mode: '2d' | '3d') => void;
  /** Switch the surface between plan, front and side, reframing as it goes. */
  setSurfaceView: (view: ViewAxis) => void;
  setHiddenLines: (mode: HiddenLineMode) => void;
  setPaletteOpen: (on: boolean) => void;
  /** Hides one row of the left list, or brings it back. */
  setPaletteHidden: (id: string, hidden: boolean) => void;
  /**
   * Moves `id` one place up (-1) or down (+1) among `group`, the ids of its
   * group as the list shows them now.
   */
  movePaletteItem: (id: string, dir: -1 | 1, group: string[]) => void;
  setInspectorOpen: (on: boolean) => void;
  setInspectorTab: (tab: InspectorTab) => void;
  setPaletteQuery: (q: string) => void;

  // ── actions: catalog ──
  addMaterial: (draft: MaterialDraft) => Material;
  updateMaterial: (id: string, draft: MaterialDraft) => void;
  /** Set one part's weight, kg - open to editors as well as admins (migration 0016). */
  setMaterialWeight: (id: string, kg: number) => void;
  /** How many each selected mark stands for (Piece.qty); 1 clears it. */
  setSelectedQty: (qty: number) => void;
  deleteMaterial: (id: string, cascade: boolean) => void;
  setStock: (id: string, warehouseId: string, quantity: number) => void;
  /** one quantity for every material in one warehouse - the admin's test "500 each" */
  setAllStock: (warehouseId: string, quantity: number) => void;
  /** the company's own weights onto built-ins that still have none; returns how many */
  fillMissingWeights: () => number;
  importMaterials: (drafts: MaterialDraft[]) => number;
  replaceCatalog: (materials: Material[], warehouses?: Warehouse[]) => number;
  resetCatalog: () => void;

  // ── actions: dialogs ──
  openDialog: (dialog: DialogState) => void;
  closeDialog: () => void;
  setToast: (message: string | null) => void;
  setRecommendPreview: (pieces: Piece[] | null) => void;
  /**
   * Resize the whole drawn layout about its own top-left corner, so a traced
   * or detected plan can be set to the size it really is. Placed pieces are
   * deliberately left alone - see `lib/scaleSketch.ts`.
   */
  scaleDrawing: (factor: number) => void;
  /** Put a rendered PDF page behind the drawing, or `null` to take it away. */
  setUnderlay: (underlay: Underlay | null) => void;
  /** Move it, scale it, fade it, turn the page - see `lib/underlay.ts`. */
  changeUnderlay: (patch: Partial<Underlay>) => void;

  // ── actions: the drawn layout ──
  /** Pick up the pen. The second argument also sets which face it draws. */
  setTool: (tool: 'select' | 'pen' | 'measure' | 'dots', perimeter?: 'outer' | 'inner') => void;
  setDotCut: (on: boolean) => void;
  /**
   * Take one leg out of a run - the stretch between two dots. An open run
   * falls in two, a closed one opens - see `cutLeg`.
   */
  cutSketchLeg: (pathId: string, index: number) => void;
  /** First click of a measured line, already snapped by the caller. */
  measureStart: (first: MeasureAnchor) => void;
  /** Second click: save the line, as one undoable step. */
  measureFinish: (b: Point) => void;
  /** Drop a half-placed line, keeping the tool out. */
  measureCancel: () => void;
  /**
   * Take a saved line up again (the user, 2026-11-16): the end nearest `at`
   * comes loose and follows the pointer with every snap the tool has, exactly
   * as before it was first fixed - longer, shorter, another angle; the next
   * click fixes it again, Escape puts the old line back.
   */
  reopenMeasure: (id: string, at: Point) => void;
  selectMeasure: (id: string | null) => void;
  deleteMeasure: (id: string) => void;
  setMeasureStyle: (patch: Partial<MeasureStyle>) => void;
  resetMeasureStyle: () => void;
  /** Switch the pen between the outside and the inside of the pour. */
  setPenPerimeter: (perimeter: 'outer' | 'inner' | 'free') => void;
  /** Change which face already-drawn runs are, and so which way they fill. */
  setSketchPerimeter: (pathIds: string[], perimeter: 'outer' | 'inner') => void;
  /** a wall drawn as one line: its body, and so its other face, to the other side of this line */
  flipWallSide: (pathId: string) => void;
  /** Put finished lines on the drawing - the generated other face of a wall - and select them, as one undo step. */
  addSketchPaths: (paths: SketchPath[]) => void;
  /** Add a vertex to the path in progress, already snapped by the caller. */
  penAddPoint: (x: number, y: number) => void;
  /** Drop the last vertex — the pen's own undo, mid-path. */
  penUndoPoint: () => void;
  /** Commit the path in progress. `closed` joins the last point to the first. */
  penFinish: (closed?: boolean) => void;
  /** Abandon the path in progress, keeping the tool active. */
  penCancel: () => void;
  selectSketch: (id: string | null, additive?: boolean) => void;
  /**
   * Live drag of one leg, or of one end of an open run.
   *
   * Takes the path as it was when the drag started rather than an incremental
   * delta, so a drag that wanders and comes back lands exactly where it began
   * instead of accumulating rounding — the same reason piece dragging works
   * from a baseline.
   */
  dragSketch: (
    hit: SegmentHit,
    dx: number,
    dy: number,
    baseline: SketchPath,
    /** slide the whole run instead of the one part that was grabbed */
    whole?: boolean,
  ) => void;
  /** Slide every selected run at once, from the shapes they had when the drag began. */
  dragSketchAll: (dx: number, dy: number, baselines: SketchPath[]) => void;
  /** Replace the sketch selection outright — used by the rubber band. */
  selectSketchMany: (ids: string[], additive?: boolean) => void;
  /** Pick out one leg or one junction of a run. */
  selectSketchPart: (part: EditorState['selectedSketchPart']) => void;
  setSelectedSpan: (span: LineSpan | null) => void;
  /** Turns one კუთხეები corner green (filled by the button) or red. */
  turnCorner: (key: string, green: boolean) => void;
  /**
   * The კუთხეები button: a შიდა კუთხე profile of `height` into every green
   * corner that has none. `missing` when the catalog has no such profile.
   */
  fillInnerCorners: (height: number) => { added: number; missing: boolean };
  /** Put a new junction on an existing leg, at a point already on it. */
  insertSketchVertex: (
    pathId: string,
    index: number,
    at: Point,
    /** carry the pen on from the new junction - false for the წერტილები tool */
    carryPen?: boolean,
  ) => void;
  /** Swing one leg of an open run to an exact bearing, in degrees. */
  setLegAngle: (pathId: string, index: number, deg: number) => void;
  /** Take out the selected junction, joining the two legs it divided. */
  removeSketchVertex: (pathId: string, index: number) => void;
  /** Join a run's last point back to its first, making it a closed outline. */
  closeSketchPath: (pathId: string, closed: boolean) => void;
  /**
   * Set one leg to an exact length, in cm.
   *
   * A wall is specified as 4.27 m, not as a number of grid squares, and no
   * amount of careful dragging gets you there. The rest of the run travels with
   * the leg so the corners it already has survive; a closed room has no free
   * end for the slack to go to, so it is left alone.
   */
  setLegLength: (pathId: string, index: number, cm: number) => void;
  /**
   * Build the formwork for one drawn run, or for every run selected.
   *
   * Takes a list because a layout is rarely one unbroken line — a building is a
   * few runs that happen to meet — and filling them one at a time meant
   * retyping the same thickness and height for each, then adding the summaries
   * up by hand to know what to order.
   */
  fillSketch: (pathIds: string[], spec: SketchFillSpec) => { added: number; warnings: string[] };
  /**
   * Fill with recommendations picked per run (`FillPlan.runs[].key`), as one
   * undo step.
   *
   * Every run in one fill stands the same courses, so the first pick's stack is
   * the job's; a pick for a course height the job does not stand is ignored and
   * that run is filled the usual way, as is any run with no pick at all.
   */
  applyFillVariants: (
    pathIds: string[],
    spec: SketchFillSpec,
    picks: Array<{ runKey: string; variant: Variant }>,
  ) => { added: number; warnings: string[] };
  /**
   * Build a layout solver variant: its pieces in, and - when it replaces what
   * stood on the lines - the old ones out, as one undo step.
   */
  applyLayout: (add: Piece[], remove: string[]) => { added: number; removed: number };
}

const DEFAULT_VIEW = { zoom: 1, panX: 40, panY: 40 };

function isDrawingStatus(value: unknown): value is DrawingStatus {
  return value === 'unimportant' || value === 'active' || value === 'finished';
}

function newDoc(name: string, pieces: Piece[] = []): DrawingDoc {
  return {
    id: uid('doc'),
    name,
    // A new drawing is a job until someone says otherwise.
    status: 'active',
    updatedAt: Date.now(),
    pieces,
    sketch: [],
    measures: [],
    projectName: '',
    revision: 'A',
    scale: 50,
  };
}

/** The slice of state that undo/redo restores. */
function snap(s: EditorState): DocSnapshot {
  return {
    materials: s.materials,
    pieces: s.pieces,
    sketch: s.sketch,
    measures: s.measures,
    removedBuiltins: s.removedBuiltins,
  };
}

/**
 * localStorage can throw (quota, private browsing). Swallow the failure and
 * record it so the UI can warn instead of silently losing the user's work.
 */
let onStorageFailure: (message: string) => void = () => {};

const safeStorage = createJSONStorage(() => ({
  getItem: (name: string) => {
    try {
      return localStorage.getItem(name);
    } catch {
      return null;
    }
  },
  setItem: (name: string, value: string) => {
    try {
      localStorage.setItem(name, value);
    } catch (e) {
      const quota = e instanceof DOMException && e.name === 'QuotaExceededError';
      onStorageFailure(
        quota
          ? 'ავტოშენახვა ვერ მოხერხდა - ბრაუზერის მეხსიერება გადაივსო. გააკეთე ექსპორტი და წაშალე ძველი ნახაზები.'
          : 'ავტოშენახვა ვერ მოხერხდა. გააკეთე ექსპორტი, რომ სამუშაო არ დაიკარგოს.',
      );
    }
  },
  removeItem: (name: string) => {
    try {
      localStorage.removeItem(name);
    } catch {
      /* ignore */
    }
  },
}));

/**
 * Upgrades preferences saved by an older version. Exported so the upgrade can
 * be tested directly, without persisting a store.
 *
 * Above `create()` for the same reason as `BUILTIN_SIZE_FIXES`: rehydration
 * calls it while the store is still being built.
 */
export function migratePersisted(persisted: unknown, version = PERSIST_VERSION): Partial<EditorState> {
  type Legacy = Partial<EditorState> & { showDims?: boolean; dimMode?: string };
  const state = persisted as Legacy | undefined;
  if (!state) return {};
  let next: Legacy = state;

  // v3 offered 10 cm and 25 cm grid steps. The panels are 30/45/60/75/90,
  // whose common module is 15: a 25 cm grid lands one of those five on a
  // grid line and 10 lands three, so both spent most of their time
  // pulling panels off the joints they were meant to butt against. The
  // 1 cm step went the same way later, for the opposite reason — it put
  // nothing on a joint and produced legs like 180.2. Anyone still on one
  // of them moves to the nearest step the catalog divides into.
  const remap: Record<number, number> = { 1: DRAW_STEP_CM, 10: 15, 25: 30 };
  const step = next.snapStep;
  if (typeof step === 'number' && remap[step]) {
    next = { ...next, snapStep: remap[step] };
  }

  // v4's on/off lengths switch and v5's three modes both become the master
  // switch and the per-kind table. Off stays off, "all" stays every length,
  // everyone else gets the default table.
  if (next.lengthVisibility === undefined) {
    const { showDims, dimMode, ...rest } = next;
    const old = dimMode ?? (showDims === false ? 'off' : undefined);
    next = {
      ...rest,
      showLengths: old !== 'off',
      lengthVisibility:
        old === 'all'
          ? (Object.fromEntries(LENGTH_KINDS.map((k) => [k, 'always'])) as Record<
              LengthKind,
              LengthVisibility
            >)
          : { ...DEFAULT_LENGTH_VISIBILITY },
    };
  }

  if (next.inspectorTab !== undefined) {
    next = { ...next, inspectorTab: normalizeInspectorTab(next.inspectorTab) };
  }

  // v7: the ჭანჭიკები are found by themselves now and start hidden - every
  // eye off once, whatever was on before (the user, 2026-12-12).
  if (version < 7) next = { ...next, ...BOLT_EYES_HIDDEN };
  return next;
}

/**
 * A saved inspector tab that still exists, or რეკომენდაცია.
 *
 * The დეტალები tab was folded into რეკომენდაცია and ნაშთი moved out to its own
 * window, so a tab saved before either change names nothing - and the panel
 * opened with no tab and an empty body. Applied in `merge` as well as here:
 * `migrate` only runs when the persist version changes, and these tabs went
 * away without one.
 */
export function normalizeInspectorTab(value: unknown): InspectorTab {
  return value === 'recommend' || value === 'corners' || value === 'bom' || value === 'inventory' ? value : 'recommend';
}

/** The rules this browser last had, so the counts hold before the server answers. */
const initialRules: CalcRules = readLocalRules();
setCalcRules(initialRules);

export const useEditorStore = create<EditorState>()(
  persist(
    (set, get) => {
      /**
       * Take a set of დათვლა rules: the counting functions read them from
       * calcRules.ts, and a new materials array makes every list, total and
       * sheet that is worked out from the catalog work itself out again.
       */
      const takeRules = (rules: CalcRules) => {
        setCalcRules(rules);
        writeLocalRules(rules);
        set((s) => ({ calcRules: rules, materials: [...s.materials] }));
      };
      /** Mirror the working pieces and sketch back into the active document. */
      const syncDoc = (s: EditorState, patch: Partial<EditorState>): Partial<EditorState> => {
        if (!patch.pieces && !patch.sketch && !patch.measures) return patch;
        const pieces = patch.pieces ?? s.pieces;
        const sketch = patch.sketch ?? s.sketch;
        const measures = patch.measures ?? s.measures;
        return {
          ...patch,
          documents: s.documents.map((d) =>
            d.id === s.activeDocId
              ? { ...d, pieces, sketch, measures, updatedAt: Date.now() }
              : d,
          ),
        };
      };

      /**
       * A viewer's edit to the drawing never reaches the screen (the test
       * report, 2026-12-17, S1): the server refuses the save, so a move or a
       * delete that showed anyway was a drawing that does not exist, and a
       * reload asked "Leave site?". Pieces, lines and measured lines are
       * dropped from the patch; everything else (selection, view) goes through.
       */
      const readOnlyGuard = (patch: Partial<EditorState>): Partial<EditorState> => {
        if (!drawingReadOnly || (!patch.pieces && !patch.sketch && !patch.measures)) return patch;
        const { pieces: _p, sketch: _k, measures: _m, ...rest } = patch;
        const now = Date.now();
        if (now - readOnlyToldAt > 4000) {
          readOnlyToldAt = now;
          rest.toast = 'მხოლოდ ნახვა - ამ ნახაზს ვერ შეცვლი.';
        }
        return rest;
      };

      /** Mutation without a history entry (used for live dragging). */
      const apply = (fn: (s: EditorState) => Partial<EditorState>) =>
        set((s) => syncDoc(s, readOnlyGuard(fn(s))));

      /**
       * Mutation that starts a new undo step.
       *
       * An action with nothing to do returns `{}`, and that must stay nothing: it
       * used to push an empty undo step and clear redo, so a Delete with nothing
       * selected quietly threw away every step that could have been redone.
       * Opening a step deliberately, for a drag, is `beginDrag`'s job.
       */
      const commit = (fn: (s: EditorState) => Partial<EditorState>) =>
        set((s) => {
          const patch = readOnlyGuard(fn(s));
          if (!Object.keys(patch).length) return {};
          // Only the "you can't" toast left: no undo step for an edit not made.
          if (Object.keys(patch).length === 1 && 'toast' in patch) return patch;
          // Every piece that is new on the drawing - whatever put it there -
          // is "fresh": nothing is worked out for it until the ჭანჭიკები
          // menu's reset (see Piece.fresh). The reset itself is the exception.
          // Not any more (the user, 2026-12-12): everything is worked out as it
          // is drawn - see lib/autoBolts.ts. An automatic ჭანჭიკი moved or
          // turned by hand becomes the person's own.
          if (patch.pieces) {
            patch.pieces = claimMoved(s.pieces, patch.pieces, new Map(s.materials.map((m) => [m.id, m])));
          }
          return {
            ...syncDoc(s, patch),
            past: [...s.past, snap(s)].slice(-HISTORY_LIMIT),
            future: [],
          };
        });

      const snapPoint = (s: EditorState, x: number, y: number) => ({
        x: snapValue(x, s.snapStep, s.snap),
        y: snapValue(y, s.snapStep, s.snap),
      });

      const firstDoc = newDoc('ნახაზი 1');

      return {
        materials: withCompanyWeights(SEED_MATERIALS).materials,
        pieces: [],
        sketch: [],
        measures: [],
        selectedSketchIds: [],
        selectedSketchPart: null,
        selectedSpan: null,
        cornerColors: {},
        tool: 'select',
        dotCut: false,
        measureFirst: null,
        measureReopened: null,
        selectedMeasureId: null,
        selectedMark: null,
        foundMaterialIds: [],
        penPerimeter: 'free',
        penPoints: [],
        penRedo: [],
        removedBuiltins: [],
        documents: [firstDoc],
        activeDocId: firstDoc.id,
        warehouses: [{ ...DEFAULT_WAREHOUSE }],
        // With a server, nothing here is real until it has been loaded.
        dataLoaded: !isConfigured,

        past: [],
        future: [],

        ...DEFAULT_VIEW,
        stageW: 1000,
        stageH: 700,

        snap: true,
        snapStep: DRAW_STEP_CM,
        moveMode: 'grid',
        edgeSnap: true,
        orthoLock: true,
        showLengths: true,
        lengthVisibility: { ...DEFAULT_LENGTH_VISIBILITY },
        pdfVisibility: { ...DEFAULT_PDF_VISIBILITY },
        pdfSizes: { ...DEFAULT_PDF_SIZES },
        calcRules: initialRules,
        calcRulesSaved: null,
        pdfSheet: 'A4',
        pdfScale: 0,
        jsonExport: { ...DEFAULT_JSON_EXPORT },
        showNames: true,
        forceLabels: false,
        showOverlaps: true,
        showContacts: true,
        viewMode: '2d',
        surfaceView: 'plan',
        hiddenLines: 'hide',
        // Start folded on a phone-ish window so the canvas is usable at all.
        paletteOpen: typeof window === 'undefined' || window.innerWidth > 900,
        paletteHidden: [],
        paletteOrder: [],
        inspectorOpen: typeof window === 'undefined' || window.innerWidth > 1100,
        inspectorTab: 'bom',
        showGaps: false,
        // Found by themselves, hidden until their eye is turned on (the user,
        // 2026-12-12) - see BOLT_EYES_HIDDEN.
        showBolts: true,
        ...BOLT_EYES_HIDDEN,
        materialScale: {},
        objectVisibility: normalizeObjectVisibility(undefined),
        templateEdit: null,
        panelDepth: DEFAULT_PANEL_DEPTH_CM,
        simpleMode: false,
        fillDefaults: { height: 300, includeCorners: true },
        layoutFilters: { ...DEFAULT_LAYOUT_FILTERS, ...EDITOR_LAYOUT_FILTERS },
        wallThickness: null,
        tourSeen: false,
        showSketch: true,
        measureStyle: { ...DEFAULT_MEASURE_STYLE },

        selectedIds: [],
        clipboard: [],
        paletteQuery: '',
        dialog: null,
        toast: null,
        storageError: null,
        guideX: null,
        guideY: null,
        draggingMaterialId: null,
        recommendPreview: null,
        underlay: null,

        // ── data ──────────────────────────────────────────────────────────
        /**
         * Adopt the server's data wholesale.
         *
         * Gaps are filled rather than left empty so a brand-new project is
         * usable immediately: no warehouse means the default store, no catalog
         * means the built-in Du materials, no drawings means one blank sheet.
         * Whatever is filled in here is pushed up by the next sync, so the
         * server ends up holding it too.
         */
        hydrateFromServer: (snapshot, options) =>
          set((s) => {
            const materials = snapshot.materials.length
              ? [...snapshot.materials]
              : createSeedMaterials();
            applySizeFixes(materials);
            retireBuiltins(materials);
            // The built-in catalog always exists (the user, 2026-11-04): one
            // deleted, or lost when a spreadsheet replaced the catalog, comes
            // back - the გარე კუთხე 300 had - and is uploaded with the next save.
            if (options?.restoreBuiltins) {
              const have = new Set(materials.map((m) => m.id));
              for (const seed of createSeedMaterials()) if (!have.has(seed.id)) materials.push(seed);
            }

            const warehouses = snapshot.warehouses.length
              ? snapshot.warehouses
              : [{ ...DEFAULT_WAREHOUSE }];

            const documents = snapshot.documents.length
              ? retiredDocuments(snapshot.documents)
              : [newDoc('ნახაზი 1')];

            // Stay on the same drawing across a reload where possible.
            const active =
              documents.find((d) => d.id === s.activeDocId) ?? documents[0];

            return {
              materials,
              warehouses,
              documents,
              activeDocId: active.id,
              pieces: active.pieces,
              sketch: active.sketch,
              measures: active.measures ?? [],
              removedBuiltins: [],
              dataLoaded: true,
              selectedIds: [],
              selectedSketchIds: [],
              selectedSketchPart: null,
              penPoints: [],
              measureFirst: null,
              selectedMeasureId: null,
              past: [],
              future: [],
            };
          }),

        markLoadedOffline: () => set({ dataLoaded: true }),

        // ── view ──────────────────────────────────────────────────────────
        setStageSize: (w, h) => set({ stageW: w, stageH: h }),
        setPan: (panX, panY) => set({ panX, panY }),

        /**
         * Zoom around a fixed screen point: keep the world point under the
         * cursor in place by re-deriving pan from `screen = world * zoom + pan`.
         */
        zoomAt: (factor, screenX, screenY) =>
          set((s) => {
            const zoom = clampZoom(s.zoom * factor);
            const wx = (screenX - s.panX) / s.zoom;
            const wy = (screenY - s.panY) / s.zoom;
            return { zoom, panX: screenX - wx * zoom, panY: screenY - wy * zoom };
          }),

        zoomBy: (factor) => {
          const { stageW, stageH, zoomAt } = get();
          zoomAt(factor, stageW / 2, stageH / 2);
        },

        fitToContent: () =>
          set((s) => {
            const byId = new Map(s.materials.map((m) => [m.id, m]));
            // In an elevation the model sits above the ground line, at negative
            // surface y — the plan's bounds would frame empty floor.
            const b = projectedContentBounds(s.pieces, byId, s.surfaceView);
            if (!b) return { ...DEFAULT_VIEW };
            const pad = 60;
            const zoom = Math.min(
              MAX_ZOOM,
              Math.max(
                MIN_ZOOM,
                Math.min((s.stageW - 2 * pad) / b.w, (s.stageH - 2 * pad) / b.h),
              ),
            );
            return {
              zoom,
              panX: pad - b.x * zoom + (s.stageW - 2 * pad - b.w * zoom) / 2,
              panY: pad - b.y * zoom + (s.stageH - 2 * pad - b.h * zoom) / 2,
            };
          }),

        findPieces: (ids) => {
          set((s) => {
            const want = new Set(ids);
            const found = s.pieces.filter((p) => want.has(p.id));
            if (!found.length) return {};
            const byId = new Map(s.materials.map((m) => [m.id, m]));
            const b = projectedContentBounds(found, byId, s.surfaceView);
            const view: Partial<EditorState> = {};
            if (b) {
              const pad = 90;
              // Not closer than 2x: a single disc framed alone fills the screen.
              const zoom = Math.min(
                2,
                MAX_ZOOM,
                Math.max(MIN_ZOOM, Math.min((s.stageW - 2 * pad) / Math.max(b.w, 1), (s.stageH - 2 * pad) / Math.max(b.h, 1))),
              );
              view.zoom = zoom;
              view.panX = pad - b.x * zoom + (s.stageW - 2 * pad - b.w * zoom) / 2;
              view.panY = pad - b.y * zoom + (s.stageH - 2 * pad - b.h * zoom) / 2;
            }
            return { ...view, selectedIds: found.map((p) => p.id), selectedSketchIds: [] };
          });
        },

        toggleFound: (materialId) => {
          const s = get();
          if (s.foundMaterialIds.includes(materialId)) {
            set({ foundMaterialIds: s.foundMaterialIds.filter((id) => id !== materialId) });
            return;
          }
          // Lit only: the view stays where it is (the user, 2026-12-06 - the
          // jump to the found parts was unwanted), and nothing is selected, so
          // the next click elsewhere does not put it out.
          set({ foundMaterialIds: [...s.foundMaterialIds, materialId] });
        },
        clearFound: () => set({ foundMaterialIds: [] }),

        resetView: () => set({ ...DEFAULT_VIEW }),

        // ── selection ─────────────────────────────────────────────────────
        select: (id) =>
          set(id ? { selectedIds: [id], selectedMeasureId: null, selectedMark: null } : { selectedIds: [], selectedMark: null }),
        selectMark: (mark) =>
          set(
            mark
              ? { selectedMark: mark, selectedIds: [], selectedSketchIds: [], selectedMeasureId: null }
              : { selectedMark: null },
          ),
        toggleSelect: (id) =>
          set((s) => ({
            selectedIds: s.selectedIds.includes(id)
              ? s.selectedIds.filter((x) => x !== id)
              : [...s.selectedIds, id],
          })),
        // Also the "clear everything" path (Escape, a press on empty surface,
        // the rubber band), so a picked measured line lets go here too.
        setSelection: (ids) => set({ selectedIds: ids, selectedMeasureId: null, selectedMark: null }),
        // Everything means everything: the layout is part of the drawing, and
        // "select all, move it over" is the commonest reason to want either.
        selectAll: () =>
          set((s) => {
            const byId = new Map(s.materials.map((m) => [m.id, m]));
            return {
              // Not the ჭანჭიკები hidden from the plan - nothing unseen is selected.
              selectedIds: s.pieces
                .filter((p) => {
                  const m = byId.get(p.materialId);
                  if (!m) return true;
                  if (p.hidden) return false;
                  const kind = boltKindOf(m);
                  // Nor anything hidden from the plan in პარამეტრები.
                  return kind ? s.boltsShown[kind] : isMaterialShown(s.objectVisibility, m);
                })
                .map((p) => p.id),
              selectedSketchIds: s.sketch.map((k) => k.id),
              selectedSketchPart: null,
            };
          }),

        // ── pieces ────────────────────────────────────────────────────────
        /**
         * Places a piece at exactly the given world position. Snapping is the
         * caller's job (see `dropPosition` in StageCanvas) so that the drop
         * preview and the placed piece can never disagree.
         */
        addPiece: (materialId, worldX, worldY, worldZ = 0, rot = 0) => {
          commit((s) => {
            if (!s.materials.some((m) => m.id === materialId)) return {};
            const piece: Piece = {
              id: uid(),
              materialId,
              x: worldX,
              y: worldY,
              rot,
              z: Math.max(0, worldZ),
            };
            // A kind hidden from the plan comes back on for the one just put
            // down: placing something you then cannot see looks like nothing
            // happened, and invites placing it again.
            const m = s.materials.find((mm) => mm.id === materialId)!;
            const hidden = !boltKindOf(m) && !isMaterialShown(s.objectVisibility, m);
            return {
              pieces: [...s.pieces, piece],
              selectedIds: [piece.id],
              // The new piece alone: a line left picked from before was
              // dragged along with it, and the wall moved by accident.
              selectedSketchIds: [],
              selectedSketchPart: null,
              selectedSpan: null,
              ...(hidden
                ? {
                    objectVisibility: {
                      ...s.objectVisibility,
                      materials: { ...s.objectVisibility.materials, [materialId]: true },
                    },
                  }
                : {}),
            };
          });
          // A პანელის ბეტონზე სამაგრი is always counted; one put down while
          // they are hidden brings them back into view.
          const s = get();
          const m = s.materials.find((mm) => mm.id === materialId);
          if (m && isPanelHolder(m) && !s.boltsShown.holders) {
            set({ boltsShown: { ...s.boltsShown, holders: true }, showBolts: true });
          }
          // Nothing else. A ვოლერი or a 40 სმ head put down by hand used to
          // switch its whole kind on, and with it every worked-out one -
          // walers appeared behind every lone panel (the user, 2026-12-05:
          // placing by hand never adds anything; only ავტომატურად თავიდან
          // დასმა does). A hand-placed one is counted whether its kind is on
          // or not - see `fullHeadTotals`, `walerTotals` callers and
          // `kindSpots`.
        },

        setSelectedAuto: (auto) =>
          commit((s) => {
            const picked = new Set(s.selectedIds);
            return {
              pieces: s.pieces.map((p) => {
                if (!picked.has(p.id) || !!p.auto === auto) return p;
                if (auto) return { ...p, auto: true as const };
                const { auto: _auto, ...rest } = p;
                return rest;
              }),
            };
          }),

        setSelectedHidden: (hidden) =>
          commit((s) => {
            const picked = new Set(s.selectedIds);
            return {
              pieces: s.pieces.map((p) => {
                if (!picked.has(p.id) || !!p.hidden === hidden) return p;
                if (hidden) return { ...p, hidden: true as const };
                const { hidden: _h, ...rest } = p;
                return rest;
              }),
            };
          }),

        setDraggingMaterial: (materialId) => set({ draggingMaterialId: materialId }),

        /** Opens an undo step before a drag; the drag itself does not commit. */
        beginDrag: () =>
          set((s) => {
            // A dragged automatic ჭანჭიკი is the person's own from here on.
            const byId = new Map(s.materials.map((m) => [m.id, m]));
            const pieces = claimAutoBolts(s.pieces, new Set(s.selectedIds), byId);
            return {
              ...(pieces === s.pieces ? {} : syncDoc(s, { pieces })),
              past: [...s.past, snap(s)].slice(-HISTORY_LIMIT),
              future: [],
            };
          }),

        /**
         * Live drag on the surface, whichever view it is showing.
         *
         * `baseline` is the piece list as it was when the drag started, so the
         * delta always applies to the original positions and repeated snapping
         * cannot creep.
         *
         * The snapping runs entirely in surface coordinates and only becomes
         * world movement at the very end. That is what lets one path serve all
         * three views — and it means edge snapping, which is what actually
         * makes panels butt together, works in an elevation too: courses land
         * on each other instead of near each other.
         */
        moveSelectionBy: (duCm, dvCm, baseline, sketchBaseline, freehand) =>
          apply((s) => {
            const selected = new Set(s.selectedIds);
            const origin = new Map(baseline.map((p) => [p.id, p]));
            const byId = new Map(s.materials.map((m) => [m.id, m]));
            const view = s.surfaceView;

            // 1. grid snap, applied to the drag delta so repeated snapping
            //    cannot creep away from the original positions. Only used where
            //    nothing better is in reach — see below.
            //    Snapped so the selection's EDGE lands on a grid line, not by the
            //    step from wherever it was: a piece that started off the grid -
            //    placed by eye, or drawn a centimetre thicker since (პარამეტრები)
            //    - used to stay off it however it was dragged, its sides between
            //    the squares (the user, 2026-11-04).
            const onGrid = s.snap && !freehand;
            const picked = baseline.filter((p) => selected.has(p.id));
            let gridDu = snapValue(duCm, s.snapStep, onGrid);
            let gridDv = snapValue(dvCm, s.snapStep, onGrid);
            if (onGrid && picked.length) {
              const { u0, v0 } = gridAnchor(picked, byId, view);
              if (Number.isFinite(u0) && Number.isFinite(v0)) {
                gridDu = snapValue(u0 + duCm, s.snapStep, true) - u0;
                gridDv = snapValue(v0 + dvCm, s.snapStep, true) - v0;
              }
            }

            /**
             * A კონექტორი on its own goes from joint to joint.
             *
             * It sits ON the seam between two pieces, so lining its box up with
             * their edges - what the edge snap below does - would put it beside
             * the joint rather than on it. Its middle snaps to the nearest joint
             * in reach instead, and moves on the grid where there is none.
             */
            const alone = baseline.filter((p) => selected.has(p.id));
            const cm = alone.length === 1 ? byId.get(alone[0].materialId) : undefined;
            /**
             * A შტირი stack - the rods one above the other at one spot, which
             * is one thing on the plan - goes from rod spot to rod spot, turned
             * to run across the wall it lands in and as many high as that wall
             * takes (see `findRods`, `rodsUpHeight`). Loose, it moves on the
             * grid as it was picked up.
             */
            const lifted = baseline.filter((p) => selected.has(p.id));
            const rm = lifted.length ? byId.get(lifted[0].materialId) : undefined;
            /** ქანჩი + დისკო the same way: from rod end to rod end, one for every rod up it, facing out. */
            if (
              view === 'plan' &&
              !freehand &&
              rm &&
              isFitting(rm) &&
              !sketchBaseline?.length &&
              rodStackOf(lifted[0], lifted, byId).length === lifted.length
            ) {
              const centre = pieceCentre(lifted[0], rm);
              const others = s.pieces.filter((p) => !selected.has(p.id));
              const now = s.pieces.filter((p) => selected.has(p.id)).map((p) => p.id);
              const end = snapNut(
                { x: centre.x + duCm, y: centre.y + dvCm },
                others,
                byId,
                CONNECTOR_SNAP_PX / s.zoom,
              );
              const stack = end
                ? fittingStack(rm, end, now, uid)
                : lifted.map((p) => ({ ...p, x: p.x + gridDu, y: p.y + gridDv }));
              return {
                guideX: null,
                guideY: null,
                pieces: [...others, ...stack],
                selectedIds: stack.map((p) => p.id),
              };
            }
            /**
             * A პანელის ბეტონზე სამაგრი sticks to the panel it is brought up to
             * (the user, 2026-11-07): square on the nearest face, its end on it,
             * turned to run out on the side it came from - the way a დგარი is
             * stood on a face (`snapPost`). Loose, it moves on the grid.
             */
            if (
              view === 'plan' &&
              !freehand &&
              rm &&
              isPanelHolder(rm) &&
              lifted.length === 1 &&
              !sketchBaseline?.length
            ) {
              const centre = pieceCentre(lifted[0], rm);
              const others = s.pieces.filter((p) => !selected.has(p.id));
              const spot = snapPost(
                { x: centre.x + duCm, y: centre.y + dvCm },
                rm,
                others,
                byId,
                holderReach(s.zoom),
                s.snap ? s.snapStep : 0,
              );
              const moved = spot
                ? { ...lifted[0], x: spot.x, y: spot.y, rot: spot.rot }
                : { ...lifted[0], x: lifted[0].x + gridDu, y: lifted[0].y + gridDv };
              return { guideX: null, guideY: null, pieces: [...others, moved] };
            }
            /**
             * A დგარი და თავი sticks to the panel face it is brought up to, as
             * when it is dropped (`snapPost`); loose, it moves on the grid.
             */
            if (view === 'plan' && !freehand && rm && rm.category === 'post' && lifted.length === 1 && !sketchBaseline?.length) {
              const others = s.pieces.filter((p) => !selected.has(p.id));
              const head = pieceCentre(lifted[0], rm);
              const spot = snapPost(
                { x: head.x + duCm, y: head.y + dvCm },
                rm,
                others,
                byId,
                // From its middle: the head is half its reach nearer the face.
                Math.max(40, 60 / s.zoom) + planH(rm) / 2,
                s.snap ? s.snapStep : 0,
              );
              const moved = spot
                ? { ...lifted[0], x: spot.x, y: spot.y, rot: spot.rot }
                : { ...lifted[0], x: lifted[0].x + gridDu, y: lifted[0].y + gridDv };
              return { guideX: null, guideY: null, pieces: [...others, moved] };
            }
            /**
             * A ნიანგი or ბაყაყი goes from place to place along the faces: the
             * nearest the rule names, turned onto the back of the face. Loose,
             * it moves on the grid.
             */
            if (view === 'plan' && !freehand && rm && lifted.length === 1 && !sketchBaseline?.length) {
              const kind = isCrocodile(rm) ? 'crocodiles' : isFrog(rm) ? 'frogs' : null;
              if (kind) {
                const centre = pieceCentre(lifted[0], rm);
                const others = s.pieces.filter((p) => !selected.has(p.id));
                const spot = snapClamp(
                  { x: centre.x + duCm, y: centre.y + dvCm },
                  rm,
                  others,
                  byId,
                  kind,
                  holderReach(s.zoom),
                  s.sketch,
                );
                const moved = spot
                  ? { ...lifted[0], x: spot.x - planW(rm) / 2, y: spot.y - planH(rm) / 2, rot: spot.rot, z: spot.z }
                  : { ...lifted[0], x: lifted[0].x + gridDu, y: lifted[0].y + gridDv };
                return { guideX: null, guideY: null, pieces: [...others, moved] };
              }
            }
            /** ჩამკეტი fix too: from joint to joint, as many as the joint takes. */
            if (
              view === 'plan' &&
              !freehand &&
              rm &&
              isLatch(rm) &&
              !sketchBaseline?.length &&
              rodStackOf(lifted[0], lifted, byId).length === lifted.length
            ) {
              const centre = pieceCentre(lifted[0], rm);
              const others = s.pieces.filter((p) => !selected.has(p.id));
              const now = s.pieces.filter((p) => selected.has(p.id)).map((p) => p.id);
              const spot = snapLatch({ x: centre.x + duCm, y: centre.y + dvCm }, others, byId, CONNECTOR_SNAP_PX / s.zoom);
              const stack = spot
                ? latchStack(rm, spot, now, uid)
                : lifted.map((p) => ({ ...p, x: p.x + gridDu, y: p.y + gridDv }));
              return {
                guideX: null,
                guideY: null,
                pieces: [...others, ...stack],
                selectedIds: stack.map((p) => p.id),
              };
            }
            if (
              view === 'plan' &&
              !freehand &&
              rm &&
              isRod(rm) &&
              !sketchBaseline?.length &&
              rodStackOf(lifted[0], lifted, byId).length === lifted.length
            ) {
              const centre = pieceCentre(lifted[0], rm);
              // The stack may have grown or shrunk on a spot earlier in this
              // drag, so what is selected now is what gets re-laid.
              const others = s.pieces.filter((p) => !selected.has(p.id));
              const now = s.pieces.filter((p) => selected.has(p.id)).map((p) => p.id);
              const spot = snapRod(
                { x: centre.x + duCm, y: centre.y + dvCm },
                others,
                byId,
                CONNECTOR_SNAP_PX / s.zoom,
              );
              const stack = spot
                ? rodStack(rm, spot, now, uid)
                : lifted.map((p) => ({ ...p, x: p.x + gridDu, y: p.y + gridDv }));
              return {
                guideX: null,
                guideY: null,
                pieces: [...others, ...stack],
                selectedIds: stack.map((p) => p.id),
              };
            }
            if (view === 'plan' && !freehand && cm && isConnector(cm) && !sketchBaseline?.length) {
              const base = alone[0];
              const centre = pieceCentre(base, cm);
              const others = s.pieces.filter((p) => p.id !== base.id);
              const hit = snapConnector(
                { x: centre.x + duCm, y: centre.y + dvCm },
                others,
                byId,
                CONNECTOR_SNAP_PX / s.zoom,
              );
              const x = hit ? hit.x - planW(cm) / 2 : base.x + gridDu;
              const y = hit ? hit.y - planH(cm) / 2 : base.y + gridDv;
              const z = hit ? hit.z : (base.z ?? 0);
              return {
                guideX: null,
                guideY: null,
                pieces: s.pieces.map((p) => (p.id === base.id ? { ...p, x, y, z } : p)),
              };
            }

            /**
             * 2. edge snap: line the selection up with a piece already placed.
             *
             * Measured from where the pointer actually is, not from where the
             * grid has just put it, and it WINS the axis it catches on.
             *
             * It used to be a nudge applied on top of grid snapping, and that
             * worked by luck: panels are 30 to 90 in fifteens, so the grid left
             * them within a few millimetres of flush and the nudge finished the
             * job. Nothing else in the system is on the grid. A corner profile
             * has a 24 cm leg standing off a 9 cm panel, and the faces it has to
             * meet sit 10 and 19 either side of a centreline — so the grid drags
             * it up to half a step away from where it belongs and the nudge
             * cannot reach back. Corners could be aligned only by eye, one pixel
             * at a time, which is what a snap is supposed to spare you.
             *
             * Object beats grid is what every drawing tool does, and it is the
             * right way round: the grid is a convenience, another piece's edge
             * is the answer.
             */
            let guideX: number | null = null;
            let guideY: number | null = null;
            let snapDu: number | null = null;
            let snapDv: number | null = null;

            if (s.edgeSnap && !freehand) {
              const shift = unprojectDelta(duCm, dvCm, view);
              /**
               * The faces a piece presents, as lines to align on.
               *
               * A corner profile's legs are inside its bounding box, and they
               * are what has to finish up flush — with a panel, or with the leg
               * of the corner across from it. Aligning by the box alone works
               * from two sides of an L and is impossible from the other two.
               */
              const snapLines = (rect: ReturnType<typeof projectPiece>, m: Material, rot: number) => {
                const bands = faceBands(rect, m, rot, isElevation(view));
                if (!bands?.length) return {};
                const xLines: number[] = [];
                const yLines: number[] = [];
                for (const b of bands) {
                  if (b.axis === 'v') xLines.push(b.from, b.to);
                  else yLines.push(b.from, b.to);
                }
                return { xLines, yLines };
              };

              const movingRects = baseline
                .filter((p) => selected.has(p.id))
                .map((p) => {
                  const m = byId.get(p.materialId);
                  if (!m) return null;
                  const moved: Piece = {
                    ...p,
                    x: p.x + shift.dx,
                    y: p.y + shift.dy,
                    z: (p.z ?? 0) + shift.dz,
                  };
                  const rect = projectPiece(moved, m, view);
                  return { ...rect, ...snapLines(rect, m, p.rot) };
                })
                .filter((r): r is NonNullable<typeof r> => r !== null);

              const movingBox = unionRect(movingRects);
              if (movingBox) {
                const targets = s.pieces
                  .filter((p) => !selected.has(p.id))
                  .map((p) => {
                    const m = byId.get(p.materialId);
                    if (!m) return null;
                    const rect = projectPiece(p, m, view);
                    return { ...rect, ...snapLines(rect, m, p.rot) };
                  })
                  .filter((r): r is NonNullable<typeof r> => r !== null);

                // The drawn layout snaps too. This is the whole point of
                // keeping the sketch: a panel butts to the line the wall was
                // set out on, so the formwork lands on the layout rather than
                // near it. Plan only — the lines are a plan, and in an
                // elevation their coordinates mean something else entirely.
                if (view === 'plan' && s.showSketch) {
                  // Never the lines travelling WITH the selection: they are a
                  // frame behind it, so a panel whose face is on one caught it
                  // every frame and could only slide along it - the "it only
                  // moves up and down" drag (the user, 2026-11-16).
                  const carriedIds = new Set((sketchBaseline ?? []).map((k) => k.id));
                  targets.push(...sketchSnapTargets(s.sketch.filter((k) => !carriedIds.has(k.id))));
                }

                // In cm, but held at a constant number of screen pixels so the
                // pull feels the same however far in you are zoomed.
                const snapResult = computeEdgeSnap(movingBox, targets, EDGE_SNAP_PX / s.zoom);
                // An axis that caught takes the raw drag plus its correction,
                // landing exactly on the edge it found. An axis that caught
                // nothing falls back to the grid.
                if (snapResult.guideX !== null) snapDu = duCm + snapResult.dx;
                if (snapResult.guideY !== null) snapDv = dvCm + snapResult.dy;
                guideX = snapResult.guideX;
                guideY = snapResult.guideY;
              }
            }

            const move = unprojectDelta(snapDu ?? gridDu, snapDv ?? gridDv, view);

            /**
             * The drawn layout comes along, on the same delta the pieces got.
             *
             * Plan only: in an elevation the lines are not what is on screen,
             * and a delta that means "sideways and up" there would move them
             * somewhere that has nothing to do with the drag.
             */
            const carried =
              sketchBaseline?.length && !isElevation(view)
                ? (() => {
                    const was = new Map(sketchBaseline.map((k) => [k.id, k]));
                    return {
                      sketch: s.sketch.map((k) => {
                        const base = was.get(k.id);
                        return base ? translatePath(base, move.dx, move.dy) : k;
                      }),
                    };
                  })()
                : null;

            return {
              ...carried,
              guideX,
              guideY,
              pieces: s.pieces.map((p) => {
                if (!selected.has(p.id)) return p;
                const base = origin.get(p.id) ?? p;
                return {
                  ...p,
                  x: base.x + move.dx,
                  y: base.y + move.dy,
                  // Nothing sits below the slab it is poured on.
                  z: Math.max(0, (base.z ?? 0) + move.dz),
                };
              }),
            };
          }),

        /**
         * Live drag from the 3D view.
         *
         * Deliberately simpler than `moveSelectionBy`: no edge snapping. That
         * aid works off a tolerance in 2D screen pixels and lines up bounding
         * boxes in plan, neither of which means anything while orbiting in 3D.
         * The grid still applies, per axis, against the drag baseline so
         * repeated snapping cannot creep.
         *
         * Elevation is clamped at the ground — formwork does not hang in a pit,
         * and a piece dragged below zero would vanish under the grid.
         */
        moveSelectionSpatially: (dxCm, dyCm, dzCm, baseline) =>
          apply((s) => {
            const selected = new Set(s.selectedIds);
            if (!selected.size) return {};
            const origin = new Map(baseline.map((p) => [p.id, p]));
            const gridDx = snapValue(dxCm, s.snapStep, s.snap);
            const gridDy = snapValue(dyCm, s.snapStep, s.snap);
            const gridDz = snapValue(dzCm, s.snapStep, s.snap);

            return {
              pieces: s.pieces.map((p) => {
                if (!selected.has(p.id)) return p;
                const base = origin.get(p.id) ?? p;
                return {
                  ...p,
                  x: base.x + gridDx,
                  y: base.y + gridDy,
                  z: Math.max(0, (base.z ?? 0) + gridDz),
                };
              }),
            };
          }),

        endDrag: () => set({ guideX: null, guideY: null }),

        setPosition: (x, y) =>
          commit((s) => {
            if (s.selectedIds.length !== 1) return {};
            const id = s.selectedIds[0];
            return { pieces: s.pieces.map((p) => (p.id === id ? { ...p, x, y } : p)) };
          }),

        setElevation: (zCm) =>
          commit((s) => {
            const selected = new Set(s.selectedIds);
            if (!selected.size) return {};
            const z = Math.max(0, zCm);
            return {
              pieces: s.pieces.map((p) => (selected.has(p.id) ? { ...p, z } : p)),
            };
          }),

        /**
         * Relative, so a selection spanning several courses keeps its spacing
         * instead of collapsing onto one level.
         */
        nudgeElevation: (dzCm) =>
          commit((s) => {
            const selected = new Set(s.selectedIds);
            if (!selected.size) return {};
            return {
              pieces: s.pieces.map((p) =>
                selected.has(p.id) ? { ...p, z: Math.max(0, (p.z ?? 0) + dzCm) } : p,
              ),
            };
          }),

        /** Arrow keys, in surface centimetres — so they follow the view too. */
        nudgeSelection: (duCm, dvCm, fine = false) =>
          commit((s) => {
            const selected = new Set(s.selectedIds);
            if (!selected.size) return {};
            // On the squares: the selection's edge goes to the NEXT grid line
            // that way, not one step on from where it stands - so a piece put
            // down between the squares is on them after one press, and every
            // press after is exactly one square (the user, 2026-11-16).
            if (s.moveMode === 'grid' && !fine) {
              const byId = new Map(s.materials.map((m) => [m.id, m]));
              const { u0, v0 } = gridAnchor(
                s.pieces.filter((p) => selected.has(p.id)),
                byId,
                s.surfaceView,
              );
              if (Number.isFinite(u0)) duCm = nextGridLine(u0, duCm) - u0;
              if (Number.isFinite(v0)) dvCm = nextGridLine(v0, dvCm) - v0;
            }
            const move = unprojectDelta(duCm, dvCm, s.surfaceView);
            return {
              pieces: s.pieces.map((p) =>
                selected.has(p.id)
                  ? {
                      ...p,
                      x: p.x + move.dx,
                      y: p.y + move.dy,
                      z: Math.max(0, (p.z ?? 0) + move.dz),
                    }
                  : p,
              ),
            };
          }),

        /** Turn the selection by `step` degrees (default a quarter turn). */
        rotateSelected: (step = 90) =>
          commit((s) => {
            const selected = new Set(s.selectedIds);
            if (!selected.size) return {};
            // Each piece turns about its own centre — what a drafter expects
            // when nudging several panels at once — and lands on whole cm.
            const byId = new Map(s.materials.map((m) => [m.id, m]));
            return {
              pieces: s.pieces.map((p) => {
                if (!selected.has(p.id)) return p;
                const m = byId.get(p.materialId);
                return m ? rotatedOnGrid(p, m, p.rot + step) : { ...p, rot: normalizeRot(p.rot + step) };
              }),
            };
          }),

        /** Set an exact angle on the selection, e.g. from the rotation field. */
        setRotation: (deg) =>
          commit((s) => {
            const selected = new Set(s.selectedIds);
            if (!selected.size) return {};
            const rot = normalizeRot(deg);
            const byId = new Map(s.materials.map((m) => [m.id, m]));
            return {
              pieces: s.pieces.map((p) => {
                if (!selected.has(p.id)) return p;
                const m = byId.get(p.materialId);
                return m ? rotatedOnGrid(p, m, rot) : { ...p, rot };
              }),
            };
          }),

        deleteSelected: () =>
          commit((s) => {
            // A worked-out mark is taken off where it stands: its pieces are
            // marked (`Piece.boltsOff`) so it is neither drawn nor counted until
            // ავტომატურად თავიდან დასმა puts it back.
            if (s.selectedMark) {
              const by = new Map<string, string[]>();
              for (const t of s.selectedMark.targets) by.set(t.id, [...(by.get(t.id) ?? []), t.tag]);
              return {
                pieces: s.pieces.map((p) => {
                  const tags = by.get(p.id)?.filter((t) => !p.boltsOff?.includes(t));
                  return tags?.length ? { ...p, boltsOff: [...(p.boltsOff ?? []), ...tags] } : p;
                }),
                selectedMark: null,
              };
            }
            // Delete means "remove what is selected", and a reference line is
            // a thing that can be selected. Two lists rather than one, because
            // everything else about a piece — the bill, the gap check, the
            // inspector — would be wrong if a line could get into `selectedIds`.
            const pieceIds = new Set(s.selectedIds);
            const sketchIds = new Set(s.selectedSketchIds);
            // Only a line that is still there counts as selected.
            const measureId =
              s.selectedMeasureId && s.measures.some((m) => m.id === s.selectedMeasureId)
                ? s.selectedMeasureId
                : null;
            if (!pieceIds.size && !sketchIds.size && !measureId) return {};
            return {
              // An automatic ჭანჭიკი deleted stays deleted (lib/autoBolts.ts).
              pieces: pieceIds.size
                ? rememberGone(s.pieces, pieceIds, new Map(s.materials.map((m) => [m.id, m]))).filter((p) => !pieceIds.has(p.id))
                : s.pieces,
              sketch: sketchIds.size ? s.sketch.filter((k) => !sketchIds.has(k.id)) : s.sketch,
              measures: measureId ? s.measures.filter((m) => m.id !== measureId) : s.measures,
              selectedIds: [],
              selectedSketchIds: [],
              selectedMeasureId: null,
            };
          }),

        duplicateSelected: () =>
          commit((s) => {
            const selected = s.pieces.filter((p) => s.selectedIds.includes(p.id));
            // Drawn lines duplicate too (the user, 2026-12-23): a schema is
            // mostly ხაზვა lines, and a duplicate that only copied pieces did
            // nothing at all to a picked line.
            const lines = s.sketch.filter((k) => s.selectedSketchIds.includes(k.id));
            if (!selected.length && !lines.length) return {};
            let dx: number;
            let dy: number;
            if (lines.length) {
              // A line copied a step or two off its original would read as the
              // other face of a 10 cm wall and the fill would panel the gap -
              // so a copy that holds lines goes clear of the selection, to its
              // right, on the 5 cm drawing grid, ready to be dragged into place.
              const box = duplicateBounds(lines, selected, s.materials);
              dx = Math.ceil((box.maxX - box.minX + DUPLICATE_GAP_CM) / DRAW_STEP_CM) * DRAW_STEP_CM;
              dy = 0;
            } else {
              dx = dy = s.snap ? s.snapStep * 2 : 10;
            }
            const copies = freshTemplateInstances(selected.map((p) => ({
              ...p,
              id: uid(),
              x: p.x + dx,
              y: p.y + dy,
            })));
            const lineCopies: SketchPath[] = lines.map((k) => ({
              ...k,
              id: uid(),
              points: k.points.map((p) => ({ x: p.x + dx, y: p.y + dy })),
            }));
            return {
              pieces: copies.length ? [...s.pieces, ...copies] : s.pieces,
              sketch: lineCopies.length ? [...s.sketch, ...lineCopies] : s.sketch,
              selectedIds: copies.map((p) => p.id),
              selectedSketchIds: lineCopies.map((k) => k.id),
              selectedSketchPart: null,
              selectedSpan: null,
            };
          }),

        copySelection: () =>
          set((s) => ({
            clipboard: s.pieces.filter((p) => s.selectedIds.includes(p.id)),
          })),

        pasteClipboard: () =>
          commit((s) => {
            if (!s.clipboard.length) return {};
            const offset = s.snap ? s.snapStep * 2 : 10;
            const copies = freshTemplateInstances(s.clipboard.map((p) => ({
              ...p,
              id: uid(),
              x: p.x + offset,
              y: p.y + offset,
            })));
            return {
              pieces: [...s.pieces, ...copies],
              selectedIds: copies.map((p) => p.id),
              // paste again → keeps stepping away from the original
              clipboard: copies,
            };
          }),

        /** Repeat the selection N times along one axis at a fixed pitch. */
        arraySelection: ({ count, pitch, axis }) =>
          commit((s) => {
            const selected = s.pieces.filter((p) => s.selectedIds.includes(p.id));
            if (!selected.length || count < 1) return {};
            const copies: Piece[] = [];
            for (let i = 1; i <= count; i++) {
              // Each copy of a template column is one more column of the set.
              for (const p of freshTemplateInstances(selected)) {
                copies.push({
                  ...p,
                  id: uid(),
                  x: axis === 'x' ? p.x + pitch * i : p.x,
                  y: axis === 'y' ? p.y + pitch * i : p.y,
                  // Stacking upward keeps the plan position, so the copies sit
                  // exactly above the original — the point of a course.
                  z: axis === 'z' ? Math.max(0, (p.z ?? 0) + pitch * i) : p.z,
                });
              }
            }
            return {
              pieces: [...s.pieces, ...copies],
              selectedIds: copies.map((p) => p.id),
            };
          }),

        /** Build a whole column assembly from its cross-section and height. */
        generateColumn: (spec) => {
          const plan = planColumn(spec, get().materials);
          if (plan.pieces.length) {
            commit((s) => ({
              // Marked as the fill's, so a later fill may replace them - and
              // as one column of its size, so the export prices it as one
              // unit of the კომპლექტის ფასი (the user, 2026-11-17).
              pieces: [
                ...s.pieces,
                ...(() => {
                  const tpl = columnTypeId(spec);
                  const inst = uid('ti');
                  return plan.pieces.map((p): Piece => ({ ...p, auto: true, tpl, tplInst: inst }));
                })(),
              ],
              selectedIds: plan.pieces.map((p) => p.id),
            }));
          }
          return { added: plan.pieces.length, warnings: plan.warnings };
        },

        generateWallRun: (spec) => {
          const state = get();
          /**
           * A wall is two faces, so it is two lines - and they are filled in one
           * call rather than one each, which is what lets the generator see them
           * as the two sides of a pour and panel them to match.
           */
          const faces = wallFaces(spec);
          const plan = planSketchFillAll(
            faces,
            { height: spec.height, includeCorners: true },
            state.materials,
          );
          if (!plan.pieces.length) return { added: 0, warnings: plan.warnings };

          commit((s) => ({
            sketch: [...s.sketch, ...faces],
            pieces: [...s.pieces, ...plan.pieces],
            selectedIds: plan.pieces.map((p) => p.id),
            selectedSketchIds: [],
          }));
          return { added: plan.pieces.length, warnings: plan.warnings };
        },

        insertPieces: (incoming, lines = []) => {
          if (!incoming.length && !lines.length) return;
          // Pieces and the lines that came with them (a template) in one step.
          commit((s) => ({
            pieces: [...s.pieces, ...incoming],
            ...(lines.length ? { sketch: [...s.sketch, ...lines] } : {}),
            selectedIds: incoming.map((p) => p.id),
            selectedSketchIds: lines.map((k) => k.id),
          }));
        },

        clearPieces: () => commit(() => ({ pieces: [], selectedIds: [] })),
        replaceLayout: (pieces) => commit(() => ({ pieces, selectedIds: [] })),

        importDrawing: (parsed, { addMissingMaterials }) => {
          const s = get();
          const local = new Map(s.materials.map((m) => [m.id, m]));
          const offered = new Map(parsed.materials.map((m) => [m.id, m]));
          const additions: Material[] = [];
          let mismatched = 0;

          for (const id of new Set(parsed.pieces.map((p) => p.materialId))) {
            const mine = local.get(id);
            const theirs = offered.get(id);
            if (mine) {
              // Same part, different size: this catalog's own figure wins. It
              // is the one the yard's stock and every other drawing agree on,
              // but the difference is reported rather than absorbed.
              if (
                theirs &&
                (mine.w !== theirs.w ||
                  mine.h !== theirs.h ||
                  mine.depth !== theirs.depth ||
                  mine.shape !== theirs.shape)
              ) {
                mismatched++;
              }
            } else if (theirs && addMissingMaterials) {
              // Kept under its own id, because that is what the pieces point at.
              // A built-in this company had deleted comes back as a built-in.
              // Judged against the seed, not `removedBuiltins`, which a server
              // session never fills in.
              additions.push({
                ...theirs,
                builtin: SEED_MATERIALS.some((m) => m.id === id),
                stock: {},
              });
            }
          }

          const known = new Set([...local.keys(), ...additions.map((m) => m.id)]);
          const pieces = parsed.pieces.filter((p) => known.has(p.materialId));
          const outcome = {
            added: pieces.length,
            droppedPieces: parsed.pieces.length - pieces.length,
            addedMaterials: additions.length,
            mismatched,
          };
          if (!pieces.length && !parsed.sketch.length && !parsed.measures.length) {
            return { created: false, ...outcome };
          }

          const doc = newDoc(parsed.meta.name || 'ნახაზი (იმპორტი)', pieces);
          doc.sketch = parsed.sketch;
          doc.measures = parsed.measures;
          doc.projectName = parsed.meta.projectName;
          if (parsed.meta.revision) doc.revision = parsed.meta.revision;
          if (parsed.meta.scale !== null) doc.scale = parsed.meta.scale;

          const restored = new Set(additions.map((m) => m.id));
          set({
            materials: additions.length ? [...s.materials, ...additions] : s.materials,
            removedBuiltins: s.removedBuiltins.filter((id) => !restored.has(id)),
            documents: [...s.documents, doc],
            activeDocId: doc.id,
            pieces: doc.pieces,
            sketch: doc.sketch,
            measures: doc.measures,
            selectedIds: [],
            selectedSketchIds: [],
            selectedSketchPart: null,
            penPoints: [],
            measureFirst: null,
            selectedMeasureId: null,
            past: [],
            future: [],
          });
          return { created: true, ...outcome };
        },

        appendSketch: (paths) => {
          if (!paths.length) return;
          commit((s) => ({ sketch: [...s.sketch, ...paths] }));
        },

        adoptServerDocument: (docId, fresh) =>
          set((s) => {
            const replaced = fresh
              ? s.documents.map((d) => (d.id === docId ? fresh : d))
              : s.documents.filter((d) => d.id !== docId);
            // Always keep one drawing, as deleteDocument does.
            const documents = replaced.length ? replaced : [newDoc('ნახაზი 1')];
            const active =
              documents.find((d) => d.id === s.activeDocId) ?? documents[0];
            const mirrorsChange = s.activeDocId === docId || active.id !== s.activeDocId;
            return {
              documents,
              activeDocId: active.id,
              ...(mirrorsChange
                ? {
                    pieces: active.pieces,
                    sketch: active.sketch ?? [],
                    measures: active.measures ?? [],
                  }
                : {}),
              past: [],
              future: [],
              selectedIds: [],
              selectedSketchIds: [],
              selectedSketchPart: null,
              selectedMeasureId: null,
              measureFirst: null,
              penPoints: [],
            };
          }),

        // ── measured lines ────────────────────────────────────────────────
        measureStart: (first) => set({ measureFirst: first, selectedMeasureId: null }),

        measureFinish: (b) => {
          const first = get().measureFirst;
          if (!first) return;
          // Shorter than the drawing grid is a double click, not a measurement.
          // The first point stays, so the line can still be finished.
          if (Math.hypot(b.x - first.point.x, b.y - first.point.y) < DRAW_STEP_CM) return;
          commit((s) => ({
            measures: [
              ...s.measures,
              { id: uid('ms'), a: { x: first.point.x, y: first.point.y }, b: { x: b.x, y: b.y } },
            ],
            measureFirst: null,
            measureReopened: null,
          }));
        },

        measureCancel: () => {
          const back = get().measureReopened;
          if (back) {
            // Abandoned: the line it was goes back, as one undo step with the take-up.
            set((s) => ({ measures: [...s.measures, back], measureFirst: null, measureReopened: null, selectedMeasureId: back.id }));
            return;
          }
          set({ measureFirst: null });
        },

        reopenMeasure: (id, at) => {
          const m = get().measures.find((x) => x.id === id);
          if (!m) return;
          const da = Math.hypot(at.x - m.a.x, at.y - m.a.y);
          const db = Math.hypot(at.x - m.b.x, at.y - m.b.y);
          // The end clicked comes loose; the other stays where it is.
          const fixed = da <= db ? m.b : m.a;
          commit((s) => ({
            measures: s.measures.filter((x) => x.id !== id),
            tool: 'measure' as const,
            measureFirst: freeAnchor({ x: fixed.x, y: fixed.y }),
            measureReopened: m,
            selectedMeasureId: null,
          }));
        },

        selectMeasure: (id) =>
          set(
            id
              ? {
                  selectedMeasureId: id,
                  selectedIds: [],
                  selectedSketchIds: [],
                  selectedSketchPart: null,
                }
              : { selectedMeasureId: null },
          ),

        deleteMeasure: (id) => {
          if (!get().measures.some((m) => m.id === id)) return;
          commit((s) => ({
            measures: s.measures.filter((m) => m.id !== id),
            selectedMeasureId: s.selectedMeasureId === id ? null : s.selectedMeasureId,
          }));
        },

        setMeasureStyle: (patch) =>
          set((s) => ({ measureStyle: normalizeMeasureStyle({ ...s.measureStyle, ...patch }) })),

        resetMeasureStyle: () => set({ measureStyle: { ...DEFAULT_MEASURE_STYLE } }),

        // ── history ───────────────────────────────────────────────────────
        undo: () =>
          set((s) => {
            // Drawing: Ctrl + Z takes the last point off the line in hand
            // (the user, 2026-10-30), not the line finished before it.
            if (s.tool === 'pen' && s.penPoints.length) {
              return {
                penPoints: s.penPoints.slice(0, -1),
                penRedo: [...s.penRedo, s.penPoints[s.penPoints.length - 1]],
              };
            }
            const previous = s.past[s.past.length - 1];
            if (!previous) return {};
            return {
              ...previous,
              documents: s.documents.map((d) =>
                d.id === s.activeDocId
                  ? {
                      ...d,
                      pieces: previous.pieces,
                      sketch: previous.sketch,
                      measures: previous.measures,
                    }
                  : d,
              ),
              past: s.past.slice(0, -1),
              future: [snap(s), ...s.future].slice(0, HISTORY_LIMIT),
              selectedIds: [],
              // A selection that outlives the thing it picked turns the next
              // Delete into an edit nobody meant, and that edit wipes redo.
              selectedSketchIds: [],
              selectedSketchPart: null,
              selectedMeasureId: null,
              measureFirst: null,
            };
          }),

        redo: () =>
          set((s) => {
            // ...and Ctrl + Y puts the points undo took off back on it.
            if (s.tool === 'pen' && s.penRedo.length) {
              return {
                penPoints: [...s.penPoints, s.penRedo[s.penRedo.length - 1]],
                penRedo: s.penRedo.slice(0, -1),
              };
            }
            const next = s.future[0];
            if (!next) return {};
            return {
              ...next,
              documents: s.documents.map((d) =>
                d.id === s.activeDocId
                  ? { ...d, pieces: next.pieces, sketch: next.sketch, measures: next.measures }
                  : d,
              ),
              past: [...s.past, snap(s)].slice(-HISTORY_LIMIT),
              future: s.future.slice(1),
              selectedIds: [],
              selectedSketchIds: [],
              selectedSketchPart: null,
              selectedMeasureId: null,
              measureFirst: null,
            };
          }),

        // ── documents ─────────────────────────────────────────────────────
        startTemplateEdit: (t) => {
          const s = get();
          if (s.templateEdit) return;
          const returnDocId = s.activeDocId;
          // Away from the sheet's edge, like a drop; untagged, since these
          // are the template's own pieces and not one more drop of it.
          const pieces = t.pieces.map(({ tpl: _t, tplInst: _i, ...p }) => ({ ...p, id: uid(), x: p.x + 200, y: p.y + 200 }));
          const sketch = (t.sketch ?? []).map((k) => ({
            ...k,
            id: uid('sk'),
            points: k.points.map((pt) => ({ x: pt.x + 200, y: pt.y + 200 })),
          }));
          const doc = newDoc(`შაბლონი: ${t.name}`, pieces);
          doc.sketch = sketch;
          set({
            documents: [...s.documents, doc],
            activeDocId: doc.id,
            pieces,
            sketch,
            measures: [],
            selectedIds: [],
            selectedSketchIds: [],
            selectedSketchPart: null,
            penPoints: [],
            measureFirst: null,
            selectedMeasureId: null,
            past: [],
            future: [],
            templateEdit: { templateId: t.id, name: t.name, docId: doc.id, returnDocId },
          });
        },

        endTemplateEdit: () => {
          const edit = get().templateEdit;
          if (!edit) return;
          get().switchDocument(edit.returnDocId);
          get().deleteDocument(edit.docId);
          set({ templateEdit: null });
        },

        newDocument: (name) =>
          set((s) => {
            const doc = newDoc(name?.trim() || `ნახაზი ${s.documents.length + 1}`);
            return {
              documents: [...s.documents, doc],
              activeDocId: doc.id,
              pieces: [],
              // The mirrors have to empty too. Leaving the previous drawing's
              // lines in `sketch` showed them on the new sheet, and the first
              // edit there wrote them into it for good.
              sketch: [],
              measures: [],
              selectedIds: [],
              selectedSketchIds: [],
              selectedSketchPart: null,
              penPoints: [],
              measureFirst: null,
              selectedMeasureId: null,
              past: [],
              future: [],
            };
          }),

        switchDocument: (id) =>
          set((s) => {
            const target = s.documents.find((d) => d.id === id);
            if (!target || id === s.activeDocId) return {};
            return {
              activeDocId: id,
              pieces: target.pieces,
              sketch: target.sketch,
              measures: target.measures ?? [],
              selectedIds: [],
              selectedSketchIds: [],
              selectedSketchPart: null,
              penPoints: [],
              measureFirst: null,
              selectedMeasureId: null,
              past: [],
              future: [],
            };
          }),

        renameDocument: (id, name) =>
          set((s) => ({
            documents: s.documents.map((d) =>
              d.id === id ? { ...d, name: name.trim() || d.name } : d,
            ),
          })),

        // Not an undo step: undo restores drawing content, and a status is a
        // fact about the job. Same as a rename.
        setDocumentStatus: (id, status) =>
          set((s) => ({
            documents: s.documents.map((d) => (d.id === id && d.status !== status ? { ...d, status } : d)),
          })),

        duplicateDocument: (id) =>
          set((s) => {
            const source = s.documents.find((d) => d.id === id);
            if (!source) return {};
            const copy = newDoc(
              `${source.name} (ასლი)`,
              source.pieces.map((p) => ({ ...p, id: uid() })),
            );
            copy.sketch = source.sketch.map((k) => ({ ...k, id: uid('sk') }));
            copy.measures = (source.measures ?? []).map((m) => ({ ...m, id: uid('ms') }));
            copy.projectName = source.projectName;
            copy.revision = source.revision;
            copy.scale = source.scale;
            return {
              documents: [...s.documents, copy],
              activeDocId: copy.id,
              pieces: copy.pieces,
              sketch: copy.sketch,
              measures: copy.measures,
              selectedIds: [],
              selectedSketchIds: [],
              selectedSketchPart: null,
              penPoints: [],
              measureFirst: null,
              selectedMeasureId: null,
              past: [],
              future: [],
            };
          }),

        deleteDocument: (id) =>
          set((s) => {
            if (s.documents.length <= 1) return {}; // always keep one drawing
            const remaining = s.documents.filter((d) => d.id !== id);
            if (remaining.length === s.documents.length) return {}; // unknown id
            const active =
              remaining.find((d) => d.id === s.activeDocId) ?? remaining[0];
            return {
              documents: remaining,
              activeDocId: active.id,
              pieces: active.pieces,
              sketch: active.sketch,
              measures: active.measures ?? [],
              selectedIds: [],
              selectedSketchIds: [],
              selectedSketchPart: null,
              penPoints: [],
              measureFirst: null,
              selectedMeasureId: null,
              past: [],
              future: [],
            };
          }),

        setTitleBlock: (patch) =>
          set((s) => ({
            documents: s.documents.map((d) =>
              d.id === s.activeDocId ? { ...d, ...patch } : d,
            ),
          })),

        setDrawingInfo: (patch) =>
          set((s) => ({
            documents: s.documents.map((d) =>
              d.id === s.activeDocId ? { ...d, info: { ...d.info, ...patch }, updatedAt: Date.now() } : d,
            ),
          })),

        // ── warehouses ────────────────────────────────────────────────────
        addWarehouse: (name) =>
          set((s) => {
            const trimmed = name.trim();
            if (!trimmed) return {};
            return { warehouses: [...s.warehouses, { id: uid('wh'), name: trimmed }] };
          }),

        renameWarehouse: (id, name) =>
          set((s) => ({
            warehouses: s.warehouses.map((w) =>
              w.id === id ? { ...w, name: name.trim() || w.name } : w,
            ),
          })),

        /**
         * Removing a store folds its quantities into the first remaining one,
         * so deleting a warehouse never silently destroys counted stock.
         */
        deleteWarehouse: (id) =>
          set((s) => {
            if (s.warehouses.length <= 1) return {};
            const remaining = s.warehouses.filter((w) => w.id !== id);
            if (remaining.length === s.warehouses.length) return {};
            const target = remaining[0].id;
            return {
              warehouses: remaining,
              materials: s.materials.map((m) => {
                const moved = m.stock[id] || 0;
                if (!moved) {
                  const { [id]: _drop, ...rest } = m.stock;
                  return { ...m, stock: rest };
                }
                const { [id]: _drop, ...rest } = m.stock;
                return { ...m, stock: { ...rest, [target]: (rest[target] || 0) + moved } };
              }),
            };
          }),

        // ── settings ──────────────────────────────────────────────────────
        setSnap: (on) => set({ snap: on }),
        setSnapStep: (step) => set({ snapStep: step }),
        setMoveMode: (mode) => set({ moveMode: mode }),
        setEdgeSnap: (on) => set({ edgeSnap: on }),
        setOrthoLock: (on) => set({ orthoLock: on }),
        setShowLengths: (on) => set({ showLengths: on }),
        setLengthVisibility: (kind, visibility) =>
          set((s) => ({ lengthVisibility: { ...s.lengthVisibility, [kind]: visibility } })),
        setPdfVisibility: (patch) =>
          set((s) => ({ pdfVisibility: normalizePdfVisibility({ ...s.pdfVisibility, ...patch }) })),
        setPdfSizes: (patch) => set((s) => ({ pdfSizes: normalizePdfSizes({ ...s.pdfSizes, ...patch }) })),
        setCalcRule: ({ kind, key, value, text }) => {
          const now = get().calcRules;
          const table = { ...(kind === 'area' ? now.area : now.each) };
          const texts = { ...(now.areaText ?? {}) };
          if (value === null || !Number.isFinite(value) || value < 0) {
            delete table[key];
            delete texts[key];
          } else {
            table[key] = value;
            // The formula as typed, "0.8 × 3", is what the line then shows.
            if (kind === 'area') {
              if (text?.trim()) texts[key] = text.trim();
              else delete texts[key];
            }
          }
          const next: CalcRules =
            kind === 'area' ? { ...now, area: table, areaText: texts } : { ...now, each: table };
          takeRules(next);
          void saveServerRules(next).then(
            (where) => set({ calcRulesSaved: where }),
            () => set({ calcRulesSaved: 'error' }),
          );
        },
        setAreaOff: (materialId, off) => {
          const now = get().calcRules;
          const areaOff = { ...(now.areaOff ?? {}) };
          if (off) areaOff[materialId] = true;
          else delete areaOff[materialId];
          const next: CalcRules = { ...now, areaOff };
          takeRules(next);
          void saveServerRules(next).then(
            (where) => set({ calcRulesSaved: where }),
            () => set({ calcRulesSaved: 'error' }),
          );
        },
        resetCalcRules: () => {
          const next: CalcRules = { area: {}, each: {} };
          takeRules(next);
          void saveServerRules(next).then(
            (where) => set({ calcRulesSaved: where }),
            () => set({ calcRulesSaved: 'error' }),
          );
        },
        adoptCalcRules: (rules) => takeRules(rules),
        resetScreenDisplay: () =>
          set({
            showLengths: true,
            lengthVisibility: { ...DEFAULT_LENGTH_VISIBILITY },
            showBolts: true,
            ...BOLT_EYES_HIDDEN,
            measureStyle: { ...DEFAULT_MEASURE_STYLE },
          }),
        resetPdfVisibility: () => set({ pdfVisibility: { ...DEFAULT_PDF_VISIBILITY }, pdfScale: 0 }),
        setPdfSheet: (sheet) => set({ pdfSheet: normalizeSheetSize(sheet) }),
        setPdfScale: (scale) => set({ pdfScale: normalizePdfScale(scale) }),
        setJsonExport: (patch) =>
          set((s) => ({ jsonExport: normalizeJsonExport({ ...s.jsonExport, ...patch }) })),
        resetJsonExport: () => set({ jsonExport: { ...DEFAULT_JSON_EXPORT } }),
        setShowNames: (on) => set({ showNames: on }),
        setForceLabels: (on) => set({ forceLabels: on }),
        setShowOverlaps: (on) => set({ showOverlaps: on }),
        setShowContacts: (on) => set({ showContacts: on }),
        setShowGaps: (on) => set({ showGaps: on }),
        setShowBolts: (on) => set({ showBolts: on }),
        setObjectShown: (target, shown) =>
          set((s) => {
            const vis = s.objectVisibility;
            return {
              objectVisibility:
                'category' in target
                  ? {
                      categories: { ...vis.categories, [target.category]: shown },
                      // The category's switch speaks for every one of its
                      // materials: a row turned the other way before goes back
                      // to following it.
                      materials: Object.fromEntries(
                        Object.entries(vis.materials).filter(
                          ([id]) => s.materials.find((m) => m.id === id)?.category !== target.category,
                        ),
                      ),
                    }
                  : { ...vis, materials: { ...vis.materials, [target.materialId]: shown } },
            };
          }),
        resetObjectVisibility: () => set({ objectVisibility: normalizeObjectVisibility(undefined) }),
        setWalersShown: (on) => set({ walersShown: on }),
        setMaterialScale: (materialId, scale) =>
          set((s) => {
            const next = { ...s.materialScale };
            const v = Math.round(Math.min(4, Math.max(0.25, scale)) * 100) / 100;
            if (v === 1) delete next[materialId];
            else next[materialId] = v;
            return { materialScale: next };
          }),
        alignToGrid: () => {
          const s = get();
          const byId = new Map(s.materials.map((m) => [m.id, m]));
          const next = alignPieces(s.pieces, byId, s.sketch, Math.max(DRAW_STEP_CM, s.snapStep));
          const moved = next.filter((p, i) => p !== s.pieces[i]).length;
          if (moved) commit(() => ({ pieces: next }));
          return moved;
        },
        setCornerConnectorsShown: (on) => set({ cornerConnectorsShown: on }),
        setHalfHeadShown: (on) => set({ halfHeadShown: on }),
        setFullHeadShown: (on) => set({ fullHeadShown: on }),
        setInnerConnectorsShown: (on) => set({ innerConnectorsShown: on }),
        setSmallNutsShown: (on) => set({ smallNutsShown: on }),
        setPanelDepth: (cm) => {
          const depth = normalizePanelDepth(cm);
          setPanelDepthOverride(depth);
          // A new array of the same materials: nothing in the catalog changed
          // (the sync engine compares them one by one and sends nothing), but
          // everything drawn from it is worked out again at the new thickness.
          set((s) => ({ panelDepth: depth, materials: [...s.materials] }));
        },
        toggleBoltKind: (kind) => set((s) => ({ boltsShown: { ...s.boltsShown, [kind]: !s.boltsShown[kind] } })),
        takeBolt: (bolt, materialId, add) =>
          commit((s) => {
            const m = s.materials.find((mm) => mm.id === materialId);
            if (!m) return {};
            const piece: Piece = {
              id: uid(),
              materialId,
              x: bolt.x - planW(m) / 2,
              y: bolt.y - planH(m) / 2,
              rot: 0,
              z: Math.max(0, bolt.z),
            };
            return {
              pieces: [...withBoltOff(s.pieces, bolt.a, bolt.b), piece],
              selectedIds: add ? [...s.selectedIds, piece.id] : [piece.id],
            };
          }),
        takeRod: (rod, add) =>
          commit((s) => {
            const m = rodMaterialForRod(s.materials, rod);
            if (!m) return {};
            const stack = rodStack(m, rodSpot(rod), [], uid);
            const ids = stack.map((p) => p.id);
            return { pieces: [...withRodOff(s.pieces, rod), ...stack], selectedIds: add ? [...s.selectedIds, ...ids] : ids };
          }),
        placeNutStack: (materialId, end) =>
          commit((s) => {
            const m = s.materials.find((mm) => mm.id === materialId);
            if (!m) return {};
            const stack = fittingStack(m, end, [], uid);
            return { pieces: [...s.pieces, ...stack], selectedIds: stack.map((p) => p.id) };
          }),
        takeLatch: (spot, add) =>
          commit((s) => {
            const m = latchMaterial(s.materials);
            if (!m) return {};
            const stack = latchStack(m, spot, [], uid);
            const ids = stack.map((p) => p.id);
            return { pieces: [...s.pieces, ...stack], selectedIds: add ? [...s.selectedIds, ...ids] : ids };
          }),
        takeNut: (end, add) =>
          commit((s) => {
            const m = nutMaterial(s.materials);
            if (!m) return {};
            const stack = fittingStack(m, end, [], uid);
            const ids = stack.map((p) => p.id);
            return { pieces: [...s.pieces, ...stack], selectedIds: add ? [...s.selectedIds, ...ids] : ids };
          }),
        selectAllOf: (target) =>
          commit((s) => {
            const byId = new Map(s.materials.map((m) => [m.id, m]));
            let pieces = s.pieces;
            // Connectors, ნიანგი and ბაყაყი are pieces already (or not there
            // yet), and the სამაგრი is only placed by hand: only marks are made real.
            if ('bolts' in target && !['connectors', 'crocodiles', 'frogs', 'holders', 'props'].includes(target.bolts)) {
              pieces = byRuleAdded(materializeBolts(s.pieces, byId, s.materials, target.bolts, uid));
            }
            const picked = pieces.filter((p) => {
              const m = byId.get(p.materialId);
              if (!m) return false;
              return 'bolts' in target ? boltKindOf(m) === target.bolts : m.id === target.materialId;
            });
            // A kind switched off in the ჭანჭიკები menu comes back on: what is
            // selected has to be seen.
            const kind = 'bolts' in target ? target.bolts : null;
            return {
              pieces,
              selectedIds: picked.map((p) => p.id),
              ...(kind && !s.boltsShown[kind] ? { boltsShown: { ...s.boltsShown, [kind]: true }, showBolts: true } : {}),
            };
          }),
        cutSelection: () =>
          commit((s) => {
            const picked = new Set(s.selectedIds);
            if (!picked.size) return {};
            return {
              clipboard: s.pieces.filter((p) => picked.has(p.id)),
              pieces: s.pieces.filter((p) => !picked.has(p.id)),
              selectedIds: [],
            };
          }),

        replaceSelected: (materialId) =>
          commit((s) => {
            const m = s.materials.find((mm) => mm.id === materialId);
            if (!m || !s.selectedIds.length) return {};
            const byId = new Map(s.materials.map((mm) => [mm.id, mm]));
            return { pieces: replacePieces(s.pieces, new Set(s.selectedIds), m, byId) };
          }),
        placeLatchStack: (materialId, spot) =>
          commit((s) => {
            const m = s.materials.find((mm) => mm.id === materialId);
            if (!m) return {};
            const stack = latchStack(m, spot, [], uid);
            return { pieces: [...s.pieces, ...stack], selectedIds: stack.map((p) => p.id) };
          }),
        placeRodStack: (materialId, spot) =>
          commit((s) => {
            const m = s.materials.find((mm) => mm.id === materialId);
            if (!m) return {};
            const stack = rodStack(m, spot, [], uid);
            return { pieces: [...s.pieces, ...stack], selectedIds: stack.map((p) => p.id) };
          }),
        applyAutoBolts: (pieces) => apply(() => ({ pieces })),
        resetBolts: (kinds) => {
          // Never the ბეტონზე სამაგრი: placed by hand, it is neither taken away nor
          // brought onto the drawing by a reset (the user, 2026-11-07).
          const chosen: KindsOn = { ...EVERY_KIND, ...kinds, holders: false };
          boltingNow = true;
          try {
          commit((s) => {
            const byId = new Map(s.materials.map((m) => [m.id, m]));
            // Everything on the drawing is worked out from now on - nothing is fresh.
            const settled = s.pieces.map((p) => {
              if (!p.fresh && !p.settled) return p;
              const { fresh: _f, settled: _s, ...rest } = p;
              return rest;
            });
            let pieces = resetBolts(settled, byId, chosen);
            // Connectors are never there by themselves: this is what puts them
            // on the joints the rule names - see `connectorCount`.
            if (chosen.connectors) pieces = byRuleAdded(materializeBolts(pieces, byId, s.materials, 'connectors', uid));
            // ...and the ნიანგი and ბაყაყი on the places theirs names.
            if (chosen.crocodiles) pieces = byRuleAdded(materializeBolts(pieces, byId, s.materials, 'crocodiles', uid, s.sketch));
            if (chosen.frogs) pieces = byRuleAdded(materializeBolts(pieces, byId, s.materials, 'frogs', uid, s.sketch));
            if (chosen.props) pieces = byRuleAdded(materializeBolts(pieces, byId, s.materials, 'props', uid, s.sketch));
            const left = new Set(pieces.map((p) => p.id));
            return { pieces, selectedIds: s.selectedIds.filter((id) => left.has(id)) };
          });
          } finally {
            boltingNow = false;
          }
          // ...and every kind it put back is on the drawing from now on - this
          // is the one thing that brings ჭანჭიკები onto a drawing at all.
          set((s) => ({
            documents: s.documents.map((d) => {
              if (d.id !== s.activeDocId) return d;
              const had = normalizeKindsOn(d.info?.bolts);
              const next = Object.fromEntries(KIND_KEYS.map((k) => [k, had[k] || chosen[k]]));
              return { ...d, info: { ...d.info, bolts: next }, updatedAt: Date.now() };
            }),
            // A kind brought in is a kind to see.
            boltsShown: {
              ...s.boltsShown,
              ...Object.fromEntries(
                (['connectors', 'rods', 'nuts', 'latches', 'crocodiles', 'frogs', 'props'] as const)
                  .filter((k) => chosen[k])
                  .map((k) => [k, true]),
              ),
            },
            walersShown: s.walersShown || chosen.walers,
            cornerConnectorsShown: s.cornerConnectorsShown || chosen.cornerConnectors,
            halfHeadShown: s.halfHeadShown || chosen.halfHead,
            fullHeadShown: s.fullHeadShown || chosen.fullHead,
            innerConnectorsShown: s.innerConnectorsShown || chosen.innerConnectors,
            smallNutsShown: s.smallNutsShown || chosen.smallNuts,
            showBolts: true,
          }));
        },
        setKindOn: (kind, on, opts) => {
          // A row click is the kind's own reset (the user, 2026-12-09): on puts
          // the kind down by its rules right then, off takes away what of it
          // stands on the drawing. Both undoable, both one step.
          const keepHand = !!opts?.keepHand;
          const group = freshGroupOf(kind);
          const placed =
            kind === 'connectors' ||
            kind === 'rods' ||
            kind === 'nuts' ||
            kind === 'latches' ||
            kind === 'crocodiles' ||
            kind === 'frogs' ||
            kind === 'props';
          if (placed || (on && group)) {
            boltingNow = true;
            try {
              commit((s) => {
                const byId = new Map(s.materials.map((m) => [m.id, m]));
                let pieces = s.pieces;
                // Its rule now sees what was put down since the last reset -
                // that kind only (Piece.settled).
                if (on && group) pieces = settleFor(pieces, group);
                if (placed) {
                  const only = {
                    connectors: false,
                    rods: false,
                    nuts: false,
                    latches: false,
                    holders: false,
                    crocodiles: false,
                    frogs: false,
                    props: false,
                    [kind]: true,
                  };
                  if (!on || !keepHand) {
                    // Off, or on and overwrite: everything of the kind goes,
                    // hand-placed included, and the rule starts clean.
                    pieces = resetBolts(pieces, byId, only);
                  } else {
                    // On, keeping what was put by hand: only the rule's own go.
                    pieces = pieces.filter((p) => {
                      if (!p.byRule) return true;
                      const m = byId.get(p.materialId);
                      return !m || !isPieceOfKind(m, kind);
                    });
                  }
                  if (on && (kind === 'connectors' || kind === 'crocodiles' || kind === 'frogs' || kind === 'props')) {
                    pieces = byRuleAdded(materializeBolts(pieces, byId, s.materials, kind, uid, s.sketch));
                  }
                }
                if (pieces === s.pieces) return {};
                const left = new Set(pieces.map((p) => p.id));
                return { pieces, selectedIds: s.selectedIds.filter((id) => left.has(id)) };
              });
            } finally {
              boltingNow = false;
            }
          }
          set((s) => ({
            documents: s.documents.map((d) =>
              d.id === s.activeDocId
                ? { ...d, info: { ...d.info, bolts: { ...normalizeKindsOn(d.info?.bolts), [kind]: on } }, updatedAt: Date.now() }
                : d,
            ),
            ...(on ? { showBolts: true } : {}),

          }));
        },
        // Simple mode has no view switcher, so it opens on the plan it works in -
        // through the view setters, so whatever a view change also resets, it does.
        setSimpleMode: (on) => {
          set({ simpleMode: on });
          if (!on) return;
          const s = get();
          if (s.viewMode !== '2d') s.setViewMode('2d');
          if (s.surfaceView !== 'plan') s.setSurfaceView('plan');
        },
        // Preferences, so plain sets: remembered, never undo steps.
        setFillDefaults: (defaults) => set({ fillDefaults: { ...defaults } }),
        setLayoutFilters: (filters) => set({ layoutFilters: normalizeLayoutFilters(filters) }),
        setWallThickness: (thickness) => set({ wallThickness: thickness }),
        setTourSeen: (seen) => set({ tourSeen: seen }),
        setShowSketch: (on) =>
          set((s) => ({
            showSketch: on,
            // Hiding the layout while the pen is out would leave clicks
            // vanishing into a layer nobody can see.
            tool: on ? s.tool : 'select',
            penPoints: on ? s.penPoints : [],
            measureFirst: on ? s.measureFirst : null,
            selectedSketchIds: on ? s.selectedSketchIds : [],
          })),
        setViewMode: (mode) => set({ viewMode: mode }),

        /**
         * Switch which orthographic view the surface shows, then reframe.
         *
         * The reframe is not a convenience. A plan sits around the origin
         * while an elevation sits entirely above the ground line, at negative
         * surface y, so keeping the pan would leave the model off-screen and
         * the surface looking empty.
         */
        setSurfaceView: (view) => {
          if (get().surfaceView === view) return;
          set({ surfaceView: view, guideX: null, guideY: null });
          get().fitToContent();
        },

        setHiddenLines: (mode) => set({ hiddenLines: mode }),
        setPaletteOpen: (on) => set({ paletteOpen: on }),

        setPaletteHidden: (id, hidden) =>
          set((s) => ({
            paletteHidden: hidden
              ? [...new Set([...s.paletteHidden, id])]
              : s.paletteHidden.filter((x) => x !== id),
          })),

        movePaletteItem: (id, dir, group) =>
          set((s) => {
            const i = group.indexOf(id);
            const j = i + dir;
            if (i < 0 || j < 0 || j >= group.length) return {};
            const next = [...group];
            [next[i], next[j]] = [next[j], next[i]];
            // The group written whole, after everything else kept: its ids are
            // then all ranked, and other groups' ranks do not move.
            const mine = new Set(next);
            return { paletteOrder: [...s.paletteOrder.filter((x) => !mine.has(x)), ...next] };
          }),
        setInspectorOpen: (on) => set({ inspectorOpen: on }),
        setInspectorTab: (tab) => set({ inspectorTab: tab }),
        setPaletteQuery: (q) => set({ paletteQuery: q }),

        // ── catalog ───────────────────────────────────────────────────────
        addMaterial: (draft) => {
          const taken = new Set(get().materials.map((m) => m.id));
          const material: Material = {
            ...draft,
            id: makeMaterialId(draft, taken),
            builtin: false,
            stock: normalizeStock(draft.stock),
          };
          commit((s) => ({ materials: [...s.materials, material] }));
          return material;
        },

        /** Editing a material updates every placed piece of that type live. */
        setSelectedQty: (qty) =>
          commit((s) => {
            const picked = new Set(s.selectedIds);
            const n = Math.max(1, Math.round(qty));
            return {
              pieces: s.pieces.map((p) => {
                if (!picked.has(p.id)) return p;
                if (n === 1) {
                  const { qty: _q, ...rest } = p;
                  return rest;
                }
                return { ...p, qty: n };
              }),
            };
          }),

        setMaterialWeight: (id, kg) =>
          commit((s) => ({
            materials: s.materials.map((m) => (m.id === id ? { ...m, weight: Math.max(0, kg) } : m)),
          })),

        updateMaterial: (id, draft) =>
          commit((s) => ({
            materials: s.materials.map((m) =>
              m.id === id ? { ...m, ...draft, stock: normalizeStock(draft.stock) } : m,
            ),
          })),

        deleteMaterial: (id, cascade) =>
          commit((s) => {
            const target = s.materials.find((m) => m.id === id);
            // Built-ins always exist - they are edited, never deleted.
            if (!target || target.builtin) return {};
            const used = s.pieces.some((p) => p.materialId === id);
            if (used && !cascade) return {};
            return {
              materials: s.materials.filter((m) => m.id !== id),
              pieces: cascade ? s.pieces.filter((p) => p.materialId !== id) : s.pieces,
              removedBuiltins: target.builtin ? [...s.removedBuiltins, id] : s.removedBuiltins,
              selectedIds: [],
            };
          }),

        // Stock edits are frequent and low-risk; they do not create undo steps.
        setStock: (id, warehouseId, quantity) =>
          set((s) => ({
            materials: s.materials.map((m) =>
              m.id === id ? { ...m, stock: withStockIn(m.stock, warehouseId, quantity) } : m,
            ),
          })),

        // The same as a stock edit on every row at once: no undo step, and the
        // sync diff sends each changed row through set_stock, so the server's
        // stock log records it like any other count.
        setAllStock: (warehouseId, quantity) =>
          set((s) => ({
            materials: s.materials.map((m) => ({
              ...m,
              stock: withStockIn(m.stock, warehouseId, quantity),
            })),
          })),

        // Catalog data, so it is an undo step like any material edit - and only
        // ever onto a blank; see COMPANY_WEIGHTS.
        fillMissingWeights: () => {
          const { materials, filled } = withCompanyWeights(get().materials);
          if (filled) commit(() => ({ materials }));
          return filled;
        },

        importMaterials: (drafts) => {
          if (!drafts.length) return 0;
          const taken = new Set(get().materials.map((m) => m.id));
          const added: Material[] = drafts.map((draft) => {
            const id = makeMaterialId(draft, taken);
            taken.add(id);
            return { ...draft, id, builtin: false, stock: normalizeStock(draft.stock) };
          });
          commit((s) => ({ materials: [...s.materials, ...added] }));
          return added.length;
        },

        /** Swaps in a catalog from file; returns how many orphaned pieces were dropped. */
        replaceCatalog: (incoming, warehouses) => {
          // A catalog read in from a file or a sheet replaces the company's
          // own items, never the built-ins: any it leaves out stay.
          const have = new Set(incoming.map((m) => m.id));
          const materials = [...incoming, ...createSeedMaterials().filter((m) => !have.has(m.id))];
          const ids = new Set(materials.map((m) => m.id));
          const before = get().pieces;
          const kept = before.filter((p) => ids.has(p.materialId));
          commit(() => ({
            materials,
            ...(warehouses?.length ? { warehouses } : {}),
            pieces: kept,
            removedBuiltins: [],
            selectedIds: [],
            dialog: null,
          }));
          return before.length - kept.length;
        },

        resetCatalog: () =>
          commit(() => ({
            materials: withCompanyWeights(createSeedMaterials()).materials,
            removedBuiltins: [],
            dialog: null,
          })),

        // ── dialogs ───────────────────────────────────────────────────────
        openDialog: (dialog) => set({ dialog }),
        closeDialog: () => set({ dialog: null }),
        setToast: (message) => set({ toast: message }),
        // Plain set: a preview is looked at, not drawn, so it takes no undo step.
        setRecommendPreview: (pieces) => set({ recommendPreview: pieces }),

        // Resizing the layout IS drawing data, so it goes through commit and
        // one Ctrl+Z puts the old size back.
        scaleDrawing: (factor) =>
          commit((s) => {
            const box = sketchBounds(s.sketch, s.measures);
            if (!box || !(factor > 0) || factor === 1) return {};
            return {
              sketch: scaleSketch(s.sketch, factor, box),
              measures: scaleMeasures(s.measures, factor, box),
            };
          }),

        // The backdrop is not drawing data: plain sets, never an undo step.
        setUnderlay: (underlay) => set({ underlay }),
        changeUnderlay: (patch) =>
          set((s) => (s.underlay ? { underlay: patchUnderlay(s.underlay, patch) } : {})),

        // ── the drawn layout ────────────────────────────────────────────────
        setTool: (tool, perimeter) =>
          set((s) => ({
            tool,
            penPerimeter: perimeter ?? s.penPerimeter,
            // You cannot draw into, or measure off, a layer you cannot see.
            showSketch: tool !== 'select' ? true : s.showSketch,
            // Leaving a tool abandons whatever it was halfway through, rather
            // than keeping a dangling path or point that reappears next time.
            penPoints: tool === 'pen' ? s.penPoints : [],
            penRedo: tool === 'pen' ? s.penRedo : [],
            measureFirst: tool === 'measure' ? s.measureFirst : null,
            // A saved line taken up to change, and left: it goes back as it was.
            ...(tool !== 'measure' && s.measureReopened
              ? { measures: [...s.measures, s.measureReopened], measureReopened: null }
              : {}),
          })),

        setDotCut: (on) => set({ dotCut: on }),

        cutSketchLeg: (pathId, index) =>
          commit((s) => {
            const path = s.sketch.find((k) => k.id === pathId);
            if (!path) return {};
            const parts = cutLeg(path, index, uid('sk'));
            const at = s.sketch.findIndex((k) => k.id === pathId);
            const sketch = [...s.sketch.slice(0, at), ...parts, ...s.sketch.slice(at + 1)];
            return {
              sketch,
              selectedSketchIds: [],
              selectedSketchPart: null,
              selectedSpan: null,
            };
          }),

        setPenPerimeter: (perimeter) => set({ penPerimeter: perimeter }),

        addSketchPaths: (paths) =>
          commit((s) => ({
            sketch: [...s.sketch, ...paths],
            selectedSketchIds: paths.map((p) => p.id),
            selectedSketchPart: null,
            selectedIds: [],
          })),

        flipWallSide: (pathId) =>
          commit((s) => {
            const path = s.sketch.find((k) => k.id === pathId);
            if (!path) return {};
            const found = findWallMate(path, s.sketch);
            if (!found) {
              // One line on its own: its panels to the other side.
              return {
                sketch: s.sketch.map((k) =>
                  k.id === pathId ? { ...k, perimeter: k.perimeter === 'inner' ? ('outer' as const) : ('inner' as const) } : k,
                ),
              };
            }
            const [turned, mate] = flipWall(path, found.mate, found.thickness);
            return {
              sketch: s.sketch.map((k) => (k.id === turned.id ? turned : k.id === mate.id ? mate : k)),
            };
          }),

        setSketchPerimeter: (pathIds, perimeter) =>
          commit((s) => ({
            sketch: s.sketch.map((k) =>
              pathIds.includes(k.id) ? { ...k, perimeter } : k,
            ),
          })),

        penAddPoint: (x, y) =>
          set((s) => {
            const last = s.penPoints[s.penPoints.length - 1];
            /**
             * A vertex the pointer never really moved to.
             *
             * Judged in screen pixels rather than centimetres, because that is
             * where the intent is: a hand that has not moved has not asked for
             * a leg, however many centimetres a pixel happens to be worth at
             * this zoom. Double-clicking to finish a run is the case that made
             * it necessary — the second click of the pair lands a pixel from
             * the first and used to plant a 2 cm stub before the run ended.
             */
            if (last && Math.hypot(x - last.x, y - last.y) * s.zoom < DRAG_THRESHOLD_PX) {
              return {};
            }
            // A new point is a new way forward: what undo took off is gone.
            return { penPoints: [...s.penPoints, { x, y }], penRedo: [] };
          }),

        penUndoPoint: () => set((s) => ({ penPoints: s.penPoints.slice(0, -1) })),

        penCancel: () => set({ penPoints: [], penRedo: [] }),

        penFinish: (closed = false) =>
          commit((s) => {
            // One point is a dot, not a line. Two coincident points likewise.
            if (s.penPoints.length < 2) return { penPoints: [] };
            const path: SketchPath = {
              id: uid('sk'),
              points: s.penPoints,
              ...(closed ? { closed: true } : {}),
              ...(s.penPerimeter === 'free' ? {} : { perimeter: s.penPerimeter }),
            };
            // One line, always. The pen used to draw a wall's second face too
            // when a thickness was set, and the user took the extra line for
            // the pen doubling what he drew; the second face is made from the
            // recommendation tab instead.
            return { sketch: [...s.sketch, path], penPoints: [], penRedo: [] };
          }),

        dragSketch: (hit, dx, dy, baseline, whole = false) =>
          apply((s) => {
            const moved = whole
              ? translatePath(baseline, dx, dy)
              : hit.vertex !== undefined
                ? moveVertex(baseline, hit.vertex, dx, dy)
                : moveSegment(baseline, hit.index, dx, dy);
            // Snapped after the move, not before: the move is constrained to
            // one axis, so snapping the raw pointer delta would put the leg on
            // the grid in a direction it is not allowed to travel in.
            //
            // Whole centimetres even with the grid off, for the same reason the
            // pen rounds: dragging a wall to 180.2 is not a dimension anybody
            // asked for, and it is the neighbouring legs that inherit it.
            const step = drawStep(s.snap, s.snapStep);
            // A formwork corner within reach beats the grid (the user,
            // 2026-11-19): a moved end lands ON the corner of a panel or a
            // შიდა კუთხე, a moved leg level with one - never a few cm off.
            const corners = formworkCorners(s.pieces, new Map(s.materials.map((m) => [m.id, m])));
            const reachCm = 12 / s.zoom;
            const level = (v: number, axis: 'x' | 'y') => {
              let best: number | null = null;
              for (const c of corners) {
                const cv = c[axis];
                if (Math.abs(cv - v) <= reachCm && (best === null || Math.abs(cv - v) < Math.abs(best - v))) best = cv;
              }
              return best;
            };
            const snapped = {
              ...moved,
              points: moved.points.map((p, i) => {
                const was = baseline.points[i];
                if (was && p.x === was.x && p.y === was.y) return p;
                if (!whole && hit.vertex !== undefined) {
                  const c = nearestCorner(corners, p, reachCm);
                  if (c) return { ...c };
                } else if (!whole) {
                  // A leg slides square to itself: only the coordinate it moves in.
                  const xMoved = !was || p.x !== was.x;
                  const yMoved = !was || p.y !== was.y;
                  const lx = xMoved ? level(p.x, 'x') : null;
                  const ly = yMoved ? level(p.y, 'y') : null;
                  return {
                    x: lx ?? (xMoved ? snapValue(p.x, step, true) : p.x),
                    y: ly ?? (yMoved ? snapValue(p.y, step, true) : p.y),
                  };
                }
                return { x: snapValue(p.x, step, true), y: snapValue(p.y, step, true) };
              }),
            };
            // A moved line is not the line the picked stretch was read off.
            return { sketch: s.sketch.map((k) => (k.id === baseline.id ? snapped : k)), selectedSpan: null };
          }),

        setLegLength: (pathId, index, cm) =>
          commit((s) => ({
            sketch: s.sketch.map((k) => (k.id === pathId ? setLegLengthOn(k, index, cm) : k)),
          })),

        fillSketch: (pathIds, spec) => {
          const state = get();
          const paths = state.sketch.filter((k) => pathIds.includes(k.id));
          if (!paths.length) return { added: 0, warnings: ['ნახაზი ვერ მოიძებნა.'] };
          const plan = planSketchFillAll(paths, spec, state.materials);
          if (plan.pieces.length) {
            commit((s) => ({
              pieces: [...s.pieces, ...plan.pieces],
              selectedIds: plan.pieces.map((p) => p.id),
              // The formwork is what you are working on now, not the line it
              // was set out to.
              selectedSketchIds: [],
            }));
          }
          return { added: plan.pieces.length, warnings: plan.warnings };
        },

        applyFillVariants: (pathIds, spec, picks) => {
          const choices: NonNullable<SketchFillSpec['choices']> = {};
          let stack: number[] | undefined;
          for (const { runKey, variant } of picks) {
            const choice = choiceFromVariant(variant);
            stack ??= choice.stack;
            choices[runKey] = choice.sequences;
          }
          return get().fillSketch(pathIds, { ...spec, stack, choices });
        },

        applyLayout: (add, remove) => {
          if (!add.length && !remove.length) return { added: 0, removed: 0 };
          const gone = new Set(remove);
          const removed = get().pieces.filter((p) => gone.has(p.id)).length;
          commit((s) => ({
            // The recommendation's pieces are marked as such - see `Piece.auto`.
            pieces: [...s.pieces.filter((p) => !gone.has(p.id)), ...add.map((p): Piece => ({ ...p, auto: true }))],
            selectedIds: add.map((p) => p.id),
            selectedSketchIds: [],
          }));
          return { added: add.length, removed };
        },

        dragSketchAll: (dx, dy, baselines) =>
          apply((s) => {
            const step = drawStep(s.snap, s.snapStep);
            const sdx = snapValue(dx, step, true);
            const sdy = snapValue(dy, step, true);
            if (!sdx && !sdy) return {};
            const byId = new Map(baselines.map((b) => [b.id, b]));
            return {
              sketch: s.sketch.map((k) => {
                const base = byId.get(k.id);
                return base ? translatePath(base, sdx, sdy) : k;
              }),
            };
          }),

        setSelectedSpan: (span) => set({ selectedSpan: span }),

        turnCorner: (key, green) => set((s) => ({ cornerColors: { ...s.cornerColors, [key]: green } })),

        fillInnerCorners: (height) => {
          const s = get();
          const marks = cornerMarks(s.sketch, s.cornerColors);
          const { add, missing } = innerCornerPieces(marks, s.materials, s.pieces, height);
          if (!add.length) return { added: 0, missing };
          // Placed as by hand, not as a recommendation's: the corners come
          // first and the fill works round them (the architect's order,
          // 2026-10-30), so a later fill must keep them.
          commit((st) => ({
            pieces: [...st.pieces, ...add],
            selectedIds: add.map((p) => p.id),
            selectedSketchIds: [],
            selectedSketchPart: null,
            selectedSpan: null,
          }));
          return { added: add.length, missing: false };
        },

        selectSketchMany: (ids, additive = false) =>
          set((s) => ({
            selectedSpan: null,
            selectedSketchIds: additive
              ? [...new Set([...s.selectedSketchIds, ...ids])]
              : ids,
            selectedSketchPart: null,
          })),

        selectSketchPart: (part) =>
          set((s) => ({
            selectedSketchPart: part,
            // Picking a part picks the run it belongs to as well, so the
            // inspector has something to show and the run can be moved whole
            // without letting go of the leg first.
            selectedSketchIds: part
              ? s.selectedSketchIds.includes(part.pathId)
                ? s.selectedSketchIds
                : [part.pathId]
              : s.selectedSketchIds,
            selectedIds: part ? [] : s.selectedIds,
          })),

        insertSketchVertex: (pathId, index, at, carryPen = true) =>
          commit((s) => {
            const path = s.sketch.find((k) => k.id === pathId);
            if (!path) return {};
            const step = drawStep(s.snap, s.snapStep);
            const on = { x: snapValue(at.x, step, true), y: snapValue(at.y, step, true) };
            return {
              sketch: s.sketch.map((k) => (k.id === pathId ? insertVertex(k, index, on) : k)),
              // The new junction is what you just made, so it is what is selected.
              selectedSketchPart: { pathId, kind: 'vertex' as const, index: index + 1 },
              // ...and the pen carries on from it. Putting a junction somewhere
              // is almost always the first half of "and a wall goes off here";
              // making that a second, separate gesture would be ceremony.
              // Not with the წერტილები tool, which only puts dots down.
              ...(carryPen ? { penPoints: [on] } : {}),
            };
          }),

        removeSketchVertex: (pathId, index) =>
          commit((s) => {
            const path = s.sketch.find((k) => k.id === pathId);
            if (!path) return {};
            const next = removeVertex(path, index);
            return {
              // Nothing left worth keeping means the run goes with the junction.
              sketch: next
                ? s.sketch.map((k) => (k.id === pathId ? next : k))
                : s.sketch.filter((k) => k.id !== pathId),
              selectedSketchPart: null,
              selectedSketchIds: next ? s.selectedSketchIds : [],
            };
          }),

        closeSketchPath: (pathId, closed) =>
          commit((s) => ({
            sketch: s.sketch.map((k) =>
              // Two points enclose nothing, so there is no loop to make of them.
              k.id === pathId && k.points.length > 2 ? { ...k, closed } : k,
            ),
          })),

        setLegAngle: (pathId, index, deg) =>
          commit((s) => ({
            sketch: s.sketch.map((k) => (k.id === pathId ? setLegAngle(k, index, deg) : k)),
          })),

        selectSketch: (id, additive = false) =>
          set((s) => {
            if (!id) return { selectedSketchIds: [], selectedSketchPart: null };
            if (!additive) {
              return { selectedSketchIds: [id], selectedIds: [], selectedMeasureId: null };
            }
            return {
              selectedSketchIds: s.selectedSketchIds.includes(id)
                ? s.selectedSketchIds.filter((x) => x !== id)
                : [...s.selectedSketchIds, id],
            };
          }),
      };
    },
    {
      // With a backend, only preferences are kept locally, and under their own
      // key — see PREFS_KEY for why sharing the old one would destroy data.
      name: isConfigured ? PREFS_KEY : STORAGE_KEY,
      version: PERSIST_VERSION,
      storage: safeStorage,
      // v2 stored a single top-level `pieces` array instead of named drawings.
      // `merge` normalises either shape, so migration mostly passes through.
      migrate: (persisted, version) => migratePersisted(persisted, version) as EditorState,
      /**
       * The persist middleware swallows anything `merge` throws: the store is
       * left on its empty defaults and the next autosave writes those over the
       * user's saved work. That is the worst possible failure mode and it is
       * completely silent, so it gets reported here instead — loudly, and
       * before the banner tells the user to export what is left.
       */
      onRehydrateStorage: () => (_state, error) => {
        if (!error) return;
        console.error('შენახული მონაცემების წაკითხვა ვერ მოხერხდა', error);
        onStorageFailure(
          'შენახული ნახაზი ვერ ჩაიტვირთა და შესაძლოა დაიკარგოს. გააკეთე ექსპორტი და გადატვირთე გვერდი.',
        );
      },
      /**
       * With a backend, company data belongs to the server and only the
       * per-device preferences are written locally. Without one, everything is
       * saved exactly as before so the offline path is unchanged.
       */
      partialize: (s) => {
        const prefs = Object.fromEntries(
          PREF_KEYS.map((key) => [key, s[key]]),
        ) as Partial<EditorState>;
        if (isConfigured) return prefs;
        return {
          ...prefs,
          materials: s.materials,
          removedBuiltins: s.removedBuiltins,
          documents: s.documents,
          activeDocId: s.activeDocId,
          warehouses: s.warehouses,
        };
      },
      merge: (persisted, current) => {
        const saved = (persisted ?? {}) as Partial<EditorState> & { pieces?: Piece[] };

        // Preferences only; the catalog and drawings arrive from the server.
        if (isConfigured) {
          return {
            ...current,
            ...saved,
            measureStyle: normalizeMeasureStyle(saved.measureStyle),
            lengthVisibility: normalizeLengthVisibility(saved.lengthVisibility),
            layoutFilters: normalizeLayoutFilters(saved.layoutFilters),
            boltsShown: normalizeBoltKinds(saved.boltsShown),
            objectVisibility: normalizeObjectVisibility(saved.objectVisibility),
            panelDepth: normalizePanelDepth(saved.panelDepth),
            pdfVisibility: normalizePdfVisibility(saved.pdfVisibility),
            pdfSizes: normalizePdfSizes(saved.pdfSizes),
            pdfSheet: normalizeSheetSize(saved.pdfSheet),
            pdfScale: normalizePdfScale(saved.pdfScale),
            jsonExport: normalizeJsonExport(saved.jsonExport),
            inspectorTab:
              saved.inspectorTab === undefined
                ? current.inspectorTab
                : normalizeInspectorTab(saved.inspectorTab),
            dataLoaded: false,
          };
        }

        // `sketch` has to come from the restored active drawing for the same
        // reason `pieces` does: the top-level copy is a mirror, and a reload
        // that trusts the mirror over the document shows the lines of whichever
        // drawing happened to be open when the tab was last written.
        const restored = restoreDocuments(saved);
        const { activeDocId, sketch, measures } = restored;
        // The catalog first: it is what finds the company's own retired items.
        const materials = mergeCatalog(saved.materials, saved.removedBuiltins);
        const documents = retiredDocuments(restored.documents);
        const pieces = retiredPieces(restored.pieces);
        return {
          ...current,
          ...saved,
          materials,
          warehouses: restoreWarehouses(saved.warehouses, materials),
          documents,
          activeDocId,
          pieces,
          sketch,
          measures,
          // See normalizeInspectorTab: a tab that no longer exists opens an
          // empty panel, and `migrate` does not run within the same version.
          inspectorTab:
            saved.inspectorTab === undefined
              ? current.inspectorTab
              : normalizeInspectorTab(saved.inspectorTab),
          selectedIds: [],
          selectedSketchIds: [],
          // Reopening in a mode that swallows clicks would be baffling.
          tool: 'select',
          measureFirst: null,
          selectedMeasureId: null,
          measureStyle: normalizeMeasureStyle(saved.measureStyle),
          lengthVisibility: normalizeLengthVisibility(saved.lengthVisibility),
          layoutFilters: normalizeLayoutFilters(saved.layoutFilters),
          boltsShown: normalizeBoltKinds(saved.boltsShown),
          objectVisibility: normalizeObjectVisibility(saved.objectVisibility),
          panelDepth: normalizePanelDepth(saved.panelDepth),
          pdfVisibility: normalizePdfVisibility(saved.pdfVisibility),
          pdfSizes: normalizePdfSizes(saved.pdfSizes),
          pdfSheet: normalizeSheetSize(saved.pdfSheet),
          pdfScale: normalizePdfScale(saved.pdfScale),
          jsonExport: normalizeJsonExport(saved.jsonExport),
          penPerimeter: 'free',
          penPoints: [],
          clipboard: [],
          past: [],
          future: [],
          dialog: null,
          toast: null,
          storageError: null,
          guideX: null,
          guideY: null,
          paletteQuery: '',
        };
      },
    },
  ),
);

// The plan's panel thickness lives in geometry (`planH`), where every plan
// size is read; keep it with the setting from the first state on.
setPanelDepthOverride(useEditorStore.getState().panelDepth);
useEditorStore.subscribe((s, prev) => {
  if (s.panelDepth !== prev.panelDepth) setPanelDepthOverride(s.panelDepth);
});

// Route storage failures into the store so the header can show a warning.
onStorageFailure = (message) => {
  const { storageError } = useEditorStore.getState();
  if (storageError !== message) useEditorStore.setState({ storageError: message });
};

/**
 * Restores the drawing list. Handles state saved before named drawings existed,
 * where a single `pieces` array lived at the top level.
 */
export function restoreDocuments(saved: Partial<EditorState> & { pieces?: Piece[] }): {
  documents: DrawingDoc[];
  activeDocId: string;
  pieces: Piece[];
  sketch: SketchPath[];
  measures: MeasureLine[];
} {
  const stored = Array.isArray(saved.documents) ? saved.documents : [];
  const documents = stored
    .filter((d): d is DrawingDoc => !!d && typeof d.id === 'string')
    .map((d) => ({
      id: d.id,
      name: typeof d.name === 'string' && d.name ? d.name : 'ნახაზი',
      // statuses arrived after the title block; none reads as a real job
      status: isDrawingStatus(d.status) ? d.status : 'active',
      updatedAt: typeof d.updatedAt === 'number' ? d.updatedAt : Date.now(),
      pieces: Array.isArray(d.pieces) ? d.pieces : [],
      // and the sketch after those — a drawing made before the pen has none
      sketch: Array.isArray(d.sketch) ? d.sketch : [],
      // and the measured lines after the sketch
      measures: Array.isArray(d.measures) ? d.measures : [],
      // title-block fields arrived after named drawings did
      projectName: typeof d.projectName === 'string' ? d.projectName : '',
      revision: typeof d.revision === 'string' && d.revision ? d.revision : 'A',
      // 0 means "auto scale"; anything invalid falls back to 1:50
      scale: typeof d.scale === 'number' && d.scale >= 0 ? d.scale : 50,
      // and the drawing-info window after everything else
      ...(d.info && typeof d.info === 'object' ? { info: d.info } : {}),
    }));

  if (!documents.length) {
    const doc = newDoc('ნახაზი 1', Array.isArray(saved.pieces) ? saved.pieces : []);
    return {
      documents: [doc],
      activeDocId: doc.id,
      pieces: doc.pieces,
      sketch: doc.sketch,
      measures: doc.measures,
    };
  }

  const active = documents.find((d) => d.id === saved.activeDocId) ?? documents[0];
  return {
    documents,
    activeDocId: active.id,
    pieces: active.pieces,
    sketch: active.sketch,
    measures: active.measures,
  };
}

/**
 * Restores the warehouse list, inventing entries for any store id that stock
 * still references — otherwise counted quantities would become unreachable.
 */
export function restoreWarehouses(stored: Warehouse[] | undefined, materials: Material[]): Warehouse[] {
  const warehouses: Warehouse[] = Array.isArray(stored)
    ? stored
        .filter((w): w is Warehouse => !!w && typeof w.id === 'string')
        .map((w) => ({ id: w.id, name: String(w.name ?? w.id) }))
    : [];

  const known = new Set(warehouses.map((w) => w.id));
  for (const m of materials) {
    for (const key of Object.keys(m.stock)) {
      if (!known.has(key)) {
        known.add(key);
        warehouses.push({
          id: key,
          name: key === DEFAULT_WAREHOUSE.id ? DEFAULT_WAREHOUSE.name : key,
        });
      }
    }
  }

  return warehouses.length ? warehouses : [{ ...DEFAULT_WAREHOUSE }];
}

/**
 * Rebuilds the catalog from localStorage:
 *  - repairs/validates every stored material,
 *  - keeps user edits to built-ins (names, sizes, colours, stock),
 *  - re-adds built-ins that a newer app version introduced,
 *  - respects built-ins the user deleted on purpose.
 */
export function mergeCatalog(
  stored: Material[] | undefined,
  removedBuiltins: string[] | undefined,
): Material[] {
  if (!Array.isArray(stored) || stored.length === 0) {
    const seeds = createSeedMaterials();
    applySizeFixes(seeds);
    return seeds;
  }

  const taken = new Set<string>();
  const materials: Material[] = [];
  for (const raw of stored) {
    const m = sanitizeMaterial(raw, taken);
    if (!m) continue;
    taken.add(m.id);
    materials.push(m);
  }
  applySizeFixes(materials);
  retireBuiltins(materials);

  // Every built-in, always - one removed before built-ins became permanent
  // (`removedBuiltins`) comes back too (the user, 2026-11-04).
  void removedBuiltins;
  for (const seed of createSeedMaterials()) {
    if (!taken.has(seed.id)) materials.push(seed);
  }

  return materials.length ? materials : createSeedMaterials();
}

/**
 * Which ჭანჭიკი kinds the open drawing has on (lib/boltKinds.ts). Selects the
 * stored object, which keeps its identity between renders, and reads it out
 * only when it changes.
 */
export function useKindsOn(): KindsOn {
  const raw = useEditorStore((s) => s.documents.find((d) => d.id === s.activeDocId)?.info?.bolts);
  return useMemo(() => normalizeKindsOn(raw), [raw]);
}

/*
 * The automatic ჭანჭიკები (the user, 2026-12-12; lib/autoBolts.ts): redone a
 * moment after the panels, fillers or corners of the open drawing change -
 * after a drag settles, not on every frame of it. Undo lands on a state whose
 * pieces already match its panels, so a pass after it changes nothing.
 */
let autoKey = '';
let autoTimer: ReturnType<typeof setTimeout> | null = null;
function runAutoBolts() {
  autoTimer = null;
  const s = useEditorStore.getState();
  const byId = new Map(s.materials.map((m) => [m.id, m]));
  const pieces = autoBolts(s.pieces, byId, s.materials, s.sketch, uid);
  if (pieces !== s.pieces) s.applyAutoBolts(pieces);
}
useEditorStore.subscribe((s, prev) => {
  if (s.pieces === prev.pieces && s.materials === prev.materials && s.activeDocId === prev.activeDocId) return;
  const byId = new Map(s.materials.map((m) => [m.id, m]));
  const key = s.activeDocId + '#' + s.materials.length + '#' + structureKey(s.pieces, byId);
  if (key === autoKey) return;
  autoKey = key;
  if (autoTimer) clearTimeout(autoTimer);
  autoTimer = setTimeout(runAutoBolts, 250);
});
