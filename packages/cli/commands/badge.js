// SPDX-License-Identifier: Apache-2.0
// `portable-doc badge <folder>`: small flat SVG badges of a docs folder's health for a README, made offline:
// the counts come from report's own data (check's validate, lint and links, stats' words, the accessibility score).

import fs from 'node:fs';
import path from 'node:path';
import { isFolder, jsonFiles } from '../check.js';
import { configOf } from '../config.js';
import { loadDoc } from '../load-doc.js';
import { UsageError, number, parseArgs, sameFile, writeWords } from '../shared.js';
import { shown } from '../words.js';
import { lintOptionsOf } from './check.js';
import { MAX_DOCS, reportData } from './report.js';

export const METRICS = ['docs', 'words', 'problems', 'links', 'a11y'];
const LABELS = { docs: 'docs', words: 'words', problems: 'problems', links: 'links', a11y: 'accessibility' };
// Graded metrics: green up to ok, amber up to warn, red past it; `low` when fewer is better.
const GRADES = { problems: { ok: 0, warn: 10, low: true }, links: { ok: 0, warn: 2, low: true }, a11y: { ok: 90, warn: 70, low: false } };
// Each colour holds white text at 4.5:1 or more; docs and words are counts, not grades, so blue.
const COLOURS = { green: '#2e7d32', amber: '#a15c00', red: '#c62828', blue: '#1565c0', label: '#555' };

// Verdana at 11px, each character's advance in tenths of a pixel; any other character counts 75.
// A fixed table, so the same text gives the same badge on every machine.
const WIDTHS = { 30: 'il', 38: 'j', 39: ' .,f', 43: 't', 45: ':;!\'', 46: 'I', 47: 'r', 49: '-/()[]|', 50: 'J', 57: 's', 58: 'cz', 65: 'kvxy', 66: 'e', 67: 'ao', 69: 'bdgpq', 70: '0123456789hnu', 78: '&', 90: 'w', 92: 'M<>', 107: 'm', 109: 'W', 119: '%' };
const WIDTH = new Map(Object.entries(WIDTHS).flatMap(([w, chars]) => [...chars].map((c) => [c, Number(w)])));
/** `text`'s width in whole pixels at the badge's font, from the fixed table. */
export const textWidth = (text) => Math.ceil([...text].reduce((n, c) => n + (WIDTH.get(c) ?? 75), 0) / 10);

const xml = (s) => s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&apos;');

/** A flat two-part badge: `label` on grey at the left, `value` on `colour` at the right, with a title and aria-label. */
export function badgeSvg(label, value, colour) {
  const [l, v] = [textWidth(label) + 10, textWidth(value) + 10];
  const name = xml(`${label}: ${value}`);
  const text = (x, s) => `<text x="${x / 2}" y="14">${xml(s)}</text>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${l + v}" height="20" role="img" aria-label="${name}">
<title>${name}</title>
<rect width="${l + v}" height="20" rx="3" fill="${COLOURS[colour]}"/><rect width="${l}" height="20" rx="3" fill="${COLOURS.label}"/><rect x="${l - 4}" width="4" height="20" fill="${COLOURS.label}"/>
<g fill="#fff" text-anchor="middle" font-family="Verdana,Geneva,DejaVu Sans,sans-serif" font-size="11">${text(l, label)}${text(2 * l + v, value)}</g>
</svg>
`;
}

/** `metric`'s value from report's `data`: { n, value } with value the text shown; n null for a11y with no doc read. */
export function measure(metric, data) {
  const rows = data.docs;
  if (metric === 'docs') return { n: rows.length, value: `${rows.length}` };
  if (metric === 'words') {
    const n = rows.reduce((s, r) => s + r.words, 0);
    return { n, value: n.toLocaleString('en') };
  }
  if (metric === 'problems') {
    const n = rows.reduce((s, r) => s + r.problems.length, 0);
    return { n, value: `${n}` };
  }
  if (metric === 'links') return { n: data.deadLinks.length, value: `${data.deadLinks.length} dead` };
  const scores = rows.map((r) => r.accessibility).filter((s) => s !== null);
  if (!scores.length) return { n: null, value: 'no docs' };
  const n = Math.round(scores.reduce((s, x) => s + x, 0) / scores.length);
  return { n, value: `${n}` };
}

/** The colour `n` takes for `metric` with `grade` ({ ok, warn, low }); blue for a count or no value. */
export function colourOf(metric, n, grade = GRADES[metric]) {
  if (!grade || n === null) return 'blue';
  const at = (limit) => (grade.low ? n <= limit : n >= limit);
  return at(grade.ok) ? 'green' : at(grade.warn) ? 'amber' : 'red';
}

/** `metric`'s badge for report's `data`: { label, value, svg }, `label` in place of its name, `grade` of its limits. */
export function badgeOf(metric, data, label = LABELS[metric], grade = GRADES[metric]) {
  const { n, value } = measure(metric, data);
  return { label, value, svg: badgeSvg(label, value, colourOf(metric, n, grade)) };
}

export const order = 8.84;
export const synopsis = '<folder or file...> --metric <name> [-o <file>] [--label <text>] [--ok <n>] [--warn <n>]';
export const summary = "write small SVG badges of a docs folder's docs, words, problems, dead links or accessibility for a README";
export const usage = `Usage: portable-doc badge <folder|file...> --metric <docs|words|problems|links|a11y> [-o <file>] [--label <text>] [--ok <n>] [--warn <n>]

Counts the docs under the folder as report does (check's validate, lint and links with portable-doc.json's
choices, stats' words, the accessibility score) and writes one flat SVG badge: the label on the left, the value
on the right, green, amber or red by the metric's limits. Text is measured with a fixed table for the badge's
font, so the same folder gives the same bytes. Each badge has a title and aria-label; all text is escaped.
Nothing is fetched or posted.
  --metric <docs|words|problems|links|a11y>  docs and words are counts (blue); problems (green at 0, amber up
                 to 10, red past), links, the dead links (green at 0, amber up to 2), and a11y, the docs'
                 average accessibility score (green from 90, amber from 70); give it again, or a comma list,
                 for several badges, written to the folder -o names as <metric>.svg
  -o, --output <file>  write the badge to this file (a folder with several metrics), not stdout
  --label <text>  the left text, in place of the metric's name (one metric only)
  --ok <n>       the last value that is green: the most for problems and links, the least for a11y
  --warn <n>     the last value that is amber, the same way
Exit: 0 written, 2 usage error, unreadable file, bad JSON, not a doc or a badge it cannot write.`;

export const flags = { '--metric': 'metric=', '-o': 'output=', '--output': 'output=', '--label': 'label=', '--ok': 'ok=', '--warn': 'warn=' };

/** Every --metric value, as given more than once or as comma lists, and the other args. */
function metricsOf(args) {
  let metrics = [];
  const rest = [];
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--') return { metrics: checked(metrics), rest: rest.concat(args.slice(i)) };
    if (args[i] === '--metric' && i + 1 < args.length && !args[i + 1].startsWith('-')) metrics = metrics.concat(args[++i].split(','));
    else if (args[i].startsWith('--metric=')) metrics = metrics.concat(args[i].slice('--metric='.length).split(','));
    else rest.push(args[i]);
  }
  return { metrics: checked(metrics), rest };
}

function checked(metrics) {
  for (const m of metrics) if (!METRICS.includes(m)) throw new UsageError(`--metric takes ${METRICS.join(', ')}, not ${shown(m)}`);
  return [...new Set(metrics)];
}

/** The limits for each graded metric in `metrics`, with --ok and --warn in place of the defaults. */
export function gradesOf(metrics, opts) {
  if ((opts.ok !== undefined || opts.warn !== undefined) && !metrics.some((m) => GRADES[m])) throw new UsageError('--ok and --warn grade problems, links and a11y; docs and words are counts');
  const max = metrics.includes('a11y') ? 100 : Infinity;
  const ok = number('--ok', opts.ok, { min: 0, max });
  const warn = number('--warn', opts.warn, { min: 0, max });
  const out = {};
  for (const m of metrics.filter((x) => GRADES[x])) {
    const g = { ...GRADES[m], ...(ok !== undefined ? { ok } : {}), ...(warn !== undefined ? { warn } : {}) };
    const wrong = g.low ? g.warn < g.ok : g.warn > g.ok;
    if (wrong && warn !== undefined && ok !== undefined) throw new UsageError(`for ${m}, --warn must be ${g.low ? 'at or over' : 'at or under'} --ok`);
    if (wrong) g.warn = g.ok;
    out[m] = g;
  }
  return out;
}

export async function run(args, io) {
  const { metrics, rest } = metricsOf(args);
  const { files: given, opts } = parseArgs(flags, rest);
  if (!given.length || given.includes('-')) throw new UsageError('give a folder or docs; badge does not read stdin');
  if (!metrics.length) throw new UsageError(`give --metric: ${METRICS.join(', ')}`);
  if (metrics.length > 1 && opts.output === undefined) throw new UsageError('several metrics need -o <folder> for their badges');
  if (metrics.length > 1 && opts.label !== undefined) throw new UsageError('--label goes with one metric');
  const grades = gradesOf(metrics, opts);
  const config = configOf({});
  const inputs = [...new Set(given.flatMap((f) => (isFolder(f) ? jsonFiles(f, config) : [f])))];
  if (inputs.length > MAX_DOCS) throw new UsageError(`${inputs.length} docs, more than ${MAX_DOCS}; give a smaller folder`);
  const output = opts.output === undefined || opts.output === '-' ? null : opts.output;
  if (output !== null && inputs.some((f) => sameFile(f, output))) throw new UsageError('-o would overwrite an input');
  const docs = [];
  const unread = [];
  for (const file of inputs) {
    const input = await loadDoc(file, io);
    if (input.failure) {
      unread.push(input);
      io.stderr(`${input.name}: ${input.failure.message}\n`);
    } else docs.push({ file, name: input.name, doc: input.doc });
  }
  const data = reportData(docs, unread, lintOptionsOf({}, config), config);
  const svgs = metrics.map((m) => ({ file: metrics.length > 1 ? path.join(output, `${m}.svg`) : output, ...badgeOf(m, data, opts.label ?? LABELS[m], grades[m]) }));
  if (output === null) io.stdout(svgs[0].svg);
  else {
    try {
      if (metrics.length > 1) fs.mkdirSync(output, { recursive: true });
      for (const b of svgs) {
        fs.writeFileSync(b.file, b.svg);
        io.stdout(`${shown(b.file)}  ${shown(b.label)} | ${shown(b.value)}\n`);
      }
    } catch (error) {
      return io.stderr(`${shown(output)}: cannot write: ${writeWords(error)}\n`), 2;
    }
  }
  return unread.length ? 2 : 0;
}

export const readme = `## Badge

\`\`\`console
$ npx portable-doc badge docs --metric problems --metric a11y -o badges
badges/problems.svg  problems | 0
badges/a11y.svg  accessibility | 100
\`\`\`

Small flat SVG badges of a docs folder's health for a README, made in CI with no
badge service: nothing is fetched or posted. \`--metric\` takes \`docs\`, \`words\`,
\`problems\` (check's validate, lint and links, as \`report\` counts them),
\`links\` (dead links) and \`a11y\` (the docs' average \`accessibility\` score);
give it again for several badges, written to the folder \`-o\` names. Problems
are green at 0, amber up to 10 and red past; dead links green at 0, amber up to
2; accessibility green from 90, amber from 70; \`--ok\` and \`--warn\` move those
limits. \`--label\` changes the left text. Text is measured with a fixed table
for the badge's font, so the same folder gives the same bytes, and each badge
has a title and \`aria-label\` for screen readers. Exit 0 written, 2 for a usage
error or a doc that cannot be read.`;
