// SPDX-License-Identifier: Apache-2.0
// The check tool: validate, lint and the doc's own links in one call with one ok, as portable-doc check does for one file.

import { validate } from '@portable-doc/validate';
import { ErrorCode, McpError } from '@modelcontextprotocol/sdk/types.js';
import { slug } from '../cli/anchors.js';
import { CHECKS, RUN } from '../cli/commands/check.js';
import { fragment } from '../cli/commands/links.js';
import { anchorsOf } from '../cli/doc-anchors.js';
import { allLinks } from '../cli/wikilinks.js';
import { shown } from '../cli/words.js';
import { MAX_WORDS, MIN_WORDS, RULES, fixing, lintFix, lintOptions } from './lint-options.js';

const bad = (message) => new McpError(ErrorCode.InvalidParams, message);
const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const blocksOf = (doc) => (Array.isArray(doc) ? doc : doc.blocks);
const LINT_KEYS = ['ignore', 'only', 'max_words', 'terms', 'fix'];

const NOT_VALID = 'the doc does not validate; fix the validate rows first';

export const checkTool = (DOC, annotations) => ({
  name: 'check',
  annotations,
  description:
    'Run validate, lint and the doc\'s own link check in one call with one ok, as portable-doc check does for one file. ' +
    'Gives { ok, counts: { validate, lint, links }, problems: [{ check, rule, path, message }], links: "this doc only" }: the rows portable-doc check --json prints for one file, without its file key, validate errors first, then lint problems, then links. ' +
    'links judges each #anchor link and each [[target]] against the heading anchors and block ids of this doc (rule missing); addresses to other files and the web are not judged. ' +
    'A doc that does not validate is not linted or link-checked: counts gives null for those, skipped says why, and ok is false even with validate skipped. skip leaves checks out (validate, lint, links). ' +
    'ignore, only, max_words and terms set lint as the lint tool takes them; fix: true fixes on a copy as lint fix does and gives { doc, fixed } first, the checks then run on the fixed doc. ok is true when no check lists a problem.',
  inputSchema: {
    type: 'object',
    properties: {
      doc: DOC,
      skip: { type: 'array', items: { type: 'string', enum: CHECKS }, description: 'checks to leave out, as portable-doc check --skip' },
      ignore: { type: 'array', items: { type: 'string', enum: RULES }, description: 'lint rules to leave out, as the lint tool takes them' },
      only: { type: 'array', items: { type: 'string', enum: RULES }, description: 'just these lint rules, as the lint tool takes them; not with ignore' },
      max_words: { type: 'integer', minimum: MIN_WORDS, default: MAX_WORDS, description: 'the most words a paragraph may hold, as the lint tool takes it' },
      terms: { type: 'object', additionalProperties: { type: 'string', minLength: 1 }, description: 'the team\'s words, { "e-mail": "email" }, as the lint tool takes them' },
      fix: { type: 'boolean', default: false, description: 'true first fixes a copy as lint fix does and gives { doc, fixed }, then checks the fixed doc' },
    },
    required: ['doc'],
    additionalProperties: false,
  },
});

/** The checks `args.skip` names, as a Set; anything but an array of check names is InvalidParams. */
function skipped(args) {
  if (!Object.hasOwn(args, 'skip')) return new Set();
  if (!Array.isArray(args.skip) || args.skip.some((n) => !CHECKS.includes(n))) throw bad(`skip must be an array of check names: ${CHECKS.join(', ')}`);
  return new Set(args.skip);
}

/** Whether a wikilink's target names a heading anchor or block id of this doc: [[#install]], [[Title#install]] or [[install]]. */
function ownTarget(target, title, names) {
  const cut = target.indexOf('#');
  const page = (cut < 0 ? target : target.slice(0, cut)).trim();
  const self = page === '' || (title !== '' && page.toLowerCase() === title.toLowerCase());
  const key = self ? (cut < 0 ? '' : target.slice(cut + 1).trim()) : target.trim();
  if (self && key === '') return true;
  return names.includes(key.toLowerCase()) || names.includes(slug(key));
}

/** The doc's #anchor links and [[target]]s that name no heading anchor or block id of its own, in block order, as check's links rows. */
export function ownLinks(doc) {
  const own = anchorsOf(doc);
  const names = [...own].map((n) => n.toLowerCase());
  const title = isMap(doc) && typeof doc.title === 'string' ? doc.title.trim() : '';
  const rows = [];
  for (const l of allLinks(blocksOf(doc))) {
    const missing = l.kind === 'wikilink' ? !ownTarget(l.target, title, names) : l.href.startsWith('#') && fragment(l.href) !== '' && !own.has(fragment(l.href));
    if (missing) rows.push({ rule: 'missing', path: l.path, message: `${shown(l.href)} is not there` });
  }
  return rows;
}

/** The check reply for checked `args`: { doc?, fixed?, ok, counts, problems, links, skipped? }. */
export function checkReply(args) {
  const skip = skipped(args);
  const given = LINT_KEYS.find((k) => Object.hasOwn(args, k));
  if (skip.has('lint') && given) throw bad(`${given} sets lint, so it cannot go with skip lint`);
  const opts = lintOptions(args);
  const fix = fixing(args);
  const head = {};
  let doc = args.doc;
  if (fix) {
    const fixed = lintFix(args);
    doc = fixed.doc;
    Object.assign(head, { doc, fixed: fixed.fixed }, fixed.valid ? {} : { reason: fixed.reason });
  }
  const valid = validate(doc).ok;
  const counts = {};
  const problems = [];
  const why = {};
  for (const check of CHECKS) {
    if (skip.has(check)) {
      counts[check] = null;
      why[check] = 'skip';
      continue;
    }
    if (check !== 'validate' && !valid) {
      counts[check] = null;
      why[check] = NOT_VALID;
      continue;
    }
    const rows = check === 'links' ? ownLinks(doc) : RUN[check]('-', doc, { ignore: opts.skip, maxWords: opts.maxWords, terms: opts.terms });
    counts[check] = rows.length;
    for (const p of rows) problems.push({ check, rule: p.rule, path: p.path, message: p.message });
  }
  const reply = { ...head, ok: valid && problems.length === 0, counts, problems, links: 'this doc only' };
  return Object.keys(why).length ? { ...reply, skipped: why } : reply;
}
