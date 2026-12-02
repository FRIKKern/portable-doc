// SPDX-License-Identifier: Apache-2.0
// The check tool: validate, lint and the doc's own link check in one call with one ok, as portable-doc check does.

import { validate } from '@portable-doc/validate';
import { ErrorCode, McpError } from '@modelcontextprotocol/sdk/types.js';
import { slug } from '../cli/anchors.js';
import { CHECKS } from '../cli/commands/check.js';
import { fragment } from '../cli/commands/links.js';
import { anchorsOf } from '../cli/doc-anchors.js';
import { allLinks } from '../cli/wikilinks.js';
import { shown } from '../cli/words.js';
import { MAX_WORDS, MIN_WORDS, RULES, fixing, lintFix, lintProblems, options } from './lint-options.js';

const bad = (message) => new McpError(ErrorCode.InvalidParams, message);
const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const blocksOf = (doc) => (Array.isArray(doc) ? doc : doc.blocks);
const LINT_KEYS = ['ignore', 'only', 'max_words', 'terms'];

export const checkTool = (DOC, annotations) => ({
  name: 'check',
  annotations,
  description:
    'Run validate, lint and the doc\'s own link check on a PortableDoc in one call with one ok, as portable-doc check --json does for one file. ' +
    'Gives { ok, counts: { validate, lint, links }, problems: [{ check, rule, path, message }], links: "this doc only" }: the rows check --json prints without their file, validate errors first, then lint problems, then links. ' +
    'links lists each #anchor link and each [[target]] wikilink that names no heading anchor or block id of this doc (rule missing); addresses to other files and the web are not judged. ' +
    'A doc that does not validate gets only its validate rows: lint and links do not run, counts gives them null and skipped says why. ' +
    'skip leaves checks out (validate, lint, links), as portable-doc check --skip; a skipped check counts null. ignore, only, max_words and terms set lint as the lint tool takes them. ' +
    'fix: true first fixes what lint fix fixes (heading jumps, empty paragraphs, terms) on a copy and gives { doc, fixed, ... } first, then checks the fixed doc. The doc sent is not changed.',
  inputSchema: {
    type: 'object',
    properties: {
      doc: DOC,
      skip: { type: 'array', items: { type: 'string', enum: CHECKS }, description: 'checks to leave out, as portable-doc check --skip' },
      ignore: { type: 'array', items: { type: 'string', enum: RULES }, description: 'lint rules to leave out, as the lint tool' },
      only: { type: 'array', items: { type: 'string', enum: RULES }, description: 'just these lint rules, as the lint tool; not with ignore' },
      max_words: { type: 'integer', minimum: MIN_WORDS, default: MAX_WORDS, description: 'the most words a paragraph may hold, as the lint tool' },
      terms: { type: 'object', additionalProperties: { type: 'string', minLength: 1 }, description: "the team's words, as the lint tool" },
      fix: { type: 'boolean', default: false, description: 'true fixes the doc as lint fix does, then checks the fixed doc' },
    },
    required: ['doc'],
    additionalProperties: false,
  },
});

/** The check names `args.skip` names, as a Set; anything else is InvalidParams naming the checks. */
function skipped(args) {
  if (!Object.hasOwn(args, 'skip')) return new Set();
  const names = args.skip;
  if (!Array.isArray(names) || names.some((n) => !CHECKS.includes(n))) throw bad(`skip must be an array of check names: ${CHECKS.join(', ')}`);
  if (CHECKS.every((c) => names.includes(c))) throw bad('skip leaves no check to run');
  return new Set(names);
}

/** Whether `name`, case ignored, is one of `anchors` (a heading anchor or block id), as a [[target]] names it. */
const named = (name, anchors) => anchors.has(name) || anchors.has(slug(name)) || [...anchors].some((a) => a.toLowerCase() === name.toLowerCase());

/** Each #anchor link and [[target]] in `doc` that names nothing in the doc itself, in document order. */
export function ownLinks(doc) {
  const anchors = anchorsOf(doc);
  const title = isMap(doc) && typeof doc.title === 'string' ? doc.title.trim().toLowerCase() : '';
  const missing = (l) => {
    if (l.kind !== 'wikilink') return l.href.startsWith('#') && fragment(l.href) !== '' && !anchors.has(fragment(l.href));
    const cut = l.target.indexOf('#');
    const page = (cut < 0 ? l.target : l.target.slice(0, cut)).trim();
    const heading = cut < 0 ? '' : l.target.slice(cut + 1).trim();
    const here = page === '' || (title !== '' && page.toLowerCase() === title);
    if (here) return heading !== '' && !named(heading, anchors);
    return heading !== '' || !named(page, anchors);
  };
  return allLinks(blocksOf(doc))
    .filter(missing)
    .map((l) => ({ rule: 'missing', path: l.path, message: `${shown(l.href)} is not there` }));
}

/** The check reply for `args`: { doc?, fixed?, ok, counts, problems, links?, skipped? }. */
export function checkReply(args) {
  const skip = skipped(args);
  const lintSet = LINT_KEYS.find((k) => Object.hasOwn(args, k));
  if (skip.has('lint') && lintSet) throw bad(`${lintSet} sets lint, so it cannot go with skip lint`);
  options(args); // a wrong lint option is InvalidParams even when lint does not run
  const fix = fixing(args);
  let doc = args.doc;
  const head = {};
  if (fix) {
    const fixedDoc = validate(doc).ok ? lintFix(args) : { doc, fixed: [] };
    doc = fixedDoc.doc;
    Object.assign(head, { doc, fixed: fixedDoc.fixed });
  }
  const checked = validate(doc);
  const counts = { validate: null, lint: null, links: null };
  const problems = [];
  const add = (check, rows) => {
    counts[check] = rows.length;
    for (const p of rows) problems.push({ check, rule: p.rule, path: p.path, message: p.message });
  };
  if (!skip.has('validate')) add('validate', checked.ok ? [] : checked.errors.map((e) => ({ rule: e.code, path: e.path, message: e.message })));
  if (!checked.ok) {
    const why = 'the doc does not validate, so lint and links did not run; validate and explain say why';
    return { ...head, ok: false, counts, problems, skipped: why };
  }
  if (!skip.has('lint')) add('lint', lintProblems({ ...args, doc }));
  if (!skip.has('links')) add('links', ownLinks(doc));
  return { ...head, ok: problems.length === 0, counts, problems, ...(skip.has('links') ? {} : { links: 'this doc only' }) };
}
