// SPDX-License-Identifier: Apache-2.0
// A chart block's data as CSV for `get --format csv`, and back for `table <file> <chart> --from-csv <file>`:
// a head row of the label column's name and each series' label, then one row per point, its x label first.

import { MAX_CELLS, MAX_ROWS, NUMBER, parseCsv } from './csv-read.js';
import { csvField } from './csv.js';
import { Refused } from './table-core.js';
import { shown } from './shown.js';

const isMap = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const list = (v) => (Array.isArray(v) ? v : []);
const text = (v) => (typeof v === 'string' ? v : typeof v === 'number' ? `${v}` : '');
// csvField's formula guard, also on a text that already starts with ' and then =, +, -, @, a tab or a carriage
// return: one more ' leads it, so reading back takes off exactly the ' the guard put on ('=x is written ''=x).
const guard = (t) => csvField(/^'+[=+\-@\t\r]/.test(t) ? `'${t}` : t);
// The guard undone: one leading ' before any more ' and then =, +, -, @, a tab or a carriage return.
const unguard = (t) => t.replace(/^'(?='*[=+\-@\t\r])/, '');

/** Chart `b` as CSV: a head row of the label column (axes.xTitle, else "label") and each series' label, then a row per point, CRLF line ends. */
export function chartCsv(b) {
  const axes = isMap(b.axes) ? b.axes : {};
  const labels = list(axes.xLabels);
  const series = list(b.series).filter(isMap);
  const rows = series.reduce((n, s) => Math.max(n, list(s.points).length), labels.length);
  const head = [text(axes.xTitle) || 'label', ...series.map((s) => text(s.label))].map(guard);
  const point = (p) => (typeof p === 'number' && Number.isFinite(p) ? `${p}` : '');
  const body = Array.from({ length: rows }, (_, i) => [guard(text(labels[i])), ...series.map((s) => point(list(s.points)[i]))]);
  return [head, ...body].map((r) => `${r.join(',')}\r\n`).join('');
}

/**
 * Chart `b` with its series and x labels read from CSV `csv`: the first column the labels, each other
 * column a series named by its head cell. Kind, caption and the other axes keys stay; a series whose label
 * the chart already has keeps that series' other keys. A column's values end at its first empty cell.
 * Throws Refused for a file past MAX_ROWS or MAX_CELLS, no head or series, or a value that is not a number.
 */
export function chartFromCsv(b, csv) {
  const { records, cut } = parseCsv(csv);
  if (cut !== undefined) throw new Refused(`line ${cut} and on are past the limit: a chart reads at most ${MAX_ROWS} rows and ${MAX_CELLS} cells`);
  const [head, ...rows] = records;
  if (!head || head.fields.length < 2) throw new Refused('its head row names no series: give the label column, then one column per series');
  const wide = rows.find((r) => r.fields.length > head.fields.length);
  if (wide) throw new Refused(`line ${wide.line} has ${wide.fields.length} cells, more than the head row's ${head.fields.length}`);
  const old = list(b.series).filter(isMap);
  const used = new Set();
  const series = head.fields.slice(1).map((name, j) => {
    const label = unguard(name);
    const points = [];
    let gap = null;
    for (const r of rows) {
      const cell = (r.fields[j + 1] ?? '').trim();
      const at = `line ${r.line}, column ${j + 2} ("${shown(label)}")`;
      if (cell === '') gap ??= at;
      else if (gap) throw new Refused(`${gap} is empty and a value follows it; a series ends at its first empty cell`);
      else if (!NUMBER.test(cell) || !Number.isFinite(Number(cell))) throw new Refused(`${at}: "${shown(cell)}" is not a number`);
      else points.push(Number(cell));
    }
    const was = old.find((s) => s.label === label && !used.has(s));
    if (was) used.add(was);
    return { ...was, label, points };
  });
  const labels = rows.map((r) => unguard(r.fields[0] ?? ''));
  while (labels.length && labels[labels.length - 1] === '') labels.pop();
  const { xLabels: _old, ...axes } = isMap(b.axes) ? b.axes : {};
  if (labels.length) axes.xLabels = labels;
  const next = { ...b, series };
  if (Object.keys(axes).length) next.axes = axes;
  else delete next.axes;
  return next;
}
