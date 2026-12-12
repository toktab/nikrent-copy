/** Material categories (fixed set, mirrors the CATS map of the v1 prototype). */
export type Category = 'panel' | 'waler' | 'corner' | 'post' | 'filler' | 'rod' | 'acc';

/** How a material is drawn on the surface and in the palette swatch. */
export type Shape = 'rect' | 'L' | 'line';

/**
 * What the 3D view does with edges that are behind other pieces:
 * drop them entirely, draw them dashed, or show everything (x-ray, handy for
 * checking ties buried inside a column).
 */
export type HiddenLineMode = 'hide' | 'dashed' | 'show';

/** The inspector's three working views. */
export type InspectorTab = 'recommend' | 'corners' | 'bom' | 'inventory';

/**
 * Stock is held per warehouse: `{ [warehouseId]: quantity }`. Companies that
 * only ever use one store see a single number in the UI and never meet the
 * concept. See `lib/inventory.ts` for the helpers.
 */
export type StockByWarehouse = Record<string, number>;

export interface Material {
  /** stable id (slug); built-ins keep a fixed id forever */
  id: string;
  /** Georgian display name, e.g. "პანელი 45*300" */
  name: string;
  category: Category;
  /**
   * Width in cm — the first dimension in a name like "პანელი 30*300".
   * This IS drawn: it is the length the piece occupies along a column face.
   */
  w: number;
  /**
   * Height in cm — the second dimension in "პანელი 30*300" (i.e. 300).
   * The drawing surface is a PLAN view, so this is vertical, points out of the
   * page, and is NOT drawn. It is what formwork area (w × h) is computed from.
   */
  h: number;
  /**
   * Plan thickness in cm — the piece's other on-screen dimension.
   * Du panels are always 9 cm thick; other categories use their own profile.
   */
  depth: number;
  shape: Shape;
  /**
   * An L-profile's leg thickness in cm, when it is not the panel's 9 cm - a
   * გარე კუთხე is a thin 0.1 cm angle. Absent: the panel-thickness rule in
   * `cornerLeg`. Means nothing for any other shape.
   */
  leg?: number;
  /** hex colour; defaults to the category colour */
  color: string;
  /** true for the original 41 Du materials, false for user-created ones */
  builtin: boolean;
  /** inventory: how many the company owns, per warehouse */
  stock: StockByWarehouse;
  /** unit weight in kg (0 = unknown) — drives crane and truck loads */
  weight: number;
  /** supplier's own designation for the part (აღნიშვნა) */
  article: string;
  supplier: string;
}

/** The worked-out rules that skip a fresh piece (Piece.fresh) - see lib/fresh.ts. */
export type FreshGroup = 'rods' | 'walers' | 'cc';

/** A placed instance on the drawing surface. */
export interface Piece {
  id: string;
  materialId: string;
  /** cm, top-left of the un-rotated box in world coordinates */
  x: number;
  y: number;
  /** rotation in degrees, any angle */
  rot: number;
  /**
   * Elevation of the piece's underside in cm, 0 = on the ground.
   *
   * The 2D surface is a plan view and ignores this entirely — two pieces at
   * different heights sit on top of each other in plan, which is correct. It
   * exists so stacked courses and waler rings are real, counted pieces rather
   * than a multiplier, and so the 3D view can show them at the right height.
   */
  z?: number;
  /**
   * The pieces this one shares a worked-out კონექტორი joint with that has been
   * taken off the drawing - moved somewhere else by hand, or removed. Kept on
   * the piece so the choice follows the joint when the wall is moved, saves
   * with the drawing, and undoes like any other edit. ჭანჭიკები ->
   * ავტომატურად დასმა clears it.
   */
  boltsOff?: string[];
  /**
   * Put there by the fill or a recommendation, not by hand. Absent means hand
   * placed - which is what everything placed before this existed was.
   *
   * The architect draws a wall, sets the corners by hand (კუთხე, ჩაკერება) and
   * has the rest filled between them; with "ხელით დასმულის შენარჩუნება" on, a
   * fill keeps what he placed and freely replaces what an earlier fill put
   * there. The inspector switches a piece between the two.
   */
  auto?: true;
  /**
   * Dropped in from a შაბლონი (the user, 2026-11-16): the template's id, and
   * one id shared by every piece of that one drop. A drawing with a column
   * template put down four times has four instances - what the კომპლექტის
   * ფასი in the export counts, at the template's price each.
   */
  tpl?: string;
  tplInst?: string;
  /**
   * Put down (by hand, a fill, a template, a paste) since the last
   * "ავტომატურად თავიდან დასმა". Nothing is worked out for it - no ვოლერი, no
   * შტირი, no corner connector - until that button is pressed again (the
   * user, 2026-12-05: panels added to test a template brought walers with
   * them; "nothing is added by itself, only from the ჭანჭიკები menu").
   */
  fresh?: true;
  /**
   * The rule groups this fresh piece has been let into by a ჭანჭიკები row
   * click (the user, 2026-12-09: clicking a kind's row puts that kind down by
   * its rules, right then). Only that group sees it; the full reset clears
   * this together with `fresh`. See lib/fresh.ts.
   */
  settled?: FreshGroup[];
  /**
   * A ჭანჭიკი put down by its rule - by ავტომატურად თავიდან დასმა or a row
   * click - not by hand. Absent on a ჭანჭიკი means it was put down by hand,
   * and a row click asks before it overwrites one (the user, 2026-12-09).
   */
  byRule?: true;
  /**
   * How many this one mark stands for (the user, 2026-12-05: "drag 100 დგარი
   * into the project"): one symbol put anywhere, even hidden, and the lists
   * and the PDF count it this many times. Absent is 1.
   */
  qty?: number;
  /**
   * Not drawn - on the plan or the PDF - but counted (the user, 2026-12-12:
   * a template can carry objects nobody should see on the sheet). Picked with
   * the rest of its template drop; the inspector shows it again.
   */
  hidden?: true;
}

/** Everything a material needs except its identity flags. */
export type MaterialDraft = Omit<Material, 'id' | 'builtin'>;

/** A physical store the company keeps formwork in. */
export interface Warehouse {
  id: string;
  name: string;
}

/**
 * A named drawing. The catalog and stock are company-wide and shared across
 * drawings; only the placed pieces belong to a document.
 */
/**
 * A drawn reference line: the wall layout, before any formwork exists.
 *
 * Right angles only, which is not a shortcut. Formwork is built square, the
 * catalog's corner profiles are 90°, and a junction at any other angle has no
 * component that closes it — so an angled sketch would be drawing something
 * the tool could never tell you how to build. Consecutive points therefore
 * always share an x or a y.
 *
 * Kept in plan world centimetres, like everything else on the surface. It is
 * reference geometry and never appears in the bill of materials: nobody
 * delivers a line.
 */
export interface SketchPath {
  id: string;
  /** orthogonal polyline, plan world cm */
  points: Array<{ x: number; y: number }>;
  /** the last point joins back to the first - a closed room outline */
  closed?: boolean;
  /**
   * Which face of the pour this line is, and therefore which way the formwork
   * stands off it.
   *
   * A wall is two lines. The outer one has the concrete on the inside of it and
   * the panels outside; the inner one - the void, the room, the lift shaft -
   * has the concrete outside it and the panels standing in the hole. The
   * geometry alone cannot tell the two apart: an L drawn for a wall's outer
   * face and an L drawn for its inner face are the same six numbers.
   *
   * So the pen asks, once, which kind of line is being drawn, and the answer
   * lives on the line for good. Absent means outer, which is what every line
   * drawn before this existed was taken to be.
   */
  perimeter?: 'outer' | 'inner';
}

/**
 * A measured line the user put on the drawing: "from here to there is this far".
 *
 * Free in direction, unlike a sketch leg - a check dimension is taken wherever
 * the question is, across a corner or on a diagonal. Annotation only: it never
 * reaches the bill of materials and the fill never builds against it. Plan
 * world centimetres, like everything else on the surface.
 */
export interface MeasureLine {
  id: string;
  a: { x: number; y: number };
  b: { x: number; y: number };
}

/**
 * Where a drawing stands as a job, and so whether it holds stock.
 *
 * - `active` - a real job: what it places is spoken for, and every other
 *   drawing sees that much less in the yard.
 * - `unimportant` - a sketch, an offer, a what-if: it draws as if the yard were
 *   bottomless and holds nothing back from anyone.
 * - `finished` - the job is back: its parts count as returned, free again.
 */
export type DrawingStatus = 'unimportant' | 'active' | 'finished';

export interface DrawingDoc {
  id: string;
  name: string;
  /** absent on drawings saved before statuses existed, which read as active */
  status?: DrawingStatus;
  /** epoch ms of the last edit */
  updatedAt: number;
  pieces: Piece[];
  /** the layout the formwork is being set out to — see SketchPath */
  sketch: SketchPath[];
  /** measured check lines placed with the measure tool — see MeasureLine */
  measures: MeasureLine[];
  /** title-block fields for the printable drawing */
  projectName: string;
  revision: string;
  /** drawn-to scale denominator, e.g. 50 for 1:50 */
  scale: number;
  /** the job's own details - the drawing-info window; absent on older drawings */
  info?: DrawingInfo;
}

/**
 * What the drawing is for, outside the formwork itself (the user, 2026-11-01):
 * who it is for, so far. Kept as one object so the fields still to come land
 * in the same column without another migration.
 */
/**
 * The prices the export prints (the user, 2026-11-16), all set by hand in the
 * export window and kept with the drawing.
 */
export interface DrawingPrices {
  /** print the ფასი block at all */
  show?: boolean;
  /** one price typed in, ₾ */
  manual?: number | null;
  /** price of one m² of formwork, ₾ - times the კვადრატულობა */
  perM2?: number | null;
  /** per-unit price of each template (column) on the drawing, by template id - over its own */
  templates?: Record<string, number | null>;
}

export interface DrawingInfo {
  clientName?: string;
  /**
   * Amounts set by hand for this drawing, by material id (the user,
   * 2026-12-05: "edit the amount of some objects before getting the PDF").
   * They replace the counted number in the list, ნაშთი and the PDF.
   */
  qtyOverrides?: Record<string, number>;
  /**
   * Parts left off this drawing's PDF sheet, by material id - still in its
   * list (the user, 2026-12-12, the export's ობიექტები window).
   */
  pdfHidden?: string[];
  prices?: DrawingPrices;
  /** which ჭანჭიკი kinds this drawing has on - see lib/boltKinds.ts; absent, none */
  bolts?: Partial<Record<string, boolean>>;
}

/** Undo/redo unit: everything a user edit can change. */
export interface DocSnapshot {
  materials: Material[];
  pieces: Piece[];
  sketch: SketchPath[];
  measures: MeasureLine[];
  removedBuiltins: string[];
}

/** Parameters of the array/repeat tool. */
export interface ArrayOptions {
  count: number;
  /** centre-to-centre spacing in cm */
  pitch: number;
  /**
   * 'z' stacks the copies upward instead of across the plan — how a column is
   * built course by course without the wizard.
   */
  axis: 'x' | 'y' | 'z';
}

/** Input for the column formwork assembly generator. */
export interface ColumnSpec {
  /** column cross-section in cm */
  sectionX: number;
  sectionY: number;
  /** pour height in cm */
  height: number;
  /** vertical spacing between waler rings, cm */
  walerSpacing: number;
  /** where to drop the assembly, world cm */
  originX: number;
  originY: number;
  includeWalers: boolean;
  includeTies: boolean;
  includeCorners: boolean;
}

/**
 * Input for the straight-wall shortcut.
 *
 * Not a second way of building a wall — it draws a two-point run and fills it,
 * so the one generator does the work. What is left here is only what a straight
 * run needs that a drawn one already knows: how long it is, and where to put
 * it. No corner option, because a straight run has none.
 */
export interface WallRunSpec {
  /** wall run in cm */
  length: number;
  /** concrete thickness in cm, centred on the run */
  thickness: number;
  /** pour height in cm */
  height: number;
  /** where the run starts, world cm */
  originX: number;
  originY: number;
}

/** Shape of an exported catalog file (materials + stock, no drawing). */
export interface CatalogFile {
  app: 'du-formwork';
  kind: 'catalog';
  version: number;
  exportedAt: string;
  materials: Material[];
  warehouses?: Warehouse[];
}

/**
 * Shape of an exported drawing file.
 *
 * Version 3 carries the whole drawing, not just the panels: a file taken to
 * another computer has to open as the same drawing, and before it did the
 * setting-out lines, the title block and any material that machine's catalog
 * lacked were all quietly left behind. Materials travel as definitions only,
 * for the ones the pieces use - stock is company data and stays at home.
 */
export interface LayoutFile {
  app: 'du-formwork';
  kind: 'layout';
  version: number;
  exportedAt: string;
  name?: string;
  projectName?: string;
  revision?: string;
  scale?: number;
  pieces: Piece[];
  /** `legs` - each leg's length, cm - only when the export was asked for lengths */
  sketch?: Array<SketchPath & { legs?: number[] }>;
  /** `length` in cm, likewise only when asked for */
  measures?: Array<MeasureLine & { length?: number }>;
  materials?: Material[];
}

/** Modal currently open (kept out of persisted state). */
export type DialogState =
  | { kind: 'material'; materialId?: string }
  | { kind: 'sheet-import' }
  | { kind: 'array' }
  | { kind: 'column-wizard' }
  | { kind: 'wall-wizard' }
  | { kind: 'sketch-fill'; pathIds: string[] }
  | { kind: 'templates' }
  | { kind: 'warehouses' }
  | { kind: 'title-block' }
  | { kind: 'documents' }
  | { kind: 'users' }
  | { kind: 'errors' }
  | { kind: 'password' }
  | { kind: 'display-settings' }
  | { kind: 'settings' }
  | { kind: 'drawing-info' }
  | { kind: 'calc' }
  | { kind: 'remaining' }
  | { kind: 'project'; docId: string }
  | { kind: 'export'; tab: 'pdf' | 'json' }
  | { kind: 'drawing-size' }
  | { kind: 'backup' }
  | { kind: 'shortcuts' }
  | { kind: 'command' }
  | { kind: 'tour' }
  | {
      kind: 'confirm';
      title: string;
      message: string;
      confirmLabel: string;
      danger?: boolean;
      onConfirm: () => void;
      /** a second way to go on, between cancel and confirm */
      altLabel?: string;
      onAlt?: () => void;
    }
  | null;

/** Pan/zoom of the drawing surface. */
export interface ViewTransform {
  /** screen px per cm */
  zoom: number;
  panX: number;
  panY: number;
}
