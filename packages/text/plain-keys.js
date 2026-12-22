// SPDX-License-Identifier: Apache-2.0
// Keys and tokens known by their shape, and the secret fields of an address. redact and the imports both
// find keys here, so there is one list. Every walk is linear: bounded patterns, and each character read once.

import { secret } from './url-mask-readers.js';

/** The shapes, as regular expression sources. */
export const KEY_SHAPES = [
  '(?:AKIA|ASIA)[A-Z0-9]{16}', 'gh[pousr]_[A-Za-z0-9]{36,255}', 'github_pat_\\w{22,255}', 'xox[abprs]-[A-Za-z0-9-]{10,255}',
  '[rs]k_(?:live|test)_[A-Za-z0-9]{16,255}', 'sk-[\\w-]{20,255}', 'AIza[\\w-]{35}', 'glpat-[\\w-]{20,255}', 'npm_[A-Za-z0-9]{36}',
  'eyJ[\\w-]{8,}\\.eyJ[\\w-]{8,}\\.[\\w-]{8,}', '-----BEGIN [A-Z ]{0,30}PRIVATE KEY(?: BLOCK)?-----',
];
const KEY = new RegExp(`(?<![\\w-])(?:${KEY_SHAPES.join('|')})`, 'g');
const KEY_TAIL = /[\w-]*/y;

/** Where the keys in `text` stand: [{ start, end }], in order, none overlapping. */
export function keySpans(text) {
  const spans = [];
  const lastEnd = text.lastIndexOf('-----END');
  KEY.lastIndex = 0;
  for (let m = KEY.exec(text); m; m = KEY.exec(text)) {
    let end = m.index + m[0].length;
    if (m[0].startsWith('-----BEGIN')) {
      // To the end of its -----END line, or with no END after it, to the end of the string: never a key body left in.
      const close = lastEnd >= end ? text.indexOf('-----', text.indexOf('-----END', end) + 8) : -1;
      end = close === -1 ? text.length : close + 5;
    } else {
      // A token longer than its pattern's bound is taken to its end, not cut with its tail left in.
      KEY_TAIL.lastIndex = end;
      end += KEY_TAIL.exec(text)[0].length;
    }
    KEY.lastIndex = end;
    spans.push({ start: m.index, end });
  }
  return spans;
}

/**
 * As keySpans, for the imports: files name things sk-learn-extra-tools too, so what begins sk- is a key there only
 * with a digit in it. redact, which takes out what must not be published, keeps every one.
 */
export const importedKeySpans = (text) => keySpans(text).filter(({ start, end }) => !/^sk-\D*$/.test(text.slice(start, end)));

// The signs that matter in an address: what ends a word, :// and / before a query, what begins a
// field, its =, and a , or | with the next address of a list after it.
const SIGN = /[\s"'`<>]|:\/\/|[/?&;#=]|[,|](?=[a-z][a-z\d+.-]*:\/\/)/gi;
const VALUE = /(?:(?![,|][a-z][a-z\d+.-]*:\/\/)[^&;#\s"'`<>\\])*/iy;
const OPENS = { ')': '(', ']': '[', '}': '{' };
const count = (text, sign) => text.split(sign).length - 1;

/** `value` without the signs that close something before it: , . : and a bracket with none of its own open in it. */
function trimmed(value) {
  const extra = {};
  for (const close in OPENS) extra[close] = count(value, close) - count(value, OPENS[close]);
  let end = value.length;
  for (; end; end--) {
    const c = value[end - 1];
    if (OPENS[c] ? extra[c]-- <= 0 : !',.:'.includes(c)) break;
  }
  return value.slice(0, end);
}

/** A field's name as a browser reads it. */
const decoded = (name) => (/[%+]/.test(name) ? [...new URLSearchParams(`${name}=`).keys()][0] ?? '' : name);

/**
 * Where the values of the secret fields in `text`'s addresses stand: [{ start, end }], in order. A field may have any
 * name the reader of a whole address (url-mask-readers.js) takes. What closes something before the value is not in it.
 */
export function fieldSpans(text) {
  const spans = [];
  let slash = false; // a / in this word
  let address = false; // an address: a :// before here, or a / and then a ?
  let name = -1; // where the name being read starts
  SIGN.lastIndex = 0;
  for (let m = SIGN.exec(text); m; m = SIGN.exec(text)) {
    const [sign] = m;
    if (sign === '/') slash = true;
    else if (sign === '://') address = slash = true;
    else if (sign === '?') {
      address ||= slash;
      if (address && name === -1) name = SIGN.lastIndex;
    } else if (sign === '&' || sign === ';') name = address ? SIGN.lastIndex : -1;
    else if (sign === '#') name = -1;
    else if (sign === '=') {
      if (name !== -1 && secret(decoded(text.slice(name, m.index)))) {
        VALUE.lastIndex = SIGN.lastIndex;
        const value = VALUE.exec(text)[0];
        const end = m.index + 1 + trimmed(value).length;
        if (end > m.index + 1) spans.push({ start: m.index + 1, end });
        SIGN.lastIndex = m.index + 1 + value.length;
      }
      name = -1;
    } else {
      address = slash = false;
      name = -1;
    }
  }
  return spans;
}
