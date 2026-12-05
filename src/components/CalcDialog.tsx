import { useMemo, useState } from 'react';
import { useEditorStore, useKindsOn } from '../store/useEditorStore';
import { explainAmounts, explainArea, type ExplainLine } from '../lib/explain';
import { Modal } from './Modal';

/**
 * დათვლა (the user, 2026-12-05): how every number is reached. ფართობი - one
 * line per part, "0.75 × 3 × 22 = 49.5 მ²"; რაოდენობა - every ჭანჭიკი where
 * one mark on the plan is several parts, "47 × 5 = 235". The pointer on a
 * number lights it up and says, in words, where it comes from.
 */
export function CalcDialog() {
  const closeDialog = useEditorStore((s) => s.closeDialog);
  const pieces = useEditorStore((s) => s.pieces);
  const materials = useEditorStore((s) => s.materials);
  const on = useKindsOn();
  const [tab, setTab] = useState<'area' | 'amounts'>('area');
  const [tip, setTip] = useState<string | null>(null);

  const byId = useMemo(() => new Map(materials.map((m) => [m.id, m])), [materials]);
  const area = useMemo(() => explainArea(pieces, byId), [pieces, byId]);
  const amounts = useMemo(() => explainAmounts(pieces, byId, on), [pieces, byId, on]);
  const lines = tab === 'area' ? area.lines : amounts.lines;

  return (
    <Modal
      title="დათვლა - როგორ ითვლება"
      wide
      onClose={closeDialog}
      footer={
        <button className="btn primary" onClick={closeDialog}>
          დახურვა
        </button>
      }
    >
      <div className="seg" role="group" aria-label="რა დაითვალოს" style={{ marginBottom: 10 }}>
        <button className={tab === 'area' ? 'on' : undefined} aria-pressed={tab === 'area'} onClick={() => setTab('area')}>
          ფართობი
        </button>
        <button
          className={tab === 'amounts' ? 'on' : undefined}
          aria-pressed={tab === 'amounts'}
          onClick={() => setTab('amounts')}
        >
          რაოდენობა
        </button>
      </div>
      <p className="hint-note" style={{ marginTop: 0 }}>
        {tab === 'area'
          ? 'ფართობი ითვლება მხოლოდ პანელებზე, ჩაკერებაზე და შიდა კუთხეებზე. მიიტანე მაუსი ციფრზე - აგიხსნის საიდან მოდის.'
          : 'ნახაზზე ერთი ნიშანი ხშირად რამდენიმე ცალს ნიშნავს სიმაღლეში. მიიტანე მაუსი ციფრზე - აგიხსნის რატომ.'}
      </p>
      <div className="calc-tip" aria-live="polite">
        {tip ?? ' '}
      </div>
      <div className="calc-lines">
        {lines.map((l, i) => (
          <CalcLine key={i} line={l} onTip={setTip} />
        ))}
        {!lines.length && (
          <p className="hint-note">
            {tab === 'area' ? 'ნახაზზე პანელი, ჩაკერება ან შიდა კუთხე ჯერ არ დგას.' : 'ჭანჭიკები ჯერ არ არის დათვლილი.'}
          </p>
        )}
        {tab === 'area' && area.lines.length > 0 && (
          <div className="calc-line total">
            <span className="calc-name">სულ ფართობი</span>
            <span className="calc-formula" />
            <span className="calc-result">{area.total} მ²</span>
          </div>
        )}
      </div>
    </Modal>
  );
}

function CalcLine({ line, onTip }: { line: ExplainLine; onTip: (t: string | null) => void }) {
  return (
    <div className="calc-line">
      <span className="calc-name">{line.name}</span>
      <span className="calc-formula">
        {line.factors.map((f, i) => (
          <span
            key={i}
            className="calc-factor"
            tabIndex={0}
            title={f.tip}
            onMouseEnter={() => onTip(f.tip)}
            onMouseLeave={() => onTip(null)}
            onFocus={() => onTip(f.tip)}
            onBlur={() => onTip(null)}
          >
            {f.text}
          </span>
        ))}
        <span className="calc-eq">=</span>
      </span>
      <span className="calc-result">{line.result}</span>
    </div>
  );
}
