// SPDX-License-Identifier: Apache-2.0
// report --trend: the folder's growth from git (stats --trend's rows) as an inline SVG line chart,
// words on the left axis and docs on the right, drawn here with no chart library, and a table beside it
// that holds the same numbers for a screen reader.

import { esc } from './diff-html.js';

const [W, H, PAD] = [640, 220, 48];
const fixed = (n) => n.toFixed(1);

// One line's points: x spread over the periods, y from 0 at the bottom to `max` at the top.
function points(values, max) {
  const step = values.length > 1 ? (W - 2 * PAD) / (values.length - 1) : 0;
  return values.map((v, i) => `${fixed(PAD + i * step)},${fixed(H - PAD - (max ? v / max : 0) * (H - 2 * PAD))}`).join(' ');
}

/** The chart of `rows` ([{ period, docs, words }]) as one SVG element. */
export function trendChart(rows) {
  const words = rows.map((r) => r.words);
  const docs = rows.map((r) => r.docs);
  const [maxWords, maxDocs] = [words.reduce((a, b) => Math.max(a, b), 0), docs.reduce((a, b) => Math.max(a, b), 0)];
  const first = rows[0]?.period ?? '';
  const last = rows.at(-1)?.period ?? '';
  return `<svg class="trend-chart" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-labelledby="trend-title">
<title id="trend-title">Words and docs per period, ${esc(first)} to ${esc(last)}</title>
<g fill="none" stroke="GrayText" stroke-width="1"><line x1="${PAD}" y1="${H - PAD}" x2="${W - PAD}" y2="${H - PAD}"/><line x1="${PAD}" y1="${PAD}" x2="${PAD}" y2="${H - PAD}"/><line x1="${W - PAD}" y1="${PAD}" x2="${W - PAD}" y2="${H - PAD}"/></g>
<polyline class="words" fill="none" stroke="currentColor" stroke-width="2" points="${points(words, maxWords)}"/>
<polyline class="docs" fill="none" stroke="LinkText" stroke-width="2" stroke-dasharray="6 4" points="${points(docs, maxDocs)}"/>
<g fill="currentColor" font-size="11"><text x="${PAD - 4}" y="${PAD}" text-anchor="end">${maxWords}</text><text x="${PAD - 4}" y="${H - PAD}" text-anchor="end">0</text><text x="${W - PAD + 4}" y="${PAD}">${maxDocs}</text><text x="${W - PAD + 4}" y="${H - PAD}">0</text>
<text x="${PAD}" y="${H - PAD + 16}">${esc(first)}</text><text x="${W - PAD}" y="${H - PAD + 16}" text-anchor="end">${esc(last)}</text>
<text x="${PAD}" y="${PAD - 12}">words (solid)</text><text x="${W - PAD}" y="${PAD - 12}" text-anchor="end">docs (dashed)</text></g>
</svg>`;
}

const problemSum = (r) => (r.problems ? Object.values(r.problems).reduce((a, b) => a + b, 0) : null);

/** The report's Growth section: the chart and, beside it, a table of every period's docs, words, sections and problems. */
export function trendSection(rows) {
  if (!rows.length) return `<h2>Growth</h2>\n<p>No commit holds these docs.</p>\n`;
  const withProblems = rows[0].problems !== null;
  const period = rows[0].period.length === 7 ? 'month' : 'week';
  const head = ['Period', 'Docs', 'Words', 'Sections', ...(withProblems ? ['Problems'] : [])].map((h) => `<th scope="col">${h}</th>`).join('');
  const body = rows.map((r) => `<tr><th scope="row">${esc(r.period)}</th><td>${r.docs}</td><td>${r.words}</td><td>${r.sections}</td>${withProblems ? `<td>${problemSum(r)}</td>` : ''}</tr>`).join('\n');
  return `<h2>Growth</h2>
<div class="trend">${trendChart(rows)}
<table class="trend-table"><caption>Docs, words, sections${withProblems ? ' and problems' : ''} at the end of each ${period}, from git</caption>
<thead><tr>${head}</tr></thead>
<tbody>
${body}
</tbody></table></div>
`;
}

export const TREND_CSS = `.trend { display: flex; flex-wrap: wrap; gap: 1rem; align-items: flex-start; }
.trend-chart { max-width: 100%; height: auto; }
.trend-table { border-collapse: collapse; }
.trend-table th, .trend-table td { padding: .1rem .5rem; text-align: right; }`;
