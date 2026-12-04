// SPDX-License-Identifier: Apache-2.0
// A table of numbers as a chart block and back, for `portable-doc table to-chart / from-chart` and the
// lsp's Make a chart / Show as table. The table needs a head row, a first column of labels and numeric
// other columns, numbers read as render --table-tools sorts them (1,234, 12 MB, 40%). The chart is a line
// when the first column is all dates, month names or rising numbers, bars otherwise; a series per
// numeric column named by its head cell; axes.x the first head cell, axes.xLabels the first column. A
// series keeps a cell's text (cells) when its number would not write back as it, so the table comes
// back as it was. Nothing Node-only.

import { sortKey } from './render-table-tools.js';

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const rowCells = (row) => (Array.isArray(row) ? row : isMap(row) ? row.cells : null);
const textOf = (nodes) => (Array.isArray(nodes) ? nodes.map((n) => (!isMap(n) ? '' : typeof n.value === 'string' ? n.value : textOf(n.children))).join('') : '');
const cellText = (cell) => textOf(Array.isArray(cell) ? cell : cell?.content).replace(/\s+/g, ' ').trim();
const cellOf = (text) => (text === '' ? [] : [{ type: 'text', value: text }]);
const MONTHS = 'jan feb mar apr may jun jul aug sep oct nov dec'.split(' ');
const isMonth = (t) => /^[a-z]{3,9}\.?$/i.test(t) && MONTHS.includes(t.slice(0, 3).toLowerCase());
const isDate = (t) => sortKey(t)?.kind === 'date' || /^\d{4}-(0[1-9]|1[0-2])$/.test(t) || /^Q[1-4] \d{4}$/i.test(t) || isMonth(t);
// The renderers draw at most this many series.
export const MAX_SERIES = 4;

/** `table` as a chart block: { chart } or { reason } saying why it cannot be one. */
export function tableToChart(table) {
  if (!isMap(table) || table.type !== 'table') return { reason: 'it is not a table' };
  if (Array.isArray(table.spans) && table.spans.length) return { reason: 'it has merged cells' };
  if (!Array.isArray(table.head) || table.head.length < 2) return { reason: 'it needs a head row and at least two columns' };
  const rows = Array.isArray(table.rows) ? table.rows.map(rowCells) : [];
  if (!rows.length) return { reason: 'it has no body rows' };
  const width = table.head.length;
  if (rows.some((r) => !Array.isArray(r) || r.length !== width)) return { reason: 'its rows are not all as wide as its head row' };
  if (width - 1 > MAX_SERIES) return { reason: `a chart draws at most ${MAX_SERIES} series, and it has ${width - 1} number columns` };
  const head = table.head.map(cellText);
  const grid = rows.map((r) => r.map(cellText));
  const series = [];
  for (let c = 1; c < width; c += 1) {
    const cells = grid.map((r) => r[c]);
    const bad = cells.findIndex((t) => sortKey(t)?.kind !== 'number');
    if (bad >= 0) return { reason: `column "${head[c]}" has "${cells[bad]}" in row ${bad + 1}, not a number` };
    const points = cells.map((t) => sortKey(t).value);
    series.push({ label: head[c], points, ...(cells.some((t, i) => t !== String(points[i])) ? { cells } : {}) });
  }
  const labels = grid.map((r) => r[0]);
  const numbers = labels.map((t) => sortKey(t));
  const rising = numbers.every((k, i) => k?.kind === 'number' && (i === 0 || k.value > numbers[i - 1].value));
  const kind = labels.every(isDate) || rising ? 'line' : 'bars';
  const axes = { x: head[0], ...(series.length === 1 ? { y: head[1] } : {}), xLabels: labels };
  return {
    chart: {
      ...(Object.hasOwn(table, 'id') ? { id: table.id } : {}),
      type: 'chart',
      kind,
      ...(typeof table.caption === 'string' ? { caption: table.caption } : {}),
      axes,
      series,
    },
  };
}

/** `chart`'s series as a table block: { table } or { reason }. A series' cells come back when they still read as its points. */
export function chartToTable(chart) {
  if (!isMap(chart) || chart.type !== 'chart') return { reason: 'it is not a chart' };
  const series = Array.isArray(chart.series) ? chart.series : [];
  if (!series.length) return { reason: 'it has no series' };
  if (series.some((s) => !isMap(s) || !Array.isArray(s.points) || s.points.some((p) => typeof p !== 'number' || !Number.isFinite(p)))) {
    return { reason: 'a series has no points list of numbers' };
  }
  const axes = isMap(chart.axes) ? chart.axes : {};
  const xLabels = Array.isArray(axes.xLabels) ? axes.xLabels : [];
  const n = Math.max(...series.map((s) => s.points.length));
  const text = (s, i) => {
    if (i >= s.points.length) return '';
    const kept = Array.isArray(s.cells) ? s.cells[i] : undefined;
    return typeof kept === 'string' && sortKey(kept)?.value === s.points[i] ? kept : String(s.points[i]);
  };
  const label = (i) => (typeof xLabels[i] === 'string' ? xLabels[i] : String(i + 1));
  return {
    table: {
      ...(Object.hasOwn(chart, 'id') ? { id: chart.id } : {}),
      type: 'table',
      ...(typeof chart.caption === 'string' ? { caption: chart.caption } : {}),
      head: [typeof axes.x === 'string' ? axes.x : '', ...series.map((s) => (typeof s.label === 'string' ? s.label : ''))].map(cellOf),
      rows: Array.from({ length: n }, (_, i) => [label(i), ...series.map((s) => text(s, i))].map(cellOf)),
    },
  };
}
