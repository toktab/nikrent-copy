import { useState } from 'react';
import {
  collectBackup,
  countBackup,
  downloadBackup,
  parseBackup,
  restoreBackup,
  type BackupFile,
  type BackupSource,
  type ImportMode,
} from '../lib/backup';
import { pickFile, readFileAsText } from '../lib/files';
import { fetchAll } from '../lib/repo';
import { flush, setBaseline, useSyncStore } from '../lib/syncEngine';
import { isConfigured } from '../lib/supabase';
import { ADMIN_ONLY_TITLE, useAuthStore, useCanManageCatalog } from '../store/useAuthStore';
import { useEditorStore } from '../store/useEditorStore';
import { Modal } from './Modal';

const SOURCE_TEXT: Record<BackupSource, string> = {
  server: 'სერვერიდან (ყველაზე ახალი მონაცემები)',
  screen: 'სერვერი არ პასუხობს - აღებულია ეკრანზე ჩატვირთული მონაცემებიდან',
  cache: 'სერვერი არ პასუხობს - აღებულია ამ ბრაუზერში ბოლოს შენახული ასლიდან',
  local: 'ამ კომპიუტერის მონაცემებიდან (სერვერის გარეშე)',
};

function Counts({ file }: { file: BackupFile }) {
  const c = countBackup(file);
  return (
    <ul className="import-summary">
      <li>
        ნახაზი: <b>{c.documents}</b>
      </li>
      <li>
        მასალა (წონებით): <b>{c.materials}</b>
      </li>
      <li>
        საწყობი: <b>{c.warehouses}</b>, მარაგის ჩანაწერი: <b>{c.stockRows}</b>
      </li>
      <li>
        შაბლონი: <b>{c.templates ?? 'ვერ წაიკითხა'}</b>
      </li>
      <li>
        ალგორითმი: <b>{c.algorithms ?? 'ვერ წაიკითხა'}</b>
      </li>
    </ul>
  );
}

/** What the editor holds now - the export's fallback when the server is down. */
function screenData() {
  const s = useEditorStore.getState();
  return {
    materials: s.materials,
    warehouses: s.warehouses,
    documents: s.documents,
    loaded: s.dataLoaded,
    pending: useSyncStore.getState().pendingChanges,
  };
}

/** Gather and download; also used by the screens shown when the data would not load. */
export async function exportBackupNow(): Promise<BackupFile> {
  const backup = await collectBackup(screenData());
  downloadBackup(backup);
  return backup;
}

/**
 * სარეზერვო ასლი (the user, 2026-12-05): download everything as one .txt, or
 * put such a file back - over what is there, or in place of all of it.
 */
export function BackupDialog() {
  const closeDialog = useEditorStore((s) => s.closeDialog);
  const setToast = useEditorStore((s) => s.setToast);
  const canManage = useCanManageCatalog();

  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [exported, setExported] = useState<BackupFile | null>(null);
  const [picked, setPicked] = useState<{ name: string; file: BackupFile; skipped: number } | null>(null);
  const [mode, setMode] = useState<ImportMode>('merge');
  const [safetyCopy, setSafetyCopy] = useState(true);
  const [sure, setSure] = useState(false);

  async function onExport() {
    setBusy('ასლი მზადდება…');
    setError(null);
    try {
      setExported(await exportBackupNow());
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  async function onPick() {
    setError(null);
    const f = await pickFile('.txt,.json,text/plain,application/json');
    if (!f) return;
    try {
      const { backup, skipped } = parseBackup(await readFileAsText(f));
      setPicked({ name: f.name, file: backup, skipped });
      setSure(false);
    } catch (e) {
      setPicked(null);
      setError((e as Error).message);
    }
  }

  async function onImport() {
    if (!picked) return;
    setError(null);
    try {
      if (mode === 'replace' && safetyCopy) {
        setBusy('ჯერ ახლანდელი მონაცემების ასლი ჩამოიტვირთება…');
        await exportBackupNow();
      }
      setBusy('მონაცემები იტვირთება…');
      const store = useEditorStore.getState();
      const admin = useAuthStore.getState().profile?.role === 'admin';
      await restoreBackup(picked.file, mode, {
        screen: () => {
          const s = useEditorStore.getState();
          return { materials: s.materials, warehouses: s.warehouses, documents: s.documents };
        },
        adopt: (data) => store.hydrateFromServer(data, { restoreBuiltins: true }),
        adoptRules: (rules) => store.adoptCalcRules(rules),
        flush,
        // The DataGate order: the server's data becomes the baseline first, so
        // the hydrate is not mistaken for edits and pushed straight back up.
        reload: async () => {
          const snapshot = await fetchAll();
          setBaseline(snapshot);
          store.hydrateFromServer(snapshot, { restoreBuiltins: admin });
        },
      });
      setToast(mode === 'replace' ? 'მონაცემები აღდგა ასლიდან' : 'ასლის მონაცემები შემოვიდა');
      closeDialog();
    } catch (e) {
      setError(`იმპორტი ვერ დასრულდა: ${(e as Error).message}`);
    } finally {
      setBusy(null);
    }
  }

  const importBlocked = !canManage;
  const ready = picked && !busy && !importBlocked && (mode === 'merge' || sure);

  return (
    <Modal
      title="სარეზერვო ასლი"
      onClose={busy ? () => {} : closeDialog}
      footer={
        <button className="btn" onClick={closeDialog} disabled={!!busy}>
          დახურვა
        </button>
      }
    >
      <h4 className="vis-section" style={{ marginTop: 0 }}>
        ექსპორტი
      </h4>
      <p className="hint-note" style={{ marginTop: 0 }}>
        ყველა ნახაზი, კატალოგი წონებით, მარაგი საწყობებით, შაბლონები და ფასები - ერთ .txt ფაილში.
        {isConfigured && ' თუ სერვერი არ პასუხობს, ასლი ამ კომპიუტერზე შენახული მონაცემებიდან გაკეთდება.'}
      </p>
      <button className="btn primary" onClick={() => void onExport()} disabled={!!busy}>
        სარეზერვო ასლის ჩამოტვირთვა
      </button>
      {exported && (
        <>
          <p className="hint-note">ჩამოიტვირთა - {SOURCE_TEXT[exported.source]}.</p>
          <Counts file={exported} />
        </>
      )}

      <h4 className="vis-section">იმპორტი</h4>
      {importBlocked ? (
        <p className="hint-note">{ADMIN_ONLY_TITLE}</p>
      ) : (
        <>
          <button className="btn" onClick={() => void onPick()} disabled={!!busy}>
            ასლის ფაილის არჩევა…
          </button>
          {picked && (
            <>
              <p className="hint-note">
                <b>{picked.name}</b>
                {picked.file.createdAt && ` - გაკეთდა ${new Date(picked.file.createdAt).toLocaleString('ka-GE')}`}
                {picked.skipped > 0 && ` (${picked.skipped} დაზიანებული ჩანაწერი გამოტოვდება)`}
              </p>
              <Counts file={picked.file} />

              <label className="vis-check">
                <input type="radio" name="backup-mode" checked={mode === 'merge'} onChange={() => setMode('merge')} />
                <span>
                  განახლება{' '}
                  <span className="menu-note">
                    - ფაილის ჩანაწერები ცვლის იგივე ჩანაწერებს და ემატება ახლები; არაფერი იშლება
                  </span>
                </span>
              </label>
              <label className="vis-check">
                <input type="radio" name="backup-mode" checked={mode === 'replace'} onChange={() => setMode('replace')} />
                <span>
                  ყველაფრის წაშლა და თავიდან აღდგენა{' '}
                  <span className="menu-note">- რაც ფაილში არ არის, წაიშლება (ნახაზები, მასალები, მარაგი, შაბლონები)</span>
                </span>
              </label>

              {mode === 'replace' && (
                <>
                  <label className="vis-check">
                    <input type="checkbox" checked={safetyCopy} onChange={(e) => setSafetyCopy(e.target.checked)} />
                    <span>ჯერ ჩამოიტვირთოს ახლანდელი მონაცემების ასლი</span>
                  </label>
                  <label className="vis-check">
                    <input type="checkbox" checked={sure} onChange={(e) => setSure(e.target.checked)} />
                    <span className="login-error" style={{ margin: 0 }}>
                      ვიცი, რომ ახლანდელი მონაცემები წაიშლება და ფაილით შეიცვლება
                    </span>
                  </label>
                </>
              )}

              <button
                className={`btn ${mode === 'replace' ? 'danger' : 'primary'}`}
                style={{ marginTop: 8 }}
                disabled={!ready}
                onClick={() => void onImport()}
              >
                {mode === 'replace' ? 'წაშლა და აღდგენა' : 'იმპორტი'}
              </button>
            </>
          )}
        </>
      )}

      {busy && <p className="hint-note">{busy}</p>}
      {error && (
        <p className="login-error" role="alert">
          {error}
        </p>
      )}
    </Modal>
  );
}
