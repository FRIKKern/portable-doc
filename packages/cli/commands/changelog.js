// SPDX-License-Identifier: Apache-2.0
// `portable-doc changelog <folder> --since <ref>`: what changed in a folder of docs between two git commits,
// as a doc for release notes: docs added, removed and renamed (git's rename detection), and for each changed
// doc its top-level sections added, removed and retitled and its words added and removed. git runs with no shell.

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { toMarkdown, toPlainText } from '@portable-doc/text';
import { isFolder } from '../check.js';
import { diffDocs } from '../diff-core.js';
import { matchBlocks } from '../diff-match.js';
import { versionOf, wordDelta } from '../history-core.js';
import { UsageError, jsonText, parseArgs, writeWords } from '../shared.js';
import { shown } from '../words.js';
import { docAt } from './anchors.js';
import { isHeading } from './outline.js';

export const order = 4.15;
const MAX_DOCS = 5000;
const FORMATS = ['doc', 'markdown', 'json'];
export const synopsis = '<folder> --since <ref>';
export const summary = 'write what changed in a folder of docs since a git commit, as a doc for release notes';
export const usage = `Usage: portable-doc changelog <folder> --since <ref> [--until <ref>] [-o <file>] [--format markdown|json|doc]

What changed in the .json docs under the folder between two git commits, as a doc for release notes:
a line of totals, then a heading per doc under Added, Removed, Renamed (old → new path, by git's
rename detection) and Changed. Under each changed doc (a renamed one too, when it also changed): its
words added and removed, and its top-level sections added, removed and retitled, headings matched as
diff matches blocks (by id, else by content). A doc only re-indented or with its keys reordered is
unchanged, as diff counts it. A file that is not a doc, or a version over 32 MiB, is named on stderr
and left out. At most ${MAX_DOCS} docs. git runs without a shell.
  --since <ref>        the commit to compare from: a tag, branch or hash (required)
  --until <ref>        the commit to compare to (HEAD when not given)
  -o, --output <file>  write to this file, not stdout
  --format <f>         doc (the default) prints the changelog doc; markdown prints it as Markdown for a
                       pull request or release; json prints { added, removed, renamed, changed } with
                       changed as [{ path, sections, words }]
Exit: 0 written, 2 usage error, not in a git repository, no such commit, too many docs, or an output
that cannot be written.`;

export const flags = { '--since': 'since=', '--until': 'until=', '--output': 'output=', '-o': 'output=', '--format': 'format=' };

// git's stdout as text, run in `cwd` with no shell; null when git fails or is not installed.
function git(args, cwd) {
  try {
    return execFileSync('git', args, { cwd, stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 1 << 30 }).toString('utf8');
  } catch {
    return null;
  }
}

function commitOf(ref, flag, dir) {
  const commit = ref.startsWith('-') ? null : git(['rev-parse', '--verify', '--quiet', `${ref}^{commit}`], dir)?.trim();
  if (!commit) throw new UsageError(`${flag} ${shown(ref)}: no such commit in this repository`);
  return commit;
}

const isDocFile = (p) => /\.json$/i.test(p) && path.posix.basename(p) !== 'portable-doc.json';

/** The .json files under the folder that changed between two commits: [{ status, from, to }], paths from the folder. */
function changedFiles(dir, from, to) {
  const fields = (git(['diff', '-z', '--name-status', '-M', '--relative', from, to, '--', '.'], dir) ?? '').split('\0');
  const out = [];
  for (let i = 0; i < fields.length - 1; ) {
    const status = fields[i][0];
    const renamed = status === 'R' || status === 'C';
    const [a, b] = renamed ? [fields[i + 1], fields[i + 2]] : [fields[i + 1], fields[i + 1]];
    i += renamed ? 3 : 2;
    const [docA, docB] = [isDocFile(a) && status !== 'A' && status !== 'C', isDocFile(b) && status !== 'D'];
    if (docA && docB) out.push({ status: status === 'R' ? 'R' : 'M', from: a, to: b });
    else if (docA) out.push({ status: 'D', from: a, to: null });
    else if (docB) out.push({ status: 'A', from: null, to: b });
  }
  return out;
}

const isTop = (b) => b !== null && typeof b === 'object' && !Array.isArray(b) && typeof b.type === 'string' && isHeading(b);
function titleOf(block) {
  let text = '';
  try {
    text = toPlainText([block]).trim();
  } catch {
    // Not a heading the text writer reads: untitled.
  }
  return text || '(untitled)';
}

/** The top-level sections of b against a: { added, removed, retitled }, headings paired as diff pairs blocks. */
export function sectionChanges(a, b) {
  const was = new Map(matchBlocks(a.blocks, b.blocks).map(([i, j]) => [j, i]));
  const out = { added: [], removed: [], retitled: [] };
  const kept = new Set();
  b.blocks.forEach((blk, j) => {
    if (!isTop(blk)) return;
    const i = was.get(j);
    if (i === undefined || !isTop(a.blocks[i])) return void out.added.push(titleOf(blk));
    kept.add(i);
    const [from, to] = [titleOf(a.blocks[i]), titleOf(blk)];
    if (from !== to) out.retitled.push({ from, to });
  });
  a.blocks.forEach((blk, i) => isTop(blk) && !kept.has(i) && out.removed.push(titleOf(blk)));
  return out;
}

/** The changelog as { added, removed, renamed, changed }, each file read at its commit; `skip(line)` names what is left out. */
async function gather(dir, from, to, skip) {
  const files = changedFiles(dir, from, to);
  if (files.length > MAX_DOCS) throw new UsageError(`${files.length} docs changed, more than ${MAX_DOCS} at once: give a smaller folder`);
  const read = async (commit, rel) => {
    const got = await docAt(dir, commit, `./${rel}`);
    const version = got.failure ? { note: got.failure } : versionOf(got.doc);
    if (version.note) skip(`${shown(rel)} at ${commit.slice(0, 7)}: ${version.note}, left out`);
    return version.note ? null : version;
  };
  const log = { added: [], removed: [], renamed: [], changed: [] };
  for (const f of files) {
    const [a, b] = [f.from === null ? null : await read(from, f.from), f.to === null ? null : await read(to, f.to)];
    if (f.status === 'A' && b) log.added.push(f.to);
    if (f.status === 'D' && a) log.removed.push(f.from);
    if (!a || !b) continue;
    if (f.status === 'R') log.renamed.push({ from: f.from, to: f.to });
    if (!diffDocs(a, b).equal) log.changed.push({ path: f.to, sections: sectionChanges(a, b), words: wordDelta(a, b) });
  }
  return log;
}

/** The totals line: "1 added, 2 changed; words +12 -3 in the changed docs", or that nothing changed. */
function totals(log) {
  const parts = ['added', 'removed', 'renamed', 'changed'].filter((k) => log[k].length).map((k) => `${log[k].length} ${k}`);
  if (!parts.length) return 'No doc changed.';
  const sum = (k) => log.changed.reduce((n, c) => n + c.words[k], 0);
  return `${parts.join(', ')}; words +${sum('added')} -${sum('removed')} in the changed docs.`;
}

/** The changelog as a doc: a title, the totals, then a heading per doc under each group, a changed doc's changes as a list. */
export function changelogDoc(title, log) {
  const blocks = [{ type: 'heading', level: 1, text: title }, { type: 'paragraph', text: totals(log) }];
  const head = (level, text) => blocks.push({ type: 'heading', level, text });
  const groups = [['Added', log.added], ['Removed', log.removed], ['Renamed', log.renamed.map((r) => `${r.from} → ${r.to}`)]];
  for (const [name, names] of groups.filter(([, names]) => names.length)) {
    head(2, name);
    for (const n of names) head(3, n);
  }
  if (log.changed.length) head(2, 'Changed');
  for (const c of log.changed) {
    head(3, c.path);
    const { added, removed, retitled } = c.sections;
    const items = [`Words: +${c.words.added} -${c.words.removed}`, ...added.map((s) => `Section added: ${s}`), ...removed.map((s) => `Section removed: ${s}`), ...retitled.map((r) => `Section retitled: ${r.from} → ${r.to}`)];
    blocks.push({ type: 'list', ordered: false, items: items.map((text) => ({ text })) });
  }
  return { title, blocks };
}

export async function run(args, io) {
  const { files, opts } = parseArgs(flags, args);
  if (files.length !== 1) throw new UsageError('give one folder of docs');
  if (files[0] === '-' || !isFolder(files[0])) throw new UsageError(`${shown(files[0])} is not a folder; changelog reads a folder of docs in a git repository`);
  if (opts.since === undefined || opts.since === '') throw new UsageError('give the commit to compare from with --since, such as --since v1.0');
  const format = opts.format ?? 'doc';
  if (!FORMATS.includes(format)) throw new UsageError(`--format takes doc, markdown or json, not ${shown(format)}`);
  const dir = path.resolve(files[0]);
  if (git(['rev-parse', '--is-inside-work-tree'], dir)?.trim() !== 'true') throw new UsageError(`${shown(files[0])}: not in a git repository, so it has no commits to compare`);
  const [from, to] = [commitOf(opts.since, '--since', dir), commitOf(opts.until ?? 'HEAD', '--until', dir)];
  const log = await gather(dir, from, to, (line) => io.stderr(`${line}\n`));
  const title = `Changes since ${opts.since}${opts.until === undefined ? '' : ` to ${opts.until}`}`;
  const text = format === 'json' ? jsonText(log) : format === 'markdown' ? toMarkdown(changelogDoc(title, log)) : jsonText(changelogDoc(title, log));
  if (opts.output === undefined || opts.output === '-') return io.stdout(text), 0;
  try {
    fs.mkdirSync(path.dirname(path.resolve(opts.output)), { recursive: true });
    fs.writeFileSync(opts.output, text);
  } catch (error) {
    return io.stderr(`${shown(opts.output)}: cannot write: ${writeWords(error)}\n`), 2;
  }
  return 0;
}

export const readme = `## Changelog

\`\`\`console
$ npx portable-doc changelog docs --since v1.0 --format markdown
# Changes since v1.0

1 added, 1 changed; words +14 -3 in the changed docs.

## Added

### faq.json

## Changed

### guide.json

- Words: +14 -3
- Section retitled: Install → Installation
\`\`\`

\`changelog\` writes release notes for a folder of docs from git: a line of
totals, then each \`.json\` doc added, removed, renamed (by git's rename
detection) or changed between \`--since\` and \`--until\` (\`HEAD\` when not given),
a changed doc with its words added and removed and its top-level sections
added, removed and retitled, matched as \`diff\` matches blocks. A doc only
re-indented or with its keys reordered is unchanged. \`--format\` gives the doc
(the default), \`markdown\` or \`json\`; \`-o\` writes a file. At most ${MAX_DOCS} docs, each
version at most 32 MiB; git runs without a shell. Exit 2 outside git or for an
unknown commit.`;
