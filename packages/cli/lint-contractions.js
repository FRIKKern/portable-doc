// SPDX-License-Identifier: Apache-2.0
// lint's contractions rule: with portable-doc.json lint.contractions, "don't" where the team writes
// "do not" (avoid), "do not" where it writes "don't" (use), or the doc's less used form (consistent),
// and lint --fix writing the team's form, capitals and the doc's apostrophe kept. Headings, quotes,
// code, maths and addresses are left alone. No file or process access.

import { eachBlock } from './block-walk.js';
import { spots } from './lint-terms.js';

/** The values lint.contractions takes: use them, avoid them, or keep to the form most of the doc uses. */
export const CONTRACTION_STYLES = ['use', 'avoid', 'consistent'];

// Each contraction and its written-out form, apostrophes straight here; a curly one in a doc matches too.
const PAIRS = [
  ["don't", 'do not'], ["doesn't", 'does not'], ["didn't", 'did not'], ["isn't", 'is not'], ["aren't", 'are not'],
  ["wasn't", 'was not'], ["weren't", 'were not'], ["haven't", 'have not'], ["hasn't", 'has not'], ["hadn't", 'had not'],
  ["won't", 'will not'], ["wouldn't", 'would not'], ["can't", 'cannot'], ["couldn't", 'could not'], ["shouldn't", 'should not'],
  ["mustn't", 'must not'], ["needn't", 'need not'], ["I'm", 'I am'], ["you're", 'you are'], ["we're", 'we are'],
  ["they're", 'they are'], ["I'll", 'I will'], ["you'll", 'you will'], ["we'll", 'we will'], ["they'll", 'they will'],
  ["it'll", 'it will'], ["I've", 'I have'], ["you've", 'you have'], ["we've", 'we have'], ["they've", 'they have'],
  ["it's", 'it is'], ["that's", 'that is'], ["there's", 'there is'], ["here's", 'here is'], ["what's", 'what is'],
  ["who's", 'who is'], ["where's", 'where is'], ["he's", 'he is'], ["she's", 'she is'],
];
const SHORT = new Map(PAIRS.map(([short, long]) => [short.toLowerCase(), long]));
const LONG = new Map(PAIRS.map(([short, long]) => [long.toLowerCase(), short]));
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// "you will" before "not" is left to "will not", so "you will not" becomes "you won't"; "I am not" has no other pair.
const longForm = (long) => esc(long) + (long.endsWith(' not') || long === 'cannot' || long === 'I am' ? '' : '(?! not\\b)');
const FORMS = new RegExp(`(?<![\\p{L}\\p{N}'\u2019])(?:${[...PAIRS.map(([short]) => esc(short).replace("'", "['\u2019]")), ...PAIRS.map(([, long]) => longForm(long))].join('|')})(?![\\p{L}\\p{N}'\u2019])`, 'giu');
// A next word that makes "it's" read as "it has" (it's been) and "you have" contract to "you've" (you have been).
const HAS = /^(?:been|got|gotten|had|done|gone|seen|taken|given|made|\p{L}+ed)$/iu;
// After "it is" or "I am" ending a clause ("Yes, it is."), a contraction cannot stand.
// Both sticky, read from the end of a form without copying the rest of the string.
const ENDS = /\s*(?:[.,;:!?)\]"\u201d\u00bb]|$)/uy;
const NEXT = /\s+(\p{L}+)/uy;
const from = (pattern, text, index) => {
  pattern.lastIndex = index;
  return pattern.exec(text);
};
const QUOTE = /["\u201c\u201d\u201e\u00ab\u00bb]/g;
const LEFT = new Set(['heading', 'quote', 'blockquote', 'pullquote']);

// The paths of headings and quotes and every block under them.
function leftPaths(blocks) {
  const out = new Set();
  let left = null;
  eachBlock(blocks, (b, path) => {
    if (left !== null && path.startsWith(`${left}/`)) return void out.add(path);
    left = LEFT.has(b?.type) ? path : null;
    if (left !== null) out.add(path);
  });
  return out;
}

// `from` written as `to` in its case: DON'T -> DO NOT, Don't -> Do not, don't -> do not.
function cased(from, to) {
  const letters = from.replace(/[^\p{L}]/gu, '');
  if (letters.length > 1 && letters === letters.toUpperCase()) return to.toUpperCase();
  return from[0] === from[0].toLowerCase() ? to : to[0].toUpperCase() + to.slice(1);
}

// Every contraction and written-out form under `blocks`, outside quotes: [{ spot, index, hit, short, to, ambiguous }],
// and whether the doc writes its apostrophes curly (more curly than straight between letters).
function scan(blocks) {
  const left = leftPaths(blocks);
  const hits = [];
  let curly = 0;
  let open = false;
  let at = null;
  for (const spot of spots(blocks)) {
    if (left.has(spot.path)) continue;
    // A quote opened in one text leaf may close in the next one of the same block.
    if (spot.path !== at) open = false;
    at = spot.path;
    const text = spot.holder[spot.key];
    for (const m of text.matchAll(/[\p{L}](['\u2019])[\p{L}]/gu)) curly += m[1] === "'" ? -1 : 1;
    const marks = [...text.matchAll(QUOTE)];
    let q = 0;
    for (const { 0: hit, index } of text.matchAll(FORMS)) {
      for (; q < marks.length && marks[q].index < index; q++) {
        const c = marks[q][0];
        open = c === '"' || c === '\u201c' ? !open : c === '\u201e' || c === '\u00ab';
      }
      if (open) continue;
      const key = hit.toLowerCase().replace('\u2019', "'");
      const next = from(NEXT, text, index + hit.length)?.[1] ?? '';
      const short = SHORT.has(key);
      const long = short ? SHORT.get(key) : key;
      if (!short && (long.endsWith(' have') ? !HAS.test(next) : !long.endsWith('not') && from(ENDS, text, index + hit.length))) continue;
      hits.push({ spot, index, hit, short, to: short ? cased(hit, SHORT.get(key)) : cased(hit, LONG.get(key)), ambiguous: short && long.endsWith(' is') && HAS.test(next) });
    }
    for (; q < marks.length; q++) open = marks[q][0] === '"' || marks[q][0] === '\u201c' ? !open : marks[q][0] === '\u201e' || marks[q][0] === '\u00ab';
  }
  return { hits, curly: curly > 0 };
}

// The hits `style` names, with the message for each, and how to write a contraction's apostrophe.
function named(blocks, style) {
  if (!CONTRACTION_STYLES.includes(style)) return [];
  const { hits, curly } = scan(blocks);
  const shorts = hits.filter((h) => h.short).length;
  const longs = hits.length - shorts;
  const want = style === 'consistent' ? (shorts === longs ? null : shorts > longs ? 'use' : 'avoid') : style;
  if (!want) return [];
  const why = style === 'consistent'
    ? `most of this doc ${want === 'use' ? `writes contractions (${shorts} to ${longs})` : `writes the words out (${longs} to ${shorts})`}`
    : `the team ${want === 'use' ? 'writes contractions' : 'writes the words out'} (lint.contractions ${style})`;
  return hits.filter((h) => h.short === (want === 'avoid')).map((h) => {
    const to = h.short ? h.to : h.to.replace("'", curly ? '\u2019' : "'");
    const message = h.ambiguous
      ? `"${h.hit}" where ${why}; it may be "${h.to}" or "${h.to.replace(/is$/, 'has')}" here: write it out by hand`
      : `"${h.hit}" where ${why}: write "${to}"`;
    return { ...h, to, message };
  });
}

/** contractions' problems under `blocks`, one per form; `style` lint.contractions (off when unset). */
export function contractionProblems(blocks, style, show = String) {
  return named(blocks, style).map((h) => ({ rule: 'contractions', path: h.spot.path, message: show(h.message) }));
}

/** lint --fix for contractions, on `blocks` in place, marks kept, an "it's" that may be "it has" left: [{ rule, path, message: 'from -> to' }]. */
export function fixContractions(blocks, style) {
  const fixes = named(blocks, style).filter((h) => !h.ambiguous);
  // Last first, so each hit's index still holds in its string.
  for (const h of [...fixes].reverse()) {
    const s = h.spot.holder[h.spot.key];
    h.spot.holder[h.spot.key] = s.slice(0, h.index) + h.to + s.slice(h.index + h.hit.length);
  }
  return fixes.map((h) => ({ rule: 'contractions', path: h.spot.path, message: `${h.hit} -> ${h.to}` }));
}
