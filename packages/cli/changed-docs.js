// SPDX-License-Identifier: Apache-2.0
// The git side of `validate --staged` and `validate --since`: which .json docs changed, and their text.

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { parseDoc, readWords, utf8Text } from './shared.js';
import { shown } from './words.js';

export const git = (args) => spawnSync('git', args, { maxBuffer: 1 << 30 });

const insideCheckout = () => git(['rev-parse', '--is-inside-work-tree']).stdout?.toString().trim() === 'true';
const topOfCheckout = () => git(['rev-parse', '--show-toplevel']).stdout.toString('utf8').replace(/\n$/, '');
/** A path git gave from the top of the checkout, named from the current folder as a plain validate names it. */
const fromHere = (top, p) => shown(path.relative(process.cwd(), path.join(top, p)));

/** A doc from bytes git or the file system gave: { name, doc } or { name, failure }. */
function docFrom(name, bytes) {
  try {
    return parseDoc(name, utf8Text(bytes).replace(/^﻿/, ''));
  } catch (error) {
    return { name, failure: { kind: 'read', message: readWords(error) } };
  }
}

/**
 * The .json files under `pathspecs` added, copied, modified or renamed since the merge base of
 * `ref` and HEAD, uncommitted edits included, each read from the working tree.
 * { docs } on success, { error } with plain words outside a git checkout or for an unknown ref.
 */
export function changedDocs(ref, pathspecs) {
  if (!insideCheckout()) return { error: '--since needs a git checkout, and this folder is not in one' };
  const unknown = { error: `--since ${shown(ref)}: no such commit in this checkout` };
  if (!ref.trim() || ref.startsWith('-')) return unknown;
  const base = git(['merge-base', ref, 'HEAD']);
  if (base.status !== 0) return unknown;
  const top = topOfCheckout();
  // One diff from the merge base to the working tree: committed and uncommitted edits alike,
  // and a doc deleted since is left out rather than failing to read.
  const listed = git(['diff', '--name-only', '--diff-filter=ACMR', '-z', base.stdout.toString('utf8').trim(), '--', ...pathspecs]);
  if (listed.status !== 0) return { error: `--since ${shown(ref)}: git diff failed` };
  const paths = listed.stdout.toString('utf8').split('\0').filter((p) => p.endsWith('.json'));
  const docs = paths.map((p) => {
    const name = fromHere(top, p);
    let bytes;
    try {
      bytes = fs.readFileSync(path.join(top, p));
    } catch (error) {
      return { name, failure: { kind: 'read', message: readWords(error) } };
    }
    return docFrom(name, bytes);
  });
  return { docs };
}

/** The staged .json files under `pathspecs`, each read from the index: { name, doc } or { name, failure }; null outside a git checkout. */
export function stagedDocs(pathspecs) {
  if (!insideCheckout()) return null;
  const listed = git(['diff', '--cached', '--name-only', '--diff-filter=ACMR', '-z', '--', ...pathspecs]);
  if (listed.status !== 0) return null;
  const paths = listed.stdout.toString('utf8').split('\0').filter((p) => p.endsWith('.json'));
  const top = topOfCheckout();
  return paths.map((p) => {
    const name = fromHere(top, p);
    // Paths from diff are relative to the top of the checkout, as ":path" is.
    const blob = git(['show', `:${p}`]);
    if (blob.status !== 0) return { name, failure: { kind: 'read', message: 'cannot be read from the git index' } };
    return docFrom(name, blob.stdout);
  });
}
