// SPDX-License-Identifier: Apache-2.0
// The check tool: validate, lint and the doc's own links in one call with one ok, as portable-doc check
// gives them for one file. Links judges only #anchors and [[wikilinks]] against the doc's own headings and ids.

import { validate } from '@portable-doc/validate';
import { ErrorCode, McpError } from '@modelcontextprotocol/sdk/types.js';
import { CHECKS, RUN } from '../cli/commands/check.js';
import { fragment } from '../cli/commands/links.js';
import { slug } from '../cli/anchors.js';
import { anchorsOf } from '../cli/doc-anchors.js';
import { allLinks } from '../cli/wikilinks.js';
import { shown } from '../cli/words.js';
import { MAX_WORDS, MIN_WORDS, RULES, fixing, lintFix, lintProblems } from './lint-options.js';

const bad = (message) => new McpError(ErrorCode.InvalidParams, message);
const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const blocksOf = (doc) => (Array.isArray(doc) ? doc : doc.blocks);
const LINT_KEYS = ['ignore', 'only', 'max_words', 'terms'];
const INVALID = 'the doc does not validate; fix the validate rows, then check again';

export const checkTool = (DOC, annotations) => ({
  name: 'check',
  annotations,
  description:
    'Run validate, lint and links over a PortableDoc in one call with one ok, as portable-doc check --json does for one file. ' +
    'Gives { ok, counts: { validate, lint, links }, problems: [{ check, rule, path, message }], links: "this doc only" }: problems the rows check --json prints without their file, validate errors first (rule the reason code), then lint problems, then links rows (rule missing) for each #anchor link and each [[target]] or [[#heading]] wikilink that names no heading anchor or block id of this doc, case ignored for wikilinks; addresses to other files and the web are not judged. ' +
    'ok is true when no check lists a problem. skip leaves checks out (counts null); ignore, only, max_words and terms set lint as the lint tool takes them, and cannot go with skip lint. ' +
    'A doc that does not validate is not linted or link-checked: those counts are null and not_run says why. ' +
    'fix: true first fixes heading jumps, empty paragraphs and terms on a copy, as the lint tool with fix does, and gives { doc, fixed } first, then the checks on the fixed doc.',
  inputSchema: {
    type: 'object',
    properties: {
      doc: DOC,
      skip: { type: 'array', items: { type: 'string', enum: CHECKS }, description: 'checks to leave out, as portable-doc check --skip' },
      ignore: { type: 'array', items: { type: 'string', enum: RULES }, description: 'lint rules to leave out, as the lint tool' },
      only: { type: 'array', items: { type: 'string', enum: RULES }, description: 'just these lint rules, as the lint tool; not with ignore' },
      max_words: { type: 'integer', minimum: MIN_WORDS, default: MAX_WORDS, description: 'the most words a paragraph may hold, as the lint tool' },
      terms: { type: 'object', additionalProperties: { type: 'string', minLength: 1 }, description: "the team's words, as the lint tool" },
      fix: { type: 'boolean', default: false, description: 'true fixes the doc first, as the lint tool with fix, and gives it with each fix' },
    },
    required: ['doc'],
    additionalProperties: false,
  },
});

/** The checks `args.skip` leaves out, as a Set; anything but a list of check names is InvalidParams. */
function skipped(args) {
  if (!Object.hasOwn(args, 'skip')) return new Set();
  if (!Array.isArray(args.skip)) throw bad(`skip must be an array of check names: ${CHECKS.join(', ')}`);
  for (const name of args.skip) if (!CHECKS.includes(name)) throw bad(`unknown check ${JSON.stringify([...String(name)].slice(0, 100).join(''))} in skip; the checks: ${CHECKS.join(', ')}`);
  return new Set(args.skip);
}

/** The #anchor links and wikilinks in `doc` that name none of its own heading anchors or block ids, as links rows. */
export function ownMissing(doc) {
  const names = anchorsOf(doc);
  const lower = new Set([...names].map((n) => n.toLowerCase()));
  const has = (n) => lower.has(n.toLowerCase()) || lower.has(slug(n));
  const title = isMap(doc) && typeof doc.title === 'string' ? doc.title.trim().toLowerCase() : '';
  // [[#install]] and [[<this doc's title>#install]] name a heading or id here; [[Install]] one by its text.
  const wikiFound = (target) => {
    const cut = target.indexOf('#');
    const page = (cut < 0 ? target : target.slice(0, cut)).trim();
    const heading = cut < 0 ? '' : target.slice(cut + 1).trim();
    if (page === '' || page.toLowerCase() === title) return heading === '' || has(heading);
    return cut < 0 && has(page);
  };
  // A #name as portable-doc check judges it: exact, against the doc's heading anchors and block ids.
  const missing = (l) => (l.kind === 'wikilink' ? !wikiFound(l.target) : l.href.startsWith('#') && fragment(l.href) !== '' && !names.has(fragment(l.href)));
  return allLinks(blocksOf(doc))
    .filter(missing)
    .map((l) => ({ rule: 'missing', path: l.path, message: `${shown(l.href)} is not there` }));
}

/** The check reply for `args`: [{ doc, fixed } with fix,] { ok, counts, problems, links?, not_run? }. */
export function checkReply(args) {
  const skip = skipped(args);
  const lintArgs = Object.fromEntries(LINT_KEYS.filter((k) => Object.hasOwn(args, k)).map((k) => [k, args[k]]));
  if (skip.has('lint') && Object.keys(lintArgs).length) throw bad(`${Object.keys(lintArgs).join(', ')} set lint, so they cannot go with skip lint`);
  lintProblems({ ...lintArgs, doc: [] }); // a wrong lint option is InvalidParams even when lint does not run
  const head = {};
  let doc = args.doc;
  if (fixing(args)) {
    if (validate(doc).ok) {
      const fixed = lintFix({ ...lintArgs, doc });
      Object.assign(head, { doc: fixed.doc, fixed: fixed.fixed }, fixed.valid ? {} : { reason: fixed.reason });
      doc = fixed.doc;
    } else Object.assign(head, { doc, fixed: [], reason: 'the doc sent does not validate, so nothing is fixed; the validate rows say why' });
  }
  const valid = validate(doc).ok;
  const run = { validate: () => RUN.validate(null, doc), lint: () => lintProblems({ ...lintArgs, doc }), links: () => ownMissing(doc) };
  const [counts, problems, notRun] = [{}, [], []];
  for (const check of CHECKS) {
    counts[check] = null;
    if (skip.has(check)) notRun.push({ check, why: 'skip' });
    else if (check !== 'validate' && !valid) notRun.push({ check, why: INVALID });
    else {
      const rows = run[check]();
      counts[check] = rows.length;
      for (const p of rows) problems.push({ check, rule: p.rule, path: p.path, message: p.message });
    }
  }
  // An invalid doc is never ok, even with validate skipped: lint and links did not run on it.
  const reply = { ...head, ok: valid && problems.length === 0, counts, problems };
  if (counts.links !== null) reply.links = 'this doc only';
  if (notRun.length) reply.not_run = notRun;
  return reply;
}
