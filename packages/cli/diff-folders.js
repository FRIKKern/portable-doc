// SPDX-License-Identifier: Apache-2.0
// `portable-doc diff <old-folder> <new-folder>`: the .json docs under each folder paired by relative
// path, with each note, page or notebook import reads (imported by commands/diff.js), one line per doc that
// was added, removed, moved (./diff-moved.js) or changed, with its block counts, then a total. Each pair is
// compared by ./diff-core.js; commands/diff.js loads each side.

import path from 'node:path';
import { docsAndNotes, isFolder } from './check.js';
import { TEXT_ENDINGS } from './commands/import.js';
import { diffDocs, withoutIds } from './diff-core.js';
import { docSection, page, writePage } from './diff-html.js';
import { countsLine } from './diff-sections.js';
import { pairMoved } from './diff-moved.js';
import { OUTLINE_SGR, outlineLines, outlineMarkdown, outlineRows, outlineSame } from './diff-outline.js';
import { UsageError, colorOn, jsonText, paint } from './shared.js';
import { shown } from './words.js';

export { countsLine };

// The docs and notes under a folder by relative path, "/"-separated; an empty folder holds none.
function docsUnder(folder) {
  let files;
  try {
    files = docsAndNotes(folder, undefined, TEXT_ENDINGS);
  } catch (error) {
    if (error instanceof UsageError) return new Map();
    throw error;
  }
  return new Map(files.map((f) => [path.relative(folder, f).split(path.sep).join('/'), f]));
}

const mdEscape = (s) => s.replace(/[!-/:-@[-`{-~]/g, '\\$&');

/**
 * Compare two sets of docs paired by name, as diff on two folders pairs them by path. `olds` and `news` map a
 * name to what `load` takes; `load(x)` resolves to { doc } or { error }. A doc only in `olds` and one only in
 * `news` pair as a move (./diff-moved.js). Resolves { out: { added, removed, moved, changed }, same, errors,
 * diffs, lines }, names in order: what diffFolders prints, and what MCP diff gives for two lists of docs.
 */
export async function compareSets(olds, news, ignoreIds, load) {
  const paths = [...new Set([...olds.keys(), ...news.keys()])].sort();
  const out = { added: [], removed: [], moved: [], changed: [] };
  const same = [];
  const errors = [];
  // For --html: each changed doc's diff, by path.
  const diffs = new Map();
  let lines = [];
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
    const [a, b] = sides.map((s) => (ignoreIds ? withoutIds(s.doc) : s.doc));
    const result = diffDocs(a, b);
    if (result.equal) {
      same.push(rel);
      continue;
    }
    diffs.set(rel, { result, a, b });
    out.changed.push({ path: rel, summary: result.summary });
    lines.push({ kind: 'changed', rel, counts: countsLine(result.summary) });
  }
  // Docs only on one side load to pair the moves; one that cannot load stays removed or added.
  const loaded = async (kind, docs) => (await Promise.all(out[kind].map(async (rel) => ({ rel, ...(await load(docs.get(rel))) })))).filter((d) => d.doc);
  const [gone, fresh] = [await loaded('removed', olds), await loaded('added', news)];
  for (const m of pairMoved(gone, fresh, ignoreIds)) {
    const [x, y] = [gone.find((d) => d.rel === m.from).doc, fresh.find((d) => d.rel === m.to).doc];
    diffs.set(m.from, { result: m.result, ...(ignoreIds ? { a: withoutIds(x), b: withoutIds(y) } : { a: x, b: y }) });
    out.moved.push({ from: m.from, to: m.to, summary: m.result.summary });
    lines.push({ kind: 'moved', rel: m.from, to: m.to, counts: m.result.equal ? '' : countsLine(m.result.summary) });
  }
  const paired = new Set(out.moved.flatMap((m) => [m.from, m.to]));
  for (const kind of ['removed', 'added']) out[kind] = out[kind].filter((rel) => !paired.has(rel));
  lines = lines.filter((l) => l.kind === 'moved' || !paired.has(l.rel)).sort((x, y) => (x.rel < y.rel ? -1 : x.rel > y.rel ? 1 : 0));
  return { out, same, errors, diffs, lines };
}

/** --outline on two folders: the outline of each doc diff pairs (changed or moved) whose sections differ. */
function outlines(lines, diffs, errors, opts, io) {
  if (errors.length) io.stderr(errors.map((e) => `${e.file}: ${e.message}\n`).join(''));
  const docs = lines.filter((l) => diffs.has(l.rel)).map((l) => ({ from: l.rel, to: l.to ?? l.rel, sections: outlineRows(diffs.get(l.rel).a, diffs.get(l.rel).b) })).filter((d) => !outlineSame(d.sections));
  const code = errors.length ? 2 : docs.length ? 1 : 0;
  if (opts.json) return io.stdout(jsonText(docs)), code;
  const color = !opts.markdown && colorOn(opts.color, io);
  const blocks = docs.map((d) => {
    const names = [shown(d.from), shown(d.to)];
    if (opts.markdown) return outlineMarkdown(d.sections, names).join('\n');
    return outlineLines(d.sections, d.from === d.to ? names[0] : `${names[0]} → ${names[1]}`, (status, text) => paint(color, OUTLINE_SGR[status], text)).join('\n');
  });
  if (blocks.length) io.stdout(`${blocks.join('\n\n')}\n`);
  return code;
}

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
  if (!olds.size && !news.size) throw new UsageError(`no .json doc or note in ${shown(files[0])} or ${shown(files[1])}`);
  const { out, errors, diffs, lines } = await compareSets(olds, news, opts.ignoreIds, load);
  if (opts.outline) return outlines(lines, diffs, errors, opts, io);
  const code = errors.length ? 2 : lines.length ? 1 : 0;
  if (opts.json) return io.stdout(jsonText(errors.length ? { ...out, errors } : out)), code;
  if (errors.length) io.stderr(errors.map((e) => `${e.file}: ${e.message}\n`).join(''));
  const total = ['added', 'removed', 'moved', 'changed'].filter((k) => out[k].length).map((k) => `${out[k].length} ${k}`).join(', ') || 'no changes';
  if (opts.stat) return io.stdout(`${total}\n`), code;
  if (opts.html) {
    const sections = lines.map((l) => {
      const title = l.to === undefined ? l.rel : `${l.rel} → ${l.to}`;
      const d = diffs.get(l.rel);
      return docSection({ title, kind: l.kind, counts: l.kind === 'changed' ? l.counts : `${l.kind}${l.counts ? `: ${l.counts}` : ''}`, ...(d && !d.result.equal && d) });
    });
    return writePage(page({ title: `${shown(files[0])} → ${shown(files[1])}`, summary: total, sections }), opts.output, io, code);
  }
  const sign = { added: '+', removed: '-', moved: '>', changed: '~' };
  const to = (l, esc) => (l.to === undefined ? '' : ` → ${esc(shown(l.to))}`);
  const names = files.map(shown);
  const listed = opts.markdown
    ? [`${mdEscape(names[0])} → ${mdEscape(names[1])}: ${total}`, ...(lines.length ? [''] : []), ...lines.map((l) => `- **${l.kind}** ${mdEscape(shown(l.rel))}${to(l, mdEscape)}${l.counts ? `: ${l.counts}` : ''}`)]
    : [...lines.map((l) => `${sign[l.kind]} ${shown(l.rel)}${to(l, (x) => x)}${l.counts ? `  ${l.counts}` : ''}`), `${names[0]} → ${names[1]}: ${total}`];
  io.stdout(`${listed.join('\n')}\n`);
  return code;
}

export const readme = `### Two folders

\`\`\`console
$ npx portable-doc diff old/ new/
~ a.json  2 added, 1 changed
> b.json → guides/b.json
- c.json
+ d/e.json
old/ → new/: 1 added, 1 removed, 1 moved, 1 changed
\`\`\`

Given two folders, \`diff\` pairs the \`.json\` docs under each, and the
notes, pages and notebooks it imports (\`.md\`, \`.html\`, \`.ipynb\`, …), by their path
inside the folder (dot folders and \`node_modules\` skipped, as \`validate\`
walks a folder) and prints one line per doc that differs, in path order: \`+\`
only in the new folder, \`-\` only in the old one, \`~\` in both but different,
with the counts \`--stat\` prints. A doc only in the old folder and one only in
the new one pair as one move, \`> old → new\`, with the counts when it also
changed: first when their blocks compare equal, then when it is the only added
doc with the same block ids and no other removed doc has them. Docs that are the
same print nothing. A total line follows; \`--stat\` prints only that line,
\`1 moved, 2 changed\`. \`--markdown\` prints the total line, a blank line and one bullet
per doc, \`- **changed** a\\.json: 2 added, 1 changed\`. \`--json\` prints
\`{ added, removed, moved, changed }\`: two lists of paths, a list of \`{ from,
to, summary }\` and a list of \`{ path, summary }\`, with \`errors: [{ file, message }]\` added when a doc cannot be
loaded. \`--ignore-ids\` applies to each pair and to the move pairing; \`--git\` and
\`--text\` cannot go with folders, and neither can a folder with a file (exit 2). \`--html\` writes one
page with a section per doc that differs, each changed doc's blocks as for two files. Folder
listings are never colored. A doc that cannot be read, is bad JSON or is not a
doc is named on stderr with why, the other docs are still compared, and the
exit is 2; else 0 when the folders hold the same docs and 1 when they differ.`;
