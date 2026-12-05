import { useMemo, useState } from 'react';
import { useEditorStore } from '../store/useEditorStore';
import { STATUS_LABEL, statusOf } from '../lib/inventory';
import { DrawingPreview } from './DrawingPreview';
import { Modal } from './Modal';
import { Icon } from './Icon';

/**
 * ნახაზები: every saved drawing as a card - a picture of it, its name, status,
 * client and size - with search, rename, copy and delete.
 *
 * Renaming used to happen in an input INSIDE the row's open button, so the
 * space bar pressed the button: typing "ligemi " opened the drawing and shut the
 * window at the space (the user, 2026-12-05). The name field is its own
 * element now, never inside a button.
 */
export function DocumentsDialog() {
  const documents = useEditorStore((s) => s.documents);
  const activeDocId = useEditorStore((s) => s.activeDocId);
  const materials = useEditorStore((s) => s.materials);
  const switchDocument = useEditorStore((s) => s.switchDocument);
  const renameDocument = useEditorStore((s) => s.renameDocument);
  const duplicateDocument = useEditorStore((s) => s.duplicateDocument);
  const deleteDocument = useEditorStore((s) => s.deleteDocument);
  const newDocument = useEditorStore((s) => s.newDocument);
  const openDialog = useEditorStore((s) => s.openDialog);
  const closeDialog = useEditorStore((s) => s.closeDialog);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftName, setDraftName] = useState('');
  const [query, setQuery] = useState('');

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return [...documents]
      .filter(
        (d) =>
          !q ||
          d.name.toLowerCase().includes(q) ||
          (d.info?.clientName ?? '').toLowerCase().includes(q),
      )
      .sort((a, b) => (a.id === activeDocId ? -1 : b.id === activeDocId ? 1 : b.updatedAt - a.updatedAt));
  }, [documents, query, activeDocId]);

  const startRename = (id: string, name: string) => {
    setEditingId(id);
    setDraftName(name);
  };

  const commitRename = () => {
    if (editingId && draftName.trim()) renameDocument(editingId, draftName.trim());
    setEditingId(null);
  };

  const open = (id: string) => {
    switchDocument(id);
    closeDialog();
  };

  const askDelete = (id: string, name: string) => {
    openDialog({
      kind: 'confirm',
      title: 'ნახაზის წაშლა',
      message: `წავშალო ნახაზი "${name}"? ეს მოქმედება შეუქცევადია.`,
      confirmLabel: 'წაშლა',
      danger: true,
      onConfirm: () => deleteDocument(id),
    });
  };

  return (
    <Modal
      title="ნახაზები"
      wide
      onClose={closeDialog}
      footer={
        <>
          <button
            className="btn primary"
            onClick={() => {
              newDocument();
              closeDialog();
            }}
          >
            <Icon name="plus" /> ახალი ნახაზი
          </button>
          <span className="flex-spacer" />
          <button className="btn" onClick={closeDialog}>
            დახურვა
          </button>
        </>
      }
    >
      <div className="docs-top">
        <label className="docs-search">
          <Icon name="search" size={14} />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="ძებნა - სახელი ან კლიენტი"
          />
        </label>
        <span className="docs-count">{documents.length} ნახაზი</span>
      </div>
      <p className="hint-note" style={{ margin: '0 0 10px' }}>
        კატალოგი და მარაგი საერთოა ყველა ნახაზისთვის - ნახაზი მხოლოდ თავის ელემენტებს ინახავს.
      </p>

      <div className="docs-grid">
        {shown.map((doc) => {
          const active = doc.id === activeDocId;
          const status = statusOf(doc);
          const editing = editingId === doc.id;
          return (
            <div key={doc.id} className={`docs-card${active ? ' active' : ''}`}>
              <button type="button" className="docs-thumb" onClick={() => open(doc.id)} title="გახსნა">
                <DrawingPreview doc={doc} materials={materials} width={232} height={110} />
                {active && <span className="docs-open-badge">ღიაა</span>}
              </button>
              <div className="docs-body">
                {editing ? (
                  <input
                    className="docs-name-input"
                    autoFocus
                    value={draftName}
                    onChange={(e) => setDraftName(e.target.value)}
                    onBlur={commitRename}
                    onKeyDown={(e) => {
                      // The field's own keys: nothing around it reacts to them.
                      e.stopPropagation();
                      if (e.key === 'Enter') commitRename();
                      if (e.key === 'Escape') setEditingId(null);
                    }}
                    onKeyUp={(e) => e.stopPropagation()}
                  />
                ) : (
                  <button
                    type="button"
                    className="docs-name"
                    onClick={() => startRename(doc.id, doc.name)}
                    title="სახელის შეცვლა"
                  >
                    {doc.name}
                    <Icon name="pencil" size={12} />
                  </button>
                )}
                <div className="docs-meta">
                  <span className={`docs-status ${status}`}>
                    <span className={`status-dot ${status}`} /> {STATUS_LABEL[status]}
                  </span>
                  <span>{doc.pieces.length} ელემენტი</span>
                </div>
                <div className="docs-meta">
                  <span>{doc.info?.clientName?.trim() || 'კლიენტი -'}</span>
                  <span>{new Date(doc.updatedAt).toLocaleDateString('ka-GE')}</span>
                </div>
                <div className="docs-actions">
                  <button className="btn small primary" onClick={() => open(doc.id)} disabled={active}>
                    {active ? 'ღიაა' : 'გახსნა'}
                  </button>
                  <button
                    className="btn small"
                    title="სტატუსი და დეტალები"
                    onClick={() => openDialog({ kind: 'project', docId: doc.id })}
                  >
                    <Icon name="sliders" size={13} />
                  </button>
                  <button
                    className="btn small"
                    title="ასლის შექმნა"
                    onClick={() => {
                      duplicateDocument(doc.id);
                      closeDialog();
                    }}
                  >
                    <Icon name="copy" size={13} />
                  </button>
                  <button
                    className="btn small danger"
                    title={documents.length <= 1 ? 'ბოლო ნახაზი ვერ წაიშლება' : 'წაშლა'}
                    disabled={documents.length <= 1}
                    onClick={() => askDelete(doc.id, doc.name)}
                  >
                    <Icon name="trash" size={13} />
                  </button>
                </div>
              </div>
            </div>
          );
        })}
        {!shown.length && <p className="hint-note">ვერაფერი მოიძებნა.</p>}
      </div>
    </Modal>
  );
}
