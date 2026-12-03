// SPDX-License-Identifier: Apache-2.0
// `portable-doc check`: the checks a docs folder needs in CI, in one run with one exit code:
// validate (schema errors), lint (authoring problems) and links --check (relative links to missing files),
// then budget (docs and sections over portable-doc.json's word and reading-time limits) when it sets one.

import fs from 'node:fs';
import path from 'node:path';
import { validate } from '@portable-doc/validate';
import { limitsFor, overBudget } from '../budget.js';
import { changedDocs, stagedDocs } from '../changed-docs.js';
import { entriesOf, folderOf, fromDir, holdBaseline, readBaseline, writeBaseline } from '../check-baseline.js';
import { fixFiles } from '../check-fix.js';
import { gitlabIssues } from '../check-gitlab.js';
import { junitXml } from '../check-junit.js';
import { sarifLog } from '../check-sarif.js';
import { githubError, isFolder, jsonFiles } from '../check.js';
import { CONFIG_FILE, excluder, readConfig, withLint } from '../config.js';
import { UsageError, jsonText, load, parseArgs, sameFile, writeWords } from '../shared.js';
import { shown } from '../words.js';
import { ignored, lint, maxSentenceWords, maxWords, only } from './lint.js';
import { missingLinks } from './links.js';

export const order = 8.8;
export const synopsis = '<file...>';
export const summary = 'run validate, lint, links --check and size budgets over docs with one exit code';
export const usage = `Usage: portable-doc check <file...> [--json | --github | --sarif | --junit | --gitlab [-o file]] [--skip check[,check]] [--fix] [--ignore rule[,rule]] [--max-words n] [--no-config]
       [--baseline file [--prune-baseline] | --write-baseline file]
       portable-doc check --staged [-- pathspec...] [options]
       portable-doc check --since <ref> [-- pathspec...] [options]

Runs three checks over the same docs, in order: validate (schema errors), lint (authoring
problems) and links (relative links to missing files, as links --check), and a fourth, budget,
when portable-doc.json sets one: each doc and top-level section over its word or reading-time
limit, counted as stats and stats --sections count them.
A folder stands for every .json file under it. Not for stdin.
One line per problem: file: check rule at /block/path: message; then one line per check with its count.
  --json   print the problems as a JSON list of { file, check, rule, path, message }; a file
           it cannot read or parse is a row with check read, rule read or json (and line, column)
  --github print each problem as a GitHub Actions annotation on its file (validate as
           ::error, lint and links as ::warning), then a ::notice with the counts
  --sarif  print the problems as one SARIF 2.1.0 log for GitHub code scanning and other review
           tools: a rule per validate code, lint rule and links check, and a result per problem
           (validate and links as error, lint as warning) on its file, block pointer and line
  --junit  print the problems as JUnit XML for Jenkins, GitLab and Azure DevOps test tabs: a
           testsuite per check, a testcase per file, a failure per problem (rule, block path, line)
  --gitlab print the problems as a GitLab Code Quality report: an issue per problem with its
           check/rule, a fingerprint stable while the problem stays, severity (lint minor, the
           others major) and its file and line
  -o, --output <file>   with --sarif, --junit or --gitlab, write the report to this file instead of stdout ("-" is stdout); never an input
  --skip   leave these checks out, comma-separated: validate, lint, links, budget
  --ignore leave these lint rules out (and unfixed with --fix), as lint --ignore
  --max-words <n>   the most words a paragraph may hold, as lint --max-words (default 150)
  --fix    first rewrite each doc in place as upgrade --write, lint --fix and links --check --fix do, naming each
           file it changed (file: fixed 3 (upgrade 1, lint 2)) and each link it mended, then check what is left; a doc
           whose repeated key or inexact number a rewrite would change is left as it is, named;
           with --skip links, links are left as written
  --staged the staged version of each added, copied, modified or renamed .json doc, as validate
           --staged reads it; the files given are git pathspecs. Cannot go with --fix
  --since <ref>  each .json doc added, copied, modified or renamed since the merge base of <ref>
           and HEAD, as validate --since; deleted ones are skipped. Cannot go with --staged
           Links are still looked up in the working tree.
  --write-baseline <file>  record every problem found in this file, each by a fingerprint that holds while its
           block moves (its id, else its text), then exit 0. Cannot go with --staged or --since
  --baseline <file>  leave out the problems the file records, name how many, and fail only on the rest; name
           each recorded problem now gone (fixed). portable-doc.json's baseline gives it with no flag
  --prune-baseline  with a baseline, rewrite it without its fixed problems
  --no-config  leave portable-doc.json out: its lint choices, budget and exclude globs (a flag given wins over it anyway)
Exit: 0 no problems, 1 a problem listed, 2 usage error, unreadable file, bad JSON, an -o file it cannot write,
--staged or --since outside a git checkout, an unknown --since ref, or a baseline it cannot read or write.`;

export const flags = { '--json': 'json', '--github': 'github', '--sarif': 'sarif', '--junit': 'junit', '--gitlab': 'gitlab', '--output': 'output=', '-o': 'output=', '--skip': 'skip=', '--fix': 'fix', '--ignore': 'ignore=', '--max-words': 'maxWords=', '--no-config': 'noConfig', '--staged': 'staged', '--since': 'since=', '--baseline': 'baseline=', '--write-baseline': 'writeBaseline=', '--prune-baseline': 'pruneBaseline' };
/** The checks, in the order they run. */
export const CHECKS = ['validate', 'lint', 'links', 'budget'];

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const blocksOf = (doc) => (Array.isArray(doc) ? doc : isMap(doc) ? doc.blocks : []);

/**
 * Each check's problems in one doc, as { rule, path, message }; `o` holds lint's { ignore, maxWords, maxSentenceWords, terms, headingCase }
 * and budget's `budget`, the config's { budget, dir } (none: budget finds nothing).
 */
export const RUN = {
  validate: (file, doc) => {
    const result = validate(doc);
    return result.ok ? [] : result.errors.map((e) => ({ rule: e.code, path: e.path, message: e.message }));
  },
  lint: (file, doc, o) => lint(blocksOf(doc), { maxWords: o.maxWords, maxSentenceWords: o.maxSentenceWords, terms: o.terms, headingCase: o.headingCase }).filter((p) => !o.ignore.has(p.rule)),
  links: (file, doc) => missingLinks(file, doc).missing.map((l) => ({ rule: 'missing', path: l.path, message: `${shown(l.href)} is not there` })),
  budget: (file, doc, o) => (o.budget ? overBudget(doc, limitsFor(o.budget.budget, o.budget.dir, file)) : []),
};

/** lint's options for RUN, from the flags in `opts` and portable-doc.json's lint choices (`config`, null for none). */
export function lintOptionsOf(opts, config) {
  const o = withLint(opts, config);
  return { ignore: o.only !== undefined ? only(o.only) : ignored(o.ignore), maxWords: maxWords(o.maxWords), maxSentenceWords: maxSentenceWords(o.maxSentenceWords), terms: o.terms, headingCase: o.headingCase };
}

/** The check names in --skip's value; an unknown one is a usage error that lists the checks. */
export function skipped(value) {
  if (value === undefined) return new Set();
  const names = value.split(',').map((n) => n.trim());
  for (const n of names) if (!CHECKS.includes(n)) throw new UsageError(`unknown check ${shown(n)} in --skip; the checks: ${CHECKS.join(', ')}`);
  return new Set(names);
}

/** Whether a changed doc is left out as a folder walk leaves it out: portable-doc.json itself, or one the config excludes. */
function left(config) {
  const excluded = excluder(config);
  return (file) => {
    if (path.basename(file) === CONFIG_FILE) return true;
    try {
      return excluded(file);
    } catch {
      return false; // its folder is gone from the working tree (a staged doc deleted since)
    }
  };
}

export const line = (p) => `${p.file}: ${p.check} ${p.rule} at ${shown(p.path) || '(root)'}: ${shown(p.message)}\n`;
/** A baseline entry no longer found. */
const fixedLine = (e) => `${e.file}: fixed ${e.check} ${e.rule} at ${shown(e.path) || '(root)'}, in the baseline\n`;
const count = (check, n) => `${check}: ${n} problem${n === 1 ? '' : 's'}`;
/** A problem as a GitHub annotation on its file: validate's an error, the others a warning. */
const annotation = (p) => `${githubError({ file: p.file, title: `${p.check} ${p.rule}` }, `${p.path || '(root)'}: ${p.message}`, p.check === 'validate' ? 'error' : 'warning')}\n`;

export async function run(args, io) {
  const { files, opts } = parseArgs(flags, args);
  if (opts.github && opts.json) throw new UsageError('--github and --json cannot be used together');
  const report = ['sarif', 'junit', 'gitlab'].find((f) => opts[f]);
  const forms = ['json', 'github', 'sarif', 'junit', 'gitlab'].filter((f) => opts[f]);
  if (forms.length > 1) throw new UsageError(`--${forms[1]} cannot be used with --${forms[0]}`);
  if (opts.output !== undefined && !report) throw new UsageError('-o goes with --sarif, --junit or --gitlab');
  const skip = skipped(opts.skip);
  if (skip.has('lint') && (opts.ignore !== undefined || opts.maxWords !== undefined)) throw new UsageError('--ignore and --max-words set lint, so they cannot go with --skip lint');
  const config = opts.noConfig ? null : readConfig();
  const lintOptions = lintOptionsOf(opts, config);
  const options = { ...lintOptions, budget: config?.budget ? { budget: config.budget, dir: config.dir } : null };
  const changed = opts.staged || opts.since !== undefined;
  if (opts.staged && opts.since !== undefined) throw new UsageError('--since and --staged cannot be used together');
  if (opts.staged && opts.fix) throw new UsageError('--fix rewrites the working tree, so it cannot go with --staged');
  if (!changed && (!files.length || files.includes('-'))) throw new UsageError('give a file or folder; check does not read stdin');
  const write = opts.writeBaseline !== undefined;
  if (write && opts.baseline !== undefined) throw new UsageError('--baseline and --write-baseline cannot be used together');
  if (write && changed) throw new UsageError('--write-baseline records every problem, so it cannot go with --staged or --since');
  const baseFile = write ? opts.writeBaseline : (opts.baseline ?? (config?.baseline ? path.resolve(config.dir, config.baseline) : undefined));
  if (opts.pruneBaseline && (write || baseFile === undefined)) throw new UsageError("--prune-baseline goes with --baseline or portable-doc.json's baseline");
  const base = baseFile !== undefined && !write ? readBaseline(baseFile) : null;
  if (base?.error) {
    io.stderr(`${base.error}\n`);
    return 2;
  }
  // the baseline is not a doc, even in the folder checked
  const notBase = (f) => baseFile === undefined || !sameFile(f, baseFile);
  // budget runs only when portable-doc.json sets one.
  const checks = CHECKS.filter((c) => !skip.has(c) && (c !== 'budget' || options.budget));
  let inputs;
  let preloaded; // under --staged or --since, the changed docs as git gave them, read once
  if (changed) {
    const got = opts.staged ? stagedDocs(files) : changedDocs(opts.since, files);
    if (!got || got.error) {
      io.stderr(`portable-doc check: ${got ? got.error : '--staged needs a git checkout, and this folder is not in one'}\n`);
      return 2;
    }
    const out = left(config);
    preloaded = (opts.staged ? got : got.docs).filter((d) => !out(d.name) && notBase(d.name));
    inputs = preloaded.map((d) => d.name);
    // --fix rewrites these files, so they are read again after it.
    if (opts.fix) preloaded = undefined;
  } else inputs = files.flatMap((f) => (isFolder(f) ? jsonFiles(f, config) : [f])).filter(notBase);
  if (opts.output !== undefined && opts.output !== '-' && inputs.some((f) => sameFile(f, opts.output))) throw new UsageError('-o would overwrite an input');
  const docs = [];
  const sources = new Map(); // under --sarif, --junit or --gitlab, each shown name's file
  const unread = []; // under --json, --sarif, --junit or --gitlab, a file it cannot read or parse, as a row
  // --fix names each fixed file on stdout, or on stderr when stdout is the JSON list or a report.
  let failed = opts.fix ? await fixFiles(inputs, io, opts.json || report ? io.stderr : io.stdout, lintOptions.ignore, lintOptions.terms, !skip.has('links'), lintOptions.headingCase) : false;
  for (const [i, file] of inputs.entries()) {
    const input = preloaded ? preloaded[i] : await load(file, io);
    sources.set(input.name, file);
    if (input.failure) {
      failed = true;
      const f = input.failure;
      if (opts.github) io.stdout(`${githubError({ file: input.name, title: f.kind, line: f.line, col: f.column }, f.message)}\n`);
      else if (opts.json || report) unread.push({ file: input.name, check: 'read', rule: f.kind, path: '', message: f.message, ...(f.line ? { line: f.line, column: f.column } : {}) });
      else io.stderr(`${input.name}: ${f.message}\n`);
    } else docs.push({ file, name: input.name, doc: input.doc });
  }
  let problems = unread;
  for (const check of checks) {
    for (const d of docs) {
      for (const p of RUN[check](d.file, d.doc, options)) problems.push({ file: d.name, check, rule: p.rule, path: p.path, message: p.message });
    }
  }
  let held = null; // with a baseline, { hidden, fixed, pruned }
  if (baseFile !== undefined) {
    const real = folderOf(baseFile);
    const mine = entriesOf(problems, new Map(docs.map((d) => [d.name, d])), real);
    const entries = write ? mine.filter(Boolean) : base.entries;
    const hold = holdBaseline(problems, mine, entries, { checked: new Set(docs.map((d) => fromDir(real, d.file))), checks, dir: real });
    const wrong = write ? writeBaseline(baseFile, entries) : opts.pruneBaseline && hold.fixed.length ? writeBaseline(baseFile, hold.kept) : null;
    if (wrong) {
      io.stderr(`${wrong}\n`);
      return 2;
    }
    if (write) io.stderr(`${shown(baseFile)}: wrote ${entries.length} problem${entries.length === 1 ? '' : 's'} to the baseline\n`);
    held = { hidden: hold.hidden, fixed: hold.fixed, pruned: Boolean(opts.pruneBaseline && hold.fixed.length) };
    problems = hold.shown;
  }
  const counts = checks.map((check) => count(check, problems.filter((p) => p.check === check).length));
  if (held) counts.push(`baseline: ${held.hidden} hidden, ${held.fixed.length} fixed${held.pruned ? ' and pruned' : ''}`);
  if (report) {
    const log = report === 'junit' ? junitXml(problems, checks, sources) : jsonText(report === 'gitlab' ? gitlabIssues(problems, sources) : sarifLog(problems, checks, sources));
    if (held) io.stderr(`${counts.at(-1)}\n`);
    if (opts.output === undefined || opts.output === '-') io.stdout(log);
    else {
      try {
        fs.writeFileSync(opts.output, log);
      } catch (error) {
        io.stderr(`${shown(opts.output)}: ${writeWords(error)}\n`);
        return 2;
      }
    }
  } else if (opts.json) io.stdout(jsonText(held ? { problems, baselined: held.hidden, fixed: held.fixed, pruned: held.pruned } : problems));
  else if (opts.github) io.stdout(problems.map(annotation).join('') + githubError({ title: 'check' }, counts.join('; '), 'notice') + '\n');
  else io.stdout(problems.map(line).join('') + (held ? held.fixed.map(fixedLine).join('') : '') + counts.map((c) => `${c}\n`).join(''));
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

\`\`\`json
{ "budget": { "docWords": 3000, "sectionMinutes": 8, "paths": { "reference/": { "docWords": 10000 } } } }
\`\`\`

\`\`\`console
$ npx portable-doc check content/
content/guide.json: budget doc-words at (root): the doc has 4120 words, over the budget of 3000 (docWords)
content/guide.json: budget section-minutes at /blocks/14: the section "Setup" takes 9 min to read, over the budget of 8 (sectionMinutes)
validate: 0 problems
lint: 0 problems
links: 0 problems
budget: 2 problems
\`\`\`

A \`budget\` in \`portable-doc.json\` adds a fourth check, \`budget\`, so a doc
that has grown past what anyone reads fails CI: \`docWords\` and
\`docMinutes\` limit a whole doc, \`sectionWords\` and \`sectionMinutes\` each
top-level section, each optional and a whole number from 1. Words and minutes
are counted as \`stats\` and \`stats --sections\` count them (230 words a
minute, rounded up; sections cut at the shallowest heading level, blocks before
the first heading the intro), and each problem names the count, the limit and
its key, a section by its heading and first block. \`paths\` gives a folder,
from the config's folder, its own limits, which win over the budget's for
every doc under it (the deeper folder winning). Its rules are
\`doc-words\`, \`doc-minutes\`, \`section-words\` and \`section-minutes\`, in
every output form (\`budget/doc-words\` in \`--sarif\` and \`--gitlab\`).
Without a budget the check does not run and prints no count; \`--skip budget\`
or \`--no-config\` leaves it out. An unknown key or a wrong value is a config
error, exit 2. MCP \`check\` takes the same limits as its \`budget\` argument.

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
do, and names each file it changed with how many fixes of each; then it mends
each dead link with one clear match as \`links --check --fix\` does, a line each
(\`content/old.json: fixed #instal -> #install at /blocks/5\`), then runs the
checks on the fixed files, so what is left is what needs a person. A doc with a
key repeated in one object, or a number JSON cannot keep exactly, is left as it
is and named on stderr. With \`--skip links\` the links are left as written.
With \`--json\` the fixed files are named on stderr;
with \`--github\` what is left is still annotated.

\`\`\`console
$ npx portable-doc check --github --since origin/main -- 'docs/*.json'
::warning file=docs/notes.json,title=lint image-alt::/blocks/5: the image has no alt text; say what it shows in alt
::notice title=check::validate: 0 problems; lint: 1 problem; links: 0 problems
\`\`\`

\`--staged\` and \`--since <ref>\` check only the docs that changed, picked as
\`validate --staged\` and \`validate --since\` pick them: \`--staged\` the
version in git's index of each added, copied, modified or renamed \`.json\`
doc, so a half-staged file is checked as it will be committed, and \`--since\`
each doc added or changed since the merge base of the ref and \`HEAD\`,
uncommitted edits included, a deleted one skipped. Files given after \`--\` are
git pathspecs. Every output form, \`--skip\` and \`portable-doc.json\` work
as for files given; \`--fix\` goes with \`--since\` but not with
\`--staged\`, as it rewrites the working tree. Links are still looked up in
the working tree, so a changed doc that links to an unchanged one is fine.
Outside a git checkout, or with an unknown ref, it exits 2. \`hook install
--check\` puts \`check --staged\` in a pre-commit hook.

\`\`\`yaml
- run: npx portable-doc check content/ --sarif -o check.sarif
- uses: github/codeql-action/upload-sarif@v3
  if: always()
  with:
    sarif_file: check.sarif
\`\`\`

\`--sarif\` prints one SARIF 2.1.0 log, the format GitHub code scanning, GitLab
and most review tools read, so each problem stays listed on the pull request
across runs and a team can dismiss one. Its tool is \`portable-doc\`, with a
rule per validate reason code (\`validate/unknown_block_type\`), lint rule
(\`lint/image-alt\`) and links check (\`links/missing\`), each with what it
flags and the fix; each problem is a result on its file (a relative path) at its
block's JSON pointer and the line and column the block starts on, validate and
links as \`error\`, lint as \`warning\`. A file it cannot read or parse is a
result too. \`-o check.sarif\` writes the log to a file instead of stdout; it
cannot go with \`--json\` or \`--github\`, and \`--fix\` names fixed files on
stderr.

\`--junit\` prints the problems as JUnit XML, which Jenkins, GitLab and Azure
DevOps show in their test tabs: a testsuite per check that ran, a testcase per
file, and a \`failure\` per problem with its rule, block path, line and message,
so a broken doc reads as a failed test. \`--gitlab\` prints a GitLab Code
Quality report, the JSON list a merge request's Code Quality widget reads: an
issue per problem with its \`check_name\` (\`lint/image-alt\`), a fingerprint
that stays the same while the problem stays in the same file, rule and block,
severity \`major\` (validate, links) or \`minor\` (lint), and its file and
line, the line \`--sarif\` gives. Each takes \`-o file\` as \`--sarif\` does,
and check's exit code stays the same. In \`.gitlab-ci.yml\`:

\`\`\`yaml
check-docs:
  script: npx --no portable-doc check content/ --gitlab -o gl-code-quality.json
  artifacts:
    when: always
    reports:
      codequality: gl-code-quality.json
\`\`\`

\`\`\`console
$ npx portable-doc check content/ --write-baseline docs-baseline.json
docs-baseline.json: wrote 212 problems to the baseline
$ npx portable-doc check content/ --baseline docs-baseline.json
content/new.json: lint image-alt at /blocks/2: the image has no alt text; say what it shows in alt
content/old.json: fixed lint bare-url at /blocks/4, in the baseline
validate: 0 problems
lint: 1 problem
links: 0 problems
baseline: 211 hidden, 1 fixed
\`\`\`

A baseline lets an old docs folder take a new lint rule or budget without
fixing every problem first. \`--write-baseline file\` records every problem
check finds as \`{ file, check, rule, path, fingerprint }\` and exits 0 (2
for a file it cannot read). \`--baseline file\` then leaves those problems
out, counts them in a last \`baseline: n hidden, m fixed\` line, and fails
only on new ones. The fingerprint hashes the file (from the baseline's
folder), the check and rule, and the block: by its \`id\` when it has one,
else by its text, so a block that moves, or gains blocks above it, keeps
its problem hidden; an edited block without an id counts as new. Each
recorded problem that is gone, from a doc checked in this run or deleted, is
named as \`fixed\`; \`--prune-baseline\` rewrites the file without them. A
\`baseline\` key in \`portable-doc.json\` (\`"baseline":
"docs-baseline.json"\`, from its folder) gives the file with no flag, so CI
need not pass it; \`--no-config\` leaves it out. Every output form takes it:
\`--json\` prints \`{ problems, baselined, fixed, pruned }\` instead of the
list, \`--github\` adds the line to its \`::notice\`, and \`--sarif\`,
\`--junit\` and \`--gitlab\` list only the new problems and print the line
on stderr. \`--write-baseline\` cannot go with \`--staged\` or
\`--since\`, which see only some docs; \`--baseline\` can, and leaves the
entries of docs not checked as they are. The baseline file is never checked
as a doc. A missing or malformed baseline exits 2.`;
