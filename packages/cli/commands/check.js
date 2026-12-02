// SPDX-License-Identifier: Apache-2.0
// `portable-doc check`: the checks a docs folder needs in CI, in one run with one exit code:
// validate (schema errors), lint (authoring problems) and links --check (relative links to missing files).

import { validate } from '@portable-doc/validate';
import { fixFiles } from '../check-fix.js';
import { githubError, isFolder, jsonFiles } from '../check.js';
import { readConfig, withLint } from '../config.js';
import { UsageError, jsonText, load, parseArgs } from '../shared.js';
import { shown } from '../words.js';
import { ignored, lint, maxWords, only } from './lint.js';
import { missingLinks } from './links.js';

export const order = 8.8;
export const synopsis = '<file...>';
export const summary = 'run validate, lint and links --check over docs with one exit code';
export const usage = `Usage: portable-doc check <file...> [--json | --github] [--skip check[,check]] [--fix] [--ignore rule[,rule]] [--max-words n] [--no-config]

Runs three checks over the same docs, in order: validate (schema errors), lint (authoring
problems) and links (relative links to missing files, as links --check).
A folder stands for every .json file under it. Not for stdin.
One line per problem: file: check rule at /block/path: message; then one line per check with its count.
  --json   print the problems as a JSON list of { file, check, rule, path, message }; a file
           it cannot read or parse is a row with check read, rule read or json (and line, column)
  --github print each problem as a GitHub Actions annotation on its file (validate as
           ::error, lint and links as ::warning), then a ::notice with the counts
  --skip   leave these checks out, comma-separated: validate, lint, links
  --ignore leave these lint rules out (and unfixed with --fix), as lint --ignore
  --max-words <n>   the most words a paragraph may hold, as lint --max-words (default 150)
  --fix    first rewrite each doc in place as upgrade --write and lint --fix do, naming each
           file it changed (file: fixed 3 (upgrade 1, lint 2)), then check what is left; a doc
           whose repeated key or inexact number a rewrite would change is left as it is, named
  --no-config  leave portable-doc.json out: its lint choices and exclude globs (a flag given wins over it anyway)
Exit: 0 no problems, 1 a problem listed, 2 usage error, unreadable file or bad JSON.`;

const flags = { '--json': 'json', '--github': 'github', '--skip': 'skip=', '--fix': 'fix', '--ignore': 'ignore=', '--max-words': 'maxWords=', '--no-config': 'noConfig' };
/** The checks, in the order they run. */
export const CHECKS = ['validate', 'lint', 'links'];

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const blocksOf = (doc) => (Array.isArray(doc) ? doc : isMap(doc) ? doc.blocks : []);

/** Each check's problems in one doc, as { rule, path, message }; `o` holds lint's { ignore, maxWords }. */
const RUN = {
  validate: (file, doc) => {
    const result = validate(doc);
    return result.ok ? [] : result.errors.map((e) => ({ rule: e.code, path: e.path, message: e.message }));
  },
  lint: (file, doc, o) => lint(blocksOf(doc), { maxWords: o.maxWords }).filter((p) => !o.ignore.has(p.rule)),
  links: (file, doc) => missingLinks(file, doc).missing.map((l) => ({ rule: 'missing', path: l.path, message: `${shown(l.href)} is not there` })),
};

/** The check names in --skip's value; an unknown one is a usage error that lists the checks. */
function skipped(value) {
  if (value === undefined) return new Set();
  const names = value.split(',').map((n) => n.trim());
  for (const n of names) if (!CHECKS.includes(n)) throw new UsageError(`unknown check ${shown(n)} in --skip; the checks: ${CHECKS.join(', ')}`);
  return new Set(names);
}

/** A problem row as check prints it, one line. */
export const line = (p) => `${p.file}: ${p.check} ${p.rule} at ${shown(p.path) || '(root)'}: ${shown(p.message)}\n`;
const count = (check, n) => `${check}: ${n} problem${n === 1 ? '' : 's'}`;
/** A problem as a GitHub annotation on its file: validate's an error, the others a warning. */
const annotation = (p) => `${githubError({ file: p.file, title: `${p.check} ${p.rule}` }, `${p.path || '(root)'}: ${p.message}`, p.check === 'validate' ? 'error' : 'warning')}\n`;

/**
 * What --skip, --ignore, --max-words and --no-config in `opts` ask for, with portable-doc.json's lint
 * choices filled in: { checks, lintOptions, config }. A bad value is a usage error, as in check.
 */
export function plan(opts) {
  const skip = skipped(opts.skip);
  if (skip.has('lint') && (opts.ignore !== undefined || opts.maxWords !== undefined)) throw new UsageError('--ignore and --max-words set lint, so they cannot go with --skip lint');
  const config = opts.noConfig ? null : readConfig();
  const o = withLint(opts, config);
  const lintOptions = { ignore: o.only !== undefined ? only(o.only) : ignored(o.ignore), maxWords: maxWords(o.maxWords) };
  return { checks: CHECKS.filter((c) => !skip.has(c)), lintOptions, config };
}

/** One check's problems in a loaded doc `d` ({ file, name, doc }), as rows of { file, check, rule, path, message }. */
export const problemsIn = (check, d, lintOptions) => RUN[check](d.file, d.doc, lintOptions).map((p) => ({ file: d.name, check, rule: p.rule, path: p.path, message: p.message }));

export async function run(args, io) {
  const { files, opts } = parseArgs(flags, args);
  if (opts.github && opts.json) throw new UsageError('--github and --json cannot be used together');
  const { checks, lintOptions, config } = plan(opts);
  if (!files.length || files.includes('-')) throw new UsageError('give a file or folder; check does not read stdin');
  const inputs = files.flatMap((f) => (isFolder(f) ? jsonFiles(f, config) : [f]));
  const docs = [];
  const unread = []; // under --json, a file it cannot read or parse, as a row
  // --fix names each fixed file on stdout, or on stderr when stdout is the JSON list.
  let failed = opts.fix ? await fixFiles(inputs, io, opts.json ? io.stderr : io.stdout, lintOptions.ignore) : false;
  for (const file of inputs) {
    const input = await load(file, io);
    if (input.failure) {
      failed = true;
      const f = input.failure;
      if (opts.github) io.stdout(`${githubError({ file: input.name, title: f.kind, line: f.line, col: f.column }, f.message)}\n`);
      else if (opts.json) unread.push({ file: input.name, check: 'read', rule: f.kind, path: '', message: f.message, ...(f.line ? { line: f.line, column: f.column } : {}) });
      else io.stderr(`${input.name}: ${f.message}\n`);
    } else docs.push({ file, name: input.name, doc: input.doc });
  }
  const problems = unread;
  for (const check of checks) {
    for (const d of docs) for (const p of problemsIn(check, d, lintOptions)) problems.push(p);
  }
  const counts = checks.map((check) => count(check, problems.filter((p) => p.check === check).length));
  if (opts.json) io.stdout(jsonText(problems));
  else if (opts.github) io.stdout(problems.map(annotation).join('') + githubError({ title: 'check' }, counts.join('; '), 'notice') + '\n');
  else io.stdout(problems.map(line).join('') + counts.map((c) => `${c}\n`).join(''));
  return failed ? 2 : problems.length ? 1 : 0;
}

export const readme = `## Check

\`\`\`console
$ npx portable-doc check content/
content/broken.json: validate unknown_block_type at /blocks/1/type: "nope" is not a PortableDoc block type
content/notes.json: lint image-alt at /blocks/5: the image has no alt text; say what it shows in alt
content/notes.json: links missing at /blocks/6: ./guide.json is not there
validate: 1 problem
lint: 1 problem
links: 1 problem
\`\`\`

The three checks a docs folder needs before a merge, in one step with one exit
code: \`validate\` (schema errors), \`lint\` (authoring problems) and \`links\`
(relative links to files that are not there, as \`links --check\`), run in that
order over the same files. A folder stands for every \`.json\` file under it.
One line per problem, \`file: check rule at /path: message\`, then one line per
check with its count. \`--skip lint,links\` leaves checks out; an unknown check
name is a usage error. \`--ignore bare-url\` and \`--max-words 250\` set lint
as \`lint --ignore\` and \`lint --max-words\` do, so a team's lint choices hold
in the one CI step; an ignored rule is not fixed by \`--fix\` either. An
unknown rule, fewer than 20 words, or either with \`--skip lint\` is a usage
error. \`--json\` prints a list of \`{ file, check, rule, path, message }\`;
a file it cannot read or parse is a row in it too, with check \`read\`, rule
\`read\` or \`json\` and, for bad JSON, its \`line\` and \`column\`.
\`--github\` prints each problem as a GitHub Actions annotation on
its file, titled \`check rule\` (validate as \`::error\`, lint and links as
\`::warning\`), then a \`::notice\` with the counts, so a pull request shows each
problem where it is; it cannot go with \`--json\`. Exit 0 when every check
is clean, 1 when any lists a problem, 2 for a usage error, an unreadable file or
bad JSON. It does not read stdin.

\`\`\`console
$ npx portable-doc check content/ --fix
content/old.json: fixed 3 (upgrade 1, lint 2)
content/notes.json: lint image-alt at /blocks/5: the image has no alt text; say what it shows in alt
validate: 0 problems
lint: 1 problem
links: 0 problems
\`\`\`

\`--fix\` first rewrites each doc in place the way \`upgrade --write\` (old
field names to current) and \`lint --fix\` (heading jumps, empty paragraphs)
do, and names each file it changed with how many fixes of each, then runs the
checks on the fixed files, so what is left is what needs a person. A doc with a
key repeated in one object, or a number JSON cannot keep exactly, is left as it
is and named on stderr. With \`--json\` the fixed files are named on stderr;
with \`--github\` what is left is still annotated.`;
