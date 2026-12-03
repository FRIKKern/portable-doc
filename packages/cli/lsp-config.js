// SPDX-License-Identifier: Apache-2.0
// `portable-doc lsp` on an open portable-doc.json: the config reader run on the text as it is
// typed, its one error published at the key it names (an unknown key with the closest one).

import { CONFIG_FILE, parseConfig } from './config.js';
import { errorOffset } from './json.js';
import { lineStarts, positionAt, valueEnd } from './lsp-text.js';
import { pointerOffsets } from './check-sarif.js';
import { closest } from './shared.js';

/** The most a portable-doc.json may hold, in UTF-8 bytes, to be read. */
export const MAX_CONFIG_BYTES = 1024 * 1024;

/** Whether `uri` names a portable-doc.json. */
export const isConfigUri = (uri) => typeof uri === 'string' && (uri.endsWith(`/${CONFIG_FILE}`) || uri === CONFIG_FILE);

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const escapeKey = (key) => key.replace(/~/g, '~0').replace(/\//g, '~1');

/** The pointer in `data` of a dotted config path such as "budget.paths.ref/.docWords": the longest key matching at each level, as far as it goes. */
function pointerOf(data, dotted) {
  let [node, pointer, rest] = [data, '', dotted];
  while (rest !== '' && isMap(node)) {
    const key = Object.keys(node).filter((k) => rest === k || rest.startsWith(`${k}.`)).sort((a, b) => b.length - a.length)[0];
    if (key === undefined) break;
    [node, pointer, rest] = [node[key], `${pointer}/${escapeKey(key)}`, rest.slice(key.length + 1)];
  }
  return { pointer, node };
}

/** The reader's message as { pointer, message }: the key it names, found in `data`, and the closest key for an unknown one. */
function placed(data, message) {
  const unknown = /^unknown key "((?:[^"\\]|\\.)*)"; the (?:\w+ )?keys: (.*)$/.exec(message);
  if (unknown) {
    const near = closest(unknown[1].slice(unknown[1].lastIndexOf('.') + 1), unknown[2].split(', '));
    const said = near === undefined ? message : message.replace(/"; the /, `" (did you mean "${near}"?); the `);
    return { pointer: pointerOf(data, unknown[1]).pointer, message: said };
  }
  const rule = /^unknown rule "((?:[^"\\]|\\.)*)" in (lint\.\w+)/.exec(message);
  if (rule) {
    const { pointer, node } = pointerOf(data, rule[2]);
    const n = Array.isArray(node) ? node.indexOf(rule[1]) : -1;
    return { pointer: n === -1 ? pointer : `${pointer}/${n}`, message };
  }
  const named = /"((?:lint|format|budget|exclude|lsp)(?:\.[^"]*)?)"/.exec(message) ?? /\b(lint\.\w+)/.exec(message);
  return { pointer: named ? pointerOf(data, named[1]).pointer : '', message };
}

/** The range of the key holding the value at `offset` in `text`, or of the value itself when it has no key (an item, the root). */
function keyRange(text, starts, offset) {
  let i = offset - 1;
  while (/\s/.test(text[i] ?? '')) i--;
  if (text[i] === ':') {
    for (i--; /\s/.test(text[i] ?? ''); i--);
    if (text[i] === '"') {
      const end = i + 1;
      for (i--; i >= 0 && !(text[i] === '"' && text[i - 1] !== '\\'); i--);
      if (i >= 0) return { start: positionAt(starts, i), end: positionAt(starts, end) };
    }
  }
  return { start: positionAt(starts, offset), end: positionAt(starts, Math.max(offset + 1, valueEnd(text, offset))) };
}

const diagnostic = (range, code, message) => ({ range, severity: 1, source: 'portable-doc', code, message });

/**
 * The diagnostics of a portable-doc.json's text, `file` its path (for a lint.terms file beside it):
 * bad JSON at its place, or the reader's one error at the key it names, or none. A file over
 * MAX_CONFIG_BYTES gets one Warning saying it is not read.
 */
export function configDiagnostics(text, file = null) {
  const starts = lineStarts(text);
  const top = { start: { line: 0, character: 0 }, end: { line: 0, character: 0 } };
  if (text.length > MAX_CONFIG_BYTES || Buffer.byteLength(text, 'utf8') > MAX_CONFIG_BYTES) return [{ ...diagnostic(top, 'config', `${CONFIG_FILE} is over 1 MB, so it is not read`), severity: 2 }];
  const body = text.replace(/^﻿/, '');
  const shift = text.length - body.length;
  let data;
  try {
    data = JSON.parse(body);
  } catch {
    const at = (errorOffset(body) ?? 0) + shift;
    const start = positionAt(starts, at);
    return [diagnostic({ start, end: { line: start.line, character: start.character + 1 } }, 'json', `bad JSON: ${at - shift < body.length ? `unexpected ${JSON.stringify(body[at - shift])}` : 'the text ends too early'}`)];
  }
  try {
    parseConfig(data, CONFIG_FILE, file);
    return [];
  } catch (error) {
    const said = String(error?.message ?? error).replace(`${CONFIG_FILE}: `, '');
    const { pointer, message } = placed(data, said);
    return [diagnostic(keyRange(text, starts, (pointerOffsets(body).get(pointer) ?? 0) + shift), 'config', message)];
  }
}
