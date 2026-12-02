// The check tool: validate, lint and the doc's own link check in one call with one ok, as portable-doc check
// runs them for one file. Links are judged in this doc only: each #anchor and each [[target]] must name one of
// its heading anchors or block ids; addresses to other files and the web are not judged.
import { validate } from '@portable-doc/validate';
import { ErrorCode, McpError } from '@modelcontextprotocol/sdk/types.js';
import { CHECKS } from '../cli/commands/check.js';
import { fragment } from '../cli/commands/links.js';
import { slug } from '../cli/anchors.js';
import { anchorsOf } from '../cli/doc-anchors.js';
import { allLinks } from '../cli/wikilinks.js';
import { shown } from '../cli/words.js';
import { MAX_WORDS, MIN_WORDS, RULES, fixing, lintFix, lintProblems, options } from './lint-options.js';

export { CHECKS };
/** What the reply's links says: only this doc's own anchors and ids were looked up. */
export const LINKS_SCOPE = 'this doc only';
const INVALID = 'the doc does not validate, so it was not checked; fix the validate rows first';
const LINT_ARGS = ['ignore', 'only', 'max_words', 'terms'];

const bad = (message) => new McpError(ErrorCode.InvalidParams, message);
const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const blocksOf = (doc) => (Array.isArray(doc) ? doc : doc.blocks);

export const CHECK_TOOL = {
  name: 'check',
  annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
  description:
    'Run validate, lint and the doc\'s own link check in one call with one ok, as portable-doc check --json does for one file. ' +
    'Gives { ok, counts: { validate, lint, links }, problems: [{ check, rule, path, message }], links: "this doc only" }: ok true when no check lists a problem, counts each check that ran, ' +
    'problems in check order, then document order: validate errors (rule the reason code), lint problems (rule the lint rule), and links rows (rule missing) for each #anchor link and each [[target]] wikilink that names no heading anchor or block id of this doc, case ignored for a wikilink (its title too). ' +
    'Addresses to other files and the web are not judged. A doc that does not validate gets only its validate rows, ok false, and skipped naming lint and links with the reason. ' +
    'skip leaves checks out (validate, lint, links); ignore, only, max_words and terms set lint as the lint tool takes them. ' +
    'fix: true first fixes a copy as the lint tool\'s fix does (heading jumps, empty paragraphs, terms), then checks it: the reply starts with doc, the fixed doc, and fixed, its fix rows; a doc that does not validate is not fixed (doc as sent, fixed []), and a fix the validator would refuse is left out with a reason.',
  inputSchema: {
    type: 'object',
    properties: {
      doc: { description: 'A PortableDoc: an object with a blocks array, or a blocks array. Any JSON is taken; one that does not validate gets its validate rows.' },
      skip: { type: 'array', items: { type: 'string', enum: CHECKS }, description: 'checks to leave out, as portable-doc check --skip' },
      ignore: { type: 'array', items: { type: 'string', enum: RULES }, description: 'lint rules to leave out, as the lint tool' },
      only: { type: 'array', items: { type: 'string', enum: RULES }, description: 'just these lint rules, as the lint tool; not with ignore' },
      max_words: { type: 'integer', minimum: MIN_WORDS, default: MAX_WORDS, description: 'the most words a paragraph may hold, as the lint tool' },
      terms: { type: 'object', additionalProperties: { type: 'string', minLength: 1 }, description: "the team's words, as the lint tool" },
      fix: { type: 'boolean', default: false, description: 'true fixes a copy first, as the lint tool, and gives it with its fix rows' },
    },
    required: ['doc'],
    additionalProperties: false,
  },
};

/** The checks to run, in order; an unknown name, or leaving none, is InvalidParams. */
function checksOf(args) {
  if (!Object.hasOwn(args, 'skip')) return CHECKS;
  const { skip } = args;
  if (!Array.isArray(skip)) throw bad(`skip must be an array of check names: ${CHECKS.join(', ')}`);
  for (const name of skip) if (!CHECKS.includes(name)) throw bad(`unknown check ${JSON.stringify(shown(String(name)).slice(0, 100))} in skip; the checks: ${CHECKS.join(', ')}`);
  const checks = CHECKS.filter((c) => !skip.includes(c));
  if (!checks.length) throw bad('skip leaves no check to run');
  return checks;
}

/** Each #anchor and [[target]] in `doc` that names none of its heading anchors or block ids: [{ rule, path, message }]. */
export function ownLinks(doc) {
  const names = anchorsOf(doc);
  const lower = new Set([...names].map((n) => n.toLowerCase()));
  const title = isMap(doc) && typeof doc.title === 'string' ? doc.title.trim().toLowerCase() : '';
  // A wikilink's part names this doc as links --check matches a page's anchors: case ignored, or by its anchor slug.
  const named = (s) => s !== '' && (lower.has(s.toLowerCase()) || lower.has(slug(s)));
  const wikiOk = (target) => {
    const cut = target.indexOf('#');
    const page = (cut < 0 ? target : target.slice(0, cut)).trim();
    const heading = cut < 0 ? '' : target.slice(cut + 1).trim();
    const thisDoc = page === '' || (title !== '' && page.toLowerCase() === title);
    return heading === '' ? (page !== '' && thisDoc) || named(page) : thisDoc && named(heading);
  };
  const missing = (l) => (l.kind === 'wikilink' ? !wikiOk(l.target) : l.href.startsWith('#') && fragment(l.href) !== '' && !names.has(fragment(l.href)));
  return allLinks(blocksOf(doc))
    .filter(missing)
    .map((l) => ({ rule: 'missing', path: l.path, message: `${shown(l.href)} is not there` }));
}

/** The check tool's reply for `args`: { doc?, fixed?, ok, counts, problems, links?, skipped? }. */
export function checkReply(args) {
  const checks = checksOf(args);
  const lintArg = LINT_ARGS.find((k) => Object.hasOwn(args, k));
  if (!checks.includes('lint') && lintArg) throw bad(`${lintArg} sets lint, so it cannot go with skip lint`);
  options(args); // a wrong lint option is InvalidParams even when the doc does not validate
  const fix = fixing(args);
  const valid = validate(args.doc);
  let [doc, fixed, reason] = [args.doc, [], undefined];
  if (fix && valid.ok) ({ doc, fixed, reason } = lintFix(args));
  const checked = fix ? validate(doc) : valid;
  const run = {
    validate: () => (checked.ok ? [] : checked.errors.map((e) => ({ rule: e.code, path: e.path, message: e.message }))),
    lint: () => lintProblems({ ...args, doc }).map(({ rule, path, message }) => ({ rule, path, message })),
    links: () => ownLinks(doc),
  };
  const problems = [];
  const counts = {};
  const skipped = {};
  for (const check of checks) {
    if (check !== 'validate' && !checked.ok) {
      skipped[check] = INVALID;
      continue;
    }
    const rows = run[check]();
    counts[check] = rows.length;
    for (const p of rows) problems.push({ check, ...p });
  }
  const reply = {
    ...(fix ? { doc, fixed, ...(reason ? { reason } : {}) } : {}),
    ok: checked.ok && problems.length === 0,
    counts,
    problems,
    ...(Object.hasOwn(counts, 'links') ? { links: LINKS_SCOPE } : {}),
  };
  if (Object.keys(skipped).length) reply.skipped = skipped;
  return reply;
}
