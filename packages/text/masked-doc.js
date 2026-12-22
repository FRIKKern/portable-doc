// SPDX-License-Identifier: Apache-2.0
// maskDoc: the last step of an importer. Its finished doc and notices go through the shared URL masking
// (url-secret.js). The step only puts (hidden) in the place of something, so what the importer hid stays hidden.
// hideLogin: for an importer that takes an address apart, the login is hidden in it first, in one piece.

import { urlPasswords } from './url-secret.js';

// A value that only names a variable, or is hidden already: no password to hide.
const VARIABLES = /^(?:#\{[^{}]*\}|\$?\{(?:[A-Z][A-Z\d_]*|[a-z][a-z_.]*)\}|\$(?:[A-Z][A-Z\d_]*|[a-z_]+)|\(hidden\))+[()[\]:;,.]*$/;

/**
 * `text` with the passwords the shared masking (url-secret.js) finds in its addresses shown as (hidden). `variables`
 * matches what else names a variable in the format.
 */
export function hideInText(text, variables) {
  // No address, or none with a user or a field in it.
  if (!text.includes('/') || !(text.includes('@') || (text.includes('=') && /[?&;][\w.%~-]*=/.test(text)))) return text;
  let out = '';
  let at = 0;
  let from = 0;
  let inAddress = false;
  for (const { start, end } of urlPasswords(text)) {
    // Not a name=value outside an address, nor an IPv6 host's own colon. Read once, from the find before.
    const before = text.slice(from, start);
    const space = before.search(/[\s"'`<>][^\s"'`<>]*$/);
    const word = before.slice(space + 1);
    inAddress = (space === -1 && inAddress) || word.includes('://') || (word.includes('/') && word.lastIndexOf('?') > word.indexOf('/'));
    from = end;
    const found = text.slice(start, end);
    if (!inAddress || VARIABLES.test(found) || variables?.test(found) || (/:\/\/\[[\da-f]*:$/i.test(word) && found.includes(']') && !urlPasswords(found).length)) continue;
    out += `${text.slice(at, start)}(hidden)`;
    at = end;
  }
  return out + text.slice(at);
}

/** `node`, an importer's finished { doc, notices } or a part of it, with every string in it through hideInText. */
export function maskDoc(node, variables) {
  if (typeof node === 'string') return hideInText(node, variables);
  if (!node || typeof node !== 'object') return node;
  // Only a string that changes is written.
  if (Array.isArray(node)) {
    for (let i = 0; i < node.length; i++) {
      const shown = maskDoc(node[i], variables);
      if (shown !== node[i]) node[i] = shown;
    }
  } else {
    for (const key in node) {
      const shown = maskDoc(node[key], variables);
      if (shown !== node[key]) node[key] = shown;
    }
  }
  return node;
}

// Up to a host's first /, to the end of a written address, and to the end of a field in its query.
const HOST = /[^\s/"']*/y;
const ADDRESS = /[^\s"']*/y;
const FIELD = /[^&;#\s"'`<>\\]*/y;
const IPV6 = /^\[[\w:.%-]+\]/;
const endOf = (pattern, text, at) => ((pattern.lastIndex = at), pattern.exec(text), pattern.lastIndex);
const lastAt = (s) => s.lastIndexOf('@');

/**
 * `text` with the login of each address, all between its // and its @, shown as (hidden). It ends at the last @ before
 * the first / ? or #; with none there, at the last before the first /; with none there either, and user:password begun,
 * at the last @ of the address. An @ in a field of the query takes the field along. An address starts at `start`; a
 * login that is `keep` stays. With `one`, only the first address, and those its field runs into. One walk: the address
 * around several // is read once.
 */
export function hideLogin(text, { start = '://', variables, keep, one } = {}) {
  const isPort = (s) => /^(?:\d*|%\w+%)$/.test(s) || VARIABLES.test(s) || variables?.test(s);
  let out = '';
  let at = 0;
  let word = -1; // where the word ends
  let next = -1; // the next ://, where another address has started
  let last = -1; // the last @ before both, and before a // in the query
  for (let i = text.indexOf(start); i !== -1; i = text.indexOf(start, i + 1)) {
    const from = i + start.length;
    if (one && word !== -1 && from >= at) break;
    if (from >= Math.min(word, next)) {
      if (word < from) word = endOf(ADDRESS, text, from);
      if (next < from) next = text.indexOf('://', from);
      if (next === -1) next = text.length;
      const [before, query = ''] = text.slice(from, Math.min(word, next)).split(/(?=[?#])([^]*)/, 2);
      last = from + lastAt(before + query.split('//', 1)[0]);
    }
    const host = text.slice(from, Math.min(next, endOf(HOST, text, from)));
    const query = host.search(/[?#]/);
    const [, port] = host.replace(IPV6, '').split(/:([^]*)/, 2);
    const scheme = text[from - 3] === ':';
    let stop = lastAt(query === -1 ? host : host.slice(0, query));
    if (stop === -1) stop = lastAt(host);
    if (!scheme) stop = host.indexOf('@');
    else if (stop === -1 && last > from + host.length && port !== undefined && !isPort(port)) stop = last - from;
    const login = text.slice(from, from + stop);
    if (stop < 1 || login === keep) continue;
    i = from + stop - 1;
    const [, fields] = login.split(/[?&;#]([^]*)/, 2);
    const inField = from < at || (scheme && fields?.split(/[&;#]/).at(-1).includes('='));
    if (from >= at) out += `${text.slice(at, from)}(hidden)`;
    at = Math.max(at, inField ? endOf(FIELD, text, from + stop) : from + stop);
  }
  // In a list, each address on its own: a login can hold the sign that ended a field before it.
  const list = (out + text.slice(at)).split(/(?<=[,|])(?=[a-z][a-z\d+.-]*:\/\/)/i);
  return (list.length > 1 ? list.map((address) => hideInText(address, variables)) : list).join('');
}
