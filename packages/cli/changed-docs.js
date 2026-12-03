// SPDX-License-Identifier: Apache-2.0
// The git side of `--staged` and `--since` (validate, check, format, toc): which .json docs changed, and their text.

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { UsageError, parseDoc, readWords, utf8Text } from './shared.js';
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

/** A file's doc: { name, doc } or { name, failure }. */
const asDoc = (f) => (f.failure ? { name: f.name, failure: f.failure } : docFrom(f.name, f.bytes));

/** The merge base of `ref` and HEAD, a commit, or undefined for an unknown ref (check --staged --new-since's too). */
export function mergeBase(ref) {
  if (!ref.trim() || ref.startsWith('-')) return undefined;
  const base = git(['merge-base', ref, 'HEAD']);
  return base.status === 0 ? base.stdout.toString('utf8').trim() : undefined;
}

/**
 * The .json files under `pathspecs` added, copied, modified or renamed since the merge base of
 * `ref` and HEAD, uncommitted edits included, each read from the working tree.
 * { files: [{ name, file, bytes } or { name, file, failure }], base } on success, `file` the path from
 * the current folder and `base` the merge base's commit; { error } with plain words outside a git checkout or for an unknown ref.
 */
export function changedFiles(ref, pathspecs) {
  if (!insideCheckout()) return { error: '--since needs a git checkout, and this folder is not in one' };
  const commit = mergeBase(ref);
  if (commit === undefined) return { error: `--since ${shown(ref)}: no such commit in this checkout` };
  const top = topOfCheckout();
  // One diff from the merge base to the working tree: committed and uncommitted edits alike,
  // and a doc deleted since is left out rather than failing to read.
  const listed = git(['diff', '--name-only', '--diff-filter=ACMR', '-z', commit, '--', ...pathspecs]);
  if (listed.status !== 0) return { error: `--since ${shown(ref)}: git diff failed` };
  const paths = listed.stdout.toString('utf8').split('\0').filter((p) => p.endsWith('.json'));
  const files = paths.map((p) => {
    const name = fromHere(top, p);
    const file = path.relative(process.cwd(), path.join(top, p));
    try {
      return { name, file, bytes: fs.readFileSync(path.join(top, p)) };
    } catch (error) {
      return { name, file, failure: { kind: 'read', message: readWords(error) } };
    }
  });
  return { files, base: commit };
}

/** changedFiles as docs: { docs: [{ name, doc } or { name, failure }], base }, or { error }. */
export function changedDocs(ref, pathspecs) {
  const got = changedFiles(ref, pathspecs);
  return got.error ? got : { docs: got.files.map(asDoc), base: got.base };
}

/**
 * The staged .json files under `pathspecs`, each read from the index: { name, file, bytes } or
 * { name, file, failure }, `file` the working-tree path from the current folder; null outside a git checkout.
 */
export function stagedFiles(pathspecs) {
  if (!insideCheckout()) return null;
  const listed = git(['diff', '--cached', '--name-only', '--diff-filter=ACMR', '-z', '--', ...pathspecs]);
  if (listed.status !== 0) return null;
  const paths = listed.stdout.toString('utf8').split('\0').filter((p) => p.endsWith('.json'));
  const top = topOfCheckout();
  return paths.map((p) => {
    const name = fromHere(top, p);
    const file = path.relative(process.cwd(), path.join(top, p));
    // Paths from diff are relative to the top of the checkout, as ":path" is.
    const blob = git(['show', `:${p}`]);
    if (blob.status !== 0) return { name, file, failure: { kind: 'read', message: 'cannot be read from the git index' } };
    return { name, file, bytes: blob.stdout };
  });
}

/** The staged .json docs under `pathspecs`, read from the index: { name, doc } or { name, failure }; null outside a git checkout. */
export function stagedDocs(pathspecs) {
  const files = stagedFiles(pathspecs);
  return files && files.map(asDoc);
}

/**
 * For format and toc: the files --staged or --since picks, { files } or { error } in plain words.
 * --staged files carry their index bytes; --since ones their working-tree bytes.
 */
export function pickedFiles(opts, pathspecs) {
  if (opts.staged && opts.since !== undefined) throw new UsageError('--since and --staged cannot be used together');
  if (opts.since !== undefined) return changedFiles(opts.since, pathspecs);
  const files = stagedFiles(pathspecs);
  return files ? { files } : { error: '--staged needs a git checkout, and this folder is not in one' };
}
