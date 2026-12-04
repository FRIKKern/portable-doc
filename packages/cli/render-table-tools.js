// SPDX-License-Identifier: Apache-2.0
// render --standalone --table-tools (or meta.tableTools): head-row tables sort by a click on a header, numbers and
// dates as numbers and dates, and tables over 10 rows get a filter box. One fixed inline script, no doc text in it,
// run by hash; it touches only tables the renderer marked, so with scripts off every table is as it was.

/** The sort key of a cell's text: [0, n] a number (thousands separators, units as 12 MB or 1.5 s), [1, ms] a date, [2, text], [3] empty. */
export function sortKey(text) {
  const s = String(text).replace(/\s+/g, ' ').trim();
  if (s === '') return [3, ''];
  const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
  const day = (y, m, d) => (m >= 1 && m <= 12 && d >= 1 && d <= 31 ? [1, Date.UTC(y, m - 1, d)] : null);
  let m = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:[T ](\d{1,2}):(\d{2})(?::(\d{2}))?)?/.exec(s);
  if (m) {
    const at = day(+m[1], +m[2], +m[3]);
    if (at) return [1, at[1] + ((+(m[4] || 0)) * 3600 + (+(m[5] || 0)) * 60 + (+(m[6] || 0))) * 1000];
  }
  if ((m = /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/.exec(s))) {
    const at = day(+m[3], +m[2], +m[1]);
    if (at) return at;
  }
  if ((m = /^(\d{1,2})\.? ([A-Za-z]{3})[a-z]*\.?,? (\d{4})$/.exec(s)) && MONTHS.includes(m[2].toLowerCase())) return day(+m[3], MONTHS.indexOf(m[2].toLowerCase()) + 1, +m[1]);
  if ((m = /^([A-Za-z]{3})[a-z]*\.? (\d{1,2}),? (\d{4})$/.exec(s)) && MONTHS.includes(m[1].toLowerCase())) return day(+m[3], MONTHS.indexOf(m[1].toLowerCase()) + 1, +m[2]);
  const UNITS = { b: 1, kb: 1e3, mb: 1e6, gb: 1e9, tb: 1e12, kib: 1024, mib: 1048576, gib: 1073741824, tib: 1099511627776, ns: 1e-9, 'µs': 1e-6, us: 1e-6, ms: 1e-3, s: 1, sec: 1, min: 60, h: 3600, hr: 3600, d: 86400, k: 1e3 };
  m = /^([-+−]?)[$€£¥]?((?:\d{1,3}(?:[, ]\d{3})+|\d+)(?:\.\d+)?|\.\d+) ?(%|[A-Za-zµ]{1,4})?$/.exec(s);
  if (m) {
    const unit = (m[3] || '').toLowerCase();
    const scale = unit === '' || unit === '%' ? 1 : Object.hasOwn(UNITS, unit) ? UNITS[unit] : null;
    if (scale !== null) return [0, (m[1] ? -1 : 1) * Number(m[2].replace(/[, ]/g, '')) * scale];
  }
  return [2, s];
}

/** Orders two sort keys: numbers, then dates, then text (by `collator`), then empty cells; within a kind by value. */
export function compareKeys(a, b, collator) {
  if (a[0] !== b[0]) return a[0] - b[0];
  if (a[0] === 2) return collator.compare(a[1], b[1]);
  return a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0;
}

// The page part: header buttons that sort the body rows, empty cells last (aria-sort kept on the header), and on long tables a filter box
// that hides rows without its text, case-insensitive, its count said in a live region. Ties keep the rows' order.
const TOOLS = `
const collator = new Intl.Collator(document.documentElement.lang || undefined, { numeric: true, sensitivity: 'base' });
let n = 0;
for (const table of document.querySelectorAll('table[data-pd-table-tools]')) {
  const body = table.tBodies[0];
  if (!table.tHead || !body) continue;
  n++;
  table.removeAttribute('role');
  const heads = Array.from(table.tHead.rows[0].cells);
  heads.forEach((th, i) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'pd-sort';
    while (th.firstChild) button.appendChild(th.firstChild);
    th.appendChild(button);
    th.setAttribute('aria-sort', 'none');
    button.addEventListener('click', () => {
      const up = th.getAttribute('aria-sort') !== 'ascending';
      for (const other of heads) other.setAttribute('aria-sort', 'none');
      th.setAttribute('aria-sort', up ? 'ascending' : 'descending');
      const rows = Array.from(body.rows, (row, at) => ({ row, at, key: sortKey(row.cells[i] ? row.cells[i].textContent : '') }));
      rows.sort((a, b) => (a.key[0] === 3) - (b.key[0] === 3) || (up ? compareKeys(a.key, b.key, collator) : compareKeys(b.key, a.key, collator)) || a.at - b.at);
      for (const r of rows) body.appendChild(r.row);
    });
  });
  if (body.rows.length > 10) {
    const box = document.createElement('div');
    box.className = 'pd-table-filter';
    const label = document.createElement('label');
    label.htmlFor = 'pd-table-filter-' + n;
    label.textContent = 'Filter rows';
    const input = document.createElement('input');
    input.type = 'search';
    input.id = label.htmlFor;
    input.autocomplete = 'off';
    const note = document.createElement('span');
    note.setAttribute('aria-live', 'polite');
    input.addEventListener('input', () => {
      const q = input.value.trim().toLocaleLowerCase();
      let shown = 0;
      for (const row of body.rows) {
        row.hidden = q !== '' && !row.textContent.toLocaleLowerCase().includes(q);
        if (!row.hidden) shown++;
      }
      note.textContent = q === '' ? '' : shown + ' of ' + body.rows.length + ' rows shown';
    });
    box.append(label, ' ', input, ' ', note);
    table.before(box);
  }
}
`;

/** The page's one table script: the key and compare functions as written above, then the tools in a block of their own. */
export const TABLE_SCRIPT = `(() => {\n${sortKey}\n${compareKeys}\n{${TOOLS}}\n})();\n`;
if (/<\/script|<!--/i.test(TABLE_SCRIPT)) throw new Error('the table script would close its <script> element');

// Controls look like the header text; print keeps the current order, shows every row and no controls.
export const TABLE_STYLE = `<style>
.pd-sort { all: unset; cursor: pointer; font-weight: inherit; }
.pd-sort:focus-visible { outline: 2px solid Highlight; outline-offset: 2px; }
th[aria-sort="ascending"] .pd-sort::after { content: " \\25B2"; }
th[aria-sort="descending"] .pd-sort::after { content: " \\25BC"; }
.pd-table-filter { margin: 1rem 0 .5rem; font-size: .875em; }
@media print { .pd-table-filter { display: none !important; } .pd-sort::after { content: none !important; } table[data-pd-table-tools] tr[hidden] { display: table-row !important; } }
</style>`;

/**
 * `html` with each table that has a head row and no spanned cell marked for the table script. Doc text is escaped in
 * the render, so only the renderer's own tags match; a table with colspan or rowspan is left as it is.
 */
export const markTables = (html) =>
  html.replace(/<table role="presentation" class="bp-table">(<thead>[\s\S]*?)<\/table>/g, (whole, inner) =>
    /<t[dh]\b[^>]*\s(?:col|row)span=/.test(inner) ? whole : `<table role="presentation" class="bp-table" data-pd-table-tools>${inner}</table>`);
