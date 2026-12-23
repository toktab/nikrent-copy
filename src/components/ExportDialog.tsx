import { useEffect, useMemo, useState } from 'react';
import type { DrawingDoc, LayoutFile } from '../types';
import { useEditorStore, useKindsOn } from '../store/useEditorStore';
import { logActivity } from '../lib/activityLog';
import { buildBom } from '../lib/bom';
import { boltTotals } from '../lib/boltMarks';
import { normalizeKindsOn } from '../lib/boltKinds';
import { boltInfoCounts } from '../lib/boltInfo';
import { buildLayoutFile, exportLayoutFile, layoutFileHasContent } from '../lib/catalogFile';
import type { PdfVisibility } from '../lib/dimensions';
import { PDF_SCALES, SHEET_SIZES, type JsonExportOptions } from '../lib/exportOptions';
import { segments } from '../lib/sketch';
import { columnTypeName, listTemplates, templateCounts, type Template } from '../lib/templates';
import { fmtGel, priceSummary, type PriceSummary } from '../lib/prices';
import type { DrawingPrices } from '../types';

/**
 * The templates the open drawing has drops of, with how many, for the
 * კომპლექტის ფასი - names and prices read from the template list once.
 */
function useTemplatePrices(pieces: DrawingDoc['pieces']): Array<{ id: string; name: string; price: number | null; count: number }> {
  const [list, setList] = useState<Template[]>([]);
  useEffect(() => {
    let live = true;
    listTemplates()
      .then((rows) => live && setList(rows))
      .catch(() => {
        // No list: the drops still count, by id, without a name or price.
      });
    return () => {
      live = false;
    };
  }, []);
  return useMemo(() => {
    const counts = templateCounts(pieces);
    return [...counts].map(([id, count]) => {
      const t = list.find((x) => x.id === id);
      // A column from the კოლონა button is named by its size; its price is set here.
      return { id, name: t?.name ?? columnTypeName(id) ?? 'შაბლონი', price: t?.price ?? null, count };
    });
  }, [list, pieces]);
}

/** The prices the PDF prints, for the open drawing. */
function usePriceSummary(doc: DrawingDoc | null, areaM2: number): PriceSummary | null {
  const tpl = useTemplatePrices(doc?.pieces ?? []);
  return useMemo(() => (doc ? priceSummary(doc.info?.prices, areaM2, tpl) : null), [doc, areaM2, tpl]);
}
import { isChunkLoadError } from '../lib/appVersion';
import { Icon } from './Icon';
import { Modal } from './Modal';
import { PdfValuesTable } from './PdfValuesTable';

type Tab = 'pdf' | 'json';

/** What the ჭანჭიკები menu's eyes show now, as the PDF's switches. */
export function boltEyesForPdf(s: {
  showBolts: boolean;
  boltsShown: Partial<Record<string, boolean>> | { [k in keyof PdfVisibility]?: boolean };
  walersShown: boolean;
  cornerConnectorsShown: boolean;
  halfHeadShown: boolean;
  fullHeadShown: boolean;
  innerConnectorsShown: boolean;
  smallNutsShown: boolean;
}): Partial<PdfVisibility> {
  const on = (v: boolean) => s.showBolts && v;
  const b = s.boltsShown;
  // The three connector kinds are one row and one checkbox here, so one
  // switch: copied separately, a T-joint eye on and an inside-corner eye off
  // printed "კონექტორი 25 სმ = 20" while the window counted 85.
  const connectors = on(!!b.connectors || s.cornerConnectorsShown || s.innerConnectorsShown);
  return {
    connectors,
    cornerConnectors: connectors,
    innerConnectors: connectors,
    rods: on(!!b.rods),
    nuts: on(!!b.nuts),
    latches: on(!!b.latches),
    holders: on(!!b.holders),
    crocodiles: on(!!b.crocodiles),
    frogs: on(!!b.frogs),
    props: on(!!b.props),
    walers: on(s.walersShown),
    halfHead: on(s.halfHeadShown),
    fullHead: on(s.fullHeadShown),
    smallNuts: on(s.smallNutsShown),
  };
}

/** About 90 dpi: enough to judge the sheet and read its key, quick enough to redraw on every tick. */
const PREVIEW_PX_PER_MM = 3.5;
const PREVIEW_DELAY_MS = 150;
const JSON_PREVIEW_LINES = 80;

interface Counts {
  pieces: number;
  lines: number;
  measures: number;
}

/**
 * Everything the drawing goes out as, in one window: the PDF sheet and the JSON
 * file, each with a switch for every part of the drawing and a preview of what
 * those switches produce.
 *
 * Both used to be a single menu click that printed whatever the display
 * settings happened to be. What goes on paper for the site and what goes in a
 * file for the next program are different questions, and the answer to each
 * belongs next to the button that acts on it. The choices are remembered.
 */
export function ExportDialog({ tab: initialTab }: { tab: Tab }) {
  const [tab, setTab] = useState<Tab>(initialTab);
  const [busy, setBusy] = useState(false);

  // Real quantities of every ჭანჭიკი in the list, not marks - quantities.ts.
  const bomKinds = useKindsOn();
  const closeDialog = useEditorStore((s) => s.closeDialog);
  const setToast = useEditorStore((s) => s.setToast);
  const materials = useEditorStore((s) => s.materials);
  const pieces = useEditorStore((s) => s.pieces);
  const sketch = useEditorStore((s) => s.sketch);
  const measures = useEditorStore((s) => s.measures);
  const documents = useEditorStore((s) => s.documents);
  const activeDocId = useEditorStore((s) => s.activeDocId);
  const vis = useEditorStore((s) => s.pdfVisibility);
  const sheet = useEditorStore((s) => s.pdfSheet);
  const pdfScale = useEditorStore((s) => s.pdfScale);
  const json = useEditorStore((s) => s.jsonExport);
  const resetPdfVisibility = useEditorStore((s) => s.resetPdfVisibility);
  const resetJsonExport = useEditorStore((s) => s.resetJsonExport);

  // The ჭანჭიკები eyes on screen are the PDF's to start from (the user,
  // 2026-12-12): copied in each time the window opens, still changeable here.
  useEffect(() => {
    const s = useEditorStore.getState();
    s.setPdfVisibility(boltEyesForPdf(s));
  }, []);

  const activeDoc = documents.find((d) => d.id === activeDocId);
  // The live mirrors, not the stored copy, so the export holds exactly what is
  // on screen this instant.
  const doc = useMemo<DrawingDoc | null>(
    () => (activeDoc ? { ...activeDoc, pieces, sketch, measures } : null),
    [activeDoc, pieces, sketch, measures],
  );
  const counts: Counts = { pieces: pieces.length, lines: sketch.length, measures: measures.length };

  const file = useMemo(
    () => (doc ? buildLayoutFile(doc, materials, json) : null),
    [doc, materials, json],
  );

  const bomOn = vis.bomPage && pieces.length > 0;
  // With the drawing itself, so an amount typed in მონაცემების რედაქტირება
  // counts here as it does in the list above the price: without it the price
  // charged 27.90 m² while the list said 32.40.
  const areaM2 = useMemo(
    () => buildBom(materials, pieces, doc ? [doc] : [], doc?.id ?? '', bomKinds).totalAreaM2,
    [materials, pieces, bomKinds, doc],
  );
  const prices = usePriceSummary(doc, areaM2);
  const pricesOn = !!doc?.info?.prices?.show && !!prices && prices.total > 0;
  const pdfHasContent =
    (vis.pieces && pieces.length > 0) ||
    ((vis.sketchLines || vis.line) && sketch.length > 0) ||
    ((vis.measureLines || vis.measure) && measures.length > 0) ||
    bomOn ||
    pricesOn;
  const jsonHasContent = !!file && layoutFileHasContent(file);

  const onPdf = async () => {
    if (!doc) return;
    setBusy(true);
    try {
      const { exportDrawingToPdf } = await import('../lib/drawingPdf');
      const result = await exportDrawingToPdf({
        doc,
        materials,
        sheet,
        scale: pdfScale,
        visibility: vis,
        scales: useEditorStore.getState().materialScale,
        sizes: useEditorStore.getState().pdfSizes,
        bom: bomOn ? buildBom(materials, pieces, documents, activeDocId, bomKinds) : null,
        prices: pricesOn ? prices : null,
      });
      if (!result) {
        setToast('PDF-ზე არაფერი დარჩა - ჩართე ერთი ნაწილი მაინც.');
        return;
      }
      if (result.sheet?.rescaled) {
        setToast(`ნახაზი არ ეტეოდა 1:${pdfScale}-ში - დაიბეჭდა 1:${result.sheet.scale} მასშტაბით.`);
      }
      logExport('export_pdf', 'PDF ექსპორტი', result.sheet?.scale);
      closeDialog();
    } catch (e) {
      // An old tab after a deploy: the PDF code is no longer on the server.
      // Say what fixes it; the update banner is already showing its button.
      setToast(
        isChunkLoadError(e)
          ? 'PDF ვერ შეიქმნა - საიტის ახალი ვერსია გამოვიდა. დააჭირე „განახლება“ ზემოთ და სცადე თავიდან.'
          : `PDF ვერ შეიქმნა: ${(e as Error).message}`,
      );
    } finally {
      setBusy(false);
    }
  };

  /** The same pages as the PDF, as a Word file whose text can all be changed (2026-11-17). */
  const onDocx = async () => {
    if (!doc) return;
    setBusy(true);
    try {
      const { exportDrawingToDocx } = await import('../lib/docxExport');
      const result = await exportDrawingToDocx({
        doc,
        materials,
        sheet,
        scale: pdfScale,
        visibility: vis,
        scales: useEditorStore.getState().materialScale,
        sizes: useEditorStore.getState().pdfSizes,
        bom: bomOn ? buildBom(materials, pieces, documents, activeDocId, bomKinds) : null,
        prices: pricesOn ? prices : null,
      });
      if (!result) {
        setToast('ფაილში არაფერი დარჩა - ჩართე ერთი ნაწილი მაინც.');
        return;
      }
      logExport('export_docx', 'Word ექსპორტი');
      closeDialog();
    } catch (e) {
      setToast(`Word ფაილი ვერ შეიქმნა: ${(e as Error).message}`);
    } finally {
      setBusy(false);
    }
  };

  /**
   * Every print goes in the log with the settings it was made with - which
   * sheet, which scale, which parts were switched on (the user, 2026-12-08).
   */
  const logExport = (action: string, label: string, printedScale?: number) => {
    const lines = [
      `ფურცელი ${sheet}, მასშტაბი ${pdfScale ? `1:${pdfScale}` : 'ავტომატური'}${
        printedScale && printedScale !== pdfScale ? ` (დაიბეჭდა 1:${printedScale})` : ''
      }`,
      `${counts.pieces} ელემენტი, ${counts.lines} ხაზი, ${counts.measures} გაზომვა`,
    ];
    if (bomOn) lines.push('მასალების უწყისით');
    if (pricesOn) lines.push('ფასით');
    logActivity({
      action,
      label,
      lines,
      settings: {
        sheet,
        scale: pdfScale || 'auto',
        visibility: vis,
        sizes: useEditorStore.getState().pdfSizes,
      },
    });
  };

  // The "Name = value" table of what the PDF prints, open above the switches (the user, 2026-12-05).
  const [valuesOpen, setValuesOpen] = useState(false);
  const [objectsOpen, setObjectsOpen] = useState(false);

  const onJson = () => {
    if (!doc) return;
    exportLayoutFile(doc, materials, json);
    logActivity({
      action: 'export_json',
      label: 'JSON ექსპორტი',
      lines: [`${counts.pieces} ელემენტი, ${counts.lines} ხაზი, ${counts.measures} გაზომვა`],
      settings: { options: json },
    });
    closeDialog();
  };

  return (
    <Modal
      title="ექსპორტი"
      wide
      onClose={closeDialog}
      footer={
        <>
          <button className="btn" onClick={tab === 'pdf' ? resetPdfVisibility : resetJsonExport}>
            ნაგულისხმევი
          </button>
          {/* Every object's amount and whether it is on the sheet, in one window
              of its own (the user, 2026-12-12). */}
          {tab === 'pdf' && (
            <button
              className="btn"
              disabled={!doc}
              title="თითო ობიექტის რაოდენობა (ორიგინალი გვერდით) და ჩანს თუ არა PDF-ზე"
              onClick={() => setObjectsOpen(true)}
            >
              <Icon name="sliders" size={14} /> ობიექტები - რაოდენობა და ხილვადობა
            </button>
          )}
          <span className="flex-spacer" />
          <button className="btn" onClick={closeDialog}>
            გაუქმება
          </button>
          {tab === 'pdf' && (
            <button
              className="btn"
              disabled={!pdfHasContent || busy}
              title="იგივე, რაც PDF-ში - Word ფაილად, სადაც ყველა ტექსტი ხელით იცვლება; შემდეგ Word-იდან PDF-ად შეინახება"
              onClick={() => void onDocx()}
            >
              <Icon name="download" size={15} /> Word (.docx)
            </button>
          )}
          {tab === 'pdf' ? (
            <button
              className="btn primary"
              disabled={!pdfHasContent || busy}
              title={pdfHasContent ? undefined : 'PDF-ზე არაფერი დარჩა - ჩართე ერთი ნაწილი მაინც'}
              onClick={() => void onPdf()}
            >
              <Icon name="print" size={15} /> {busy ? 'იქმნება…' : 'PDF-ის ჩამოტვირთვა'}
            </button>
          ) : (
            <button
              className="btn primary"
              disabled={!jsonHasContent}
              title={jsonHasContent ? undefined : 'ფაილში არაფერი დარჩა - ჩართე ერთი ნაწილი მაინც'}
              onClick={onJson}
            >
              <Icon name="download" size={15} /> JSON-ის ჩამოტვირთვა
            </button>
          )}
        </>
      }
    >
      <div className="vis-top">
        <p className="hint-note" style={{ margin: 0 }}>
          {tab === 'pdf'
            ? 'აირჩიე, რა დაიბეჭდოს. მარჯვნივ - ფურცელი ასე გამოვა.'
            : 'აირჩიე, რა ჩაიწეროს ფაილში. ფაილი „ნახაზის იმპორტით“ ისევ იხსნება.'}
        </p>
        {tab === 'pdf' && (
          <button
            className={`btn${valuesOpen ? ' primary' : ''}`}
            aria-pressed={valuesOpen}
            onClick={() => setValuesOpen(!valuesOpen)}
            title="ყველა რაოდენობა, რაც PDF-ში ჩაიწერება - აქვე შეცვალე (ობიექტი, დასახელება და რევიზია - ⋯ > შტამპი…)"
          >
            <Icon name="pencil" size={14} /> მონაცემების რედაქტირება
          </button>
        )}
        <div className="seg" role="group" aria-label="ფორმატი">
          <button className={tab === 'pdf' ? 'on' : undefined} aria-pressed={tab === 'pdf'} onClick={() => setTab('pdf')}>
            <Icon name="print" size={14} /> PDF
          </button>
          <button className={tab === 'json' ? 'on' : undefined} aria-pressed={tab === 'json'} onClick={() => setTab('json')}>
            <Icon name="download" size={14} /> JSON
          </button>
        </div>
      </div>

      {doc && tab === 'pdf' && valuesOpen && <PdfValuesTable />}
      {doc && objectsOpen && (
        <Modal
          title="ობიექტები - რაოდენობა და ხილვადობა PDF-ში"
          wide
          onClose={() => setObjectsOpen(false)}
          footer={
            <button className="btn primary" onClick={() => setObjectsOpen(false)}>
              მზადაა
            </button>
          }
        >
          <p className="hint-note" style={{ marginTop: 0 }}>
            რაოდენობა ხელით შეცვალე - გვერდით ჩანს, რამდენი დაითვალა პროგრამამ. თვალი - ჩანს თუ არა ეს ობიექტი PDF-ის ნახაზზე (სიაში მაინც ითვლება).
          </p>
          <PdfValuesTable />
        </Modal>
      )}
      {doc && (tab === 'pdf' ? <PdfPanel doc={doc} counts={counts} /> : <JsonPanel file={file} counts={counts} />)}
    </Modal>
  );
}

interface CheckProps {
  label: string;
  checked: boolean;
  onChange: (on: boolean) => void;
  note?: string;
  count?: number;
  /** why it cannot be switched on here, which is also shown as its tooltip */
  disabledWhy?: string;
}

/** One switch. A disabled one reads as off, because off is what it will do. */
function Check({ label, checked, onChange, note, count, disabledWhy }: CheckProps) {
  const disabled = Boolean(disabledWhy);
  return (
    <label className={`vis-check${disabled ? ' disabled' : ''}`} title={disabledWhy}>
      <input
        type="checkbox"
        checked={checked && !disabled}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
      />
      <span>
        {label}
        {count !== undefined && <span className="export-count">{count}</span>}
        {note && <small className="export-note">{note}</small>}
      </span>
    </label>
  );
}

/** Whether the advanced switches are open - remembered on this machine. */
const ADVANCED_KEY = 'kubi.pdfAdvanced';

function loadAdvanced(): boolean {
  try {
    return localStorage.getItem(ADVANCED_KEY) === '1';
  } catch {
    return false;
  }
}

function saveAdvanced(open: boolean) {
  try {
    localStorage.setItem(ADVANCED_KEY, open ? '1' : '0');
  } catch {
    // Not remembered this time - it still stays open until the window closes.
  }
}

/**
 * The PDF side: the few things nearly every print needs up front - sheet,
 * scale, key, title block, parts list - and everything else behind
 * გაფართოებული პარამეტრები: what is drawn, which ჭანჭიკები are printed and
 * which left off, and which lengths are written on.
 */
function PdfPanel({ doc, counts }: { doc: DrawingDoc; counts: Counts }) {
  const materials = useEditorStore((s) => s.materials);
  const vis = useEditorStore((s) => s.pdfVisibility);
  const sheet = useEditorStore((s) => s.pdfSheet);
  const setPdfVisibility = useEditorStore((s) => s.setPdfVisibility);
  const setPdfSheet = useEditorStore((s) => s.setPdfSheet);
  const pdfScale = useEditorStore((s) => s.pdfScale);
  const setPdfScale = useEditorStore((s) => s.setPdfScale);
  const set = (key: keyof PdfVisibility) => (on: boolean) => setPdfVisibility({ [key]: on });
  const [advanced, setAdvanced] = useState(loadAdvanced);

  const byId = useMemo(() => new Map(materials.map((m) => [m.id, m])), [materials]);
  const bolts = useMemo(() => boltTotals(doc.pieces, byId, normalizeKindsOn(doc.info?.bolts)), [doc.pieces, byId, doc.info?.bolts]);

  const pdfSizes = useEditorStore((s) => s.pdfSizes);
  const setPdfSizes = useEditorStore((s) => s.setPdfSizes);
  const [preview, setPreview] = useState<
    { url: string; scale: number; rescaled: boolean; portrait: boolean } | 'empty' | null
  >(null);

  // Drawn after a short pause, so clicking through several switches redraws once.
  useEffect(() => {
    let live = true;
    const timer = setTimeout(() => {
      void import('../lib/drawingPdf')
        .then(({ renderDrawingSheet }) =>
          renderDrawingSheet({
            doc,
            materials,
            sheet,
            scale: pdfScale,
            visibility: vis,
            pxPerMm: PREVIEW_PX_PER_MM,
            scales: useEditorStore.getState().materialScale,
            sizes: pdfSizes,
          }),
        )
        .then((r) => {
          if (live) setPreview(
              r
                ? { url: r.dataUrl, scale: r.scale, rescaled: r.rescaled, portrait: r.paper.h > r.paper.w }
                : 'empty',
            );
        });
    }, PREVIEW_DELAY_MS);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [doc, materials, sheet, pdfScale, vis, pdfSizes]);

  const noPieces = counts.pieces === 0 ? 'ნახაზზე ელემენტები არ არის' : undefined;
  const piecesOff = noPieces ?? (vis.pieces ? undefined : 'ჯერ ჩართე ყალიბის ელემენტები');
  const boltWhy = (n: number) => piecesOff ?? (n ? undefined : 'ამ ნახაზზე არ არის');
  // The worked-out kinds too - ვოლერები and the 25 სმ corner connectors.
  const worked = useMemo(
    () => boltInfoCounts(doc.pieces, byId, normalizeKindsOn(doc.info?.bolts), doc.sketch ?? []),
    [doc.pieces, byId, doc.info?.bolts, doc.sketch],
  );
  // The კონექტორი 25 სმ, every one - placed at T-joints and worked out at corners.
  const allConnectors = bolts.connectors + (worked.cornerConnectors ?? 0) + (worked.innerConnectors ?? 0);
  const bomOn = vis.bomPage && counts.pieces > 0;

  return (
    <div className="export-grid">
      <div>
        <h4 className="vis-section">ფურცელი</h4>
        <div className="export-sheet-row">
          <div className="seg" role="group" aria-label="ფურცლის ზომა">
            {SHEET_SIZES.map((s) => (
              <button key={s} className={s === sheet ? 'on' : undefined} aria-pressed={s === sheet} onClick={() => setPdfSheet(s)}>
                {s}
              </button>
            ))}
          </div>
          {/* The drawing's page turned on end, so a tall layout prints bigger (the user, 2026-12-23). */}
          <label className="export-scale">
            <span>პირველი გვერდი</span>
            <select
              value={pdfSizes.orientation}
              onChange={(e) => setPdfSizes({ orientation: e.target.value as typeof pdfSizes.orientation })}
              title="ნახაზის გვერდი - გვერდულად (ჰორიზონტალური) თუ ფეხზე (ვერტიკალური). ავტომატური ირჩევს, რომლითაც ნახაზი უფრო დიდი გამოდის. დანარჩენი გვერდები არ იცვლება."
            >
              <option value="landscape">ჰორიზონტალური</option>
              <option value="portrait">ვერტიკალური</option>
              <option value="auto">ავტომატური - რომლითაც დიდია</option>
            </select>
          </label>
          <label className="export-scale">
            <span>მასშტაბი</span>
            <select value={pdfScale} onChange={(e) => setPdfScale(Number(e.target.value))}>
              {PDF_SCALES.map((s) => (
                <option key={s} value={s}>
                  {s === 0 ? 'ავტომატური' : `1:${s}`}
                </option>
              ))}
            </select>
          </label>
        </div>
        <div className="vis-extra" style={{ marginTop: 12 }}>
          {/* Where and how the panels' sizes are written (the user, 2026-12-05). */}
          <div className="export-sizes">
            <label>
              <span>ზომები ნახაზზე</span>
              <select
                value={pdfSizes.sizeMode}
                onChange={(e) => setPdfSizes({ sizeMode: e.target.value as typeof pdfSizes.sizeMode })}
              >
                <option value="mixed">შერეული - შიგნით, თუ ეტევა, თორემ გვერდით</option>
                <option value="inside">პანელზე - ყოველთვის შიგნით</option>
                <option value="beside">პანელის გვერდით - ხაზით</option>
                <option value="labels">ასოებით - A, B … შიგნით, ზომები ცალკე გვერდზე</option>
                <option value="runs">მონაკვეთებით - a, b … მთელ მონაკვეთზე, „4 x a = 2.1 = 30 x 1 + 90 x 1“</option>
              </select>
            </label>
            {/* Waler sizes: in the key only, or on the plan too (the user, 2026-12-12). */}
            <label>
              <span>ვოლერის ზომა</span>
              <select
                value={pdfSizes.walerSizes}
                onChange={(e) => setPdfSizes({ walerSizes: e.target.value as typeof pdfSizes.walerSizes })}
              >
                <option value="legend">მხოლოდ პირობით აღნიშვნებში</option>
                <option value="plan">ნახაზზეც, თითო ვოლერთან</option>
              </select>
            </label>
            <label>
              <span>ზომის ფორმა</span>
              <select
                value={pdfSizes.sizeFormat}
                onChange={(e) => setPdfSizes({ sizeFormat: e.target.value as typeof pdfSizes.sizeFormat })}
              >
                <option value="hw">300 × 75 (სიმაღლე × სიგანე)</option>
                <option value="w">75 (მხოლოდ სიგანე)</option>
              </select>
            </label>
            {/* Each information page on its own, or packed for fewer sheets (the user, 2026-12-05). */}
            <label>
              <span>გვერდები</span>
              <select
                value={pdfSizes.infoPages}
                onChange={(e) => setPdfSizes({ infoPages: e.target.value as typeof pdfSizes.infoPages })}
                title="აღნიშვნები, ზომების ასოები და მასალების უწყისი - თითო ცალკე გვერდზე, თუ ერთმანეთის მიყოლებით, რაც შეიძლება ნაკლებ ფურცელზე"
              >
                <option value="separate">ყოველი ინფორმაცია - ცალკე გვერდზე</option>
                <option value="compact">კომპაქტურად - რაც შეიძლება ნაკლები ფურცელი</option>
              </select>
            </label>
          </div>
          <Check
            label="პირობითი აღნიშვნები"
            note="ცალკე გვერდზე: ყველა ელემენტი და ჭანჭიკი, რაოდენობით"
            checked={vis.legend}
            onChange={set('legend')}
          />
          <Check
            label="შტამპი"
            note="ობიექტი, ნახაზი, მასშტაბი, რევიზია, თარიღი"
            checked={vis.titleBlock}
            onChange={set('titleBlock')}
          />
          <Check
            label="მასალების უწყისი"
            note="ცალკე ფურცლებზე, ნახაზის შემდეგ"
            checked={vis.bomPage}
            onChange={set('bomPage')}
            disabledWhy={noPieces}
          />
        </div>

        <PricesSection doc={doc} />

        <button
          type="button"
          className={`btn export-advanced${advanced ? ' on' : ''}`}
          aria-expanded={advanced}
          onClick={() => {
            setAdvanced(!advanced);
            saveAdvanced(!advanced);
          }}
        >
          <Icon name="sliders" size={14} />
          <span>გაფართოებული პარამეტრები</span>
          <Icon name="chevron-down" size={14} />
        </button>

        {advanced && (
          <div className="export-advanced-body">
            <h4 className="vis-section">ნახაზზე</h4>
            <div className="vis-extra">
              <Check
                label="ყალიბის ელემენტები"
                note="პანელები, ჩაკერება, კუთხეები"
                count={counts.pieces}
                checked={vis.pieces}
                onChange={set('pieces')}
                disabledWhy={noPieces}
              />
              <Check
                label="ხაზვის ხაზები"
                count={counts.lines}
                checked={vis.sketchLines}
                onChange={set('sketchLines')}
                disabledWhy={counts.lines ? undefined : 'ნახაზზე ხაზები არ არის'}
              />
              <Check
                label="გაზომვის ხაზები"
                count={counts.measures}
                checked={vis.measureLines}
                onChange={set('measureLines')}
                disabledWhy={counts.measures ? undefined : 'ნახაზზე ზომის ხაზები არ არის'}
              />
            </div>

            <h4 className="vis-section">ჭანჭიკები</h4>
            <div className="vis-extra">
              <Check
                label="კონექტორები (25 სმ)"
                note="T-შეერთება, გარე და შიდა კუთხე - ერთი ნაწილი"
                count={allConnectors}
                checked={vis.connectors}
                onChange={(v) => setPdfVisibility({ connectors: v, cornerConnectors: v, innerConnectors: v })}
                disabledWhy={boltWhy(allConnectors)}
              />
              <Check
                label="ბარაშკა პატარა (გილზა + გაიკა)"
                note="შიდა კუთხის კონექტორზე"
                count={worked.smallNut ?? 0}
                checked={vis.smallNuts}
                onChange={set('smallNuts')}
                disabledWhy={boltWhy(worked.smallNut ?? 0)}
              />
              <Check
                label="შტირები"
                note="ერთი ნიშანი - 5 ც. 300-ზე, 2 ც. 150 / 90-ზე"
                count={bolts.rods}
                checked={vis.rods}
                onChange={set('rods')}
                disabledWhy={boltWhy(bolts.rods)}
              />
              <Check
                label="ქანჩი + დისკო"
                count={bolts.nuts}
                checked={vis.nuts}
                onChange={set('nuts')}
                disabledWhy={boltWhy(bolts.nuts)}
              />
              <Check
                label="პანელის ბეტონზე სამაგრი"
                note="ხელით დასმული, ცალმხრივ პანელზე"
                count={bolts.holders}
                checked={vis.holders}
                onChange={set('holders')}
                disabledWhy={boltWhy(bolts.holders)}
              />
              <Check
                label="ნიანგი"
                note="პანელი - ჩაკერება - პანელი; 300-ზე 4, 150 / 90-ზე 2"
                count={bolts.crocodiles}
                checked={vis.crocodiles}
                onChange={set('crocodiles')}
                disabledWhy={boltWhy(bolts.crocodiles)}
              />
              <Check
                label="ბაყაყი"
                note="პანელი - პანელი; 300-ზე 4, 150 / 90-ზე 2"
                count={bolts.frogs}
                checked={vis.frogs}
                onChange={set('frogs')}
                disabledWhy={boltWhy(bolts.frogs)}
              />
              <Check
                label="დგარი და თავი"
                note="პატარა - 150 / 90-ზე, დიდი - 300-ზე"
                count={bolts.props}
                checked={vis.props}
                onChange={set('props')}
                disabledWhy={boltWhy(bolts.props)}
              />
              <Check
                label="ვოლერები"
                note="ცალმხრივ პანელზე; შტირებით და ჩასაკეტებით"
                count={worked.walers ?? 0}
                checked={vis.walers}
                onChange={set('walers')}
                disabledWhy={boltWhy(worked.walers ?? 0)}
              />
              <Check
                label="კონექტორი 40 სმ ნახევარი თავით"
                note="გარე კუთხე ჩ10-ით"
                count={worked.halfHead ?? 0}
                checked={vis.halfHead}
                onChange={set('halfHead')}
                disabledWhy={boltWhy(worked.halfHead ?? 0)}
              />
              <Check
                label="კონექტორი 20 სმ მთლიანი თავით"
                note="შიდა კუთხის ფეხთან"
                count={worked.fullHead ?? 0}
                checked={vis.fullHead}
                onChange={set('fullHead')}
                disabledWhy={boltWhy(worked.fullHead ?? 0)}
              />
            </div>

            <h4 className="vis-section">ზომები</h4>
            <div className="vis-extra">
              <Check label="პანელების და ჩაკერების ზომები" checked={vis.wall} onChange={set('wall')} disabledWhy={piecesOff} />
              <Check label="კუთხეების ზომები" checked={vis.corner} onChange={set('corner')} disabledWhy={piecesOff} />
              <Check
                label="დანარჩენი ელემენტების ზომები"
                note="რიგელები, დგარები..."
                checked={vis.other}
                onChange={set('other')}
                disabledWhy={piecesOff}
              />
              <Check
                label="ხაზვის ხაზების სიგრძეები"
                checked={vis.line}
                onChange={set('line')}
                disabledWhy={counts.lines ? undefined : 'ნახაზზე ხაზები არ არის'}
              />
              <Check
                label="გაზომვის სიგრძეები"
                checked={vis.measure}
                onChange={set('measure')}
                disabledWhy={counts.measures ? undefined : 'ნახაზზე ზომის ხაზები არ არის'}
              />
              <Check
                label="ჯამური ზომები"
                note="ყალიბის სიგანე და სიმაღლე ნახაზის გარეთ"
                checked={vis.overall}
                onChange={set('overall')}
              />
            </div>
          </div>
        )}
      </div>

      <div className="export-preview">
        {preview === null ? (
          <div className="export-empty">…</div>
        ) : preview === 'empty' ? (
          <div className="export-empty">
            {bomOn
              ? 'ნახაზის ფურცელზე არაფერი დარჩა - PDF-ში მხოლოდ მასალების უწყისი იქნება.'
              : 'ფურცელზე არაფერი დარჩა - ჩართე ერთი ნაწილი მაინც.'}
          </div>
        ) : (
          <>
            <img
              src={preview.url}
              alt="PDF-ის ფურცლის გადახედვა"
              className={preview.portrait ? 'portrait' : undefined}
            />
            <small className="export-meta">
              {sheet}
              {preview.portrait ? ' ვერტიკალური' : ''} · 1:{preview.scale}
              {preview.rescaled ? ` (1:${pdfScale}-ში არ ეტეოდა)` : ''}
              {bomOn ? ' · + მასალების უწყისი' : ''}
            </small>
          </>
        )}
      </div>
    </div>
  );
}

function JsonPanel({ file, counts }: { file: LayoutFile | null; counts: Counts }) {
  const json = useEditorStore((s) => s.jsonExport);
  const setJsonExport = useEditorStore((s) => s.setJsonExport);
  const set = (key: keyof JsonExportOptions) => (on: boolean) => setJsonExport({ [key]: on });

  const text = useMemo(() => (file ? JSON.stringify(file, null, 2) : ''), [file]);
  const lines = text.split('\n');
  const kb = Math.max(0.1, Math.round(new TextEncoder().encode(text).length / 102.4) / 10);
  const legs = (file?.sketch ?? []).reduce((n, path) => n + segments(path).length, 0);

  return (
    <div className="export-grid">
      <div>
        <h4 className="vis-section">ნახაზი</h4>
        <div className="vis-extra">
          <Check
            label="ყალიბის ელემენტები"
            count={counts.pieces}
            checked={json.pieces}
            onChange={set('pieces')}
            disabledWhy={counts.pieces ? undefined : 'ნახაზზე ელემენტები არ არის'}
          />
          <Check
            label="მასალების განმარტებები"
            note="ელემენტების ზომები - სხვა კომპიუტერზე, სხვა კატალოგით გასახსნელად"
            checked={json.materials}
            onChange={set('materials')}
            disabledWhy={
              !counts.pieces ? 'ნახაზზე ელემენტები არ არის' : json.pieces ? undefined : 'ჯერ ჩართე ყალიბის ელემენტები'
            }
          />
          <Check
            label="ხაზვის ხაზები"
            count={counts.lines}
            checked={json.sketch}
            onChange={set('sketch')}
            disabledWhy={counts.lines ? undefined : 'ნახაზზე ხაზები არ არის'}
          />
          <Check
            label="გაზომვის ხაზები"
            count={counts.measures}
            checked={json.measures}
            onChange={set('measures')}
            disabledWhy={counts.measures ? undefined : 'ნახაზზე ზომის ხაზები არ არის'}
          />
        </div>

        <h4 className="vis-section">დამატებით</h4>
        <div className="vis-extra">
          <Check
            label="სიგრძეები"
            note="ხაზის თითო მონაკვეთის და თითო ზომის სიგრძე - სხვა პროგრამებისთვის"
            checked={json.lengths}
            onChange={set('lengths')}
            disabledWhy={json.sketch || json.measures ? undefined : 'ჯერ ჩართე ხაზები ან ზომები'}
          />
          <Check
            label="შტამპის მონაცემები"
            note="ობიექტი, რევიზია, მასშტაბი"
            checked={json.titleBlock}
            onChange={set('titleBlock')}
          />
        </div>

        {json.pieces && counts.pieces > 0 && !json.materials && (
          <p className="hint-note">
            მასალების განმარტებების გარეშე ელემენტები სწორად გაიხსნება მხოლოდ იმავე კატალოგზე.
          </p>
        )}
      </div>

      <div className="export-preview">
        {file && layoutFileHasContent(file) ? (
          <>
            <small className="export-meta">
              {file.pieces.length} ელემენტი · {legs} ხაზის მონაკვეთი · {file.measures?.length ?? 0} ზომა ·{' '}
              {file.materials?.length ?? 0} მასალა · {kb} KB
            </small>
            <pre className="export-json">
              {lines.slice(0, JSON_PREVIEW_LINES).join('\n')}
              {lines.length > JSON_PREVIEW_LINES ? `\n… კიდევ ${lines.length - JSON_PREVIEW_LINES} სტრიქონი` : ''}
            </pre>
          </>
        ) : (
          <div className="export-empty">ფაილში არაფერი დარჩა - ჩართე ელემენტები, ხაზები ან ზომები.</div>
        )}
      </div>
    </div>
  );
}

/**
 * ფასი (the user, 2026-11-16): what the PDF prints as the price - a price typed
 * in, the კვადრატულობა times a price per m², and the კომპლექტის ფასი, each
 * template (column) on the drawing times its per-unit price, which can be
 * changed here for this drawing. Kept with the drawing.
 */
function PricesSection({ doc }: { doc: DrawingDoc }) {
  const setDrawingInfo = useEditorStore((s) => s.setDrawingInfo);
  const materials = useEditorStore((s) => s.materials);
  const kinds = useKindsOn();
  const prices: DrawingPrices = doc.info?.prices ?? {};
  const areaM2 = useMemo(
    () => buildBom(materials, doc.pieces, [doc], doc.id, kinds).totalAreaM2,
    [materials, doc, kinds],
  );
  const tpl = useTemplatePrices(doc.pieces);
  const summary = useMemo(() => priceSummary(prices, areaM2, tpl), [prices, areaM2, tpl]);
  const patch = (p: Partial<DrawingPrices>) => setDrawingInfo({ prices: { ...prices, ...p } });
  const parse = (text: string): number | null => {
    const n = Number(text.trim().replace(',', '.').replace(/\s/g, ''));
    return text.trim() && Number.isFinite(n) && n >= 0 ? n : null;
  };

  return (
    <div className="vis-extra export-prices" style={{ marginTop: 12 }}>
      <Check
        label="ფასი"
        note="უწყისის ბოლოს: ხელით შეყვანილი, კვადრატულობა × ფასი, კომპლექტის ფასი"
        checked={!!prices.show}
        onChange={(on) => patch({ show: on })}
      />
      {prices.show && (
        <div className="price-grid">
          <label>
            <span>ფასი (ხელით), ₾</span>
            <input
              type="text"
              inputMode="decimal"
              defaultValue={prices.manual ?? ''}
              placeholder="-"
              onBlur={(e) => patch({ manual: parse(e.target.value) })}
            />
          </label>
          <label>
            <span>ფასი 1 მ²-ზე, ₾</span>
            <input
              type="text"
              inputMode="decimal"
              defaultValue={prices.perM2 ?? ''}
              placeholder="-"
              onBlur={(e) => patch({ perM2: parse(e.target.value) })}
            />
          </label>
          <div className="price-calc">
            კვადრატულობა {summary.areaM2} მ²
            {summary.areaSum !== null ? ` × ${fmtGel(summary.perM2)} = ${fmtGel(summary.areaSum)}` : ''}
          </div>
          {tpl.length > 0 && (
            <>
              <div className="price-sub">კომპლექტის ფასი - შაბლონები ამ ნახაზზე</div>
              {tpl.map((t) => {
                const own = prices.templates?.[t.id];
                return (
                  <label key={t.id}>
                    <span>
                      {t.name} - {t.count} ც. ×
                    </span>
                    <input
                      type="text"
                      inputMode="decimal"
                      defaultValue={own ?? t.price ?? ''}
                      placeholder="ერთეულის ფასი"
                      onBlur={(e) => patch({ templates: { ...prices.templates, [t.id]: parse(e.target.value) } })}
                    />
                  </label>
                );
              })}
              <div className="price-calc">კომპლექტის ფასი: {fmtGel(summary.setSum)}</div>
            </>
          )}
          <div className="price-total">სულ: {fmtGel(summary.total)}</div>
        </div>
      )}
    </div>
  );
}
