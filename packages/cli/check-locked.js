// SPDX-License-Identifier: Apache-2.0
// check --locked-changed <ref>: of the docs a check reads, each changed or renamed since the merge base of <ref> and
// HEAD (renames followed) is held against itself at that commit. Its blocks are paired as diff pairs them, and each
// block locked there (locked: true) whose content now differs, or that is gone, is an error, so approved wording
// cannot change silently in a pull request. Content is compared as diff compares it: key order and layout are not
// changes, and the lock itself is not content, so a block unlocked with no other edit is not reported.

import path from 'node:path';
import { eachBlock } from './block-walk.js';
import { changes } from './check-affected.js';
import { git, mergeBase } from './changed-docs.js';
import { matchBlocks } from './diff-match.js';
import { canon, isMap } from './diff-shared.js';
import { shown } from './words.js';

const WORDS = 8;
const NOT_WORDS = new Set(['id', 'type', 'locked', 'href', 'src', 'url', 'language', 'lang', 'level', 'style']);
const blocksOf = (doc) => (Array.isArray(doc) ? doc : isMap(doc) && Array.isArray(doc.blocks) ? doc.blocks : []);

/** Every block of `doc`, nested ones too, as { block, path }, in document order. */
function flat(doc) {
  const out = [];
  eachBlock(blocksOf(doc), (block, at) => void out.push({ block, path: at }));
  return out;
}

/** A block's content as diff compares it: canonical JSON with its own lock left out. */
function contentOf(block) {
  const rest = { ...block };
  delete rest.locked;
  return canon(rest);
}

/** The first words of a block's text, quoted, "…" when there are more. */
export function firstWords(block) {
  const words = [];
  const stack = [block];
  while (stack.length && words.length <= WORDS) {
    const v = stack.pop();
    if (typeof v === 'string') {
      for (const w of v.split(/\s+/)) if (w && words.length <= WORDS) words.push(w);
    } else if (Array.isArray(v)) for (let i = v.length - 1; i >= 0; i--) stack.push(v[i]);
    else if (isMap(v)) for (const k of Object.keys(v).reverse()) if (!NOT_WORDS.has(k)) stack.push(v[k]);
  }
  return words.length ? `"${words.slice(0, WORDS).join(' ')}${words.length > WORDS ? '…' : ''}"` : '(no words)';
}

/** The reason meta.locks gives a block, keyed by its id or as a list of { id, reason }; undefined when none. */
function reasonOf(doc, block) {
  const locks = isMap(doc) && isMap(doc.meta) ? doc.meta.locks : undefined;
  if (typeof block.id !== 'string') return undefined;
  const entry = Array.isArray(locks) ? locks.find((l) => isMap(l) && l.id === block.id) : isMap(locks) ? locks[block.id] : undefined;
  const reason = typeof entry === 'string' ? entry : isMap(entry) ? entry.reason : undefined;
  return typeof reason === 'string' && reason.trim() ? reason.trim() : undefined;
}

/** The rows for one doc: `then` its doc at the ref, `now` its doc now, `name` the name shown. */
export function lockedRows(name, then, now, ref) {
  const a = flat(then);
  const b = flat(now);
  const to = new Map(matchBlocks(a.map((x) => x.block), b.map((x) => x.block)));
  const rows = [];
  a.forEach(({ block, path: at }, i) => {
    if (block.locked !== true) return;
    const reason = reasonOf(then, block);
    const row = (what, where) => rows.push({ file: name, check: 'locked', rule: 'locked-changed', path: where, severity: 'error', message: `locked block ${what} since ${shown(ref)}: ${firstWords(block)}${reason ? ` (locked: ${reason})` : ''}` });
    if (!to.has(i)) return row('removed', at);
    const pair = b[to.get(i)];
    if (contentOf(pair.block) === contentOf(block)) return;
    row(pair.block.locked === true ? 'changed' : 'unlocked and changed', pair.path);
  });
  return rows;
}

/**
 * The --locked-changed rows of `docs` ({ file, name, doc }, as check read them): { rows } or { error } in plain
 * words outside a git checkout or for an unknown ref. A doc that was not at the ref, or not JSON there, has no lock to keep.
 */
export function lockedChanged(ref, docs) {
  if (git(['rev-parse', '--is-inside-work-tree']).stdout?.toString().trim() !== 'true') return { error: '--locked-changed needs a git checkout, and this folder is not in one' };
  const base = mergeBase(ref);
  if (base === undefined) return { error: `--locked-changed ${shown(ref)}: no such commit in this checkout` };
  const top = git(['rev-parse', '--show-toplevel']).stdout.toString('utf8').replace(/\n$/, '');
  const listed = changes(base, [], top);
  if (!listed) return { error: `--locked-changed ${shown(ref)}: git diff failed` };
  const from = new Map(listed.filter((r) => r.status === 'M' || r.status === 'R').map((r) => [r.file, r.from ?? r.file]));
  const rows = [];
  for (const d of docs) {
    const old = from.get(path.resolve(d.file));
    if (old === undefined) continue;
    const blob = git(['show', `${base}:${path.relative(top, old).split(path.sep).join('/')}`]);
    if (blob.status !== 0) continue;
    let then;
    try {
      then = JSON.parse(blob.stdout.toString('utf8').replace(/^﻿/, ''));
    } catch {
      continue;
    }
    for (const r of lockedRows(d.name, then, d.doc, ref)) rows.push(r);
  }
  return { rows };
}
