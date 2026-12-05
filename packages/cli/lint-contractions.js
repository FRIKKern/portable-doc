// SPDX-License-Identifier: Apache-2.0
// contractions: "don't" beside "do not", or contractions where the team writes them out (or the reverse), in a doc's
// words; quotes, code and headings left alone. lint.contractions use, avoid or consistent (the doc's majority);
// --fix writes the team's form, capitals and apostrophe kept; an "it's" or "I'd" that may stand for has or had is
// named only. Off until lint.contractions is set. No file or process access, as lint-core.js has none.

import { eachBlock, isHeading } from './block-walk.js';
import { spots } from './lint-terms.js';

/** The values lint.contractions takes: use (write "don't"), avoid (write "do not") or consistent (the doc's majority). */
export const CONTRACTION_STYLES = ['use', 'avoid', 'consistent'];

// [written out, contracted with ' for the apostrophe]. A contraction ending 's or 'd may stand for has or had.
const PAIRS = [
  ['do not', "don't"], ['does not', "doesn't"], ['did not', "didn't"], ['is not', "isn't"], ['are not', "aren't"], ['was not', "wasn't"],
  ['were not', "weren't"], ['have not', "haven't"], ['has not', "hasn't"], ['had not', "hadn't"], ['will not', "won't"], ['would not', "wouldn't"],
  ['should not', "shouldn't"], ['could not', "couldn't"], ['cannot', "can't"], ['must not', "mustn't"],
  ['I am', "I'm"], ['you are', "you're"], ['we are', "we're"], ['they are', "they're"],
  ['it is', "it's"], ['that is', "that's"], ['there is', "there's"], ['what is', "what's"], ['he is', "he's"], ['she is', "she's"], ['here is', "here's"],
  ['I will', "I'll"], ['you will', "you'll"], ['we will', "we'll"], ['they will', "they'll"], ['it will', "it'll"], ['he will', "he'll"], ['she will', "she'll"],
  ['I have', "I've"], ['you have', "you've"], ['we have', "we've"], ['they have', "they've"],
  ['I would', "I'd"], ['you would', "you'd"], ['we would', "we'd"], ['they would', "they'd"],
];
const key = (s) => s.toLowerCase().replace(/[\u2019']/g, "'");
const LONG = new Map(PAIRS.map(([long, short]) => [key(long), short]));
const SHORT = new Map(PAIRS.map(([long, short]) => [key(short), long]));
// A written-out form before "not" is left to the not form, so "you will not" reads as "you won't", not "you'll not".
const alt = (words) => words.sort((a, b) => b.length - a.length).map((w) => w.replace(/'/g, "['\u2019]").replace(/ /g, ' +') + (/ \p{L}+$/u.test(w) && !/ not$/.test(w) ? '(?! +not(?!\\p{L}))' : '')).join('|');
const FORMS = new RegExp(`(?<![\\p{L}\\p{N}_'\u2019])(?:${alt(PAIRS.flat())})(?![\\p{L}\\p{N}_]|['\u2019]\\p{L})`, 'giu');
// Double-quoted words, the writer's or a speaker's: left as written.
const QUOTED = /"[^"]*"|\u201c[^\u201d]*\u201d|\u201e[^\u201c\u201d]*[\u201c\u201d]|\u00ab[^\u00bb]*\u00bb/g;
const QUOTE_BLOCKS = new Set(['quote', 'blockquote', 'pullquote']);
// After "it is" or "you have", the word that lets it contract: a word at all, and for have one that reads as a past participle.
// Sticky, read at the end of the form, so no copy of the rest of the string is made.
const NEXT_WORD = / +\p{L}/uy;
const PARTICIPLE = / +(?:been|got|gotten|had|done|seen|made|\p{L}+(?:ed|en))(?!\p{L})/iuy;
// After an 's, the words that make it read as has: "it's been", "it's got".
const HAS = / +(?:been|got|gotten|had|\p{L}+ed)(?!\p{L})/iuy;
// Does `pattern` match right after form `f`.
const followedBy = (pattern, f) => {
  pattern.lastIndex = f.index + f.hit.length;
  return pattern.test(f.holder[f.field]);
};

// Each form of the table in a string a reader sees, outside quotes, code, headings and quote blocks: { path, holder, field, index, hit, short }.
function forms(blocks) {
  const leave = new Set();
  eachBlock(blocks, (b, path) => void ((isHeading(b) || QUOTE_BLOCKS.has(b.type)) && leave.add(path)));
  // Is the block at `path`, or one it sits in, left alone: its path and each shorter one, '/blocks/0/children/1' to '/blocks'.
  const left = (path) => {
    for (let p = path; p; p = p.slice(0, p.lastIndexOf('/'))) if (leave.has(p)) return true;
    return false;
  };
  const out = [];
  for (const { path, holder, key: field } of spots(blocks)) {
    if (left(path)) continue;
    const text = holder[field];
    const quoted = [...text.matchAll(QUOTED)].map((m) => [m.index, m.index + m[0].length]);
    // Forms and quotes both come in order, so one pointer walks the quotes once.
    let q = 0;
    for (const { 0: hit, index } of text.matchAll(FORMS)) {
      while (q < quoted.length && quoted[q][1] <= index) q++;
      if (q < quoted.length && index >= quoted[q][0]) continue;
      out.push({ path, holder, field, index, hit, short: SHORT.has(key(hit)) });
    }
  }
  return out;
}

// Can this written-out form contract where it stands: "it is" before a word, "you have" before a participle, "do not" anywhere.
function contracts(f) {
  const long = key(f.hit).replace(/ +/g, ' ');
  if (/ not$|^cannot$/.test(long)) return true;
  return followedBy(/ have$/.test(long) ? PARTICIPLE : NEXT_WORD, f);
}

// The form `hit` written the other way, with its capitals and the apostrophe `mark`; null when a contraction may stand for has or had.
function swap(f, mark) {
  let to;
  if (f.short) {
    const k = key(f.hit);
    if (/'d$/.test(k) || (/'s$/.test(k) && followedBy(HAS, f))) return null;
    to = SHORT.get(k);
  } else to = LONG.get(key(f.hit).replace(/ +/g, ' ')).replace(/'/g, mark);
  if (f.hit.length > 1 && f.hit === f.hit.toUpperCase()) return to.toUpperCase();
  return /^\p{Lu}/u.test(f.hit) ? to[0].toUpperCase() + to.slice(1) : to;
}

// The forms the style names: { wrong, want, why }, want 'short' or 'long'.
function judge(blocks, style) {
  if (!CONTRACTION_STYLES.includes(style)) return { wrong: [] };
  const all = forms(blocks).filter((f) => f.short || contracts(f));
  const short = all.filter((f) => f.short).length;
  const long = all.length - short;
  let want = style === 'use' ? 'short' : 'long';
  let why = `lint.contractions ${style}`;
  if (style === 'consistent') {
    if (short === long) return { wrong: [] };
    want = short > long ? 'short' : 'long';
    why = `the doc mostly writes ${want === 'short' ? 'contractions' : 'them out'}, ${Math.max(short, long)} to ${Math.min(short, long)}`;
  }
  // The doc's own apostrophe for the contractions fix writes: curly when most of its contractions are.
  const curly = all.filter((f) => f.short && f.hit.includes('\u2019')).length;
  const mark = curly * 2 > short ? '\u2019' : "'";
  return { wrong: all.filter((f) => f.short !== (want === 'short')), mark, why };
}

/** contractions' problems under `blocks`: each contraction or written-out form other than `style` asks (lint.contractions; off when unset). */
export function contractionProblems(blocks, style, show = String) {
  const { wrong, mark, why } = judge(blocks, style);
  return wrong.map((f) => {
    const to = swap(f, mark);
    const message = to === null
      ? `"${f.hit}" where ${why}; it may stand for has, had or would, so write it out by hand`
      : `"${f.hit}" where ${why}; write "${to}"`;
    return { rule: 'contractions', path: f.path, message: show(message) };
  });
}

/** lint --fix for contractions, on `blocks` in place: each form other than `style` asks written the other way, marks kept; one that may stand for has or had is left. [{ rule, path, message: 'from -> to' }]. */
export function fixContractions(blocks, style) {
  const { wrong, mark } = judge(blocks, style);
  const fixes = [];
  // Each string is written once, from its pieces, after every swap in it is known; forms come string by string, in order.
  const changed = new Map();
  for (const f of wrong) {
    const to = swap(f, mark);
    if (to === null) continue;
    let pieces = changed.get(f.holder)?.get(f.field);
    if (!pieces) {
      pieces = { parts: [], from: 0 };
      if (!changed.has(f.holder)) changed.set(f.holder, new Map());
      changed.get(f.holder).set(f.field, pieces);
    }
    pieces.parts.push(f.holder[f.field].slice(pieces.from, f.index), to);
    pieces.from = f.index + f.hit.length;
    fixes.push({ rule: 'contractions', path: f.path, message: `${f.hit} -> ${to}` });
  }
  for (const [holder, fields] of changed) for (const [field, { parts, from }] of fields) holder[field] = parts.join('') + holder[field].slice(from);
  return fixes;
}
