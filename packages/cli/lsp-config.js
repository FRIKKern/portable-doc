// SPDX-License-Identifier: Apache-2.0
// portable-doc.json open in `portable-doc lsp`: the config reader runs on its text at each change, and its
// error is published at the key it names (an unknown name with the closest allowed one). A file of 1 MiB or more is not read.

import path from 'node:path';
import { pointerOffsets } from './check-sarif.js';
import { CONFIG_FILE, parseConfig } from './config.js';
import { lineStarts, positionAt, rangeAt } from './lsp-text.js';

export { configCompletion, configHover } from './lsp-config-hover.js';

/** The most bytes of portable-doc.json the server reads; a bigger one gets no diagnostics. */
export const CONFIG_MAX = 1024 * 1024;

/** Whether `file` is a portable-doc.json. */
export const isConfig = (file) => typeof file === 'string' && path.basename(file) === CONFIG_FILE;

const pointerOf = (at) => at.map((part) => `/${String(part).replace(/~/g, '~0').replace(/\//g, '~1')}`).join('');

/**
 * The diagnostics of a portable-doc.json whose JSON parsed as `data`: none when the reader takes it, else
 * one Error at the key (or list item) the reader's error names. `body` is the text without its BOM, `shift` the BOM's length.
 */
export function configDiagnostics(data, text, body, shift, file) {
  try {
    parseConfig(data, CONFIG_FILE, file);
    return [];
  } catch (error) {
    if (!Array.isArray(error.at)) return [];
    const starts = lineStarts(text);
    const offsets = pointerOffsets(body);
    let at = error.at;
    while (at.length && !offsets.has(pointerOf(at))) at = at.slice(0, -1);
    const value = offsets.get(pointerOf(at)) ?? 0;
    const key = at.at(-1);
    // A key's range is the quoted key before its value; a list item's, or the root's, runs from the value to its line's end.
    const quoted = typeof key === 'string' ? JSON.stringify(key) : null;
    const from = quoted === null ? -1 : body.lastIndexOf(quoted, value);
    const range = from === -1 ? rangeAt(text, starts, value + shift) : { start: positionAt(starts, from + shift), end: positionAt(starts, from + shift + quoted.length) };
    const message = error.message.slice(`${CONFIG_FILE}: `.length) + (error.near === undefined ? '' : ` (did you mean ${error.near}?)`);
    return [{ range, severity: 1, source: 'portable-doc', code: 'config', message }];
  }
}
