// The playground's Find pane: each block, nested ones too, whose plain text holds some words,
// with a snippet and the JSON pointer of the block, as the MCP find tool lists them (the same find()).
// Its Replace row rewrites words as portable-doc replace does (the same places() and rewrite()).
import { expand, patternOf, places, rewrite } from '../../packages/cli/replace-core.js';
import { find } from '../../packages/mcp/find.js';
import { blocksOf } from './parse.js';
import { MAX_DOC_BYTES } from './share.js';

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

// Replace all stops here, so one click cannot build an unbounded doc.
export const MAX_REPLACEMENTS = 10_000;

/**
 * `doc` with `from` made `to` in the words a reader sees, as `portable-doc replace --write` rewrites a
 * file: the same places() walk, one text leaf at a time, so ids, types, addresses, code and settings
 * are never touched. `matchCase`, `word` and `regex` are the Replace row's toggles; without `all` only
 * the first match changes. Gives { doc, replaced, split, stopped } on a copy (stopped: Replace all
 * reached MAX_REPLACEMENTS and left the rest), or { error } with the doc left as it is.
 */
export function replaceIn(doc, from, to, { matchCase = true, word = false, regex = false, all = false } = {}) {
  if (typeof from !== 'string' || from === '') return { error: 'give the words to replace' };
  if (typeof to !== 'string') return { error: 'give the words to put in' };
  if (regex && word) return { error: 'Whole word cannot go with Regex: write \\b in the pattern' };
  let pattern;
  try {
    pattern = patternOf(from, { regex, word, ignoreCase: !matchCase });
  } catch (error) {
    return { error: `not a regular expression: ${error.message}` };
  }
  if (regex && new RegExp(pattern.source, pattern.flags.replace('g', '')).test('')) return { error: 'this pattern matches empty text, so it would match everywhere' };
  // The work limit: no doc past the playground's cap is matched, and none is made.
  const bytes = (value) => new TextEncoder().encode(JSON.stringify(value)).length;
  if (bytes(doc) > MAX_DOC_BYTES) return { error: `the doc is over the playground's ${MAX_DOC_BYTES} bytes` };
  const copy = structuredClone(doc);
  const blocks = Array.isArray(copy) ? copy : Array.isArray(copy?.blocks) ? copy.blocks : [];
  let seen;
  try {
    seen = places(blocks, pattern);
  } catch {
    return { error: 'the doc cannot be read yet' };
  }
  const limit = all ? MAX_REPLACEMENTS : 1;
  let replaced = 0;
  for (const p of seen.out) {
    if (replaced === limit) break;
    const count = (p.text.match(pattern) ?? []).length;
    if (replaced + count <= limit) p.set(rewrite(p.text, pattern, to, regex));
    else p.set(rewriteFirst(p.text, pattern, to, regex, limit - replaced));
    replaced += Math.min(count, limit - replaced);
  }
  const stopped = all && replaced === limit && seen.out.reduce((n, p) => n + (p.text.match(pattern) ?? []).length, 0) > limit;
  if (replaced && bytes(copy) > MAX_DOC_BYTES) return { error: `the doc would be over the playground's ${MAX_DOC_BYTES} bytes` };
  return { doc: copy, replaced, split: seen.split, stopped };
}

// `text` with only its first `n` matches of `pattern` made `to`, filled in as rewrite fills them.
function rewriteFirst(text, pattern, to, regex, n) {
  let out = '';
  let last = 0;
  for (const hit of text.matchAll(pattern)) {
    if (n-- === 0) break;
    out += text.slice(last, hit.index) + (regex ? expand(to, hit, text) : to);
    last = hit.index + hit[0].length;
  }
  return out + text.slice(last);
}
