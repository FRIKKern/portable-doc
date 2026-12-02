// The playground's Find pane: each block, nested ones too, whose plain text holds some words,
// with a snippet and the JSON pointer of the block, as the MCP find tool lists them (the same find()).
// Its Replace row rewrites words with portable-doc replace's own places() and rewrite.
import { find } from '../../packages/mcp/find.js';
import { patternOf, places, rewrite } from '../../packages/cli/replace-core.js';
import { blocksOf } from './parse.js';
import { MAX_DOC_BYTES, overCap } from './share.js';

/** Replace all stops before it would pass this many replacements. */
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

// `pattern` matching only at its lastIndex, so one match is rewritten with the whole text around it.
const stickyOf = (pattern) => new RegExp(pattern.source, pattern.flags.replace('g', '') + 'y');

// The first match whose rewrite changes its text (so Replace moves on past GitHub when Github is matched
// whatever its case): that place with the match rewritten, or null.
function firstChange(list, pattern, to, regex) {
  const at = stickyOf(pattern);
  for (const p of list) {
    for (const hit of p.text.matchAll(pattern)) {
      at.lastIndex = hit.index;
      const next = rewrite(p.text, at, to, regex);
      if (next !== p.text) return { p, next };
    }
  }
  return null;
}

/**
 * `doc` (a blocks array or { blocks }) with `old` made `to` in the words a reader sees, as portable-doc
 * replace --write changes them: places() finds them, so ids, types, addresses, code and settings are left
 * alone. `all` false changes only the first match that changes. Match case off matches whatever the case;
 * `word` matches whole words; `regex` reads `old` as a regular expression and `to` as its replacement ($1).
 * Gives { doc, count, split, left } on a copy, `split` the matches across text leaves, not changed, `left`
 * the matches past MAX_REPLACEMENTS, not changed; or { error } with nothing changed.
 */
export function replaceIn(doc, old, to, { matchCase = false, word = false, regex = false, all = true } = {}) {
  if (typeof old !== 'string' || old === '') return { error: 'Give the words to replace.' };
  if (old === to) return { error: 'The words and their replacement are the same.' };
  if (regex && word) return { error: 'Whole word cannot go with Regex: write \\b in the pattern.' };
  if (regex) {
    let compiled;
    try {
      compiled = new RegExp(old, 'u');
    } catch (error) {
      return { error: `Not a regular expression: ${error.message}` };
    }
    if (compiled.test('')) return { error: 'The regular expression matches empty text, so it would match everywhere.' };
  }
  if (overCap(JSON.stringify(doc ?? null))) return { error: `The doc is too big to replace in (over ${MAX_DOC_BYTES / 1_000_000} MB).` };
  const copy = structuredClone(doc);
  const blocks = Array.isArray(copy) ? copy : copy?.blocks;
  if (!Array.isArray(blocks)) return { error: 'The doc has no blocks list.' };
  const pattern = patternOf(old, { regex, word, ignoreCase: !matchCase });
  const { out, split } = places(blocks, pattern);
  let count = 0;
  let left = 0;
  if (!all) {
    const first = firstChange(out, pattern, to, regex);
    if (first) first.p.set(first.next), (count = 1);
  } else {
    // A whole text leaf at a time, so the matching stays on one leaf and the count never passes the limit.
    for (const p of out) {
      const n = (p.text.match(pattern) ?? []).length;
      if (left || count + n > MAX_REPLACEMENTS) left += n;
      else p.set(rewrite(p.text, pattern, to, regex)), (count += n);
    }
  }
  if (count && overCap(JSON.stringify(copy, null, 2))) return { error: `The replacements make the doc too big for the editor (over ${MAX_DOC_BYTES / 1_000_000} MB).` };
  return { doc: copy, count, split, left };
}

/** The line under the Replace buttons for `result`, a replaceIn() result. */
export function replaceWords({ error, count, split, left }) {
  if (error) return error;
  const many = (n, one, more) => `${n.toLocaleString('en')} ${n === 1 ? one : more}`;
  const parts = [`Replaced ${many(count, 'match', 'matches')}.`];
  if (left) parts.push(`Stopped at ${MAX_REPLACEMENTS.toLocaleString('en')} replacements: ${many(left, 'match was', 'matches were')} left as ${left === 1 ? 'it was' : 'they were'}.`);
  if (split) parts.push(`${many(split, 'match runs', 'matches run')} across text with different marks, not changed.`);
  return parts.join(' ');
}
