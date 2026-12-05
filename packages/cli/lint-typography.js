// SPDX-License-Identifier: Apache-2.0
// lint's typography rule: two spaces between words, a space before punctuation, -- for a dash and quotes
// other than the team's (portable-doc.json lint.quotes and lint.dash), and lint --fix setting each in the
// doc language's way. Code, maths, addresses and ids are left alone. No file or process access.

import { spots } from './lint-terms.js';

/** The values lint.quotes takes: any (the rule's spacing and dash checks only), curly or straight. */
export const QUOTES = ['any', 'curly', 'straight'];
/** The dash lint.dash puts in for -- or --- between words (en when unset). */
export const DASHES = { en: '\u2013', em: '\u2014' };
// Each language's double quotes, opening and closing; English's for a language not named here.
const PAIRS = { en: ['\u201c', '\u201d'], nb: ['\u00ab', '\u00bb'], nn: ['\u00ab', '\u00bb'], no: ['\u00ab', '\u00bb'], fr: ['\u00ab', '\u00bb'], de: ['\u201e', '\u201c'] };
const CURLY = /[\u201c\u201d\u201e\u00ab\u00bb\u2018\u2019\u201a]/g;
const SINGLE = new Set(['\u2018', '\u2019', '\u201a']);
// French sets a narrow no-break space before ; : ! ? (a no-break one is fine too); other languages none.
const NARROW = '\u202f';
const LETTER = /[\p{L}\p{N}]/u;
// A straight double quote opens after nothing, a space or an opening bracket or dash; else it closes.
const OPENS = /^$|[\s([{\u2013\u2014-]/u;

const langOf = (lang) => (typeof lang === 'string' ? lang.toLowerCase().split(/[-_]/)[0] : '');

// The checks, in the order fix applies them: [pattern, (hit, group) => what to write, (hit) => the message].
function checks(quotes, dash, lang) {
  const french = langOf(lang) === 'fr';
  const mark = DASHES[dash] ?? DASHES.en;
  return [
    [/(?<=\S) +([,.;:!?])(?=\s|$)/g, (_, p) => (french && ';:!?'.includes(p) ? NARROW + p : p), (hit) => (french && /[;:!?]/.test(hit) ? `a plain space before "${hit.trim()}"; French writes a narrow no-break space there` : `a space before "${hit.trim()}"; take it out`)],
    [/(?<=\S) {2,}(?=\S)/g, () => ' ', () => 'two or more spaces between words; write one'],
    [/(?<=\S) -{2,3} (?=\S)|(?<=[\p{L}\p{N}])-{2,3}(?=[\p{L}\p{N}])/gu, (hit) => hit.replace(/-+/, mark), (hit) => `"${hit.trim()}" between words; write ${dash === 'em' ? 'an em' : 'an en'} dash (${mark})`],
    ...(quotes === 'straight' ? [[CURLY, (hit) => (SINGLE.has(hit) ? "'" : '"'), (hit) => `the curly quote ${hit} where the team writes straight ones (lint.quotes straight)`]] : []),
  ];
}

// `text` with curly double quotes in the doc language's way and an apostrophe between letters curled; `before` the character before it in its block.
function curl(text, before, lang) {
  const [open, close] = PAIRS[langOf(lang)] ?? PAIRS.en;
  let out = '';
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    const prev = i ? text[i - 1] : before;
    if (c === '"') out += OPENS.test(prev) ? open : close;
    else if (c === "'" && LETTER.test(prev) && LETTER.test(text[i + 1] ?? '')) out += '\u2019';
    else out += c;
  }
  return out;
}

// Calls found(path, message, change, to) for each string and kind with something to set: change the first spot as 'from -> to',
// `to` the whole string as fix writes it. A string is set to what found returns.
function eachSpot(blocks, { quotes, dash, lang } = {}, found) {
  if (!QUOTES.includes(quotes)) return;
  const list = checks(quotes, dash, lang);
  let at = null;
  let before = '';
  for (const { path, holder, key } of spots(blocks)) {
    // A quote opened in one text leaf may close in the next one of the same block.
    if (path !== at || holder.type !== 'text') before = '';
    at = path;
    let text = holder[key];
    for (const [pattern, write, says] of list) {
      const hits = [...text.matchAll(pattern)];
      if (!hits.length) continue;
      const [hit, group] = hits[0];
      text = found(path, says(hit), `"${hit}" -> "${write(hit, group)}"`, text.replace(pattern, write)) ?? text;
    }
    if (quotes === 'curly' && /"|[\p{L}\p{N}]'[\p{L}\p{N}]/u.test(text)) {
      const to = curl(text, before, lang);
      if (to !== text) text = found(path, `straight quotes where the team writes curly ones (lint.quotes curly): write ${(PAIRS[langOf(lang)] ?? PAIRS.en).join(' ')}`, `${text} -> ${to}`, to) ?? text;
    }
    if (text !== holder[key]) holder[key] = text;
    if (text) before = text[text.length - 1];
  }
}

/** typography's problems under `blocks`, one per string and check; `options` { quotes, dash, lang }: lint.quotes (off when unset), lint.dash and the doc's meta.lang. */
export function typographyProblems(blocks, options, show = String) {
  const out = [];
  eachSpot(blocks, options, (path, message) => void out.push({ rule: 'typography', path, message: show(message) }));
  return out;
}

/** lint --fix for typography, on `blocks` in place, marks kept: [{ rule, path, message: 'from -> to' }]. */
export function fixTypography(blocks, options) {
  const fixes = [];
  eachSpot(blocks, options, (path, message, change, to) => {
    fixes.push({ rule: 'typography', path, message: change });
    return to;
  });
  return fixes;
}
