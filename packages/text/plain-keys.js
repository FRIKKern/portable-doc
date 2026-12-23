// SPDX-License-Identifier: Apache-2.0
// Keys and tokens known by their shape, and the secret fields of an address. redact and the imports both
// find keys here, so there is one list. Every walk is linear: bounded patterns, and each character read once.

import { secret } from './url-mask-readers.js';

// The shapes, as regular expression sources. Each of the two lists is looked for by itself and what they find is joined,
// so a shape of the one never takes a part of what the other finds whole.
const SHAPES = [
  '(?:AKIA|ASIA)[A-Z0-9]{16}', 'gh[pousr]_[A-Za-z0-9]{36,255}', 'github_pat_\\w{22,255}', 'xox[abprs]-[A-Za-z0-9-]{10,255}',
  '[rs]k_(?:live|test)_[A-Za-z0-9]{16,255}', 'sk-[\\w-]{20,255}', 'AIza[\\w-]{35}', 'glpat-[\\w-]{20,255}', 'npm_[A-Za-z0-9]{36}',
  'eyJ[\\w-]{8,}\\.eyJ[\\w-]{8,}\\.[\\w-]{8,}', '-----BEGIN [A-Z ]{0,30}PRIVATE KEY(?: BLOCK)?-----',
];
const MORE_SHAPES = [
  'xoxe-[A-Za-z0-9-]{10,255}', 'eyJ[\\w-]{8,}\\.[\\w-]{0,1024}\\.[\\w-]{8,}\\.[\\w-]{8,}\\.[\\w-]{8,}',
  // As each service writes them in its own documentation: Slack, Discord, SendGrid, Telegram, Hugging Face, Shopify,
  // Stripe's webhooks, Google's client secrets, PyPI, DigitalOcean and GitLab.
  'https://hooks\\.slack(?:-gov)?\\.com/(?:services|workflows|triggers)/[\\w/-]{10,255}', 'xapp-[0-9]-[A-Z0-9]{8,16}-[0-9]{8,16}-[a-f0-9]{32,128}',
  'https://(?:[a-z]{2,8}\\.)?discord(?:app)?\\.com/api/(?:v[0-9]{1,2}/)?webhooks/[0-9]{15,22}/[\\w-]{20,255}',
  'SG\\.[\\w-]{16,64}\\.[\\w-]{16,128}', '[0-9]{8,10}:AA[\\w-]{33}', 'hf_[A-Za-z0-9]{30,64}', 'shp(?:at|ca|pa|ss|ua)_[a-fA-F0-9]{32}', 'whsec_[A-Za-z0-9+/]{24,128}',
  'GOCSPX-[\\w-]{28}', 'pypi-AgE[\\w-]{40,1000}', 'do[opr]_v1_[a-f0-9]{64}', 'gl(?:oas|dt|rt|rtr|cbt|ptt|ft|imt|agent|wt|soat|ffct)-[\\w-]{20,255}',
];
/** How many of KEY_SHAPES, from its end, knownKeySpans goes by. */
export const KNOWN_SHAPES = SHAPES.length;
/** All of them. */
export const KEY_SHAPES = [...MORE_SHAPES, ...SHAPES];
const KEY = new RegExp(`(?<![\\w-])(?:${SHAPES.join('|')})`, 'g');
const MORE_KEYS = new RegExp(`(?<![\\w-])(?:${MORE_SHAPES.join('|')})`, 'g');
const KEY_TAIL = /[\w-]*/y;
// In an import: a private key whatever stands before it, and a (hidden) and the lines of one after it, with spaces or %20.
const PRIVATE_KEY = /(?:-----BEGIN|\(hidden\))(?: |%20)(?:[A-Z ]|%20){0,30}PRIVATE(?: |%20)KEY(?:(?: |%20)BLOCK)?-----/g;
// In an import: a key right after a line end or a tab written as \n, \r or \t, after the dashes that
// end a line, or after /bot in an address of Telegram's.
const KEY_AFTER = new RegExp(`(?<=\\\\[nrt]|-----)(?:${SHAPES.filter((shape) => !shape.includes('\\.eyJ')).join('|')})`, 'g');
const KNOWN_AFTER = new RegExp(`(?<=\\\\[nrt]|-----)(?:${SHAPES.join('|')})`, 'g');
// Its parts are bounded here: many may start in one word, and each would read it to its end.
const MORE_AFTER = new RegExp(`(?<=\\\\[nrt]|-----|/bot)(?:${MORE_SHAPES.join('|').replaceAll('{8,}', '{8,1024}')})`, 'g');
// A signed token (eyJ….eyJ….…) there, of any length. A word that only begins as one is matched too, and so read once.
const SIGNED_AFTER = /(?<=\\[nrt]|-----)eyJ[\w-]{8,}(\.eyJ[\w-]{8,}\.[\w-]{8,})?/g;

/** Where the keys in `text` stand: [{ start, end }], in order, none overlapping. */
export const keySpans = (text) => union(spansOf(text, KEY), spansOf(text, MORE_KEYS));

function spansOf(text, pattern) {
  const spans = [];
  const lastEnd = text.lastIndexOf('-----END');
  pattern.lastIndex = 0;
  for (let m = pattern.exec(text); m; m = pattern.exec(text)) {
    let end = m.index + m[0].length;
    let shared = 0;
    if (/^(?:-----BEGIN|\()/.test(m[0])) {
      // To the end of its -----END line, or with no END after it, to the end of the string: never a key body left in.
      const close = lastEnd >= end ? text.indexOf('-----', text.indexOf('-----END', end) + 8) : -1;
      end = close === -1 ? text.length : close + 5;
      // In an import, the next one may begin with the same dashes.
      if (pattern === PRIVATE_KEY && close !== -1) shared = 5;
    } else {
      // A token longer than its pattern's bound is taken to its end, not cut with its tail left in.
      KEY_TAIL.lastIndex = end;
      end += KEY_TAIL.exec(text)[0].length;
    }
    pattern.lastIndex = end - shared;
    spans.push({ start: m.index, end });
  }
  return spans;
}

/** Two ordered lists of spans as one, those that overlap joined. */
export function union(a, b) {
  const all = [];
  for (let i = 0, j = 0; i < a.length || j < b.length; ) {
    const next = j >= b.length || (i < a.length && a[i].start <= b[j].start) ? a[i++] : b[j++];
    const last = all.at(-1);
    if (last && next.start < last.end) last.end = Math.max(last.end, next.end);
    else all.push({ ...next });
  }
  return all;
}

/**
 * As keySpans, for the imports: files name things sk-learn-extra-tools too, so what begins sk- is a key there only
 * with a digit in it. redact, which takes out what must not be published, keeps every one. A private key is one key
 * to its last line. Each kind has a walk of its own, and they are joined: so each only adds, and none jumps over another.
 */
export function importedKeySpans(text) {
  const signed = Array.from(text.matchAll(SIGNED_AFTER)).flatMap((m) => (m[1] ? [{ start: m.index, end: m.index + m[0].length }] : []));
  return [KEY, MORE_KEYS, PRIVATE_KEY, KEY_AFTER, MORE_AFTER].map((pattern) => keysOf(text, pattern)).reduce(union, signed);
}
const keysOf = (text, pattern) => spansOf(text, pattern).filter(({ start, end }) => !/^sk-\D*$/.test(text.slice(start, end)));

/** Where the keys stand in a text of an import that has rules of its own (hides-keys.js): those of SHAPES. */
export const knownKeySpans = (text) => [KEY, PRIVATE_KEY, KNOWN_AFTER].map((pattern) => keysOf(text, pattern)).reduce(union);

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
