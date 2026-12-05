// SPDX-License-Identifier: Apache-2.0
// `portable-doc preflight [folder]`: the checks a docs team runs before a release, in one go, each through
// its command's own function (no subprocess): check's errors, dead links, accessibility scores and missing
// translations, with one pass, fail or skipped line per area. Drafts and review dates are listed as skipped:
// docs have no published status or review date to check yet.

import path from 'node:path';
import { isFolder, jsonFiles } from '../check.js';
import { readConfig } from '../config.js';
import { MAX_DOCS } from '../index-file.js';
import { loadDoc } from '../load-doc.js';
import { UsageError, jsonText, parseArgs } from '../shared.js';
import { shown } from '../words.js';
import { accessibilityOf } from './accessibility.js';
import { RUN, citeKeysOf, lintOptionsOf } from './check.js';
import { translationReport } from './translations.js';

/** The areas, in the order they run and print. */
export const AREAS = ['check', 'links', 'accessibility', 'drafts', 'reviews', 'translations'];
/** Why an area is always skipped: what it needs that docs do not have yet. */
const NOT_YET = {
  drafts: 'needs a published or draft status on docs, which the format does not have yet',
  reviews: 'needs review dates on docs, which the format does not have yet',
};
/** The score a doc must reach when portable-doc.json sets no preflight.minA11y. */
export const MIN_A11Y = 90;
const SHOWN = 5;

export const order = 8.81;
export const synopsis = '[folder] [--skip <area>] [--json]';
export const summary = 'run the release checks over a docs folder and print one pass or fail line per area';
export const usage = `Usage: portable-doc preflight [folder] [--skip <area>] [--json]

Runs the checks a docs team runs before a release over the .json docs under the folder (default
the working one), each through its own command's code, and prints one line per area, pass, fail
with a count, or skipped with the reason, then the first ${SHOWN} problems of each failing area:
  check          validate's errors, lint problems lint.severity makes errors, and size budgets
  links          relative and #name links that go nowhere, and [@key] citations
  accessibility  docs scoring under portable-doc.json's preflight.minA11y (default ${MIN_A11Y})
  drafts         skipped: docs have no published or draft status yet
  reviews        skipped: docs have no review dates yet
  translations   source docs with no translation in a language others have
At most ${MAX_DOCS.toLocaleString('en')} docs.
  --skip <area>  leave out these areas, a comma between names
  --json         print { areas: [{ name, status, count, problems: [{ file, path, message }], reason }] }
Exit: 0 every area passed or was skipped, 1 an area failed, 2 usage error, unreadable file, bad JSON
or not a doc.`;

export const flags = { '--skip': 'skip=', '--json': 'json' };

/** The areas --skip names; an unknown one is a usage error that lists them. */
function skippedAreas(value) {
  if (value === undefined) return new Set();
  const names = value.split(',').map((n) => n.trim());
  for (const n of names) if (!AREAS.includes(n)) throw new UsageError(`unknown area ${shown(n)} in --skip; the areas: ${AREAS.join(', ')}`);
  return new Set(names);
}

/**
 * Each area's problems for `docs` ([{ file, name, doc }], name from `folder`), with `config` (readConfig's, or null):
 * a function per area giving [{ file, path, message }].
 */
function areaRuns(folder, docs, config) {
  const lintOptions = lintOptionsOf({}, config);
  const budget = { budget: config?.budget ? { budget: config.budget, dir: config.dir } : null };
  // check's rows name their rule (a validate code, a lint rule, a budget); a links row is always a missing address.
  const row = (file, p, named = true) => ({ file, path: p.path ?? '', message: named ? `${p.rule}: ${p.message}` : p.message });
  return {
    check: () =>
      docs.flatMap(({ file, doc }) => [
        ...RUN.validate(file, doc).map((p) => row(file, p)),
        ...RUN.lint(file, doc, lintOptions).filter((p) => lintOptions.severity?.[p.rule] === 'error').map((p) => row(file, p)),
        ...RUN.budget(file, doc, budget).map((p) => row(file, p)),
      ]),
    links: () => {
      const citeKeys = citeKeysOf(config);
      return docs.flatMap(({ file, doc }) => RUN.links(file, doc, { citeKeys }).map((p) => row(file, p, false)));
    },
    accessibility: () => {
      const min = config?.preflight?.minA11y ?? MIN_A11Y;
      return docs.flatMap(({ file, doc }) => {
        const { score, top } = accessibilityOf(doc);
        return score < min ? [{ file, path: '', message: `scores ${score}, under ${min}${top.length ? `; first ${top[0].fix}` : ''}` }] : [];
      });
    },
    translations: () =>
      translationReport(docs, 'en', config?.translations?.layout ?? null)
        .problems.filter((p) => p.kind === 'missing')
        .map((p) => ({ file: path.join(folder, p.source), path: '', message: `no ${p.lang} translation (${p.translation})` })),
  };
}

const areaLine = (a) => `${a.name.padEnd(14)} ${a.status}${a.status === 'fail' ? `  ${a.count}` : a.status === 'skipped' ? `  ${a.reason}` : ''}\n`;
const problemLine = (p) => `  ${shown(p.file)}${p.path ? ` at ${shown(p.path)}` : ''}: ${shown(p.message)}\n`;

function text(areas) {
  const failed = areas.filter((a) => a.status === 'fail');
  const details = failed.map((a) => {
    const more = a.count > SHOWN ? `  and ${a.count - SHOWN} more\n` : '';
    return `\n${a.name}: ${a.count} problem${a.count === 1 ? '' : 's'}\n${a.problems.slice(0, SHOWN).map(problemLine).join('')}${more}`;
  });
  const n = (status) => areas.filter((a) => a.status === status).length;
  return `${areas.map(areaLine).join('')}${details.join('')}\n${n('fail')} failed, ${n('pass')} passed, ${n('skipped')} skipped\n`;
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
  let failed = false;
  for (const file of inputs) {
    const input = await loadDoc(file, io);
    if (input.failure) {
      failed = true;
      io.stderr(`${input.name}: ${input.failure.message}\n`);
    } else docs.push({ file: input.name, name: path.relative(folder, file).split(path.sep).join('/'), doc: input.doc });
  }
  const runs = areaRuns(folder, docs, config);
  const areas = AREAS.map((name) => {
    const reason = skip.has(name) ? 'left out by --skip' : NOT_YET[name] ?? null;
    if (reason) return { name, status: 'skipped', count: 0, problems: [], reason };
    const problems = runs[name]();
    return { name, status: problems.length ? 'fail' : 'pass', count: problems.length, problems, reason: null };
  });
  io.stdout(opts.json ? jsonText({ areas }) : text(areas));
  if (failed) return 2;
  return areas.some((a) => a.status === 'fail') ? 1 : 0;
}

export const readme = `## Preflight

\`\`\`console
$ npx portable-doc preflight docs
check          fail  1
links          fail  1
accessibility  pass
drafts         skipped  needs a published or draft status on docs, which the format does not have yet
reviews        skipped  needs review dates on docs, which the format does not have yet
translations   fail  2

check: 1 problem
  docs/broken.json at /blocks/1/type: unknown_block_type: "paragraf" is not a PortableDoc block type

links: 1 problem
  docs/guide.json at /blocks/1: ./tides.json is not there

translations: 2 problems
  docs/broken.json: no nb translation (broken.nb.json)
  docs/notes.json: no nb translation (notes.nb.json)

3 failed, 1 passed, 2 skipped
\`\`\`

The checks a docs team runs before a release, in one go over a folder (the
working one when none is given), each through its own command's code: \`check\`'s
errors (validate's, the lint rules \`lint.severity\` in \`portable-doc.json\` makes
errors, and size budgets), dead relative and \`#name\` links and \`[@key]\`
citations as \`links --check\` finds them, docs whose \`accessibility\` score is
under \`preflight.minA11y\` in \`portable-doc.json\` (90 when unset), and source
docs with no translation in a language others have, as \`translations\` reads the
folder. Drafts and review dates are listed as skipped, with the reason: docs
have no published status or review date to check yet. One line per area, pass,
fail with a count, or skipped, then the first five problems of each failing
area. \`--skip links,translations\` leaves areas out; \`--json\` prints
\`{ areas: [{ name, status, count, problems, reason }] }\` with every problem.
Exit 0 when every area passed or was skipped, 1 when one failed, 2 for a usage
error or a doc that cannot be read.`;
