// The playground's chart grid, its pure part: a chart block as a grid, each series a column (its
// label the head) and each point a row (axes.xLabels first), and each edit done on the block's JSON:
// a value, a label, a row or series added or removed, the kind, the axes' min and max. A value is a
// number as `table sort --numeric` reads one, or refused. Each edit returns a new block or { error }.

import { numberOf } from '../../packages/cli/table-core.js';

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
/** The kinds the renderers draw; any other kind draws a line. */
export const KINDS = ['line', 'bars'];
const AXES = ['min', 'max'];

const seriesOf = (block) => (Array.isArray(block.series) ? block.series : []);
const axesOf = (block) => (isMap(block.axes) ? block.axes : {});
const labelsOf = (block) => (Array.isArray(axesOf(block).xLabels) ? axesOf(block).xLabels : []);
const pointsOf = (s) => (Array.isArray(s.points) ? s.points : []);
const pad = (list, n, fill) => Array.from({ length: Math.max(n, list.length) }, (_, i) => (Object.hasOwn(list, i) ? list[i] : fill));

/** The grid of a chart block, every value as text: { kind, axes: { min, max }, labels, series: [{ label, cells }], rows }, or { error }. */
export function chartGridOf(block) {
  if (!isMap(block) || block.type !== 'chart') return { error: 'not a chart' };
  if (block.series !== undefined && !Array.isArray(block.series)) return { error: 'its series is not a list; edit it in the JSON' };
  if (block.axes !== undefined && !isMap(block.axes)) return { error: 'its axes is not an object; edit it in the JSON' };
  const series = seriesOf(block);
  if (!series.every((s) => isMap(s) && (s.points === undefined || (Array.isArray(s.points) && s.points.every((p) => typeof p === 'number'))))) {
    return { error: 'a series holds more than a list of numbers; edit it in the JSON' };
  }
  const labels = labelsOf(block);
  const rows = series.reduce((n, s) => Math.max(n, pointsOf(s).length), labels.length);
  const text = (v) => (v === undefined || v === null ? '' : String(v));
  return {
    kind: typeof block.kind === 'string' ? block.kind : 'line',
    axes: Object.fromEntries(AXES.map((k) => [k, text(axesOf(block)[k])])),
    labels: pad(labels, rows, '').map(text),
    series: series.map((s) => ({ label: text(s.label), cells: pad(pointsOf(s), rows, undefined).map(text) })),
    rows,
  };
}

const withGrid = (block, fn) => {
  const grid = chartGridOf(block);
  return grid.error ? grid : fn(grid);
};
// `block` with `axes`, the key dropped when empty; with x labels, dropped when every one is empty.
const withAxes = (block, axes) => {
  const { axes: _old, ...rest } = block;
  return Object.keys(axes).length ? { ...block, axes } : rest;
};
const withLabels = (block, labels) => {
  const { xLabels: _old, ...rest } = axesOf(block);
  return withAxes(block, labels.some((l) => l !== '') ? { ...rest, xLabels: labels } : rest);
};
const withSeries = (block, series) => ({ ...block, series });

/** `block` with series `s`'s value at row `r` the number `text` means, or { error } when it is not one. */
export const setValue = (block, s, r, text) => withGrid(block, (grid) => {
  if (!Object.hasOwn(grid.series, s) || !Object.hasOwn(grid.labels, r)) return { error: 'no such cell' };
  const n = numberOf(text);
  if (n === null) return { error: `"${text}" is not a number` };
  return withSeries(block, seriesOf(block).map((x, i) => (i === s ? { ...x, points: pad(pointsOf(x), r + 1, 0).map((p, j) => (j === r ? n : p)) } : x)));
});

/** `block` with row `r`'s x label `text`. */
export const setRowLabel = (block, r, text) => withGrid(block, (grid) => (Object.hasOwn(grid.labels, r) ? withLabels(block, grid.labels.map((l, i) => (i === r ? text : l))) : { error: 'no such row' }));

/** `block` with series `s` named `text`. */
export const setSeriesLabel = (block, s, text) => withGrid(block, (grid) => (Object.hasOwn(grid.series, s) ? withSeries(block, seriesOf(block).map((x, i) => (i === s ? { ...x, label: text } : x))) : { error: 'no such series' }));

/** `block` with a row after row `r` (-1: first): 0 in every series, an empty x label. */
export function addRow(block, r) {
  return withGrid(block, (grid) => {
    const at = Math.min(Math.max(r + 1, 0), grid.rows);
    const insert = (list, fill) => {
      const next = pad(list, grid.rows, fill);
      next.splice(at, 0, fill);
      return next;
    };
    const next = withSeries(block, seriesOf(block).map((x) => ({ ...x, points: insert(pointsOf(x), 0) })));
    return labelsOf(block).length ? withLabels(next, insert(grid.labels, '')) : next;
  });
}

/** `block` without row `r`: its point in every series and its x label. */
export function removeRow(block, r) {
  return withGrid(block, (grid) => {
    if (!Object.hasOwn(grid.labels, r)) return { error: 'no such row' };
    const drop = (list) => list.filter((_, i) => i !== r);
    const next = withSeries(block, seriesOf(block).map((x) => ({ ...x, points: drop(pointsOf(x)) })));
    return labelsOf(block).length ? withLabels(next, drop(grid.labels)) : next;
  });
}

/** `block` with a series after series `s` (-1: first), named "Series n" and 0 in every row. */
export function addSeries(block, s) {
  return withGrid(block, (grid) => {
    const at = Math.min(Math.max(s + 1, 0), grid.series.length);
    const series = [...seriesOf(block)];
    series.splice(at, 0, { label: `Series ${series.length + 1}`, points: Array.from({ length: grid.rows }, () => 0) });
    return withSeries(block, series);
  });
}

/** `block` without series `s`. */
export const removeSeries = (block, s) => withGrid(block, (grid) => (Object.hasOwn(grid.series, s) ? withSeries(block, seriesOf(block).filter((_, i) => i !== s)) : { error: 'no such series' }));

/** `block` drawn as `kind` (line or bars); its data stays. */
export const setKind = (block, kind) => withGrid(block, () => (KINDS.includes(kind) ? { ...block, kind } : { error: `kind is ${KINDS.join(' or ')}, not ${kind}` }));

/** `block` with axis bound `key` (min or max) set to the number `text` means; empty drops it. */
export function setAxis(block, key, text) {
  return withGrid(block, () => {
    if (!AXES.includes(key)) return { error: `no axis field ${key}` };
    const { [key]: _old, ...rest } = axesOf(block);
    if (text.trim() === '') return withAxes(block, rest);
    const n = numberOf(text);
    return n === null ? { error: `"${text}" is not a number` } : withAxes(block, { ...rest, [key]: n });
  });
}
