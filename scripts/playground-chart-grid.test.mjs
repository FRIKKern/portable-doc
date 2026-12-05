// The playground's chart grid: a column per series, a row per point; every edit gives a chart that
// validates, a value that is not a number is refused, and an edit is one replacement Undo takes back.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { setBlock } from './playground/block-form.js';
import { addRow, addSeries, chartGridOf, removeRow, removeSeries, setAxis, setKind, setRowLabel, setSeriesLabel, setValue } from './playground/chart-grid.js';

const base = () => ({ type: 'chart', id: 'tides', kind: 'line', caption: 'High water', axes: { xLabels: ['Mon', 'Tue', 'Wed'] }, series: [{ label: 'Bergen', points: [1.2, 1.4, 1.1] }, { label: 'Oslo', points: [0.3, 0.4, 0.2] }] });
const textOf = (block) => JSON.stringify({ title: 'Tides', blocks: [block] }, null, 2);
const valid = (block) => {
  assert.equal(block.error, undefined, block.error);
  assert.deepEqual(validate({ title: 'Tides', blocks: [block] }), { ok: true });
  return block;
};

test('a two-series line chart opens as a grid with two series columns and a row per point', () => {
  const series = [{ label: 'Bergen', cells: ['1.2', '1.4', '1.1'] }, { label: 'Oslo', cells: ['0.3', '0.4', '0.2'] }];
  assert.deepEqual(chartGridOf(base()), { kind: 'line', axes: { min: '', max: '' }, labels: ['Mon', 'Tue', 'Wed'], series, rows: 3 });
  assert.deepEqual(chartGridOf({ type: 'chart', series: [{ label: 'a', points: [1] }, { points: [1, 2] }] }).series[0].cells, ['1', '']);
  assert.ok(chartGridOf({ type: 'chart', series: [{ points: [{ y: 1 }] }] }).error, 'points that are not numbers are left to the JSON');
  assert.ok(chartGridOf({ type: 'table', rows: [] }).error);
});

test('editing a value writes that number alone, read as table sort --numeric reads one', () => {
  const want = base();
  want.series[1].points[2] = 0.25;
  assert.deepEqual(valid(setValue(base(), 1, 2, ' 0.25 ')), want);
  assert.equal(valid(setValue({ type: 'chart', series: [{ label: 'a', points: [1] }, { label: 'b', points: [1, 2] }] }, 0, 1, '7')).series[0].points[1], 7, 'a short series is filled to the row');
});

test('"abc" in a value cell is refused and nothing is written', () => {
  assert.deepEqual(setValue(base(), 0, 0, 'abc'), { error: '"abc" is not a number' });
  assert.deepEqual(setValue(base(), 0, 0, ''), { error: '"" is not a number' });
  assert.deepEqual(setValue(base(), 5, 0, '1'), { error: 'no such cell' });
  assert.deepEqual(setBlock(textOf(base()), '/blocks/0', (b) => setValue(b, 0, 0, 'abc'), undefined, 'the value'), { error: '"abc" is not a number' });
});

test('adding a series column adds a named series with a point per row; removing one drops it', () => {
  const added = valid(addSeries(base(), 1));
  assert.deepEqual(added.series[2], { label: 'Series 3', points: [0, 0, 0] });
  assert.deepEqual(chartGridOf(added).series.map((s) => s.label), ['Bergen', 'Oslo', 'Series 3']);
  assert.deepEqual(valid(setSeriesLabel(added, 2, 'Tromsø')).series[2].label, 'Tromsø');
  assert.deepEqual(valid(removeSeries(base(), 0)).series, [base().series[1]]);
});

test('adding and removing a row moves the point in every series and its x label', () => {
  const added = valid(addRow(base(), 0));
  assert.deepEqual(added.axes.xLabels, ['Mon', '', 'Tue', 'Wed']);
  assert.deepEqual(added.series.map((s) => s.points), [[1.2, 0, 1.4, 1.1], [0.3, 0, 0.4, 0.2]]);
  assert.deepEqual(valid(setRowLabel(added, 1, 'Sun')).axes.xLabels, ['Mon', 'Sun', 'Tue', 'Wed']);
  assert.deepEqual(valid(removeRow(base(), 0)).series[0].points, [1.4, 1.1]);
  assert.deepEqual(removeRow(base(), 0).axes.xLabels, ['Tue', 'Wed']);
  assert.equal(valid(addRow({ type: 'chart', series: [{ label: 'a', points: [1] }] }, 0)).axes, undefined, 'a chart without x labels gets none');
});

test('switching kind to bars keeps the data; the axis bounds are numbers or dropped', () => {
  assert.deepEqual(valid(setKind(base(), 'bars')), { ...base(), kind: 'bars' });
  assert.ok(setKind(base(), 'pie').error);
  assert.deepEqual(valid(setAxis(base(), 'min', '0')).axes, { xLabels: ['Mon', 'Tue', 'Wed'], min: 0 });
  assert.deepEqual(setAxis(base(), 'max', 'high'), { error: '"high" is not a number' });
  assert.equal(valid(setAxis({ type: 'chart', axes: { min: 0 }, series: [] }, 'min', '')).axes, undefined, 'an empty axes object is dropped');
});

test('a value edit is one replacement in the JSON text, and putting the old text back (Undo) restores the value', () => {
  const text = textOf(base());
  const done = setBlock(text, '/blocks/0', (b) => setValue(b, 0, 1, '9'), undefined, 'the value');
  assert.equal(done.error, undefined, done.error);
  assert.equal(JSON.parse(done.text).blocks[0].series[0].points[1], 9);
  assert.deepEqual(validate(JSON.parse(done.text)), { ok: true });
  const undone = done.text.slice(0, done.start) + text.slice(done.start, done.end) + done.text.slice(done.start + done.replacement.length);
  assert.equal(undone, text);
  assert.equal(chartGridOf(JSON.parse(undone).blocks[0]).series[0].cells[1], '1.4');
});
