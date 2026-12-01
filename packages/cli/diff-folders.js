// SPDX-License-Identifier: Apache-2.0
// `portable-doc diff <old-folder> <new-folder>`: the .json docs under each folder,
// paired by relative path, as one line per doc added, removed or changed.
// Each pair is compared by ../diff-core.js; commands/diff.js loads the sides.

import path from 'node:path';
import { isFolder, jsonFiles } from './check.js';
import { diffDocs, withoutIds } from './diff-core.js';
import { UsageError, jsonText } from './shared.js';
import { shown } from './words.js';

/** The non-zero counts of a diffDocs summary, as diff --stat prints them: "2 added, 1 moved" ("no changes" when none). */
export function statLine(s) {
  const parts = ['added', 'removed', 'moved', 'changed'].filter((k) => s[k]).map((k) => `${s[k]} ${k}`);
  if (s.doc) parts.push('doc keys changed');
  return parts.join(', ') || 'no changes';
}

// Every ASCII punctuation mark backslash-escaped, so a file name cannot open a link or a mark.
const mdEscape = (s) => s.replace(/[!-/:-@[-`{-~]/g, '\\$&');

/** Relative path (with /) → file, for every .json file under folder; a folder with none holds no docs. */
function docsUnder(folder) {
  let files = [];
  try {
    files = jsonFiles(folder);
  } catch (error) {
    if (!(error instanceof UsageError)) throw error;
  }
  return new Map(files.map((f) => [path.relative(folder, f).split(path.sep).join('/'), f]));
}

/**
 * Compare two folders of docs. `load(file, io)` gives { doc } or { error } for one file, as diff loads a side.
 * Resolves to the exit code: 0 the same docs, 1 they differ, 2 a doc that cannot be loaded.
 */
export async function diffFolders(files, opts, io, load) {
  if (!files.every((f) => f !== '-' && isFolder(f))) throw new UsageError('give two folders or two files, not a folder and a file');
  if (opts.text) throw new UsageError('--text cannot go with folders');
  const [olds, news] = files.map(docsUnder);
  const paths = [...new Set([...olds.keys(), ...news.keys()])].sort();
  const out = { added: [], removed: [], changed: [] };
  const errors = [];
  const lines = [];
  for (const rel of paths) {
    const name = shown(rel);
    if (!olds.has(rel) || !news.has(rel)) {
      const [sign, word] = olds.has(rel) ? ['-', 'removed'] : ['+', 'added'];
      out[word].push(rel);
      lines.push([sign, word, name, '']);
    } else {
      const sides = [await load(olds.get(rel), io), await load(news.get(rel), io)];
      const bad = sides.map((s, k) => s.error && { file: shown((k ? news : olds).get(rel)), message: s.error }).filter(Boolean);
      if (bad.length) {
        for (const e of bad) errors.push(e);
        continue;
      }
      const [a, b] = sides.map((s) => (opts.ignoreIds ? withoutIds(s.doc) : s.doc));
      const result = diffDocs(a, b);
      if (result.equal) continue;
      out.changed.push({ path: rel, summary: result.summary });
      lines.push(['~', 'changed', name, statLine(result.summary)]);
    }
  }
  const same = paths.length - out.added.length - out.removed.length - out.changed.length - errors.length;
  const total = `${out.added.length} added, ${out.removed.length} removed, ${out.changed.length} changed, ${same} the same`;
  const code = errors.length ? 2 : lines.length ? 1 : 0;
  if (opts.json) return io.stdout(jsonText(errors.length ? { ...out, errors } : out)), code;
  if (errors.length) io.stderr(errors.map((e) => `${e.file}: ${e.message}\n`).join(''));
  const md = opts.markdown;
  const head = md ? [`${mdEscape(shown(files[0]))} → ${mdEscape(shown(files[1]))}: ${total}`, ''] : [];
  const body = lines.map(([sign, word, name, counts]) => (md ? `- **${word}** ${mdEscape(name)}${counts ? `: ${counts}` : ''}` : `${sign} ${name}${counts ? `  ${counts}` : ''}`));
  io.stdout(`${(md ? [...head, ...body] : [...body, total]).join('\n')}\n`);
  return code;
}

export const readme = `### Two folders

\`\`\`console
$ npx portable-doc diff old/ new/
~ a.json  2 added, 1 changed
- c.json
+ d/e.json
1 added, 1 removed, 1 changed, 1 the same
\`\`\`

Given two folders, \`diff\` pairs the \`.json\` docs under each by their path
inside the folder (dot folders and \`node_modules\` skipped, as \`validate\`
walks a folder) and prints one line per doc that differs, sorted by path: \`+\`
added, \`-\` removed, \`~\` changed with its \`--stat\` counts. Docs that are the
same print nothing; a last line counts the docs. \`--json\` prints \`{ added,
removed, changed: [{ path, summary }] }\`, with \`errors: [{ file, message }]\`
when a doc cannot be loaded; \`--markdown\` prints the count line, a blank line
and one bullet per doc for a review comment. \`--ignore-ids\` applies to each
pair; \`--text\` and a folder with a file are usage errors. A doc that cannot be
loaded is named on stderr (in \`errors\` under \`--json\`) and the others are
still compared. Exit: 0 the
folders hold the same docs, 1 they differ, 2 a usage error or a doc that cannot
be loaded.`;
