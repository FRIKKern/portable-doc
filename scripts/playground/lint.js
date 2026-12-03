// The playground's Lint tab: what a valid doc does that readers suffer from, nested blocks too,
// each with its fix and the JSON pointer of its block, as `portable-doc lint` lists them (the
// same lint(), from the CLI's browser-safe part); its Fix button repairs what `lint --fix` does.
import { validate } from '@portable-doc/validate';
import { lint } from '../../packages/cli/lint-core.js';
import { fixDoc } from '../../packages/cli/lint-fix-core.js';
import { blocksOf } from './parse.js';

/** How many problems the tab lists; past it, like the Blocks tab, it only counts the rest. */
export const MAX_PROBLEMS = 1000;

/**
 * The problems in `doc` (a blocks array or { blocks }): { list: [{ rule, path, message }], more },
 * list capped at `cap`, more the count past it. Paths point into the doc as written: /blocks/0,
 * or /0 for a bare array. `options` are lint's: { maxWords, maxSentenceWords, terms, headingCase } as
 * portable-doc.json sets them, `skip`, the rules its ignore or only leaves out, and with an Open folder
 * `linkedAnchors`, the links of its docs that reach each #name (folder-links.js linkedHere).
 */
export function lintOf(doc, cap = MAX_PROBLEMS, options = {}) {
  const all = lint(blocksOf(doc), String, options).filter((p) => !options.skip?.has(p.rule));
  const root = Array.isArray(doc) ? '' : '/blocks';
  const list = all.slice(0, cap).map((p) => ({ ...p, path: root + p.path.slice('/blocks'.length) }));
  return { list, more: all.length - list.length };
}

const isDoc = (doc) => Array.isArray(doc) || (typeof doc === 'object' && doc !== null && Array.isArray(doc.blocks));

// A fix's message as before and after: 'h2 -> h4', 'e-mail -> email'; an empty paragraph is 'removed'.
function sides(message) {
  if (message === 'removed') return ['empty paragraph', 'removed'];
  const at = message.indexOf(' -> ');
  return at === -1 ? [message, ''] : [message.slice(0, at), message.slice(at + 4)];
}

/**
 * The Fix button's repair: `portable-doc lint --fix` (fixDoc) on a copy of `doc`, leaving out the
 * rules in `skip`, with the team's `terms`, `headingCase` and the folder's `linkedAnchors` when given, and with `footnotes` each
 * footnote no marker uses removed and the rest renumbered, as --fix-footnotes does. { doc, fixes: [{ rule, path, before, after }] },
 * paths as lintOf gives them; doc is the fixed copy, or `doc` itself when nothing is fixed. A fixed doc
 * that would not validate is not given: { doc, fixes: [], error } says why.
 */
export function lintFixOf(doc, { skip = new Set(), terms, headingCase, footnotes = false, linkedAnchors } = {}) {
  if (!isDoc(doc)) return { doc, fixes: [] };
  const copy = structuredClone(doc);
  const { fixes } = fixDoc(Array.isArray(copy) ? copy : copy.blocks, skip, terms, headingCase, footnotes, linkedAnchors);
  if (!fixes.length) return { doc, fixes: [] };
  const checked = validate(copy);
  if (!checked.ok) {
    const first = checked.errors[0];
    return { doc, fixes: [], error: `the fixed doc would not validate (${first.path || '/'}: ${first.message}), so it is left as it is` };
  }
  const root = Array.isArray(doc) ? '' : '/blocks';
  return {
    doc: copy,
    fixes: fixes.map((f) => {
      const [before, after] = sides(f.message);
      return { rule: f.rule, path: root + f.path.slice('/blocks'.length), before, after };
    }),
  };
}
