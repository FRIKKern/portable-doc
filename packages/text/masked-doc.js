// SPDX-License-Identifier: Apache-2.0
// maskDoc: the last step of an importer. Its finished doc and notices go through the shared URL masking
// (url-secret.js). The step only puts (hidden) in the place of something, so what the importer hid stays hidden.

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
