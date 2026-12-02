// SPDX-License-Identifier: Apache-2.0
// Spellings of one word that disagree across docs (email and e-mail, GitHub and Github, login and
// log in), grouped with their counts and first places. The MCP terms tool gives them; a CLI
// `terms --suggest` can share this module. No file or process access, as lint-terms.js has none.

import { spots } from './lint-terms.js';

// A web or mail address: never words.
const ADDRESS = String.raw`(?:[a-z][a-z0-9+.-]*:\/\/|www\.)[^\s<>"]+|[\p{L}\p{N}._%+-]+@[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)+`;
const WORD = String.raw`[\p{L}\p{M}\p{N}]+(?:['’-][\p{L}\p{M}\p{N}]+)*`;
const TOKEN = new RegExp(`(${ADDRESS})|${WORD}`, 'giu');
const LETTER = /\p{L}/u;
// What ends a sentence, in the gap before a word: the word after it starts one.
const SENTENCE_END = /[.!?…:\n]/u;
// Words that mean something else written as two (any one, may be): never grouped with the spaced form.
const SPACED_DIFFERS = new Set(['anyone', 'anyway', 'everyday', 'everyone', 'into', 'maybe', 'onto', 'sometime', 'someone']);

/** A spelling's key: Unicode case folded, one apostrophe, hyphens and spaces left out. */
export const variantKey = (w) => w.normalize('NFC').replace(/’/g, "'").toUpperCase().toLowerCase().replace(/[-\s]/g, '');
const lowerRest = (w) => w.slice(1) === w.slice(1).toLowerCase();
const upperFirst = (w) => w.charAt(0).toUpperCase() + w.slice(1);

/** The text of each block under `blocks`, in order: [{ path, text }]; text leaves of one block joined, other fields apart. */
function blockTexts(blocks) {
  const out = [];
  for (const { path, holder, key } of spots(blocks)) {
    const last = out.at(-1);
    if (last?.path === path) last.text += key === 'value' && last.key === 'value' ? holder[key] : `\n${holder[key]}`;
    else out.push({ path, text: holder[key] });
    out.at(-1).key = key;
  }
  return out;
}

/** The words of `text` outside addresses, one letter or more: [{ word, gap, start }], gap the text since the word before (null after an address or at the start), start whether a sentence starts there. */
function tokens(text) {
  const out = [];
  let end = 0;
  let kept = false; // the last match was a word kept in out, so the gap to this one is plain text
  for (const m of text.matchAll(TOKEN)) {
    const gap = text.slice(end, m.index);
    const start = end === 0 || SENTENCE_END.test(gap);
    const after = kept;
    end = m.index + m[0].length;
    kept = m[1] === undefined && m[0].length > 1 && LETTER.test(m[0]);
    if (kept) out.push({ word: m[0].normalize('NFC'), gap: after ? gap : null, start });
  }
  return out;
}

/**
 * The spelling groups of `docs` ([{ name, blocks }]): [{ winner, count, spellings: [{ spelling, count, first: { name, path } }] }],
 * each with two spellings or more and `min` uses or more in all, most used first, then by winner; spellings most used first.
 * A spelling differs from another only by case, hyphens, or one space (log in, login); a capital that only starts a
 * sentence counts for the spelling it capitalises. Code, maths and addresses are left out.
 */
export function termGroups(docs, min = 2) {
  const read = [];
  const single = new Set();
  for (const { name, blocks } of docs) {
    for (const { path, text } of blockTexts(blocks)) {
      const list = tokens(text);
      for (const t of list) single.add(variantKey(t.word));
      read.push({ name, path, list });
    }
  }
  const keys = new Map(); // key -> Map(spelling -> { count, at, first, opener })
  let order = 0;
  const add = (spelling, opener, name, path) => {
    const key = variantKey(spelling);
    const group = keys.get(key) ?? new Map();
    keys.set(key, group);
    const id = opener ? `\u0000${spelling}` : spelling;
    const row = group.get(id) ?? { spelling, count: 0, at: order, first: { name, path }, opener };
    group.set(id, row);
    row.count++;
    order++;
  };
  for (const { name, path, list } of read) {
    for (let i = 0; i < list.length; i++) {
      const t = list[i];
      const next = list[i + 1];
      if (next && next.gap === ' ' && !t.word.includes('-') && !next.word.includes('-')) {
        const joined = variantKey(t.word + next.word);
        if (single.has(joined) && !SPACED_DIFFERS.has(joined)) {
          const spaced = `${t.word} ${next.word}`;
          add(spaced, t.start && lowerRest(spaced), name, path);
          i++;
          continue;
        }
      }
      add(t.word, t.start && lowerRest(t.word), name, path);
    }
  }
  const groups = [];
  for (const group of keys.values()) {
    const plain = [...group.values()].filter((r) => !r.opener);
    const merged = new Map(plain.map((r) => [r.spelling, { ...r }]));
    for (const r of group.values()) {
      if (!r.opener) continue;
      // A sentence-start capital counts for the most used spelling it capitalises, else stands as written.
      const like = plain.filter((p) => upperFirst(p.spelling) === r.spelling).sort((a, b) => b.count - a.count || a.at - b.at)[0];
      const into = merged.get(like?.spelling ?? r.spelling);
      if (!into) merged.set(r.spelling, { ...r });
      else {
        into.count += r.count;
        if (r.at < into.at) Object.assign(into, { at: r.at, first: r.first });
      }
    }
    if (merged.size < 2) continue;
    const spellings = [...merged.values()].sort((a, b) => b.count - a.count || a.at - b.at);
    const count = spellings.reduce((n, s) => n + s.count, 0);
    if (count < min) continue;
    groups.push({ winner: spellings[0].spelling, count, spellings: spellings.map(({ spelling, count: n, first }) => ({ spelling, count: n, first })) });
  }
  return groups.sort((a, b) => b.count - a.count || (a.winner < b.winner ? -1 : a.winner > b.winner ? 1 : 0));
}
