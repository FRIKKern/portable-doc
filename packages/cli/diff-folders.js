// SPDX-License-Identifier: Apache-2.0
// `portable-doc diff <old-folder> <new-folder>`: the .json docs under each folder paired by relative
// path, one line per doc that was added, removed, moved (./diff-moved.js) or changed, with its block
// counts, then a total. Each pair is compared by ./diff-core.js; commands/diff.js loads each side and calls this.

import path from 'node:path';
import { isFolder, jsonFiles } from './check.js';
import { diffDocs, withoutIds } from './diff-core.js';
import { pairMoved } from './diff-moved.js';
import { UsageError, jsonText } from './shared.js';
import { shown } from './words.js';

/** The non-zero counts of a diffDocs summary as one line, "2 added, 1 changed", or "no changes". */
export function countsLine(s) {
  const parts = ['added', 'removed', 'moved', 'changed'].filter((k) => s[k]).map((k) => `${s[k]} ${k}`);
  if (s.doc) parts.push('doc keys changed');
  return parts.join(', ') || 'no changes';
}

// The docs under a folder by relative path, "/"-separated; an empty folder holds none.
function docsUnder(folder) {
  let files;
  try {
    files = jsonFiles(folder);
  } catch (error) {
    if (error instanceof UsageError) return new Map();
    throw error;
  }
  return new Map(files.map((f) => [path.relative(folder, f).split(path.sep).join('/'), f]));
}

const mdEscape = (s) => s.replace(/[!-/:-@[-`{-~]/g, '\\$&');

/**
 * Compare two folders of docs. `folders` is how many of `files` are folders; `load(file)` resolves to
 * { doc } or { error }, as diff loads one side. Resolves to the exit code: 0 the same docs, 1 they differ, 2 an error.
 */
export async function diffFolders(files, folders, opts, io, load) {
  if (folders !== 2) {
    const folder = files.find((f) => f !== '-' && isFolder(f));
    throw new UsageError(`give two folders or two files, not a folder and a file: ${shown(folder)} is a folder`);
  }
  const refused = opts.git ? '--git' : opts.text ? '--text' : null;
  if (refused) throw new UsageError(`${refused} cannot go with folders`);
  const [olds, news] = files.map(docsUnder);
  if (!olds.size && !news.size) throw new UsageError(`no .json file in ${shown(files[0])} or ${shown(files[1])}`);
  const paths = [...new Set([...olds.keys(), ...news.keys()])].sort();
  const out = { added: [], removed: [], moved: [], changed: [] };
  const errors = [];
  const lines = [];
  for (const rel of paths) {
    if (!olds.has(rel) || !news.has(rel)) {
      const kind = olds.has(rel) ? 'removed' : 'added';
      out[kind].push(rel);
      lines.push({ kind, rel });
      continue;
    }
    const sides = [await load(olds.get(rel)), await load(news.get(rel))];
    const bad = sides.map((s, k) => s.error && { file: shown([olds, news][k].get(rel)), message: s.error }).filter(Boolean);
    if (bad.length) {
      for (const e of bad) errors.push(e);
      continue;
    }
    const [a, b] = sides.map((s) => (opts.ignoreIds ? withoutIds(s.doc) : s.doc));
    const result = diffDocs(a, b);
    if (result.equal) continue;
    out.changed.push({ path: rel, summary: result.summary });
    lines.push({ kind: 'changed', rel, counts: countsLine(result.summary) });
  }
  const read = async (rel, side) => {
    const s = await load([olds, news][side].get(rel));
    return s.error ? null : opts.ignoreIds ? withoutIds(s.doc) : s.doc;
  };
  out.moved = await pairMoved(out.removed, out.added, read);
  const gone = new Set(out.moved.flatMap((m) => [m.from, m.to]));
  for (const kind of ['added', 'removed']) out[kind] = out[kind].filter((rel) => !gone.has(rel));
  const moved = out.moved.map((m) => ({ kind: 'moved', rel: m.from, to: m.to, counts: countsLine(m.summary) === 'no changes' ? null : countsLine(m.summary) }));
  lines.splice(0, lines.length, ...[...lines.filter((l) => !gone.has(l.rel)), ...moved].sort((p, q) => (p.rel < q.rel ? -1 : p.rel > q.rel ? 1 : 0)));
  const code = errors.length ? 2 : lines.length ? 1 : 0;
  if (opts.json) return io.stdout(jsonText(errors.length ? { ...out, errors } : out)), code;
  if (errors.length) io.stderr(errors.map((e) => `${e.file}: ${e.message}\n`).join(''));
  const total = ['added', 'removed', 'moved', 'changed'].filter((k) => out[k].length).map((k) => `${out[k].length} ${k}`).join(', ') || 'no changes';
  if (opts.stat) return io.stdout(`${total}\n`), code;
  const sign = { added: '+', removed: '-', moved: '>', changed: '~' };
  const names = files.map(shown);
  const listed = opts.markdown
    ? [`${mdEscape(names[0])} → ${mdEscape(names[1])}: ${total}`, ...(lines.length ? [''] : []), ...lines.map((l) => `- **${l.kind}** ${mdEscape(shown(l.rel))}${l.to ? ` → ${mdEscape(shown(l.to))}` : ''}${l.counts ? `: ${l.counts}` : ''}`)]
    : [...lines.map((l) => `${sign[l.kind]} ${shown(l.rel)}${l.to ? ` → ${shown(l.to)}` : ''}${l.counts ? `  ${l.counts}` : ''}`), `${names[0]} → ${names[1]}: ${total}`];
  io.stdout(`${listed.join('\n')}\n`);
  return code;
}

export const readme = `### Two folders

\`\`\`console
$ npx portable-doc diff old/ new/
~ a.json  2 added, 1 changed
- c.json
+ d/e.json
> guides/setup.json → setup/index.json
old/ → new/: 1 added, 1 removed, 1 moved, 1 changed
\`\`\`

Given two folders, \`diff\` pairs the \`.json\` docs under each by their path
inside the folder (dot folders and \`node_modules\` skipped, as \`validate\`
walks a folder) and prints one line per doc that differs, in path order: \`+\`
only in the new folder, \`-\` only in the old one, \`~\` in both but different,
with the counts \`--stat\` prints. A doc that moved to a new path prints one \`>\`
line, \`old → new\`, with the counts when it also changed: a doc only in the old
folder pairs with the first doc only in the new folder whose blocks and doc
keys compare equal, or else with the one such doc that has the same block ids,
when no other unpaired doc has them. Docs that are the same print nothing. A
total line follows; \`--stat\` prints only its counts, \`1 moved, 2 changed\`.
\`--markdown\` prints the total line, a blank line and one bullet per doc,
\`- **changed** a\\.json: 2 added, 1 changed\`. \`--json\` prints
\`{ added, removed, moved, changed }\`: two lists of paths, a list of \`{ from,
to, summary }\` and a list of \`{ path, summary }\`, with \`errors: [{ file,
message }]\` added when a doc cannot be loaded. \`--ignore-ids\` applies to each
pair and to the pairing of moved docs; \`--git\` and \`--text\` cannot go with
folders, and neither can a folder with a file (exit 2). Folder listings are
never colored. A doc that cannot be read, is bad JSON or is not a doc is named
on stderr with why, the other docs are still compared, and the exit is 2; else
0 when the folders hold the same docs and 1 when they differ.`;
