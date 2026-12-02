// SPDX-License-Identifier: Apache-2.0
// toLatex's data blocks: a stat, stats and a stat grid as a small tabular of label and value, a
// chart's series and a bar chart's bars as a tabular of their numbers. Each reads its fields as
// the plain-text writer does (blocks-data.js), so the word test holds it to the same words. `w.one`
// writes a string as escaped LaTeX on one line, `w.para` as paragraphs. A form gives '' when the
// block has no data; latex.js then writes the block's plain text.

import { numberText } from './number-text.js';
import { asList, fmtNum, isMap } from './util.js';

const get = (m, k) => (isMap(m) ? m[k] : undefined);
const parasOf = (parts) => parts.filter((p) => p !== '').join('\n\n');

/** A figure's display string: trimmed text, or a number's digits. */
const shown = (v) => (typeof v === 'string' ? v.trim() : typeof v === 'number' ? fmtNum(v) : '');

/** A finite number, or a string that is wholly one; else null. */
function numeric(v) {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v !== 'string' || !/^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/.test(v.trim())) return null;
  const n = Number(v.trim());
  return Number.isFinite(n) ? n : null;
}
const numbers = (v) => asList(v).map(numeric).filter((n) => n !== null);

/** A booktabs tabular of cells already written as LaTeX, with a head row when one is given. */
export function tabular(head, rows, align) {
  // A row opening with [ after \\ or a rule would be read as its option.
  const row = (r) => `${r.join(' & ').replace(/^\[/, '{}[')} \\\\`;
  const lines = ['\\toprule', ...(head ? [row(head), '\\midrule'] : []), ...rows.map(row), '\\bottomrule'];
  return `\\noindent\n\\begin{tabular}{${align}}\n${lines.join('\n')}\n\\end{tabular}`;
}

/** As the React renderer's dots: `of` a whole number 1..50, `on` whole. */
const MAX_DOTS = 50;
function whole(v) {
  const t = typeof v === 'string' ? v.trim() : v;
  return Number.isInteger(t) ? t : typeof t === 'string' && /^[+-]?\d+$/.test(t) ? Number(t) : null;
}

/** A stat's figure, `\textbf{71}/118 units (2 of 10)`, or '' when it has no value. */
function figure(m, w) {
  const value = shown(get(m, 'value'));
  if (value === '') return '';
  const denom = shown(get(m, 'denom'));
  const unit = shown(get(m, 'unit'));
  const of = whole(get(get(m, 'dots'), 'of'));
  const on = whole(get(get(m, 'dots'), 'on'));
  const dots = of !== null && of >= 1 && of <= MAX_DOTS && on !== null ? ` (${Math.min(Math.max(on, 0), of)} of ${of})` : '';
  return `\\textbf{${w.one(value)}}${denom ? `/${w.one(denom)}` : ''}${unit ? ` ${w.one(unit)}` : ''}${dots}`;
}

/** A figure's `source` as plain text writes it: a short commit, a paper or task ref, an https address; else ''. */
function sourceRef(ref) {
  if (/^commit:[0-9a-f]{7,40}$/.test(ref)) return ref.slice(0, 14);
  if (/^paper:[a-z0-9][a-z0-9-]*$/.test(ref) || /^task:[A-Za-z0-9._-]+$/.test(ref)) return ref;
  return ref.startsWith('https://') && ref.length > 8 ? ref : '';
}

/** One "Source: …" line for the given refs, each once, in first-use order. */
function sources(refs, w) {
  const seen = [...new Set(refs.map(sourceRef).filter((r) => r !== ''))];
  return seen.length ? `${seen.length > 1 ? 'Sources' : 'Source'}: ${seen.map(w.one).join(', ')}` : '';
}

export function stat(b, w) {
  const fig = figure(b, w);
  if (fig === '') return '';
  const spark = numbers(get(b, 'spark'));
  return parasOf([
    tabular(null, [[w.one(shown(get(b, 'label'))), fig]], 'll'),
    w.para(shown(get(b, 'body'))),
    spark.length ? `Trend: ${spark.map(fmtNum).join(', ')}` : '',
    sources([shown(get(b, 'source'))], w),
  ]);
}

/** stats and stat-grid: a row of label, figure and (when any item has one) body per item. */
export function stats(b, w) {
  const items = asList(get(b, 'items')).filter(isMap);
  if (!items.length) return '';
  const notes = items.map((it) => shown(get(it, 'body')));
  const noted = notes.some((n) => n !== '');
  const rows = items.map((it, i) => [w.one(shown(get(it, 'label'))), figure(it, w), ...(noted ? [w.one(notes[i])] : [])]);
  const dflt = shown(get(b, 'sourceDefault'));
  const refs = items.filter((it) => shown(get(it, 'value')) !== '').map((it) => shown(get(it, 'source')) || dflt);
  return parasOf([tabular(null, rows, noted ? 'llp{0.4\\linewidth}' : 'll'), sources(refs, w)]);
}

/** A chart: its caption and kind, then a row per x position, a column per series. */
export function chart(b, w) {
  const series = asList(get(b, 'series'))
    .map((s) => ({ label: shown(get(s, 'label')), points: numbers(get(s, 'points')) }))
    .filter((s) => s.points.length)
    .map((s, i) => ({ ...s, label: s.label || `series ${i + 1}` }));
  if (!series.length) return '';
  const kind = shown(get(b, 'kind')) === 'bars' ? 'bar chart' : 'line chart';
  const caption = shown(get(b, 'caption'));
  const xLabels = asList(get(get(b, 'axes'), 'xLabels')).map(shown);
  const n = series.reduce((m, s) => Math.max(m, s.points.length), 0);
  const rows = Array.from({ length: n }, (_, i) => [w.one(xLabels[i] || numberText(i + 1)), ...series.map((s) => (i < s.points.length ? fmtNum(s.points[i]) : ''))]);
  const title = caption ? `\\textbf{${w.one(caption)}} (${kind})` : kind.charAt(0).toUpperCase() + kind.slice(1);
  return parasOf([title, tabular(['', ...series.map((s) => w.one(s.label))], rows, `l${'r'.repeat(series.length)}`)]);
}

/** A bar chart: a row of label and value per bar. */
export function barChart(b, w) {
  const bars = asList(get(b, 'bars')).filter(isMap);
  if (!bars.length) return '';
  return tabular(null, bars.map((bar) => [w.one(shown(get(bar, 'label'))), fmtNum(numeric(get(bar, 'value')) ?? 0)]), 'lr');
}
