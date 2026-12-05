// SPDX-License-Identifier: Apache-2.0
// time-relative: words that go stale ("currently", "recently", "new", "soon", "next month"), which read wrong a few
// months on and nobody notices; a date or version says the same and stays true. Off until lint.timeRelative is
// true; lint.timeRelativeAdd and lint.timeRelativeRemove change the English list, and a doc whose meta.lang is not
// English is held to the add list only. Code, maths, quotes, links' words and headings are left alone, and so is a
// sentence that already holds an ISO date or a version number. Not fixable: the date needs a person. No file or
// process access, as lint-core.js has none.

import { eachBlock, isHeading } from './block-walk.js';
import { spots } from './lint-terms.js';

/** The English words and phrases time-relative names. */
export const TIME_RELATIVE = ['currently', 'recently', 'new', 'newly', 'soon', 'upcoming', 'latest', 'at the moment', 'these days', 'next week', 'next month', 'next year', 'this year', 'last year', 'today', 'nowadays'];

/** The options time-relative reads from lint's options or portable-doc.json's lint section. */
export const timeRelativeOptions = (o) => ({ timeRelative: o?.timeRelative, timeRelativeAdd: o?.timeRelativeAdd, timeRelativeRemove: o?.timeRelativeRemove });

const phrase = (p) => p.trim().toLowerCase().replace(/\s+/g, ' ');
const listOf = (v) => (Array.isArray(v) ? v.filter((p) => typeof p === 'string' && p.trim() !== '').map(phrase) : []);
const langOf = (lang) => (typeof lang === 'string' ? lang.toLowerCase().split(/[-_]/)[0] : '');
const escape = (w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// A sentence: up to . ! or ? before a space or the end, so "v2.1" stays whole; a line break ends one too.
const SENTENCE = /(?:[^.!?\n]|[.!?](?=[^\s]))+[.!?]*/g;
// An anchor: an ISO date (2026-12-04, 2026-12) or a version (v2, v2.1, 2.1.0, version 3, release 4).
const ANCHOR = /(?<![\p{L}\p{N}])(?:\d{4}-\d{2}(?:-\d{2})?|v\d+(?:\.\d+)*|\d+\.\d+\.\d+|(?:version|release) \d+)(?![\p{L}\p{N}])/iu;
const QUOTED = /"[^"]*"|\u201c[^\u201d]*\u201d|\u201e[^\u201c\u201d]*[\u201c\u201d]|\u00ab[^\u00bb]*\u00bb/g;
const QUOTE_BLOCKS = new Set(['quote', 'blockquote', 'pullquote']);
const LINKS = new Set(['link', 'wikilink']);
const markName = (m) => (typeof m === 'string' ? m : m && typeof m === 'object' ? m.type : undefined);
// An inline link, or a text leaf marked as one: its words are the link's, not the doc's prose.
const isLink = (v) => LINKS.has(v.type) || (Array.isArray(v.marks) && v.marks.some((m) => LINKS.has(markName(m))));

// The global RegExp of the phrases `o` asks for in a doc of `lang`; null when there are none.
function patternOf(o, lang) {
  const english = langOf(lang) === '' || langOf(lang) === 'en';
  const removed = new Set(listOf(o.timeRelativeRemove));
  const words = [...new Set([...(english ? TIME_RELATIVE : []), ...listOf(o.timeRelativeAdd)])].filter((p) => !removed.has(p)).sort((a, b) => b.length - a.length);
  if (!words.length) return null;
  return new RegExp(`(?<![\\p{L}\\p{N}_])(?:${words.map((w) => w.split(' ').map(escape).join('\\s+')).join('|')})(?![\\p{L}\\p{N}_])`, 'giu');
}

/** time-relative, when `o.timeRelative` is true: each stale word in a sentence with no date or version, `lang` the doc's meta.lang. */
export function timeRelativeProblems(blocks, o = {}, lang, show = String) {
  if (o?.timeRelative !== true) return [];
  const pattern = patternOf(o, lang);
  if (!pattern) return [];
  const leave = new Set();
  eachBlock(blocks, (b, path) => void ((isHeading(b) || QUOTE_BLOCKS.has(b.type)) && leave.add(path)));
  const left = (path) => {
    for (let p = path; p; p = p.slice(0, p.lastIndexOf('/'))) if (leave.has(p)) return true;
    return false;
  };
  // Each block's strings, joined so a sentence split by bold or a link still reads whole: text runs join
  // with nothing, other fields (a caption, an alt) with a line break.
  const texts = new Map();
  for (const { path, holder, key } of spots(blocks, isLink)) {
    if (left(path)) continue;
    const run = key === 'value';
    const prev = texts.get(path);
    if (prev === undefined) texts.set(path, { text: holder[key], run });
    else texts.set(path, { text: prev.text + (run && prev.run ? '' : '\n') + holder[key], run });
  }
  const out = [];
  for (const [path, { text }] of texts) {
    const quoted = [...text.matchAll(QUOTED)].map((m) => [m.index, m.index + m[0].length]);
    let q = 0;
    for (const { 0: sentence, index: start } of text.matchAll(SENTENCE)) {
      if (ANCHOR.test(sentence)) continue;
      for (const { 0: hit, index } of sentence.matchAll(pattern)) {
        const at = start + index;
        // Hits and quotes both run left to right, so one pass over the quotes serves every hit.
        while (q < quoted.length && quoted[q][1] <= at) q++;
        if (q < quoted.length && at >= quoted[q][0]) continue;
        out.push({ rule: 'time-relative', path, message: show(`"${hit}" goes stale as time passes; write the date or version it holds for, such as "as of 2026-12" or "since v2.1"`) });
      }
    }
  }
  return out;
}
