// SPDX-License-Identifier: Apache-2.0
// MCP check's before: the doc as it was, so only the problems an edit added are reported, as check
// --new-since does against a git ref. Problems are compared by check's own fingerprint (check-gitlab.js),
// each block taken back to where it was by diff's block match, so a moved block keeps its old problems.

import { fingerprints } from '../cli/check-gitlab.js';
import { asDoc } from '../cli/diff-core.js';
import { matchBlocks } from '../cli/diff-match.js';

// Both docs are fingerprinted as this one file, as --new-since fingerprints a doc and its old self as one file.
const FILE = 'doc.json';
const NO_SOURCES = new Map();

// A problem's path with its top-level block's index swapped by `swap` (null when that block has no partner);
// a path outside the blocks as it is. '/3/…' and '/blocks/3/…' both become '#3/…', so a bare array and a doc compare alike.
function placed(path, swap) {
  const top = /^\/(?:blocks\/)?(\d+)(?=\/|$)/.exec(path);
  if (!top) return path;
  const at = swap(Number(top[1]));
  return at === undefined ? null : `#${at}${path.slice(top[0].length)}`;
}

/**
 * `problems` (check's rows on `doc`) held against `old` (the same checks' rows on `before`): { kept, existing }.
 * A problem is existing when its fingerprint, its block taken back to `before` by diff's block match, is among
 * `old`'s; one in a block `before` lacks is new.
 */
export function newSince(problems, old, before, doc) {
  const then = asDoc(before).blocks;
  const back = new Map(matchBlocks(then, asDoc(doc).blocks).map(([i, j]) => [j, i]));
  const was = new Set(fingerprints(old.map((p) => ({ ...p, file: FILE, path: placed(p.path, (i) => i) })), NO_SOURCES));
  const moved = problems.map((p) => ({ ...p, file: FILE, path: placed(p.path, (j) => back.get(j)) }));
  const paired = moved.filter((p) => p.path !== null);
  const prints = fingerprints(paired, NO_SOURCES);
  const seen = new Set(paired.filter((p, i) => was.has(prints[i])));
  const kept = problems.filter((p, i) => !seen.has(moved[i]));
  return { kept, existing: problems.length - kept.length };
}
