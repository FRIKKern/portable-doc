// SPDX-License-Identifier: Apache-2.0
// `portable-doc lsp` on an open portable-doc.json: the config reader run on its text as it is
// typed, its error published at the key it names (an unknown key, a wrong value, a bad rule).

import path from 'node:path';
import { pointerOffsets } from './check-sarif.js';
import { CONFIG_FILE, configFrom } from './config.js';
import { lineStarts, parseText, positionAt, valueEnd } from './lsp-text.js';

/** The most of a config's text checked; a bigger file gets no diagnostics. */
export const MAX_CONFIG_BYTES = 1024 * 1024;

/** Whether `file` is a portable-doc.json, which gets config diagnostics instead of a doc's. */
export const isConfig = (file) => typeof file === 'string' && path.basename(file) === CONFIG_FILE;

const escapeKey = (key) => key.replace(/~/g, '~0').replace(/\//g, '~1');

// The offset of the key whose value starts at `value`: back over the colon to the key's closing
// quote, then to its opening quote (one not escaped); null when the value is not an object member.
function keyBefore(text, value) {
  let i = value - 1;
  while (/\s/.test(text[i] ?? '')) i--;
  if (text[i] !== ':') return null;
  for (i--; /\s/.test(text[i] ?? ''); i--);
  if (text[i] !== '"') return null;
  for (i--; i >= 0; i--) {
    if (text[i] !== '"') continue;
    let slashes = 0;
    while (text[i - 1 - slashes] === '\\') slashes++;
    if (slashes % 2 === 0) return i;
  }
  return null;
}

/** The diagnostics of a portable-doc.json's text: none when the reader takes it, else its one error at its key. Bad JSON is left to `json`. */
export function configDiagnostics(text, file, json) {
  if (Buffer.byteLength(text, 'utf8') > MAX_CONFIG_BYTES) return [];
  const parsed = parseText(text);
  if (!parsed) return json(text);
  const { body, shift } = parsed;
  let what;
  let at;
  try {
    configFrom(text, file);
    return [];
  } catch (error) {
    // Not the reader's refusal (the file's folder is not on disk yet, say): the text itself is fine.
    if (typeof error?.what !== 'string') return [];
    ({ what, at } = error);
  }
  const offsets = pointerOffsets(body);
  let keys = at;
  while (keys.length && !offsets.has(`/${keys.map(escapeKey).join('/')}`)) keys = keys.slice(0, -1);
  const value = offsets.get(keys.length ? `/${keys.map(escapeKey).join('/')}` : '') ?? 0;
  const from = (keys.length ? keyBefore(body, value) : null) ?? value;
  const starts = lineStarts(text);
  return [{ range: { start: positionAt(starts, from + shift), end: positionAt(starts, valueEnd(body, from) + shift) }, severity: 1, source: 'portable-doc', code: 'config', message: what }];
}
