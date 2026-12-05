import { useMemo } from 'react';
import { useEditorStore, useKindsOn } from '../store/useEditorStore';
import { buildBom } from '../lib/bom';
import { isCountedPart } from '../lib/quantities';
import { AmountCell } from './DrawingInfoDialog';
import { Icon } from './Icon';

/**
 * მონაცემების რედაქტირება (the user, 2026-12-05): every amount the PDF prints,
 * laid out like a list of settings - "name = value" - right in the export
 * window, so a number is fixed where it is printed. Each says whether it is
 * still the ORIGINAL the program counted, or was CHANGED by hand and from what.
 * The values are the drawing's qtyOverrides - the same ones the drawing info
 * window edits - so the PDF, Word, the list and ნაშთი all take them.
 */
export function PdfValuesTable() {
  const documents = useEditorStore((s) => s.documents);
  const activeDocId = useEditorStore((s) => s.activeDocId);
  const materials = useEditorStore((s) => s.materials);
  const pieces = useEditorStore((s) => s.pieces);
  const setDrawingInfo = useEditorStore((s) => s.setDrawingInfo);
  const overrides = documents.find((d) => d.id === activeDocId)?.info?.qtyOverrides;
  const kindsOn = useKindsOn();
  const bom = useMemo(
    () => buildBom(materials, pieces, documents, activeDocId, kindsOn),
    [pieces, materials, documents, activeDocId, kindsOn],
  );
  const rows = bom.groups.flatMap((g) =>
    g.rows
      .filter((r) => r.used > 0 || r.counted !== undefined)
      .map((r) => ({ group: isCountedPart(r.material) ? 'ჭანჭიკები' : g.label, row: r })),
  );
  const changedCount = rows.filter(({ row }) => row.counted !== undefined).length;

  const restore = (id: string) => {
    const next = { ...(overrides ?? {}) };
    delete next[id];
    setDrawingInfo({ qtyOverrides: next });
  };
  const restoreAll = () => setDrawingInfo({ qtyOverrides: {} });

  return (
    <div className="pdf-values">
      <div className="pdf-values-head">
        <div>
          <b>PDF-ის მონაცემები</b>
          <span className="menu-note">
            {' '}
            · {rows.length} ჩანაწერი{changedCount ? ` · ${changedCount} შეცვლილი` : ''}
          </span>
        </div>
        {changedCount > 0 && (
          <button className="btn" onClick={restoreAll} title="ყველა რაოდენობა ისევ პროგრამის დათვლილზე">
            <Icon name="reset" size={14} /> ყველა ორიგინალზე
          </button>
        )}
      </div>
      <div className="pdf-values-list">
        {rows.map(({ group, row }) => {
          const changed = row.counted !== undefined;
          const original = row.counted ?? row.used;
          return (
            <div className={`pdf-values-row${changed ? ' changed' : ''}`} key={row.material.id}>
              <span className="pdf-values-name">
                {row.material.name}
                <span className="pdf-values-group">{group}</span>
              </span>
              <span className="pdf-values-eq">=</span>
              <AmountCell materialId={row.material.id} value={row.used} counted={original} />
              {changed ? (
                <span className="pdf-values-tag changed">
                  (ორიგინალი: {original} · შეცვლილი)
                  <button
                    className="btn icon pdf-values-undo"
                    onClick={() => restore(row.material.id)}
                    title={`დაბრუნება ორიგინალზე - ${original}`}
                    aria-label={`დაბრუნება ორიგინალზე - ${original}`}
                  >
                    <Icon name="reset" size={13} />
                  </button>
                </span>
              ) : (
                <span className="pdf-values-tag">(ორიგინალი)</span>
              )}
            </div>
          );
        })}
        {!rows.length && <p className="menu-note">ნახაზზე ჯერ არაფერი დგას.</p>}
      </div>
    </div>
  );
}
