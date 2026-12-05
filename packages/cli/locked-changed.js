// SPDX-License-Identifier: Apache-2.0
// check --locked-changed <ref>: each block locked at the merge base of <ref> and HEAD whose content differs now,
// or that is gone, in the docs changed since (renames followed), so approved wording cannot change silently in a
// pull request. Blocks are paired as diff pairs them; key order and whitespace are not changes. git runs without a shell.

import fs from 'node:fs';
import path from 'node:path';
import { MAX_DEPTH } from '@portable-doc/validate';
import { git, mergeBase } from './changed-docs.js';
import { matchBlocks } from './diff-match.js';
import { canon } from './diff-shared.js';
import { lockOf } from './lsp-locked.js';
import { clip, shown } from './words.js';

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const isBlock = (v) => isMap(v) && typeof v.type === 'string';
const blocksOf = (doc) => (Array.isArray(doc) ? doc : isMap(doc) && Array.isArray(doc.blocks) ? doc.blocks : []);

/** Parsed JSON from git's bytes, or null. */
function parsed(bytes) {
  try {
    return JSON.parse(bytes.toString('utf8').replace(/^﻿/, ''));
  } catch {
    return null;
  }
}

/** A block's content as compared: canonical JSON without its locked key. */
const content = (b) => {
  const rest = { ...b };
  delete rest.locked;
  return canon(rest);
};

/** Whether a value holds a locked block anywhere inside, walked without recursion. */
function holdsLocked(value) {
  const stack = [value];
  while (stack.length) {
    const v = stack.pop();
    if (Array.isArray(v)) for (const x of v) stack.push(x);
    else if (isMap(v)) {
      if (v.locked === true && typeof v.type === 'string') return true;
      for (const x of Object.values(v)) stack.push(x);
    }
  }
  return false;
}

/** The first words of a block's text as approved, clipped, for naming it. */
function firstWords(block) {
  const words = [];
  const stack = [block];
  while (stack.length && words.length < 8) {
    const v = stack.pop();
    if (typeof v === 'string') for (const w of v.split(/\s+/).filter(Boolean).slice(0, 8 - words.length)) words.push(w);
    else if (Array.isArray(v)) for (let i = v.length - 1; i >= 0; i--) stack.push(v[i]);
    else if (isMap(v)) {
      const keys = Object.keys(v).filter((k) => !['id', 'type', 'locked', 'href', 'src', 'marks', 'level', 'role'].includes(k));
      for (let i = keys.length - 1; i >= 0; i--) stack.push(v[keys[i]]);
    }
  }
  return clip(words.join(' '), 50);
}

/**
 * The locked blocks of `then` (items { block, path }) changed or gone in `now`: { kind, block, path }, kind
 * 'changed', 'unlocked' (unlocked and changed) or 'removed', `path` the block's place now (at the ref when removed).
 * A block not locked whose pair is found is looked into for locked blocks nested in it.
 */
function compare(then, now, out, depth = 0) {
  if (depth >= MAX_DEPTH) return;
  const pairs = new Map(matchBlocks(then.map((t) => t.block), now.map((n) => n.block)));
  then.forEach((t, i) => {
    const n = pairs.has(i) ? now[pairs.get(i)] : undefined;
    if (t.block.locked === true) {
      if (!n) out.push({ kind: 'removed', block: t.block, path: t.path });
      else if (content(t.block) !== content(n.block)) out.push({ kind: n.block.locked === true ? 'changed' : 'unlocked', block: t.block, path: n.path });
    } else if (n && holdsLocked(t.block)) {
      for (const [k, v] of Object.entries(t.block)) {
        const w = n.block[k];
        if (Array.isArray(v) && v.some(isBlock)) {
          const items = (list, at) => (Array.isArray(list) ? list.map((b, x) => ({ block: b, path: `${at}/${k}/${x}` })).filter((x) => isBlock(x.block)) : []);
          compare(items(v, t.path), items(w, n.path), out, depth + 1);
        } else if (isBlock(v)) compare([{ block: v, path: `${t.path}/${k}` }], isBlock(w) ? [{ block: w, path: `${n.path}/${k}` }] : [], out, depth + 1);
      }
    }
  });
}

const WORDS = { changed: 'changed', unlocked: 'unlocked and changed', removed: 'removed' };
const RULE = { changed: 'locked-changed', unlocked: 'locked-unlocked', removed: 'locked-removed' };

/** The problems one doc's locked blocks make: `then` and `now` the parsed docs (now null when the doc was deleted). */
export function lockedProblems(name, then, now, ref) {
  const items = (doc) => blocksOf(doc).map((b, i) => ({ block: b, path: `${Array.isArray(doc) ? '' : '/blocks'}/${i}` })).filter((x) => isBlock(x.block));
  const out = [];
  compare(items(then), now === null ? [] : items(now), out);
  return out.map((c) => {
    const lock = lockOf(then, c.block) ?? (now === null ? null : lockOf(now, c.block));
    const words = firstWords(c.block);
    const what = `locked ${c.block.type}${words ? ` "${words}"` : ''}`;
    const since = `since ${ref}${c.kind === 'removed' && now === null ? ', with its doc' : ''}`;
    return { file: name, check: 'locked', rule: RULE[c.kind], path: c.path, message: `${what} ${WORDS[c.kind]} ${since}${lock?.reason ? `; locked because: ${lock.reason}` : ''}` };
  });
}

/**
 * The locked-block problems of every .json doc changed, renamed or deleted under `pathspecs` since the merge base
 * of `ref` and HEAD, the working tree as it is now: { problems } in git's order, or { error } in plain words.
 */
export function lockedChanges(ref, pathspecs) {
  if (git(['rev-parse', '--is-inside-work-tree']).stdout?.toString().trim() !== 'true') return { error: '--locked-changed needs a git checkout, and this folder is not in one' };
  const base = mergeBase(ref);
  if (base === undefined) return { error: `--locked-changed ${shown(ref)}: no such commit in this checkout` };
  const top = git(['rev-parse', '--show-toplevel']).stdout.toString('utf8').replace(/\n$/, '');
  const listed = git(['diff', '--name-status', '-M', '--diff-filter=MRD', '-z', base, '--', ...pathspecs]);
  if (listed.status !== 0) return { error: `--locked-changed ${shown(ref)}: git diff failed` };
  const parts = listed.stdout.toString('utf8').split('\0');
  const problems = [];
  for (let i = 0; i < parts.length - 1; ) {
    const status = parts[i++].charAt(0);
    const from = status === 'R' ? parts[i++] : undefined;
    const file = parts[i++];
    if (!file.endsWith('.json')) continue;
    const old = git(['cat-file', 'blob', `${base}:${from ?? file}`]);
    const then = old.status === 0 ? parsed(old.stdout) : null;
    if (then === null || !holdsLocked(blocksOf(then))) continue;
    // The doc now as the working tree holds it; one that cannot be read or parsed is the other checks' to report.
    let now = null;
    if (status !== 'D') {
      try {
        now = parsed(fs.readFileSync(path.join(top, file)));
      } catch {
        continue;
      }
      if (now === null) continue;
    }
    for (const p of lockedProblems(shown(path.relative(process.cwd(), path.join(top, file))), then, now, ref)) problems.push(p);
  }
  return { problems };
}
