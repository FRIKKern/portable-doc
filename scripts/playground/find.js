// The playground's Find pane: each block, nested ones too, whose plain text holds some words,
// with a snippet and the JSON pointer of the block, as the MCP find tool lists them (the same find()),
// and its Replace row, which rewrites words as portable-doc replace does (the same places() walk).
import { find } from '../../packages/cli/find.js';
import { expand, patternOf, places } from '../../packages/cli/replace-core.js';
import { blocksOf, prettyBytes } from './parse.js';
import { MAX_DOC_BYTES, overCap } from './share.js';

// Replace all stops here, so one click cannot build an endless doc.
export const MAX_REPLACEMENTS = 10_000;

/**
 * The blocks of `doc` (a blocks array or { blocks }) holding `words`: { list: [{ id, type, path, snippet }], more },
 * at most find's MAX_MATCHES, more the count past it. Blank words list nothing. Paths point into the doc
 * as written: /blocks/0, or /0 for a bare array.
 */
export function findIn(doc, words) {
  if (typeof words !== 'string' || words.trim() === '') return { list: [], more: 0 };
  let found;
  try {
    found = find(blocksOf(doc), words);
  } catch {
    return { list: [], more: 0 }; // a block plain text cannot read yet, while the JSON is being typed
  }
  const { matches, more = 0 } = found;
  const root = Array.isArray(doc) ? '' : '/blocks';
  const list = matches.map(({ id, type, path, snippet }) => ({ id, type, path: root + path.slice('/blocks'.length), snippet }));
  return { list, more };
}

/**
 * `doc` with `from` made `to` in its words, as portable-doc replace rewrites them: only text leaves and
 * the text, title, caption, alt and label of blocks, never ids, types, addresses or code. One match
 * found within one text leaf at a time; `one` replaces only the first in doc order, else at most
 * MAX_REPLACEMENTS. { doc, replaced, split, stopped } with a new doc (the one given is left as it is),
 * split the matches across text leaves not changed, stopped when Replace all hit its limit;
 * or { error } and nothing changed.
 */
export function replaceIn(doc, from, to, { matchCase = false, word = false, regex = false, one = false } = {}) {
  if (typeof from !== 'string' || from === '') return { error: 'Give the words to replace.' };
  if (regex && word) return { error: 'Whole word cannot go with Regex: write \\b in the pattern.' };
  if (regex) {
    try {
      if (new RegExp(from, 'u').test('')) return { error: 'This regex matches empty text, so it would replace between every letter.' };
    } catch (error) {
      return { error: `This regex does not compile: ${error.message}` };
    }
  }
  if (overCap(prettyBytes(doc, MAX_DOC_BYTES))) return { error: `The doc is over ${MAX_DOC_BYTES / 1_000_000} MB, the playground's limit.` };
  const copy = structuredClone(doc);
  const pattern = patternOf(from, { regex, word, ignoreCase: !matchCase });
  const { out, split } = places(blocksOf(copy), pattern);
  const most = one ? 1 : MAX_REPLACEMENTS;
  let replaced = 0;
  let found = 0;
  for (const place of out) {
    let text = '';
    let last = 0;
    const before = replaced;
    for (const hit of place.text.matchAll(pattern)) {
      found++;
      if (replaced === most) continue;
      text += place.text.slice(last, hit.index) + (regex ? expand(to, hit, place.text) : to);
      last = hit.index + hit[0].length;
      replaced++;
    }
    if (replaced > before) place.set(text + place.text.slice(last));
    if (one && replaced) break;
  }
  const stopped = !one && found > replaced;
  return { doc: copy, replaced, split, stopped };
}
