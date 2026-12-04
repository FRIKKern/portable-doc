// SPDX-License-Identifier: Apache-2.0
// Blame by block, the git half: a doc's commits oldest first and the doc each one holds, for the
// walk over versions in ./blame-walk.js. git runs directly, with no shell.

import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { MAX_VALUE_DEPTH, walkDepth } from '@portable-doc/validate';
import { asDoc } from './diff-core.js';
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

/** The doc ({ blocks, rest }) in the file at a commit, or null where that commit holds no doc there. */
export function docAt(row, dir) {
  const bytes = row.path === null ? null : git(['cat-file', 'blob', `${row.commit}:${row.path}`], dir);
  if (bytes === null) return null;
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
