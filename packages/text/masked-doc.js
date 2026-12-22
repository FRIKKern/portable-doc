// SPDX-License-Identifier: Apache-2.0
// maskDoc: the last step of an importer. Its finished doc and notices go through the shared URL masking
// (url-secret.js). The step only puts (hidden) in the place of something, so what the importer hid stays hidden.

import { urlPasswords } from './url-secret.js';

// A value that only names a variable, or is hidden already: no password to hide.
const VARIABLES = /^(?:#\{[^{}]*\}|\$?\{(?:[A-Z][A-Z\d_]*|[a-z][a-z_.]*)\}|\$(?:[A-Z][A-Z\d_]*|[a-z_]+)|\(hidden\))+[()[\]{}:;,.]*$/;
// The rest of an IPv6 host whose first : was read as a user's, up to its ]; then a port or the host's end.
const IPV6_REST = /^[\da-f:.]*(?:%[\w.~%-]+)?\](?=(?::[^\s/?#@[\]]*)?(?:[/?#\s"'`<>,|;)}]|$))/i;
// What only a regular expression holds: ^ at its start or in a group, \, [^, .* or .+, and (?.
const REGEX = /(?:^|[~*(|])\^|\\|\[\^|\.[*+]|\(\?/;

/**
 * `text` with the passwords the shared masking (url-secret.js) finds in its addresses shown as (hidden). `variables`
 * matches what else names a variable in the format; `inAddress` says the text goes on from the start of an address.
 */
export function hideInText(text, variables, inAddress = false) {
  // No address, or none with a user or a field in it.
  if (!inAddress && (!text.includes('/') || !(text.includes('@') || (text.includes('=') && /[?&;][\w.%~-]*=/.test(text))))) return text;
  let out = '';
  let at = 0;
  let from = 0;
  let quoted = false; // a ' stands before the address, so the next one ends it; else a ' is a part of it (O'Brien)
  for (const { start, end } of urlPasswords(text)) {
    const found = text.slice(start, end);
    // Not a name=value outside an address. Read once, from the find before.
    const before = text.slice(from, start);
    const space = before.search(/[\s"`<>][^\s"`<>]*$/);
    let word = before.slice(space + 1);
    if (space !== -1 || !inAddress) quoted = !word.includes('://') || word.lastIndexOf("'", word.indexOf('://')) !== -1;
    const quote = quoted ? word.lastIndexOf("'") : -1;
    word = word.slice(quote + 1);
    inAddress = (space === -1 && quote === -1 && inAddress) || word.includes('://') || (word.includes('/') && word.lastIndexOf('?') > word.indexOf('/') && (found.includes('/') || word.includes('(hidden)') || !REGEX.test(word)));
    from = end;
    if (!inAddress || VARIABLES.test(found) || variables?.test(found)) continue;
    // An IPv6 host has a : of its own: it stays, and what comes after it is read on.
    const [, first] = /:\/\/\[([\da-f]*:)$/i.exec(word) ?? [];
    const rest = first === undefined ? '' : IPV6_REST.exec(text.slice(start, end + 1))?.[0] ?? '';
    const host = /::|(?:[^:]*:){7}/.test(first + rest) ? rest.length : 0;
    out += text.slice(at, start) + (host ? found.slice(0, host) + hideInText(found.slice(host), variables, true) : '(hidden)');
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
