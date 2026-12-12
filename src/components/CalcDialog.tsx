import { useMemo, useState } from 'react';
import { useEditorStore, useKindsOn } from '../store/useEditorStore';
import { useCanEditDrawings } from '../store/useAuthStore';
import { explainAmounts, explainArea, type ExplainLine, type LineRule } from '../lib/explain';
import { evalFormula, ruleCount } from '../lib/calcRules';
import { calcRulesServerMissing } from '../lib/calcRulesRepo';
import { isConfigured } from '../lib/supabase';
import { Icon } from './Icon';
import { Modal } from './Modal';
import { FloatTip, TipChip, tipHandlers, type Tip } from './TipChip';

/**
 * დათვლა (the user, 2026-12-05): how every number is reached. ფართობი - one
 * line per part, "0.75 × 3 × 22 = 49.5 მ²"; რაოდენობა - every ჭანჭიკი where
 * one mark on the plan is several parts, "47 × 5 = 235".
 *
 * The first version hid its explanations behind a plain-looking number and a
 * box at the top. The user wanted it read like a marked-up text: big, roomy,
 * every number that explains itself already coloured as a chip, and the
 * explanation floating at the mouse - so the eye never leaves the number.
 *
 * And the general rules are edited here (2026-12-06): click the green one -
 * "0.75 × 3" for a panel, "× 5" for a შტირი up a 300 - type another number,
 * and it counts that way everywhere, on every drawing: the list, the PDF, the
 * Word file, ნაშთი, the ჭანჭიკები menu. Each line says whether it is still the
 * ORIGINAL or was CHANGED, and from what.
 */

export function CalcDialog() {
  const closeDialog = useEditorStore((s) => s.closeDialog);
  const pieces = useEditorStore((s) => s.pieces);
  const materials = useEditorStore((s) => s.materials);
  const on = useKindsOn();
  const [tab, setTab] = useState<'area' | 'amounts'>('area');
  const [tip, setTip] = useState<Tip | null>(null);

  const byId = useMemo(() => new Map(materials.map((m) => [m.id, m])), [materials]);
  // This drawing's typed-in amounts count here too, as in the list and the PDF.
  const overrides = useEditorStore((s) => s.documents.find((d) => d.id === s.activeDocId)?.info?.qtyOverrides);
  const area = useMemo(() => explainArea(pieces, byId, overrides ?? {}), [pieces, byId, overrides]);
  const amounts = useMemo(() => explainAmounts(pieces, byId, on), [pieces, byId, on]);
  const lines = tab === 'area' ? area.lines : amounts.lines;
  const rules = useEditorStore((s) => s.calcRules);
  const saved = useEditorStore((s) => s.calcRulesSaved);
  const resetCalcRules = useEditorStore((s) => s.resetCalcRules);
  const canEdit = useCanEditDrawings();
  const changed = ruleCount(rules);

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
        {canEdit && ' დააჭირე მწვანე წესს და ჩაწერე სხვა - შეიცვლება ყველგან, ყველა ნახაზზე.'}
      </p>
      {changed > 0 && (
        <div className="calc-rules-bar">
          <span>
            შეცვლილი წესი: <b>{changed}</b>
            {isConfigured && (saved === 'local' || calcRulesServerMissing())
              ? ' · ინახება მხოლოდ ამ ბრაუზერში - ადმინმა უნდა გაუშვას მიგრაცია 0017'
              : saved === 'error'
                ? ' · სერვერზე ვერ შეინახა - სცადე თავიდან'
                : ''}
          </span>
          {canEdit && (
            <button className="btn" onClick={resetCalcRules} title="ყველა წესი ისევ პროგრამის ორიგინალზე">
              <Icon name="reset" size={14} /> ყველა ორიგინალზე
            </button>
          )}
        </div>
      )}
      <div className="calc-legend">
        <span className="calc-chip rule">{tab === 'area' ? 'ფორმულა თითოზე' : 'ცალი ერთ ადგილზე'}</span>
        <span className="calc-chip count">{tab === 'area' ? 'რამდენია ნახაზზე' : 'ადგილები ნახაზზე'}</span>
      </div>

      <div className="calc-lines" onScroll={() => setTip(null)}>
        {lines.map((l, i) => (
          <CalcLine key={i} line={l} onTip={setTip} canEdit={canEdit} />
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

      <FloatTip tip={tip} />
    </Modal>
  );
}

const fmt = (v: number) => (Math.round(v * 1000) / 1000).toString();
/** A formula without spaces or the ways of writing "times", to tell the general one typed back. */
const normalize = (t: string) => t.replace(/\s+/g, '').replace(/[×xX*·]/g, '*').replace(/,/g, '.');

function CalcLine({
  line,
  onTip,
  canEdit,
}: {
  line: ExplainLine;
  onTip: (t: Tip | null) => void;
  canEdit: boolean;
}) {
  const setCalcRule = useEditorStore((s) => s.setCalcRule);
  const setAreaOff = useEditorStore((s) => s.setAreaOff);
  const setDrawingInfo = useEditorStore((s) => s.setDrawingInfo);
  const overrides = useEditorStore((s) => s.documents.find((d) => d.id === s.activeDocId)?.info?.qtyOverrides);
  const [draft, setDraft] = useState<string | null>(null);
  // The count and the result are typed over too (the user, 2026-12-12).
  const [countDraft, setCountDraft] = useState<string | null>(null);
  const [resultDraft, setResultDraft] = useState<string | null>(null);
  const saveCount = () => {
    const text = (countDraft ?? '').trim();
    setCountDraft(null);
    if (!line.materialId || !text) return;
    const n = Number(text.replace(',', '.'));
    if (!Number.isFinite(n) || n < 0) return;
    const next = { ...(overrides ?? {}) };
    // The program's own count back is no override at all.
    if (Math.abs(n - (line.counted ?? n)) < 1e-9) delete next[line.materialId];
    else next[line.materialId] = n;
    setDrawingInfo({ qtyOverrides: next });
  };
  const saveResult = () => {
    const text = (resultDraft ?? '').trim();
    setResultDraft(null);
    const r = line.rule;
    if (!text || r?.kind !== 'area' || !line.count) return;
    const total = evalFormula(text);
    if (total === null || total < 0) return;
    // A whole line's area typed in: each piece is that over how many there are,
    // kept as the formula it is, "49.5 / 22".
    const each = total / line.count;
    setCalcRule({ kind: 'area', key: r.materialId, value: Math.abs(each - r.base) < 1e-9 ? null : each, text: `${fmt(total)} / ${line.count}` });
  };
  const rule = line.rule;
  const changed = !!rule && Math.abs(rule.value - rule.base) > 1e-9;
  const save = (r: LineRule) => {
    const text = (draft ?? '').trim();
    setDraft(null);
    if (!text) return;
    if (r.kind === 'area') {
      // The formula itself is edited (the user, 2026-12-06): "0.75 × 3" can
      // become "0.8 × 3", and it is kept as typed.
      const n = evalFormula(text);
      if (n === null || n < 0) return;
      const same = Math.abs(n - r.base) < 1e-9 && normalize(text) === normalize(r.baseText);
      setCalcRule({ kind: 'area', key: r.materialId, value: same ? null : n, text });
      return;
    }
    const n = Number(text.replace(',', '.'));
    if (!Number.isFinite(n) || n < 0) return;
    // The program's own number back is no rule at all.
    setCalcRule({ kind: 'each', key: r.key, value: Math.abs(n - r.base) < 1e-9 ? null : n });
  };
  const reset = (r: LineRule) => setCalcRule({ kind: r.kind, key: r.kind === 'area' ? r.materialId : r.key, value: null });

  return (
    <div className={`calc-line${changed ? ' ruled' : ''}${line.off ? ' off' : ''}`}>
      <div className="calc-name">
        {rule?.kind === 'area' ? (
          // In or out of the area count (the user, 2026-12-06): on by
          // default; off greys the line and leaves it out of every total.
          <label
            className="calc-area-check"
            title={line.off ? 'ფართობში არ ითვლება - ჩართე, რომ დაემატოს' : 'ფართობში ითვლება - გამორთე, რომ არ დაემატოს'}
          >
            <input
              type="checkbox"
              checked={!line.off}
              disabled={!canEdit}
              onChange={(e) => setAreaOff(rule.materialId, !e.target.checked)}
            />
            <span>{line.name}</span>
          </label>
        ) : (
          line.name
        )}
        {rule && (
          <span className={`calc-rule-tag${changed ? ' changed' : ''}`}>
            {changed ? (
              <>
                (ორიგინალი: {rule.kind === 'each' ? `× ${fmt(rule.base)}` : `${rule.baseText} = ${fmt(rule.base)} მ²`} · შეცვლილი)
                {canEdit && (
                  <button
                    className="btn icon calc-rule-undo"
                    onClick={() => reset(rule)}
                    title="დაბრუნება ორიგინალზე"
                    aria-label="დაბრუნება ორიგინალზე"
                  >
                    <Icon name="reset" size={13} />
                  </button>
                )}
              </>
            ) : (
              '(ორიგინალი)'
            )}
          </span>
        )}
      </div>
      <div className="calc-formula">
        {line.factors.map((f, i) => {
          if (f.kind === 'rule' && rule && canEdit) {
            if (draft !== null) {
              return (
                <span key={i} className={`calc-rule-edit${rule.kind === 'area' ? ' formula' : ''}`}>
                  {rule.kind === 'each' && '× '}
                  <input
                    type={rule.kind === 'area' ? 'text' : 'number'}
                    min={0}
                    step={1}
                    value={draft}
                    autoFocus
                    onChange={(e) => setDraft(e.target.value)}
                    onBlur={() => save(rule)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                      if (e.key === 'Escape') setDraft(null);
                    }}
                    aria-label={rule.kind === 'area' ? 'ფორმულა თითოზე, მ' : 'ცალი ერთ ადგილზე'}
                    title={rule.kind === 'area' ? 'მაგ. 0.8 × 3 ან (0.2 + 0.2) × 3' : undefined}
                  />
                  {rule.kind === 'area' && (
                    <span className="calc-rule-live">
                      {(() => {
                        const v = evalFormula(draft);
                        return v === null ? 'ფორმულა არასწორია' : `= ${fmt(v)} მ²`;
                      })()}
                    </span>
                  )}
                </span>
              );
            }
            return (
              <button
                key={i}
                className="calc-chip rule calc-chip-edit"
                {...tipHandlers(`${f.tip}. დააჭირე შესაცვლელად - შეიცვლება ყველგან`, onTip)}
                onClick={() => {
                  onTip(null);
                  setDraft(rule.kind === 'area' ? rule.text : fmt(rule.value));
                }}
              >
                {f.text}
                <Icon name="pencil" size={12} />
              </button>
            );
          }
          if (f.kind === 'count' && line.materialId && canEdit) {
            if (countDraft !== null) {
              return (
                <span key={i} className="calc-rule-edit">
                  ×{' '}
                  <input
                    type="number"
                    min={0}
                    step={1}
                    value={countDraft}
                    autoFocus
                    onChange={(e) => setCountDraft(e.target.value)}
                    onBlur={saveCount}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                      if (e.key === 'Escape') setCountDraft(null);
                    }}
                    aria-label="რამდენია ნახაზზე"
                  />
                </span>
              );
            }
            const typed = line.counted !== undefined && line.count !== line.counted;
            return (
              <button
                key={i}
                className={`calc-chip count calc-chip-edit${typed ? ' typed' : ''}`}
                {...tipHandlers(`${f.tip}. დააჭირე შესაცვლელად - მხოლოდ ამ ნახაზზე${typed ? ` (პროგრამამ დაითვალა ${line.counted})` : ''}`, onTip)}
                onClick={() => {
                  onTip(null);
                  setCountDraft(String(line.count ?? ''));
                }}
              >
                {f.text}
                <Icon name="pencil" size={12} />
              </button>
            );
          }
          return (
            <TipChip key={i} kind={f.kind} tip={f.tip} show={onTip}>
              {f.text}
            </TipChip>
          );
        })}
        <span className="calc-eq">=</span>
        {rule?.kind === 'area' && canEdit && resultDraft !== null ? (
          <span className="calc-rule-edit formula">
            <input
              type="text"
              value={resultDraft}
              autoFocus
              onChange={(e) => setResultDraft(e.target.value)}
              onBlur={saveResult}
              onKeyDown={(e) => {
                if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                if (e.key === 'Escape') setResultDraft(null);
              }}
              aria-label="ჯამი, მ²"
            />
          </span>
        ) : rule?.kind === 'area' && canEdit ? (
          <button
            className="calc-result calc-result-edit"
            title="დააჭირე და ჩაწერე ჯამი - თითოს ფორმულა მისით შეიცვლება"
            onClick={() => setResultDraft(line.result.replace(/s*მ²$/, ''))}
          >
            {line.result} <Icon name="pencil" size={12} />
          </button>
        ) : (
          <span className="calc-result">{line.result}</span>
        )}
      </div>
    </div>
  );
}
