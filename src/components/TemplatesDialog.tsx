import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  deleteTemplate,
  normalize,
  templateContents,
  templatePieces,
  withMaterialHidden,
  instantiate,
  listTemplates,
  missingMaterials,
  sameTemplate,
  saveTemplate,
  templateCounts,
  templatePricesSaved,
  updateTemplate,
  type Template,
} from '../lib/templates';
import { isConfigured } from '../lib/supabase';
import { keepWheelOffNumber } from '../lib/numberField';
import { useCanEditDrawings } from '../store/useAuthStore';
import { useEditorStore } from '../store/useEditorStore';
import { Icon } from './Icon';
import { CATEGORIES } from '../data/categories';
import { pieceBounds, rectsOverlap } from '../lib/geometry';
import { boltKindOf } from '../lib/boltMarks';
import { isMaterialShown } from '../lib/objectVisibility';
import type { Material, Piece, SketchPath } from '../types';
import { Modal } from './Modal';

/** "1 250" style ₾ text, or a dash when there is no price. */
export function fmtPrice(n: number | null | undefined): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return '-';
  return `${n.toLocaleString('en-US', { maximumFractionDigits: 2 }).replace(/,/g, ' ')} ₾`;
}

/** A price typed by hand: blank is "no price", anything else a number >= 0. */
export function parsePrice(text: string): number | null | undefined {
  const t = text.trim().replace(',', '.').replace(/\s/g, '');
  if (!t) return null;
  const n = Number(t);
  return Number.isFinite(n) && n >= 0 ? n : undefined;
}

/**
 * A template drawn small: every piece in its category's colour, the lines it
 * came with, and the pieces it keeps hidden as faint dashed outlines - so the
 * user sees what goes down before it goes down.
 */
export function TemplatePreview({
  pieces,
  sketch,
  byId,
  className,
}: {
  pieces: Piece[];
  sketch: SketchPath[];
  byId: Map<string, Material>;
  className?: string;
}) {
  const rects = pieces
    .map((p) => {
      const m = byId.get(p.materialId);
      return m ? { p, m, r: pieceBounds(p, m) } : null;
    })
    .filter((x): x is { p: Piece; m: Material; r: ReturnType<typeof pieceBounds> } => x !== null);
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const { r } of rects) {
    x0 = Math.min(x0, r.x);
    y0 = Math.min(y0, r.y);
    x1 = Math.max(x1, r.x + r.w);
    y1 = Math.max(y1, r.y + r.h);
  }
  for (const k of sketch)
    for (const pt of k.points) {
      x0 = Math.min(x0, pt.x);
      y0 = Math.min(y0, pt.y);
      x1 = Math.max(x1, pt.x);
      y1 = Math.max(y1, pt.y);
    }
  if (!Number.isFinite(x0)) return <div className={`tpl-preview empty ${className ?? ''}`}>-</div>;
  const pad = Math.max(10, (x1 - x0 + y1 - y0) * 0.04);
  const vb = `${x0 - pad} ${y0 - pad} ${x1 - x0 + pad * 2} ${y1 - y0 + pad * 2}`;
  const stroke = Math.max(0.6, (x1 - x0 + y1 - y0) / 400);
  return (
    <svg className={`tpl-preview ${className ?? ''}`} viewBox={vb} preserveAspectRatio="xMidYMid meet">
      {sketch.map((k) => (
        <polyline
          key={k.id}
          points={[...k.points, ...(k.closed && k.points[0] ? [k.points[0]] : [])].map((pt) => `${pt.x},${pt.y}`).join(' ')}
          fill="none"
          stroke="#4a6fa5"
          strokeWidth={stroke * 1.4}
        />
      ))}
      {rects.map(({ p, m, r }) => (
        <rect
          key={p.id}
          x={r.x}
          y={r.y}
          width={Math.max(r.w, stroke)}
          height={Math.max(r.h, stroke)}
          fill={p.hidden ? 'none' : (m.color ?? CATEGORIES[m.category]?.color ?? '#999')}
          stroke={p.hidden ? '#999' : '#333'}
          strokeWidth={stroke * 0.6}
          strokeDasharray={p.hidden ? `${stroke * 3} ${stroke * 2}` : undefined}
          opacity={p.hidden ? 0.6 : 1}
        />
      ))}
    </svg>
  );
}

/**
 * შაბლონები: keep a finished column (or anything) and drop it into any
 * drawing later, instead of re-running a wizard and re-applying the same
 * corrections every time.
 *
 * Redesigned 2026-12-12 (the user): a list of cards with a picture of each, a
 * detail pane that shows the chosen one big with what is in it, an eye per
 * object for what the template shows when dropped, and რედაქტირება that opens
 * it on a temporary drawing to change like any other. Saving warns about
 * objects the user cannot see on screen - they go in, hidden - and a layout
 * that matches an existing template is said, not refused.
 *
 * Each template has a price of its own - one of that column, delivered (the
 * user, 2026-11-16). The export multiplies it by how many are on the drawing
 * into the კომპლექტის ფასი.
 */
export function TemplatesDialog() {
  const closeDialog = useEditorStore((s) => s.closeDialog);
  const setToast = useEditorStore((s) => s.setToast);
  const openDialog = useEditorStore((s) => s.openDialog);
  const pieces = useEditorStore((s) => s.pieces);
  const sketch = useEditorStore((s) => s.sketch);
  const materials = useEditorStore((s) => s.materials);
  const selectedIds = useEditorStore((s) => s.selectedIds);
  const selectedSketchIds = useEditorStore((s) => s.selectedSketchIds);
  const insertPieces = useEditorStore((s) => s.insertPieces);
  const startTemplateEdit = useEditorStore((s) => s.startTemplateEdit);
  const templateEdit = useEditorStore((s) => s.templateEdit);
  const boltsShown = useEditorStore((s) => s.boltsShown);
  const objectVisibility = useEditorStore((s) => s.objectVisibility);
  const panX = useEditorStore((s) => s.panX);
  const panY = useEditorStore((s) => s.panY);
  const zoom = useEditorStore((s) => s.zoom);
  const stageW = useEditorStore((s) => s.stageW);
  const stageH = useEditorStore((s) => s.stageH);
  const canEdit = useCanEditDrawings();

  const [rows, setRows] = useState<Template[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [name, setName] = useState('');
  const [price, setPrice] = useState('');
  const [query, setQuery] = useState('');
  const [pickedId, setPickedId] = useState<string | null>(null);

  const byId = useMemo(() => new Map(materials.map((m) => [m.id, m])), [materials]);
  // With nothing selected, the whole drawing: a finished job is the template
  // most worth keeping for the next building like it.
  const picked = pieces.filter((p) => selectedIds.includes(p.id));
  const pickedLines = sketch.filter((k) => selectedSketchIds.includes(k.id));
  const wholeDrawing = picked.length === 0 && pickedLines.length === 0;
  const selection = wholeDrawing ? pieces : picked;
  const selectionLines = wholeDrawing ? sketch : pickedLines;
  const onDrawing = useMemo(() => templateCounts(pieces), [pieces]);

  // What the user can see right now: an object hidden by its eye goes into
  // the template hidden, and is named before saving.
  const isShown = useCallback(
    (p: Piece, m: Material) => {
      if (p.hidden) return false;
      const kind = boltKindOf(m);
      return kind ? !!boltsShown[kind] : isMaterialShown(objectVisibility, m);
    },
    [boltsShown, objectVisibility],
  );
  const toSave = useMemo(() => templatePieces(selection, byId, isShown), [selection, byId, isShown]);
  const unseenNames = useMemo(() => {
    const names = new Set<string>();
    for (const p of toSave) if (p.hidden) names.add(byId.get(p.materialId)?.name ?? p.materialId);
    return [...names];
  }, [toSave, byId]);
  // The same layout already saved: said, and saving still allowed.
  // Not the one just saved from this very selection: right after a save the
  // warning named the template it had just made.
  const [savedId, setSavedId] = useState<string | null>(null);
  const existing = useMemo(
    () => sameTemplate(toSave, byId, rows.filter((r) => r.id !== savedId), selectionLines),
    [toSave, byId, rows, selectionLines, savedId],
  );

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      setRows(await listTemplates());
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return q ? rows.filter((t) => t.name.toLowerCase().includes(q)) : rows;
  }, [rows, query]);
  const current = rows.find((t) => t.id === pickedId) ?? shown[0] ?? null;
  const contents = useMemo(() => (current ? templateContents(current.pieces, byId) : []), [current, byId]);

  async function onSave() {
    if (!name.trim() || (!toSave.length && !selectionLines.length)) return;
    const p = parsePrice(price);
    if (p === undefined) {
      setError('ფასი უნდა იყოს რიცხვი (ან ცარიელი).');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const made = await saveTemplate(name, toSave, byId, { sketch: selectionLines, price: p });
      setName('');
      setPrice('');
      setToast(
        unseenNames.length
          ? `შაბლონი "${made.name}" შეინახა - უჩინარი ობიექტები დაფიქსირდა: ${unseenNames.join(', ')}`
          : `შაბლონი "${made.name}" შეინახა`,
      );
      setSavedId(made.id);
      await refresh();
      setPickedId(made.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  async function patchRow(t: Template, patch: Partial<Template>) {
    try {
      await updateTemplate(t.id, patch);
      setRows((r) => r.map((x) => (x.id === t.id ? { ...x, ...patch } : x)));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  function onPrice(t: Template, text: string) {
    const p = parsePrice(text);
    if (p === undefined || p === t.price) return;
    void patchRow(t, { price: p });
  }

  function onRename(t: Template, text: string) {
    const n = text.trim();
    if (!n || n === t.name) return;
    void patchRow(t, { name: n });
  }

  function onEye(t: Template, materialId: string, hide: boolean) {
    void patchRow(t, { pieces: withMaterialHidden(t.pieces, materialId, hide) });
  }

  function onInsert(template: Template) {
    const missing = missingMaterials(template, byId);
    if (missing.length) {
      // Inserting anyway would drop those pieces silently and quietly
      // under-count the order.
      setError(
        `შაბლონი იყენებს ${missing.length} მასალას, რომელიც კატალოგში აღარ არის - ჩასმა შეუძლებელია.`,
      );
      return;
    }
    // In the middle of what is on screen, on the 5 cm squares.
    const cx = (stageW / 2 - panX) / zoom - template.width / 2;
    const cy = (stageH / 2 - panY) / zoom - template.height / 2;
    let atX = Math.round(cx / 5) * 5;
    const atY = Math.round(cy / 5) * 5;
    // ...but never on top of what is already there: a second drop of the same
    // template with the view unmoved landed on (or 15 cm off) the first. Moved
    // right, a template's width and a 30 cm space at a time, until it is clear.
    const boxes = pieces.flatMap((p) => {
      const m = byId.get(p.materialId);
      return m ? [pieceBounds(p, m)] : [];
    });
    const clashes = (dx: number) =>
      template.pieces.some((tp) => {
        const m = byId.get(tp.materialId);
        if (!m) return false;
        const b = pieceBounds({ ...tp, x: tp.x + dx, y: tp.y + atY }, m);
        return boxes.some((o) => rectsOverlap(b, o));
      });
    for (let i = 0; i < 40 && clashes(atX); i++) atX += Math.ceil((template.width + 30) / 5) * 5;
    const made = instantiate(template, atX, atY);
    // A template is put down on purpose, so its panels, fillers and corners
    // are hand-placed here, whatever a fill had marked them when it was saved:
    // still `auto`, a ყველას შევსება with "ხელით დასმულის შენარჩუნება" on
    // replaced them, and a hidden one stayed behind under the new fill.
    // Its ჭანჭიკები keep their mark - that one tells the rules which are theirs.
    const handPlaced = made.pieces.map((p) => {
      const cat = byId.get(p.materialId)?.category;
      if (!p.auto || (cat !== 'panel' && cat !== 'filler' && cat !== 'corner')) return p;
      const { auto: _auto, ...rest } = p;
      return rest;
    });
    insertPieces(handPlaced, made.sketch);
    setToast(`ჩაისვა "${template.name}" - ${template.pieces.length} ელემენტი`);
    closeDialog();
  }

  function onEdit(template: Template) {
    startTemplateEdit(template);
    setToast(`შაბლონის რედაქტირება - "${template.name}". დაასრულე ზედა ზოლში „შენახვა“.`);
    closeDialog();
  }

  function askDelete(template: Template) {
    openDialog({
      kind: 'confirm',
      title: 'შაბლონის წაშლა',
      message: `წავშალო შაბლონი "${template.name}"? უკვე ჩასმული ელემენტები რჩება.`,
      confirmLabel: 'წაშლა',
      danger: true,
      onConfirm: () => {
        void (async () => {
          try {
            await deleteTemplate(template.id);
            await refresh();
          } catch (err) {
            setError(err instanceof Error ? err.message : String(err));
          }
        })();
      },
    });
  }

  const total = rows.reduce((sum, t) => sum + (t.price ?? 0) * (onDrawing.get(t.id) ?? 0), 0);
  const count = (list: Piece[]) => list.reduce((n, p) => n + (p.qty ?? 1), 0);

  return (
    <Modal
      title="შაბლონები"
      wide
      onClose={closeDialog}
      footer={
        <>
          {total > 0 && (
            <span className="tpl-total">
              კომპლექტის ფასი ამ ნახაზზე: <b>{fmtPrice(total)}</b>
            </span>
          )}
          <button className="btn" onClick={closeDialog}>
            დახურვა
          </button>
        </>
      }
    >
      {error && (
        <p className="login-error" role="alert">
          {error}
        </p>
      )}
      {!isConfigured && <p className="field-hint">სერვერის გარეშე შაბლონები ამ ბრაუზერში ინახება.</p>}
      {isConfigured && !loading && !templatePricesSaved() && (
        <p className="field-hint">
          ფასი და ხაზები სერვერზე ჯერ არ ინახება - Supabase-ში გაუშვი migration 0015_template_price.sql.
        </p>
      )}

      {loading ? (
        <p className="field-hint">იტვირთება…</p>
      ) : rows.length === 0 ? (
        <p className="field-hint">
          შაბლონი ჯერ არ არის. მონიშნე აწყობილი კოლონა (ელემენტები და, თუ გინდა, ხაზები) და შეინახე ქვემოთ.
        </p>
      ) : (
        <div className="tpl-browser">
          <div className="tpl-list">
            <input
              className="tpl-search"
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="ძებნა…"
            />
            <div className="tpl-cards">
              {shown.map((t) => (
                <button
                  key={t.id}
                  className={`tpl-card${current?.id === t.id ? ' active' : ''}${existing?.id === t.id ? ' same' : ''}`}
                  onClick={() => setPickedId(t.id)}
                  onDoubleClick={() => canEdit && onInsert(t)}
                  title="ორჯერ დაწკაპება - ჩასმა"
                >
                  <TemplatePreview pieces={t.pieces} sketch={t.sketch} byId={byId} className="small" />
                  <span className="tpl-card-name">{t.name}</span>
                  <span className="tpl-card-meta">
                    {count(t.pieces)} ელ. · {t.width} × {t.height}
                    {onDrawing.get(t.id) ? ` · ნახაზზე ${onDrawing.get(t.id)}` : ''}
                  </span>
                </button>
              ))}
              {shown.length === 0 && <p className="field-hint">ვერაფერი მოიძებნა.</p>}
            </div>
          </div>

          {current && (
            <div className="tpl-detail">
              <TemplatePreview pieces={current.pieces} sketch={current.sketch} byId={byId} className="big" />
              <div className="tpl-detail-head">
                <input
                  key={`n-${current.id}-${current.name}`}
                  className="tpl-name-input"
                  defaultValue={current.name}
                  disabled={!canEdit}
                  onBlur={(e) => onRename(current, e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                  }}
                />
                <span className="tpl-dims">
                  {current.width} × {current.height} სმ · {count(current.pieces)} ელემენტი
                  {current.sketch.length ? ` + ${current.sketch.length} ხაზი` : ''}
                </span>
              </div>
              <label className="tpl-price">
                <span>ერთეულის ფასი (₾)</span>
                <input
                  key={`p-${current.id}-${current.price}`}
                  className="price-input"
                  type="text"
                  inputMode="decimal"
                  defaultValue={current.price ?? ''}
                  placeholder="-"
                  disabled={!canEdit}
                  onWheel={keepWheelOffNumber}
                  onBlur={(e) => onPrice(current, e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                  }}
                />
              </label>
              <h5 className="tpl-sub">შემადგენლობა - თვალი: ჩანს თუ არა ჩასმისას</h5>
              <ul className="tpl-contents">
                {contents.map((c) => {
                  const allHidden = c.hidden === c.count;
                  return (
                    <li key={c.materialId} className={allHidden ? 'off' : undefined}>
                      <button
                        className="icon-btn tpl-eye"
                        disabled={!canEdit}
                        onClick={() => onEye(current, c.materialId, !allHidden)}
                        title={allHidden ? 'გამოჩენა' : 'დამალვა'}
                        aria-label={allHidden ? 'გამოჩენა' : 'დამალვა'}
                      >
                        <Icon name={allHidden ? 'eye-off' : 'eye'} />
                      </button>
                      <span className="tpl-c-name">{c.name}</span>
                      <span className="tpl-c-count">
                        {c.count}
                        {c.hidden > 0 && c.hidden < c.count ? ` (${c.hidden} უჩინარი)` : ''}
                      </span>
                    </li>
                  );
                })}
              </ul>
              <div className="tpl-actions">
                <button className="btn primary" disabled={busy || !canEdit} onClick={() => onInsert(current)}>
                  ჩასმა
                </button>
                <button
                  className="btn"
                  disabled={busy || !canEdit || !!templateEdit}
                  onClick={() => onEdit(current)}
                  title="შაბლონი გაიხსნება ცალკე ნახაზზე - შეცვალე და შეინახე"
                >
                  <Icon name="pencil" /> რედაქტირება
                </button>
                <button
                  className="btn danger"
                  disabled={busy || !canEdit}
                  onClick={() => askDelete(current)}
                  aria-label="წაშლა"
                >
                  <Icon name="trash" />
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      <h4 className="section-title">
        {wholeDrawing ? 'მთლიანი ნახაზის შენახვა შაბლონად' : 'მონიშნულის შენახვა შაბლონად'}
      </h4>
      {toSave.length === 0 && selectionLines.length === 0 ? (
        <p className="field-hint">ნახაზზე ელემენტი ჯერ არ არის.</p>
      ) : (
        <div className="tpl-create">
          <TemplatePreview pieces={toSave} sketch={selectionLines} byId={byId} className="small" />
          <div className="tpl-create-form">
            {unseenNames.length > 0 && (
              <p className="tpl-warn" role="status">
                უჩინარი ობიექტები დაფიქსირდა - {unseenNames.join(', ')}. შაბლონში შევა დამალული.
              </p>
            )}
            {existing && (
              <p className="field-hint" role="status">
                მსგავსი შაბლონი უკვე არსებობს - „{existing.name}“. შეგიძლია მაინც შეინახო.
              </p>
            )}
            <div className="user-add">
              <label className="field">
                <span>დასახელება</span>
                <input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="მაგ. კოლონა 60×60"
                />
              </label>
              <label className="field">
                <span>ერთეულის ფასი (₾)</span>
                <input
                  type="text"
                  inputMode="decimal"
                  value={price}
                  onChange={(e) => setPrice(e.target.value)}
                  placeholder="არასავალდებულო"
                  style={{ width: 120 }}
                />
              </label>
              <button
                className="btn primary"
                disabled={busy || !name.trim() || !canEdit}
                onClick={() => void onSave()}
              >
                {busy ? '…' : `შენახვა (${count(toSave)}${selectionLines.length ? ` + ${selectionLines.length} ხაზი` : ''})`}
              </button>
            </div>
          </div>
        </div>
      )}
    </Modal>
  );
}

/**
 * The strip shown while a template is open for editing: what is being edited,
 * and the two ways out. Saving takes the temporary drawing as it stands
 * (minus the bolts worked out on it) back into the template.
 */
export function TemplateEditBar() {
  const edit = useEditorStore((s) => s.templateEdit);
  const pieces = useEditorStore((s) => s.pieces);
  const sketch = useEditorStore((s) => s.sketch);
  const materials = useEditorStore((s) => s.materials);
  const endTemplateEdit = useEditorStore((s) => s.endTemplateEdit);
  const setToast = useEditorStore((s) => s.setToast);
  const [busy, setBusy] = useState(false);
  if (!edit) return null;

  async function onSave() {
    if (!edit) return;
    setBusy(true);
    try {
      const byId = new Map(materials.map((m) => [m.id, m]));
      const n = normalize(templatePieces(pieces, byId), byId, sketch);
      await updateTemplate(edit.templateId, n);
      setToast(`შაბლონი "${edit.name}" განახლდა`);
      endTemplateEdit();
    } catch (err) {
      setToast(`შენახვა ვერ მოხერხდა: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="tpl-edit-bar" role="status">
      <span>
        შაბლონის რედაქტირება: <b>{edit.name}</b> - შეცვალე როგორც ჩვეულებრივი ნახაზი
      </span>
      <button className="btn small primary" disabled={busy} onClick={() => void onSave()}>
        შენახვა
      </button>
      <button className="btn small" disabled={busy} onClick={endTemplateEdit}>
        გაუქმება
      </button>
    </div>
  );
}
