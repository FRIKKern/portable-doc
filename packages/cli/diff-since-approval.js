// SPDX-License-Identifier: Apache-2.0
// `portable-doc diff <file> --since-approval`: the old side is the doc as it was last approved, the newest
// commit in its git history (renames followed, at most MAX_COMMITS back) whose meta.approval hash equals
// the content hash of that version (approval.js). git runs directly, no shell. commands/diff.js compares it with the file on disk.

import fs from 'node:fs';
import path from 'node:path';
import { approvalOf, approvalState } from './approval.js';
import { git } from './diff-rev.js';
import { parseJson } from './json.js';
import { utf8Text } from './shared.js';

export const MAX_COMMITS = 500;

// A version's doc, or null when it is not UTF-8 JSON.
function docOf(bytes) {
  try {
    const parsed = parseJson(utf8Text(bytes).replace(/^\uFEFF/, ''));
    return parsed.ok ? parsed.value : null;
  } catch {
    return null;
  }
}

/**
 * The approved version of `file`: { text, commit, path } (path from the repository's root at that commit),
 * or { error } in plain words: no approval on disk, not in git, or no approved version in the history read.
 */
export function approvedVersion(file) {
  let disk = null;
  try {
    disk = docOf(fs.readFileSync(file));
  } catch {}
  if (!approvalOf(disk)) return { error: 'has no approval in meta.approval, so there is no approved version to compare: portable-doc approve <file> --by <name> records one' };
  const dir = path.dirname(path.resolve(file));
  if (git(['rev-parse', '--is-inside-work-tree'], dir)?.toString().trim() !== 'true') return { error: 'not in a git repository, so --since-approval has no history to read' };
  // Each commit as "\0<hash>\0", then the path it held the doc at, NUL-ended; a merge names no path.
  const log = git(['log', '--follow', '-n', String(MAX_COMMITS), '--format=%x00%H', '-z', '--name-only', '--', `./${path.basename(file)}`], dir);
  const parts = (log?.toString() ?? '').split('\0').map((s) => s.replace(/^\n/, ''));
  for (let k = 0; k < parts.length; k++) {
    const commit = parts[k];
    if (!/^[0-9a-f]{40,64}$/.test(commit) || !parts[k + 1] || /^[0-9a-f]{40,64}$/.test(parts[k + 1])) continue;
    const at = parts[++k];
    const bytes = git(['cat-file', 'blob', `${commit}:${at}`], dir);
    if (bytes && approvalState(docOf(bytes)).state === 'approved') return { text: utf8Text(bytes), commit, path: at };
  }
  return { error: `no commit in its git history (the newest ${MAX_COMMITS}, renames followed) holds it as approved: its approval was not committed with the text it names` };
}

export const readme = `### Since its approval

\`diff <file> --since-approval\` compares a doc on disk with the version that was
last approved: the newest commit in the file's git history (renames followed, at
most ${MAX_COMMITS} commits back) where its \`meta.approval\` hash matches its
content then, so an approver asked to approve again reads only what changed.
The old side is named \`<file>@<commit>\`, its short hash. It goes with
\`--json\`, \`--markdown\` (a review comment), \`--stat\`, \`--text\`, \`--html\`
and \`--ignore-ids\`, not with \`--rev\`, \`--git\` or stdin (exit 2). A doc with no
\`meta.approval\`, or none committed approved, exits 2 saying why; git runs
without a shell.`;
