// SPDX-License-Identifier: Apache-2.0
// `portable-doc diff <file> --rev <ref>`: the old side is the same path at a git commit, read by
// running git directly (no shell). commands/diff.js loads it as one side and compares as usual.

import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { approvalOf, approvalState } from './approval.js';
import { parseJson } from './json.js';
import { readWords, utf8Text } from './shared.js';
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

// How far back --since-approval walks a doc's history.
export const MAX_APPROVAL_COMMITS = 500;

/**
 * --since-approval: the newest version of `file`, its renames followed, whose meta.approval hash matched its
 * content in the commit that holds it, within the doc's last MAX_APPROVAL_COMMITS commits.
 * { text, name, commit } (name: the path at that commit plus "@" and the short hash), or { error } in plain words.
 */
export function atApproval(file) {
  const dir = path.dirname(path.resolve(file));
  if (git(['rev-parse', '--is-inside-work-tree'], dir)?.toString().trim() !== 'true') return { error: 'not in a git repository, so --since-approval has no history to read' };
  // One "\x01<hash>" record per commit, then the path the doc had there; -z keeps odd paths as they are.
  const log = git(['--literal-pathspecs', 'log', '--follow', '-z', '--format=%x01%H', '--name-only', '-n', String(MAX_APPROVAL_COMMITS), '--', path.basename(file)], dir);
  if (!log) return { error: 'git cannot list its history' };
  let commit = null;
  let stamped = false;
  for (const token of log.toString('utf8').split('\0')) {
    const t = token.replace(/^\n/, '');
    if (t.startsWith('\x01')) commit = t.slice(1);
    else if (t && commit) {
      const at = commit;
      commit = null;
      // A path at the root of the repository, read whatever folder git runs in.
      const bytes = git(['cat-file', 'blob', `${at}:${t}`], dir);
      let text;
      try {
        text = bytes && utf8Text(bytes);
      } catch {}
      const parsed = text ? parseJson(text.replace(/^\uFEFF/, '')) : null;
      if (!parsed?.ok || !approvalOf(parsed.value)) continue;
      stamped = true;
      if (approvalState(parsed.value).state === 'approved') return { text, name: `${shown(t)}@${at.slice(0, 7)}`, commit: at };
    }
  }
  const within = `in its last ${MAX_APPROVAL_COMMITS} commits`;
  if (!stamped) return { error: `never approved ${within}, so --since-approval has no approved version to compare: portable-doc approve <file> --by <name> records one` };
  return { error: `no commit ${within} holds it approved: each meta.approval there was stale (its content changed before it was committed)` };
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

\`--since-approval\` takes one doc and compares, instead of a ref, the newest
version git holds of it whose \`meta.approval\` (\`portable-doc approve\`)
matched its content in that commit, so an approver re-reading a stale doc
reads only what changed since. The doc's history is walked with renames
followed (at most ${MAX_APPROVAL_COMMITS} commits), and the old side is named
\`<path then>@<short hash>\`. It goes with \`--json\`, \`--markdown\`,
\`--stat\`, \`--text\`, \`--html\` and \`--ignore-ids\`, not with \`--rev\`,
\`--git\`, stdin or folders (exit 2). A doc never approved in that history, or
whose every approval was already stale when committed, exits 2 naming why.`;
