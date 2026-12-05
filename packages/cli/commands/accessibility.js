// SPDX-License-Identifier: Apache-2.0
// `portable-doc accessibility`: a score from 0 to 100 for each doc, for readers on screen readers and keyboards:
// lint's accessibility rules (run through lint itself), meta.lang, one top heading and alt text under captions.
// The MCP accessibility tool and report's Accessibility column answer from accessibilityOf too.

import { isFolder, jsonFiles } from '../check.js';
import { eachBlock } from '../block-walk.js';
import { MAX_DOCS } from '../index-file.js';
import { headings, lint } from '../lint-core.js';
import { loadDoc } from '../load-doc.js';
import { UsageError, jsonText, number, parseArgs } from '../shared.js';
import { shown } from '../words.js';

/** Each kind of finding and the points one takes off 100, worst first; lint's rules keep their names. */
export const WEIGHTS = { 'image-alt': 10, 'caption-alt': 10, lang: 10, 'top-heading': 8, 'link-words': 8, 'table-head': 8, 'heading-jump': 5, 'link-vague': 5, 'alt-filename': 5, 'alt-long': 2, 'alt-repeated': 2 };
const FIX = {
  'image-alt': 'give each image alt text that says what it shows',
  'caption-alt': 'give each captioned image alt text too: a caption is not read as the image',
  lang: 'set meta.lang to the language the doc is written in, such as en or nb-NO',
  'top-heading': 'give the doc one h1 heading',
  'link-words': 'give each link words that say where it goes',
  'table-head': 'give each table a head row',
  'heading-jump': 'step headings down one level at a time',
  'link-vague': 'replace "click here" and "read more" with words that say where the link goes',
  'alt-filename': 'replace alt text that is a file name with words about the image',
  'alt-long': 'shorten long alt text and put the rest in a caption',
  'alt-repeated': 'give each image its own alt text',
};
const KINDS = Object.keys(WEIGHTS);
const RULES = new Set(KINDS.filter((k) => !['caption-alt', 'lang', 'top-heading'].includes(k)));
const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const blank = (v) => typeof v !== 'string' || v.trim() === '';

/** Is `tag` a well-formed BCP 47 language tag, such as en, nb-NO or zh-Hant-TW. */
export function isLanguageTag(tag) {
  if (typeof tag !== 'string' || !/^[A-Za-z]{2,8}(?:-[A-Za-z0-9]{1,8})*$/.test(tag)) return false;
  try {
    return Intl.getCanonicalLocales(tag).length === 1;
  } catch {
    return false;
  }
}

/** `doc`'s findings: [{ kind, path, message }], lint's own and the doc's language, top heading and captioned images. */
function findingsOf(doc) {
  const blocks = Array.isArray(doc) ? doc : isMap(doc) && Array.isArray(doc.blocks) ? doc.blocks : [];
  const meta = isMap(doc) && isMap(doc.meta) ? doc.meta : undefined;
  const captioned = new Set();
  eachBlock(blocks, (b, path) => {
    if (b.type === 'figure' && !blank(b.caption) && isMap(b.child) && b.child.type === 'image' && blank(b.child.alt)) captioned.add(`${path}/child`);
  });
  const out = [];
  for (const p of lint(blocks, shown, { meta })) {
    if (!RULES.has(p.rule)) continue;
    if (p.rule === 'image-alt' && captioned.has(p.path)) out.push({ kind: 'caption-alt', path: p.path, message: 'the image has a caption but no alt text; a screen reader does not read the caption as the image' });
    else out.push({ kind: p.rule, path: p.path, message: p.message });
  }
  const lang = meta?.lang;
  if (lang === undefined || blank(lang)) out.push({ kind: 'lang', path: '/meta', message: 'the doc has no meta.lang, so a screen reader guesses its language; set it, such as en' });
  else if (!isLanguageTag(lang)) out.push({ kind: 'lang', path: '/meta/lang', message: `meta.lang ${shown(JSON.stringify(lang))} is not a BCP 47 language tag; use one such as en or nb-NO` });
  const tops = headings(blocks).filter((h) => h.level === 1);
  if (tops.length !== 1) out.push({ kind: 'top-heading', path: tops[1]?.path ?? '', message: tops.length ? `the doc has ${tops.length} h1 headings; keep one and make the others h2` : 'the doc has no h1 heading, so a reader cannot jump to its top; give it one' });
  return out;
}

const scoreOf = (findings) => Math.max(0, 100 - findings.reduce((n, f) => n + WEIGHTS[f.kind], 0));

/** `doc`'s report: { score, findings: [{ kind, count, points, problems: [{ path, message }] }], top: [{ kind, gain, fix }] }. */
export function accessibilityOf(doc) {
  const all = findingsOf(doc);
  const score = scoreOf(all);
  const findings = KINDS.map((kind) => {
    const problems = all.filter((f) => f.kind === kind).map(({ path, message }) => ({ path, message }));
    return { kind, count: problems.length, points: problems.length * WEIGHTS[kind], problems };
  }).filter((f) => f.count);
  // Each kind fixed alone: how much the score would rise. Kinds are listed worst first, so a tie keeps that order.
  const top = findings
    .map((f) => ({ kind: f.kind, gain: scoreOf(all.filter((x) => x.kind !== f.kind)) - score, fix: FIX[f.kind] }))
    .filter((t) => t.gain > 0)
    .sort((a, b) => b.gain - a.gain)
    .slice(0, 3);
  return { score, findings: findings.sort((a, b) => b.points - a.points), top };
}

/** For `docs` ([{ file, doc }]): [{ doc, score, findings, top }], lowest score first, ties in the docs' order. */
export const accessibilityRows = (docs) => docs.map(({ file, doc }) => ({ doc: file, ...accessibilityOf(doc) })).sort((a, b) => a.score - b.score);

export const order = 8.75;
export const synopsis = '<file or folder...> [--min <score>] [--json]';
export const summary = 'score each doc from 0 to 100 for readers on screen readers and keyboards, with the fixes that help most';
export const usage = `Usage: portable-doc accessibility <file or folder...> [--min <score>] [--json]

Scores each doc for readers using screen readers and keyboards: 100, less these points for each
finding, down to 0. lint's own rules, with its default choices:
  image-alt 10, link-words 8, table-head 8, heading-jump 5, link-vague 5, alt-filename 5,
  alt-long 2, alt-repeated 2
and the doc itself:
  caption-alt 10  an image in a captioned figure with no alt text (in place of its image-alt)
  lang 10         meta.lang missing or not a BCP 47 language tag such as en or nb-NO
  top-heading 8   no h1 heading, or more than one
Contrast is the theme's, not the doc's: a doc holds no colours. Prints each doc's score, lowest
first, its findings by kind with counts, and the three fixes that would raise it most. A folder
stands for every .json doc under it; at most ${MAX_DOCS.toLocaleString('en')} docs.
  --min <score>  exit 1 when any doc scores below it, 0 to 100, for CI
  --json         print a JSON list of { doc, score, findings: [{ kind, count, points, problems }],
                 top: [{ kind, gain, fix }] }
Exit: 0 scored, 1 a doc below --min, 2 usage error, unreadable file, bad JSON or not a doc.`;

export const flags = { '--min': 'min=', '--json': 'json' };

const text = (r) =>
  `${r.score}  ${shown(r.doc)}\n${r.findings.map((f) => `  ${f.kind} ${f.count} (-${f.points})\n`).join('')}${r.top.map((t, i) => `  fix ${i + 1}: ${t.fix} (+${t.gain})\n`).join('')}`;

export async function run(args, io) {
  const { files, opts } = parseArgs(flags, args);
  if (!files.length) throw new UsageError('give the docs or a folder to score');
  if (files.includes('-')) throw new UsageError('accessibility reads files and folders, not stdin');
  const min = number('--min', opts.min, { min: 0, max: 100 });
  const inputs = [...new Set(files.flatMap((f) => (isFolder(f) ? jsonFiles(f) : [f])))];
  if (inputs.length > MAX_DOCS) throw new UsageError(`${inputs.length} docs, more than ${MAX_DOCS}; give a smaller folder`);
  const docs = [];
  let failed = false;
  for (const file of inputs) {
    const input = await loadDoc(file, io);
    if (input.failure) {
      failed = true;
      io.stderr(`${input.name}: ${input.failure.message}\n`);
    } else docs.push({ file: input.name, doc: input.doc });
  }
  const rows = accessibilityRows(docs);
  io.stdout(opts.json ? jsonText(rows) : rows.map(text).join(''));
  if (failed) return 2;
  return min !== undefined && rows.some((r) => r.score < min) ? 1 : 0;
}

export const readme = `## Accessibility

\`\`\`console
$ npx portable-doc accessibility docs --min 90
60  docs/guide.json
  image-alt 2 (-20)
  lang 1 (-10)
  heading-jump 1 (-5)
  link-vague 1 (-5)
  fix 1: give each image alt text that says what it shows (+20)
  fix 2: set meta.lang to the language the doc is written in, such as en or nb-NO (+10)
  fix 3: step headings down one level at a time (+5)
100  docs/notes.json
\`\`\`

A score from 0 to 100 for each doc, for readers using screen readers and
keyboards, so a folder's weakest doc is the first one listed. Each finding
takes its points off 100: lint's own \`image-alt\` 10, \`link-words\` 8,
\`table-head\` 8, \`heading-jump\` 5, \`link-vague\` 5, \`alt-filename\` 5,
\`alt-long\` 2 and \`alt-repeated\` 2 (run through lint itself, with its
default choices), and from the doc, \`caption-alt\` 10 (a captioned figure's
image with no alt text), \`lang\` 10 (no \`meta.lang\`, or one that is not a
BCP 47 tag) and \`top-heading\` 8 (no h1, or more than one). Contrast is the
theme's: a doc holds no colours. Each doc lists its findings by kind with
counts and the three fixes that would raise its score most. \`--json\`
prints \`[{ doc, score, findings, top }]\`, and \`--min 90\` exits 1 when any
doc scores below 90, for CI. \`report\` shows each doc's score in its
Accessibility column, and the MCP \`accessibility\` tool gives the same JSON.
Exit 0 scored, 1 below \`--min\`, 2 for a usage error or a doc that cannot be read.`;
