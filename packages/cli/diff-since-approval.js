// SPDX-License-Identifier: Apache-2.0
// `portable-doc diff <file> --since-approval`: the old side is the doc as it was at the newest git commit
// where its meta.approval hash matched its content, so an approver reads only what changed since. The
// doc's history is walked with renames followed, at most MAX_COMMITS commits, by running git directly
// (no shell). commands/diff.js compares that version with the file on disk as usual.

import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { approvalOf, approvalState } from './approval.js';
import { jsonFailureText, parseJson } from './json.js';
import { readUtf8, readWords, utf8Text } from './shared.js';
import { shown } from './words.js';

export const MAX_COMMITS = 500;

// git's stdout as bytes, or null when git fails, is not installed or the folder does not exist.
function git(args, cwd) {
  try {
    return execFileSync('git', args, { cwd, stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 1 << 30 });
  } catch {
    return null;
  }
}

// The doc in `text` when it parses and its approval matches its content, else null.
function approvedDoc(text) {
  const parsed = parseJson(text.replace(/^\uFEFF/, ''));
  try {
    return parsed.ok && approvalState(parsed.value).state === 'approved' ? parsed.value : null;
  } catch {
    return null; // nested too deep to hash
  }
}

/**
 * `file` as last approved: { text, ref } with `ref` the commit's short hash, or { error } in plain
 * words: the doc on disk has no approval, it is outside a git repository, or no commit in its
 * history (renames followed, the newest MAX_COMMITS) holds it with a matching approval.
 */
export function lastApproved(file) {
  let current;
  try {
    current = parseJson(readUtf8(file).replace(/^\uFEFF/, ''));
  } catch (error) {
    return { error: readWords(error) };
  }
  if (!current.ok) return { error: `${shown(file)} is not a JSON doc (${jsonFailureText(current)}), so it holds no approval` };
  if (!approvalOf(current.value)) return { error: `${shown(file)} has no approval, so there is no approved version to compare with: portable-doc approve <file> --by <name> records one` };
  const dir = path.dirname(path.resolve(file));
  if (git(['rev-parse', '--is-inside-work-tree'], dir)?.toString().trim() !== 'true') return { error: 'not in a git repository, so --since-approval has no history to read' };
  // -z: "<hash>\0\n<path at that commit>\0" per commit, the path from the repository's root, unquoted.
  const out = git(['log', '--follow', '-z', '--format=%H', '--name-only', `--max-count=${MAX_COMMITS}`, '--', path.basename(file)], dir);
  let commit = null;
  for (const token of (out?.toString() ?? '').split('\0')) {
    // A hash comes bare, a path after a newline, so a path that looks like a hash is still a path.
    if (/^[0-9a-f]{40,64}$/.test(token)) {
      commit = token;
      continue;
    }
    const word = token.slice(1);
    if (!commit || !token.startsWith('\n') || !word) continue;
    // "<commit>:<path>" with no ./ is the path from the root, as git log printed it.
    const bytes = git(['cat-file', 'blob', `${commit}:${word}`], dir);
    let text = null;
    try {
      text = bytes && utf8Text(bytes);
    } catch {}
    if (text !== null && approvedDoc(text)) return { text, ref: commit.slice(0, 12) };
    commit = null;
  }
  return { error: `no commit in ${shown(file)}'s git history (the newest ${MAX_COMMITS}, renames followed) holds it with a matching approval` };
}

export const readme = `### Since the last approval

\`diff policy.json --since-approval\` takes one doc whose \`meta.approval\` is stale (see
\`approve\`) and compares the version that was last approved with the one on
disk, so an approver reviews only the changes. That version is the newest git
commit, of at most 500 with renames followed, where the doc's approval hash
matched its content. It goes with \`--markdown\` and \`--html\` for a review
comment, \`--json\`, \`--stat\`, \`--text\` and \`--ignore-ids\`, not with
\`--rev\`, \`--git\` or stdin. A doc with no approval, or none matching in its
history, exits 2 saying why.`;
