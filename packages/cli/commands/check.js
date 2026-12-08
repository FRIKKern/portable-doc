// SPDX-License-Identifier: Apache-2.0
// `portable-doc check`: the checks a docs folder needs in CI, in one run with one exit code:
// validate (schema errors), lint (authoring problems) and links --check (relative links to missing files),
// then budget (docs and sections over portable-doc.json's word and reading-time limits) when it sets one,
// and image-size (local images whose declared size disagrees with the file) when a doc declares one.

import fs from 'node:fs';
import path from 'node:path';
import { validate } from '@portable-doc/validate';
import { overBudget } from '../budget.js';
import { limitsFor } from '../budget-paths.js';
import { affectedDocs, affectedLines } from '../check-affected.js';
import { changedDocs, mergeBase, stagedDocs } from '../changed-docs.js';
import { blockIds, missingCitations } from '../citations.js';
import { annotationLimit, annotationLines } from '../check-annotations.js';
import { applyBaseline, entriesOf, fixedLine, readBaseline } from '../check-baseline.js';
import { writeInside } from '../inside-folder.js';
import { cachePath, openCache, settingsOf } from '../check-cache.js';
import { CLI_RULE_NAMES, checksOf, isWanted, near, unknownOf, unreached, wantedRules } from '../check-rules.js';
import { fixFiles } from '../check-fix.js';
import { openProfile, profileLines } from '../check-profile.js';
import { fingerprints, gitlabIssues } from '../check-gitlab.js';
import { junitXml } from '../check-junit.js';
import { sarifLog } from '../check-sarif.js';
import { appendStepSummary } from '../check-step-summary.js';
import { problemSummary, summaryText } from '../lint-summary.js';
import { exceededLine, maxWarningsOf, warningsAgainst } from '../max-warnings.js';
import { titleOf } from '../lint-heading-title.js';
import { baseUrl, commentMarkdown } from '../check-comment.js';
import { compactLines, formatOf } from '../compact.js';
import { ndjsonWriter } from '../ndjson.js';
import { atRev } from '../diff-rev.js';
import { githubError, isFolder, jsonFiles } from '../check.js';
import { PICK_FLAGS, PICK_USAGE } from '../pick.js';
import { CONFIG_FILE, CONFIG_FLAGS, CONFIG_HELP, configOf, excluder, kindsOf, withLint } from '../config.js';
import { structureProblems } from '../kinds.js';
import { varUses, varsProblems } from '../vars.js';
import { offRules } from '../config-parse.js';
import { bareDiff, diffMode, printFixDiffs } from '../lint-fix-diff.js';
import { fixedLine as linkLine } from '../links-fix.js';
import { UsageError, configFrom, jsonText, parseArgs, parseDoc, read, sameFile, withStdinFilename, writeWords } from '../shared.js';
import { shown } from '../words.js';
import { RULES } from '../lint-core.js';
import { imageSizeProblems, sizedImages } from '../image-size-check.js';
import { hasMasterRef, masterProblems } from '../master-ref.js';
import { localCaptionsText, localImageBytes, localImageSize } from '../lint-image-file.js';
import { limitsOf } from '../lint-table-image.js';
import { ignored, lint, maxSentenceWords, maxWords, only } from './lint.js';
import { isRelative, missingLinks } from './links.js';
import { isStub } from '../links-create-missing.js';
import { approvalProblems, approvalsOf } from '../approval.js';
import { lockedChanged } from '../check-locked.js';

export const order = 8.8;
export const synopsis = '<file...>';
export const summary = 'run validate, lint, links --check and size budgets over docs with one exit code';
export const usage = `Usage: portable-doc check <file...> [--json | --github | --format compact | --format markdown | --format ndjson | --sarif | --junit | --gitlab [-o file]] [--skip check[,check] | --only check[,check]] [--rule rule[,rule]] [--fix [--dry-run [--diff=json]]] [--ignore rule[,rule]] [--max-words n] [--fail-on error|warning] [--no-config] [--stdin-filename <path>]
             [--config <file>] [--config-profile <profile>] [--profile] [--baseline file [--prune-baseline] | --write-baseline file] [--cache [--cache-file file]] [--docs-url <url>] [--blob-url <url>] [--summary | --summary-only]
       portable-doc check --staged [-- pathspec...] [options]
       portable-doc check --since <ref> [-- pathspec...] [options]
       portable-doc check --new-since <ref> [-- pathspec...] [options]
             [--affected <ref> [--verbose]] [--locked-changed <ref>]

Runs three checks over the same docs, in order: validate (schema errors), lint (authoring
problems) and links (relative links to missing files, as links --check), and a fourth, budget,
when portable-doc.json sets one: each doc and top-level section over its word or reading-time
limit, counted as stats and stats --sections count them; and structure when it sets kinds: each doc
of a kind missing a section the kind requires, with them out of order, or one under its minWords.
And image-size when a doc sets the width of a local image: each image or figure whose file, inside
the doc's folder, has a ratio over 2% off the declared one or is under half its declared width.
And vars when portable-doc.json sets vars: each {{name}} it does not define, naming the closest,
and a link address a var would make unsafe; a var no checked doc uses is a note on stderr.
And approval when portable-doc.json sets approvals.required: each doc a glob there takes that has
no approval, or whose content changed since it was approved (approve records one).
And a stubs note when a doc is a stub links --create-missing wrote (meta.stub true): a last line
naming them, never a problem, so stubs do not hide.
A folder stands for every .json file under it. stdin only with --stdin-filename.
One line per problem: file: check rule at /block/path: message (with the severity first, file: error lint ...,
for a rule portable-doc.json's lint.severity sets); then one line per check with its count.
  --json   print the problems as a JSON list of { file, check, rule, path, message }; a file
           it cannot read or parse is a row with check read, rule read or json (and line, column)
  --github print each problem as a GitHub Actions annotation on its file (validate as
           ::error, lint and links as ::warning), then a ::notice with the counts; when
           GITHUB_STEP_SUMMARY is set, also append to that file a Markdown job summary:
           pass or fail, a count per check and the first 50 problems. GitHub shows at most 10 error
           and 10 warning annotations per step, so the first 10 of each, by file and line, are
           annotated, then a ::notice says how many more and a plain line names each
  --annotation-limit <n>  with --github, annotate this many errors and as many warnings (1 to 50, default 10)
  --format compact   print one line per problem, file:line:col: severity check/rule: message, at the
           line and column --sarif gives (1:1 when not known), sorted by file and line, and no counts:
           the form vim's quickfix list, grep and editors' problem matchers read
  --format markdown  print a pull request comment to post as is (it never posts): a heading with the errors,
           warnings and docs, then a table per doc of line, severity, check/rule and message, the docs with the
           most errors first; with --new-since or a baseline, the new problems first and those already there in a
           collapsed <details>. Past 50 problems in a doc or 300 in all, the rest are collapsed under a count, and
           a comment past GitHub's 65,536 characters is cut with a last line saying how many were left out
  --format ndjson    print one JSON object per line as each doc is checked, so a tool shows problems before the
           run ends: { type: "problem", file, line, col, severity, check, rule, code, path, message } per
           problem (the rows --json gives, with --baseline, --new-since, --rule and --fail-on held the same),
           then { type: "summary", docs, problems, errors, warnings, exit }
  --docs-url <url>  with --format markdown, link each check/rule to its page on the docs site at this http or https address
  --blob-url <url>  with --format markdown, link each doc and line to the forge: this http or https address,
           then the file's path and #L<line>
  --sarif  print the problems as one SARIF 2.1.0 log for GitHub code scanning and other review
           tools: a rule per validate code, lint rule and links check, and a result per problem
           (validate and links as error, lint as warning) on its file, block pointer and line
  --junit  print the problems as JUnit XML for Jenkins, GitLab and Azure DevOps test tabs: a
           testsuite per check, a testcase per file, a failure per problem (rule, block path, line)
  --gitlab print the problems as a GitLab Code Quality report: an issue per problem with its
           check/rule, a fingerprint stable while the problem stays, severity (lint minor, the
           others major) and its file and line
  -o, --output <file>   with --sarif, --junit, --gitlab or --format markdown, write the report to this file instead of stdout ("-" is stdout); never an input
  --skip   leave these checks out, comma-separated: validate, lint, links, budget, structure, image-size, vars, master, approval, stubs
  --only   run just these checks, comma-separated, the others not at all; cannot go with --skip
  --rule   report and fail on just these rules, comma-separated: any lint rule, validate reason code,
           dead-link (links' missing) or budget rule (doc-words, doc-minutes, section-words,
           section-minutes); a check with none of them does not run. Cannot go with --write-baseline
  --ignore leave these lint rules out (and unfixed with --fix), as lint --ignore
  --max-words <n>   the most words a paragraph may hold, as lint --max-words (default 150)
  --fail-on <level>  error: exit 1 only for errors, every validate, links, budget and read problem and each lint
           rule lint.severity sets to error; warning (the default): for any problem
  --max-warnings <n>  let warnings (lint problems not set to error) pass up to n, a whole number from 0, and exit 1
           with "N warnings, more than the allowed M" past it, counting those reported (after a baseline and
           --new-since); errors fail as before; portable-doc.json's lint.maxWarnings sets it for every run; with
           --json, the object form gains maxWarnings, warnings and exceeded (--format ndjson: its summary line).
           Cannot go with --fail-on warning
  --fix    first rewrite each doc in place as upgrade --write, lint --fix and links --check --fix do, naming each
           file it changed (file: fixed 3 (upgrade 1, lint 2)) and each link it mended, then check what is left; a doc
           whose repeated key or inexact number a rewrite would change is left as it is, named;
           with --skip links, links are left as written
  --dry-run  with --fix, write nothing and check nothing: print what the fixes would change as diff
           prints it, each doc as read against the doc fixed, then a would-fix line per link
           links --check --fix would mend; exit 1 when anything would change
  --diff=json  with --dry-run, print diff --json's objects, a list of one per doc that would change
  --staged the staged version of each added, copied, modified or renamed .json doc, as validate
           --staged reads it; the files given are git pathspecs. Cannot go with --fix
  --since <ref>  each .json doc added, copied, modified or renamed since the merge base of <ref>
           and HEAD, as validate --since; deleted ones are skipped. Cannot go with --staged
           Links are still looked up in the working tree.
  --new-since <ref>  check the docs --since picks (with --staged, the staged ones), and report and fail only on problems whose fingerprint
           (as --baseline's) the doc did not have at the merge base, read as diff --rev reads it; a doc
           added since has only new ones. Links are judged on the folder now. A last line counts the old
           problems left. Cannot go with --since or a baseline
  --affected <ref>  check only the docs added, changed or renamed since the merge base of <ref> and HEAD (renames
           followed), and every doc that links to one of them or to a doc deleted or renamed away since, of those
           the files or folders given (none: this folder) hold. Links are still judged against the whole folder.
           Goes with --new-since and a baseline; cannot go with --staged or --since
  --verbose  with --affected, print on stderr how many docs it checks and why each is in the set
  --locked-changed <ref>  also hold each checked doc changed or renamed since the merge base of <ref> and HEAD (renames
           followed) against itself there, its blocks paired as diff pairs them: each block locked there whose content
           differs now, or that is gone, is an error (locked locked-changed) naming its first words and the reason
           meta.locks gives; one unlocked as well says "unlocked and changed". Key order and layout are not changes.
           Cannot go with --rule
  --write-baseline <file>  write every problem found to this file as a baseline, a JSON list of { file, check,
           rule, path, fingerprint } (the fingerprint --gitlab gives, kept while the block stays), then report
           none of them
  --baseline <file>  hide the problems in this baseline and fail only on new ones; says how many it hid
           and names each entry no longer found as fixed (--json: { problems, baselined, fixed })
  --prune-baseline  with a baseline, rewrite it without its fixed entries
  --cache  keep each doc's problems in .portable-doc-cache.json (beside portable-doc.json, else here) under a hash
           of its bytes and one of the config, lint flags and version, and check again only the docs that changed;
           links again when any doc's anchors changed. Cannot go with --staged or --since
  --cache-file <file>  with --cache, keep the cache in this file instead, for a CI cache step
  --summary  after the problems, print a table of each check/rule with its severity, problems and the docs
           it is in, most problems first, then the 10 docs with the most problems and the totals, in 80 columns,
           counting only the problems reported (a baseline's and --new-since's old ones left out); with --json,
           a summary field: { rules: [{ check, rule, severity, problems, docs }], top: [{ doc, problems }], totals }
  --summary-only   print the summary and the counts, without the problems (with --json, no problems field)
  --profile  after the output, print where the time went: each check's total, the 10 slowest docs with their
           time per check and the 10 slowest lint rules (on stdout, or stderr when stdout is a report; with
           --json, as a profile field: { problems, profile })
  --no-config  leave portable-doc.json out: its lint choices, budget, baseline and exclude globs (a flag given wins over it anyway)
${PICK_USAGE}
${CONFIG_HELP}
  --stdin-filename <path>  read the doc from stdin and name it by path, with the portable-doc.json found from
           its folder and relative links resolved from there; the file there is never read or written.
           Cannot go with --fix, --staged, --since, --cache, --sarif, --junit or --gitlab
Exit: 0 no problems, 1 a problem listed, 2 usage error, unreadable file, bad JSON, an -o, job summary, baseline or cache file it cannot read or write,
--staged, --since, --new-since, --affected or --locked-changed outside a git checkout, or an unknown ref.`;

export const flags = { ...PICK_FLAGS, '--json': 'json', '--github': 'github', '--sarif': 'sarif', '--junit': 'junit', '--gitlab': 'gitlab', '--format': 'format=', '--output': 'output=', '-o': 'output=', '--skip': 'skip=', '--only': 'onlyChecks=', '--rule': 'rule=', '--fix': 'fix', '--ignore': 'ignore=', '--max-words': 'maxWords=', '--fail-on': 'failOn=', '--max-warnings': 'maxWarnings=', ...CONFIG_FLAGS, '--staged': 'staged', '--since': 'since=', '--new-since': 'newSince=', '--affected': 'affected=', '--locked-changed': 'lockedChanged=', '--verbose': 'verbose', '--baseline': 'baseline=', '--write-baseline': 'writeBaseline=', '--prune-baseline': 'pruneBaseline', '--dry-run': 'dryRun', '--diff': 'diff=', '--cache': 'cache', '--cache-file': 'cacheFile=', '--stdin-filename': 'stdinFilename=', '--annotation-limit': 'annotationLimit=', '--profile': 'profile', '--docs-url': 'docsUrl=', '--blob-url': 'blobUrl=', '--summary': 'summary', '--summary-only': 'summaryOnly' };
/** The checks, in the order they run (MCP check, watch and report run these). */
export const CHECKS = ['validate', 'lint', 'links', 'budget'];
/** check's own: those, structure (each doc against the sections its kind in portable-doc.json lists), image-size, vars (each {{name}} against its vars), master (each master-ref against its master doc), approval (approvals.required docs approved, and not changed since) and stubs (a note, no problems). */
export const CHECK_NAMES = [...CHECKS, 'structure', 'image-size', 'vars', 'master', 'approval', 'stubs'];

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const blocksOf = (doc) => (Array.isArray(doc) ? doc : isMap(doc) ? doc.blocks : []);

// lint over `doc` (its blocks, or `blocks`, part of them: check --cache's sections) with `given` as lint-core's lint takes it.
const lintDoc = (file, doc, o, given, blocks = blocksOf(doc)) => lint(blocks, { maxWords: o.maxWords, maxSentenceWords: o.maxSentenceWords, terms: o.terms, headingCase: o.headingCase, dictionary: o.dictionary, tags: o.tags, meta: isMap(doc) ? doc.meta : undefined, title: titleOf(doc), domains: o.domains, headingMaxWords: o.headingMaxWords, allowHosts: o.allowHosts, dateFormat: o.dateFormat, fileName: file === '-' ? undefined : file, ...limitsOf(o), imageBytes: localImageBytes(file), captionsText: localCaptionsText(file), mark: o.mark, given }).filter((p) => !o.ignore.has(p.rule));

/**
 * Each check's problems in one doc, as { rule, path, message }; `o` holds lint's { ignore, maxWords, maxSentenceWords, terms, headingCase, tags, domains, headingMaxWords, allowHosts, dateFormat, maxColumns, maxCellWords, maxKB }
 * (and --profile's `mark`) and budget's `budget`, the config's { budget, dir } (none: budget finds nothing); links' `citeKeys`,
 * the block ids of portable-doc.json's references doc, each [@key] citation checked against (none: not checked).
 */
export const RUN = {
  validate: (file, doc) => {
    const result = validate(doc);
    return result.ok ? [] : result.errors.map((e) => ({ rule: e.code, path: e.path, message: e.message }));
  },
  lint: (file, doc, o, given) => lintDoc(file, doc, o, given),
  links: (file, doc, o) => [
    ...missingLinks(file, doc).missing.map((l) => ({ rule: 'missing', path: l.path, message: `${shown(l.href)} is not there` })),
    ...(o?.citeKeys ? missingCitations(doc, o.citeKeys).map((c) => ({ rule: 'missing', path: c.path, message: `[@${shown(c.key)}] is not in the references` })) : []),
  ],
  budget: (file, doc, o) => (o.budget ? overBudget(doc, limitsFor(o.budget.budget, o.budget.dir, file)) : []),
  structure: (file, doc, o) => (o.kinds ? structureProblems(doc, o.kinds.kinds, o.kinds.of(file)) : []),
  'image-size': (file, doc) => imageSizeProblems(blocksOf(doc), localImageSize(file)),
  vars: (file, doc, o) => (o.vars ? varsProblems(doc, o.vars) : []),
  master: (file, doc) => masterProblems(file, doc),
  approval: (file, doc, o) => (o?.approvals?.required(file) ? approvalProblems(doc) : []),
};

/** Whether `doc` declares the size of a local image, the only docs image-size has anything to measure in. */
const declaresLocalSize = (doc) => sizedImages(blocksOf(doc)).some((r) => isRelative(r.src));

/** The block ids of portable-doc.json's references doc, null when it names none; a doc it cannot read is a usage error. */
export function citeKeysOf(config) {
  if (!config?.references) return null;
  let text;
  try {
    text = fs.readFileSync(config.references, 'utf8');
  } catch (error) {
    throw new UsageError(`portable-doc.json: references ${shown(config.references)}: ${writeWords(error)}`);
  }
  const parsed = parseDoc(config.references, text);
  if (parsed.failure) throw new UsageError(`portable-doc.json: references ${shown(config.references)}: ${parsed.failure.message}`);
  return blockIds(parsed.doc);
}

/** lint's options for RUN, from the flags in `opts` and portable-doc.json's lint choices (`config`, null for none). */
export function lintOptionsOf(opts, config) {
  const o = withLint(opts, config);
  return { ignore: offRules(o.only !== undefined ? only(o.only) : ignored(o.ignore), o.severity), severity: o.severity, maxWords: maxWords(o.maxWords), maxSentenceWords: maxSentenceWords(o.maxSentenceWords), terms: o.terms, headingCase: o.headingCase, dictionary: o.dictionary, dictionaryKey: o.dictionaryKey, tags: o.tags, domains: o.domains, headingMaxWords: o.headingMaxWords, allowHosts: o.allowHosts, dateFormat: o.dateFormat, ...limitsOf(o) };
}

/** The check names in --skip's value; an unknown one is a usage error that lists the checks. */
export function skipped(value, checks = CHECKS) {
  if (value === undefined) return new Set();
  const names = value.split(',').map((n) => n.trim());
  for (const n of names) if (!checks.includes(n)) throw new UsageError(`unknown check ${shown(n)} in --skip; the checks: ${checks.join(', ')}`);
  return new Set(names);
}

/** The checks --only leaves out: every check it does not name; an unknown name is a usage error naming the closest. */
export function onlyChecks(value) {
  const names = value.split(',').map((n) => n.trim());
  const bad = unknownOf(names, CHECK_NAMES);
  if (bad !== undefined) throw new UsageError(`unknown check ${shown(bad)} in --only; the checks: ${CHECK_NAMES.join(', ')}${near(bad, CHECK_NAMES)}`);
  return new Set(CHECK_NAMES.filter((c) => !names.includes(c)));
}

/** The rules --rule names, as the rows name them; an unknown name is a usage error naming the closest. */
export function ruled(value) {
  const names = value.split(',').map((n) => n.trim());
  const bad = unknownOf(names, CLI_RULE_NAMES);
  if (bad !== undefined) throw new UsageError(`unknown rule ${shown(bad)} in --rule${near(bad, CLI_RULE_NAMES) || `; it takes lint rules, validate reason codes, dead-link, budget and structure rules`}`);
  return wantedRules(names);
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

/**
 * --new-since (check's and report's): the problems `docs` had at commit `base`, each { file, check, rule, path }, each doc
 * read there as diff --rev reads it and checked as now, its links against the folder now; a doc not there, or not a doc there, had none.
 */
export function problemsAt(base, docs, checks, options) {
  const then = [];
  for (const d of docs) {
    const old = atRev(d.file, base);
    const input = old.error || old.missing ? null : parseDoc(d.name, old.text.replace(/^\uFEFF/, ''));
    if (!input || input.failure) continue;
    const own = d.options ? { ...d.options, mark: options.mark } : options;
    for (const check of checks) for (const p of RUN[check](d.file, input.doc, own)) then.push({ file: d.name, check, rule: p.rule, path: p.path });
  }
  return then;
}

/**
 * --format ndjson's writer: `add` narrows a doc's rows as --json does at the end (--rule, then --new-since's
 * `before` or the baseline) and writes those left at once, counting what it held back; { error } when the
 * baseline cannot be read.
 */
function streamOf({ io, sources, wanted, fails, baselineFile, before }) {
  let all = null;
  if (baselineFile !== undefined) {
    const read = readBaseline(baselineFile);
    if (read.error) return { error: read.error };
    all = read.entries;
  }
  // With --rule, an entry for another rule is neither held against this run nor named fixed.
  const entries = all && wanted ? all.filter((e) => wanted.has(e?.rule)) : all;
  const known = new Set(entries?.map((e) => e.fingerprint));
  const s = { out: ndjsonWriter(io, sources), all, entries, now: new Set(), old: 0, hidden: 0, fails: false };
  s.add = (given) => {
    const rows = wanted ? given.filter(isWanted(wanted)) : given;
    const prints = fingerprints(rows, sources);
    const kept = rows.filter((p, i) => {
      if (p.check === 'read') return true;
      s.now.add(prints[i]);
      if (before?.has(prints[i])) return (s.old++, false);
      if (known.has(prints[i])) return (s.hidden++, false);
      return true;
    });
    if (kept.some(fails)) s.fails = true;
    s.out.problems(kept);
  };
  return s;
}

/** The fingerprints of problemsAt's problems, narrowed to --rule's `wanted`. */
function printsAt(base, docs, checks, options, wanted, sources) {
  const then = problemsAt(base, docs, checks, options);
  return new Set(fingerprints(wanted ? then.filter(isWanted(wanted)) : then, sources));
}

export const line = (p) => `${p.file}: ${p.severity ? `${p.severity} ` : ''}${p.check} ${p.rule} at ${shown(p.path) || '(root)'}: ${shown(p.message)}\n`;
const count = (check, n) => `${check}: ${n} problem${n === 1 ? '' : 's'}`;
/** --fail-on's value: which problems fail the run; anything but error or warning is a usage error. */
function failsOn(value = 'warning') {
  if (value === 'warning') return () => true;
  if (value === 'error') return (p) => p.check !== 'lint' || p.severity === 'error';
  throw new UsageError(`--fail-on takes error or warning, not ${shown(value)}`);
}

export async function run(args, given) {
  const parsed = parseArgs(flags, bareDiff(args));
  const { opts } = parsed;
  // The reports place problems by reading each file, and --cache keys docs by file, so they cannot go with stdin.
  const refused = { fix: '--fix', staged: '--staged', since: '--since', newSince: '--new-since', affected: '--affected', lockedChanged: '--locked-changed', cache: '--cache', sarif: '--sarif', junit: '--junit', gitlab: '--gitlab' };
  const { files, io } = withStdinFilename(parsed.files, opts, given, refused);
  const named = io.stdinFilename;
  if (opts.diff !== undefined && !opts.dryRun) throw new UsageError('--diff goes with --fix --dry-run');
  const diff = diffMode(opts);
  if (opts.profile && opts.dryRun) throw new UsageError('--profile times the checks, and --dry-run runs none');
  if (opts.github && opts.json) throw new UsageError('--github and --json cannot be used together');
  if (opts.annotationLimit !== undefined && !opts.github) throw new UsageError('--annotation-limit goes with --github');
  const limit = annotationLimit(opts.annotationLimit);
  const report = ['sarif', 'junit', 'gitlab'].find((f) => opts[f]);
  const forms = ['json', 'github', 'sarif', 'junit', 'gitlab'].filter((f) => opts[f]);
  if (forms.length > 1) throw new UsageError(`--${forms[1]} cannot be used with --${forms[0]}`);
  const compact = formatOf(opts.format, ['markdown', 'ndjson']); // any --format: compact, markdown or ndjson
  const markdown = compact === 'markdown';
  const ndjson = compact === 'ndjson';
  for (const [key, flag] of [['docsUrl', '--docs-url'], ['blobUrl', '--blob-url']]) if (opts[key] !== undefined && !markdown) throw new UsageError(`${flag} goes with --format markdown`);
  const urls = { docsUrl: opts.docsUrl === undefined ? undefined : baseUrl(opts.docsUrl, '--docs-url'), blobUrl: opts.blobUrl === undefined ? undefined : baseUrl(opts.blobUrl, '--blob-url') };
  if (compact && forms.length) throw new UsageError(`--format cannot be used with --${forms[0]}`);
  if (opts.dryRun && (forms.length || compact || opts.writeBaseline !== undefined)) throw new UsageError(`--dry-run prints the fixes as a diff, so it cannot go with ${compact ? '--format' : forms.length ? `--${forms[0]}` : '--write-baseline'}; --diff=json prints them as JSON`);
  const summed = opts.summary || opts.summaryOnly ? (opts.summaryOnly ? '--summary-only' : '--summary') : null;
  if (opts.summary && opts.summaryOnly) throw new UsageError('give --summary or --summary-only, not both');
  if (summed && (forms.some((f) => f !== 'json') || compact || opts.dryRun)) throw new UsageError(`${summed} prints as lines or in --json, so it cannot go with ${compact ? '--format' : opts.dryRun ? '--dry-run' : `--${forms[0]}`}`);
  if (opts.output !== undefined && !report && !markdown) throw new UsageError('-o goes with --sarif, --junit, --gitlab or --format markdown');
  if (opts.onlyChecks !== undefined && opts.skip !== undefined) throw new UsageError('--only and --skip cannot be used together: --only names the checks to run, --skip those to leave out');
  const skip = opts.onlyChecks !== undefined ? onlyChecks(opts.onlyChecks) : skipped(opts.skip, CHECK_NAMES);
  const failOn = failsOn(opts.failOn);
  if (skip.has('lint') && (opts.ignore !== undefined || opts.maxWords !== undefined)) throw new UsageError(`--ignore and --max-words set lint, so they cannot go with ${opts.onlyChecks !== undefined ? '--only without lint' : '--skip lint'}`);
  const wanted = opts.rule !== undefined ? ruled(opts.rule) : null;
  if (wanted && opts.writeBaseline !== undefined) throw new UsageError('--write-baseline records every problem, so it cannot go with --rule');
  if (opts.onlyChecks !== undefined && opts.writeBaseline !== undefined) throw new UsageError('--write-baseline records every problem, so it cannot go with --only');
  if (ndjson && opts.writeBaseline !== undefined) throw new UsageError('--write-baseline records every problem in its file, so it cannot go with --format ndjson');
  const config = configOf(opts, configFrom(io));
  // --max-warnings (or lint.maxWarnings): warnings pass up to a count, errors fail as --fail-on error has them.
  // A --fail-on warning given wins over the config's count, and cannot go with the flag.
  if (opts.maxWarnings !== undefined && opts.failOn === 'warning') throw new UsageError('--max-warnings lets warnings pass up to a count, so it cannot go with --fail-on warning');
  const maxWarnings = opts.failOn === 'warning' ? undefined : maxWarningsOf(opts.maxWarnings, config);
  const fails = maxWarnings === undefined ? failOn : failsOn('error');
  const isWarning = (p) => !fails(p);
  const lintOptions = lintOptionsOf(opts, config);
  // With --rule, lint leaves out each rule it does not name (--fix still fixes as before). Not with --cache: the
  // cache keeps every rule's problems for the next run, and the rows are narrowed below anyway.
  const optionsOf = (c, lint = lintOptionsOf(opts, c)) => ({ ...lint, ignore: wanted && !opts.cache ? new Set([...lint.ignore, ...RULES.filter((r) => !wanted.has(r))]) : lint.ignore, budget: c?.budget ? { budget: c.budget, dir: c.dir } : null, kinds: kindsOf(c), vars: c?.vars ?? null, approvals: approvalsOf(c), citeKeys: skip.has('links') ? null : citeKeysOf(c) });
  const options = optionsOf(config, lintOptions);
  // A doc in a folder whose own portable-doc.json layers over the run's is checked with that one, read once a folder;
  // --config, --no-config and stdin give every doc the run's, and so does a folder with no file at all.
  const folders = new Map(); // a folder to its own { config, options, excluded }, null for the run's
  const byFile = new Map(); // the same by the nearest file, which fixes the files layered under it
  const ownOf = (file) => {
    if (file === '-' || opts.noConfig || opts.configFile !== undefined) return null;
    const dir = path.dirname(path.resolve(file));
    if (!folders.has(dir)) {
      const c = configOf(opts, dir);
      if (c && c.file !== (config?.file ?? null) && !byFile.has(c.file)) byFile.set(c.file, { config: c, options: optionsOf(c), excluded: excluder(c) });
      folders.set(dir, c ? byFile.get(c.file) ?? null : null);
    }
    return folders.get(dir);
  };
  if (opts.baseline !== undefined && opts.writeBaseline !== undefined) throw new UsageError('--baseline and --write-baseline cannot be used together');
  if (opts.pruneBaseline && opts.writeBaseline !== undefined) throw new UsageError('--prune-baseline and --write-baseline cannot be used together');
  // --new-since holds the problems against the docs at a ref instead of a baseline.
  const newSince = opts.newSince !== undefined;
  if (newSince) {
    const other = opts.since !== undefined ? '--since' : opts.baseline !== undefined ? '--baseline' : opts.writeBaseline !== undefined ? '--write-baseline' : opts.pruneBaseline ? '--prune-baseline' : null;
    if (other) throw new UsageError(`--new-since cannot go with ${other}: it picks the changed docs and holds them against the ref instead of a baseline`);
  }
  // The baseline: --baseline's file, else portable-doc.json's baseline from its folder; --write-baseline sets its own.
  const baselineFile = newSince ? undefined : opts.writeBaseline ?? opts.baseline ?? (config?.baseline ? path.join(config.dir, config.baseline) : undefined);
  if (opts.pruneBaseline && baselineFile === undefined) throw new UsageError('--prune-baseline needs --baseline <file> or a baseline in portable-doc.json');
  // --affected picks its own docs, so --new-since then only holds them against the ref.
  const affected = opts.affected !== undefined;
  if (affected && (opts.staged || opts.since !== undefined)) throw new UsageError(`--affected cannot go with ${opts.staged ? '--staged' : '--since'}: it picks the docs to check itself`);
  if (opts.verbose && !affected) throw new UsageError('--verbose goes with --affected');
  // --locked-changed's rows are no check's rule, so --rule would hide them all.
  if (opts.lockedChanged !== undefined && wanted) throw new UsageError('--locked-changed cannot go with --rule');
  const since = opts.since ?? (affected ? undefined : opts.newSince);
  const changed = opts.staged || since !== undefined;
  if (opts.staged && opts.since !== undefined) throw new UsageError('--since and --staged cannot be used together');
  if (opts.cacheFile !== undefined && !opts.cache) throw new UsageError('--cache-file goes with --cache');
  if (opts.cache && changed) throw new UsageError('--cache cannot go with --staged or --since');
  if (opts.staged && opts.fix) throw new UsageError('--fix rewrites the working tree, so it cannot go with --staged');
  if (!changed && named === undefined && ((!affected && !files.length) || files.includes('-'))) throw new UsageError('give a file or folder; check does not read stdin');
  // budget, structure, vars and approval run only when portable-doc.json sets a budget, kinds, vars and approvals.required.
  const unset = { budget: !options.budget && 'budget', structure: !options.kinds && 'kinds', vars: !options.vars && 'vars', approval: !options.approvals && 'approvals' };
  const ran = CHECK_NAMES.filter((c) => !skip.has(c) && !unset[c]);
  // --rule runs only the checks that report a rule it names; each must run.
  const away = wanted && unreached(wanted, ran);
  if (away) throw new UsageError(`--rule ${away.rule} is a ${away.check} rule, and ${away.check} does not run${unset[away.check] ? `: portable-doc.json sets no ${unset[away.check]}` : ''}`);
  let checks = wanted ? ran.filter((c) => checksOf(wanted).has(c)) : ran;
  if (opts.onlyChecks !== undefined && !checks.length) throw new UsageError(`--only ${shown(opts.onlyChecks)} runs nothing: portable-doc.json sets no ${Object.entries(unset).filter(([c, u]) => u && !skip.has(c)).map(([, u]) => u).join(' or ')}`);
  let inputs;
  let preloaded; // under --staged or --since, the changed docs as git gave them, read once
  let base; // under --new-since, the merge base's commit
  if (changed) {
    const got = opts.staged ? stagedDocs(files) : changedDocs(since, files);
    if (!got || got.error) {
      const error = got ? (newSince ? got.error.replace('--since', '--new-since') : got.error) : '--staged needs a git checkout, and this folder is not in one';
      io.stderr(`portable-doc check: ${error}\n`);
      return 2;
    }
    // --staged --new-since holds the staged docs against the merge base of the ref and HEAD.
    base = opts.staged && newSince ? mergeBase(opts.newSince) : got.base;
    if (opts.staged && newSince && base === undefined) {
      io.stderr(`portable-doc check: --new-since ${shown(opts.newSince)}: no such commit in this checkout\n`);
      return 2;
    }
    const out = left(config);
    preloaded = (opts.staged ? got : got.docs).filter((d) => !out(d.name));
    inputs = preloaded.map((d) => d.name);
    // --fix rewrites these files, so they are read again after it.
    if (opts.fix) preloaded = undefined;
  } else inputs = named === undefined ? (affected && !files.length ? ['.'] : files).flatMap((f) => (isFolder(f) ? jsonFiles(f, config).filter((d) => !ownOf(d)?.excluded(d)) : [f])) : ['-'];
  if (affected) {
    const got = affectedDocs(opts.affected, files, inputs);
    base = newSince ? mergeBase(opts.newSince) : undefined;
    const error = got.error ?? (newSince && base === undefined ? `--new-since ${shown(opts.newSince)}: no such commit in this checkout` : null);
    if (error) {
      io.stderr(`portable-doc check: ${error}\n`);
      return 2;
    }
    inputs = got.docs.map((d) => d.file);
    if (opts.verbose) io.stderr(affectedLines(opts.affected, got.docs));
  }
  if (opts.output !== undefined && opts.output !== '-' && inputs.some((f) => sameFile(f, opts.output))) throw new UsageError('-o would overwrite an input');
  // A baseline kept in a checked folder is not a doc.
  if (baselineFile !== undefined && inputs.some((f) => sameFile(f, baselineFile))) {
    if (opts.writeBaseline !== undefined && readBaseline(baselineFile).error) throw new UsageError('--write-baseline would overwrite a doc it checks');
    if (preloaded) preloaded = preloaded.filter((d, i) => !sameFile(inputs[i], baselineFile));
    inputs = inputs.filter((f) => !sameFile(f, baselineFile));
  }
  // Nor is the cache.
  const cacheFile = opts.cache ? cachePath(opts, config) : undefined;
  if (cacheFile !== undefined) {
    if (files.some((f) => sameFile(f, cacheFile))) throw new UsageError(`${opts.cacheFile === undefined ? '--cache' : '--cache-file'} would overwrite an input`);
    inputs = inputs.filter((f) => !sameFile(f, cacheFile));
  }
  const docs = [];
  const sources = new Map(); // under --sarif, --junit, --gitlab or --format compact, each shown name's file
  const unread = []; // under --json, --sarif, --junit, --gitlab or --format compact, a file it cannot read or parse, as a row
  const summaryRead = []; // under --github, those rows, annotated and summed up with the problems
  if (opts.dryRun) {
    const preview = { diffs: [], links: [] };
    const failed = await fixFiles(inputs, io, io.stdout, lintOptions.ignore, lintOptions.terms, !skip.has('links'), lintOptions.headingCase, preview);
    await printFixDiffs(preview.diffs, diff ?? 'text', true, io);
    (diff === 'json' ? io.stderr : io.stdout)(preview.links.map((f) => linkLine(f, true)).join(''));
    return failed ? 2 : preview.diffs.length || preview.links.length ? 1 : 0;
  }
  // --fix names each fixed file on stdout, or on stderr when stdout is the JSON list or a report.
  let failed = opts.fix ? await fixFiles(inputs, io, opts.json || report || compact ? io.stderr : io.stdout, lintOptions.ignore, lintOptions.terms, !skip.has('links'), lintOptions.headingCase) : false;
  for (const [i, file] of inputs.entries()) {
    const raw = preloaded ? null : await read(file, io);
    const input = preloaded ? preloaded[i] : raw.failure ? raw : parseDoc(raw.name, raw.text);
    // stdin has no file to find blocks in, so it is placed at 1:1; its shown name stands in for it.
    sources.set(input.name, file === '-' ? null : file);
    if (input.failure) {
      failed = true;
      const f = input.failure;
      const row = { file: input.name, check: 'read', rule: f.kind, path: '', message: f.message, ...(f.line ? { line: f.line, column: f.column } : {}) };
      if (opts.github) summaryRead.push(row);
      else if (opts.json || report || compact) unread.push(row);
      else io.stderr(`${input.name}: ${f.message}\n`);
    } else docs.push({ file: file === '-' ? named : file, name: input.name, doc: input.doc, text: raw?.text, options: ownOf(file)?.options ?? options });
  }
  let problems = unread;
  // image-size runs (and prints its count) only when a doc declares a local image's size, or --only or --rule names it.
  const asked = opts.onlyChecks !== undefined || (wanted && checksOf(wanted).has('image-size'));
  if (!asked && !docs.some((d) => declaresLocalSize(d.doc))) checks = checks.filter((c) => c !== 'image-size');
  // master runs (and prints its count) only when a doc holds a master-ref block, or --only or --rule names it.
  const askedMaster = opts.onlyChecks !== undefined || (wanted && checksOf(wanted).has('master'));
  if (!askedMaster && !docs.some((d) => hasMasterRef(d.doc))) checks = checks.filter((c) => c !== 'master');
  // stubs finds no problems: it is a last line naming the stub docs, printed only when there are some.
  const stubs = checks.includes('stubs') ? docs.filter((d) => isStub(d.doc)).map((d) => d.name) : [];
  checks = checks.filter((c) => c !== 'stubs');
  const profile = opts.profile ? openProfile(checks) : null;
  const own = [...byFile.values()];
  if (profile) for (const o of [options, ...own.map((f) => f.options)]) o.mark = profile.mark;
  // --cache: a doc's problems are reused while its bytes, the settings and (for links) every doc's anchors stay the same.
  const settingsAll = () => {
    const each = [config, ...own.map((f) => f.config)].map((c, i) => settingsOf(c, i ? own[i - 1].options : { ...lintOptions, citeKeys: options.citeKeys }));
    return each.length === 1 ? each[0] : JSON.stringify(each);
  };
  const cache = cacheFile === undefined ? null : openCache(cacheFile, settingsAll(), docs, checks.includes('links'), io);
  // A lint row keeps the severity lint.severity gives its rule, else the rule's own (banned-words is an error).
  const rowsOf = (d, check) => {
    const fresh = (found) => RUN[check](d.file, d.doc, d.options, found);
    // lint's section rules run on the sections the cache has no problems for (counted apart from RUN's runs).
    const part = check === 'lint' ? (blocks) => lintDoc(d.file, d.doc, d.options, undefined, blocks) : undefined;
    // image-size reads the image files, and master the master docs, whose bytes the cache does not key on.
    const work = () => (cache && check !== 'image-size' && check !== 'master' ? cache.problems(d, check, fresh, part) : fresh());
    return (profile ? profile.time(check, d.name, work) : work()).map((p) => ({ file: d.name, check, rule: p.rule, path: p.path, message: p.message, ...(check === 'lint' && (d.options.severity?.[p.rule] ?? p.severity) ? { severity: d.options.severity?.[p.rule] ?? p.severity } : {}) }));
  };
  // --format ndjson writes each doc's problems once all its checks ran; the rest gather them all first.
  const stream = ndjson ? streamOf({ io, sources, wanted, fails, baselineFile, before: newSince ? printsAt(base, docs, checks, { ...options, mark: undefined }, wanted, sources) : null }) : null;
  if (stream?.error) return io.stderr(`${stream.error}\n`), 2;
  if (stream) {
    stream.add(unread);
    for (const d of docs) stream.add(checks.flatMap((check) => rowsOf(d, check)));
  } else for (const check of checks) for (const d of docs) for (const p of rowsOf(d, check)) problems.push(p);
  // --locked-changed: each block locked at the ref whose content changed since, an error beside the checks' rows.
  if (opts.lockedChanged !== undefined) {
    const got = lockedChanged(opts.lockedChanged, docs);
    if (got.error) return io.stderr(`portable-doc check: ${got.error}\n`), 2;
    if (stream) stream.add(got.rows);
    else for (const p of got.rows) problems.push(p);
  }
  // A var no checked doc uses is a note, not a problem: it fails nothing.
  if (checks.includes('vars')) {
    const where = config.file ? shown(path.relative(process.cwd(), config.file) || config.file) : CONFIG_FILE;
    for (const v of varUses(docs.map((d) => d.doc), options.vars)) if (!v.uses) io.stderr(`${where}: note: vars ${v.name} is used by no doc checked\n`);
  }
  const unsaved = cache ? cache.write() : '';
  if (unsaved) {
    io.stderr(`${unsaved}\n`);
    return 2;
  }
  if (stream) {
    const names = new Set(docs.map((d) => d.name));
    const fixed = stream.entries ? stream.entries.filter((e) => names.has(e.file) && checks.includes(e.check) && !stream.now.has(e.fingerprint)) : [];
    if (opts.pruneBaseline && fixed.length) {
      try {
        writeInside(path.dirname(path.resolve(baselineFile)), path.resolve(baselineFile), jsonText(stream.all.filter((e) => !fixed.includes(e))));
      } catch (error) {
        io.stderr(`${shown(baselineFile)}: ${writeWords(error)}\n`);
        return 2;
      }
    }
    if (profile) io.stderr(profileLines(profile.result()));
    const over = maxWarnings === undefined ? null : { maxWarnings, warnings: stream.out.tally.warnings, exceeded: stream.out.tally.warnings > maxWarnings };
    if (over?.exceeded) io.stderr(exceededLine(over));
    return stream.out.summary(inputs.length, failed ? 2 : stream.fails || over?.exceeded ? 1 : 0, { ...(stream.entries ? { baselined: stream.hidden, fixed } : {}), ...(newSince ? { old: stream.old } : {}), ...(over ? { maxWarnings, exceeded: over.exceeded } : {}) });
  }
  if (wanted) problems = problems.filter(isWanted(wanted));
  let old = null; // with --new-since, how many problems the docs already had at the ref
  let already = null; // under --format markdown with --new-since or a baseline, the problems held back
  if (newSince) {
    const before = printsAt(base, docs, checks, { ...options, mark: undefined }, wanted, sources);
    const prints = fingerprints(problems, sources);
    const kept = problems.filter((p, i) => p.check === 'read' || !before.has(prints[i]));
    old = problems.length - kept.length;
    if (markdown) already = problems.filter((p, i) => p.check !== 'read' && before.has(prints[i]));
    problems = kept;
  }
  let held = null; // with a baseline, { kept, hidden, fixed }
  if (baselineFile !== undefined) {
    const prints = fingerprints(problems, sources);
    let entries;
    if (opts.writeBaseline !== undefined) entries = entriesOf(problems, prints);
    else {
      const read = readBaseline(baselineFile);
      if (read.error) {
        io.stderr(`${read.error}\n`);
        return 2;
      }
      entries = read.entries;
    }
    // With --rule, an entry for another rule is neither held against this run nor named fixed.
    const asked = wanted ? entries.filter((e) => wanted.has(e?.rule)) : entries;
    held = applyBaseline(problems, prints, asked, new Set(docs.map((d) => d.name)), checks);
    const rewrite = opts.writeBaseline !== undefined ? entries : opts.pruneBaseline && held.fixed.length ? entries.filter((e) => !held.fixed.includes(e)) : null;
    if (rewrite) {
      try {
        writeInside(path.dirname(path.resolve(baselineFile)), path.resolve(baselineFile), jsonText(rewrite));
      } catch (error) {
        io.stderr(`${shown(baselineFile)}: ${writeWords(error)}\n`);
        return 2;
      }
    }
    if (markdown) {
      const kept = new Set(held.kept);
      already = problems.filter((p) => !kept.has(p));
    }
    problems = held.kept;
  }
  const counts = [...checks, ...(opts.lockedChanged === undefined ? [] : ['locked'])].map((check) => count(check, problems.filter((p) => p.check === check).length));
  if (stubs.length) counts.push(`stubs: ${stubs.length} stub doc${stubs.length === 1 ? '' : 's'} not written yet: ${stubs.join(', ')}`);
  // With a baseline, a last line: how many it hid, and how many of its entries are fixed (and pruned).
  if (held) {
    const fixed = held.fixed.length ? `, ${held.fixed.length} fixed${opts.pruneBaseline ? ' and pruned' : ''}` : '';
    counts.push(`baseline: ${held.hidden} hidden${fixed}${opts.writeBaseline !== undefined ? `, written to ${shown(opts.writeBaseline)}` : ''}`);
  }
  if (old !== null) counts.push(`new-since ${shown(opts.newSince)}: ${old} old problem${old === 1 ? '' : 's'} left`);
  const tail = held || old !== null; // a last count line, on stderr beside a report
  // --max-warnings counts the warnings as reported, after --rule, a baseline and --new-since.
  const over = maxWarnings === undefined ? null : warningsAgainst(problems, maxWarnings, isWarning);
  // --summary counts the problems as reported, after --rule, a baseline and --new-since.
  const tally = summed ? problemSummary(problems, inputs.length) : null;
  const fixedLines = held ? held.fixed.map(fixedLine).join('') : '';
  // --profile: after the output, on stdout unless stdout is a report or annotations; in --json's object.
  const timed = profile ? profile.result() : null;
  const timedLines = timed ? profileLines(timed) : '';
  if (report || markdown) {
    const log = markdown ? commentMarkdown(problems, already, sources, urls) : report === 'junit' ? junitXml(problems, checks, sources) : jsonText(report === 'gitlab' ? gitlabIssues(problems, sources) : sarifLog(problems, checks, sources));
    if (tail) io.stderr(fixedLines + `${counts.at(-1)}\n`);
    if (opts.output === undefined || opts.output === '-') io.stdout(log);
    else {
      try {
        fs.writeFileSync(opts.output, log);
      } catch (error) {
        io.stderr(`${shown(opts.output)}: ${writeWords(error)}\n`);
        return 2;
      }
    }
  } else if (compact) {
    if (tail) io.stderr(fixedLines + `${counts.at(-1)}\n`);
    io.stdout(compactLines(problems, sources));
  } else if (opts.json) {
    io.stdout(jsonText(tail || timed || tally || over ? { ...(opts.summaryOnly ? {} : { problems }), ...(tally ? { summary: tally } : {}), ...(held ? { baselined: held.hidden, fixed: held.fixed } : {}), ...(old !== null ? { old } : {}), ...(timed ? { profile: timed } : {}), ...(over ?? {}) } : problems));
  }
  else if (opts.github) {
    if (fixedLines) io.stderr(fixedLines);
    const env = io.env ?? process.env;
    io.stdout(annotationLines([...summaryRead, ...problems], sources, limit, Boolean(env.GITHUB_STEP_SUMMARY)) + githubError({ title: 'check' }, counts.join('; '), 'notice') + '\n');
    const error = appendStepSummary(env, [...summaryRead, ...problems], checks, sources, failed);
    if (error) {
      io.stderr(`GITHUB_STEP_SUMMARY ${shown(env.GITHUB_STEP_SUMMARY)}: ${writeWords(error)}\n`);
      return 2;
    }
  } else {
    const listed = (opts.summaryOnly ? '' : problems.map(line).join('')) + fixedLines;
    io.stdout(listed + (tally ? (listed ? '\n' : '') + summaryText(tally) : '') + counts.map((c) => `${c}\n`).join('') + timedLines);
  }
  if (timedLines && (report || compact || opts.github)) io.stderr(timedLines);
  if (over?.exceeded) io.stderr(exceededLine(over));
  return failed ? 2 : problems.some(fails) || over?.exceeded ? 1 : 0;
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
problem where it is; it cannot go with \`--json\`. GitHub shows at most 10 error
and 10 warning annotations per step and silently drops the rest, so \`--github\`
annotates the first 10 of each, sorted by file and line, then prints a
\`::notice\` saying how many more there are and a plain log line for each;
\`--annotation-limit 5\` sets another cap, from 1 to 50. The exit code still
counts every problem. When GitHub sets
\`GITHUB_STEP_SUMMARY\`, \`--github\` also appends a job summary to that file, so a
failed run's page says why: a heading with passed or failed, a table of problems
per check, and a table of the first 50 problems with their file, line, check,
rule and message, escaped as \`explain --markdown\` escapes them, then how many
more there are. It only appends, and writes nothing when the variable is unset.
Exit 0 when every check
is clean, 1 when any lists a problem, 2 for a usage error, an unreadable file or
bad JSON. It does not read stdin.

\`--only lint,links\` runs just the checks it names, the others not at all, so a
CI step can look at one thing; it cannot go with \`--skip\`. \`--rule
heading-jump,dead-link\` reports, counts and fails on just the rules it names:
any lint rule, validate reason code, \`dead-link\` (the links check's
\`missing\` rows) or budget rule, in every output form, and a check that
reports none of them does not run. An unknown check or rule is a usage error
naming the closest (\`headin-jump\`: did you mean \`heading-jump\`), as is a
rule whose check does not run, or either flag with \`--write-baseline\`. MCP
\`check\` takes them as \`only_checks\` and \`rule\`.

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

\`\`\`json
{ "kinds": { "rfc": { "match": "rfcs/**", "sections": [{ "heading": "Problem" }, { "heading": "Proposal", "minWords": 50 }, { "heading": "Alternatives", "optional": true }] } } }
\`\`\`

\`kinds\` in \`portable-doc.json\` adds a check, \`structure\`: each doc of a kind
(one its \`match\` globs take, from the config's folder, or one whose
\`meta.kind\` names it) must have the kind's sections in the order listed. A
section is the first heading whose text is its \`heading\` or one of its
\`aliases\`, case-insensitive, at its \`level\` when it gives one. Its rules:
\`missing-section\` (a section not \`optional\` is not there),
\`section-order\`, \`short-section\` (fewer words than its \`minWords\`, up to
the next heading as deep or shallower) and \`unknown-kind\` (a \`meta.kind\`
the config does not define), each message naming the kind and the heading, in
every output form. Without kinds the check does not run; \`--skip structure\`
leaves it out.

A screenshot swapped for a bigger one, or a ratio typed by hand, leaves an
image whose declared \`width\` and \`height\` no longer fit its file, so the page
stretches or blurs it. \`image-size\` reads each local image's size inside its
doc's folder, as \`images --sizes\` does (never outside it; URLs and \`data:\`
are skipped), and reports \`image-ratio\` when the declared ratio is over 2%
off the file's and \`image-upscaled\` when the declared width is over twice
the file's, each naming both sizes. \`images --fix\` mends the ratio. It runs
when a doc sets a local image's width, or when \`--only\` or \`--rule\` names
it; \`--skip image-size\` leaves it out.

A \`master-ref\` block says a doc is derived from a master doc: \`master\` its
relative address inside the doc's folder, \`version\` the master's version it
was made from. \`master\` reads each master and reports \`master-missing\` when
it is not there, \`master-outside\` for an address that leaves the folder
(\`../\`, \`/\`, a URL; never read), and \`master-outdated\` when the master's
\`meta.version\` is newer ("derived from v2.0.0 of ./policy.json, master is now
v4.1.0"): compared as semver when both parse, else any difference counts. It
runs when a doc holds a master-ref, or when \`--only\` or \`--rule\` names it;
\`--skip master\` leaves it out. \`render\` writes each one as a line "Based on
Policy template v2.0.0" (the master's title) linking it,
and \`links\` and \`graph\` count it as a link.

\`\`\`json
{ "vars": { "product": "Acme", "version": "2.3" } }
\`\`\`

\`vars\` in \`portable-doc.json\` adds a check, \`vars\`: \`unknown-var\` for each
\`{{name}}\` in a doc's text or link addresses the config does not define,
naming the closest (\`{{prodcut}}\`: did you mean \`{{product}}\`), and
\`unsafe-var\` for a link address a var would turn into one no output keeps
(\`javascript:\`, \`data:\`, \`//host\`). Code and \`\\{{name}}\` are not
read. A var no checked doc uses is a note on stderr, failing nothing. Without
vars the check does not run; \`--skip vars\` leaves it out.

\`\`\`json
{ "lint": { "severity": { "heading-jump": "error", "long-sentence": "warning" } } }
\`\`\`

Each lint problem of a rule \`lint.severity\` in \`portable-doc.json\` lists (see
Lint) carries that severity in every output form: first on its line
(\`content/a.json: error lint heading-jump at /blocks/3: ...\`), as \`severity\`
in its \`--json\` row, as \`::error\` or \`::warning\` in \`--github\`, as its result's
\`level\` in \`--sarif\`, in \`--format compact\`, and as \`major\` or \`minor\` in
\`--gitlab\`. \`--fail-on error\` exits 1 only for errors: every validate, links,
budget and read problem, and each lint problem of a rule set to \`error\`; the
warnings are still listed, and exit 0 when they are all there is.
\`--fail-on warning\`, the default, fails on any problem, as before. MCP \`lint\`
and \`check\` give each row the \`severity\` their \`config\` argument's
\`lint.severity\` sets.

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
with \`--github\` what is left is still annotated. \`--fix --dry-run\` writes
nothing and runs no check: it prints what the fixes would change as \`diff\`
prints it, each doc as read against the doc fixed, then a \`would fix\` line
per link, and exits 1 when anything would change, 0 when nothing would;
\`--diff=json\` prints a list of \`diff --json\`'s objects instead.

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

\`\`\`console
$ npx portable-doc check content/ --write-baseline check-baseline.json
validate: 0 problems
lint: 0 problems
links: 0 problems
baseline: 212 hidden, written to check-baseline.json
$ npx portable-doc check content/ --baseline check-baseline.json
content/new.json: lint image-alt at /blocks/2: the image has no alt text; say what it shows in alt
content/notes.json: lint bare-url at /blocks/4: fixed; --prune-baseline drops it from the baseline
validate: 0 problems
lint: 1 problem
links: 0 problems
baseline: 211 hidden, 1 fixed
\`\`\`

A baseline lets an old docs repo turn on a lint rule or a budget today and fix
what is already there later. \`--write-baseline <file>\` records every problem
of the run as a JSON list of \`{ file, check, rule, path, fingerprint }\`, the
fingerprint the one \`--gitlab\` gives: a hash of the file, check, rule and
block path, so a block moved down a few lines, or a doc reformatted, keeps it.
\`--baseline <file>\` then hides each problem in it, ends with how many it hid,
and fails only on the rest, so CI goes red on new problems alone. An entry no
longer found among the docs and checks of the run is named as fixed, and
\`--prune-baseline\` rewrites the file without it. \`"baseline":
"check-baseline.json"\` in \`portable-doc.json\`, a path from its folder, does
what \`--baseline\` does on every run, so CI need not pass the flag. Fingerprints
hold each file's path from the folder check runs in, so run it from the same
folder each time. The baseline file is never checked as a doc. Every output form
takes a baseline: \`--json\` prints \`{ problems, baselined, fixed }\`,
\`--github\` adds the baseline to its \`::notice\`, and \`--format compact\`,
\`--sarif\`, \`--junit\` and \`--gitlab\` report the rest, with the baseline line on
stderr.
A baseline it cannot read is exit 2.

\`\`\`console
$ npx portable-doc check --new-since origin/main -- 'docs/*.json'
docs/notes.json: lint image-alt at /blocks/7: the image has no alt text; say what it shows in alt
validate: 0 problems
lint: 1 problem
links: 0 problems
new-since origin/main: 2 old problems left
\`\`\`

\`--new-since <ref>\` asks only "did this change add problems", with no baseline
file to write or keep. It checks the docs \`--since\` picks, each also as it was
at the merge base of the ref and \`HEAD\`, read as \`diff --rev\` reads a doc at a
commit, and reports and fails only on problems whose fingerprint, the one
\`--baseline\` uses, the doc did not have then; a last line counts the old
problems left. A doc added since has only new problems. Links are judged on the
folder now, both sides. Every output form takes it: \`--json\` prints
\`{ problems, old }\`, and \`--format compact\`, \`--sarif\`, \`--junit\` and
\`--gitlab\` put the last line on stderr. It cannot go with \`--since\` or
a baseline, and \`portable-doc.json\`'s baseline is not used with it. With
\`--staged\` it checks the staged docs instead, against the merge base of the
ref and \`HEAD\`, as the pre-commit hook \`hook install --new-only\` writes runs
\`check --staged --new-since HEAD\`.

\`\`\`console
$ npx portable-doc check content/ --cache
validate: 0 problems
lint: 0 problems
links: 0 problems
\`\`\`

\`--cache\` keeps each doc's problems in \`.portable-doc-cache.json\`, beside
\`portable-doc.json\` (or in the folder check runs in when there is none), so the
next run checks again only the docs that changed and a large docs repo
rechecks in about a second, with the same output as a full run. A doc's stored
problems are used while a hash of its bytes and one of \`portable-doc.json\`,
the lint flags and the portable-doc version both match; its links are checked
again whenever any checked doc's path or anchors changed, or when it links to a
file that is not one of the checked docs. With \`--fix\` each rewritten doc is
stored as fixed. The cache is plain JSON and safe to delete; one that is
corrupt or from another version is ignored with one line on stderr, and it is
never checked as a doc. \`--cache-file <file>\` keeps it in another file, for a
CI cache step. It cannot go with \`--staged\` or \`--since\`. Add
\`.portable-doc-cache.json\` to \`.gitignore\`: it is a local file, not one to
commit.

\`\`\`console
$ npx portable-doc check content/ --profile
validate: 0 problems
lint: 0 problems
links: 0 problems
profile: 41.2 ms over 20 docs
  10.1 ms  validate
  23.0 ms  lint
   8.1 ms  links
slowest docs:
  6.3 ms  content/guide.json (validate 1.2, lint 4.0, links 1.1)
slowest rules:
  9.4 ms  spelling
  3.1 ms  long-sentence
\`\`\`

\`--profile\` says where a slow run's time went, so a docs CI that takes minutes
can be fixed where it costs: after the usual output it prints each check's
total, the 10 slowest docs with their time per check and the 10 slowest lint
rules, timed on a monotonic clock in milliseconds. With \`--json\` the output is
\`{ problems, profile }\` (beside \`baselined\` and \`fixed\` with a baseline), the
profile \`{ total, checked, checks, docs, rules }\`; with \`--github\`,
\`--format compact\` or a report the table goes to stderr. Timing changes no
problem, count or exit code, and without the flag nothing is printed. With
\`--cache\` a doc taken from the cache is timed as read from it.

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
$ npx portable-doc check content/ --format compact
content/broken.json:4:5: error validate/unknown_block_type: "nope" is not a PortableDoc block type
content/notes.json:21:5: warning lint/image-alt: the image has no alt text; say what it shows in alt
\`\`\`

\`--format compact\` prints one line per problem, \`file:line:col: severity
check/rule: message\`, the form vim's quickfix list (\`:cfile\`, with vim's default
\`errorformat\`), \`grep\` and editors' problem matchers read, so no script has
to turn \`--json\` into it. The line and column are where the problem's block
starts, as \`--sarif\` gives them, or 1:1 when not known (a file that does not
parse at a known place); severity is \`warning\` for lint and \`error\` for the
rest; lines are sorted by file, then line; a message stays on one line, its
control characters escaped. No counts follow, and the exit code is the same.
\`lint --format compact\` and \`validate --format compact\` print the same form.
[examples/vscode/.vscode/tasks.json](../../examples/vscode/.vscode/tasks.json) is
a VS Code task that runs it on the open file with a problem matcher, so each
problem shows in the Problems panel at its line: copy it into your own
\`.vscode\` folder.

\`\`\`console
$ npx portable-doc check content/ --format ndjson
{"type":"problem","file":"content/broken.json","line":4,"col":5,"severity":"error","check":"validate","rule":"unknown_block_type","code":"validate/unknown_block_type","path":"/blocks/1/type","message":"\\"nope\\" is not a PortableDoc block type"}
{"type":"summary","docs":2,"problems":1,"errors":1,"warnings":0,"exit":1}
\`\`\`

\`--format ndjson\` prints one JSON object per line as each doc is checked, so
an editor or CI tool shows the first problem on a folder of thousands of docs
long before the run ends, instead of waiting for \`--json\`'s one list. Each
problem is \`{ type: "problem", file, line, col, severity, check, rule, code,
path, message }\`: \`--json\`'s row, placed as \`--format compact\` places it,
with \`code\` as \`check/rule\`; a message is JSON-escaped, so a line never holds
a raw newline. The last line is \`{ type: "summary", docs, problems, errors,
warnings, exit }\`, with \`baselined\` and \`fixed\` beside a baseline and \`old\`
with \`--new-since\`. \`--fail-on\`, \`--rule\`, \`--baseline\`, \`--new-since\`
and \`--cache\` hold as with \`--json\`, so the problems are the same set;
\`--write-baseline\` cannot go with it. \`lint --format ndjson\` and \`links
--check --format ndjson\` print the same lines (\`links\` adds \`checked\` and
\`skipped\` to the summary).`;
