import { useEditorStore } from '../store/useEditorStore';
import type { DataSnapshot } from './syncDiff';

/**
 * A copy of the company's data in this browser, for the backup export only
 * (the user, 2026-12-05: "should work even if the database is failing").
 *
 * With a server the editor keeps nothing but preferences in localStorage, so
 * a database that will not answer used to leave nothing to save at all. This
 * keeps the last data the screen held - what the server gave plus any edits
 * still on their way up - in IndexedDB, which has room for every drawing
 * where localStorage's few megabytes do not. It is never loaded back into the
 * editor: the server stays the one source of truth, this is only what the
 * export falls back to when the server cannot be read.
 */

const DB_NAME = 'kubi-backup';
const STORE = 'snapshot';
const KEY = 'last';

export interface CachedSnapshot {
  savedAt: number;
  data: DataSnapshot;
}

function open(): Promise<IDBDatabase | null> {
  return new Promise((resolve) => {
    try {
      if (typeof indexedDB === 'undefined') return resolve(null);
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => req.result.createObjectStore(STORE);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function run<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest): Promise<T | null> {
  const db = await open();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE, mode);
      const req = fn(tx.objectStore(STORE));
      req.onsuccess = () => resolve((req.result as T) ?? null);
      req.onerror = () => resolve(null);
      tx.oncomplete = () => db.close();
    } catch {
      db.close();
      resolve(null);
    }
  });
}

export async function writeSnapshotCache(data: DataSnapshot): Promise<void> {
  const value: CachedSnapshot = { savedAt: Date.now(), data };
  await run('readwrite', (s) => s.put(value, KEY));
}

export async function readSnapshotCache(): Promise<CachedSnapshot | null> {
  const value = await run<CachedSnapshot>('readonly', (s) => s.get(KEY));
  return value && value.data && Array.isArray(value.data.documents) ? value : null;
}

/** On signing out: company data should not stay behind on a shared computer. */
export async function clearSnapshotCache(): Promise<void> {
  await run('readwrite', (s) => s.delete(KEY));
}

const DEBOUNCE_MS = 3000;

/**
 * Keep the copy current while the editor runs with a server. Written a few
 * seconds after the data stops changing, so dragging a piece is not a stream
 * of IndexedDB writes. Returns an unsubscribe.
 */
export function startSnapshotMirror(): () => void {
  let timer: ReturnType<typeof setTimeout> | null = null;
  const write = () => {
    timer = null;
    const s = useEditorStore.getState();
    if (!s.dataLoaded) return;
    void writeSnapshotCache({ materials: s.materials, warehouses: s.warehouses, documents: s.documents });
  };
  const unsubscribe = useEditorStore.subscribe((state, previous) => {
    if (!state.dataLoaded) return;
    if (
      state.materials === previous.materials &&
      state.warehouses === previous.warehouses &&
      state.documents === previous.documents
    ) {
      return;
    }
    if (timer) clearTimeout(timer);
    timer = setTimeout(write, DEBOUNCE_MS);
  });
  // Whatever is on screen right now, once - the load itself may already have
  // happened before this subscribed.
  timer = setTimeout(write, DEBOUNCE_MS);
  return () => {
    unsubscribe();
    if (timer) clearTimeout(timer);
  };
}
