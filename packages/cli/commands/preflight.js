// SPDX-License-Identifier: Apache-2.0
// `portable-doc preflight [folder]`: the release checks a docs team runs before publishing, in one go,
// each through its command's own function (no subprocesses), with one pass or fail line per area.

import path from 'node:path';
import { isFolder, jsonFiles } from '../check.js';
import { readConfig } from '../config.js';
import { readInside } from '../inside-folder.js';
import { UsageError, isRenderable, jsonText, parseArgs, parseDoc, readWords, utf8Text } from '../shared.js';
import { shown } from '../words.js';
import { accessibilityOf } from './accessibility.js';
import { RUN, lintOptionsOf } from './check.js';
import { missingLinks } from './links.js';
import { MAX_DOCS, MAX_DOC_BYTES } from './rename.js';
import { translationReport } from './translations.js';

export const DEFAULT_MIN_A11Y = 80;

/** Each area: its run over the loaded docs, giving [{ file, path, message }], or why it is skipped while its command is not in portable-doc. */
export const AREAS = [
  { name: 'check', run: (docs, ctx) => [...ctx.failures, ...docs.flatMap((d) => checkErrors(d, ctx.lint).map((p) => ({ file: d.name, path: p.path, message: p.message })))] },
  { name: 'links', run: (docs) => { const cache = new Map(); return docs.flatMap((d) => missingLinks(d.file, d.doc, cache).missing.map((l) => ({ file: d.name, path: l.path, message: `${shown(l.href)} is not there` }))); } },
  { name: 'accessibility', run: (docs, ctx) => docs.map((d) => ({ d, score: accessibilityOf(d.doc).score })).filter((r) => r.score < ctx.minA11y).map(({ d, score }) => ({ file: d.name, path: '', message: `scores ${score}, under ${ctx.minA11y}` })) },
  { name: 'drafts', skipped: 'doc status is not in portable-doc yet' },
  { name: 'reviews', skipped: 'review dates are not in portable-doc yet' },
  { name: 'translations', run: (docs, ctx) => translationReport(docs, 'en', ctx.layout).problems.filter((p) => p.kind === 'missing').map((p) => ({ file: p.translation, path: '', message: `no ${p.lang} translation of ${shown(p.source)}` })) },
];
export const AREA_NAMES = AREAS.map((a) => a.name);

// validate's errors, and lint's problems from the rules portable-doc.json's lint.severity makes errors.
function checkErrors(d, lint) {
  const out = RUN.validate(d.file, d.doc);
  if (lint) for (const p of RUN.lint(d.file, d.doc, lint)) if (lint.severity[p.rule] === 'error') out.push(p);
  return out;
}

export const order = 8.79;
export const synopsis = '[folder] [--json] [--skip area[,area]]';
export const summary = 'run the release checks a docs team needs before publishing and print pass or fail per area';
export const usage = `Usage: portable-doc preflight [folder] [--json] [--skip area[,area]]

Runs the checks a docs release needs over the .json docs under the folder (default the working one):
  check          validate's errors, a doc that cannot be read, and lint problems from the rules
                 portable-doc.json's lint.severity makes errors
  links          relative links and #anchors that are not there, as links --check finds them
  accessibility  docs whose accessibility score is under portable-doc.json's preflight.minA11y
                 (default ${DEFAULT_MIN_A11Y})
  drafts         skipped: doc status is not in portable-doc yet
  reviews        skipped: review dates are not in portable-doc yet
  translations   source docs with no translation, as translations finds them (source en)
Prints one line per area, pass, fail with its count or skipped with why, then the first five
problems of each area that fails. At most ${MAX_DOCS.toLocaleString('en')} docs.
  --skip area[,area]  leave these areas out
  --json   print { areas: [{ name, status, count, problems: [{ file, path, message }], reason? }] }
Exit: 0 every area passed or was skipped, 1 an area fails, 2 usage error.`;

export const flags = { '--json': 'json', '--skip': 'skip=' };

const SHOWN = 5;

/** The areas --skip names; an unknown one is a usage error that lists them. */
function skippedAreas(value) {
  if (value === undefined) return new Set();
  const names = value.split(',').map((n) => n.trim());
  for (const n of names) if (!AREA_NAMES.includes(n)) throw new UsageError(`unknown area ${shown(n)} in --skip; the areas: ${AREA_NAMES.join(', ')}`);
  return new Set(names);
}

/** Each area not in `skip` over `docs` ([{ file, name, doc }]): [{ name, status, count, problems, reason? }]. */
export function preflightAreas(docs, ctx, skip = new Set()) {
  return AREAS.filter((a) => !skip.has(a.name)).map((a) => {
    if (a.skipped) return { name: a.name, status: 'skipped', count: 0, problems: [], reason: a.skipped };
    const problems = a.run(docs, ctx);
    return { name: a.name, status: problems.length ? 'fail' : 'pass', count: problems.length, problems };
  });
}

function areasText(areas) {
  const width = areas.reduce((w, a) => Math.max(w, a.name.length), 0);
  const head = (a) => `${a.name.padEnd(width)}  ${a.status === 'fail' ? `fail ${a.count}` : a.status === 'skipped' ? `skipped: ${a.reason}` : 'pass'}\n`;
  const at = (p) => `  ${shown(p.file)}${p.path ? ` at ${shown(p.path)}` : ''}: ${shown(p.message)}\n`;
  const failing = areas.filter((a) => a.status === 'fail').map((a) => `\n${a.name}:\n${a.problems.slice(0, SHOWN).map(at).join('')}${a.count > SHOWN ? `  and ${a.count - SHOWN} more\n` : ''}`);
  return areas.map(head).join('') + failing.join('');
}

/** One doc of the folder, read inside it (inside-folder.js): { doc } or { failure } in plain words; over 32 MiB is a usage error. */
function readDoc(folder, file, name) {
  let text;
  try {
    text = utf8Text(readInside(folder, path.resolve(file), { max: MAX_DOC_BYTES }));
  } catch (error) {
    if (error.code === 'ETOOBIG') throw new UsageError(`${shown(file)} is over 32 MiB; give a folder without it`);
    return { failure: error.code === 'EOUTSIDE' ? 'leads outside the folder' : error.code === 'ENOTFILE' ? 'is not a plain file' : readWords(error) };
  }
  const parsed = parseDoc(name, text);
  if (parsed.failure) return { failure: parsed.failure.message };
  return isRenderable(parsed.doc) ? { doc: parsed.doc } : { failure: 'not a doc: a blocks array or { "blocks": [...] }' };
}

export async function run(args, io) {
  const { files, opts } = parseArgs(flags, args);
  if (files.length > 1) throw new UsageError('preflight takes one folder');
  const folder = files[0] ?? '.';
  if (folder === '-' || !isFolder(folder)) throw new UsageError(`${shown(folder)} is not a folder; preflight reads a folder of docs`);
  const skip = skippedAreas(opts.skip);
  const config = readConfig(path.resolve(folder));
  const inputs = jsonFiles(folder, config);
  if (inputs.length > MAX_DOCS) throw new UsageError(`${inputs.length} docs, more than ${MAX_DOCS}; give a smaller folder`);
  const docs = [];
  const failures = [];
  for (const file of inputs) {
    const name = path.relative(folder, file).split(path.sep).join('/');
    const input = readDoc(folder, file, name);
    if (input.failure) failures.push({ file: name, path: '', message: input.failure });
    else docs.push({ file, name, doc: input.doc });
  }
  const lint = lintOptionsOf({}, config);
  const errorRules = Object.values(lint.severity ?? {}).includes('error');
  const ctx = { failures, lint: errorRules ? lint : null, minA11y: config?.preflight?.minA11y ?? DEFAULT_MIN_A11Y, layout: config?.translations?.layout ?? null };
  const areas = preflightAreas(docs, ctx, skip);
  io.stdout(opts.json ? jsonText({ areas }) : areasText(areas));
  return areas.some((a) => a.status === 'fail') ? 1 : 0;
}

export const readme = `## Preflight

\`\`\`console
$ npx portable-doc preflight docs
check          fail 1
links          fail 1
accessibility  pass
drafts         skipped: doc status is not in portable-doc yet
reviews        skipped: review dates are not in portable-doc yet
translations   pass

check:
  broken.json at /blocks/0/type: "nope" is not a PortableDoc block type

links:
  guide.json at /blocks/2: ./setup.json is not there
\`\`\`

Before a docs release, \`preflight\` runs the checks a docs team would run one by
one, through each command's own code: \`check\`'s errors (validate, docs that
cannot be read, and lint rules \`portable-doc.json\`'s \`lint.severity\` makes
errors), dead relative links and anchors as \`links --check\` finds them, docs
scoring under \`preflight.minA11y\` (default ${DEFAULT_MIN_A11Y}) on \`accessibility\`, and
source docs with no translation as \`translations\` finds them. Draft and review
checks are listed as skipped until doc status and review dates are in
portable-doc. Each area gets one line, pass, fail with its count, or skipped
with why, then the first five problems of each area that fails; it exits 1
when any area fails. \`--skip links,translations\` leaves areas out, and
\`--json\` prints \`{ areas: [{ name, status, count, problems, reason? }] }\`.`;
