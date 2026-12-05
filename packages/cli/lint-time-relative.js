// SPDX-License-Identifier: Apache-2.0
// lint's time-relative rule (portable-doc.json lint.timeRelative): words that go stale as time passes ("currently",
// "recently", "new", "soon", "next month"), so a doc says a date or a version instead. Off until lint.timeRelative is
// true; lint.timeRelativeAdd and lint.timeRelativeRemove change the English list, and a doc whose meta.lang is not
// English gets only the add list. Code, maths, headings, quotes and link words are left alone, and so is a sentence
// holding an ISO date or a version number, as it is anchored already. Not fixed by lint --fix: the date is the
// writer's to give. No file or process access, as lint-core.js has none.

import { isHeading } from './block-walk.js';
import { spots } from './lint-terms.js';

/** The English words and phrases time-relative names. */
export const TIME_RELATIVE = ['currently', 'recently', 'new', 'newly', 'soon', 'upcoming', 'latest', 'at the moment', 'these days', 'next week', 'next month', 'next year', 'this year', 'last year', 'today', 'nowadays'];

// An ISO date (2026-12-04, 2026-12) or a version number (v2, 2.3, 2.3.1, version 4): the sentence is anchored.
const ANCHOR = /\b\d{4}-\d{2}(?:-\d{2})?\b|\bv\d+\b|\b\d+\.\d+(?:\.\d+)*\b|\bversion\s+\d/i;
// A sentence: up to . ! or ? before a space or the end, so "2.3" stays whole; a line break between fields ends one too.
const SENTENCE = /(?:[^.!?\n]|[.!?](?=\S))+[.!?]*/g;
const QUOTED = /"[^"]*"|\u201c[^\u201d]*\u201d|\u2018[^\u2019]*\u2019|\u00ab[^\u00bb]*\u00bb/g;
// Between two text runs: no word and no sentence end, so a word split by a mark is not read as two.
const JOIN = String.fromCharCode(0);
const QUOTE_BLOCKS = new Set(['quote', 'blockquote', 'pullquote']);
const isLink = (n) => n.type === 'link' || (Array.isArray(n.marks) && n.marks.some((m) => m === 'link' || m?.type === 'link'));
const langOf = (lang) => (typeof lang === 'string' ? lang.toLowerCase().split(/[-_]/)[0] : '');
const phrase = (p) => p.trim().toLowerCase().replace(/\s+/g, ' ');
const listOf = (v) => (Array.isArray(v) ? v.filter((p) => typeof p === 'string' && p.trim() !== '').map(phrase) : []);
const escape = (s) => s.replace(/[\\^$.*+?()[\]{}|/]/g, '\\$&');

// The phrases to name for `lang`, as one global RegExp, longest first; null when there are none.
function patternOf({ add, remove, lang }) {
  const removed = new Set(listOf(remove));
  const base = langOf(lang) === '' || langOf(lang) === 'en' ? TIME_RELATIVE : [];
  const words = [...new Set([...base, ...listOf(add)])].filter((p) => !removed.has(p)).sort((a, b) => b.length - a.length);
  if (!words.length) return null;
  return new RegExp(`(?<![\\p{L}\\p{N}_-])(?:${words.map((w) => w.split(' ').map(escape).join('[^\\S\\n]+')).join('|')})(?![\\p{L}\\p{N}_-])`, 'giu');
}

// Each block's words outside code, headings and quotes, as one text per block path: { text, links }, links the
// [from, to) stretches that are a link's words (read for anchors, never named).
function textsOf(blocks) {
  const leave = (v) => isHeading(v) || QUOTE_BLOCKS.has(v.type);
  const outside = new Set(spots(blocks, (v) => leave(v) || isLink(v)).map((s) => s.holder));
  const byPath = new Map();
  for (const { path, holder, key } of spots(blocks, leave)) {
    const t = byPath.get(path) ?? { text: '', links: [] };
    if (t.text !== '') t.text += key === 'value' ? JOIN : '\n';
    if (!outside.has(holder)) t.links.push([t.text.length, t.text.length + holder[key].length]);
    t.text += holder[key];
    byPath.set(path, t);
  }
  return byPath;
}

/**
 * time-relative's problems under `blocks`, one per stale word; `options` { on, add, remove, lang }: lint.timeRelative
 * (off unless true), lint.timeRelativeAdd and lint.timeRelativeRemove, and the doc's meta.lang (not English: the add list only).
 */
export function timeRelativeProblems(blocks, options = {}, show = String) {
  if (options.on !== true) return [];
  const pattern = patternOf(options);
  if (!pattern) return [];
  const out = [];
  for (const [path, { text, links }] of textsOf(blocks)) {
    for (const { 0: sentence, index: start } of text.matchAll(SENTENCE)) {
      if (ANCHOR.test(sentence)) continue;
      const quoted = [...sentence.matchAll(QUOTED)].map((q) => [q.index, q.index + q[0].length]);
      for (const { 0: hit, index } of sentence.matchAll(pattern)) {
        const at = start + index;
        if (quoted.some(([a, b]) => index >= a && index < b) || links.some(([a, b]) => at < b && at + hit.length > a)) continue;
        // A capital mid-sentence is a name ("New York", "the Latest News page"), not a claim about time.
        if (/^\p{Lu}/u.test(hit) && /[\p{L}\p{N}]/u.test(sentence.slice(0, index))) continue;
        const words = hit.replace(/\s+/g, ' ');
        out.push({ rule: 'time-relative', path, message: `"${show(words)}" goes stale as time passes; say the date or version instead, such as "as of December 2026" or "since version 2.3"` });
      }
    }
  }
  return out;
}
