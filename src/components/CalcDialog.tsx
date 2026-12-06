import { useMemo, useState } from 'react';
import { useEditorStore, useKindsOn } from '../store/useEditorStore';
import { useCanEditDrawings } from '../store/useAuthStore';
import { explainAmounts, explainArea, type ExplainLine, type LineRule } from '../lib/explain';
import { ruleCount } from '../lib/calcRules';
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
  const area = useMemo(() => explainArea(pieces, byId), [pieces, byId]);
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
  const [draft, setDraft] = useState<string | null>(null);
  const rule = line.rule;
  const changed = !!rule && Math.abs(rule.value - rule.base) > 1e-9;
  const save = (r: LineRule) => {
    const text = (draft ?? '').trim().replace(',', '.');
    setDraft(null);
    if (!text) return;
    const n = Number(text);
    if (!Number.isFinite(n) || n < 0) return;
    const key = r.kind === 'area' ? r.materialId : r.key;
    // The program's own number back is no rule at all.
    setCalcRule({ kind: r.kind, key, value: Math.abs(n - r.base) < 1e-9 ? null : n });
  };
  const reset = (r: LineRule) => setCalcRule({ kind: r.kind, key: r.kind === 'area' ? r.materialId : r.key, value: null });

  return (
    <div className={`calc-line${changed ? ' ruled' : ''}`}>
      <div className="calc-name">
        {line.name}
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
                <span key={i} className="calc-rule-edit">
                  {rule.kind === 'each' && '× '}
                  <input
                    type="number"
                    min={0}
                    step={rule.kind === 'area' ? 0.01 : 1}
                    value={draft}
                    autoFocus
                    onChange={(e) => setDraft(e.target.value)}
                    onBlur={() => save(rule)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                      if (e.key === 'Escape') setDraft(null);
                    }}
                    aria-label={rule.kind === 'area' ? 'ფართობი თითოზე, მ²' : 'ცალი ერთ ადგილზე'}
                  />
                  {rule.kind === 'area' && ' მ²'}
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
                  setDraft(fmt(rule.value));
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
        <span className="calc-result">{line.result}</span>
      </div>
    </div>
  );
}
