// SPDX-License-Identifier: Apache-2.0
// The check MCP tool: validate, lint and the doc's own links in one call with one ok, as
// portable-doc check --json does for one file. tools.js lists this file as the tool check, at its
// order; the bin's --help and the README's tool table are built from help, flow and readme.

import { BUDGET_KEYS, budgetWrong, overBudget } from '../../cli/budget.js';
import { CHECKS } from '../../cli/commands/check.js';
import { RULE_NAMES, checksOf, isWanted, unreached, wantedRules } from '../../cli/check-rules.js';
import { closest } from '../../cli/shared.js';
import { withExtends } from '../../cli/config-extends.js';
import { globRegex, parseConfig } from '../../cli/config.js';
import { kindsWrong, structureProblems } from '../../cli/kinds.js';
import { MAX_SENTENCE_WORDS, MAX_WORDS, MIN_SENTENCE_WORDS, MIN_WORDS, RULES, fixing, lintFix, lintOptions, lintProblems } from '../lint-options.js';
import { VARS, configSchema, withConfig } from '../lint-config.js';
import { profileSchema, withProfile } from '../lint-profile.js';
import { baselined } from '../check-baseline.js';
import { newSince } from '../check-before.js';
import { checkRows } from '../check-core.js';
import { checkRated, failOnSchema, failing } from '../check-severity.js';
import { DOC, LOCAL, bad, checkDoc, result } from '../tool-kit.js';
import { varsOf, varsSchema } from '../vars-arg.js';
import { varUses, varsProblems } from '../../cli/vars.js';

export const order = 280;
export const help = 'run validate, lint and the doc\'s own #anchor and [[wikilink]] check with one ok';
export const flow = 'lint-config.js (config, as portable-doc.json) + check-core.js (validate + lint-options.js lint + the doc\'s own #anchors and [[wikilinks]]) ─► { ok, counts, problems }';
export const readme =
  '| `check` | `doc`, optional `skip` (check names: `validate`, `lint`, `links`, `budget`), optional `only_checks` (check names, just those run, as `portable-doc check --only`; not with `skip`), optional `rule` (lint rules, validate reason codes, `dead-link` for the links check\'s `missing` rows, or budget rules, as `portable-doc check --rule`: only those are reported, counted and judged for `ok`, and a check reporting none of them does not run; an unknown name is `InvalidParams` naming the closest), optional `ignore`, `only`, `max_words`, `max_sentence_words`, `terms` and `fix`, as `lint` takes them, optional `budget` (`docWords`, `docMinutes`, `sectionWords`, `sectionMinutes`, as portable-doc.json\'s budget), optional `config` (a `portable-doc.json` as an object, its `lint` keys and `budget` applied as the CLI applies the file, a separate argument given beside it winning; an unknown key or wrong value is `InvalidParams` with the CLI reader\'s message), optional `profile` (`relaxed` or `strict`, the lint rules, severities and budget `portable-doc init --profile` writes, applied as `config` is and merged under the `config` given, whose own keys and each separate argument win; any other name is `InvalidParams` naming the two), optional `baseline` (the list of `{ file, check, rule, path, fingerprint }` that `portable-doc check --write-baseline` writes, as a value; anything else is `InvalidParams` with the message the CLI baseline reader gives), optional `before` (the doc as it was before an edit, as `portable-doc check --new-since` takes a git ref; not a doc is `InvalidParams`), optional `fail_on` (`error` or `warning`, default `warning`, as `portable-doc check --fail-on`: which rows make `ok` false), optional `kinds` (doc kinds and their required sections, as portable-doc.json\'s `kinds`, else `config`\'s; a wrong entry is `InvalidParams` naming it), optional `name` (the doc\'s path from the config\'s folder, matched against each kind\'s `match` globs when `meta.kind` names none), optional `vars` (names to strings as `portable-doc.json`\'s vars, at most 500 entries and 64 KiB, winning over `config`\'s vars) | ' +
  '`{ ok, counts: { validate, lint, links }, problems: [{ check, rule, path, message, severity }], links: "this doc only" }`, the rows `portable-doc check --json` prints for one file without its `file` key, each with its `severity`: `error` for validate, links and budget rows, and for lint rows what `config`\'s `lint.severity` sets (`warning` for a rule it does not set; `off` leaves the rule out), and `ok` false only for a row of severity `error` with `fail_on` `error`, the warnings still listed; validate errors (rule the code), lint problems, and as `links` `missing` each `#anchor` link and each `[[target]]` that names no heading anchor or block id of the doc itself (addresses to other files and the web are not judged); ' +
  'with `budget`, a `budget` row per limit the doc or a top-level section goes over (rule `doc-words`, `doc-minutes`, `section-words` or `section-minutes`, the message naming the count and the limit) and a `budget` count; ' +
  'with `kinds`, a `structure` row per required section the doc\'s kind (its `meta.kind`, else the kind whose `match` takes `name`) misses, has out of order or has under its `minWords` (rule `missing-section`, `section-order` or `short-section`, or `unknown-kind` for a `meta.kind` no kind names; the message naming the kind and the heading) and a `structure` count, as `portable-doc check` gives them for a file; `rule` and `only_checks` leave it out; ' +
  'with `before` (the doc as it was before an edit), each problem whose fingerprint, its block taken back to where it was by diff\'s block match, is among `before`\'s problems is left out of `problems` and `counts` and counted in `existing`, and `ok` is true when the edit added none, as `portable-doc check --new-since` does against a git ref; ' +
  'with `baseline`, each problem whose fingerprint (as `check --write-baseline` gives it for a file the baseline names) is an entry is left out of `problems` and `counts` and counted in `baselined`, and `ok` is true when only those were found, as `portable-doc check --baseline` does; ' +
  'with `vars`, or `config` setting vars, a `vars` check as `portable-doc check` runs it: an `unknown-var` row for each `{{name}}` vars does not define, naming the closest, and an `unsafe-var` row for a link address filling would make unsafe, a `vars` count, and `unused_vars`, the names this doc never uses; it does not run with `only_checks` or `rule`; a wrong name or a value that is not a string is `InvalidParams` naming the entry; ' +
  'a doc that does not validate skips lint, links, budget and vars, named in `skipped` with why; `skip` leaves checks out, and `ignore`, `only`, `max_words`, `max_sentence_words`, `terms` or `fix` with `skip` `lint` is `InvalidParams`; `fix: true` gives the fixed `doc` and its `fixed` rows first, as `lint` `fix` does, then the checks of the fixed doc; a `doc` that is not a doc is `InvalidParams` |';

// What each budget key limits, as portable-doc.json's budget reads it.
const BUDGET_ABOUT = {
  docWords: 'the most words in the whole doc',
  docMinutes: 'the most reading minutes for the whole doc',
  sectionWords: 'the most words in each top-level section',
  sectionMinutes: 'the most reading minutes for each top-level section',
};
const LINT_KEYS = ['ignore', 'only', 'max_words', 'max_sentence_words', 'terms', 'fix'];

export const schema = {
  annotations: LOCAL,
  description:
    'Run validate, lint and a check of the doc\'s own links in one call, as portable-doc check --json does for one file. ' +
    'Gives { ok, counts: { validate, lint, links }, problems: [{ check, rule, path, message, severity }], links: "this doc only" }: validate errors (rule the code), lint problems (rule the lint rule), ' +
    'and as links rule missing each #anchor link and each [[target]] wikilink that names no heading anchor or block id of this doc (addresses to other files and the web are not judged). ' +
    'budget, the limits portable-doc.json\'s budget sets ({ docWords, docMinutes, sectionWords, sectionMinutes }, each optional), adds a budget check: a row per limit the doc or a top-level section goes over, counted as the stats tool counts words and minutes, its message naming the count and the limit. ' +
    'severity is error for each validate, links and budget row and, for a lint row, what config\'s lint.severity sets (warning for a rule it does not set; off leaves the rule out). ' +
    'ok is true when no check found a problem; with fail_on error, as check --fail-on error, when none found a row of severity error, the warnings still listed. A doc that does not validate skips lint, links and budget, and skipped names each with why; fix the validate rows first. ' +
    `skip leaves checks out (${CHECKS.join(', ')}). ignore and only take lint rule names (${RULES.join(', ')}). ignore, only, max_words (default ${MAX_WORDS}), max_sentence_words (default ${MAX_SENTENCE_WORDS}) and terms set lint as the lint tool takes them. ` +
    'fix: true fixes what lint fix fixes on a copy and gives { doc, fixed } first, then the checks of the fixed doc. Fix each problem with one apply_ops edit to the block at its path. ' +
    'config takes a repo\'s portable-doc.json as an object and applies its lint section and budget as portable-doc check applies the file; ignore, only, max_words, max_sentence_words, terms or budget given beside it wins. ' +
    'profile, relaxed or strict, applies the lint rules, severities and budget portable-doc init --profile writes, as if they were config, merged under the config given so its own keys and each separate argument win. ' +
    'baseline takes the list portable-doc check --write-baseline writes ([{ file, check, rule, path, fingerprint }]) as a value: a problem whose fingerprint, taken as if the doc were a file the baseline names, is an entry is left out and counted in baselined, as check --baseline does, so only new problems are reported and ok is true when no new one was found. Pass the entries of this doc\'s file to keep another file\'s entries from hiding a problem here. ' +
    'before takes the doc as it was before an edit: the same checks run on it, and a problem whose fingerprint (as check --new-since takes it, each block taken back to where it was by diff\'s block match, so a moved block keeps its problems) is among before\'s is left out and counted in existing, so only the problems the edit added are reported and ok is true when it added none. ' +
    'kinds takes portable-doc.json\'s kinds ({ rfc: { match: "rfcs/**", sections: [{ heading: "Problem" }, { heading: "Proposal", minWords: 50 }] } }), else config\'s kinds are used, and adds a structure check as portable-doc check runs it: a doc whose meta.kind names a kind, or whose name (its path from the config\'s folder) a kind\'s match takes, gets a row per required section it misses (missing-section), has out of order (section-order) or has under its minWords (short-section), the message naming the kind and the heading; a meta.kind no kind names is unknown-kind. A wrong kinds entry is InvalidParams naming it. ' +
    'vars, names to strings as portable-doc.json\'s vars (such as { "product": "Acme" }), or config\'s vars when vars is not given, adds a vars check as portable-doc check runs it: rule unknown-var for each {{name}} in text or a link address that vars does not define, its message naming the closest var, and rule unsafe-var for an address filling would make one no output keeps; unused_vars lists the vars this doc never uses. Code is never read. It does not run with only_checks or rule. ' +
    'only_checks runs just the checks it names, as portable-doc check --only; not with skip. rule reports, counts and judges ok on just the rules it names (a lint rule, validate reason code, dead-link for links\' missing rows, or a budget rule), as check --rule, and a check reporting none of them does not run.',
  inputSchema: {
    type: 'object',
    properties: {
      doc: DOC,
      skip: { type: 'array', items: { type: 'string', enum: CHECKS }, description: 'checks to leave out, as portable-doc check --skip' },
      only_checks: { type: 'array', items: { type: 'string', enum: CHECKS }, description: 'just these checks, as portable-doc check --only; not with skip' },
      rule: { type: 'array', items: { type: 'string', enum: RULE_NAMES }, description: `just these rules, as portable-doc check --rule (${RULE_NAMES.join(', ')}); dead-link names the links check's missing rows` },
      ignore: { type: 'array', items: { type: 'string', enum: RULES }, description: 'lint rules to leave out, as the lint tool' },
      only: { type: 'array', items: { type: 'string', enum: RULES }, description: 'just these lint rules, as the lint tool; not with ignore' },
      max_words: { type: 'integer', minimum: MIN_WORDS, default: MAX_WORDS, description: 'the long-paragraph limit, as the lint tool' },
      max_sentence_words: { type: 'integer', minimum: MIN_SENTENCE_WORDS, default: MAX_SENTENCE_WORDS, description: 'the long-sentence limit, as the lint tool' },
      terms: { type: 'object', additionalProperties: { type: 'string', minLength: 1 }, description: 'the team\'s words, as the lint tool' },
      fix: { type: 'boolean', default: false, description: 'true fixes what lint fix fixes first and gives the fixed doc and its fixed rows' },
      budget: {
        type: 'object',
        properties: Object.fromEntries(BUDGET_KEYS.map((k) => [k, { type: 'integer', minimum: 1, description: BUDGET_ABOUT[k] }])),
        additionalProperties: false,
        description: 'size limits, as portable-doc.json budget: the most words and reading minutes for the doc and for each top-level section',
      },
      config: configSchema(true),
      profile: profileSchema,
      fail_on: failOnSchema,
      before: { ...DOC, description: 'the doc as it was before an edit: its problems are left out and counted in existing, as check --new-since leaves out the problems a doc had at a git ref' },
      kinds: { type: 'object', description: 'doc kinds and the sections each requires, as portable-doc.json kinds, such as { "rfc": { "match": "rfcs/**", "sections": [{ "heading": "Problem" }, { "heading": "Proposal", "minWords": 50 }] } }; config\'s kinds when not given' },
      name: { type: 'string', minLength: 1, description: 'the doc\'s path from the config\'s folder, such as rfcs/0001.json: a doc without meta.kind is of the kind whose match globs take it' },
      vars: varsSchema('each {{name}} the doc uses that vars lacks is an unknown-var row; config\'s vars are used when vars is not given'),
      baseline: {
        type: 'array',
        items: { type: 'object', description: 'one baseline entry: { file, check, rule, path, fingerprint }, as check --write-baseline writes it' },
        description: 'known problems to leave out, the list portable-doc check --write-baseline writes, as check --baseline reads it',
      },
    },
    required: ['doc'],
    additionalProperties: false,
  },
};

/** The names `args[key]` holds; anything but an array of names in `known` is InvalidParams naming the closest. */
function names(args, key, what, known, list) {
  if (!Array.isArray(args[key])) throw bad(`${key} must be an array of ${what} names: ${list}`);
  for (const name of args[key]) {
    if (typeof name === 'string' && known.includes(name)) continue;
    const hint = typeof name === 'string' ? closest(name, known) : undefined;
    throw bad(`unknown ${what} ${JSON.stringify(typeof name === 'string' ? [...name].slice(0, 100).join('') : name)} in ${key}; the ${what}s: ${list}${hint === undefined ? '' : `. Did you mean ${hint}?`}`);
  }
  return args[key];
}

/** The checks `args.skip` leaves out, or every check `args.only_checks` does not name; both is InvalidParams. */
function skipped(args) {
  const only = Object.hasOwn(args, 'only_checks');
  if (only && Object.hasOwn(args, 'skip')) throw bad('give skip or only_checks, not both');
  if (only) {
    const kept = names(args, 'only_checks', 'check', CHECKS, CHECKS.join(', '));
    return new Set(CHECKS.filter((c) => !kept.includes(c)));
  }
  return Object.hasOwn(args, 'skip') ? new Set(names(args, 'skip', 'check', CHECKS, CHECKS.join(', '))) : new Set();
}

/** The structure check's rows for one doc, as check's RUN.structure: kinds from `args.kinds`, else from config's; null when neither sets any. */
function structureOf(args) {
  if (Object.hasOwn(args, 'name') && !(typeof args.name === 'string' && args.name !== '')) throw bad('name must be the doc\'s path from the config\'s folder, such as rfcs/0001.json');
  let kinds;
  if (Object.hasOwn(args, 'kinds')) {
    const wrong = kindsWrong(args.kinds);
    if (wrong) throw bad(`kinds: ${wrong.what}${wrong.near === undefined ? '' : `. Did you mean ${wrong.near}?`}`);
    kinds = args.kinds;
  } else if (Object.hasOwn(args, 'config')) {
    // withConfig has read config already, so a wrong one never gets here.
    kinds = parseConfig(withExtends(args.config, 'config', 'config'), 'config').kinds ?? undefined;
  }
  if (!kinds) return null;
  const file = Object.hasOwn(args, 'name') ? args.name.replace(/^\.\//, '') : undefined;
  const matched = file === undefined ? undefined : Object.entries(kinds).find(([, k]) => [k.match ?? []].flat().some((g) => globRegex(g.replace(/^\.\//, '')).test(file)))?.[0];
  return (doc) => structureProblems(doc, kinds, matched);
}

export function handler(args, size) {
  checkDoc(args.doc, size);
  const fails = failing(args);
  const skip = skipped(args);
  const leftOut = (c) => (Object.hasOwn(args, 'only_checks') ? `only_checks without ${c}` : `skip ${c}`);
  const wanted = Object.hasOwn(args, 'rule') ? wantedRules(names(args, 'rule', 'rule', RULE_NAMES, 'lint rules, validate reason codes, dead-link and budget rules')) : null;
  const lintSet = LINT_KEYS.filter((k) => Object.hasOwn(args, k));
  if (skip.has('lint') && lintSet.length) throw bad(`${lintSet.join(', ')} set lint, so ${lintSet.length === 1 ? 'it cannot' : 'they cannot'} go with ${leftOut('lint')}`);
  const budget = Object.hasOwn(args, 'budget') ? args.budget : undefined;
  const budgetBad = budget === undefined ? null : budgetWrong(budget);
  if (budgetBad) throw bad(budgetBad);
  if (budget !== undefined && skip.has('budget')) throw bad(`budget sets the budget check, so it cannot go with ${leftOut('budget')}`);
  // config is portable-doc.json: with skip, its lint and budget are left out as the CLI leaves them, no error.
  // profile is init --profile's settings merged under config, so config and separate arguments win.
  const given = withConfig(withProfile(args), true);
  const structure = structureOf(args);
  // vars given wins over config's; vars runs as a check only when there are some, and not with only_checks or rule.
  const vars = varsOf(args) ?? given[VARS] ?? null;
  const withVars = (list) => (vars && !wanted && !Object.hasOwn(args, 'only_checks') ? [...list, 'vars'] : list);
  const limits = Object.hasOwn(given, 'budget') ? given.budget : undefined;
  const fix = fixing(given);
  const lintArgs = { ...given };
  delete lintArgs.skip;
  delete lintArgs.budget;
  // lint's options are refused when wrong even if lint does not run, as on a doc that does not validate.
  lintOptions(lintArgs);
  // With fix, lint fix's copy is what the checks see; its problems are those left in it.
  const fixedBy = fix ? lintFix(lintArgs) : null;
  const doc = fixedBy ? fixedBy.doc : args.doc;
  // budget runs only when given or config sets one, as check runs it only when portable-doc.json sets one.
  const ran = CHECKS.filter((c) => !skip.has(c) && (c !== 'budget' || limits !== undefined));
  // rule runs only the checks that report a rule it names; each must run.
  const away = wanted && unreached(wanted, ran);
  if (away) throw bad(`rule ${away.rule} is a ${away.check} rule, and ${away.check} does not run${away.check === 'budget' && limits === undefined ? ': give budget' : ''}`);
  const run = wanted ? ran.filter((c) => checksOf(wanted).has(c)) : [...ran];
  if (Object.hasOwn(args, 'only_checks') && !run.length) throw bad('only_checks budget runs nothing without budget');
  // structure runs with kinds, after budget as check runs it; rule and only_checks name none of its rules, so they leave it out.
  if (structure && !wanted && !Object.hasOwn(args, 'only_checks')) run.push('structure');
  const checked = checkRows(doc, withVars(run), { lint: () => (fixedBy ? fixedBy.problems : lintProblems(lintArgs)), budget: () => overBudget(doc, limits), structure, vars: () => varsProblems(doc, vars) });
  const { valid, counts } = checked;
  if (wanted) {
    checked.problems = checked.problems.filter(isWanted(wanted));
    for (const c of Object.keys(counts)) counts[c] = checked.problems.filter((p) => p.check === c).length;
  }
  // With before, the problems the doc already had there are left out, as check --new-since leaves out those it had at the ref.
  let existing = null;
  let fresh = checked.problems;
  if (Object.hasOwn(args, 'before')) {
    checkDoc(args.before, size, 'before');
    const was = args.before;
    const old = checkRows(was, withVars(run), { lint: () => lintProblems({ ...lintArgs, doc: was }), budget: () => overBudget(was, limits), structure, vars: () => varsProblems(was, vars) }).problems;
    const since = newSince(checked.problems, wanted ? old.filter(isWanted(wanted)) : old, was, doc);
    fresh = since.kept;
    existing = since.existing;
    for (const c of Object.keys(counts)) counts[c] = fresh.filter((p) => p.check === c).length;
  }
  // With a baseline, the problems it names are left out, as check --baseline leaves them out; a hidden validate row (here or by before) counts as fixed for ok.
  const held = Object.hasOwn(args, 'baseline') ? baselined(fresh, args.baseline) : null;
  // Each row gets its severity, as check judges it; fail_on keeps the rows that make ok false, as check --fail-on does.
  const problems = checkRated(held ? held.kept : fresh);
  if (held) for (const c of Object.keys(counts)) counts[c] = problems.filter((p) => p.check === c).length;
  const why = {};
  for (const c of CHECKS) if (skip.has(c)) why[c] = `left out by ${Object.hasOwn(args, 'only_checks') ? 'only_checks' : 'skip'}`;
  for (const c of CHECKS) if (ran.includes(c) && !run.includes(c)) why[c] = 'reports none of the rules rule names';
  if (structure && !run.includes('structure')) why.structure = wanted ? 'reports none of the rules rule names' : 'left out by only_checks';
  Object.assign(why, checked.skipped);
  const reply = {
    ...(fixedBy ? { doc, fixed: fixedBy.fixed } : {}),
    ok: !problems.some(fails) && (valid || checked.problems.some((p) => p.check === 'validate')),
    counts,
    problems,
    ...(existing === null ? {} : { existing }),
    ...(held ? { baselined: held.hidden } : {}),
    ...(Object.hasOwn(counts, 'links') ? { links: 'this doc only' } : {}),
    ...(Object.hasOwn(counts, 'vars') ? { unused_vars: varUses([doc], vars).filter((v) => !v.uses).map((v) => v.name) } : {}),
    ...(Object.keys(why).length ? { skipped: why } : {}),
  };
  return result(reply, false, 'check');
}
