// SPDX-License-Identifier: Apache-2.0
// Blame by block: walk a doc's git history oldest to newest and keep, for each block of the
// newest version, the last commit that changed its content. Blocks are matched between versions
// as diff matches them (./diff-match.js), and compared as canonical JSON, so a commit that only
// re-indents or reorders keys changes nothing. git runs directly, with no shell.

import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { MAX_VALUE_DEPTH, walkDepth } from '@portable-doc/validate';
import { eachBlock } from './block-walk.js';
import { asDoc } from './diff-core.js';
import { matchBlocks } from './diff-match.js';
import { canon } from './diff-shared.js';
import { parseJson } from './json.js';
import { utf8Text } from './shared.js';

const RS = '\x1e';
const US = '\x1f';

/** git's stdout, or null when git fails or is not installed. */
export function git(args, cwd) {
  try {
    return execFileSync('git', ['-c', 'core.quotePath=false', ...args], { cwd, stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 1 << 30 });
  } catch {
    return null;
  }
}

/** The commits that changed `file`, oldest first: [{ commit, short, author, email, date, subject, path }], path from the repository's root. */
export function commits(file, dir) {
  const out = git(['log', '--follow', '--name-only', `--format=${RS}%H${US}%h${US}%an${US}%ae${US}%as${US}%s`, '--', `./${path.basename(file)}`], dir);
  if (out === null) return null;
  let newer = null; // a commit that names no path (a merge) holds the file under the newer row's path
  const rows = out.toString().split(RS).filter(Boolean).map((record) => {
    const [head, ...names] = record.split('\n');
    const [commit, short, author, email, date, subject] = head.split(US);
    newer = names.find((n) => n !== '') ?? newer;
    return { commit, short, author, email, date, subject, path: newer };
  });
  return rows.reverse();
}

/** The file's bytes at a commit, or null where that commit holds no file there. */
export const blobAt = (row, dir) => (row.path === null ? null : git(['cat-file', 'blob', `${row.commit}:${row.path}`], dir));

/** The doc ({ blocks, rest }) in the file at a commit, or null where that commit holds no doc there. */
export function docAt(row, dir) {
  const bytes = blobAt(row, dir);
  return bytes === null ? null : docFrom(bytes);
}

/** The doc ({ blocks, rest }) in a file's bytes, or null where they are not a doc. */
export function docFrom(bytes) {
  let text;
  try {
    text = utf8Text(bytes);
  } catch {
    return null;
  }
  const parsed = parseJson(text.replace(/^﻿/, ''));
  if (!parsed.ok || walkDepth(parsed.value) > MAX_VALUE_DEPTH) return null;
  return asDoc(parsed.value);
}

/** The blocks nested in `block` (not itself), in document order: [{ block, sub }], sub its path inside the block. */
function nestedOf(block) {
  const out = [];
  eachBlock([block], (b, p, depth) => depth > 0 && out.push({ block: b, sub: p.slice('/blocks/0'.length) }));
  return out;
}

/** A block's blame where it matched `a` (with blame `was`) in the version before: `commit` for what differs. */
function carry(a, was, b, commit, deep) {
  if (canon(a) === canon(b)) return was;
  const out = { commit, nested: [] };
  if (!deep) return out;
  const [na, nb] = [nestedOf(a), nestedOf(b)];
  out.nested = nb.map(() => commit);
  for (const [i, j] of matchBlocks(na.map((x) => x.block), nb.map((x) => x.block))) if (canon(na[i].block) === canon(nb[j].block)) out.nested[j] = was.nested[i];
  return out;
}

const fresh = (b, commit, deep) => ({ commit, nested: deep ? nestedOf(b).map(() => commit) : [] });

/**
 * Blame for the newest doc in `versions` ([{ commit, doc }], oldest first; a doc null where that
 * version is not a doc, which is skipped): { blocks, rows }, one row per top-level block, and with
 * `deep` each nested block after its top block, as { path, block, commit }, commit the version's
 * own `commit` value. `null` when no version is a doc.
 */
export function blameVersions(versions, { deep = false } = {}) {
  let prev = null;
  for (const { commit, doc } of versions) {
    if (!doc) continue;
    const blocks = doc.blocks;
    const state = new Array(blocks.length).fill(null);
    if (prev) for (const [i, j] of matchBlocks(prev.blocks, blocks)) state[j] = carry(prev.blocks[i], prev.state[i], blocks[j], commit, deep);
    blocks.forEach((b, j) => (state[j] ??= fresh(b, commit, deep)));
    prev = { blocks, state };
  }
  if (!prev) return null;
  const rows = [];
  prev.blocks.forEach((block, j) => {
    rows.push({ index: j, path: `/blocks/${j}`, block, commit: prev.state[j].commit });
    if (deep) nestedOf(block).forEach(({ block: b, sub }, k) => rows.push({ index: j, path: `/blocks/${j}${sub}`, block: b, commit: prev.state[j].nested[k] }));
  });
  return { blocks: prev.blocks, rows };
}
