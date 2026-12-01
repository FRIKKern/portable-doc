// SPDX-License-Identifier: Apache-2.0
// `portable-doc set --type`: change fields on every block of one type, nested ones too, across files and folders.

import fs from 'node:fs';
import { validate } from '@portable-doc/validate';
import { eachBlock } from './block-walk.js';
import { isFolder, jsonFiles } from './check.js';
import { lossyAt } from './json.js';
import { UsageError, closest, errorLine, isRenderable, jsonText, moreLine, parseDoc, read, writeWords } from './shared.js';
import { listTypes } from './commands/types.js';
import { shown } from './words.js';

const valueText = (v) => (v === undefined ? '(none)' : shown(JSON.stringify(v)));

/** Throws UsageError, naming the nearest type, when `type` is no block type or alias. */
function knownType(type) {
  const { blocks, aliases } = listTypes();
  const known = [];
  for (const t of blocks) known.push(t.type);
  for (const t of aliases) known.push(t.type);
  if (known.includes(type)) return;
  const near = closest(type, known);
  throw new UsageError(`unknown block type "${shown(type)}"\n${near === undefined ? 'Run "portable-doc types" for the list.' : `Did you mean ${near}?`}`);
}

/**
 * Set `changes` ([{ key, value }], value undefined removes) on every block of `type` in each of `paths`
 * (folders read every .json under them). Lists each change; with `write`, rewrites each changed doc that
 * still validates. Exit 0 nothing left to change, 1 changes listed or a doc refused, 2 a file failed.
 */
export async function setType(type, paths, changes, { write }, io) {
  knownType(type);
  if (!paths.length) throw new UsageError('give at least one file or folder');
  if (paths.includes('-')) throw new UsageError('--type reads files and folders, not stdin');
  const files = paths.flatMap((f) => (isFolder(f) ? jsonFiles(f) : [f]));
  let code = 0;
  const worst = (c) => void (code = Math.max(code, c));
  for (const file of files) {
    const raw = await read(file, io);
    const input = raw.failure ? raw : parseDoc(raw.name, raw.text);
    if (input.failure) {
      io.stderr(`${input.name}: ${input.failure.message}\n`);
      worst(2);
      continue;
    }
    if (!isRenderable(input.doc)) {
      io.stderr(`${input.name}: not a doc: a blocks array or { "blocks": [...] }\n`);
      worst(2);
      continue;
    }
    // Every block of the type first, so a change of type does not change which blocks the walk opens.
    const hits = [];
    eachBlock(Array.isArray(input.doc) ? input.doc : input.doc.blocks, (b, path) => {
      if (b.type === type) hits.push({ block: b, path });
    });
    const lines = [];
    for (const { block, path } of hits) {
      for (const { key, value } of changes) {
        const old = Object.hasOwn(block, key) ? block[key] : undefined;
        if (JSON.stringify(old) === JSON.stringify(value)) continue;
        lines.push(`${input.name}  ${shown(path)}  ${shown(key)}: ${valueText(old)} -> ${valueText(value)}\n`);
        if (value === undefined) delete block[key];
        // defineProperty, so a key such as __proto__ is an own field, as JSON.parse makes it.
        else Object.defineProperty(block, key, { value, enumerable: true, writable: true, configurable: true });
      }
    }
    if (!lines.length) continue;
    const result = validate(input.doc);
    if (!result.ok) {
      io.stderr(result.errors.map((e) => `${errorLine(input.name, e)}\n`).join('') + moreLine(input.name, result.more));
      io.stderr(`${input.name}: not changed, the doc would not validate\n`);
      worst(1);
      continue;
    }
    io.stdout(lines.join(''));
    if (!write) {
      worst(1);
      continue;
    }
    // A doc whose keys or numbers JSON.parse would not keep as written is refused, as format refuses it.
    const lossy = lossyAt(raw.text);
    if (lossy) {
      io.stderr(`${input.name}: ${shown(`left as it is, as a rewrite would change a value at line ${lossy.line}, column ${lossy.column}: ${lossy.message}`)}\n`);
      worst(2);
      continue;
    }
    try {
      fs.writeFileSync(file, jsonText(input.doc));
    } catch (error) {
      io.stderr(`${input.name}: cannot write: ${writeWords(error)}\n`);
      worst(2);
    }
  }
  return code;
}
