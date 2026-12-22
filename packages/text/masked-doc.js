// SPDX-License-Identifier: Apache-2.0
// maskDoc: the last step of an importer. Its finished doc and notices go through the shared URL masking
// (url-secret.js), then through steps that hide more of what looks like a key (plain-keys.js). They only put (hidden) in
// the place of something, so what the importer hid stays hidden.

import { fieldSpans, importedKeySpans } from './plain-keys.js';
import { SHOWN_HIDDEN, urlPasswords } from './url-secret.js';

// A value that only names a variable, or is hidden already: no password to hide.
const VARIABLES = /^(?:#\{[^{}]*\}|\$?\{(?:[A-Z][A-Z\d_]*|[a-z][a-z_.]*)\}|\$(?:[A-Z][A-Z\d_]*|[a-z_]+)|\(hidden\))+[()[\]:;,.]*$/;
// What is hidden already, and what closes something after it: {https://h/x?token=(hidden)}.
const HIDDEN = /^\(hidden\)[()[\]}:;,.]*$/;

/** Where the passwords stand that the shared masking (url-secret.js) finds in `text`'s addresses: [{ start, end }]. */
function addressSpans(text, variables) {
  const spans = [];
  // No address, or none with a user or a field in it.
  if (!text.includes('/') || !(text.includes('@') || (text.includes('=') && /[?&;][\w.%~-]*=/.test(text)))) return spans;
  let from = 0;
  let inAddress = false;
  for (const span of urlPasswords(text)) {
    // Not a name=value outside an address, nor an IPv6 host's own colon. Read once, from the find before.
    const before = text.slice(from, span.start);
    const space = before.search(/[\s"'`<>][^\s"'`<>]*$/);
    const word = before.slice(space + 1);
    inAddress = (space === -1 && inAddress) || word.includes('://') || (word.includes('/') && word.lastIndexOf('?') > word.indexOf('/'));
    from = span.end;
    const found = text.slice(span.start, span.end);
    if (!inAddress || HIDDEN.test(found) || VARIABLES.test(found) || variables?.test(found) || (/:\/\/\[[\da-f]*:$/i.test(word) && found.includes(']') && !urlPasswords(found).length)) continue;
    spans.push(span);
  }
  return spans;
}

/** `text` with each of `spans` shown as (hidden), and `marks`: where each (hidden) stands there, and its span. */
function put(text, spans) {
  const marks = [];
  let out = '';
  let at = 0;
  for (const { start, end } of spans) {
    out += text.slice(at, start);
    marks.push({ from: out.length, to: out.length + 8, start, end });
    out += '(hidden)';
    at = end;
  }
  return { out: out + text.slice(at), marks };
}

/** `found`, spans in the text put() gave, as spans in the text it was given: one that touches a (hidden) takes it whole. */
function back(marks, found) {
  let i = 0;
  let moved = 0; // how much longer the given text is, up to here
  const place = (p, isEnd) => {
    for (; i < marks.length && (marks[i].to < p || (marks[i].to === p && !isEnd)); i++) moved = marks[i].end - marks[i].to;
    const mark = marks[i];
    return mark && mark.from < p + (isEnd ? 0 : 1) ? (isEnd ? mark.end : mark.start) : p + moved;
  };
  return found.map(({ start, end }) => ({ start: place(start, false), end: place(end, true) }));
}

/** Two ordered lists of spans as one, those that overlap joined. */
function union(a, b) {
  const all = [];
  for (let i = 0, j = 0; i < a.length || j < b.length; ) {
    const next = j >= b.length || (i < a.length && a[i].start <= b[j].start) ? a[i++] : b[j++];
    const last = all.at(-1);
    if (last && next.start < last.end) last.end = Math.max(last.end, next.end);
    else all.push({ ...next });
  }
  return all;
}

/** The spans `find` gives in `text`, but for those that name a variable or are marked as hidden already. */
const unmarked = (find) => (text, variables) =>
  find(text).filter(({ start, end }) => {
    const found = text.slice(start, end);
    return !(VARIABLES.test(found) || variables?.test(found) || SHOWN_HIDDEN.test(found));
  });

/** `text` with the passwords in its addresses alone shown as (hidden): the first step of hideAll. */
export const hideInText = (text, variables) => put(text, addressSpans(text, variables)).out;

/**
 * `text` with what is secret in it shown as (hidden). First the passwords the shared masking finds in its addresses;
 * then, in what that leaves, the secret fields of an address under every name the reader of a whole address takes, and
 * what has the shape of a key, wherever it stands (plain-keys.js). Last, the keys in `text` as it was, each of them
 * whole. Each step only adds to what is hidden. `variables` matches what else names a variable in the format.
 */
export function hideAll(text, variables) {
  let spans = [];
  for (const find of [addressSpans, unmarked(fieldSpans), unmarked(importedKeySpans)]) {
    const { out, marks } = put(text, spans);
    spans = union(spans, back(marks, find(out, variables)));
  }
  return put(text, union(spans, importedKeySpans(text))).out;
}

/** `node`, an importer's finished { doc, notices } or a part of it, with every string in it through `change`. */
function eachString(node, change) {
  if (typeof node === 'string') return change(node);
  if (!node || typeof node !== 'object') return node;
  // Only a string that changes is written.
  if (Array.isArray(node)) {
    for (let i = 0; i < node.length; i++) {
      const shown = eachString(node[i], change);
      if (shown !== node[i]) node[i] = shown;
    }
  } else {
    for (const key in node) {
      const shown = eachString(node[key], change);
      if (shown !== node[key]) node[key] = shown;
    }
  }
  return node;
}

/** `node`, an importer's finished { doc, notices } or a part of it, with every string in it through hideAll. */
export const maskDoc = (node, variables) => eachString(node, (text) => hideAll(text, variables));

/** An importer's result with what has the shape of a key (plain-keys.js) shown as (hidden) in every string of it, and nothing else. */
export const hideKeys = (result) => eachString(result, (text) => put(text, importedKeySpans(text)).out);
