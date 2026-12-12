import type { Material, Piece, SketchPath } from '../types';
import { pieceBounds, unionRect } from './geometry';
import { uid } from './ids';
import { translatePath } from './sketch';
import { isConfigured, requireSupabase } from './supabase';
import { isAutoBoltPiece } from './autoBolts';

/**
 * შაბლონები - saved assemblies that can be dropped into any drawing.
 *
 * Pieces are stored relative to their own top-left corner rather than at the
 * coordinates they happened to occupy when saved. Otherwise a template would
 * reappear wherever it was first drawn, which on a large layout can be far off
 * screen - the user clicks "insert" and nothing visibly happens.
 *
 * Mostly კოლონები (the user, 2026-11-16), and each has a price of its own: one
 * column of that type, delivered. Every drop is tagged (Piece.tpl / tplInst)
 * so the export can count how many of each went in and price the set - the
 * კომპლექტის ფასი.
 *
 * With a server they are the company's, in the `templates` table (price and
 * the drawn lines need migration 0015). Without one - the offline build - they
 * live in this browser, so the feature works there too instead of refusing.
 */

export interface Template {
  id: string;
  name: string;
  pieces: Piece[];
  /** the drawn lines that came with it, relative like the pieces */
  sketch: SketchPath[];
  width: number;
  height: number;
  /** price of one, in ₾; null = not set */
  price: number | null;
}

interface TemplateRow {
  id: string;
  name: string;
  pieces: Piece[];
  sketch?: SketchPath[] | null;
  width: number;
  height: number;
  price?: number | string | null;
}

const LOCAL_KEY = 'kubi.templates.v1';

function fromRow(r: TemplateRow): Template {
  const price = r.price === null || r.price === undefined || r.price === '' ? null : Number(r.price);
  return {
    id: r.id,
    name: r.name,
    pieces: Array.isArray(r.pieces) ? r.pieces : [],
    sketch: Array.isArray(r.sketch) ? r.sketch : [],
    width: Number(r.width),
    height: Number(r.height),
    price: price !== null && Number.isFinite(price) ? price : null,
  };
}

function readLocal(): Template[] {
  try {
    const raw = localStorage.getItem(LOCAL_KEY);
    const rows = raw ? (JSON.parse(raw) as TemplateRow[]) : [];
    return Array.isArray(rows) ? rows.map(fromRow) : [];
  } catch {
    return [];
  }
}

function writeLocal(rows: Template[]): void {
  try {
    localStorage.setItem(LOCAL_KEY, JSON.stringify(rows));
  } catch {
    // A full or blocked storage loses the save; the caller's toast still says
    // what was attempted, and nothing on the drawing depends on it.
  }
}

/** A column the database does not have yet - migration 0015 not run. */
function missingColumn(message: string): boolean {
  return /column .*(price|sketch)|(price|sketch).* does not exist|schema cache/i.test(message);
}

/** Whether the server has the price and lines columns - learnt on the first read. */
let serverHasExtras = true;

export async function listTemplates(): Promise<Template[]> {
  if (!isConfigured) return readLocal().sort((a, b) => a.name.localeCompare(b.name));
  const supabase = requireSupabase();
  const full = await supabase.from('templates').select('id, name, pieces, sketch, width, height, price').order('name');
  let data = full.data as TemplateRow[] | null;
  let error = full.error;
  if (error && missingColumn(error.message)) {
    // Before 0015: the templates still list, without a price.
    serverHasExtras = false;
    const old = await supabase.from('templates').select('id, name, pieces, width, height').order('name');
    data = old.data as TemplateRow[] | null;
    error = old.error;
  } else if (!error) serverHasExtras = true;
  if (error) throw new Error(error.message);
  const list = ((data ?? []) as TemplateRow[]).map(fromRow);
  writeCache(list);
  return list;
}

/**
 * The last list the server gave, kept in this browser for the backup export
 * (the user, 2026-12-05): with the database down there is no other copy of
 * the company's templates to put in the file. Never read by the templates
 * window itself - that always shows the server's list.
 */
const CACHE_KEY = 'kubi.templates.cache.v1';

function writeCache(list: Template[]): void {
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify(list));
  } catch {
    /* full storage: the backup falls back to having no templates */
  }
}

export function cachedTemplates(): Template[] | null {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    const rows = raw ? (JSON.parse(raw) as TemplateRow[]) : null;
    return Array.isArray(rows) ? rows.map(fromRow) : null;
  } catch {
    return null;
  }
}

export function clearTemplateCache(): void {
  try {
    localStorage.removeItem(CACHE_KEY);
  } catch {
    /* ignore */
  }
}

/** Repair a template read from a backup file; null when it is unusable. */
export function sanitizeTemplate(raw: unknown): Template | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Partial<TemplateRow>;
  if (typeof r.id !== 'string' || !r.id || typeof r.name !== 'string') return null;
  return fromRow({
    id: r.id,
    name: r.name,
    pieces: Array.isArray(r.pieces) ? r.pieces : [],
    sketch: Array.isArray(r.sketch) ? r.sketch : [],
    width: Number(r.width) || 0,
    height: Number(r.height) || 0,
    price: r.price ?? null,
  });
}

/**
 * Put a backup's templates in, keeping their ids so the drawings that were
 * tagged with them still count and price them.
 *
 * `replace` removes every template the backup does not have first - the
 * "start from zero" restore. Otherwise a template with the same id is
 * overwritten and the rest are left alone.
 */
export async function importTemplates(list: Template[], replace: boolean): Promise<void> {
  if (!isConfigured) {
    const keep = replace ? [] : readLocal().filter((t) => !list.some((n) => n.id === t.id));
    writeLocal([...keep, ...list]);
    return;
  }
  const supabase = requireSupabase();
  if (replace) {
    const ids = new Set(list.map((t) => t.id));
    const { data, error } = await supabase.from('templates').select('id');
    if (error) throw new Error(error.message);
    const gone = ((data ?? []) as { id: string }[]).map((r) => r.id).filter((id) => !ids.has(id));
    if (gone.length) {
      const del = await supabase.from('templates').delete().in('id', gone);
      if (del.error) throw new Error(del.error.message);
    }
  }
  if (!list.length) return;
  const rows = list.map((t) => ({ id: t.id, name: t.name, pieces: t.pieces, width: t.width, height: t.height }));
  let { error } = await supabase
    .from('templates')
    .upsert(serverHasExtras ? list.map((t, i) => ({ ...rows[i], sketch: t.sketch, price: t.price })) : rows);
  if (error && missingColumn(error.message)) {
    // Before migration 0015: the templates go in, without price and lines.
    serverHasExtras = false;
    ({ error } = await supabase.from('templates').upsert(rows));
  }
  if (error) throw new Error(error.message);
}

/** False when the server is missing migration 0015 - prices cannot be kept there yet. */
export function templatePricesSaved(): boolean {
  return !isConfigured || serverHasExtras;
}

/**
 * Move a set of pieces (and lines) so their combined bounding box starts at
 * the origin, and report that box.
 */
export function normalize(
  pieces: Piece[],
  byId: Map<string, Material>,
  sketch: SketchPath[] = [],
): { pieces: Piece[]; sketch: SketchPath[]; width: number; height: number } {
  const rects = pieces.map((p) => byId.get(p.materialId)).map((m, i) =>
    m ? pieceBounds(pieces[i], m) : null,
  );
  for (const k of sketch) {
    for (const pt of k.points) rects.push({ x: pt.x, y: pt.y, w: 0, h: 0 });
  }
  const box = unionRect(rects.filter((r): r is NonNullable<typeof r> => r !== null));
  if (!box) return { pieces: pieces.map((p) => ({ ...p })), sketch: sketch.map((k) => ({ ...k })), width: 0, height: 0 };

  return {
    // A template's own pieces are not from another template drop.
    pieces: pieces.map(({ tpl: _t, tplInst: _i, ...p }) => ({ ...p, x: p.x - box.x, y: p.y - box.y })),
    sketch: sketch.map((k) => translatePath(k, -box.x, -box.y)),
    width: Math.round(box.w),
    height: Math.round(box.h),
  };
}

/**
 * Copy a template's pieces and lines to a drop point, with fresh ids, tagged
 * as one drop of that template.
 *
 * New ids matter: reusing them would make the second copy of a template share
 * identity with the first, so selecting one would select both and deleting one
 * would delete both.
 */
export function instantiate(
  template: Template,
  atX: number,
  atY: number,
): { pieces: Piece[]; sketch: SketchPath[] } {
  const inst = uid('ti');
  return {
    pieces: template.pieces.map((p) => ({
      ...p,
      id: uid(),
      x: p.x + atX,
      y: p.y + atY,
      tpl: template.id,
      tplInst: inst,
    })),
    sketch: (template.sketch ?? []).map((k) => ({ ...translatePath(k, atX, atY), id: uid('sk') })),
  };
}

export async function saveTemplate(
  name: string,
  pieces: Piece[],
  byId: Map<string, Material>,
  extra: { sketch?: SketchPath[]; price?: number | null } = {},
): Promise<Template> {
  const normalized = normalize(pieces, byId, extra.sketch ?? []);
  const t: Template = {
    id: uid('tpl'),
    name: name.trim(),
    pieces: normalized.pieces,
    sketch: normalized.sketch,
    width: normalized.width,
    height: normalized.height,
    price: extra.price ?? null,
  };
  if (!isConfigured) {
    writeLocal([...readLocal(), t]);
    return t;
  }
  const supabase = requireSupabase();
  const base: Record<string, unknown> = { id: t.id, name: t.name, pieces: t.pieces, width: t.width, height: t.height };
  let { error } = await supabase
    .from('templates')
    .insert(serverHasExtras ? { ...base, sketch: t.sketch, price: t.price } : base);
  if (error && missingColumn(error.message)) {
    serverHasExtras = false;
    ({ error } = await supabase.from('templates').insert(base));
  }
  if (error) throw new Error(error.message);
  return t;
}

/** What a template is changed by: its name, its price, or what is in it (TemplateEditBar). */
export interface TemplatePatch {
  name?: string;
  price?: number | null;
  pieces?: Piece[];
  sketch?: SketchPath[];
  width?: number;
  height?: number;
}

export async function updateTemplate(id: string, patch: TemplatePatch): Promise<void> {
  const clean: TemplatePatch = {};
  if (patch.name !== undefined) clean.name = patch.name.trim();
  if (patch.price !== undefined) clean.price = patch.price;
  if (patch.pieces !== undefined) clean.pieces = patch.pieces;
  if (patch.width !== undefined) clean.width = patch.width;
  if (patch.height !== undefined) clean.height = patch.height;
  // Without migration 0015 the lines have nowhere to go - the rest still saves.
  if (patch.sketch !== undefined && (!isConfigured || serverHasExtras)) clean.sketch = patch.sketch;
  if (!isConfigured) {
    writeLocal(readLocal().map((t) => (t.id === id ? { ...t, ...clean } : t)));
    return;
  }
  const supabase = requireSupabase();
  const { error } = await supabase.from('templates').update(clean).eq('id', id);
  if (error) {
    if (missingColumn(error.message)) {
      throw new Error('ფასის შესანახად სერვერზე migration 0015_template_price.sql უნდა გაეშვას.');
    }
    throw new Error(error.message);
  }
}

export async function renameTemplate(id: string, name: string): Promise<void> {
  return updateTemplate(id, { name });
}

export async function deleteTemplate(id: string): Promise<void> {
  if (!isConfigured) {
    writeLocal(readLocal().filter((t) => t.id !== id));
    return;
  }
  const supabase = requireSupabase();
  const { error } = await supabase.from('templates').delete().eq('id', id);
  if (error) throw new Error(error.message);
}

/**
 * What a template is made of, part by part: how many of each, and how many of
 * them are hidden (Piece.hidden) - the list in the templates window.
 */
export function templateContents(
  pieces: Piece[],
  byId: Map<string, Material>,
): Array<{ materialId: string; name: string; count: number; hidden: number }> {
  const by = new Map<string, { materialId: string; name: string; count: number; hidden: number }>();
  for (const p of pieces) {
    const had = by.get(p.materialId) ?? { materialId: p.materialId, name: byId.get(p.materialId)?.name ?? p.materialId, count: 0, hidden: 0 };
    had.count += p.qty ?? 1;
    if (p.hidden) had.hidden += p.qty ?? 1;
    by.set(p.materialId, had);
  }
  return [...by.values()].sort((a, b) => b.count - a.count);
}

/** A template's pieces with every one of `materialId` shown or hidden. */
export function withMaterialHidden(pieces: Piece[], materialId: string, hidden: boolean): Piece[] {
  return pieces.map((p) => {
    if (p.materialId !== materialId) return p;
    if (hidden) return { ...p, hidden: true as const };
    const { hidden: _h, ...rest } = p;
    return rest;
  });
}

/** Material ids a template needs that this catalog no longer has. */
export function missingMaterials(template: Template, byId: Map<string, Material>): string[] {
  const missing = new Set<string>();
  for (const p of template.pieces) if (!byId.has(p.materialId)) missing.add(p.materialId);
  return [...missing];
}

/**
 * How many of each template a drawing holds: one per drop still on it (any of
 * its pieces left). What the კომპლექტის ფასი multiplies by.
 */
export function templateCounts(pieces: Piece[]): Map<string, number> {
  const seen = new Map<string, Set<string>>();
  for (const p of pieces) {
    if (!p.tpl || !p.tplInst) continue;
    const set = seen.get(p.tpl) ?? new Set<string>();
    set.add(p.tplInst);
    seen.set(p.tpl, set);
  }
  return new Map([...seen].map(([id, s]) => [id, s.size]));
}

/**
 * Copies of template pieces (duplicate, paste, array) are new drops of that
 * template, not more pieces of the old one: each instance copied gets an id of
 * its own, so a duplicated column counts as a second column in the set price.
 */
export function freshTemplateInstances(pieces: Piece[]): Piece[] {
  const remap = new Map<string, string>();
  return pieces.map((p) => {
    if (!p.tplInst) return p;
    let next = remap.get(p.tplInst);
    if (!next) {
      next = uid('ti');
      remap.set(p.tplInst, next);
    }
    return { ...p, tplInst: next };
  });
}

/**
 * A template's shape as a key: every piece by part, place, turn and height,
 * relative to the whole - so the same column saved twice, wherever it stood,
 * reads the same (the user, 2026-11-16: "show that it already exists").
 */
export function templateKey(pieces: Piece[], byId: Map<string, Material>, sketch: SketchPath[] = []): string {
  const n = normalize(pieces, byId, sketch);
  // Hidden or not counts too, and the drawn lines - two templates that differ
  // only there are two templates (the user, 2026-12-12: "it says already
  // exists even though it's not true").
  const parts = n.pieces.map(
    (p) =>
      `${p.materialId}@${Math.round(p.x)},${Math.round(p.y)},${Math.round(((p.rot % 360) + 360) % 360)},${Math.round(p.z ?? 0)}${p.hidden ? 'h' : ''}×${p.qty ?? 1}`,
  );
  const lines = n.sketch.map((k) => k.points.map((pt) => `${Math.round(pt.x)},${Math.round(pt.y)}`).join('>'));
  return [...parts.sort(), '#', ...lines.sort()].join('|');
}

/** The saved template with exactly this layout, if there is one. */
export function sameTemplate(
  pieces: Piece[],
  byId: Map<string, Material>,
  templates: Template[],
  sketch: SketchPath[] = [],
): Template | null {
  if (!pieces.length) return null;
  // Compared the way a template is stored: what the automatic pass puts down
  // is not kept (see `templatePieces`).
  const own = templatePieces(pieces, byId);
  const key = templateKey(own, byId, sketch);
  return templates.find((t) => t.pieces.length === own.length && templateKey(t.pieces, byId, t.sketch ?? []) === key) ?? null;
}

/**
 * The pieces a template keeps: not the automatic ჭანჭიკები (lib/autoBolts.ts) -
 * they are worked out again wherever it is dropped - and with `hidden` set on
 * whatever `isShown` says is not seen on screen now.
 */
export function templatePieces(
  pieces: Piece[],
  byId: Map<string, Material>,
  isShown: (p: Piece, m: Material) => boolean = () => true,
): Piece[] {
  return pieces
    .filter((p) => !isAutoBoltPiece(p, byId))
    .map((p) => {
      const m = byId.get(p.materialId);
      if (!m || p.hidden || isShown(p, m)) return p;
      return { ...p, hidden: true as const };
    });
}


/** Columns built with the კოლონა button are a type of their own: "col:<short>x<long>x<height>". */
const COLUMN_TYPE = /^col:(\d+(?:\.\d+)?)x(\d+(?:\.\d+)?)x(\d+(?:\.\d+)?)$/;

/** The type id of a column from the კოლონა button - 40 × 60 and 60 × 40 are one type. */
export function columnTypeId(spec: { sectionX: number; sectionY: number; height: number }): string {
  const [a, b] = [spec.sectionX, spec.sectionY].sort((x, y) => x - y);
  return `col:${a}x${b}x${spec.height}`;
}

/** "კოლონა 40×60, 300 სმ" for a კოლონა-button type id; null for a saved template's id. */
export function columnTypeName(id: string): string | null {
  const m = COLUMN_TYPE.exec(id);
  return m ? `კოლონა ${m[1]}×${m[2]}, ${m[3]} სმ` : null;
}
