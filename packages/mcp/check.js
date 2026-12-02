// SPDX-License-Identifier: Apache-2.0
// The check tool: validate, lint and the doc's own links in one call with one ok, the rows portable-doc check --json prints for one file.

import { validate } from '@portable-doc/validate';
import { ErrorCode, McpError } from '@modelcontextprotocol/sdk/types.js';
import { slug } from '../cli/anchors.js';
import { CHECKS } from '../cli/commands/check.js';
import { fragment } from '../cli/commands/links.js';
import { anchorsOf } from '../cli/doc-anchors.js';
import { links } from '../cli/link-list.js';
import { closest } from '../cli/shared.js';
import { wikilinks } from '../cli/wikilinks.js';
import { shown } from '../cli/words.js';
import { MAX_SENTENCE_WORDS, MAX_WORDS, MIN_SENTENCE_WORDS, MIN_WORDS, RULES, fixing, lintFix, lintProblems } from './lint-options.js';

const bad = (message) => new McpError(ErrorCode.InvalidParams, message);
const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const blocksOf = (doc) => (Array.isArray(doc) ? doc : doc.blocks);
const LINT_ARGS = ['ignore', 'only', 'max_words', 'max_sentence_words', 'terms'];
const SCOPE = 'this doc only';
const INVALID = 'the doc does not validate, so lint and links did not run; validate and explain say why';

export const checkTool = (DOC, annotations) => ({
  name: 'check',
  annotations,
  description:
    'Run validate, lint and the doc\'s own link check over one PortableDoc in one call with one ok, as portable-doc check does for a file. ' +
    'Gives { ok, counts: { validate, lint, links }, problems: [{ check, rule, path, message }], links }: the rows portable-doc check --json prints for one file without its file key, ' +
    "validate's errors (rule the code), lint's problems, and for links each #anchor link and each [[target]] that names no heading anchor or block id of this doc (rule missing); " +
    `addresses to other files and the web are not judged, so links is "${SCOPE}". ok is true when no row is left. ` +
    'skip leaves checks out, as --skip does; counts has one key per check that ran. A doc that does not validate skips lint and links and says so in skipped and why. ' +
    'ignore, only, max_words, max_sentence_words and terms set lint as the lint tool takes them. ' +
    'fix: true first fixes a copy as the lint tool\'s fix does, then checks it; the reply starts with doc, the fixed doc, and fixed, its fix rows.',
  inputSchema: {
    type: 'object',
    properties: {
      doc: DOC,
      skip: { type: 'array', items: { type: 'string', enum: CHECKS }, description: 'checks to leave out, as portable-doc check --skip: validate, lint, links' },
      ignore: { type: 'array', items: { type: 'string', enum: RULES }, description: 'lint rules to leave out, as the lint tool takes them' },
      only: { type: 'array', items: { type: 'string', enum: RULES }, description: 'just these lint rules; not with ignore' },
      max_words: { type: 'integer', minimum: MIN_WORDS, default: MAX_WORDS, description: 'the most words a paragraph may hold, as the lint tool takes it' },
      max_sentence_words: { type: 'integer', minimum: MIN_SENTENCE_WORDS, default: MAX_SENTENCE_WORDS, description: 'the most words a sentence of prose may hold, as the lint tool takes it' },
      terms: { type: 'object', additionalProperties: { type: 'string', minLength: 1 }, description: 'the team\'s words, { "e-mail": "email" }, as the lint tool takes them' },
      fix: { type: 'boolean', default: false, description: 'true fixes a copy as the lint tool\'s fix does, then checks the fixed doc' },
    },
    required: ['doc'],
    additionalProperties: false,
  },
});

/** The checks `args.skip` leaves out, as a Set; anything but an array of check names is InvalidParams. */
function skipped(args) {
  if (!Object.hasOwn(args, 'skip')) return new Set();
  if (!Array.isArray(args.skip)) throw bad(`skip must be an array of checks: ${CHECKS.join(', ')}`);
  for (const name of args.skip) {
    if (CHECKS.includes(name)) continue;
    const near = typeof name === 'string' ? closest(name, CHECKS) : undefined;
    throw bad(`unknown check ${JSON.stringify(String(name).slice(0, 100))} in skip; the checks: ${CHECKS.join(', ')}${near === undefined ? '' : `. Did you mean ${near}?`}`);
  }
  const skip = new Set(args.skip);
  if (skip.size === CHECKS.length) throw bad('skip leaves no check to run');
  return skip;
}

const row = (href, path) => ({ rule: 'missing', path, message: `${shown(href)} is not there` });

/**
 * The doc's own links that point nowhere: each #anchor link (as links --check judges it) and each [[target]]
 * or [[#heading]] that names no heading anchor or block id of the doc (case ignored); [[Other page#heading]] is not judged.
 */
function linkRows(doc) {
  const blocks = blocksOf(doc);
  const names = anchorsOf(doc);
  const lower = new Set([...names].map((n) => n.toLowerCase()));
  const known = (name) => lower.has(name.toLowerCase()) || lower.has(slug(name));
  const title = isMap(doc) && typeof doc.title === 'string' ? doc.title.trim().toLowerCase() : '';
  const own = links(blocks).filter((l) => l.href.startsWith('#') && fragment(l.href) !== '' && !names.has(fragment(l.href)));
  const wiki = wikilinks(blocks).filter((l) => {
    const cut = l.target.indexOf('#');
    const page = (cut < 0 ? l.target : l.target.slice(0, cut)).trim();
    if (cut < 0) return !(title !== '' && page.toLowerCase() === title) && !known(page);
    if (page !== '' && page.toLowerCase() !== title) return false; // another doc's heading: not this doc's to judge
    const heading = l.target.slice(cut + 1).trim();
    return heading !== '' && !known(heading);
  });
  return [...own, ...wiki].map((l) => row(l.href, l.path));
}

const RUN = {
  validate: (doc) => {
    const result = validate(doc);
    return result.ok ? [] : result.errors.map((e) => ({ rule: e.code, path: e.path, message: e.message }));
  },
  lint: (doc, args) => lintProblems({ ...args, doc }),
  links: linkRows,
};

/** The check reply for `args` whose doc is a doc: { doc?, fixed?, ok, counts, problems, links?, skipped?, why? }. */
export function checkReply(args) {
  const skip = skipped(args);
  const given = LINT_ARGS.find((k) => Object.hasOwn(args, k));
  if (skip.has('lint') && given) throw bad(`${given} sets lint, so it cannot go with skip lint`);
  const fix = fixing(args);
  if (!skip.has('lint')) lintProblems({ ...args, doc: [] }); // a wrong lint option is InvalidParams before any check runs
  const head = {};
  let doc = args.doc;
  if (fix) {
    const fixed = lintFix(args);
    doc = fixed.doc;
    Object.assign(head, { doc, fixed: fixed.fixed }, fixed.reason ? { not_fixed: fixed.reason } : {});
  }
  const problems = [];
  const counts = {};
  let blocked = false;
  for (const check of CHECKS.filter((c) => !skip.has(c))) {
    if (blocked) continue;
    const rows = RUN[check](doc, args);
    counts[check] = rows.length;
    for (const p of rows) problems.push({ check, rule: p.rule, path: p.path, message: p.message });
    blocked = check === 'validate' && rows.length > 0;
  }
  const left = blocked ? CHECKS.filter((c) => c !== 'validate' && !skip.has(c)) : [];
  return {
    ...head,
    ok: problems.length === 0,
    counts,
    problems,
    ...(Object.hasOwn(counts, 'links') ? { links: SCOPE } : {}),
    ...(left.length ? { skipped: left, why: INVALID } : {}),
  };
}
