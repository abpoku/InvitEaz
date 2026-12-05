// "Guests by table" as printable cards — one card per table, the way the Seating tab's Tables list
// shows them — laid out on A4 so no card ever breaks across a page. Pure layout (`layoutCardPages`)
// plus a browser-only print (`printTableCards`). Excel/CSV keep using the table exporter.

import { slugify } from "@/lib/utils";
import { localToday } from "@/lib/payment-methods";

export interface TableCard {
  title: string;                       // "Table 1"
  badge?: string;                      // "10/10"
  guests: { name: string; party?: number }[];
  /** A list rather than a table (e.g. "no table yet"): it never sets the card size; it's split into
   * as many cards as it needs at the size the tables chose. */
  overflow?: boolean;
}

export interface CardsDoc {
  title: string;
  context: string[];
  fileBase: string;
  cards: TableCard[];
}

/** A4 portrait, all in mm. The usable height is a little under the real 273mm so browser rounding can
 * never push a page's last row onto a blank extra page. */
export const A4 = {
  margin: 12,
  width: 186,          // 210 - 2 × margin
  height: 268,         // 297 - 2 × margin, minus a safety allowance
  header: 14,          // per-page header (event · title · page n of N)
  gap: 5,
  columns: 2,
  cardChrome: 17,      // padding + title row + divider
  line: 5.4,           // one guest name
  maxRows: 4,
};

/** How many guest lines one card can hold when it has a whole page to itself. */
export function maxLinesPerCard(): number {
  return Math.floor((A4.height - A4.header - A4.cardChrome) / A4.line);
}

/** Decides how many rows of cards fit a page from the longest table, so every card on every page has
 * the same height and nothing spills (10 guests per table → 3 rows × 2 columns = 6 cards a page).
 * Anything longer than a card can hold — a table too big for a whole page, or an `overflow` list —
 * continues on further cards ("(cont.)"). */
export function layoutCardPages(cards: TableCard[]): { rows: number; perPage: number; lines: number; pages: TableCard[][] } {
  const room = A4.height - A4.header;
  const sizing = cards.filter((c) => !c.overflow);
  const longest = Math.min(maxLinesPerCard(), Math.max(1, ...(sizing.length ? sizing : cards).map((c) => c.guests.length)));
  const rows = Math.max(1, Math.min(A4.maxRows, Math.floor((room + A4.gap) / (A4.cardChrome + longest * A4.line + A4.gap))));
  const rowHeight = (room - (rows - 1) * A4.gap) / rows;
  const lines = Math.max(1, Math.floor((rowHeight - A4.cardChrome) / A4.line));
  const pieces: TableCard[] = [];
  for (const c of cards) {
    if (c.guests.length <= lines) { pieces.push(c); continue; }
    for (let i = 0; i * lines < c.guests.length; i++) {
      pieces.push({ ...c, title: i === 0 ? c.title : `${c.title} (cont.)`, guests: c.guests.slice(i * lines, (i + 1) * lines) });
    }
  }
  const perPage = rows * A4.columns;
  const pages: TableCard[][] = [];
  for (let i = 0; i < pieces.length; i += perPage) pages.push(pieces.slice(i, i + perPage));
  return { rows, perPage, lines, pages: pages.length ? pages : [[]] };
}

const C = { ink: "#1F1A17", soft: "#5B534B", faint: "#8C8378", line: "#E4DCC7", card: "#FFFFFF" };

function esc(s: string): string {
  return s.replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]!);
}

export function cardsHtml(doc: CardsDoc): string {
  const { rows, pages } = layoutCardPages(doc.cards);
  const rowHeight = (A4.height - A4.header - (rows - 1) * A4.gap) / rows;
  const today = new Date().toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric" });
  const card = (c: TableCard) => `
    <div class="card">
      <div class="head"><span class="title">${esc(c.title)}</span>${c.badge ? `<span class="badge">${esc(c.badge)}</span>` : ""}</div>
      ${c.guests.length
        ? c.guests.map((g) => `<div class="guest"><span class="name">${esc(g.name)}</span>${g.party && g.party > 1 ? `<span class="party">×${g.party}</span>` : ""}</div>`).join("")
        : `<div class="empty">No one seated</div>`}
    </div>`;
  const body = pages.map((p, i) => `
    <section class="page${i === pages.length - 1 ? " last" : ""}">
      <header>
        <div><span class="ctx">${esc(doc.context.join(" · "))}</span><span class="doc">${esc(doc.title)}</span></div>
        <span class="meta">${esc(today)}${pages.length > 1 ? ` · Page ${i + 1} of ${pages.length}` : ""}</span>
      </header>
      <div class="grid">${p.map(card).join("")}</div>
    </section>`).join("");
  return `<style>
    @page { size: A4 portrait; margin: ${A4.margin}mm; }
    * { box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    body { margin: 0; background: #fff; color: ${C.ink}; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; }
    .page { width: ${A4.width}mm; height: ${A4.height}mm; overflow: hidden; break-after: page; page-break-after: always; }
    .page.last { break-after: auto; page-break-after: auto; }
    header { height: ${A4.header}mm; display: flex; align-items: flex-start; justify-content: space-between; gap: 6mm; }
    header .ctx { display: block; font-size: 8.5pt; color: ${C.faint}; }
    header .doc { display: block; font-family: Georgia, serif; font-size: 14pt; margin-top: 0.5mm; }
    header .meta { font-size: 8.5pt; color: ${C.faint}; white-space: nowrap; padding-top: 0.5mm; }
    .grid { display: grid; grid-template-columns: repeat(${A4.columns}, 1fr); grid-template-rows: repeat(${rows}, ${rowHeight.toFixed(2)}mm); gap: ${A4.gap}mm; }
    .card { border: 0.3mm solid ${C.line}; border-radius: 3mm; background: ${C.card}; padding: 4mm 4.5mm; overflow: hidden; }
    .head { display: flex; align-items: baseline; justify-content: space-between; gap: 3mm; padding-bottom: 2mm; margin-bottom: 2mm; border-bottom: 0.3mm solid ${C.line}; }
    .title { font-size: 12pt; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .badge { font-size: 9pt; color: ${C.faint}; white-space: nowrap; font-variant-numeric: tabular-nums; }
    .guest { height: ${A4.line}mm; display: flex; align-items: center; justify-content: space-between; gap: 2mm; font-size: 10pt; color: ${C.soft}; }
    .name { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .party { font-size: 8.5pt; color: ${C.faint}; white-space: nowrap; }
    .empty { font-size: 9.5pt; color: ${C.faint}; font-style: italic; }
  </style>${body}`;
}

/** Opens the cards in their own window and the print dialog (Save as PDF). */
export function printTableCards(doc: CardsDoc): void {
  const fileName = `${slugify(doc.fileBase) || "seating"}-${localToday()}`;
  const w = window.open("", "_blank");
  if (!w) throw new Error("Your browser blocked the print window. Allow pop-ups for this site and try again.");
  w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>${esc(fileName)}</title>
    <meta name="viewport" content="width=device-width, initial-scale=1"></head><body>${cardsHtml(doc)}</body></html>`);
  w.document.close();
  w.focus();
  setTimeout(() => w.print(), 250);
}
