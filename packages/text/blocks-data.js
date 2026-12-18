// SPDX-License-Identifier: Apache-2.0
// Data blocks: stats, charts, heatmaps, comparisons, gauges, routes, tables
// and sheets. A picture turns into its numbers: a small table or list.

import { numberText, stringOf } from './number-text.js';
import { asList, cellWidth, fmtNum, isMap, maxOf, paras, parasOf, str, tableOut } from './util.js';
import { titled } from './blocks-layout.js';
import { fieldOf, itemOf, readField, readItem } from './read-aliases.js';
import { routeCaption, routeStats } from './route-stats.js';

const get = (m, k) => (isMap(m) ? m[k] : undefined);

/** A figure's display string: trimmed text, or a number's digits. */
function shown(v) {
  if (typeof v === 'string') return v.trim();
  return typeof v === 'number' ? fmtNum(v) : '';
}

/** Mirrors React's dataviz range: 0, or a magnitude from 1e-100 to 1e100. */
const drawable = (v) => v === 0 || (Math.abs(v) >= 1e-100 && Math.abs(v) <= 1e100);

// A whole string that is one number: digits with an optional point and more, or a point and digits, then an
// optional exponent. Written with the point and its digits as one optional group, not as \d+\.?\d*, whose two
// digit runs split a long run of digits at every place when the string does not end there: a square.
const NUMBER = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/;

/** A drawable number, or a string that is wholly one; else null. */
function numeric(v) {
  if (typeof v === 'number') return drawable(v) ? v : null;
  if (typeof v !== 'string' || !NUMBER.test(v.trim())) return null;
  const n = Number(v.trim());
  return drawable(n) ? n : null;
}

const numbers = (v) => asList(v).map(numeric).filter((n) => n !== null);
const noData = (kind) => `${kind} — no data`;
const one = (ctx, s) => ctx.text(s, { oneLine: true });

/**
 * util's tableOut, written in time linear in the table it writes. A row may stop short: the cells it
 * lacks are blank, as tableOut fills them. A plain-text line ends trimmed, so a line is written only to
 * its last cell with more than blanks in it, and that cell, left-aligned, is not padded; `right` is
 * looked up in a set, not searched once a cell. tableOut pads every row to the widest and searches
 * `right` at each cell: a square on a chart, heatmap or table with one long row (or column) and many
 * short ones.
 *
 * With `maxWidth`, plain text only: null as soon as a line is wider than it, the table unwritten. A
 * line's padding and gaps are runs of spaces, each space a character of its own but the first of a
 * run, which a character before it may take in; so a line with more such spaces than `maxWidth` and
 * its runs is too wide unwritten, and a line written is no more than `maxWidth` spaces of padding.
 */
function linearTable(head, rows, md, right = [], maxWidth = 0) {
  const n = maxOf(rows.map((r) => r.length), head?.length ?? 0);
  if (n === 0) return '';
  const toRight = new Set(right);
  const fillCell = (c) => (c ?? '').replace(/\s+/g, (s) => (s.includes('\n') ? (md ? '<br>' : ' ') : s));
  const fill = (r, len) => Array.from({ length: len }, (_, i) => fillCell(r[i]));
  if (md) {
    const row = (r) => `| ${r.map((c) => c.replace(/\|/g, '\\|')).join(' | ')} |`.replace(/ +(\|?)/g, (s, bar) => (bar && s.length > 2 ? ' |' : s));
    const rule = Array.from({ length: n }, (_, i) => (toRight.has(i) ? '---:' : '---'));
    return [row(fill(head && head.length ? head : [], n)), `| ${rule.join(' | ')} |`, ...rows.map((r) => row(fill(r, n)))].join('\n');
  }
  const h = head && head.length ? fill(head, head.length) : null;
  const body = rows.map((r) => fill(r, r.length));
  const all = h ? [h, ...body] : body;
  const widths = new Array(n).fill(0);
  for (const r of all) for (let i = 0; i < r.length; i++) widths[i] = Math.max(widths[i], cellWidth(r[i]));
  const gap = (c, i) => widths[i] - cellWidth(c);
  const pad = (c, i) => ' '.repeat(gap(c, i));
  const line = (r) => {
    let k = r.length - 1;
    while (k >= 0 && r[k].trimEnd() === '') k--;
    if (maxWidth) {
      let spaces = toRight.has(k) ? gap(r[k], k) : 0;
      for (let i = 0; i < k; i++) spaces += gap(r[i], i) + 2;
      if (spaces - (k + 1) > maxWidth) return null;
    }
    const out = r
      .slice(0, k + 1)
      .map((c, i) => (toRight.has(i) ? pad(c, i) + c : i < k ? c + pad(c, i) : c))
      .join('  ')
      .trimEnd();
    return maxWidth && cellWidth(out) > maxWidth ? null : out;
  };
  const out = [];
  for (const r of all) {
    const l = line(r);
    if (l === null) return null;
    out.push(l);
    if (r === h) {
      // The rule is dashes and spaces, each one cell wide.
      if (maxWidth && widths.reduce((a, w) => a + Math.max(w, 1) + 2, -2) > maxWidth) return null;
      out.push(widths.map((w) => '-'.repeat(Math.max(w, 1))).join('  '));
    }
  }
  return out.join('\n');
}

/* ── provenance: a figure's `source` ref (commit:, paper:, task:, https://) ── */

/**
 * `s` without its trailing slashes, as `s.replace(/\/+$/, '')` gives it, by a walk back from the end:
 * that regex retries from each slash of a long run in the middle of a ref, a square on a hostile one.
 */
function dropTrailingSlashes(s) {
  let end = s.length;
  while (end > 0 && s.charCodeAt(end - 1) === 47) end--;
  return s.slice(0, end);
}

function sourceRef(ref) {
  if (typeof ref !== 'string') return null;
  if (/^commit:[0-9a-f]{7,40}$/.test(ref)) return { raw: ref, label: ref.slice(0, 14), href: null };
  if (/^paper:[a-z0-9][a-z0-9-]*$/.test(ref) || /^task:[A-Za-z0-9._-]+$/.test(ref)) return { raw: ref, label: ref, href: null };
  if (ref.startsWith('https://') && ref.length > 8) return { raw: ref, label: dropTrailingSlashes(ref.slice('https://'.length)), href: ref };
  return null;
}

/** One "Source: …" line for the datum-bearing items, deduped in first-use order. */
function sources(ctx, items, dflt, isDatum) {
  const seen = new Map();
  // Each ref is read once: many items falling back to one long default read it once, not once each.
  const read = new Map();
  for (const it of items) {
    if (!isDatum(it)) continue;
    const s = shown(get(it, 'source')) || dflt;
    if (!read.has(s)) read.set(s, sourceRef(s));
    const ref = read.get(s);
    if (ref && !seen.has(ref.raw)) seen.set(ref.raw, ref);
  }
  if (!seen.size) return '';
  const refs = [...seen.values()].map((r) => (r.href === null ? one(ctx, r.label) : ctx.md ? ctx.link(one(ctx, r.label), r.href) : r.href));
  return `${refs.length > 1 ? 'Sources' : 'Source'}: ${refs.join(' · ')}`;
}

/* ── stat / stats ── */

/** Mirrors the React renderer's dots rule: `of` a whole number 1..50, `on` whole. */
const MAX_DOTS = 50;
function wholeNum(v) {
  const t = typeof v === 'string' ? v.trim() : v;
  return Number.isInteger(t) ? t : typeof t === 'string' && /^[+-]?\d+$/.test(t) ? +t : null;
}

/** "71/118 units — label (2 of 10)", the number in bold. */
function statHead(m, ctx) {
  const value = shown(get(m, 'value'));
  if (value === '') return '';
  const denom = shown(get(m, 'denom'));
  const unit = shown(get(m, 'unit'));
  const figure = ctx.bold(one(ctx, value)) + (denom ? `/${one(ctx, denom)}` : '') + (unit ? ` ${one(ctx, unit)}` : '');
  const dots = get(m, 'dots');
  const of = wholeNum(get(dots, 'of'));
  const on = wholeNum(get(dots, 'on'));
  const dotsText = of !== null && of >= 1 && of <= MAX_DOTS && on !== null ? ` (${Math.min(Math.max(on, 0), of)} of ${of})` : '';
  const label = shown(get(m, 'label'));
  return figure + (label ? ` — ${one(ctx, label)}` : '') + dotsText;
}

function stat(b, ctx) {
  const head = statHead(b, ctx);
  if (head === '') return noData('stat');
  const spark = numbers(get(b, 'spark'));
  return paras(
    head,
    ctx.text(shown(get(b, 'body'))),
    spark.length ? `Trend: ${spark.map(fmtNum).join(', ')}` : '',
    sources(ctx, [b], '', () => true),
  );
}

function stats(b, ctx) {
  const items = asList(get(b, 'items')).filter(isMap);
  if (!items.length) return noData('stats');
  const rows = items.map((it) => {
    const body = shown(get(it, 'body'));
    return { head: [statHead(it, ctx) || noData('stat'), body && one(ctx, body)].filter(Boolean).join(': ') };
  });
  return paras(ctx.list(rows), sources(ctx, items, shown(get(b, 'sourceDefault')), (it) => shown(get(it, 'value')) !== ''));
}

/* ── duel, lineage ── */

function duel(b, ctx) {
  const a = shown(get(b, 'legendA'));
  const z = shown(get(b, 'legendB'));
  const rows = asList(get(b, 'rows'))
    .filter(isMap)
    .filter((r) => ['label', 'valueA', 'valueB'].some((k) => shown(get(r, k)) !== ''));
  if (!rows.length || a === '' || z === '') return noData('duel');
  const withUnit = (r, k) => [shown(get(r, k)), shown(get(r, 'unit'))].filter(Boolean).join(' ');
  const hasDelta = rows.some((r) => shown(get(r, 'delta')) !== '');
  const head = ['', a, z, ...(hasDelta ? ['Change'] : [])].map((s) => one(ctx, s));
  const body = rows.map((r) => [shown(get(r, 'label')), withUnit(r, 'valueA'), withUnit(r, 'valueB'), ...(hasDelta ? [shown(get(r, 'delta'))] : [])].map((s) => one(ctx, s)));
  const isDatum = (r) => shown(get(r, 'valueA')) !== '' || shown(get(r, 'valueB')) !== '';
  return paras(tableOut(head, body, ctx.md), sources(ctx, rows, shown(get(b, 'sourceDefault')), isDatum));
}

function lineage(b, ctx) {
  const nodes = asList(get(b, 'nodes'))
    .filter(isMap)
    .filter((n) => ['overline', 'title', 'body', 'value'].some((k) => shown(get(n, k)) !== ''));
  if (!nodes.length) return noData('lineage');
  const items = nodes.map((n) => {
    const title = titled(ctx, shown(get(n, 'title')));
    const over = shown(get(n, 'overline'));
    const head = title ? title + (over ? ` (${one(ctx, over)})` : '') : one(ctx, over);
    const value = shown(get(n, 'value'));
    const datum = value && [value, shown(get(n, 'unit'))].filter(Boolean).join(' ');
    return { head: [head, one(ctx, datum), one(ctx, shown(get(n, 'body')))].filter(Boolean).join(' — ') };
  });
  return paras(ctx.list(items, { ordered: true }), sources(ctx, nodes, shown(get(b, 'sourceDefault')), (n) => shown(get(n, 'value')) !== ''));
}

/* ── heatmap ── */

/** A heatmap figure as the React renderer shows it (dataviz.ts fmt): a whole number in full, any other to one decimal. */
export const heatNum = (v) => (Number.isInteger(v) ? numberText(v, 'whole') : numberText(v, 1));

/** Over this many columns, a heatmap with fewer rows than columns is written turned, its columns as rows. */
const HEAT_COLS = 20;
export const HEAT_TURNED = 'Turned for reading: each row here is a column of the heatmap.';

/**
 * A heatmap as the table every text writer writes, in plain strings: `head` (a blank corner over the
 * row labels, the column labels, Σ with marginals), `body` (each row's label, values and total, then
 * a Σ row of the column totals), `gutter` when the first column holds labels, and `turned` when it
 * had more than 20 columns and fewer rows, so its columns are rows here. Null when it has no cells.
 */
export function heatmapTable(b) {
  const t = heatmapRows(b);
  if (!t) return null;
  const len = t.head.length;
  return { ...t, body: t.body.map((r) => Array.from({ length: len }, (_, j) => r[j] ?? '')) };
}

/** heatmapTable with each row stopping after its last cell: the blanks past it are left out. */
function heatmapRows(b) {
  const grid = asList(get(b, 'cells'))
    .map((row) => asList(row).map((v) => numeric(v) ?? 0))
    .filter((row) => row.length);
  if (!grid.length) return null;
  const rowLabels = asList(get(b, 'rowLabels')).map(shown);
  const colLabels = asList(get(b, 'colLabels')).map(shown);
  const marginals = get(b, 'marginals') === true;
  const cols = maxOf(grid.map((r) => r.length));
  const turned = cols > HEAT_COLS && grid.length < cols;
  const gutter = rowLabels.length > 0 || marginals || turned;
  const head = [...(gutter ? [''] : []), ...Array.from({ length: cols }, (_, j) => colLabels[j] ?? numberText(j + 1)), ...(marginals ? ['Σ'] : [])];
  const sum = (xs) => xs.reduce((a, v) => a + v, 0);
  const body = grid.map((row, i) => [
    ...(gutter ? [rowLabels[i] ?? (turned ? numberText(i + 1) : '')] : []),
    ...row.map(heatNum),
    ...(marginals ? [...Array.from({ length: cols - row.length }, () => ''), heatNum(sum(row))] : []),
  ]);
  if (marginals) {
    const colSums = Array.from({ length: cols }, (_, j) => sum(grid.map((r) => r[j] ?? 0)));
    body.push(['Σ', ...colSums.map(heatNum), heatNum(sum(colSums))]);
  }
  if (!turned) return { head, body, gutter, turned };
  // Turned: row j holds each row's cell j, as far as the last row that has one.
  const flipped = head.map((h) => [h]);
  body.forEach((r, i) =>
    r.forEach((c, j) => {
      while (flipped[j].length < i + 1) flipped[j].push('');
      flipped[j].push(c);
    }),
  );
  return { head: flipped[0], body: flipped.slice(1), gutter, turned };
}

/** The column indexes of a plain-text table cut into bands that each fit `max` cells, the label column first in each. */
function heatBands(all, gutter, max) {
  const w = all[0].map(() => 0);
  for (const r of all) for (let j = 0; j < r.length; j++) w[j] = Math.max(w[j], cellWidth(r[j]));
  const lead = gutter ? [0] : [];
  const start = gutter ? w[0] : -2;
  const out = [];
  let band = [];
  let used = start;
  for (let j = lead.length; j < w.length; j++) {
    if (band.length && used + 2 + w[j] > max) {
      out.push(band);
      band = [];
      used = start;
    }
    band.push(j);
    used += 2 + w[j];
  }
  return [...out, band].map((cols) => [...lead, ...cols]);
}

function heatmap(b, ctx) {
  const t = heatmapRows(b);
  if (!t) return noData('heatmap');
  const head = t.head.map((s) => one(ctx, s));
  const body = t.body.map((r) => r.map((s) => one(ctx, s)));
  // Plain text with a width: a grid wider than it is cut into bands of columns, each with the row labels.
  // The whole grid is not written to learn that: it is null as soon as a line is too wide.
  let table = linearTable(head, body, ctx.md, [], !ctx.md && ctx.width ? ctx.width : 0);
  if (table === null) {
    // A band is the label column, if any, then a run of columns; a row gives the part of the run it reaches.
    const pick = (r, cols) => [...(t.gutter ? [r[0]] : []), ...r.slice(cols[t.gutter ? 1 : 0], cols[cols.length - 1] + 1)];
    table = parasOf(heatBands([head, ...body], t.gutter, ctx.width).map((cols) => linearTable(pick(head, cols), body.map((r) => pick(r, cols)), false)));
  }
  return paras(t.turned ? HEAT_TURNED : '', table);
}

/* ── chart: its title, then the series as a table ── */

function chart(b, ctx) {
  const series = asList(get(b, 'series'))
    .map((s) => ({ label: shown(get(s, 'label')), points: numbers(get(s, 'points')) }))
    .filter((s) => s.points.length)
    .map((s, i) => ({ ...s, label: s.label || `series ${i + 1}` }));
  if (!series.length) return noData('chart');
  const kind = shown(get(b, 'kind')) === 'bars' ? 'bar chart' : 'line chart';
  const caption = shown(get(b, 'caption'));
  const xLabels = asList(get(get(b, 'axes'), 'xLabels')).map(shown);
  const n = maxOf(series.map((s) => s.points.length));
  const head = ['', ...series.map((s) => s.label)].map((s) => one(ctx, s));
  // Row i runs to the last series with a point i; the blanks past it are left out.
  const last = new Array(n).fill(-1);
  series.forEach((s, j) => (last[s.points.length - 1] = j));
  for (let i = n - 2; i >= 0; i--) last[i] = Math.max(last[i], last[i + 1]);
  const rows = Array.from({ length: n }, (_, i) => [
    one(ctx, xLabels[i] || numberText(i + 1)),
    ...Array.from({ length: last[i] + 1 }, (_, j) => (i < series[j].points.length ? fmtNum(series[j].points[i]) : '')),
  ]);
  const title = caption ? `${ctx.bold(one(ctx, caption))} (${kind})` : capitalizeFirst(kind);
  return paras(title, linearTable(head, rows, ctx.md));
}

const capitalizeFirst = (s) => s.charAt(0).toUpperCase() + s.slice(1);

/* ── proportional bars: gauge-list, bar-chart, criteria-progress ── */

function gaugeRows(b) {
  const mode = shown(get(b, 'mode')).toLowerCase();
  const share = mode === 'share' || (mode !== 'count' && isMap(b) && 'rows' in b && !('snapshot' in b));
  if (share) {
    const items = asList(get(b, 'rows')).filter(isMap);
    const total = items.reduce((a, it) => a + (numeric(get(it, 'value')) ?? 0), 0);
    const max = numeric(get(b, 'max'));
    const denom = max !== null && max > 0 ? max : total > 0 ? total : 1;
    return items.map((it) => {
      const prop = Math.min(Math.max((numeric(get(it, 'value')) ?? 0) / denom, 0), 1);
      return [shown(get(it, 'label')), `${Math.round(prop * 100)}%`, shown(get(it, 'note'))];
    });
  }
  const groupBy = shown(get(b, 'groupBy')) || 'status';
  if (groupBy === 'epic') return 'epic';
  const counts = new Map();
  for (const r of asList(get(b, 'snapshot')).filter(isMap)) {
    const raw = shown(get(r, groupBy));
    const key = raw === '' ? '(none)' : groupBy === 'priority' ? `P${raw}` : raw;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return [...counts.entries()]
    .sort((x, y) => (x[1] !== y[1] ? y[1] - x[1] : x[0] < y[0] ? -1 : x[0] > y[0] ? 1 : 0))
    .map(([label, count]) => [label, numberText(count), '']);
}

function gaugeList(b, ctx) {
  const title = titled(ctx, shown(get(b, 'title')));
  const rows = gaugeRows(b);
  if (rows === 'epic') return paras(title, 'groupBy "epic" is unbacked here — needs the epic resolver');
  if (!rows.length) return noData('gauge-list');
  const items = rows.map(([label, digit, note]) => ({ head: one(ctx, `${label}: ${digit}${note ? ` — ${note}` : ''}`) }));
  return paras(title, ctx.list(items));
}

function barChart(b, ctx) {
  const bars = asList(get(b, 'bars')).filter(isMap);
  if (!bars.length) return noData('bar-chart');
  return ctx.list(bars.map((bar) => ({ head: one(ctx, `${shown(get(bar, 'label'))}: ${fmtNum(numeric(get(bar, 'value')) ?? 0)}`) })));
}

function criteriaProgress(b, ctx) {
  let rows = asList(get(b, 'rows')).filter(isMap);
  if (!rows.length) return noData('criteria-progress');
  const count = (r, k) => numeric(get(r, k)) ?? 0;
  if (get(b, 'detail') === 'total') {
    rows = [{ label: 'Total', met: rows.reduce((a, r) => a + count(r, 'met'), 0), total: rows.reduce((a, r) => a + count(r, 'total'), 0) }];
  }
  return ctx.list(rows.map((r) => ({ head: one(ctx, `${shown(get(r, 'label'))}: ${fmtNum(count(r, 'met'))}/${fmtNum(count(r, 'total'))}`) })));
}

// A route is its caption, then its stats: one line in plain text, a two-column table in Markdown
// (route-stats.js). The map is dropped: its polyline is never written, nor made a link.
function route(b, ctx) {
  const stats = routeStats(b, ctx.state?.lang);
  const caption = routeCaption(b);
  if (!stats.length && !caption) return noData('route');
  const head = caption && ctx.start(ctx.md ? ctx.bold(one(ctx, caption)) : one(ctx, caption));
  if (!stats.length) return head;
  if (ctx.md) return paras(head, tableOut(stats[0].map((s) => one(ctx, s)), stats.slice(1).map((r) => r.map((s) => one(ctx, s))), true));
  const line = one(ctx, stats.map(([, v]) => v).join(' · '));
  return head ? `${head}\n${line}` : ctx.start(line);
}

/* ── tables ── */

/** A Fenwick tree over `n` places: add at a place, sum the places before one. */
function fenwick(n) {
  const t = new Array(n + 1).fill(0);
  return {
    add(i, v) {
      for (i++; i <= n; i += i & -i) t[i] += v;
    },
    sum(i) {
      let s = 0;
      for (; i > 0; i -= i & -i) s += t[i];
      return s;
    },
  };
}

/**
 * A segment tree over `n` columns, each a count from 0: add to a run of them, read one, and find the
 * nearest at or after (or before) a column that is 0. A node's `low` is its least count, its own
 * `add` included; an `add` holds for every column under the node.
 */
function countTree(n) {
  const size = Math.max(n, 1);
  const low = new Array(4 * size).fill(0);
  const add = new Array(4 * size).fill(0);
  const put = (l, r, v, node, lo, hi) => {
    if (r < lo || hi < l) return;
    if (l <= lo && hi <= r) {
      low[node] += v;
      add[node] += v;
      return;
    }
    const mid = (lo + hi) >> 1;
    put(l, r, v, 2 * node, lo, mid);
    put(l, r, v, 2 * node + 1, mid + 1, hi);
    low[node] = Math.min(low[2 * node], low[2 * node + 1]) + add[node];
  };
  // The first column from `c` on (`step` 1) or back (`step` -1) whose count is 0, else -1.
  const zero = (c, step, node, lo, hi, above) => {
    if ((step > 0 ? hi < c : lo > c) || low[node] + above > 0) return -1;
    if (lo === hi) return lo;
    const mid = (lo + hi) >> 1;
    const below = above + add[node];
    const left = () => zero(c, step, 2 * node, lo, mid, below);
    const right = () => zero(c, step, 2 * node + 1, mid + 1, hi, below);
    const found = step > 0 ? left() : right();
    return found >= 0 ? found : step > 0 ? right() : left();
  };
  return {
    add: (l, r, v) => put(l, Math.min(r, size - 1), v, 1, 0, size - 1),
    get(c) {
      let [node, lo, hi, sum] = [1, 0, size - 1, 0];
      for (;;) {
        sum += add[node];
        if (lo === hi) return sum;
        const mid = (lo + hi) >> 1;
        [node, lo, hi] = c <= mid ? [2 * node, lo, mid] : [2 * node + 1, mid + 1, hi];
      }
    },
    next: (c) => zero(c, 1, 1, 0, size - 1, 0),
    prev: (c) => zero(c, -1, 1, 0, size - 1, 0),
  };
}

/**
 * The cells the spans cover (all but each span's origin), read down the rows: `row(r)`, in order from
 * the first, then `covered(c)`, and `next(c)` and `prev(c)`, the nearest column not covered at or
 * after `c` (`lens`' widest past the last) or at or before it (-1 before the first). Spans are applied
 * in order until the cells they cover would exceed the table's own, each row `lens[r]` cells wide.
 *
 * In time near linear in the rows and spans, not in the cells the spans cover: a span's cells, the
 * sum over its rows of min(len, c0 + cs) − min(len, c0), come from sums of min(len, x) over a run of
 * rows, all read in one sweep up the lengths; and a cell is covered when more applied spans hold it
 * than have it as their origin, the spans held kept as counts over the columns as the rows go down.
 */
function spanCover(spans, lens) {
  const rows = lens.length;
  // Sums of min(lens[r], x) over rows a..b-1, for each span's two edges, swept in order of x.
  const asks = [];
  spans.forEach(([r0, c0, rs, cs], s) => {
    if (r0 >= rows || c0 >= lens[r0]) return;
    const end = Math.min(r0 + rs, rows);
    asks.push([c0 + cs, r0, end, s, 1], [c0, r0, end, s, -1]);
  });
  asks.sort((p, q) => p[0] - q[0]);
  const byLen = lens.map((_, r) => r).sort((a, b) => lens[a] - lens[b]);
  const below = fenwick(rows);
  const counted = fenwick(rows);
  const cellsOf = new Array(spans.length).fill(0);
  let next = 0;
  for (const [x, a, b, s, sign] of asks) {
    for (; next < rows && lens[byLen[next]] < x; next++) {
      below.add(byLen[next], lens[byLen[next]]);
      counted.add(byLen[next], 1);
    }
    const shorter = counted.sum(b) - counted.sum(a);
    cellsOf[s] += sign * (below.sum(b) - below.sum(a) + x * (b - a - shorter));
  }
  // The spans applied, in order, as tableOut's budget lets them.
  let left = lens.reduce((n, l) => n + l, 0);
  const starts = Array.from({ length: rows + 1 }, () => []);
  const ends = Array.from({ length: rows + 1 }, () => []);
  for (let s = 0; s < spans.length; s++) {
    const [r0, c0, rs, cs] = spans[s];
    if (r0 >= rows || c0 >= lens[r0]) continue;
    const end = Math.min(r0 + rs, rows);
    const cost = Math.max(cellsOf[s], end - r0);
    if (cost > left) break;
    starts[r0].push([c0, c0 + cs]);
    ends[end].push([c0, c0 + cs]);
    left -= cost;
  }
  // Down the rows: how many applied spans hold each column, against how many start at a cell of the row.
  const wide = lens.reduce((m, l) => Math.max(m, l), 0);
  const holds = countTree(wide);
  let at = -1;
  let origins = new Map();
  let originCols = [];
  // Which cells are covered changes only on a row a span starts or ends in: each such row is a new version.
  let version = 0;
  const covered = (c) => {
    if (c >= wide) return false;
    const n = holds.get(c);
    return n > 0 && n > (origins.get(c) ?? 0);
  };
  // Not covered: a column no span holds (past the widest row, none does), or an origin held only by the
  // spans starting there. A row's origins are few: one a span starting in it.
  const nearest = (c, step) => {
    if (c >= wide || c < 0) return c < 0 ? -1 : c;
    const z = step > 0 ? holds.next(c) : holds.prev(c);
    let best = z >= 0 ? z : step > 0 ? wide : -1;
    for (const o of originCols) if ((step > 0 ? o >= c && o < best : o <= c && o > best) && !covered(o)) best = o;
    return best;
  };
  return {
    row(r) {
      while (at < r) {
        at++;
        if (ends[at].length || starts[at].length || originCols.length) version++;
        for (const [c0, c1] of ends[at]) holds.add(c0, c1 - 1, -1);
        for (const [c0, c1] of starts[at]) holds.add(c0, c1 - 1, 1);
        origins = new Map();
        for (const [c0] of starts[at]) origins.set(c0, (origins.get(c0) ?? 0) + 1);
        originCols = [...origins.keys()];
      }
    },
    version: () => version,
    covered,
    next: (c) => nearest(c, 1),
    prev: (c) => nearest(c, -1),
  };
}

const TABLE_CELL_CAP = 10_000;
const DELTA = ['▼', '-', '▲'];

// Where the reader takes a row's cells, and a cell's inline nodes, each as a map over those places:
// `f(x, path)` is given each with its JSON pointer from the row or cell, and what it returns takes
// its place. The reader collects them; the fold of old names (mapTableCells) rewrites them.
/** A row's cells: a row object's `cells`, else the row itself when it is a list. */
const mapRowCells = (row, f) => (isMap(row) && Array.isArray(row.cells) ? { ...row, cells: row.cells.map((c, i) => f(c, `/cells/${i}`)) } : Array.isArray(row) ? row.map((c, i) => f(c, `/${i}`)) : row);
/** A cell's inline nodes: a list cell's items, or a cell's `content`, each node, or the `content` of a node that has one. A cell with a string `text` has none. */
export function mapCellInline(cell, f) {
  if (Array.isArray(cell)) return cell.map((n, i) => f(n, `/${i}`));
  if (!isMap(cell) || typeof cell.text === 'string' || !Array.isArray(cell.content)) return cell;
  const inner = (n, i) => (isMap(n) && Array.isArray(n.content) ? { ...n, content: n.content.map((m, j) => f(m, `/content/${i}/content/${j}`)) } : f(n, `/content/${i}`));
  return { ...cell, content: cell.content.map(inner) };
}
const collect = (map, v) => {
  const out = [];
  map(v, (x) => (out.push(x), x));
  return out;
};
const rowCells = (row) => collect(mapRowCells, row);

function cellContent(cell) {
  if (isMap(cell) && typeof cell.text === 'string') return cell.text;
  return Array.isArray(cell) || (isMap(cell) && Array.isArray(cell.content)) ? collect(mapCellInline, cell) : cell;
}

/** The keys a table's row objects hold their cells under: each column's, when it has no head and every column is an object with a key; else null. */
function rowKeys(head, columns) {
  return !head.length && columns.length && columns.every((c) => isMap(c) && typeof c.key === 'string' && c.key !== '') ? columns.map((c) => c.key) : null;
}
/** Each column key's places among `keys`, in order. */
function keyPlaces(keys) {
  const at = new Map();
  keys.forEach((k, j) => (at.has(k) ? at.get(k).push(j) : at.set(k, [j])));
  return at;
}

/**
 * A row object's values by the column keys, as [key, value] for each column key that gives it one,
 * `r[k] ?? ''` being blank in every other column. The keys it has, its own and its prototypes', are
 * looked up among the columns, not each column in it; a key many columns share is one value.
 */
function keyedRow(r, at) {
  const values = [];
  const seen = new Set();
  for (let o = r; o !== null; o = Object.getPrototypeOf(o)) {
    for (const k of Object.getOwnPropertyNames(o)) {
      if (!at.has(k) || seen.has(k)) continue;
      seen.add(k);
      if (r[k] != null) values.push([k, r[k]]);
    }
  }
  return values;
}

/** The index of the first of sorted `list` at or after `x`. */
function firstFrom(list, x) {
  let [lo, hi] = [0, list.length];
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (list[mid] < x) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

const realColumns = (b) => {
  const read = readField(b, 'columns');
  return read.name === 'columns' ? asList(read.value) : [];
};

/**
 * Table `b` with each cell where the reader below takes one passed through `f(cell, path)`, `path`
 * its JSON pointer from the table: the head's cells; with no head, each column's text, which
 * builds it; and each row's cells, by the column keys when the columns are keyed. The fold of old
 * names walks a table's cells by this (current-names.js).
 */
export function mapTableCells(b, f) {
  const out = { ...b };
  const head = readField(b, 'head');
  const heads = asList(head.value);
  if (heads.length) out[head.name] = heads.map((c, i) => f(c, `/${head.name}/${i}`));
  const columns = realColumns(b);
  if (!heads.length && columns.length && columns.every(isMap)) {
    out.columns = columns.map((c, i) => {
      const { name, value } = readItem(c, 'table.columns[]', 'text');
      return value === undefined ? c : { ...c, [name]: f(value, `/columns/${i}/${name}`) };
    });
  }
  const keys = rowKeys(heads, columns);
  const at = keys && keyPlaces(keys);
  // A row object's own keys that are column keys, in column order: found from the row's keys, not by asking the row for every column's.
  const own = (r) => Object.getOwnPropertyNames(r).flatMap((k) => at.get(k) ?? []).sort((x, y) => x - y).map((j) => keys[j]);
  const row = (r, i) => (keys && isMap(r) ? { ...r, ...Object.fromEntries(own(r).map((k) => [k, f(r[k], `/rows/${i}/${k}`)])) } : mapRowCells(r, (c, p) => f(c, `/rows/${i}${p}`)));
  if (Array.isArray(b.rows)) out.rows = b.rows.map(row);
  return out;
}

const int = (v, min) => {
  const n = typeof v === 'string' && /^[+-]?\d+$/.test(v) ? Number(v) : v;
  return Number.isInteger(n) && n >= min ? n : null;
};

function table(b, ctx) {
  let head = asList(fieldOf(b, 'head'));
  let rows = asList(b.rows);
  let keyedLens = [];
  // A keyed row object's values, as [key, value] (keyedRow); null for any other row.
  let sparse = [];
  let at = null;
  // A real `columns` builds the head; `cols`, read in its place, gives only each column's type.
  const columns = realColumns(b);
  const cols = asList(b.cols);
  const maps = columns.length && columns.every(isMap);
  const keyed = maps && !columns.every((c) => typeof c.text === 'string') && columns.every((c) => typeof c.key === 'string' && c.key !== '');
  const rowTotal = Array.isArray(b.rows) ? b.rows.length : b.rows == null ? 0 : 1;
  if (keyed && rowTotal * columns.length > TABLE_CELL_CAP) return 'Table too large to show';
  if (!head.length && maps) {
    head = columns.map((c) => itemOf(c, 'table.columns[]', 'text') ?? (typeof c.key === 'string' ? c.key : ''));
    const keys = rowKeys([], columns);
    if (keys) {
      at = keyPlaces(keys);
      // A row object is as wide as the columns, though only the cells it has a value in are kept.
      keyedLens = rows.map((r) => (isMap(r) ? keys.length : null));
      sparse = rows.map((r) => (isMap(r) ? keyedRow(r, at) : null));
    }
  } else if (!head.length && rows.length && isMap(rows[0]) && (rows[0].header || rowCells(rows[0]).every((c) => isMap(c) && !!c.header))) {
    head = rowCells(rows[0]);
    rows = rows.slice(1);
  }
  // columns-from-cols: a column's own type, else the type cols gives at its place.
  const typeAt = (c) => (isMap(c) && c.type != null ? stringOf(c.type) : null);
  const types = Array.from({ length: Math.max(columns.length, cols.length) }, (_, j) => typeAt(columns[j]) ?? typeAt(cols[j]) ?? '');
  const cell = (c) => ctx.inline(cellContent(c), { oneLine: true, breaks: true });
  const typed = (c, type) => {
    const n = typeof c === 'number' ? c : typeof c === 'string' && c.trim() !== '' && Number.isFinite(Number(c)) ? Number(c) : null;
    if (type === 'delta' && n !== null) return `${DELTA[Math.sign(n) + 1]} ${numberText(Math.abs(n))}`;
    if (type === 'spark' && Array.isArray(c)) return numbers(c).map(fmtNum).join(' ');
    return cell(c);
  };
  const cells = rows.map((r, i) => (sparse[i] ? null : rowCells(r)));
  const lens = cells.map((r, i) => keyedLens[i] ?? r.length);
  const spans = asList(b.spans)
    .filter(isMap)
    .flatMap((s) => {
      const [r, c, cs, rs] = [int(s.row, 0), int(s.col, 0), int(s.colspan, 1) ?? 1, int(s.rowspan, 1) ?? 1];
      if (r === null || c === null || r >= cells.length || c >= (lens[0] ?? 0)) return [];
      const clipped = [r, c, Math.min(rs, cells.length - r), Math.min(cs, (lens[0] ?? 0) - c)];
      // A 1x1 span merges nothing; React's tableSpans drops it too, so it uses none of the budget.
      return clipped[2] > 1 || clipped[3] > 1 ? [clipped] : [];
    });
  const cover = spanCover(spans, lens);
  const written = (c, j) => (cover.covered(j) ? '' : typed(c, types[j] ?? ''));
  // typed's three ways, by a column's type: a delta's figure, a spark's numbers, else the cell as is.
  const wayOf = (j) => (types[j] === 'delta' ? 'delta' : types[j] === 'spark' ? 'spark' : 'cell');
  const ways = new Map();
  if (at) for (const [k, places] of at) ways.set(k, { delta: places.filter((j) => wayOf(j) === 'delta'), spark: places.filter((j) => wayOf(j) === 'spark'), cell: places.filter((j) => wayOf(j) === 'cell') });
  // The first and last place in a sorted list no span covers, -1 when none: covered runs are stepped over
  // whole, and each list is looked up once a version of the covered cells, not once a row.
  const seen = new Map();
  const once = (list, end, find) => {
    const v = cover.version();
    const known = seen.get(list) ?? seen.set(list, { v: -1 }).get(list);
    if (known.v !== v) [known.v, known.first, known.last] = [v, undefined, undefined];
    return known[end] ?? (known[end] = find(list));
  };
  const findFirst = (list) => {
    for (let c = 0; ; ) {
      const k = firstFrom(list, c);
      if (k === list.length) return -1;
      const u = cover.next(list[k]);
      if (u === list[k]) return u;
      c = u;
    }
  };
  const findLast = (list) => {
    for (let c = Infinity; ; ) {
      const k = firstFrom(list, c + 1) - 1;
      if (k < 0) return -1;
      const u = cover.prev(list[k]);
      if (u === list[k]) return u;
      if (u < 0) return -1;
      c = u;
    }
  };
  const firstShown = (list) => once(list, 'first', findFirst);
  const lastShown = (list) => once(list, 'last', findLast);
  // A keyed row: each value written once per way, not once per column, and only to the row's last cell shown.
  // A value is written in the order of the first column that writes it as a cell, as reading the row in
  // column order does, for a link's reference number is given at its first writing.
  const keyedBody = (values) => {
    const each = values.map(([k, v]) => {
      const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v)) ? Number(v) : null;
      const w = ways.get(k);
      const asCell = [w.cell, ...(n === null ? [w.delta] : []), ...(Array.isArray(v) ? [] : [w.spark])];
      const first = asCell.map(firstShown).reduce((m, c) => (c >= 0 && (m < 0 || c < m) ? c : m), -1);
      return { v, n, w, first };
    });
    for (const e of each.filter((x) => x.first >= 0).sort((x, y) => x.first - y.first)) e.cellText = cell(e.v);
    const textOf = (e, way) => (way === 'delta' && e.n !== null ? typed(e.v, 'delta') : way === 'spark' && Array.isArray(e.v) ? typed(e.v, 'spark') : e.cellText);
    let last = -1;
    const shown = [];
    for (const e of each) {
      for (const way of ['cell', 'delta', 'spark']) {
        const end = lastShown(e.w[way]);
        if (end < 0) continue;
        const t = textOf(e, way);
        if (t === '') continue;
        shown.push([e.w[way], t]);
        last = Math.max(last, end);
      }
    }
    const out = Array.from({ length: last + 1 }, () => '');
    for (const [list, t] of shown) for (let k = 0; k < list.length && list[k] <= last; k++) if (!cover.covered(list[k])) out[list[k]] = t;
    return out;
  };
  const body = cells.map((r, i) => {
    cover.row(i);
    return sparse[i] ? keyedBody(sparse[i]) : r.map((c, j) => written(c, j));
  });
  if (!head.length && !body.length) return '';
  // num and delta columns are right-aligned, as the renderer's --num modifier does.
  const right = types.flatMap((t, j) => (t === 'num' || t === 'delta' ? [j] : []));
  return linearTable(head.length ? head.map((c) => cell(c)) : null, body, ctx.md, right);
}

function sheet(b, ctx) {
  const snap = isMap(b.snapshot) ? b.snapshot : {};
  // Every digit, as React's sheet shows it: numberText, not fmtNum's six significant digits.
  const text = (v) => one(ctx, typeof v === 'string' ? v : typeof v === 'number' ? numberText(v) : '');
  const head = asList(snap.head).map(text);
  const rows = asList(snap.rows).map((r) => asList(r));
  // A 1x1 merge merges nothing; React's sheetMerges drops it too, so it uses none of the budget.
  const merges = asList(snap.merges).filter(
    (m) => Array.isArray(m) && m.length === 4 && m.every(Number.isInteger) && m[0] >= 0 && m[1] >= 0 && m[2] >= 1 && m[3] >= 1 && m[2] * m[3] > 1 && m[2] * m[3] <= 10_000,
  );
  const cover = spanCover(merges, rows.map((r) => r.length));
  const body = rows.map((r, i) => {
    cover.row(i);
    return r.map((c, j) => (cover.covered(j) ? '' : text(c)));
  });
  const note = snap.truncated === true ? `Sheet truncated — showing the first ${rows.length} rows` : '';
  return paras(linearTable(head.length ? head : null, body, ctx.md), note);
}

export const dataHandlers = {
  stat,
  stats,
  'stat-grid': stats,
  duel,
  lineage,
  heatmap,
  chart,
  'gauge-list': gaugeList,
  'bar-chart': barChart,
  'criteria-progress': criteriaProgress,
  route,
  table,
  sheet,
};
