// SPDX-License-Identifier: Apache-2.0
// A CSV or TSV text as a doc with one table block, its first row the head. No Node built-in, so the
// playground bundles it; csv-import.js adds the file name and ids for `import data.csv`.

export const isCsv = (file) => typeof file === 'string' && /\.(?:csv|tsv)$/i.test(file);

/** The most rows (the head counted) and cells one import keeps; past either it stops with a notice. */
export const MAX_ROWS = 10_000;
export const MAX_CELLS = 100_000;

// A plain number as a spreadsheet writes one: 12, -3.5, .5, 1e6. Such text is a number, not a formula.
export const NUMBER = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/;

/**
 * RFC 4180 `text` as { records: [{ line, fields }], cut }, split at `sep`: a field in double quotes may
 * hold the separator, a line break and "" for one quote; a record ends at CRLF, LF or CR; a leading BOM
 * and blank lines are skipped. Past MAX_ROWS records or MAX_CELLS fields it stops; `cut` is the line it stopped at.
 */
export function parseCsv(text, sep = ',') {
  const s = text.replace(/^\uFEFF/, '');
  const records = [];
  let fields = [];
  let field = '';
  let quoted = false; // inside a quoted field now
  let wasQuoted = false; // this field opened with a quote
  let line = 1;
  let start = 1;
  let cells = 0;
  // End the record: false when it is past a limit, so the parse stops there.
  const end = () => {
    fields.push(field);
    const blank = fields.length === 1 && fields[0] === '' && !wasQuoted;
    if (!blank) {
      if (records.length + 1 > MAX_ROWS || cells + fields.length > MAX_CELLS) return false;
      cells += fields.length;
      records.push({ line: start, fields });
    }
    fields = [];
    field = '';
    wasQuoted = false;
    return true;
  };
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    const lineEnd = ch === '\n' || ch === '\r';
    // CRLF is one line end.
    if (ch === '\r' && s[i + 1] === '\n') i++;
    if (quoted) {
      if (ch === '"' && s[i + 1] === '"') (field += '"'), i++;
      else if (ch === '"') quoted = false;
      else field += lineEnd ? '\n' : ch;
      if (lineEnd) line++;
    } else if (ch === '"' && field === '' && !wasQuoted) quoted = wasQuoted = true;
    else if (ch === sep) (fields.push(field), (field = ''), (wasQuoted = false));
    else if (lineEnd) {
      if (!end()) return { records, cut: start };
      start = ++line;
    } else field += ch;
  }
  if ((field !== '' || fields.length || wasQuoted) && !end()) return { records, cut: start };
  return { records };
}

const cell = (value) => (value === '' ? [] : [{ type: 'text', value }]);

/**
 * A CSV (or, with `tsv`, TSV) `text` as { doc, notices }: `title` the doc's title when not empty, one
 * table block whose head is the first row and rows the rest, as written. A column whose every non-empty
 * cell is a plain number is typed num in `cols`. Short rows are padded with empty cells (one notice);
 * rows past MAX_ROWS or MAX_CELLS are left out (one notice).
 */
export function csvDoc(text, title = '', tsv = false) {
  const { records, cut } = parseCsv(text, tsv ? '\t' : ',');
  const notices = [];
  const width = records.reduce((n, r) => Math.max(n, r.fields.length), 0);
  const short = records.filter((r) => r.fields.length < width);
  if (short.length) notices.push({ code: 'csv_rows_padded', path: '/blocks/0', line: short[0].line, rows: short.length, fix: `${short.length} row${short.length === 1 ? '' : 's'} had fewer than ${width} cells; empty cells were added at the end` });
  if (cut !== undefined) notices.push({ code: 'csv_rows_left_out', path: '/blocks/0/rows', line: cut, fix: `this line and the rest were left out: a table takes at most ${MAX_ROWS} rows and ${MAX_CELLS} cells; split the file` });
  const grid = records.map((r) => [...r.fields, ...Array(width - r.fields.length).fill('')]);
  return { doc: { ...(title ? { title } : {}), blocks: [gridTable(grid)] }, notices };
}

/**
 * A grid of strings (every row as wide) as one table block: the first row its head, or with `head` false
 * no head. A column whose every non-empty cell is a plain number is typed num in `cols`. xlsx-import.js builds its tables here too.
 */
export function gridTable(grid, head = true) {
  const [top = [], ...rest] = head ? grid : [[], ...grid];
  const width = grid.reduce((n, r) => Math.max(n, r.length), 0);
  const num = Array.from({ length: width }, (_, j) => rest.some((r) => r[j] !== '') && rest.every((r) => r[j] === '' || NUMBER.test(r[j].trim())));
  return { type: 'table', ...(head ? { head: top.map(cell) } : {}), rows: rest.map((r) => r.map(cell)), ...(num.some(Boolean) ? { cols: num.map((n) => ({ type: n ? 'num' : 'text' })) } : {}) };
}
