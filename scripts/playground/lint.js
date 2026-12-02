// The playground's Lint tab: what a valid doc does that readers suffer from, nested blocks too,
// each with its fix and the JSON pointer of its block, as `portable-doc lint` lists them (the
// same lint(), from the CLI's browser-safe part). Its Fix button repairs what `lint --fix` does,
// with the same fixDoc.
import { validate } from '@portable-doc/validate';
import { lossyAt } from '../../packages/cli/json.js';
import { lint } from '../../packages/cli/lint-core.js';
import { FIXABLE, fixDoc } from '../../packages/cli/lint-fix-core.js';
import { laidOutAs } from './editing.js';
import { blocksOf, parseJson } from './parse.js';

/** How many problems the tab lists; past it, like the Blocks tab, it only counts the rest. */
export const MAX_PROBLEMS = 1000;

// A path from lint or fixDoc (/blocks/0/...) as it points into `doc` as written: /0 for a bare array.
const pathIn = (doc, path) => (Array.isArray(doc) ? '' : '/blocks') + path.slice('/blocks'.length);

/**
 * The problems in `doc` (a blocks array or { blocks }): { list: [{ rule, path, message }], more },
 * list capped at `cap`, more the count past it. Paths point into the doc as written: /blocks/0,
 * or /0 for a bare array.
 */
export function lintOf(doc, cap = MAX_PROBLEMS) {
  const all = lint(blocksOf(doc));
  const list = all.slice(0, cap).map((p) => ({ ...p, path: pathIn(doc, p.path) }));
  return { list, more: all.length - list.length };
}

/** Does the Fix button have work: a problem in `list` whose rule lint --fix repairs, and not one of `skip`. */
export const canFix = (list, skip = new Set()) => list.some((p) => FIXABLE.includes(p.rule) && !skip.has(p.rule));

// One fix as a row: its rule, its block's path, and what it was and became.
function rowOf(doc, fix) {
  const [before, after] = fix.rule === 'empty-paragraph' ? ['empty paragraph', 'removed'] : fix.message.split(' -> ');
  return { rule: fix.rule, path: pathIn(doc, fix.path), before, after: after ?? '' };
}

/**
 * The Fix button: the editor's `text` with what lint --fix repairs repaired by fixDoc, laid out as
 * it was. `skip` holds rules left out, `terms` the team's words. { text, doc, rows, left }: `rows`
 * each fix { rule, path, before, after }, `left` lintOf the fixed doc. { error } when there is
 * nothing to fix, or the text does not parse, would change on a rewrite, or would not validate fixed.
 */
export function fixOf(text, { skip = new Set(), terms } = {}) {
  const parsed = parseJson(text);
  if (!parsed.ok) return { error: 'the JSON does not parse' };
  const doc = parsed.value;
  if (!Array.isArray(doc) && !Array.isArray(doc?.blocks)) return { error: 'the doc has no blocks list' };
  const lossy = lossyAt(text.replace(/^\uFEFF/, ''));
  if (lossy) return { error: `a rewrite would change a value at line ${lossy.line}, column ${lossy.column}: ${lossy.message}` };
  const { fixes } = fixDoc(blocksOf(doc), skip, terms);
  if (!fixes.length) return { error: 'lint --fix finds nothing to fix' };
  const checked = validate(doc);
  if (!checked.ok) {
    const [first] = checked.errors;
    return { error: `the fixed doc would not validate (${first.code} at ${first.path || '(root)'}: ${first.message})` };
  }
  return { text: laidOutAs(text, doc), doc, rows: fixes.map((fix) => rowOf(doc, fix)), left: lintOf(doc) };
}
