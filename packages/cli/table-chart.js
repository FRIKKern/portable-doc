// SPDX-License-Identifier: Apache-2.0
// A table of numbers as a chart block and back, for `portable-doc table --to-chart / --from-chart` and the
// lsp's Make a chart and Show as table. The table needs a head row; its first column holds the labels (or
// dates) and every other column numbers, read as render --table-tools' sort reads them (1,234, 12%, $5,
// 12 MB). A first column of dates, month names or numbers in order makes a line chart, anything else bars.
// Each number column is a series named by its head cell, the first column's cells are axes.xLabels and its
// head cell axes.xTitle, and a caption, id, role and lock carry over. Back, each point is a cell again.

import { sortKey } from './render-table-tools.js';

// The most series the chart renderers draw.
export const MAX_SERIES = 4;
const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const KEPT = ['id', 'role', 'locked', 'caption'];
const kept = (b) => Object.fromEntries(KEPT.filter((k) => Object.hasOwn(b, k)).map((k) => [k, b[k]]));
const words = (nodes) => (Array.isArray(nodes) ? nodes.map((n) => (!isMap(n) ? '' : typeof n.value === 'string' ? n.value : words(n.children))).join('') : '');
const inline = (cell) => (Array.isArray(cell) ? cell : isMap(cell) && Array.isArray(cell.content) ? cell.content : null);
const cellOf = (text) => (text === '' ? [] : [{ type: 'text', value: text }]);
// A point as plain decimal digits: String writes 1e21 and up or under 1e-6 as "1e+21" and "1e-7", which a
// table cell does not read back as a number, so the exponent becomes zeros around the same digits.
function decimal(v) {
  const m = /^(-?)(\d)(?:\.(\d+))?e([+-]\d+)$/.exec(String(v));
  if (!m) return String(v);
  const [, sign, lead, frac = '', exp] = m;
  const e = Number(exp);
  return e > 0 ? sign + lead + frac + '0'.repeat(e - frac.length) : `${sign}0.${'0'.repeat(-e - 1)}${lead}${frac}`;
}
const MONTH = /^(jan(uary)?|feb(ruary)?|mar(ch)?|apr(il)?|may|june?|july?|aug(ust)?|sept?(ember)?|oct(ober)?|nov(ember)?|dec(ember)?)\.?(,? \d{4})?$/i;
const isDate = (t) => sortKey(t)?.kind === 'date' || MONTH.test(t) || /^\d{4}-(0[1-9]|1[0-2])$/.test(t) || /^Q[1-4] \d{4}$/i.test(t);

/** Whether labels `xs` read as a time line: all dates, or all numbers rising or falling throughout. */
function ordered(xs) {
  if (xs.every(isDate)) return true;
  const n = xs.map((t) => (sortKey(t)?.kind === 'number' ? sortKey(t).value : NaN));
  if (n.some(Number.isNaN) || n.length < 2) return false;
  const steps = n.slice(1).map((v, i) => Math.sign(v - n[i]));
  return steps.every((s) => s === 1) || steps.every((s) => s === -1);
}

/** The chart table `b` makes: { block }, or { reason } when it cannot make one. */
export function tableToChart(b) {
  if (!isMap(b) || b.type !== 'table') return { reason: 'it is not a table' };
  if (Object.hasOwn(b, 'spans') || b.headCol === true) return { reason: 'it has merged cells or a head column' };
  if (!Array.isArray(b.head) || !Array.isArray(b.rows) || !b.rows.length) return { reason: 'it needs a head row and at least one body row' };
  const grid = [b.head, ...b.rows.map((r) => (isMap(r) ? r.cells : r))].map((r) => (Array.isArray(r) ? r.map(inline) : null));
  if (grid.some((r) => r === null || r.includes(null) || r.length !== grid[0].length)) return { reason: 'its rows are not all cells of the same width' };
  const [head, ...rows] = grid.map((r) => r.map((c) => words(c).trim()));
  if (head.length < 2) return { reason: 'it needs a column of labels and at least one column of numbers' };
  if (head.length - 1 > MAX_SERIES) return { reason: `a chart draws at most ${MAX_SERIES} series, and it has ${head.length - 1} columns after the first` };
  const series = [];
  for (let c = 1; c < head.length; c++) {
    const points = [];
    for (const [r, row] of rows.entries()) {
      const key = sortKey(row[c]);
      if (key?.kind !== 'number') return { reason: `column "${head[c]}" holds "${row[c]}" in body row ${r + 1}, not a number` };
      points.push(key.value);
    }
    series.push({ label: head[c], points });
  }
  const xLabels = rows.map((row) => row[0]);
  const axes = { ...(head[0] ? { xTitle: head[0] } : {}), xLabels };
  return { block: { type: 'chart', ...kept(b), kind: ordered(xLabels) ? 'line' : 'bars', axes, series } };
}

/** The table chart `b` makes: { block }, or { reason } when it holds more than series of numbers. */
export function chartToTable(b) {
  if (!isMap(b) || b.type !== 'chart') return { reason: 'it is not a chart' };
  if (Object.hasOwn(b, 'query') || Object.hasOwn(b, 'annotations')) return { reason: 'its query or annotations have no place in a table' };
  const series = b.series;
  if (!Array.isArray(series) || !series.length) return { reason: 'it has no series' };
  if (!series.every((s) => isMap(s) && Array.isArray(s.points) && s.points.every(Number.isFinite))) return { reason: 'a series holds more than a list of numbers' };
  const axes = isMap(b.axes) ? b.axes : {};
  const labels = Array.isArray(axes.xLabels) ? axes.xLabels : [];
  const n = series.reduce((m, s) => Math.max(m, s.points.length), labels.length);
  if (!n) return { reason: 'it has no points' };
  const text = (v) => (typeof v === 'string' ? v : typeof v === 'number' ? String(v) : '');
  const head = [text(axes.xTitle), ...series.map((s, i) => text(s.label) || `Series ${i + 1}`)].map(cellOf);
  const rows = Array.from({ length: n }, (_, r) => [cellOf(r < labels.length ? text(labels[r]) : String(r + 1)), ...series.map((s) => cellOf(r < s.points.length ? decimal(s.points[r]) : ''))]);
  return { block: { type: 'table', ...kept(b), head, rows } };
}
