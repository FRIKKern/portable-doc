// SPDX-License-Identifier: Apache-2.0
// The check tool: validate, lint and the doc's own link check in one call with one ok, as portable-doc check --json gives them for one file.

import { ErrorCode, McpError } from '@modelcontextprotocol/sdk/types.js';
import { slug } from '../cli/anchors.js';
import { CHECKS, RUN } from '../cli/commands/check.js';
import { fragment } from '../cli/commands/links.js';
import { anchorsOf } from '../cli/doc-anchors.js';
import { allLinks } from '../cli/wikilinks.js';
import { shown } from '../cli/words.js';
import { MAX_WORDS, MIN_WORDS, RULES, fixing, lintFix, lintProblems, options } from './lint-options.js';
import { clip } from './section.js';

const bad = (message) => new McpError(ErrorCode.InvalidParams, message);
const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const blocksOf = (doc) => (Array.isArray(doc) ? doc : doc.blocks);
const LINT_ARGS = ['ignore', 'only', 'max_words', 'terms', 'fix'];

export const checkTool = (DOC, annotations) => ({
  name: 'check',
  annotations,
  description:
    'Run validate, lint and the doc\'s own link check over one doc in one call, as portable-doc check --json does for one file. ' +
    'Gives { ok, counts: { validate, lint, links }, problems: [{ check, rule, path, message }], links: "this doc only" }: ok true when no check found a problem, counts per check that ran, ' +
    'problems in check order: validate errors (rule the reason code), lint problems (rule the lint rule), and links rows (rule missing) for each #anchor link and each [[target]] that names no heading anchor or block id of this doc. ' +
    'A [[target]] is judged against this doc alone: [[#install]] and [[Its title#install]] need that anchor, [[install]] needs a heading anchor or id install; addresses to other files and the web are not judged. ' +
    'A doc that does not validate skips lint and links: skipped names them and reason says why. skip leaves checks out, as portable-doc check --skip. ' +
    'ignore, only, max_words and terms set lint as the lint tool takes them. fix: true fixes a copy first, as the lint tool\'s fix does, and gives the fixed doc and its fixed rows first, then the checks of the fixed doc.',
  inputSchema: {
    type: 'object',
    properties: {
      doc: DOC,
      skip: { type: 'array', items: { type: 'string', enum: CHECKS }, description: 'checks to leave out: validate, lint, links' },
      ignore: { type: 'array', items: { type: 'string', enum: RULES }, description: 'lint rules to leave out, as the lint tool' },
      only: { type: 'array', items: { type: 'string', enum: RULES }, description: 'just these lint rules, as the lint tool; not with ignore' },
      max_words: { type: 'integer', minimum: MIN_WORDS, default: MAX_WORDS, description: 'the most words a paragraph may hold, as the lint tool' },
      terms: { type: 'object', additionalProperties: { type: 'string', minLength: 1 }, description: 'the team\'s words, as the lint tool' },
      fix: { type: 'boolean', default: false, description: 'true fixes a copy first, as the lint tool\'s fix, and gives { doc, fixed } first' },
    },
    required: ['doc'],
    additionalProperties: false,
  },
});

/** The checks `args.skip` leaves out, as a Set; anything but an array of check names is InvalidParams. */
function skipped(args) {
  if (!Object.hasOwn(args, 'skip')) return new Set();
  if (!Array.isArray(args.skip)) throw bad(`skip must be an array of check names: ${CHECKS.join(', ')}`);
  for (const name of args.skip) if (!CHECKS.includes(name)) throw bad(`unknown check ${JSON.stringify(clip(String(name)))} in skip; the checks: ${CHECKS.join(', ')}`);
  return new Set(args.skip);
}

/** The #anchor links and [[target]]s of `doc` that name no heading anchor or block id of it, as { rule, path, message }. */
export function ownLinks(doc) {
  const names = anchorsOf(doc);
  const lower = new Set([...names].map((n) => n.toLowerCase()));
  const title = isMap(doc) && typeof doc.title === 'string' ? doc.title.trim().toLowerCase() : '';
  const named = (key) => names.has(key) || lower.has(key.toLowerCase()) || names.has(slug(key));
  const rows = [];
  for (const l of allLinks(blocksOf(doc))) {
    if (l.kind === 'wikilink') {
      const cut = l.target.indexOf('#');
      const page = (cut < 0 ? l.target : l.target.slice(0, cut)).trim();
      const key = page === '' || page.toLowerCase() === title ? (cut < 0 ? '' : l.target.slice(cut + 1).trim()) : page;
      if (key === '' || named(key)) continue;
    } else if (!l.href.startsWith('#') || fragment(l.href) === '' || names.has(fragment(l.href))) continue;
    rows.push({ rule: 'missing', path: l.path, message: `${shown(l.href)} is not there` });
  }
  return rows;
}

/** The check reply for `args`: [{ doc, fixed } with fix,] ok, counts, problems, and links, skipped and reason as they apply. */
export function checkReply(args) {
  const skip = skipped(args);
  const linting = !skip.has('lint');
  const given = LINT_ARGS.filter((k) => Object.hasOwn(args, k));
  if (!linting && given.length) throw bad(`${given.join(', ')} set lint, so they cannot go with skip lint`);
  const fix = fixing(args);
  if (linting) options(args);
  const errors = RUN.validate('', args.doc);
  const valid = errors.length === 0;
  const fixedDoc = fix && valid ? lintFix(args) : fix ? { doc: args.doc, fixed: [] } : undefined;
  const doc = fixedDoc ? fixedDoc.doc : args.doc;
  const ran = CHECKS.filter((c) => !skip.has(c) && (valid || c === 'validate'));
  const rows = {
    validate: () => (doc === args.doc ? errors : RUN.validate('', doc)),
    lint: () => lintProblems({ ...args, doc }),
    links: () => ownLinks(doc),
  };
  const counts = {};
  const problems = [];
  for (const check of ran) {
    const found = rows[check]();
    counts[check] = found.length;
    for (const p of found) problems.push({ check, rule: p.rule, path: p.path, message: p.message });
  }
  const left = CHECKS.filter((c) => !ran.includes(c));
  return {
    ...(fixedDoc ? { doc, fixed: fixedDoc.fixed } : {}),
    ok: valid && problems.length === 0,
    counts,
    problems,
    ...(ran.includes('links') ? { links: 'this doc only' } : {}),
    ...(left.length ? { skipped: left } : {}),
    ...(valid ? {} : { reason: `the doc does not validate, so lint and links did not run${fix ? ' and nothing is fixed' : ''}; the validate tool with explain: true says why` }),
  };
}
