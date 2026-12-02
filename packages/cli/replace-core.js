// SPDX-License-Identifier: Apache-2.0
// The words `replace` rewrites and how, with no file or process access, so the docs-site
// playground bundles the same walk for the browser as the command and the MCP tool use it.

import { MAX_VALUE_DEPTH, blockSchema } from '@portable-doc/validate';
import { eachBlock } from './block-walk.js';

const ALIASES = blockSchema.definitions?.aliases ?? {};
// A word character in any script, for --word: Café and naïve are words.
const WORD = '[\\p{L}\\p{N}_]';

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
// The string fields of a block (or of a node in it) that a reader sees as words.
const FIELDS = ['text', 'title', 'caption', 'alt', 'label'];
// One JSON Pointer step: ~ and / escaped, as eachBlock writes block paths.
const step = (key) => String(key).replace(/~/g, '~0').replace(/\//g, '~1');
const isLeaf = (n) => isMap(n) && n.type === 'text';
// A text leaf's words: value, else its old name text.
const leafText = (n) => (typeof n.value === 'string' ? n.value : typeof n.text === 'string' ? n.text : null);

/**
 * Each place under `blocks` whose words hold `pattern` (a global RegExp): { path, text, set },
 * path the block's, set the writer that puts new words back. `split` counts the matches that
 * only appear when neighbouring text leaves are read together, which are not changed.
 * With `type`, a block whose type (an alias read as its type) differs is skipped; its nested blocks are still visited.
 */
export function places(blocks, pattern, type) {
  const typeOf = (t) => (typeof t === 'string' && Object.hasOwn(ALIASES, t) ? ALIASES[t]['x-alias-of'] ?? t : t);
  const wanted = type === undefined ? undefined : typeOf(type);
  const paths = new Set();
  eachBlock(blocks, (_, path) => paths.add(path));
  const out = [];
  let split = 0;
  const count = (s) => (s.match(pattern) ?? []).length;
  eachBlock(blocks, (block, path) => {
    if (wanted !== undefined && typeOf(block?.type) !== wanted) return;
    // A nested block is skipped here: eachBlock visits it with its own path.
    const walk = (v, at, depth) => {
      if (depth >= MAX_VALUE_DEPTH) return;
      if (Array.isArray(v)) {
        let joined = '';
        let apart = 0;
        const close = () => {
          split += Math.max(0, count(joined) - apart);
          joined = '';
          apart = 0;
        };
        v.forEach((x, i) => {
          const text = isLeaf(x) && !paths.has(`${at}/${i}`) ? leafText(x) : null;
          if (text === null) close();
          else (joined += text), (apart += count(text));
          if (!paths.has(`${at}/${i}`)) walk(x, `${at}/${i}`, depth + 1);
        });
        close();
        return;
      }
      if (!isMap(v)) return;
      const keys = isLeaf(v) && typeof v.value === 'string' ? ['value', ...FIELDS] : FIELDS;
      for (const k of keys) if (typeof v[k] === 'string' && count(v[k])) out.push({ path, text: v[k], set: (s) => void (v[k] = s) });
      for (const [k, x] of Object.entries(v)) if (k !== 'marks' && typeof x === 'object' && !paths.has(`${at}/${step(k)}`)) walk(x, `${at}/${step(k)}`, depth + 1);
    };
    walk(block, path, 0);
  });
  return { out, split };
}

const isDigit = (c) => c !== undefined && c >= '0' && c <= '9';

/**
 * `to` with its $ patterns filled in for `hit`, a match in `text`, as String.prototype.replace fills them:
 * $$, $&, $`, $', $1 to $99 and $<name>. Built from the hit alone, so filling in every match of a long
 * text costs the length of the replacements, not the text once per match.
 */
export function expand(to, hit, text) {
  const groups = hit.length - 1;
  let out = '';
  for (let i = 0; i < to.length; i++) {
    const next = to[i + 1];
    if (to[i] !== '$' || next === undefined) out += to[i];
    else if (next === '$') (out += '$'), i++;
    else if (next === '&') (out += hit[0]), i++;
    else if (next === '`') (out += text.slice(0, hit.index)), i++;
    else if (next === "'") (out += text.slice(hit.index + hit[0].length)), i++;
    else if (isDigit(next)) {
      const two = isDigit(to[i + 2]) ? Number(next + to[i + 2]) : 0;
      const one = Number(next);
      if (two >= 1 && two <= groups) (out += hit[two] ?? ''), (i += 2);
      else if (one >= 1 && one <= groups) (out += hit[one] ?? ''), i++;
      else out += '$';
    } else if (next === '<' && hit.groups !== undefined && to.indexOf('>', i + 2) !== -1) {
      const close = to.indexOf('>', i + 2);
      out += hit.groups[to.slice(i + 2, close)] ?? '';
      i = close;
    } else out += '$';
  }
  return out;
}

/** The global pattern for `from`: a regular expression when `regex`, else the words, as a whole word when `word`. */
export function patternOf(from, { regex = false, word = false, ignoreCase = false } = {}) {
  const literal = from.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const source = regex ? from : word ? `(?<!${WORD})${literal}(?!${WORD})` : literal;
  return new RegExp(source, ignoreCase ? 'giu' : 'gu');
}

/** `text` with each match of `pattern` made `to`: its $ groups filled in when `regex`, else `to` as written. */
export const rewrite = (text, pattern, to, regex) => (regex ? text.replace(pattern, to) : text.replace(pattern, () => to));
