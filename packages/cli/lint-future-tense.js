// SPDX-License-Identifier: Apache-2.0
// lint's future-tense rule (portable-doc.json lint.futureTense): "will" before a verb where a doc describes what
// the product does ("the command will print", "you will see"), which reads clearer in the present, and lint --fix
// writing the present for the simple cases. English only; code, maths, headings and quotes are left alone, and so
// is a sentence about a real future event (a date, a version, "next release", "in the future", "later"). No file
// or process access.

import { isHeading } from './block-walk.js';
import { spots } from './lint-terms.js';

// A sentence about a real future event: a year or date, a version number, the next release, the future, later.
const REAL_FUTURE = /\b(?:(?:19|20)\d\d|\d{1,2}[./-]\d{1,2}|version \d|v\d|next (?:release|version|update|year|month|week)|in the future|later|tomorrow)\b/i;
// A sentence: up to . ! or ? before a space or the end, so "3.5" stays whole.
const SENTENCE = /(?:[^.!?]|[.!?](?=\S))+[.!?]*/g;
// Each quote's closer by its opener: straight, curly double, curly single and guillemets.
const CLOSERS = new Map([['"', '"'], ['\u201c', '\u201d'], ['\u2018', '\u2019'], ['\u00ab', '\u00bb']]);

// Each quote in `s` as [start, end], left to right, as /"[^"]*"|“[^”]*”|‘[^’]*’|«[^»]*»/g finds them. That regex tries an
// opener with no closer after it again from every later opener, so a long run of “ took time growing with its square;
// here each closer's next place is looked up once and kept until the walk passes it.
function quotesOf(s) {
  const out = [];
  const next = new Map();
  for (let i = 0; i < s.length; i++) {
    const closer = CLOSERS.get(s[i]);
    if (closer === undefined) continue;
    let end = next.get(closer);
    if (end === undefined || (end !== -1 && end <= i)) next.set(closer, (end = s.indexOf(closer, i + 1)));
    if (end === -1) continue;
    out.push([i, end + 1]);
    i = end;
  }
  return out;
}
const WILL = /\bwill(\s+)([a-z]+)(?:\s+([a-z]+))?/g;
// Words after "will" that are not the verb it starts ("will also", "the will to"): no problem then.
const NOT_VERBS = new Set(['not', 'also', 'always', 'never', 'then', 'now', 'still', 'only', 'just', 'soon', 'often', 'to', 'the', 'a', 'an', 'of', 'and', 'or', 'but', 'in', 'on', 'at', 'for', 'with', 'by', 'from', 'as', 'i', 'you', 'we', 'they', 'it', 'he', 'she', 'this', 'that', 'there', 'your', 'its', 'their', 'our', 'his', 'her', 'my', 'all', 'both', 'each']);
// Words before "will" that make it a noun ("free will", "at will").
const NOUN_BEFORE = new Set(['the', 'a', 'an', 'at', 'of', 'free', 'good', 'ill', 'own', 'your', 'my', 'his', 'her', 'their', 'our', 'its', 'whose']);
// A singular noun subject is one after one of these ("the command will print").
const DETERMINERS = new Set(['the', 'a', 'an', 'this', 'that', 'each', 'every', 'your', 'its', 'our', 'their', 'my', 'his', 'her']);
const BASE_SUBJECTS = new Set(['you', 'we', 'they']);
const SINGULAR_PRONOUNS = new Set(['it', 'he', 'she', 'this', 'everything', 'nothing', 'something']);
const IRREGULAR = { have: 'has', do: 'does', go: 'goes', be: 'is' };
const PARTICIPLES = new Set(['made', 'built', 'shown', 'done', 'sent', 'set', 'run', 'kept', 'put', 'found', 'seen', 'given', 'written', 'taken', 'left', 'read', 'held', 'told', 'cut', 'shut', 'lost', 'paid', 'brought', 'bought', 'caught', 'spent', 'meant', 'known', 'drawn', 'chosen', 'hidden', 'split', 'sold', 'won']);

const third = (verb) => IRREGULAR[verb] ?? (/(?:s|x|z|ch|sh|o)$/.test(verb) ? `${verb}es` : /[^aeiou]y$/.test(verb) ? `${verb.slice(0, -1)}ies` : `${verb}s`);
const langOf = (lang) => (typeof lang === 'string' ? lang.toLowerCase().split(/[-_]/)[0] : '');
// Headings and quote blocks are left whole.
const leave = (v) => isHeading(v) || v.type === 'quote' || v.type === 'blockquote';

// The present tense for "will <verb>" after `prev` (the word before "will") and `prev2` (the one before that), or null when it is not clear.
function present(verb, prev, prev2) {
  if (BASE_SUBJECTS.has(prev)) return verb === 'be' ? 'are' : verb;
  const noun = prev2 !== undefined && DETERMINERS.has(prev2) && !NOT_VERBS.has(prev) && (!prev.endsWith('s') || /(?:ss|us|is)$/.test(prev));
  return SINGULAR_PRONOUNS.has(prev) || noun ? third(verb) : null;
}

// Each "will" before a verb in `text`: { at, length, phrase, to }, `length` that of "will <verb>" and `to` its present tense (null: reported only).
function hitsOf(text) {
  const out = [];
  for (const { 0: sentence, index: start } of text.matchAll(SENTENCE)) {
    if (!sentence.includes('will') || REAL_FUTURE.test(sentence) || sentence.trimEnd().endsWith('?')) continue;
    const quoted = quotesOf(sentence);
    let q = 0;
    for (const { 0: hit, 1: gap, 2: verb, 3: next, index } of sentence.matchAll(WILL)) {
      // Hits and quotes both run left to right, so one pass over the quotes serves every hit.
      while (q < quoted.length && quoted[q][1] <= index) q++;
      if ((q < quoted.length && index > quoted[q][0]) || NOT_VERBS.has(verb) || verb.endsWith('ly')) continue;
      // The two words before "will", from a short stretch before it (a word cut at its start dropped), so a long sentence stays linear.
      const from = Math.max(0, index - 120);
      const stretch = sentence.slice(from, index);
      const words = /(?:([A-Za-z]+)\s+)?([A-Za-z]+)\s+$/.exec(from > 0 ? stretch.replace(/^[A-Za-z]+/, '') : stretch);
      const prev = words?.[2]?.toLowerCase();
      const prev2 = words?.[1]?.toLowerCase();
      if (NOUN_BEFORE.has(prev)) continue;
      const passive = verb === 'be' && next !== undefined && (PARTICIPLES.has(next) || /(?:ed|en)$/.test(next));
      const to = passive || prev === undefined ? null : present(verb, prev, prev2);
      out.push({ at: start + index, length: 4 + gap.length + verb.length, phrase: passive ? hit : `will ${verb}`, to });
    }
  }
  return out;
}

// Calls visit(path, hits, text) for each string of English text outside code, maths, headings and quotes, when `on`,
// with its hits in order; a string is set to what visit returns.
function eachString(blocks, { on, lang } = {}, visit) {
  if (on !== true || (langOf(lang) !== '' && langOf(lang) !== 'en')) return;
  for (const { path, holder, key } of spots(blocks, leave)) {
    const hits = hitsOf(holder[key]);
    if (!hits.length) continue;
    const text = visit(path, hits, holder[key]);
    if (typeof text === 'string' && text !== holder[key]) holder[key] = text;
  }
}

/** future-tense's problems under `blocks`, one per "will" before a verb; `options` { on, lang }: lint.futureTense (off unless true) and the doc's meta.lang (English or unset only). */
export function futureTenseProblems(blocks, options, show = String) {
  const out = [];
  eachString(blocks, options, (path, hits) => {
    for (const { phrase, to } of hits) {
      const message = to === null ? `"${phrase}" is the future tense; write what happens in the present, unless it is a real future event` : `"${phrase}" is the future tense; write "${to}"`;
      out.push({ rule: 'future-tense', path, message: show(message) });
    }
  });
  return out;
}

/** lint --fix for future-tense, on `blocks` in place: "will <verb>" after you, we or they to the verb, after a singular subject to its -s form; the rest is left. Returns [{ rule, path, message: 'from -> to' }]. */
export function fixFutureTense(blocks, options) {
  const fixes = [];
  eachString(blocks, options, (path, hits, text) => {
    const fixable = hits.filter((h) => h.to !== null);
    for (const { phrase, to } of fixable) fixes.push({ rule: 'future-tense', path, message: `"${phrase}" -> "${to}"` });
    // In one walk left to right (the hits are in order and apart), not the whole string cut again for each hit.
    let out = '';
    let from = 0;
    for (const { at, length, to } of fixable) {
      out += text.slice(from, at) + to;
      from = at + length;
    }
    return out + text.slice(from);
  });
  return fixes;
}
