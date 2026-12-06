// SPDX-License-Identifier: Apache-2.0
// `portable-doc diff <file> --since-approval`: the old side is the doc at the newest git commit where its
// meta.approval hash matched its own content, found by walking the file's history (renames followed,
// at most MAX_COMMITS commits) with git run directly, no shell. commands/diff.js compares it as usual.

import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { approvalOf, approvalState } from './approval.js';
import { parseJson } from './json.js';
import { utf8Text } from './shared.js';
import { MAX_DOC_BYTES } from './commands/rename.js';

const MAX_COMMITS = 500;
const RS = '\x1e';

// git's stdout as bytes, or null when git fails or is not installed.
function git(args, cwd) {
  try {
    return execFileSync('git', ['-c', 'core.quotePath=false', ...args], { cwd, stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 1 << 30 });
  } catch {
    return null;
  }
}

// { text, doc } of `commit`'s blob at `at` (a path from the repository's root), or null when it is not JSON.
function versionAt(commit, at, dir) {
  const bytes = git(['cat-file', 'blob', `${commit}:${at}`], dir);
  if (bytes === null || bytes.length > MAX_DOC_BYTES) return null;
  try {
    const text = utf8Text(bytes);
    const parsed = parseJson(text.replace(/^\uFEFF/, ''));
    return parsed.ok ? { text, doc: parsed.value } : null;
  } catch {
    return null;
  }
}

/**
 * The text of `file` at the newest commit that holds it approved: { text, short } or { error } in plain words.
 */
export function atApproval(file) {
  const dir = path.dirname(path.resolve(file));
  if (git(['rev-parse', '--is-inside-work-tree'], dir)?.toString().trim() !== 'true') return { error: 'not in a git repository, so --since-approval has no history to read' };
  const out = git(['log', '--follow', '--name-only', `--max-count=${MAX_COMMITS}`, `--format=${RS}%H`, '--', `./${path.basename(file)}`], dir);
  const records = out ? out.toString().split(RS).filter(Boolean) : [];
  if (!records.length) return { error: 'no commit in this repository holds it, so it has no approval to diff from' };
  let at = null; // a commit that names no path (a merge) holds the file under the newer one's path
  let stamped = false;
  for (const record of records) {
    const [commit, ...names] = record.split('\n');
    at = names.find((n) => n !== '') ?? at;
    const version = at === null ? null : versionAt(commit, at, dir);
    if (!version || !approvalOf(version.doc)) continue;
    stamped = true;
    if (approvalState(version.doc).state === 'approved') return { text: version.text, short: commit.slice(0, 7) };
  }
  const read = records.length === MAX_COMMITS ? `its ${MAX_COMMITS} newest commits` : 'its git history';
  return { error: stamped ? `no version in ${read} holds the content its approval was stamped on` : `never approved in ${read}: portable-doc approve <file> --by <name> records one` };
}
