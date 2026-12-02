// SPDX-License-Identifier: Apache-2.0
// `portable-doc lsp`: a Language Server Protocol server over a byte stream, framed with
// Content-Length headers. An open .json doc gets diagnostics as it is typed: bad JSON at its
// place, every validate error as an Error and every lint problem as a Warning, at its block.
// Hover on a block's "type" value shows that type's fields as `portable-doc types <type>` does.
// Code actions, completion and the outline live beside it: lsp-actions.js, lsp-complete.js, lsp-symbols.js.

import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { validate } from '@portable-doc/validate';
import { pointerOffsets } from './check-sarif.js';
import { readConfig, withLint } from './config.js';
import { errorOffset } from './json.js';
import { ignored, lint, maxWords, only } from './commands/lint.js';
import { detailText, typeDetail } from './commands/types.js';
import { isRenderable } from './shared.js';
import { codeActions } from './lsp-actions.js';
import { completion } from './lsp-complete.js';
import { documentSymbols } from './lsp-symbols.js';

const ERROR = 1;
const WARNING = 2;
const CAPABILITIES = { textDocumentSync: 1, hoverProvider: true, codeActionProvider: { codeActionKinds: ['quickfix', 'source.fixAll'] }, completionProvider: { triggerCharacters: ['"'] }, documentSymbolProvider: true };

/** Each message in a Content-Length framed byte stream, parsed; `onMessage` is called with each in order. */
export function framer(onMessage) {
  let buffer = Buffer.alloc(0);
  return (chunk) => {
    buffer = Buffer.concat([buffer, chunk]);
    for (;;) {
      const end = buffer.indexOf('\r\n\r\n');
      if (end === -1) return;
      const length = Number(/content-length:\s*(\d+)/i.exec(buffer.subarray(0, end).toString('ascii'))?.[1]);
      if (!Number.isInteger(length)) {
        buffer = buffer.subarray(end + 4);
        continue;
      }
      if (buffer.length < end + 4 + length) return;
      const body = buffer.subarray(end + 4, end + 4 + length).toString('utf8');
      buffer = buffer.subarray(end + 4 + length);
      let message;
      try {
        message = JSON.parse(body);
      } catch {
        continue;
      }
      onMessage(message);
    }
  };
}

/** A message as a Content-Length framed string. */
export const frame = (message) => {
  const body = JSON.stringify(message);
  return `Content-Length: ${Buffer.byteLength(body, 'utf8')}\r\n\r\n${body}`;
};

export const lineStarts = (text) => {
  const starts = [0];
  for (const m of text.matchAll(/\r\n|\r|\n/g)) starts.push(m.index + m[0].length);
  return starts;
};

/** An offset as an LSP position: 0-based line, and character in UTF-16 units, as LSP counts by default. */
export function positionAt(starts, offset) {
  let line = starts.length - 1;
  while (line > 0 && starts[line] > offset) line--;
  return { line, character: offset - starts[line] };
}

/** The offset just past the object, array or string that starts at `start` in `text`. */
export function valueEnd(text, start) {
  let depth = 0;
  let i = start;
  do {
    const c = text[i];
    if (c === '"') {
      i++;
      while (i < text.length && text[i] !== '"') i += text[i] === '\\' ? 2 : 1;
    } else if (c === '{' || c === '[') depth++;
    else if (c === '}' || c === ']') depth--;
    i++;
  } while (depth > 0 && i < text.length);
  return Math.min(i, text.length);
}

/** The range from `offset` to the end of its line. */
function rangeAt(text, starts, offset) {
  const start = positionAt(starts, offset);
  const next = starts[start.line + 1] ?? text.length + 1;
  const end = /\r\n$/.test(text.slice(0, next)) ? next - 2 : next - 1;
  return { start, end: positionAt(starts, Math.max(offset, Math.min(end, text.length))) };
}

/** The lint choices of the portable-doc.json above `file` (none for a bad one), as lint reads them. */
export function lintOptions(file) {
  try {
    const o = withLint({}, file ? readConfig(path.dirname(file)) : null);
    return { ignore: o.only !== undefined ? only(o.only) : ignored(o.ignore), maxWords: maxWords(o.maxWords), terms: o.terms };
  } catch {
    return { ignore: new Set(), maxWords: maxWords(undefined), terms: undefined };
  }
}

const fileOf = (uri) => {
  try {
    return uri.startsWith('file:') ? fileURLToPath(uri) : null;
  } catch {
    return null;
  }
};

/**
 * The diagnostics of a doc's text: bad JSON, validate errors and lint warnings, each with data.path, the
 * pointer in the text of the place it names (a lint block path without /blocks in a bare array). A file that is not a doc gets none.
 */
export function diagnostics(text, file) {
  const starts = lineStarts(text);
  const body = text.replace(/^﻿/, '');
  const shift = text.length - body.length;
  let doc;
  try {
    doc = JSON.parse(body);
  } catch (error) {
    const at = errorOffset(body);
    const what = at === null ? error.message : at < body.length ? `unexpected ${JSON.stringify(body[at])}` : 'the text ends too early';
    const start = positionAt(starts, (at ?? 0) + shift);
    return [{ range: { start, end: { line: start.line, character: start.character + 1 } }, severity: ERROR, source: 'portable-doc', code: 'json', message: `bad JSON: ${what}` }];
  }
  if (!isRenderable(doc)) return [];
  const at = pointerOffsets(body);
  // Lint names blocks /blocks/N; a doc that is a bare blocks array has them at /N.
  const inText = (pointer) => (Array.isArray(doc) && pointer.startsWith('/blocks') ? pointer.slice('/blocks'.length) : pointer);
  const place = (pointer) => {
    let p = inText(pointer);
    while (p !== '' && !at.has(p)) p = p.slice(0, p.lastIndexOf('/'));
    return rangeAt(text, starts, (at.get(p) ?? 0) + shift);
  };
  const result = validate(doc);
  const errors = result.ok ? [] : result.errors.map((e) => ({ range: place(e.path), severity: ERROR, source: 'portable-doc', code: e.code, message: e.message, data: { path: inText(e.path) } }));
  const o = lintOptions(file);
  const warnings = lint(Array.isArray(doc) ? doc : doc.blocks, o)
    .filter((p) => !o.ignore.has(p.rule))
    .map((p) => ({ range: place(p.path), severity: WARNING, source: 'portable-doc', code: p.rule, message: p.message, data: { path: inText(p.path) } }));
  return [...errors, ...warnings];
}

/** The hover for `position` in `text`: a type's fields when it is on the value of a "type" key, else null. */
export function hover(text, position) {
  const starts = lineStarts(text);
  const offset = (starts[position.line] ?? text.length) + position.character;
  const line = text.slice(starts[position.line] ?? text.length, starts[position.line + 1] ?? text.length);
  for (const m of line.matchAll(/"type"\s*:\s*("(?:[^"\\]|\\.)*")/g)) {
    const from = (starts[position.line] ?? 0) + m.index + m[0].length - m[1].length;
    if (offset < from || offset > from + m[1].length) continue;
    let type;
    try {
      type = JSON.parse(m[1]);
    } catch {
      return null;
    }
    const detail = typeDetail(type);
    if (!detail) return null;
    return { contents: { kind: 'markdown', value: `\`\`\`text\n${detailText(detail)}\`\`\`` }, range: { start: positionAt(starts, from), end: positionAt(starts, from + m[1].length) } };
  }
  return null;
}

/**
 * A server: feed it each incoming chunk with `receive`; `send(text)` writes a framed message out.
 * `done` resolves to the exit code on the exit notification: 0 after shutdown, 1 without.
 */
export function server(send, version) {
  const docs = new Map();
  let shutdown = false;
  let finish;
  const done = new Promise((resolve) => (finish = resolve));
  const reply = (id, result) => send(frame({ jsonrpc: '2.0', id, result }));
  const publish = (uri, list) => send(frame({ jsonrpc: '2.0', method: 'textDocument/publishDiagnostics', params: { uri, diagnostics: list } }));
  const check = (uri) => {
    if (!/\.json$/i.test(new URL(uri).pathname)) return;
    publish(uri, diagnostics(docs.get(uri), fileOf(uri)));
  };
  const withText = (p, answer) => {
    const text = docs.get(p.textDocument?.uri);
    return text === undefined ? null : answer(text, p.textDocument.uri);
  };
  const handle = (m) => {
    const p = m.params ?? {};
    switch (m.method) {
      case 'initialize':
        return reply(m.id, { capabilities: CAPABILITIES, serverInfo: { name: 'portable-doc', version } });
      case 'shutdown':
        shutdown = true;
        return reply(m.id, null);
      case 'exit':
        return finish(shutdown ? 0 : 1);
      case 'textDocument/didOpen':
        docs.set(p.textDocument.uri, p.textDocument.text);
        return check(p.textDocument.uri);
      case 'textDocument/didChange': {
        const last = p.contentChanges?.at(-1);
        if (typeof last?.text !== 'string') return;
        docs.set(p.textDocument.uri, last.text);
        return check(p.textDocument.uri);
      }
      case 'textDocument/didClose':
        docs.delete(p.textDocument.uri);
        return publish(p.textDocument.uri, []);
      case 'textDocument/hover': {
        const text = docs.get(p.textDocument?.uri);
        return reply(m.id, text === undefined ? null : hover(text, p.position));
      }
      case 'textDocument/codeAction':
        return reply(m.id, withText(p, (text, uri) => codeActions(text, uri, fileOf(uri), p.range, p.context?.only)));
      case 'textDocument/completion':
        return reply(m.id, withText(p, (text) => completion(text, p.position)));
      case 'textDocument/documentSymbol':
        return reply(m.id, withText(p, (text) => documentSymbols(text)));
      default:
        if (m.id !== undefined && m.method !== undefined) send(frame({ jsonrpc: '2.0', id: m.id, error: { code: -32601, message: `${m.method} is not handled` } }));
    }
  };
  const receive = framer((m) => {
    try {
      handle(m);
    } catch (error) {
      if (m.id !== undefined) send(frame({ jsonrpc: '2.0', id: m.id, error: { code: -32603, message: String(error?.message ?? error) } }));
    }
  });
  return { receive, done, end: () => finish(shutdown ? 0 : 1) };
}
