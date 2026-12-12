import { addCounted } from '../lib/postKits';
import { useMemo, useState } from 'react';
import { useEditorStore, useKindsOn } from '../store/useEditorStore';
import { buildBom } from '../lib/bom';
import { isCountedPart } from '../lib/quantities';
import { infoSaveUnsupported } from '../lib/repo';
import { isConfigured } from '../lib/supabase';
import { Icon } from './Icon';
import { Modal } from './Modal';
import { FloatTip, TipChip, tipHandlers, useFloatTip, type Tip } from './TipChip';

/**
 * The drawing's own details, from the button beside its name (the user,
 * 2026-11-01): who the job is for, and - folded away - every product the
 * scheme uses with its count, placed pieces and worked-out ჭანჭიკები alike.
 */
export function DrawingInfoDialog() {
  const closeDialog = useEditorStore((s) => s.closeDialog);
  const doc = useEditorStore((s) => s.documents.find((d) => d.id === s.activeDocId));
  const documents = useEditorStore((s) => s.documents);
  const activeDocId = useEditorStore((s) => s.activeDocId);
  const materials = useEditorStore((s) => s.materials);
  const pieces = useEditorStore((s) => s.pieces);
  const setDrawingInfo = useEditorStore((s) => s.setDrawingInfo);
  const [productsOpen, setProductsOpen] = useState(true);

  // Every product at the quantity the job really needs (the user,
  // 2026-11-17): one კონექტორი mark up a 300 is 5, one ვოლერი mark 3 - the
  // same list the PDF prints (quantities.ts), so it can never disagree.
  const kindsOn = useKindsOn();
  const bom = useMemo(
    () => buildBom(materials, pieces, documents, activeDocId, kindsOn),
    [pieces, materials, documents, activeDocId, kindsOn],
  );
  // How many marks the plan shows for each, where that is fewer - said beside the real count.
  const marks = useMemo(() => {
    const n = new Map<string, number>();
    // A დგარი kit is a mark for each of its parts.
    for (const p of pieces) addCounted(n, p.materialId, 1);
    return n;
  }, [pieces]);
  const rows = bom.groups.flatMap((g) =>
    g.rows
      .filter((r) => r.used > 0 || r.counted !== undefined)
      .map((r) => ({ group: isCountedPart(r.material) ? 'ჭანჭიკები' : g.label, row: r })),
  );
  const kinds = rows.length;
  const notSaved = isConfigured && infoSaveUnsupported();

  const { tip, show } = useFloatTip();

  return (
    <Modal
      title={doc?.name ?? 'ნახაზი'}
      wide
      className="calc-modal info-modal"
      onClose={closeDialog}
      footer={
        <button className="btn primary" onClick={closeDialog}>
          დახურვა
        </button>
      }
    >
      <div className="calc-eyebrow">ნახაზის ინფორმაცია</div>
      <h2 className="calc-title">{doc?.name ?? 'ნახაზი'}</h2>
      <label className="field info-client">
        <span>კლიენტის სახელი</span>
        <input
          type="text"
          value={doc?.info?.clientName ?? ''}
          placeholder="მაგ. შპს ..."
          onChange={(e) => setDrawingInfo({ clientName: e.target.value })}
          autoFocus
        />
      </label>
      {notSaved && (
        <p className="alert warn" style={{ marginTop: 8 }}>
          კლიენტის სახელი სერვერზე ჯერ არ ინახება - ადმინმა უნდა გაუშვას მიგრაცია 0014.
        </p>
      )}

      <button
        className="drawing-info-toggle info-toggle"
        onClick={() => setProductsOpen(!productsOpen)}
        aria-expanded={productsOpen}
      >
        <Icon name={productsOpen ? 'chevron-down' : 'chevron-right'} size={16} />
        <b>პროდუქცია</b>
        <span className="menu-note">
          {kinds} სახეობა · {bom.totalPieces} ელემენტი
        </span>
      </button>
      {productsOpen && (
        <>
          <div className="calc-legend">
            <span className="calc-chip count plain">ნიშნები ნახაზზე</span>
            <span className="calc-chip rule plain">პროგრამის დათვლილი</span>
            <span className="calc-chip edit plain">ხელით შეცვლილი</span>
          </div>
          <div className="calc-lines" onScroll={() => show(null)}>
            {rows.map(({ group, row }) => {
              const m = marks.get(row.material.id) ?? 0;
              const counted = row.counted ?? row.used;
              const showMarks = row.counted === undefined && isCountedPart(row.material) && m !== row.used;
              return (
                <div className="calc-line info-line" key={row.material.id}>
                  <div className="calc-name">
                    {row.material.name}
                    <span className="info-group">{group}</span>
                  </div>
                  <div className="calc-formula">
                    {showMarks && (
                      <TipChip
                        kind="count"
                        show={show}
                        tip={
                          m === 0
                            ? `ნახაზზე ცალკე ნიშნად არ ჩანს - პროგრამამ დათვალა ნახაზის მიხედვით: სულ ${row.used}. დეტალურად ნახე დათვლაში`
                            : `ზემოდან ხედში ნახაზზე ${m} ნიშანი ჩანს. სიმაღლეში ერთ ადგილზე რამდენიმე ცალია, ამიტომ სულ ${row.used} - დეტალურად ნახე დათვლაში`
                        }
                      >
                        {m === 0 ? 'ნახაზზე არ ჩანს' : `${m} ნიშანი ნახაზზე`}
                      </TipChip>
                    )}
                    {row.counted !== undefined && (
                      <TipChip
                        kind="rule"
                        show={show}
                        tip={
                          row.counted === row.used
                            ? `პროგრამამ ნახაზიდან დათვალა ${row.counted}`
                            : `პროგრამამ დათვალა ${row.counted}, შენ ხელით ჩაწერე ${row.used}. ${row.counted} ჩაწერე დასაბრუნებლად`
                        }
                      >
                        {`დათვლილი ${row.counted}`}
                      </TipChip>
                    )}
                    <AmountCell materialId={row.material.id} value={row.used} counted={counted} show={show} />
                  </div>
                </div>
              );
            })}
            {!kinds && <p className="calc-empty">ნახაზზე ჯერ არაფერი დგას.</p>}
          </div>
        </>
      )}
      <FloatTip tip={tip} />
    </Modal>
  );
}

/**
 * A product's amount, typed over what was counted (the user, 2026-12-05: edit
 * the amounts before the PDF). Kept with the drawing; the list, ნაშთი, the PDF
 * and the Word file all take it. The counted number back clears it.
 */
export function AmountCell({
  materialId,
  value,
  counted,
  show,
}: {
  materialId: string;
  value: number;
  counted: number;
  show?: (t: Tip | null) => void;
}) {
  const setDrawingInfo = useEditorStore((s) => s.setDrawingInfo);
  const overrides = useEditorStore(
    (s) => s.documents.find((d) => d.id === s.activeDocId)?.info?.qtyOverrides,
  );
  const [draft, setDraft] = useState<string | null>(null);
  const save = () => {
    if (draft === null) return;
    const n = Number(draft.trim());
    setDraft(null);
    if (!draft.trim() || !Number.isFinite(n) || n < 0) return;
    const next = { ...(overrides ?? {}) };
    if (Math.round(n) === counted) delete next[materialId];
    else next[materialId] = Math.round(n);
    setDrawingInfo({ qtyOverrides: next });
  };
  const changed = value !== counted;
  return (
    <input
      className={`amount-cell${changed ? ' changed' : ''}`}
      type="number"
      min={0}
      step={1}
      value={draft ?? String(value)}
      onChange={(e) => setDraft(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
        if (e.key === 'Escape') setDraft(null);
      }}
      {...(show ? tipHandlers(changed ? `ხელით შეცვლილი - დათვლილია ${counted}. ${counted} ჩაწერე დასაბრუნებლად.` : 'შეცვალე - PDF-ში ეს რაოდენობა ჩაიწერება', show) : {})}
      onBlur={() => {
        show?.(null);
        save();
      }}
      aria-label="რაოდენობა"
    />
  );
}
