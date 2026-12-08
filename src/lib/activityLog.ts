import type { StoreApi, UseBoundStore } from 'zustand';
import { supabase } from './supabase';

/**
 * Who did what, and when - the ⋯ menu's ლოგები page reads what this writes.
 *
 * Asked for by the user (2026-12-08): every edit by every person - adds,
 * deletes, moves, side changes, ყველას შევსება, ავტომატურად თავიდან დასმა, PDF
 * exports with the settings used - grouped by person and drawing, with the
 * machine (IP) each change came from.
 *
 * How it is captured: rather than a call in each of the store's hundred-odd
 * actions, the store's user-facing actions are wrapped once (`installActivityLog`).
 * The wrapper keeps the state before and after and works out what actually
 * changed - pieces added and removed by name, how many moved, which lines changed
 * side - so a log line says the same thing however the change was made. Actions
 * that load or adopt other people's work from the server (`hydrateFromServer`,
 * `adoptServerDocument`) are deliberately not wrapped: those changes were made
 * and logged by whoever made them.
 *
 * A drag calls its action sixty times a second, so consecutive calls of the same
 * kind on the same drawing are merged into one entry ("გადაადგილება · 12 ელემენტი")
 * and sent a few seconds after the hand stops. The IP is not sent by the browser
 * at all - it cannot know its own public address - but stamped by the database
 * from the request (migration 0018).
 *
 * Logging must never get in the way of the work: every path is wrapped and a
 * failure is dropped. Without a server (the offline mode) nothing is recorded.
 */

// ── what gets logged ───────────────────────────────────────────────────────

/** One finished entry, as it is sent to `activity_log`. */
export interface ActivityRow {
  action: string;
  label: string;
  summary: string;
  details: { lines: string[]; count?: number; settings?: unknown };
  doc_id: string | null;
  doc_name: string | null;
  occurred_at: string;
}

/**
 * The actions worth a log line, with the words for them. Several actions share a
 * `group` where they are the same thing to the reader (every way of moving is a
 * move), so a drag and the arrow keys after it merge into one entry.
 */
const ACTIONS: Record<string, { label: string; group?: string }> = {
  // pieces
  addPiece: { label: 'ელემენტის დამატება' },
  insertPieces: { label: 'ელემენტების ჩასმა' },
  deleteSelected: { label: 'წაშლა' },
  duplicateSelected: { label: 'დუბლირება' },
  pasteClipboard: { label: 'ჩასმა (Ctrl+V)' },
  cutSelection: { label: 'ამოჭრა' },
  arraySelection: { label: 'მასივი' },
  generateColumn: { label: 'კოლონის ავტომატური აწყობა' },
  generateWallRun: { label: 'კედლის ავტომატური აწყობა' },
  clearPieces: { label: 'ზედაპირის გასუფთავება' },
  replaceLayout: { label: 'განლაგების შეცვლა' },
  importDrawing: { label: 'ნახაზის იმპორტი' },
  appendSketch: { label: 'ხაზების იმპორტი' },
  beginDrag: { label: 'გადაადგილება', group: 'move' },
  moveSelectionBy: { label: 'გადაადგილება', group: 'move' },
  nudgeSelection: { label: 'გადაადგილება', group: 'move' },
  moveSelectionSpatially: { label: 'გადაადგილება', group: 'move' },
  endDrag: { label: 'გადაადგილება', group: 'move' },
  setPosition: { label: 'პოზიციის შეცვლა', group: 'move' },
  setElevation: { label: 'სიმაღლის შეცვლა', group: 'elevation' },
  nudgeElevation: { label: 'სიმაღლის შეცვლა', group: 'elevation' },
  rotateSelected: { label: 'მოტრიალება', group: 'rotate' },
  setRotation: { label: 'მოტრიალება', group: 'rotate' },
  alignToGrid: { label: 'ბადეზე გასწორება' },
  replaceSelected: { label: 'ელემენტის შეცვლა' },
  setSelectedQty: { label: 'რაოდენობის შეცვლა' },
  addPostKit: { label: 'დგარის დამატება' },
  // ჭანჭიკები
  takeBolt: { label: 'ჭანჭიკის შეცვლა', group: 'bolt' },
  takeRod: { label: 'შტირის შეცვლა', group: 'bolt' },
  takeLatch: { label: 'ჩამკეტის შეცვლა', group: 'bolt' },
  takeNut: { label: 'ქანჩის შეცვლა', group: 'bolt' },
  placeRodStack: { label: 'შტირის დასმა', group: 'bolt' },
  placeNutStack: { label: 'ქანჩის დასმა', group: 'bolt' },
  placeLatchStack: { label: 'ჩამკეტის დასმა', group: 'bolt' },
  resetBolts: { label: 'ავტომატურად თავიდან დასმა' },
  // drawn lines
  penFinish: { label: 'ხაზის დახაზვა' },
  addSketchPaths: { label: 'ხაზების დამატება' },
  setSketchPerimeter: { label: 'მხარის შეცვლა (შიდა / გარე)' },
  flipWallSide: { label: 'მხარის შეცვლა (შიდა / გარე)' },
  dragSketch: { label: 'ხაზის გადაადგილება', group: 'sketch-move' },
  dragSketchAll: { label: 'ხაზის გადაადგილება', group: 'sketch-move' },
  insertSketchVertex: { label: 'წერტილის დამატება ხაზზე' },
  removeSketchVertex: { label: 'წერტილის წაშლა ხაზიდან' },
  setLegAngle: { label: 'ხაზის კუთხის შეცვლა', group: 'leg' },
  setLegLength: { label: 'ხაზის სიგრძის შეცვლა', group: 'leg' },
  closeSketchPath: { label: 'ხაზის დახურვა / გახსნა' },
  fillSketch: { label: 'ხაზის შევსება' },
  applyFillVariants: { label: 'რეკომენდაციის გამოყენება' },
  applyLayout: { label: 'რეკომენდაციის გამოყენება' },
  scaleDrawing: { label: 'ნახაზის მასშტაბირება' },
  // measures
  measureFinish: { label: 'გაზომვა' },
  reopenMeasure: { label: 'გაზომვის შეცვლა', group: 'measure-edit' },
  deleteMeasure: { label: 'გაზომვის წაშლა' },
  // undo
  undo: { label: 'დაბრუნება (Ctrl+Z)', group: 'undo' },
  redo: { label: 'გამეორება', group: 'redo' },
  // drawings
  newDocument: { label: 'ახალი ნახაზი' },
  switchDocument: { label: 'ნახაზის გახსნა' },
  renameDocument: { label: 'ნახაზის სახელის შეცვლა', group: 'rename' },
  setDocumentStatus: { label: 'ნახაზის სტატუსის შეცვლა' },
  duplicateDocument: { label: 'ნახაზის დუბლირება' },
  deleteDocument: { label: 'ნახაზის წაშლა' },
  setTitleBlock: { label: 'შტამპის შეცვლა', group: 'title' },
  setDrawingInfo: { label: 'ნახაზის ინფორმაციის შეცვლა', group: 'info' },
  setUnderlay: { label: 'ქვედა ფენის (PDF) შეცვლა' },
  // catalog and stock
  addMaterial: { label: 'კომპონენტის დამატება' },
  updateMaterial: { label: 'კომპონენტის შეცვლა', group: 'material' },
  setMaterialWeight: { label: 'წონის შეცვლა', group: 'material' },
  deleteMaterial: { label: 'კომპონენტის წაშლა' },
  setStock: { label: 'მარაგის შეცვლა', group: 'stock' },
  setAllStock: { label: 'მარაგის შეცვლა (ყველა)' },
  fillMissingWeights: { label: 'წონების შევსება' },
  importMaterials: { label: 'კატალოგის იმპორტი' },
  replaceCatalog: { label: 'კატალოგის ჩანაცვლება' },
  resetCatalog: { label: 'ჩაშენებული კატალოგის აღდგენა' },
  addWarehouse: { label: 'საწყობის დამატება' },
  renameWarehouse: { label: 'საწყობის სახელის შეცვლა', group: 'warehouse' },
  deleteWarehouse: { label: 'საწყობის წაშლა' },
  setCalcRule: { label: 'დათვლის წესის შეცვლა', group: 'calc' },
  setAreaOff: { label: 'დათვლის წესის შეცვლა', group: 'calc' },
  resetCalcRules: { label: 'დათვლის წესების აღდგენა' },
};

/** Exported for the tests, which hold the table to the store's real action names. */
export const LOGGED_ACTIONS: readonly string[] = Object.keys(ACTIONS);

// ── the diff a log line is made of ─────────────────────────────────────────

interface PieceLike {
  id: string;
  materialId: string;
  x: number;
  y: number;
  z?: number;
  rot: number;
}
interface PathLike {
  id: string;
  points: Array<{ x: number; y: number }>;
  closed?: boolean;
  perimeter?: 'outer' | 'inner';
}
interface DocLike {
  id: string;
  name: string;
  status?: string;
}
interface NamedLike {
  id: string;
  name: string;
}

/** The parts of the editor state a log line is worked out from. */
export interface Snapshot {
  pieces: PieceLike[];
  sketch: PathLike[];
  measures: Array<{ id: string }>;
  documents: DocLike[];
  materials: NamedLike[];
  warehouses: NamedLike[];
  activeDocId: string;
  calcRules?: unknown;
}

function pick(s: Snapshot): Snapshot {
  return {
    pieces: s.pieces,
    sketch: s.sketch,
    measures: s.measures,
    documents: s.documents,
    materials: s.materials,
    warehouses: s.warehouses,
    activeDocId: s.activeDocId,
    calcRules: s.calcRules,
  };
}

/** Nothing the log cares about moved: a Delete with nothing selected, a click that changed nothing. */
function unchanged(a: Snapshot, b: Snapshot): boolean {
  return (
    a.pieces === b.pieces &&
    a.sketch === b.sketch &&
    a.measures === b.measures &&
    a.documents === b.documents &&
    a.materials === b.materials &&
    a.warehouses === b.warehouses &&
    a.activeDocId === b.activeDocId &&
    a.calcRules === b.calcRules
  );
}

function countBy(list: PieceLike[], name: (id: string) => string): string {
  const counts = new Map<string, number>();
  for (const p of list) counts.set(name(p.materialId), (counts.get(name(p.materialId)) ?? 0) + 1);
  return [...counts]
    .sort((a, b) => b[1] - a[1])
    .map(([n, c]) => `${n} × ${c}`)
    .join(', ');
}

const SIDE: Record<string, string> = { outer: 'გარე', inner: 'შიდა' };

/**
 * What changed between two states, as plain Georgian lines - the log's details.
 * Exported for the tests.
 */
export function describeChange(before: Snapshot, after: Snapshot): string[] {
  const lines: string[] = [];
  const nameOf = (id: string) =>
    after.materials.find((m) => m.id === id)?.name ?? before.materials.find((m) => m.id === id)?.name ?? id;

  // Pieces - only when they are the same drawing's, or switching drawings
  // would read as every piece being deleted and re-added.
  if (before.activeDocId === after.activeDocId && before.pieces !== after.pieces) {
    const was = new Map(before.pieces.map((p) => [p.id, p]));
    const now = new Map(after.pieces.map((p) => [p.id, p]));
    const added = after.pieces.filter((p) => !was.has(p.id));
    const removed = before.pieces.filter((p) => !now.has(p.id));
    let moved = 0;
    let rotated = 0;
    let lifted = 0;
    let swapped = 0;
    let dx = 0;
    let dy = 0;
    for (const p of after.pieces) {
      const o = was.get(p.id);
      if (!o) continue;
      if (o.x !== p.x || o.y !== p.y) {
        if (!moved) {
          dx = p.x - o.x;
          dy = p.y - o.y;
        }
        moved++;
      }
      if (o.rot !== p.rot) rotated++;
      if ((o.z ?? 0) !== (p.z ?? 0)) lifted++;
      if (o.materialId !== p.materialId) swapped++;
    }
    if (added.length) lines.push(`დაემატა ${added.length}: ${countBy(added, nameOf)}`);
    if (removed.length) lines.push(`წაიშალა ${removed.length}: ${countBy(removed, nameOf)}`);
    if (moved) lines.push(`გადაადგილდა ${moved} ელემენტი (${round(dx)}, ${round(dy)} სმ)`);
    if (rotated) lines.push(`მოტრიალდა ${rotated} ელემენტი`);
    if (lifted) lines.push(`სიმაღლე შეეცვალა ${lifted} ელემენტს`);
    if (swapped) lines.push(`შეიცვალა ${swapped} ელემენტის ტიპი`);
  }

  if (before.activeDocId === after.activeDocId && before.sketch !== after.sketch) {
    const was = new Map(before.sketch.map((p) => [p.id, p]));
    const now = new Set(after.sketch.map((p) => p.id));
    const added = after.sketch.filter((p) => !was.has(p.id)).length;
    const removed = before.sketch.filter((p) => !now.has(p.id)).length;
    let reshaped = 0;
    const sides: string[] = [];
    for (const p of after.sketch) {
      const o = was.get(p.id);
      if (!o || o === p) continue;
      if ((o.perimeter ?? '') !== (p.perimeter ?? '')) {
        sides.push(`${SIDE[o.perimeter ?? ''] ?? 'არჩეული არ იყო'} → ${SIDE[p.perimeter ?? ''] ?? 'არჩეული არ არის'}`);
      }
      if (o.closed !== p.closed || JSON.stringify(o.points) !== JSON.stringify(p.points)) reshaped++;
    }
    if (added) lines.push(`დაიხაზა ${added} ხაზი`);
    if (removed) lines.push(`წაიშალა ${removed} ხაზი`);
    if (reshaped) lines.push(`შეიცვალა ${reshaped} ხაზი`);
    if (sides.length) lines.push(`მხარე: ${[...new Set(sides)].join('; ')} (${sides.length} ხაზი)`);
  }

  if (before.activeDocId === after.activeDocId && before.measures !== after.measures) {
    const was = new Set(before.measures.map((m) => m.id));
    const now = new Set(after.measures.map((m) => m.id));
    const added = after.measures.filter((m) => !was.has(m.id)).length;
    const removed = before.measures.filter((m) => !now.has(m.id)).length;
    if (added) lines.push(`დაემატა ${added} გაზომვა`);
    if (removed) lines.push(`წაიშალა ${removed} გაზომვა`);
    if (!added && !removed) lines.push('შეიცვალა გაზომვა');
  }

  if (before.documents !== after.documents) {
    const was = new Map(before.documents.map((d) => [d.id, d]));
    const now = new Map(after.documents.map((d) => [d.id, d]));
    for (const d of after.documents) {
      const o = was.get(d.id);
      if (!o) lines.push(`ახალი ნახაზი: „${d.name}“`);
      else {
        if (o.name !== d.name) lines.push(`სახელი: „${o.name}“ → „${d.name}“`);
        if ((o.status ?? 'active') !== (d.status ?? 'active')) {
          lines.push(`სტატუსი: ${STATUS[o.status ?? 'active'] ?? o.status} → ${STATUS[d.status ?? 'active'] ?? d.status}`);
        }
      }
    }
    for (const d of before.documents) if (!now.has(d.id)) lines.push(`წაიშალა ნახაზი „${d.name}“`);
  }

  if (before.activeDocId !== after.activeDocId) {
    const d = after.documents.find((x) => x.id === after.activeDocId);
    if (d) lines.push(`გაიხსნა „${d.name}“`);
  }

  if (before.materials !== after.materials) {
    const was = new Map(before.materials.map((m) => [m.id, m]));
    const now = new Set(after.materials.map((m) => m.id));
    const added = after.materials.filter((m) => !was.has(m.id)).map((m) => m.name);
    const removed = before.materials.filter((m) => !now.has(m.id)).map((m) => m.name);
    const changed = after.materials.filter((m) => was.has(m.id) && was.get(m.id) !== m).map((m) => m.name);
    if (added.length) lines.push(`კომპონენტი დაემატა: ${short(added)}`);
    if (removed.length) lines.push(`კომპონენტი წაიშალა: ${short(removed)}`);
    if (changed.length) lines.push(`კომპონენტი შეიცვალა: ${short(changed)}`);
  }

  if (before.warehouses !== after.warehouses) {
    const was = new Map(before.warehouses.map((w) => [w.id, w]));
    const now = new Set(after.warehouses.map((w) => w.id));
    for (const w of after.warehouses) {
      const o = was.get(w.id);
      if (!o) lines.push(`საწყობი დაემატა: ${w.name}`);
      else if (o.name !== w.name) lines.push(`საწყობი: ${o.name} → ${w.name}`);
    }
    for (const w of before.warehouses) if (!now.has(w.id)) lines.push(`საწყობი წაიშალა: ${w.name}`);
  }

  if (before.calcRules !== after.calcRules && !lines.length) lines.push('შეიცვალა დათვლის წესი');
  return lines;
}

const STATUS: Record<string, string> = { active: 'აქტიური', unimportant: 'უმნიშვნელო', finished: 'დასრულებული' };

function round(n: number): number {
  return Math.round(n * 10) / 10;
}

function short(names: string[]): string {
  return names.length > 6 ? `${names.slice(0, 6).join(', ')} … (${names.length})` : names.join(', ');
}

// ── buffering and sending ──────────────────────────────────────────────────

interface Pending {
  key: string;
  action: string;
  label: string;
  docId: string | null;
  docName: string | null;
  before: Snapshot | null;
  after: Snapshot | null;
  count: number;
  extra: string[];
  settings?: unknown;
  firstAt: number;
  lastAt: number;
}

/** Calls of one kind this close together are one entry - a drag, a run of arrow keys. */
const MERGE_WINDOW_MS = 4000;
/** How long a quiet entry waits before it is sent. */
const FLUSH_AFTER_MS = 4000;
/** Rows kept for a retry while the server is unreachable. */
const MAX_QUEUE = 500;

let pending: Pending | null = null;
let queue: ActivityRow[] = [];
let flushTimer: ReturnType<typeof setTimeout> | null = null;
let sending = false;
/** The table is missing (migration 0018 not run): stop trying for this session. */
let disabled = false;
/** Set while a wrapped action runs, so the actions it calls are not logged twice. */
let depth = 0;
/** A caller's own name for the next logged action, e.g. ყველას შევსება for applyLayout. */
let labelOverride: string | null = null;

function finish(p: Pending): ActivityRow | null {
  const lines = p.before && p.after ? describeChange(p.before, p.after) : [];
  lines.push(...p.extra);
  // An action whose net effect was nothing (a drag that ended where it began,
  // undo with nothing to undo) is not worth a line.
  if (p.before && p.after && !lines.length && unchanged(p.before, p.after)) return null;
  const summary = lines[0] ?? '';
  return {
    action: p.action,
    label: p.label,
    summary: summary.slice(0, 300),
    details: {
      lines: lines.slice(0, 40),
      ...(p.count > 1 ? { count: p.count } : {}),
      ...(p.settings !== undefined ? { settings: p.settings } : {}),
    },
    doc_id: p.docId,
    doc_name: p.docName,
    occurred_at: new Date(p.firstAt).toISOString(),
  };
}

function closePending(): void {
  if (!pending) return;
  const row = finish(pending);
  pending = null;
  if (row) {
    queue.push(row);
    if (queue.length > MAX_QUEUE) queue = queue.slice(-MAX_QUEUE);
  }
}

function schedule(): void {
  if (flushTimer) clearTimeout(flushTimer);
  flushTimer = setTimeout(() => void flushActivity(), FLUSH_AFTER_MS);
}

/** Send whatever is waiting. Also called before signing out and when the tab is hidden. */
export async function flushActivity(): Promise<void> {
  if (flushTimer) {
    clearTimeout(flushTimer);
    flushTimer = null;
  }
  closePending();
  if (!supabase || disabled || sending || !queue.length) return;
  sending = true;
  const batch = queue;
  queue = [];
  try {
    const { error } = await supabase.from('activity_log').insert(batch);
    if (error) {
      // 42P01 / PGRST205: the table is not there yet. Anything else (offline,
      // a token mid-refresh) is retried with the next batch.
      if (error.code === '42P01' || error.code === 'PGRST205' || /does not exist|schema cache/i.test(error.message)) {
        disabled = true;
      } else {
        queue = [...batch, ...queue].slice(-MAX_QUEUE);
      }
    }
  } catch {
    queue = [...batch, ...queue].slice(-MAX_QUEUE);
  } finally {
    sending = false;
  }
}

function docOf(s: Snapshot, id?: string): { docId: string | null; docName: string | null } {
  const d = s.documents.find((x) => x.id === (id ?? s.activeDocId));
  return { docId: d?.id ?? null, docName: d?.name ?? null };
}

/** Is there anyone to log for? Offline mode and the login screen have no one. */
function enabled(): boolean {
  return !!supabase && !disabled;
}

let currentState: (() => Snapshot) | null = null;

/**
 * Log something that is not a store action - an export, a sign-in. `lines` are
 * the details; `settings` is kept as it was given, for the page to show.
 */
export function logActivity(entry: {
  action: string;
  label: string;
  lines?: string[];
  settings?: unknown;
  docId?: string | null;
  docName?: string | null;
}): void {
  if (!enabled()) return;
  try {
    closePending();
    const doc = currentState ? docOf(currentState()) : { docId: null, docName: null };
    const lines = entry.lines ?? [];
    queue.push({
      action: entry.action,
      label: entry.label,
      summary: (lines[0] ?? '').slice(0, 300),
      details: { lines, ...(entry.settings !== undefined ? { settings: entry.settings } : {}) },
      doc_id: entry.docId !== undefined ? entry.docId : doc.docId,
      doc_name: entry.docName !== undefined ? entry.docName : doc.docName,
      occurred_at: new Date().toISOString(),
    });
    schedule();
  } catch {
    /* never in the way */
  }
}

/**
 * Run `fn` with the logged action inside it named `label` instead of its own -
 * ყველას შევსება and a single recommendation both end in `applyLayout`, and the
 * reader needs to know which it was.
 */
export function withActivityLabel<T>(label: string, fn: () => T): T {
  const was = labelOverride;
  labelOverride = label;
  try {
    return fn();
  } finally {
    labelOverride = was;
  }
}

function record(name: string, before: Snapshot, after: Snapshot, args: unknown[]): void {
  const spec = ACTIONS[name];
  if (!spec) return;
  const label = labelOverride ?? spec.label;
  const key = `${spec.group ?? name}|${label}`;
  // Which drawing: the one it happened in. Deleting a drawing names the one
  // that went, switching names the one opened.
  const doc =
    name === 'deleteDocument' && typeof args[0] === 'string'
      ? docOf(before, args[0])
      : docOf(after);
  const now = Date.now();

  if (pending && pending.key === key && pending.docId === doc.docId && now - pending.lastAt < MERGE_WINDOW_MS) {
    pending.after = after;
    pending.count++;
    pending.lastAt = now;
    pending.docName = doc.docName;
  } else {
    closePending();
    pending = {
      key,
      action: name,
      label,
      ...doc,
      before,
      after,
      count: 1,
      extra: extraFor(name, args),
      firstAt: now,
      lastAt: now,
    };
  }
  schedule();
}

/** The ჭანჭიკები menu's own words for the kinds the reset puts back. */
const KIND_NAMES: Record<string, string> = {
  connectors: 'კონექტორები (25 სმ)',
  cornerConnectors: 'კონექტორები (25 სმ)',
  innerConnectors: 'კონექტორები (25 სმ)',
  rods: 'შტირები',
  nuts: 'ქანჩი + დისკო',
  latches: 'ჩამკეტი fix',
  walers: 'ვოლერები',
  halfHead: 'კონექტორი 40 სმ ნახევარი თავით',
  fullHead: 'კონექტორი 40 სმ მთლიანი თავით',
  smallNuts: 'ბარაშკა პატარა',
  holders: 'პანელის ბეტონზე სამაგრი',
  crocodiles: 'ნიანგი',
  frogs: 'ბაყაყი',
  props: 'დგარი და თავი',
};

/** The few actions whose arguments say something the diff cannot. */
function extraFor(name: string, args: unknown[]): string[] {
  try {
    if (name === 'resetBolts' && args[0] && typeof args[0] === 'object') {
      const on = Object.entries(args[0] as Record<string, unknown>)
        .filter(([, v]) => v)
        .map(([k]) => KIND_NAMES[k] ?? k);
      return on.length ? [`ტიპები: ${[...new Set(on)].join(', ')}`] : [];
    }
    if (name === 'scaleDrawing' && typeof args[0] === 'number') return [`× ${args[0]}`];
    if (name === 'setStock' && typeof args[2] === 'number') return [`რაოდენობა: ${args[2]}`];
    if (name === 'setAllStock' && typeof args[1] === 'number') return [`რაოდენობა: ${args[1]}`];
  } catch {
    /* ignore */
  }
  return [];
}

/**
 * Wrap the store's actions once, at start-up. Safe to call again (a hot reload):
 * an action already wrapped is left alone.
 */
export function installActivityLog<S extends object>(store: UseBoundStore<StoreApi<S>>): void {
  if (!supabase) return;
  const read = () => pick(store.getState() as unknown as Snapshot);
  currentState = read;
  const state = store.getState() as Record<string, unknown>;
  const patch: Record<string, unknown> = {};
  for (const name of LOGGED_ACTIONS) {
    const orig = state[name];
    if (typeof orig !== 'function' || (orig as { __logged?: boolean }).__logged) continue;
    const wrapped = (...args: unknown[]) => {
      if (depth > 0 || !enabled()) return (orig as (...a: unknown[]) => unknown)(...args);
      let before: Snapshot | null = null;
      try {
        before = read();
      } catch {
        /* never in the way */
      }
      depth++;
      try {
        return (orig as (...a: unknown[]) => unknown)(...args);
      } finally {
        depth--;
        try {
          if (before) {
            const after = read();
            if (!unchanged(before, after)) record(name, before, after, args);
          }
        } catch {
          /* never in the way */
        }
      }
    };
    (wrapped as { __logged?: boolean }).__logged = true;
    patch[name] = wrapped;
  }
  store.setState(patch as Partial<S>);

  // A closing tab still gets its last entries out if it can.
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') void flushActivity();
    });
  }
}

/** Test hook: the entries waiting to be sent, with the open one closed. */
export function takeQueuedForTest(): ActivityRow[] {
  closePending();
  const out = queue;
  queue = [];
  return out;
}

/** Test hook: let the tests drive the wrapper without a server. */
export function resetActivityLogForTest(): void {
  pending = null;
  queue = [];
  disabled = false;
  depth = 0;
  labelOverride = null;
}
