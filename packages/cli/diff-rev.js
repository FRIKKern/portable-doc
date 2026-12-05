// SPDX-License-Identifier: Apache-2.0
// `portable-doc diff <file> --rev <ref>`: the old side is the same path at a git commit, read by
// running git directly (no shell). commands/diff.js loads it as one side and compares as usual.

import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { approvalOf, contentHash } from './approval.js';
import { parseJson } from './json.js';
import { readUtf8, readWords, utf8Text } from './shared.js';
import { shown } from './words.js';

// git's stdout as bytes, or null when git fails, is not installed or the folder does not exist.
function git(args, cwd) {
  try {
    return execFileSync('git', args, { cwd, stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 1 << 30 });
  } catch {
    return null;
  }
}

/**
 * The text of `file` at git commit `ref`: { text } or { error } in plain words. A path that commit
 * does not hold reads as an empty doc, "[]" with `missing`, so every block of the file on disk shows as added.
 */
export function atRev(file, ref) {
  const dir = path.dirname(path.resolve(file));
  if (git(['rev-parse', '--is-inside-work-tree'], dir)?.toString().trim() !== 'true') return { error: 'not in a git repository, so --rev has no commit to read' };
  const commit = ref.startsWith('-') ? null : git(['rev-parse', '--verify', '--quiet', `${ref}^{commit}`], dir);
  if (!commit) return { error: `--rev ${shown(ref)}: no such commit in this repository` };
  // "<commit>:./name" is the path relative to the file's own folder, wherever the repository's root is.
  const blob = git(['rev-parse', '--verify', '--quiet', `${commit.toString().trim()}:./${path.basename(file)}`], dir);
  if (!blob) return { text: '[]', missing: true };
  const bytes = git(['cat-file', 'blob', blob.toString().trim()], dir);
  if (!bytes) return { error: `not a file at ${shown(ref)}` };
  try {
    return { text: utf8Text(bytes) };
  } catch (error) {
    return { error: readWords(error) };
  }
}

const MAX_COMMITS = 500;

/**
 * For --since-approval: the text of `file` at the newest git commit, of the last 500 touching it (renames
 * followed), whose meta.approval hash equals that version's content hash: { text, commit } or { error }.
 */
export function atApproval(file) {
  const dir = path.dirname(path.resolve(file));
  let now;
  try {
    now = parseJson(readUtf8(file).replace(/^\uFEFF/, ''));
  } catch (error) {
    return { error: readWords(error) };
  }
  if (now.ok && !approvalOf(now.value)) return { error: 'no approval in this doc, so --since-approval has no version to compare: portable-doc approve records one' };
  if (git(['rev-parse', '--is-inside-work-tree'], dir)?.toString().trim() !== 'true') return { error: 'not in a git repository, so --since-approval has no history to read' };
  // Newest first, each commit as \x01<hash>\0 then the file's path there (from the repository's root) and \0.
  const log = git(['log', '--follow', '--format=%x01%H', '--name-only', '-z', '-n', String(MAX_COMMITS), '--', path.basename(file)], dir);
  for (const entry of log ? log.toString('utf8').split('\x01').slice(1) : []) {
    const [commit, at] = entry.split('\0').map((part) => part.replace(/^\n/, ''));
    if (!at) continue;
    const bytes = git(['cat-file', 'blob', `${commit}:${at}`], dir);
    if (!bytes) continue;
    let doc;
    try {
      doc = parseJson(utf8Text(bytes).replace(/^\uFEFF/, ''));
    } catch {
      continue;
    }
    const approval = doc.ok && approvalOf(doc.value);
    if (approval && approval.hash === contentHash(doc.value)) return { text: utf8Text(bytes), commit };
  }
  return { error: `no commit in this file's history (the last ${MAX_COMMITS}) holds the text its approval was stamped on` };
}

export const readme = `### Against a commit

\`\`\`console
$ npx portable-doc diff guide.json --rev HEAD~1
guide.json@HEAD~1 → guide.json: 0 added, 0 removed, 0 moved, 1 changed
~ paragraph p1: text: The quick [-brown-]{+red+} fox jumps.
\`\`\`

\`--rev <ref>\` takes one file and compares its version at a git commit
(\`HEAD\`, \`main\`, \`HEAD~1\`, a tag or a hash) with the one on disk, block by
block as above, naming the old side \`<file>@<ref>\`. It goes with \`--json\`,
\`--markdown\`, \`--stat\`, \`--text\` and \`--ignore-ids\`, not with \`--git\`
or stdin (exit 2). git runs without a shell. A file that commit does not hold
counts as an empty doc, so every block shows as added. A ref that is not a
commit, or a file outside a git repository, exits 2, with \`--json\` as an
\`errors\` entry on stdout. A note, page or notebook (\`guide.md --rev HEAD~1\`)
is imported on both sides, as below.

\`--since-approval\` takes one doc approved with \`portable-doc approve\` and
compares the newest commit (of the last 500 touching it, renames followed)
whose \`meta.approval\` hash matches that version's text with the file on
disk, so an approver re-reads only what changed. The old side is named
\`<file>@<short hash>\`. It goes with the same outputs as \`--rev\`; a doc
with no approval, or none matching in its history, exits 2 saying why.`;
