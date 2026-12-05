import html2canvas from 'html2canvas';
import type { jsPDF } from 'jspdf';
import type { Bom } from './bom';
import { fmtNum, sizeLabel } from './bom';
import { fmtGel, type PriceSummary } from './prices';
import { isCountedPart } from './quantities';

/**
 * The BOM *text* is rendered as ordinary HTML and rasterised with html2canvas
 * before being placed into the PDF. That keeps Georgian typography correct —
 * jsPDF's built-in fonts have no Georgian glyphs — and lets us reuse normal CSS.
 *
 * The list goes after the drawing sheet (`drawingPdf`), which is a PNG of its
 * own handed straight to `pdf.addImage()` - never through html2canvas, which
 * took many seconds to re-rasterise a multi-megapixel image.
 */
export interface PdfOptions {
  /** null: no list, only the ფასი block */
  bom: Bom | null;
  title?: string;
  /** the drawn lines' total length, m - the პერიმეტრი card */
  perimeterM?: number;
  /** the ფასი block (the user, 2026-11-16) - only when asked for */
  prices?: PriceSummary | null;
  /** for the ფასი block's head */
  client?: string;
  drawing?: string;
}

/** The ფასი block: each price on its own line, then what they come to. */
/**
 * The ფასი block, laid out as a quote (the user, 2026-11-17): who it is for and
 * which drawing, one row per line of the price - what, how many, at what, how
 * much - and the total in a box of its own that cannot be missed.
 */
function pricesHtml(p: PriceSummary, who: { client?: string; drawing?: string; date: string }): string {
  const rows: string[] = [];
  const row = (what: string, qty: string, unit: string, sum: string, cls = '') =>
    `<tr${cls ? ` class="${cls}"` : ''}><td>${what}</td><td class="num">${qty}</td><td class="num">${unit}</td><td class="num sum">${sum}</td></tr>`;
  if (p.perM2 !== null && p.areaSum !== null) {
    rows.push(row('ყალიბი - კვადრატულობა', `${fmtNum(p.areaM2)} მ²`, `${fmtGel(p.perM2)} / მ²`, fmtGel(p.areaSum)));
  }
  for (const s of p.sets) {
    rows.push(row(esc(s.name), `${s.count} ც.`, s.unit === null ? '-' : fmtGel(s.unit), s.unit === null ? '-' : fmtGel(s.sum)));
  }
  if (p.sets.length > 1) rows.push(row('კომპლექტის ფასი', '', '', fmtGel(p.setSum), 'sub'));
  if (p.manual !== null) rows.push(row('ფასი (შეთანხმებით)', '', '', fmtGel(p.manual)));
  if (!rows.length) return '';
  const meta = [
    who.client ? `<div><span>კლიენტი</span><b>${esc(who.client)}</b></div>` : '',
    who.drawing ? `<div><span>ნახაზი</span><b>${esc(who.drawing)}</b></div>` : '',
    `<div><span>თარიღი</span><b>${esc(who.date)}</b></div>`,
  ].join('');
  return `
    <section class="quote">
      <div class="quote-head">
        <h2>ფასი</h2>
        <div class="quote-meta">${meta}</div>
      </div>
      <table class="prices">
        <thead><tr><th>დასახელება</th><th class="num">რაოდენობა</th><th class="num">ერთეულის ფასი</th><th class="num">ჯამი</th></tr></thead>
        <tbody>${rows.join('')}</tbody>
      </table>
      <div class="quote-total"><span>სულ გადასახდელი</span><b>${fmtGel(p.total)}</b></div>
      <p class="quote-note">ფასი ლარში (₾). ჭანჭიკების რაოდენობა - რეალური, არა ნახაზის ნიშნების რიცხვი.</p>
    </section>`;
}

function esc(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function buildPrintableHtml({ bom, title, perimeterM, prices, client, drawing }: PdfOptions): string {
  const date = new Date().toLocaleDateString('ka-GE');
  const priceBlock = prices ? pricesHtml(prices, { client, drawing, date }) : '';
  if (!bom) {
    return `
  <div class="doc">
    <header>
      <h1>${esc(title ?? 'კუბი - ფასი')}</h1>
      <div class="meta">თარიღი: ${esc(date)}</div>
    </header>
    ${priceBlock}
  </div>`;
  }

  // A blank rather than "0" where the quantity does not apply: accessories have
  // no length, linear members have no face area.
  const q = (value: number, unit: string) => (value > 0 ? `${fmtNum(value)} ${unit}` : '-');

  // The cards split the count: what makes the formwork, and the ჭანჭიკები
  // holding it - each at its real quantity (quantities.ts).
  let bolts = 0;
  for (const g of bom.groups) for (const r of g.rows) if (isCountedPart(r.material)) bolts += r.used;
  const formwork = bom.totalPieces - bolts;

  const groups = bom.groups
    .map(
      (g) => `
      <tr class="cat">
        <td colspan="5"><span class="dot" style="background:${esc(g.color)}"></span>${esc(g.label)}</td>
      </tr>
      ${g.rows
        .map(
          (r) => `
        <tr>
          <td>${esc(r.material.name)}</td>
          <td class="num">${esc(sizeLabel(r.material))}</td>
          <td class="num">${r.used}</td>
          <td class="num">${q(r.lengthM, 'მ')}</td>
          <td class="num">${r.weightMissing ? '-' : q(r.weightKg, 'კგ')}</td>
        </tr>`,
        )
        .join('')}
      <tr class="sub">
        <td>ჯამი - ${esc(g.label)}</td>
        <td class="num">${q(g.areaM2, 'მ²')}</td>
        <td class="num">${g.pieces}</td>
        <td class="num">${q(g.lengthM, 'მ')}</td>
        <td class="num">${q(g.weightKg, 'კგ')}</td>
      </tr>`,
    )
    .join('');

  // Weight drives crane and truck loads, so an incomplete total has to say so
  // rather than look like a real figure.
  const weightNote =
    bom.unweighedRows > 0
      ? `<p class="note">* წონის ჯამი არასრულია - ${bom.unweighedRows} პოზიციას წონა არ აქვს მითითებული.</p>`
      : '';

  return `
  <div class="doc">
    <header>
      <h1>${esc(title ?? 'კუბი - მასალების უწყისი')}</h1>
      <div class="meta">თარიღი: ${esc(date)}</div>
    </header>

    <section class="cards">
      <div class="card"><span>ყალიბის ელემენტი</span><b>${formwork} ც.</b></div>
      <div class="card"><span>ჭანჭიკები</span><b>${bolts} ც.</b></div>
      <div class="card"><span>პერიმეტრი</span><b>${perimeterM !== undefined && perimeterM > 0 ? `${fmtNum(perimeterM)} მ` : '-'}</b></div>
      <div class="card"><span>კვადრატულობა</span><b>${fmtNum(bom.totalAreaM2)} მ²</b></div>
      <div class="card"><span>სულ წონა${bom.unweighedRows > 0 ? ' *' : ''}</span><b>${fmtNum(bom.totalWeightKg)} კგ</b></div>
      ${prices && prices.total > 0 ? `<div class="card price"><span>ფასი</span><b>${fmtGel(prices.total)}</b></div>` : ''}
    </section>

    <table>
      <thead>
        <tr>
          <th>კომპონენტი</th><th class="num">ზომა (სმ)</th><th class="num">რაოდ.</th>
          <th class="num">სიგრძე</th><th class="num">წონა</th>
        </tr>
      </thead>
      <tbody>
        ${groups || '<tr><td colspan="5" class="empty">ზედაპირზე ელემენტები არ არის.</td></tr>'}
        <tr class="total">
          <td>სულ</td>
          <td class="num">${q(bom.totalAreaM2, 'მ²')}</td>
          <td class="num">${bom.totalPieces}</td>
          <td class="num">${q(bom.totalLengthM, 'მ')}</td>
          <td class="num">${q(bom.totalWeightKg, 'კგ')}</td>
        </tr>
      </tbody>
    </table>
    ${weightNote}
    ${priceBlock}
  </div>`;
}

export const PRINT_CSS = `
  .doc{width:900px;padding:34px 38px;background:#fff;color:#1b1f24;
    font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,"Noto Sans Georgian",Arial,sans-serif;}
  .doc header{display:flex;align-items:baseline;justify-content:space-between;
    border-bottom:2px solid #1b1f24;padding-bottom:10px;margin-bottom:18px;}
  .doc h1{font-size:20px;margin:0;font-weight:700;}
  .doc .meta{font-size:12px;color:#5c6572;}
  .doc .cards{display:flex;flex-wrap:wrap;gap:10px;margin-bottom:18px;}
  .doc .card{flex:1;min-width:96px;border:1px solid #dfe4ea;border-radius:8px;padding:9px 12px;background:#f7f9fb;}
  .doc .card span{display:block;font-size:10px;color:#6b7480;text-transform:uppercase;letter-spacing:.5px;}
  .doc .card b{font-size:17px;}
  .doc table{width:100%;border-collapse:collapse;font-size:12px;}
  .doc th{background:#eef1f5;text-align:left;padding:7px 9px;border-bottom:1px solid #c9ced6;font-size:11px;}
  .doc td{padding:6px 9px;border-bottom:1px solid #eceff3;}
  .doc .num{text-align:right;}
  .doc tr.cat td{background:#f3f5f8;font-weight:700;font-size:12px;padding-top:9px;}
  .doc .dot{display:inline-block;width:9px;height:9px;border-radius:2px;margin-right:7px;}
  .doc tr.sub td{font-weight:600;background:#fafbfc;color:#404853;}
  .doc tr.total td{font-weight:700;border-top:2px solid #1b1f24;background:#eef1f5;}
  .doc .empty{color:#7a8492;text-align:center;padding:22px;}
  .doc .note{font-size:11px;color:#7a8492;margin:9px 0 0;}
  .doc .card.price{background:#1b1f24;border-color:#1b1f24;}
  .doc .card.price span{color:#c9ced6;}
  .doc .card.price b{color:#fff;}
  .doc .quote{margin-top:26px;border:1.5px solid #1b1f24;border-radius:10px;overflow:hidden;}
  .doc .quote-head{display:flex;justify-content:space-between;align-items:center;background:#1b1f24;color:#fff;padding:12px 16px;}
  .doc .quote-head h2{margin:0;font-size:18px;letter-spacing:.5px;}
  .doc .quote-meta{display:flex;gap:18px;font-size:11px;}
  .doc .quote-meta span{display:block;color:#9aa4b2;font-size:9px;text-transform:uppercase;letter-spacing:.5px;}
  .doc .quote-meta b{font-size:12px;}
  .doc table.prices{margin:0;}
  .doc table.prices th{background:#f3f5f8;}
  .doc table.prices td{padding:9px 12px;font-size:12.5px;}
  .doc table.prices td:first-child{width:46%;}
  .doc table.prices td.sum{font-weight:700;}
  .doc table.prices tr.sub td{background:#fafbfc;border-top:1px solid #c9ced6;}
  .doc .quote-total{display:flex;justify-content:flex-end;align-items:baseline;gap:18px;padding:14px 16px;background:#eef1f5;border-top:2px solid #1b1f24;}
  .doc .quote-total span{font-size:12px;color:#404853;text-transform:uppercase;letter-spacing:.5px;}
  .doc .quote-total b{font-size:24px;}
  .doc .quote-note{margin:0;padding:8px 16px 12px;font-size:10px;color:#7a8492;background:#eef1f5;}
`;

/**
 * Lays the bill of materials onto A4 portrait pages of an existing PDF.
 *
 * Its own function so the drawing export can put the list after the sheet in
 * the same file: one PDF for the site and the yard, instead of two to keep
 * together. `newPage` starts on a fresh page; without it the list begins on the
 * document's current, still-empty first page. Every page it adds is A4 portrait
 * whatever the document started as - a drawing sheet is A3 or A4 landscape.
 */
/** The list's own width, px, and the A4 writing width it is printed at, mm. */
const DOC_PX = 900;
const A4_WRITING_MM = 190;
/** The narrowest column the compact list is laid in, mm. */
const COMPACT_MIN_COL_MM = 130;

export async function appendBomPages(
  pdf: jsPDF,
  options: PdfOptions,
  newPage: boolean,
  /** compact: go on from `startY` mm on the current page (null - from a new page the same size) */
  flow?: { startY: number | null },
): Promise<void> {
  // The stylesheet goes in <head> so html2canvas's document clone definitely has it.
  const style = document.createElement('style');
  style.textContent = PRINT_CSS;
  document.head.appendChild(style);

  const host = document.createElement('div');
  host.style.cssText = 'position:fixed;left:-10000px;top:0;z-index:-1;background:#fff;';
  host.innerHTML = buildPrintableHtml(options);
  document.body.appendChild(host);

  // The ფასი quote is kept whole: laid on its own after the list, and moved to
  // the next page when it does not fit on this one - cut in two it lost its
  // total from its lines (2026-11-17).
  const quoteEl = host.querySelector('.quote') as HTMLElement | null;
  let quoteHost: HTMLElement | null = null;
  if (quoteEl && host.querySelector('table:not(.prices)')) {
    quoteHost = document.createElement('div');
    quoteHost.className = 'doc';
    quoteHost.style.paddingTop = '0';
    quoteEl.style.marginTop = '0';
    quoteHost.appendChild(quoteEl);
    host.appendChild(quoteHost);
  }

  try {
    // Separate (the default): the list starts an A4 page of its own and runs
    // on over A4 pages. Compact (2026-12-05): it goes on under what the last
    // page already holds, in columns as wide as an A4 page's writing, and
    // over further pages the size of the drawing - an A3 sheet takes two.
    const margin = 10;
    const colGap = 8;
    let pageW: number;
    let pageH: number;
    let colW: number;
    let cols: number;
    let startY: number;
    let addPage: () => void;
    if (flow) {
      pageW = pdf.internal.pageSize.getWidth();
      pageH = pdf.internal.pageSize.getHeight();
      // As many columns as fit at 130 mm or more; an A4 sheet on its side takes two.
      const usable = pageW - margin * 2;
      cols = Math.max(1, Math.floor((usable + colGap) / (COMPACT_MIN_COL_MM + colGap)));
      colW = (usable - (cols - 1) * colGap) / cols;
      const w = pageW;
      const h = pageH;
      addPage = () => pdf.addPage([w, h], w > h ? 'landscape' : 'portrait');
      if (flow.startY === null) {
        addPage();
        startY = margin;
      } else startY = flow.startY;
    } else {
      if (newPage) pdf.addPage('a4', 'portrait');
      pageW = pdf.internal.pageSize.getWidth();
      pageH = pdf.internal.pageSize.getHeight();
      colW = pageW - margin * 2;
      cols = 1;
      startY = margin;
      // Named, not the default: the default is whatever the document was
      // opened as, and a landscape drawing sheet would turn the list sideways.
      addPage = () => pdf.addPage('a4', 'portrait');
    }
    // The list is laid out at the column's width, so its writing keeps the
    // size it has on an A4 page and the table reflows instead of shrinking.
    const docPx = Math.round((colW * DOC_PX) / A4_WRITING_MM);
    const target = host.querySelector('.doc') as HTMLElement;
    target.style.width = `${docPx}px`;
    if (quoteHost) quoteHost.style.width = `${docPx}px`;
    const canvas = await html2canvas(target, {
      scale: 2,
      backgroundColor: '#ffffff',
      logging: false,
    });

    if (!canvas.width || !canvas.height) throw new Error('ცხრილის რენდერი ცარიელია');

    let col = 0;
    /** The next column, or the next page when this one is full. */
    // On the page the list starts on, every column starts under what the page
    // already holds - the key runs the whole width.
    const firstTop = startY;
    let firstPage = true;
    const nextSlot = () => {
      col += 1;
      if (col >= cols) {
        col = 0;
        addPage();
        firstPage = false;
      }
      startY = firstPage ? firstTop : margin;
    };
    const colX = () => margin + col * (colW + colGap);
    // Under a page's own writing with barely room for a heading: start fresh.
    if (pageH - margin - startY < 30) {
      col = cols - 1;
      nextSlot();
    }

    // Slice the rasterised table across columns and pages.
    const pxPerMm = canvas.width / colW;
    // Where a row ends, in canvas pixels: a page or column is cut there, never
    // through the middle of a line of the table.
    const toCanvas = canvas.height / target.offsetHeight;
    const topEdge = target.getBoundingClientRect().top;
    const breaks = [...target.querySelectorAll('tr, header, .cards, .note')]
      .map((el) => Math.round((el.getBoundingClientRect().bottom - topEdge) * toCanvas))
      .sort((a, b) => a - b);
    let y = 0;
    while (y < canvas.height) {
      const availableMm = pageH - margin - startY;
      const sliceHpx = Math.max(1, Math.floor(availableMm * pxPerMm));
      let h = Math.min(sliceHpx, canvas.height - y);
      if (y + h < canvas.height) {
        const cut = breaks.filter((b) => b > y && b <= y + h).pop();
        if (cut !== undefined) h = cut - y;
      }

      const slice = document.createElement('canvas');
      slice.width = canvas.width;
      slice.height = h;
      slice.getContext('2d')?.drawImage(canvas, 0, y, canvas.width, h, 0, 0, canvas.width, h);
      pdf.addImage(slice.toDataURL('image/png'), 'PNG', colX(), startY, colW, h / pxPerMm, undefined, 'FAST');

      y += h;
      if (y < canvas.height) nextSlot();
      else startY += h / pxPerMm;
    }

    if (quoteHost) {
      const q = await html2canvas(quoteHost, { scale: 2, backgroundColor: '#ffffff', logging: false });
      if (q.width && q.height) {
        const qMm = q.height / pxPerMm;
        const gap = 4;
        if (startY + gap + qMm > pageH - margin) nextSlot();
        else startY += gap;
        pdf.addImage(q.toDataURL('image/png'), 'PNG', colX(), startY, colW, qMm, undefined, 'FAST');
      }
    }
  } finally {
    host.remove();
    style.remove();
  }
}
