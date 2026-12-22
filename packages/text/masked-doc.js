// SPDX-License-Identifier: Apache-2.0
// maskDoc: the last step of an importer. Its finished doc and notices go through the shared URL masking
// (url-secret.js). The step only puts (hidden) in the place of something, so what the importer hid stays hidden.

import { urlPasswords } from './url-secret.js';

// A value that only names a variable, or is hidden already: no password to hide.
const VARIABLES = /^(?:#\{[^{}]*\}|\$?\{(?:[A-Z][A-Z\d_]*|[a-z][a-z_.]*)\}|\$(?:[A-Z][A-Z\d_]*|[a-z_]+)|\(hidden\))+[()[\]:;,.]*$/;
// What is hidden already, and the closing } and other signs after it.
const HIDDEN = /^\(hidden\)[()[\]}:;,.]*$/;
// An address with an IPv6 host, up to its first field: scheme and [, host, then ], a port and a path.
const IPV6_START = /:\/\/\[([\da-f:]*:)$/i;
const IPV6_REST = /^([\da-f:.]*)\](?::\d+)?(?:\/[\w./@~+-]*)?\?/i;
// Plain fields, an e-mail address the most a value holds: nothing in them can be a login or an address of its own.
const PLAIN_FIELDS = /^[\w.-]+=[\w.~+-]*(?:@[\w.-]*)?(?:&[\w.-]+=[\w.~+-]*(?:@[\w.-]*)?)*$/;

/** Whether `word` starts as a regular expression does, ^/ or ~^/, with no other path or address in it. */
const startsRegex = (word) => /^~?\^\//.test(word) && !word.includes('://') && !/\|[^\w|]*\//.test(word) && !(word.includes(',') && word.lastIndexOf('/') > word.indexOf(','));

/** Whether `host` is an IPv6 address as the standard writes it. */
function isIpv6(host) {
  try {
    return !!new URL(`http://[${host}]/`);
  } catch {
    return false;
  }
}

// `found`, which begins inside an IPv6 host of `word`, with only its secret fields hidden; undefined when it is
// anything else than the rest of that host, a port, a path and plain fields.
function ipv6Fields(word, found) {
  const first = IPV6_START.exec(word)?.[1];
  const rest = first === undefined ? null : IPV6_REST.exec(found);
  if (!rest || !PLAIN_FIELDS.test(found.slice(rest[0].length)) || !isIpv6(first + rest[1])) return undefined;
  let out = '';
  let at = 0;
  for (const { start, end } of urlPasswords(found)) {
    out += `${found.slice(at, start)}(hidden)`;
    at = end;
  }
  return out + found.slice(at);
}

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
  let inRegex = false;
  for (const { start, end } of urlPasswords(text)) {
    // Not a name=value outside an address, nor an IPv6 host's own colon. Read once, from the find before.
    const before = text.slice(from, start);
    const space = before.search(/[\s"'`<>][^\s"'`<>]*$/);
    const word = before.slice(space + 1);
    inAddress = (space === -1 && inAddress) || word.includes('://') || (word.includes('/') && word.lastIndexOf('?') > word.indexOf('/'));
    // Something hidden in the word, a / or an @ ends the exception: the rest of the word is read as before.
    inRegex = (space === -1 && from > 0 ? inRegex && !word.includes('/') : startsRegex(word)) && !word.includes('(hidden)');
    from = end;
    const found = text.slice(start, end);
    inRegex &&= !/[/:@]/.test(found);
    if (!inAddress || inRegex || HIDDEN.test(found) || VARIABLES.test(found) || variables?.test(found) || (/:\/\/\[[\da-f]*:$/i.test(word) && found.includes(']') && !urlPasswords(found).length)) continue;
    out += text.slice(at, start) + (ipv6Fields(word, found) ?? '(hidden)');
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
