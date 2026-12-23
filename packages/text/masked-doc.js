// SPDX-License-Identifier: Apache-2.0
// maskDoc: the last step of an importer. Its finished doc and notices go through the shared URL masking
// (url-secret.js), then through steps that hide more of what looks like a key (plain-keys.js). They only put (hidden) in
// the place of something, so what the importer hid stays hidden.

import { fieldSpans, importedKeySpans, union } from './plain-keys.js';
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

/** The spans `find` gives in `text`, but for those that name a variable or are marked as hidden already. */
const unmarked = (find) => (text, variables) =>
  find(text).filter(({ start, end }) => {
    const found = text.slice(start, end);
    return !(VARIABLES.test(found) || variables?.test(found) || SHOWN_HIDDEN.test(found));
  });

/** `text` with the passwords in its addresses alone shown as (hidden): the first step of hideAll. */
export const hideInText = (text, variables) => put(text, addressSpans(text, variables)).out;

/**
 * Where what is secret in `text` stands: [{ start, end }], in order. First the steps, each on what the one before left:
 * `own`, what an importer's own rule finds; the passwords the shared masking finds in addresses; the secret fields of an
 * address, under every name the reader of a whole address takes; and what has the shape of a key (plain-keys.js).
 *
 * Then what else is found, each in `text` as it was and joined last. So nothing of it changes what a step sees, and all
 * a step hides stays hidden: a new find belongs here, not among the steps. `variables` matches what else names a
 * variable in the format; as [known, fewer], the steps go by the first and the rest by the second.
 */
export function secretSpans(text, variables, own = []) {
  const [known, fewer = known] = [variables].flat();
  let spans = own;
  for (const find of [addressSpans, unmarked(fieldSpans), unmarked(importedKeySpans)]) {
    const { out, marks } = put(text, spans);
    spans = union(spans, back(marks, find(out, known)));
  }
  const more = [importedKeySpans(text)];
  if (fewer !== known) more.push(unmarked(fieldSpans)(text, fewer), addressSpans(text, fewer));
  return more.reduce(union, spans);
}

/** `text` with what is secret in it (secretSpans) shown as (hidden). */
export const hideAll = (text, variables) => put(text, secretSpans(text, variables)).out;

/** hideAll, with `spans` of `text` hidden too. */
export const hideAlso = (text, spans, variables) => put(text, union(secretSpans(text, variables), spans)).out;

// More of the same login.
const MORE = /(?:[^\s/?#;,&|'"@]*@)+/y;

/**
 * `text` with what `own` finds of a login shown as (hidden), for an importer that shows none of it, the user's name
 * neither. `own` is the importer's rule, a global expression from the // to an @. All it finds is hidden, with what
 * secretSpans finds beside it; and, joined to that in `text` as it was, more of the same login on both sides.
 */
export function hideLogins(text, own, variables) {
  const first = Array.from(text.matchAll(own), ({ 0: found, index }) => ({ start: index + 2, end: index + found.length - 1 }));
  if (!first.length) return text;
  const wider = first.map(({ start, end }) => {
    MORE.lastIndex = end + 1;
    return { start, end: end + (MORE.exec(text)?.[0].length ?? 0) };
  });
  const ends = new Set([...first, ...wider].map(({ end }) => end));
  const before = addressSpans(text, [variables].flat()[0]).filter(({ end }) => ends.has(end));
  return put(text, [wider, before].reduce(union, secretSpans(text, variables, first))).out;
}

const NEXT_ADDRESS = /,\s*(?=[a-z][a-z\d+.-]*:\/\/)/gi;

/**
 * What is found secret in the list `text`, [{ start, end }], when some of it stands in more than one part; else nothing.
 * A host, the next address of the list and what follows a variable are none of it.
 */
function overCommas(text, variables, isVariable) {
  const each = []; // what each address says of itself
  let at = 0;
  for (const { index, 0: comma } of [...text.matchAll(NEXT_ADDRESS), { index: text.length, 0: '' }]) {
    for (const { start, end } of secretSpans(text.slice(at, index), variables)) each.push({ start: at + start, end: at + end });
    at = index + comma.length;
  }
  const whole = secretSpans(text, variables).map(({ start, end }) => {
    const next = text.slice(start, end).search(NEXT_ADDRESS);
    return { start, end: next === -1 ? end : start + next };
  });
  const ended = union(each, whole).map(({ start, end }) => {
    const host = text[end] === '@' ? text.slice(start, end).search(/@[^@,]*,/) : -1;
    return { start, end: host === -1 ? end : start + host };
  });
  const found = ended.filter(({ start, end }) => text[end] === '@' || !text.slice(start, end).includes(',') || !isVariable(text.slice(start, end).split(',', 1)[0]));
  return found.some(({ start, end }) => text.slice(start, end).includes(',')) ? found : [];
}

/**
 * The parts of the list `text`: [{ text, spans }], trimmed, no empty one. `spans` is what stands in the part of a secret
 * the list has in more than one; with none such, each part says for itself.
 */
export function splitList(text, variables) {
  const parts = [];
  if (!text.includes(',')) return text.trim() ? [{ text: text.trim(), spans: [] }] : parts;
  const known = [variables].flat()[0];
  const isVariable = (value) => VARIABLES.test(value) || Boolean(known?.test(value));
  const over = overCommas(text, variables, isVariable);
  let at = 0;
  let from = 0;
  for (const raw of text.split(',')) {
    const start = at + raw.length - raw.trimStart().length;
    const part = raw.trim();
    const end = start + part.length;
    while (from < over.length && over[from].end <= start) from++;
    const spans = [];
    for (let i = from; i < over.length && over[i].start < end; i++) {
      const span = { start: Math.max(over[i].start, start) - start, end: Math.min(over[i].end, end) - start };
      if (!isVariable(part.slice(span.start, span.end))) spans.push(span);
    }
    if (part) parts.push({ text: part, spans });
    at += raw.length + 1;
  }
  return parts;
}

/** `parts` with each text once, where it stands first: what is hidden in one of them is hidden in it. */
export function sameParts(parts) {
  const once = new Map();
  for (const { text, spans } of parts) once.set(text, { text, spans: union(once.get(text)?.spans ?? [], spans) });
  return [...once.values()];
}

/**
 * The parts of splitList as one text again, with `spans` shown as (hidden) beside what is secret in that text itself. What
 * is hidden in a part is hidden in every part with the same text.
 */
export function joinList(parts, variables) {
  const text = parts.map((part) => part.text).join(', ');
  const same = new Map(sameParts(parts).map((part) => [part.text, part.spans]));
  let at = 0;
  const spans = [];
  for (const part of parts) {
    for (const { start, end } of same.get(part.text)) spans.push({ start: at + start, end: at + end });
    at += part.text.length + 2;
  }
  return spans.length ? hideAlso(text, spans, variables) : text;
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
