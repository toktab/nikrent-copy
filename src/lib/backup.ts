import type { DrawingDoc, DrawingStatus, Material, Warehouse } from '../types';
import { sanitizeMaterial } from './catalogFile';
import { downloadBlob } from './files';
import { applyPlan, fetchAll } from './repo';
import { isConfigured, supabase } from './supabase';
import { diffSnapshots, type DataSnapshot } from './syncDiff';
import {
  cachedTemplates,
  importTemplates,
  listTemplates,
  sanitizeTemplate,
  type Template,
} from './templates';
import { listCustomAlgorithms, saveCustomAlgorithm } from './customAlgorithms';
import { readSnapshotCache } from './backupCache';
import { getCalcRules, normalizeCalcRules, ruleCount, type CalcRules } from './calcRules';
import { saveServerRules } from './calcRulesRepo';

/**
 * სარეზერვო ასლი - the whole company's data in one text file, and back
 * (the user, 2026-12-05).
 *
 * Everything that is the company's work: drawings (with their lines, measured
 * lines, status, client and prices), the catalog with weights and stock per
 * warehouse, the warehouses, the templates with their prices, and the
 * signed-in person's own detection algorithms. Not accounts or the error log -
 * people cannot be recreated from a file, and the log is not work.
 *
 * Plain JSON in a .txt, as asked: it opens in Notepad, and a .txt is what a
 * person keeps in a folder without wondering what program it needs.
 */

export const BACKUP_KIND = 'kubi-backup';
export const BACKUP_VERSION = 1;

/** Where the data in a file came from - said in the window, and kept in the file. */
export type BackupSource = 'server' | 'screen' | 'cache' | 'local';

/**
 * The parts a backup can be taken or put back by - a checkbox each (the user,
 * 2026-12-08: "backup only objects, backup projects ..."). Stock is its own
 * part though it travels inside the materials: the counts change every day,
 * the catalog almost never, and restoring one must not roll back the other.
 */
export type BackupPart =
  | 'documents'
  | 'catalog'
  | 'stock'
  | 'templates'
  | 'algorithms'
  | 'calcRules'
  | 'ipNames'
  | 'logs';

export const BACKUP_PARTS: readonly BackupPart[] = [
  'documents',
  'catalog',
  'stock',
  'templates',
  'algorithms',
  'calcRules',
  'ipNames',
  'logs',
];

/**
 * Parts that can be saved but not put back. The log's author, time and IP are
 * stamped by the database as each line arrives, so a restored line would claim
 * to be the restorer's, made now - worse than no line. The file keeps the
 * record; the live log keeps growing on its own.
 */
export const EXPORT_ONLY: readonly BackupPart[] = ['logs'];

export const PART_LABEL: Record<BackupPart, string> = {
  documents: 'ნახაზები (პროექტები) - ხაზებით, გაზომვებით, სტატუსით, კლიენტით და ფასებით',
  catalog: 'კატალოგი - ობიექტები / მასალები, ზომებით და წონებით',
  stock: 'მარაგი და საწყობები',
  templates: 'შაბლონები ფასებით',
  algorithms: 'ამოცნობის ალგორითმები',
  calcRules: 'დათვლის წესები',
  ipNames: 'IP მისამართების სახელები',
  logs: 'ლოგები - ყველა მოქმედების ისტორია',
};

/**
 * What a file holds. Files from before the parts existed hold everything that
 * existed then - every part but the IP names and the log, unless they are there.
 */
export function partsOf(file: Pick<BackupFile, 'parts' | 'ipNames' | 'activityLog'>): BackupPart[] {
  if (file.parts?.length) return BACKUP_PARTS.filter((p) => file.parts!.includes(p));
  return BACKUP_PARTS.filter(
    (p) => (p !== 'ipNames' || Array.isArray(file.ipNames)) && (p !== 'logs' || Array.isArray(file.activityLog)),
  );
}

/** The parts of a file that can be put back. */
export function restorableParts(file: Pick<BackupFile, 'parts' | 'ipNames' | 'activityLog'>): BackupPart[] {
  return partsOf(file).filter((p) => !EXPORT_ONLY.includes(p));
}

export interface BackupFile {
  kind: typeof BACKUP_KIND;
  /** the parts this file was taken with; absent = all of them */
  parts?: BackupPart[];
  version: number;
  createdAt: string;
  source: BackupSource;
  /** when the browser copy was made, for a 'cache' file */
  cachedAt?: string;
  warehouses: Warehouse[];
  materials: Material[];
  documents: DrawingDoc[];
  /** null when they could not be read - not the same as "there were none" */
  templates: Template[] | null;
  customAlgorithms: { name: string; source: string }[] | null;
  /** the დათვლა window's general rules (2026-12-06); missing in older files */
  calcRules?: CalcRules;
  /** names admins gave IP addresses (2026-12-08); null when they could not be read */
  ipNames?: IpName[] | null;
  /** the ლოგები page's history, newest first; kept as a record, never restored */
  activityLog?: Record<string, unknown>[] | null;
}

export interface IpName {
  ip: string;
  name: string;
}

export interface BackupCounts {
  documents: number;
  materials: number;
  warehouses: number;
  stockRows: number;
  templates: number | null;
  algorithms: number | null;
  ipNames: number | null;
  logs: number | null;
}

export function countBackup(file: BackupFile): BackupCounts {
  return {
    documents: file.documents.length,
    materials: file.materials.length,
    warehouses: file.warehouses.length,
    stockRows: file.materials.reduce((n, m) => n + Object.keys(m.stock ?? {}).length, 0),
    templates: file.templates ? file.templates.length : null,
    algorithms: file.customAlgorithms ? file.customAlgorithms.length : null,
    ipNames: file.ipNames ? file.ipNames.length : null,
    logs: file.activityLog ? file.activityLog.length : null,
  };
}

/** The screen's own copy: what it loaded plus anything not yet saved. */
export interface ScreenData extends DataSnapshot {
  loaded: boolean;
  /** edits on this screen not yet on the server */
  pending: boolean;
}

/**
 * A over B by id: B's item wins, A's order is kept, B's new items go last.
 * For materials the stock maps are merged too, so a warehouse only one side
 * knows about keeps its count.
 */
function overlay<T extends { id: string }>(base: T[], top: T[], join?: (a: T, b: T) => T): T[] {
  const byId = new Map(top.map((t) => [t.id, t]));
  const out = base.map((b) => {
    const t = byId.get(b.id);
    if (!t) return b;
    byId.delete(b.id);
    return join ? join(b, t) : t;
  });
  return [...out, ...byId.values()];
}

const joinStock = (a: Material, b: Material): Material => ({ ...b, stock: { ...a.stock, ...b.stock } });

export type ImportMode = 'merge' | 'replace';

/**
 * What the data should be once a backup is in.
 *
 * merge: every record in the file replaces the one with its id, new ones are
 * added, nothing is removed. replace: exactly the file - what it does not
 * have is gone.
 */
export function restoreTarget(base: DataSnapshot, backup: DataSnapshot, mode: ImportMode): DataSnapshot {
  const target =
    mode === 'replace'
      ? { ...backup }
      : {
          warehouses: overlay(base.warehouses, backup.warehouses),
          materials: overlay(base.materials, backup.materials, joinStock),
          documents: overlay(base.documents, backup.documents),
        };
  // Stock may only point at a warehouse that exists, or the server refuses it.
  const stores = new Set(target.warehouses.map((w) => w.id));
  return {
    ...target,
    materials: target.materials.map((m) => {
      const stock = Object.fromEntries(Object.entries(m.stock ?? {}).filter(([w]) => stores.has(w)));
      return Object.keys(stock).length === Object.keys(m.stock ?? {}).length ? m : { ...m, stock };
    }),
  };
}

/**
 * The file's data with only the chosen parts in it - what a restore should
 * aim for. A part that is not chosen is taken from `base` (what is there now),
 * so neither a merge nor a replace touches it.
 *
 * Catalog and stock are split inside the materials: the catalog without the
 * stock keeps today's counts on the file's materials; the stock without the
 * catalog puts the file's counts on today's materials.
 */
export function pickParts(base: DataSnapshot, file: DataSnapshot, parts: readonly BackupPart[]): DataSnapshot {
  const has = (p: BackupPart) => parts.includes(p);
  const stockOf = (list: Material[]) => new Map(list.map((m) => [m.id, m.stock ?? {}]));
  let materials: Material[];
  if (has('catalog') && has('stock')) materials = file.materials;
  else if (has('catalog')) {
    const now = stockOf(base.materials);
    materials = file.materials.map((m) => ({ ...m, stock: now.get(m.id) ?? {} }));
  } else if (has('stock')) {
    const incoming = stockOf(file.materials);
    materials = base.materials.map((m) => (incoming.has(m.id) ? { ...m, stock: incoming.get(m.id)! } : m));
  } else materials = base.materials;
  return {
    documents: has('documents') ? file.documents : base.documents,
    warehouses: has('stock') ? file.warehouses : base.warehouses,
    materials,
  };
}

// ── export ────────────────────────────────────────────────────────────────

const SERVER_TIMEOUT_MS = 20_000;

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return Promise.race([
    p,
    new Promise<T>((_, reject) => setTimeout(() => reject(new Error('სერვერი არ პასუხობს')), ms)),
  ]);
}

/** The names admins gave IP addresses. Null for anyone else (the table is admin-only) or before migration 0018. */
async function ipNames(): Promise<IpName[] | null> {
  if (!supabase) return null;
  try {
    const { data, error } = await supabase.from('ip_names').select('ip, name').order('ip');
    if (error) return null;
    return (data ?? []) as IpName[];
  } catch {
    return null;
  }
}

/** Rows read per request; the server caps a single read at 1000. */
const LOG_PAGE = 1000;
/** Enough for years of an office's work, and still a file Notepad opens. */
const LOG_MAX = 100_000;

/** The whole activity log, newest first. Null when it cannot be read (not an admin, or no table yet). */
async function activityLog(): Promise<Record<string, unknown>[] | null> {
  if (!supabase) return null;
  try {
    const out: Record<string, unknown>[] = [];
    for (let from = 0; from < LOG_MAX; from += LOG_PAGE) {
      const { data, error } = await supabase
        .from('activity_log')
        .select('*')
        .order('id', { ascending: false })
        .range(from, from + LOG_PAGE - 1);
      if (error) return out.length ? out : null;
      out.push(...((data ?? []) as Record<string, unknown>[]));
      if (!data || data.length < LOG_PAGE) break;
    }
    return out;
  } catch {
    return null;
  }
}

/** The extras every source of a backup carries. */
async function extras(): Promise<Pick<BackupFile, 'customAlgorithms' | 'ipNames' | 'activityLog'>> {
  const [customAlgorithms, names, log] = await Promise.all([algorithms(), ipNames(), activityLog()]);
  return { customAlgorithms, ipNames: names, activityLog: log };
}

async function algorithms(): Promise<BackupFile['customAlgorithms']> {
  try {
    const { items } = await listCustomAlgorithms();
    return items.map((a) => ({ name: a.name, source: a.source }));
  } catch {
    return null;
  }
}

function file(source: BackupSource, data: DataSnapshot, rest: Partial<BackupFile>): BackupFile {
  return {
    kind: BACKUP_KIND,
    version: BACKUP_VERSION,
    createdAt: new Date().toISOString(),
    source,
    warehouses: data.warehouses,
    materials: data.materials,
    documents: data.documents,
    templates: null,
    customAlgorithms: null,
    calcRules: getCalcRules(),
    ...rest,
  };
}

/**
 * Cut a full backup down to the chosen parts. Stock alone still carries the
 * materials - their ids and names are what the counts belong to - but the
 * file says it holds no catalog, so restoring it never touches one.
 */
export function onlyParts(full: BackupFile, parts: readonly BackupPart[]): BackupFile {
  const has = (p: BackupPart) => parts.includes(p);
  if (BACKUP_PARTS.every(has)) return { ...full, parts: [...BACKUP_PARTS] };
  const materials = has('catalog') || has('stock')
    ? has('stock')
      ? full.materials
      : full.materials.map((m) => ({ ...m, stock: {} }))
    : [];
  const out: BackupFile = {
    ...full,
    parts: BACKUP_PARTS.filter(has),
    documents: has('documents') ? full.documents : [],
    warehouses: has('stock') ? full.warehouses : [],
    materials,
    templates: has('templates') ? full.templates : null,
    customAlgorithms: has('algorithms') ? full.customAlgorithms : null,
    ipNames: has('ipNames') ? full.ipNames : null,
    activityLog: has('logs') ? full.activityLog : null,
  };
  if (!has('calcRules')) delete out.calcRules;
  return out;
}

/**
 * Gather a backup, from the best place that answers.
 *
 * The server first - it has everyone's latest. Edits on this screen not yet
 * saved go over it, so they are in the file too. If the server cannot be read
 * the screen's own copy is used, and if the editor never loaded (the database
 * was down from the start) the copy this browser kept last time.
 */
export async function collectBackup(screen: ScreenData): Promise<BackupFile> {
  if (!isConfigured) {
    return file('local', screen, {
      templates: await listTemplates().catch(() => null),
      ...(await extras()),
    });
  }

  try {
    const [server, templates] = await withTimeout(
      Promise.all([fetchAll({ trackVersions: false }), listTemplates()]),
      SERVER_TIMEOUT_MS,
    );
    const data = screen.loaded && screen.pending ? restoreTarget(server, screen, 'merge') : server;
    return file('server', data, { templates, ...(await extras()) });
  } catch {
    /* fall through to the copies on this computer */
  }

  if (screen.loaded) {
    return file('screen', screen, { templates: cachedTemplates(), ...(await extras()) });
  }
  const cached = await readSnapshotCache();
  if (cached) {
    return file('cache', cached.data, {
      cachedAt: new Date(cached.savedAt).toISOString(),
      templates: cachedTemplates(),
      ...(await extras()),
    });
  }
  throw new Error('სერვერი არ პასუხობს და ამ ბრაუზერში შენახული ასლიც არ არის.');
}

/** Short names for the file name, so a partial backup says so in the folder. */
const PART_FILE: Record<BackupPart, string> = {
  documents: 'drawings',
  catalog: 'catalog',
  stock: 'stock',
  templates: 'templates',
  algorithms: 'algorithms',
  calcRules: 'rules',
  ipNames: 'ipnames',
  logs: 'logs',
};

export function backupFileName(at = new Date(), parts?: readonly BackupPart[]): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  const stamp = `${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}-${pad(at.getHours())}${pad(at.getMinutes())}`;
  const partial = parts && parts.length < BACKUP_PARTS.length ? `-${parts.map((p) => PART_FILE[p]).join('-')}` : '';
  return `kubi-backup${partial}-${stamp}.txt`;
}

export function downloadBackup(backup: BackupFile): void {
  downloadBlob(
    new Blob([JSON.stringify(backup, null, 1)], { type: 'text/plain;charset=utf-8' }),
    backupFileName(new Date(), partsOf(backup)),
  );
}

// ── reading a file ────────────────────────────────────────────────────────

const STATUSES: DrawingStatus[] = ['active', 'unimportant', 'finished'];

function sanitizeDocument(raw: unknown): DrawingDoc | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.id !== 'string' || !r.id || !Array.isArray(r.pieces)) return null;
  const scale = Number(r.scale);
  const updatedAt = Number(r.updatedAt);
  return {
    id: r.id,
    name: typeof r.name === 'string' && r.name ? r.name : 'ნახაზი',
    status: STATUSES.includes(r.status as DrawingStatus) ? (r.status as DrawingStatus) : 'active',
    updatedAt: Number.isFinite(updatedAt) ? updatedAt : Date.now(),
    pieces: r.pieces as DrawingDoc['pieces'],
    sketch: Array.isArray(r.sketch) ? (r.sketch as DrawingDoc['sketch']) : [],
    measures: Array.isArray(r.measures) ? (r.measures as DrawingDoc['measures']) : [],
    projectName: typeof r.projectName === 'string' ? r.projectName : '',
    revision: typeof r.revision === 'string' ? r.revision : '',
    scale: Number.isFinite(scale) && scale > 0 ? Math.round(scale) : 50,
    info: r.info && typeof r.info === 'object' ? (r.info as DrawingDoc['info']) : {},
  };
}

export interface ParsedBackup {
  backup: BackupFile;
  /** records that were too broken to bring in */
  skipped: number;
}

export function parseBackup(text: string): ParsedBackup {
  let raw: unknown;
  try {
    raw = JSON.parse(text.replace(/^﻿/, ''));
  } catch {
    throw new Error('ფაილი ვერ წავიკითხე - ეს სარეზერვო ასლი არ არის.');
  }
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  if (r.kind !== BACKUP_KIND) throw new Error('ეს ფაილი სარეზერვო ასლი არ არის (კატალოგის ან ნახაზის ფაილი სხვა მენიუდან შემოდის).');
  if (Number(r.version) > BACKUP_VERSION) throw new Error('ასლი აპის უფრო ახალი ვერსიით არის გაკეთებული.');

  let skipped = 0;
  const list = <T>(v: unknown, fn: (x: unknown) => T | null): T[] => {
    if (!Array.isArray(v)) return [];
    const out: T[] = [];
    for (const x of v) {
      const y = fn(x);
      if (y) out.push(y);
      else skipped++;
    }
    return out;
  };

  const warehouses = list<Warehouse>(r.warehouses, (x) => {
    const w = x as Partial<Warehouse>;
    return w && typeof w.id === 'string' && w.id ? { id: w.id, name: String(w.name ?? w.id) } : null;
  });
  const taken = new Set<string>();
  const materials = list<Material>(r.materials, (x) => {
    // Ids must survive exactly - drawings point at them - so one that would be
    // renamed (a duplicate) is dropped instead.
    const id = (x as { id?: unknown })?.id;
    const m = sanitizeMaterial(x, taken);
    if (!m || m.id !== id) return null;
    taken.add(m.id);
    return m;
  });
  const documents = list(r.documents, sanitizeDocument);
  const templates = Array.isArray(r.templates) ? list(r.templates, sanitizeTemplate) : null;
  const customAlgorithms = Array.isArray(r.customAlgorithms)
    ? list(r.customAlgorithms, (x) => {
        const a = x as { name?: unknown; source?: unknown };
        return typeof a?.name === 'string' && typeof a.source === 'string' ? { name: a.name, source: a.source } : null;
      })
    : null;

  const ipNames = Array.isArray(r.ipNames)
    ? list<IpName>(r.ipNames, (x) => {
        const n = x as Partial<IpName>;
        return typeof n?.ip === 'string' && n.ip && typeof n.name === 'string' && n.name.trim()
          ? { ip: n.ip, name: n.name.trim() }
          : null;
      })
    : null;

  return {
    skipped,
    backup: {
      kind: BACKUP_KIND,
      version: Number(r.version) || BACKUP_VERSION,
      createdAt: typeof r.createdAt === 'string' ? r.createdAt : '',
      source: (['server', 'screen', 'cache', 'local'] as const).includes(r.source as BackupSource)
        ? (r.source as BackupSource)
        : 'server',
      ...(typeof r.cachedAt === 'string' ? { cachedAt: r.cachedAt } : {}),
      ...(Array.isArray(r.parts)
        ? { parts: BACKUP_PARTS.filter((p) => (r.parts as unknown[]).includes(p)) }
        : {}),
      warehouses,
      materials,
      documents,
      templates,
      customAlgorithms,
      ...(r.calcRules ? { calcRules: normalizeCalcRules(r.calcRules) } : {}),
      ipNames,
      activityLog: Array.isArray(r.activityLog)
        ? (r.activityLog as unknown[]).filter((x): x is Record<string, unknown> => !!x && typeof x === 'object')
        : null,
    },
  };
}

// ── putting it in ─────────────────────────────────────────────────────────

export interface RestoreHooks {
  /** the editor's data now, for the build without a server */
  screen: () => DataSnapshot;
  /** adopt the result on screen (the store's hydrateFromServer) */
  adopt: (data: DataSnapshot) => void;
  /** with a server: push what is queued first, and reload everything after */
  flush: () => Promise<void>;
  reload: () => Promise<void>;
  /** take the file's დათვლა rules on screen */
  adoptRules?: (rules: CalcRules) => void;
}

/**
 * Put a backup in.
 *
 * With a server it is written straight to the database - not queued behind
 * the editor - from a fresh read, so the difference is taken against what the
 * server really holds and a "replace" removes exactly what the file lacks.
 * Then everything is read back, so the screen shows what the server now has.
 */
export async function restoreBackup(
  backup: BackupFile,
  mode: ImportMode,
  hooks: RestoreHooks,
  /** the parts to put back; the file's own parts when not given */
  chosen: readonly BackupPart[] = partsOf(backup),
): Promise<void> {
  // Only what is both in the file and ticked: a part the file does not hold
  // must never be "replaced" by its empty list.
  const parts = chosen.filter((p) => partsOf(backup).includes(p));
  const has = (p: BackupPart) => parts.includes(p);
  const incoming: DataSnapshot = {
    warehouses: backup.warehouses,
    materials: backup.materials,
    documents: backup.documents,
  };
  const touchesData = has('documents') || has('catalog') || has('stock');

  if (touchesData) {
    if (!isConfigured) {
      const now = hooks.screen();
      hooks.adopt(restoreTarget(now, pickParts(now, incoming, parts), mode));
    } else {
      await hooks.flush();
      const fresh = await fetchAll();
      const target = restoreTarget(fresh, pickParts(fresh, incoming, parts), mode);
      await applyPlan(diffSnapshots(fresh, target));
    }
  }

  if (has('templates') && backup.templates) await importTemplates(backup.templates, mode === 'replace');
  if (has('algorithms') && backup.customAlgorithms) {
    for (const a of backup.customAlgorithms) await saveCustomAlgorithm(a.name, a.source);
  }

  // The rules count only when the file has any: an older file, or one with
  // none set, leaves the ones in use alone.
  if (has('ipNames') && backup.ipNames && supabase) {
    if (mode === 'replace') {
      const keep = new Set(backup.ipNames.map((n) => n.ip));
      const { data } = await supabase.from('ip_names').select('ip');
      const gone = ((data ?? []) as { ip: string }[]).map((r) => r.ip).filter((ip) => !keep.has(ip));
      if (gone.length) {
        const { error } = await supabase.from('ip_names').delete().in('ip', gone);
        if (error) throw new Error(`IP სახელები: ${error.message}`);
      }
    }
    if (backup.ipNames.length) {
      const { error } = await supabase
        .from('ip_names')
        .upsert(backup.ipNames.map((n) => ({ ...n, updated_at: new Date().toISOString() })));
      if (error) throw new Error(`IP სახელები: ${error.message}`);
    }
  }

  if (has('calcRules') && backup.calcRules && ruleCount(backup.calcRules) > 0) {
    await saveServerRules(backup.calcRules);
    hooks.adoptRules?.(backup.calcRules);
  }

  if (isConfigured) await hooks.reload();
}
