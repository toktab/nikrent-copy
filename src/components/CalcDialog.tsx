import { useMemo, useState } from 'react';
import { useEditorStore, useKindsOn } from '../store/useEditorStore';
import { explainAmounts, explainArea, type ExplainLine, type Factor } from '../lib/explain';
import { Modal } from './Modal';

/**
 * დათვლა (the user, 2026-12-05): how every number is reached. ფართობი - one
 * line per part, "0.75 × 3 × 22 = 49.5 მ²"; რაოდენობა - every ჭანჭიკი where
 * one mark on the plan is several parts, "47 × 5 = 235".
 *
 * The first version hid its explanations behind a plain-looking number and a
 * box at the top. The user wanted it read like a marked-up text: big, roomy,
 * every number that explains itself already coloured as a chip, and the
 * explanation floating at the mouse - so the eye never leaves the number.
 */

/** The floating explanation: what it says and where the pointer is. */
interface Tip {
  text: string;
  x: number;
  y: number;
}

export function CalcDialog() {
  const closeDialog = useEditorStore((s) => s.closeDialog);
  const pieces = useEditorStore((s) => s.pieces);
  const materials = useEditorStore((s) => s.materials);
  const on = useKindsOn();
  const [tab, setTab] = useState<'area' | 'amounts'>('area');
  const [tip, setTip] = useState<Tip | null>(null);

  const byId = useMemo(() => new Map(materials.map((m) => [m.id, m])), [materials]);
  const area = useMemo(() => explainArea(pieces, byId), [pieces, byId]);
  const amounts = useMemo(() => explainAmounts(pieces, byId, on), [pieces, byId, on]);
  const lines = tab === 'area' ? area.lines : amounts.lines;

  return (
    <Modal
      title="დათვლა - როგორ ითვლება"
      wide
      className="calc-modal"
      onClose={closeDialog}
      footer={
        <button className="btn primary" onClick={closeDialog}>
          დახურვა
        </button>
      }
    >
      <div className="calc-eyebrow">ნაბიჯ-ნაბიჯ</div>
      <h2 className="calc-title">{tab === 'area' ? 'ფართობი - საიდან მოდის' : 'რაოდენობა - საიდან მოდის'}</h2>

      <div className="seg calc-tabs" role="group" aria-label="რა დაითვალოს">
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

      <p className="calc-intro">
        {tab === 'area'
          ? 'ფართობი ითვლება მხოლოდ პანელებზე, ჩაკერებაზე და შიდა კუთხეებზე.'
          : 'ნახაზზე ერთი ნიშანი ხშირად რამდენიმე ცალს ნიშნავს სიმაღლეში.'}{' '}
        მიიტანე მაუსი ფერად ციფრზე - აგიხსნის საიდან მოდის.
      </p>
      <div className="calc-legend">
        <span className="calc-chip rule">{tab === 'area' ? 'ფორმულა თითოზე' : 'ცალი ერთ ადგილზე'}</span>
        <span className="calc-chip count">{tab === 'area' ? 'რამდენია ნახაზზე' : 'ადგილები ნახაზზე'}</span>
      </div>

      <div className="calc-lines" onScroll={() => setTip(null)}>
        {lines.map((l, i) => (
          <CalcLine key={i} line={l} onTip={setTip} />
        ))}
        {!lines.length && (
          <p className="calc-empty">
            {tab === 'area' ? 'ნახაზზე პანელი, ჩაკერება ან შიდა კუთხე ჯერ არ დგას.' : 'ჭანჭიკები ჯერ არ არის დათვლილი.'}
          </p>
        )}
      </div>
      {tab === 'area' && area.lines.length > 0 && (
        <div className="calc-total">
          <span>სულ ფართობი</span>
          <strong>{area.total} მ²</strong>
        </div>
      )}

      {tip && (
        <div className="calc-float" role="tooltip" style={{ left: tip.x, top: tip.y }}>
          {tip.text}
        </div>
      )}
    </Modal>
  );
}

function CalcLine({ line, onTip }: { line: ExplainLine; onTip: (t: Tip | null) => void }) {
  return (
    <div className="calc-line">
      <div className="calc-name">{line.name}</div>
      <div className="calc-formula">
        {line.factors.map((f, i) => (
          <FactorChip key={i} factor={f} onTip={onTip} />
        ))}
        <span className="calc-eq">=</span>
        <span className="calc-result">{line.result}</span>
      </div>
    </div>
  );
}

function FactorChip({ factor, onTip }: { factor: Factor; onTip: (t: Tip | null) => void }) {
  const at = (x: number, y: number) => onTip({ text: factor.tip, x, y });
  return (
    <span
      className={`calc-chip ${factor.kind}`}
      tabIndex={0}
      aria-label={`${factor.text}: ${factor.tip}`}
      onMouseEnter={(e) => at(e.clientX, e.clientY)}
      onMouseMove={(e) => at(e.clientX, e.clientY)}
      onMouseLeave={() => onTip(null)}
      onFocus={(e) => {
        // From the keyboard there is no pointer: hang it over the chip itself.
        const r = e.currentTarget.getBoundingClientRect();
        at(r.left + r.width / 2, r.top);
      }}
      onBlur={() => onTip(null)}
    >
      {factor.text}
    </span>
  );
}
