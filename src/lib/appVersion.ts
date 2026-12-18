import { create } from 'zustand';

/**
 * Is this open tab still the version that is live on the server?
 *
 * Every deploy renames the code files (`/assets/drawingPdf-<hash>.js`) and the
 * old ones are gone from Vercel. A tab opened before the deploy keeps running
 * the old code, and the first time it asks for a part it has not loaded yet -
 * the PDF export is the usual one - the request fails with "Failed to fetch
 * dynamically imported module". That reached an architect on 2026-12-18 as a
 * PDF that would not download, with nothing to say a refresh fixes it.
 *
 * So the build writes its own id into the code (`__BUILD_ID__`) and into
 * `/version.json` (see vite.config.ts). This module reads that file now and
 * then and when the tab comes back into view; a different id means a newer
 * version is live and the update banner offers a refresh. A failed chunk load
 * says the same thing without waiting for the next check.
 */

declare const __BUILD_ID__: string;

/** Baked in at build time; 'dev' under the dev server, which has no version file. */
export const BUILD_ID: string = typeof __BUILD_ID__ === 'string' ? __BUILD_ID__ : 'dev';

/** Often enough that an office tab left open all day notices within minutes. */
const CHECK_EVERY_MS = 5 * 60_000;
/** Coming back to the tab checks again, but not on every quick alt-tab. */
const MIN_GAP_MS = 30_000;

interface AppVersionState {
  /** A newer version is live; the code in this tab is out of date. */
  stale: boolean;
}

export const useAppVersion = create<AppVersionState>(() => ({ stale: false }));

export function markStale(): void {
  if (!useAppVersion.getState().stale) useAppVersion.setState({ stale: true });
}

/** The browser's words for a code file that is no longer on the server. They
 *  differ between Chrome, Firefox and Safari, hence the three. */
const CHUNK_ERROR = /dynamically imported module|Importing a module script failed|error loading dynamically imported module/i;

export function isChunkLoadError(err: unknown): boolean {
  const message = err instanceof Error ? err.message : typeof err === 'string' ? err : '';
  return CHUNK_ERROR.test(message);
}

let lastCheck = 0;

/** Ask the server which build is live. Quiet on any failure: offline is not "old". */
export async function checkForNewVersion(): Promise<void> {
  if (BUILD_ID === 'dev') return;
  lastCheck = Date.now();
  try {
    // A query string as well as no-store, so no cache on the way can answer.
    const res = await fetch(`/version.json?t=${Date.now()}`, { cache: 'no-store' });
    if (!res.ok) return;
    const { id } = (await res.json()) as { id?: string };
    if (id && id !== BUILD_ID) markStale();
  } catch {
    // No network, or a rewrite answered with HTML - neither says a thing about the version.
  }
}

let installed = false;

/** Start watching. Called once at start-up, for every page of the app. */
export function installVersionWatch(): void {
  if (installed) return;
  installed = true;

  // Vite fires this when a part of the code fails to load. Left alone the
  // error still reaches whoever asked (the PDF dialog shows its own message);
  // the banner adds what to do about it.
  window.addEventListener('vite:preloadError', () => markStale());
  window.addEventListener('unhandledrejection', (e) => {
    if (isChunkLoadError(e.reason)) markStale();
  });

  if (BUILD_ID === 'dev') return;

  window.setInterval(() => void checkForNewVersion(), CHECK_EVERY_MS);
  const onBack = () => {
    if (document.visibilityState === 'visible' && Date.now() - lastCheck > MIN_GAP_MS) {
      void checkForNewVersion();
    }
  };
  document.addEventListener('visibilitychange', onBack);
  window.addEventListener('focus', onBack);
  // First look shortly after start-up, out of the way of the first paint.
  window.setTimeout(() => void checkForNewVersion(), 10_000);
}
