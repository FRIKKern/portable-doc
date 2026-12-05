// SPDX-License-Identifier: Apache-2.0
// `portable-doc diff <file> --rev <ref>`: the old side is the same path at a git commit, read by
// running git directly (no shell). commands/diff.js loads it as one side and compares as usual.

import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { readWords, utf8Text } from './shared.js';
import { shown } from './words.js';

// git's stdout as bytes, or null when git fails, is not installed or the folder does not exist.
export function git(args, cwd) {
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
is imported on both sides, as below.`;
