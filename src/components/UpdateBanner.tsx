import { useState } from 'react';
import { useAppVersion } from '../lib/appVersion';
import { isConfigured } from '../lib/supabase';
import { saveBeforeLeaving, useSyncStore } from '../lib/syncEngine';

/**
 * "A new version is out - refresh." Shown once this tab's code is older than
 * the live deploy (src/lib/appVersion.ts). Until it is refreshed, anything the
 * tab has not loaded yet - the PDF export first of all - fails to load.
 *
 * A button, not an automatic reload: the tab may be in the middle of a drawing,
 * and a page that reloads by itself under someone's hand is worse than one
 * that asks. The click waits for the last edit to reach the server first, the
 * same as signing out, so nothing drawn in the last second is lost.
 */
export function UpdateBanner() {
  const stale = useAppVersion((s) => s.stale);
  const [busy, setBusy] = useState(false);

  if (!stale) return null;

  const refresh = async () => {
    setBusy(true);
    // Only when there is something to send and somewhere to send it: offline,
    // read-only or without a server there is nothing a wait would save.
    const sync = useSyncStore.getState();
    if (isConfigured && navigator.onLine && sync.pendingChanges && sync.status !== 'readonly') {
      try {
        await saveBeforeLeaving();
      } catch {
        // Reload anyway: what did not go up is still in this browser's copy.
      }
    }
    window.location.reload();
  };

  return (
    <div className="update-banner" role="alert">
      <span className="update-text">
        <b>საიტის ახალი ვერსია გამოვიდა.</b> განაახლე გვერდი, რომ ყველაფერმა (PDF ექსპორტიც) იმუშაოს.
      </span>
      <button className="btn primary" onClick={() => void refresh()} disabled={busy}>
        {busy ? 'ინახება...' : 'განახლება'}
      </button>
    </div>
  );
}
