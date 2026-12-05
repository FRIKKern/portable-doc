// SPDX-License-Identifier: Apache-2.0
// `portable-doc diff --as-block <old> <new>`: the change between two files, or two code blocks named
// doc.json#block-id, as a diff block (diff-block.js), printed as JSON or, with --into and --after,
// inserted into a doc after a block and written as format writes it.

import fs from 'node:fs';
import path from 'node:path';
import { validate } from '@portable-doc/validate';
import { codeOf, diffBlock, holderOf, languageOf, tally } from './diff-block.js';
import { MAX_LINES } from './diff-text.js';
import { eachBlock } from './block-walk.js';
import { lossyAt } from './json.js';
import { UsageError, closest, errorLine, isRenderable, jsonText, moreLine, parseDoc, readUtf8, readWords, writeWords } from './shared.js';
import { shown } from './words.js';

const MODES = ['json', 'markdown', 'stat', 'text', 'html', 'git', 'outline', 'ignoreIds', 'outputs', 'output', 'rev'];
const FLAG = { ignoreIds: 'ignore-ids', output: 'o' };

/** The usage errors of --as-block and the flags that go with it only. */
export function checkAsBlock(files, opts) {
  if (!opts.asBlock) {
    const alone = ['language', 'into', 'after'].find((k) => opts[k] !== undefined);
    if (alone) throw new UsageError(`--${alone} goes with --as-block`);
    return;
  }
  const other = MODES.find((k) => opts[k] !== undefined);
  if (other) throw new UsageError(`--as-block cannot go with ${FLAG[other] === 'o' ? '-o' : `--${FLAG[other] ?? other}`}`);
  if (files.length !== 2) throw new UsageError('--as-block takes two sides: files, or doc.json#block-id code blocks');
  if (files.includes('-')) throw new UsageError('--as-block reads files, not stdin');
  if ((opts.into === undefined) !== (opts.after === undefined)) throw new UsageError(opts.into === undefined ? '--after goes with --into' : '--into needs --after <block-id>');
}

/** A path inside the folder the command runs in, else null. */
function inside(file) {
  const rel = path.relative(process.cwd(), path.resolve(file));
  return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel) ? rel : null;
}

/** A doc file's { doc, text } or { error }. */
function readDoc(file) {
  let text;
  try {
    text = readUtf8(file);
  } catch (error) {
    return { error: readWords(error) };
  }
  const parsed = parseDoc(shown(file), text);
  if (parsed.failure) return { error: parsed.failure.message };
  return isRenderable(parsed.doc) ? { doc: parsed.doc, text } : { error: 'not a doc: a blocks array or { "blocks": [...] }' };
}

/** One side: { name, text, lang } for a file or a doc.json#id code block, or { error }. */
function side(given) {
  const hash = given.lastIndexOf('#');
  const [file, id] = hash > 0 && /\.json$/i.test(given.slice(0, hash)) ? [given.slice(0, hash), given.slice(hash + 1)] : [given, null];
  if (!inside(file)) return { error: `${shown(file)}: not a file inside this folder` };
  if (id === null) {
    try {
      return { name: shown(given), text: readUtf8(file).replace(/^\uFEFF/, ''), lang: languageOf(file) };
    } catch (error) {
      return { error: `${shown(file)}: ${readWords(error)}` };
    }
  }
  const read = readDoc(file);
  if (read.error) return { error: `${shown(file)}: ${read.error}` };
  const { block, near } = getBlock(Array.isArray(read.doc) ? read.doc : read.doc.blocks, id);
  if (!block) return { error: `${shown(file)}: no block with id ${shown(id)}${near === undefined ? '' : `; did you mean ${shown(near)}?`}` };
  if (block.type !== 'code') return { error: `${shown(given)}: a ${shown(block.type)} block, not a code block` };
  return { name: shown(given), text: codeOf(block), lang: typeof block.lang === 'string' ? block.lang : '' };
}

/** The block at path or id `key`, with its path; else { near }, the closest id. As get's, without get's format tables. */
function getBlock(blocks, key) {
  const all = [];
  eachBlock(blocks, (block, path) => all.push({ block, path }));
  const hit = all.find((b) => b.path === key) ?? all.find((b) => typeof b.block.id === 'string' && b.block.id === key);
  if (hit) return { block: hit.block, path: hit.path };
  return { near: closest(key, all.map((b) => b.block.id).filter((id) => typeof id === 'string' && id !== '')) };
}

/** Run `diff --as-block`. Resolves to the exit code: 0 written, 1 the doc would not validate, 2 a side or doc that cannot be read. */
export async function runAsBlock(files, opts, io) {
  const sides = files.map(side);
  const failed = sides.filter((s) => s.error);
  if (failed.length) return io.stderr(failed.map((s) => `${s.error}\n`).join('')), 2;
  let made;
  try {
    made = diffBlock(sides[0], sides[1], opts.language ?? (sides[0].lang || sides[1].lang));
  } catch (error) {
    if (error instanceof RangeError) return io.stderr(`--as-block compares at most ${MAX_LINES.toLocaleString('en')} lines a side\n`), 2;
    throw error;
  }
  const said = made.added || made.removed ? `diff block: ${tally(made)}` : 'the two sides are the same: an empty diff block';
  if (opts.into === undefined) return io.stdout(jsonText(made.block)), io.stderr(`${said}\n`), 0;
  const into = readDoc(opts.into);
  if (into.error) return io.stderr(`${shown(opts.into)}: ${into.error}\n`), 2;
  const lossy = lossyAt(into.text);
  if (lossy) return io.stderr(`${shown(opts.into)}: ${shown(`left as it is, as a rewrite would change a value at line ${lossy.line}, column ${lossy.column}: ${lossy.message}`)}\n`), 2;
  const found = getBlock(Array.isArray(into.doc) ? into.doc : into.doc.blocks, opts.after);
  const at = found.block && holderOf(into.doc, found.path);
  if (!at) return io.stderr(`${shown(opts.into)}: no block with id ${shown(opts.after)}${found.near === undefined ? '' : `\nDid you mean ${shown(found.near)}?`}\n`), 2;
  at.holder.splice(at.index + 1, 0, made.block);
  const result = validate(into.doc);
  if (!result.ok) {
    io.stderr(result.errors.map((e) => `${errorLine(shown(opts.into), e)}\n`).join('') + moreLine(shown(opts.into), result.more));
    return io.stderr(`${shown(opts.into)}: not changed, the doc would not validate\n`), 1;
  }
  try {
    fs.writeFileSync(opts.into, jsonText(into.doc));
  } catch (error) {
    return io.stderr(`${shown(opts.into)}: cannot write: ${writeWords(error)}\n`), 2;
  }
  return io.stdout(`${shown(opts.into)}: ${said}, after ${shown(opts.after)}\n`), 0;
}
