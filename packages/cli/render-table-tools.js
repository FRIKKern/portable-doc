// SPDX-License-Identifier: Apache-2.0
// render --standalone --table-tools (or meta.tableTools): each table with a head row and no spans gets header buttons
// that sort its body rows by that column, numbers (1,234, 12 MB, 1.5 s) as numbers, ISO and month-name dates as
// dates, the rest by Intl.Collator in the page's lang; a table over 10 rows also gets a filter box with a live count.
// The renderer only marks the tables; one fixed script, which holds no doc text, adds the buttons, so with scripts
// off the table is as it was. Print shows the current order, every row, and no controls.

// The renderer's own table tag: doc text is escaped, so this literal and the colspan/rowspan attributes are its own.
const TABLE = /<table role="presentation" class="bp-table">([\s\S]*?)<\/table>/g;

// Hidden until the script wires it, so with scripts off there is no box that does nothing.
const FILTER = '<div class="pd-table-filter" hidden><label>Filter rows <input type="search" autocomplete="off"></label> <span role="status" aria-live="polite"></span></div>\n';

/** Whether meta.tableTools asks for the tools: true, or the string "true". */
export function metaTableTools(doc) {
  const meta = doc !== null && typeof doc === 'object' && !Array.isArray(doc) ? doc.meta : undefined;
  const raw = meta !== null && typeof meta === 'object' ? meta.tableTools : undefined;
  return raw === true || raw === 'true';
}

/** The rendered body with each head-row, span-free table marked for the script, and a filter box before a long one. */
export function markTables(html) {
  return html.replace(TABLE, (whole, inner) => {
    if (!inner.startsWith('<thead>') || /\s(?:col|row)span="/.test(inner)) return whole;
    const bodyRows = (inner.match(/<tr>/g) ?? []).length - 1;
    return `${bodyRows > 10 ? FILTER : ''}<table role="presentation" class="bp-table" data-pd-table-tools>${inner}</table>`;
  });
}

/** A cell's sort value: { kind: 'number' | 'date', value }, or null for text. These functions run in the page too. */
export function sortKey(text) {
  const t = text.replace(/\s+/g, ' ').trim();
  const num = /^([-+]?)\$?\s?(\d{1,3}(?:[, ]\d{3})+|\d+)?(\.\d+)?\s?([a-z%]{0,5})$/i.exec(t);
  if (num && (num[2] || num[3])) {
    const scale = { kb: 1e3, mb: 1e6, gb: 1e9, tb: 1e12, kib: 1024, mib: 1024 ** 2, gib: 1024 ** 3, tib: 1024 ** 4, ms: 1e-3, min: 60, h: 3600, d: 86400 };
    const unit = num[4].toLowerCase();
    const n = Number(`${num[2] ?? '0'}${num[3] ?? ''}`.replace(/[, ]/g, '')) * (Object.hasOwn(scale, unit) ? scale[unit] : 1);
    return { kind: 'number', value: num[1] === '-' ? -n : n };
  }
  const iso = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2}))?(?:\.\d+)?\s?(?:Z|[+-]\d{2}:?\d{2})?)?$/i.exec(t);
  if (iso) {
    const [y, mo, d, h, mi, s] = iso.slice(1).map((part) => Number(part ?? 0));
    return { kind: 'date', value: Date.UTC(y, mo - 1, d, h, mi, s) };
  }
  const named = /^(?:(\d{1,2}) ([a-z]{3,9})\.?,? (\d{4})|([a-z]{3,9})\.? (\d{1,2}),? (\d{4}))$/i.exec(t);
  const month = named ? 'janfebmaraprmayjunjulaugsepoctnovdec'.indexOf((named[2] ?? named[4]).slice(0, 3).toLowerCase()) : -1;
  if (month >= 0 && month % 3 === 0) return { kind: 'date', value: Date.UTC(Number(named[3] ?? named[6]), month / 3, Number(named[1] ?? named[5])) };
  return null;
}

/** How a column sorts: 'number' or 'date' when every non-empty cell is one, else 'text'. */
export function columnKind(texts) {
  const kinds = new Set(texts.filter((t) => t.trim() !== '').map((t) => sortKey(t)?.kind ?? 'text'));
  return kinds.size === 1 ? [...kinds][0] : 'text';
}

/** Ascending order of two non-empty cells in a column of `kind`; text by `collator`. */
export function compareCells(a, b, kind, collator) {
  if (kind === 'text') return collator.compare(a, b);
  return sortKey(a).value - sortKey(b).value;
}

// Runs in the page, after sortKey, columnKind and compareCells: buttons on marked tables' head cells, a click sorts
// (ascending, then descending; empty cells last), and a long table's filter box hides rows without its text.
function wire() {
  let collator;
  try {
    collator = new Intl.Collator(document.documentElement.lang || undefined, { numeric: true, sensitivity: 'base' });
  } catch {
    collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
  }
  const textOf = (cell) => (cell ? cell.textContent.replace(/\s+/g, ' ').trim() : '');
  for (const table of document.querySelectorAll('table[data-pd-table-tools]')) {
    const body = table.tBodies[0];
    const heads = table.tHead && table.tHead.rows[0] ? [...table.tHead.rows[0].cells] : [];
    if (!body || !heads.length) continue;
    // A sortable table is data, so screen readers should read it as a table.
    table.removeAttribute('role');
    heads.forEach((th, col) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'pd-sort';
      while (th.firstChild) button.append(th.firstChild);
      th.append(button);
      button.addEventListener('click', () => {
        const order = th.getAttribute('aria-sort') === 'ascending' ? 'descending' : 'ascending';
        for (const h of heads) h.removeAttribute('aria-sort');
        th.setAttribute('aria-sort', order);
        const rows = [...body.rows].map((row) => ({ row, text: textOf(row.cells[col]) }));
        const kind = columnKind(rows.map((r) => r.text));
        const sign = order === 'ascending' ? 1 : -1;
        rows.sort((a, b) => (a.text === '' ? 1 : 0) - (b.text === '' ? 1 : 0) || (a.text === '' ? 0 : sign * compareCells(a.text, b.text, kind, collator)));
        for (const r of rows) body.append(r.row);
      });
    });
    const bar = table.previousElementSibling;
    if (!bar || !bar.classList.contains('pd-table-filter')) continue;
    const input = bar.querySelector('input');
    const status = bar.querySelector('[role="status"]');
    input.addEventListener('input', () => {
      const words = input.value.trim().toLowerCase();
      let shown = 0;
      for (const row of body.rows) {
        const hit = words === '' || row.textContent.toLowerCase().includes(words);
        row.classList.toggle('pd-out', !hit);
        if (hit) shown += 1;
      }
      status.textContent = words === '' ? '' : `${shown} of ${body.rows.length} rows shown`;
    });
    bar.hidden = false;
  }
}

export const TABLE_SCRIPT = `(() => {
const sortKey = ${sortKey};
const columnKind = ${columnKind};
const compareCells = ${compareCells};
(${wire})();
})();
`;
if (/<\/script|<!--/i.test(TABLE_SCRIPT)) throw new Error('the table script would close its <script> element');

export const TABLE_STYLE = `<style>
.pd-table-filter { display: flex; gap: .5rem; align-items: center; flex-wrap: wrap; margin: 0 0 .5rem; }
.pd-table-filter[hidden] { display: none; }
button.pd-sort { font: inherit; color: inherit; background: none; border: 0; padding: 0; text-align: inherit; cursor: pointer; }
button.pd-sort:focus-visible { outline: 2px solid var(--pd-accent, currentColor); outline-offset: 2px; }
th[aria-sort="ascending"] > button.pd-sort::after { content: " \\25B2"; }
th[aria-sort="descending"] > button.pd-sort::after { content: " \\25BC"; }
@media screen { tr.pd-out { display: none; } }
@media print { .pd-table-filter { display: none !important; } th[aria-sort] > button.pd-sort::after { content: none; } }
</style>`;
