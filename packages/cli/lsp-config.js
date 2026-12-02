// SPDX-License-Identifier: Apache-2.0
// portable-doc.json open in `portable-doc lsp`: the config reader (config.js's parseConfig) run on its text as it
// is typed, its error published at the line of the key at fault, so a typo shows before a command fails on it.

import path from 'node:path';
import { pointerOffsets } from './check-sarif.js';
import { CONFIG_FILE, parseConfig } from './config.js';
import { lineStarts, parseText, rangeAt } from './lsp-text.js';

/** The most bytes of an open portable-doc.json the server reads; a bigger one gets no check. */
export const MAX_CONFIG_BYTES = 1024 * 1024;

const ERROR = 1;
const escapeKey = (key) => key.replace(/~/g, '~0').replace(/\//g, '~1');

/** Whether `file` (a path, or null) is a portable-doc.json. */
export const isConfig = (file) => typeof file === 'string' && path.basename(file) === CONFIG_FILE;

/**
 * The config reader's verdict on `text`, the open portable-doc.json at `file`: no diagnostic for a good config
 * or one of 1 MiB and more, else one Error, code "config", at the line of the deepest key the error names
 * (an unknown key with the closest known one). Null when the text is not JSON, which the doc check reports.
 */
export function configDiagnostics(text, file) {
  if (Buffer.byteLength(text, 'utf8') >= MAX_CONFIG_BYTES) return [];
  const parsed = parseText(text);
  if (!parsed) return null;
  try {
    parseConfig(parsed.doc, CONFIG_FILE, file);
    return [];
  } catch (error) {
    if (!Array.isArray(error?.at)) return [];
    const offsets = pointerOffsets(parsed.body);
    let keys = error.at;
    while (keys.length && !offsets.has(keys.map((k) => `/${escapeKey(k)}`).join(''))) keys = keys.slice(0, -1);
    const value = offsets.get(keys.map((k) => `/${escapeKey(k)}`).join('')) ?? 0;
    // The key itself, written just before its value; an array item, or a key written with other escapes, its value.
    const key = keys.length ? parsed.body.lastIndexOf(JSON.stringify(keys.at(-1)), value) : -1;
    const at = key >= 0 && /^"(?:[^"\\]|\\.)*"\s*:\s*$/.test(parsed.body.slice(key, value)) ? key : value;
    const starts = lineStarts(text);
    const message = error.message.slice(`${CONFIG_FILE}: `.length) + (error.near ? `. Did you mean "${error.near}"?` : '');
    return [{ range: rangeAt(text, starts, at + parsed.shift), severity: ERROR, source: 'portable-doc', code: 'config', message }];
  }
}
