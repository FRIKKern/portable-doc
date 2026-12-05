// The playground's Lint tab: what a valid doc does that readers suffer from, nested blocks too,
// each with its fix and the JSON pointer of its block, as `portable-doc lint` lists them (the
// same lint(), from the CLI's browser-safe part); its Fix button repairs what `lint --fix` does.
import { validate } from '@portable-doc/validate';
import { withSeverity } from '../../packages/cli/config-parse.js';
import { lint } from '../../packages/cli/lint-core.js';
import { fixDoc } from '../../packages/cli/lint-fix-core.js';
import { fixTitleHeading, titleOf } from '../../packages/cli/lint-heading-title.js';
import { fixIdStyle } from '../../packages/cli/lint-id-style.js';
import { fixTags } from '../../packages/cli/lint-tags.js';
import { blocksOf } from './parse.js';

/** How many problems the tab lists; past it, like the Blocks tab, it only counts the rest. */
export const MAX_PROBLEMS = 1000;

/**
 * The problems in `doc` (a blocks array or { blocks }): { list: [{ rule, path, message }], more },
 * list capped at `cap`, more the count past it. Paths point into the doc as written: /blocks/0,
 * or /0 for a bare array; a meta.tags one stays /meta/tags/n. `options` are lint's: { maxWords, maxSentenceWords, terms, headingCase, tags, domains, allowHosts, dateFormat, maxColumns, maxCellWords, maxKB } as
 * portable-doc.json sets them, `skip`, the rules its ignore or only leaves out, `severity`, its lint.severity, given to the rules it names as lint does, and with an Open folder
 * `linkedAnchors`, the links of its docs that reach each #name (folder-links.js linkedHere).
 */
export function lintOf(doc, cap = MAX_PROBLEMS, options = {}) {
  const all = lint(blocksOf(doc), String, { ...options, meta: Array.isArray(doc) ? undefined : doc?.meta, title: titleOf(doc) }).filter((p) => !options.skip?.has(p.rule));
  const list = withSeverity(all.slice(0, cap), options.severity).map((p) => ({ ...p, path: inDoc(doc, p.path) }));
  return { list, more: all.length - list.length };
}

// A lint path (/blocks/...) as it points into `doc`: /0 for a bare array; a path outside the blocks (/meta/tags) as it is.
export const inDoc = (doc, path) => (path.startsWith('/blocks') ? (Array.isArray(doc) ? '' : '/blocks') + path.slice('/blocks'.length) : path);

const isDoc = (doc) => Array.isArray(doc) || (typeof doc === 'object' && doc !== null && Array.isArray(doc.blocks));

// A fix's message as before and after: 'h2 -> h4', 'e-mail -> email'; an empty paragraph is 'removed'.
function sides(message) {
  if (message === 'removed') return ['empty paragraph', 'removed'];
  const at = message.indexOf(' -> ');
  return at === -1 ? [message, ''] : [message.slice(0, at), message.slice(at + 4)];
}

/**
 * The Fix button's repair: `portable-doc lint --fix` (fixDoc) on a copy of `doc`, leaving out the
 * rules in `skip`, with the team's `terms`, `headingCase`, allowed `tags`, `dateFormat` (a long form's month in the doc's meta.lang), `quotes` and `dash` (typography), `futureTense` (future-tense), `latinAbbreviations` and `latinKeep` (latin-abbreviations), `idStyle` (each id renamed, its #links with it), `listSequence` (a bullet list read as steps made numbered), `headingRepeatsTitle` (a first heading that only repeats the title removed), `contractions` (don't or do not, the team's way), `altRedundant` with `altRedundantAdd` and `altRedundantRemove` (an alt's opening "Image of" taken off) and the folder's `linkedAnchors` when given, and with `footnotes` each
 * footnote no marker uses removed and the rest renumbered, as --fix-footnotes does. { doc, fixes: [{ rule, path, before, after }] },
 * paths as lintOf gives them; doc is the fixed copy, or `doc` itself when nothing is fixed. A fixed doc
 * that would not validate is not given: { doc, fixes: [], error } says why.
 */
export function lintFixOf(doc, { skip = new Set(), terms, headingCase, tags, dateFormat, quotes, dash, futureTense, latinAbbreviations, latinKeep, idStyle, listSequence, headingRepeatsTitle, contractions, altRedundant, altRedundantAdd, altRedundantRemove, footnotes = false, linkedAnchors } = {}) {
  if (!isDoc(doc)) return { doc, fixes: [] };
  const copy = structuredClone(doc);
  // Tags first, as lint --fix renames them: a rename moves no block.
  const fixes = fixTags(copy, tags, skip);
  for (const f of fixIdStyle(Array.isArray(copy) ? copy : copy.blocks, idStyle, skip).fixes) fixes.push(f);
  for (const f of fixDoc(Array.isArray(copy) ? copy : copy.blocks, skip, terms, headingCase, footnotes, linkedAnchors, { format: dateFormat, quotes, dash, futureTense, latinAbbreviations, latinKeep, lang: Array.isArray(copy) ? undefined : copy.meta?.lang, listSequence, contractions, kind: Array.isArray(copy) ? undefined : copy.meta?.kind, altRedundant, altRedundantAdd, altRedundantRemove }).fixes) fixes.push(f);
  // After fixDoc, so its paths are the doc's as given: the heading it removes is the first block.
  for (const f of fixTitleHeading(Array.isArray(copy) ? copy : copy.blocks, { on: headingRepeatsTitle, title: titleOf(copy), linked: linkedAnchors }, skip).fixes) fixes.push(f);
  if (!fixes.length) return { doc, fixes: [] };
  const checked = validate(copy);
  if (!checked.ok) {
    const first = checked.errors[0];
    return { doc, fixes: [], error: `the fixed doc would not validate (${first.path || '/'}: ${first.message}), so it is left as it is` };
  }
  return {
    doc: copy,
    fixes: fixes.map((f) => {
      const [before, after] = sides(f.message);
      return { rule: f.rule, path: inDoc(doc, f.path), before, after };
    }),
  };
}
