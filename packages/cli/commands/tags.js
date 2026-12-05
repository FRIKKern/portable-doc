// SPDX-License-Identifier: Apache-2.0
// `portable-doc tags`: every tag across docs, in meta.tags and as #tag nodes, with its count and docs;
// --similar groups near-duplicates, --rename and --remove rewrite a tag everywhere if each doc still validates,
// --suggest proposes the folder's tags for untagged docs by shared words and --apply adds them.

import fs from 'node:fs';
import path from 'node:path';
import { validate } from '@portable-doc/validate';
import { isFolder, jsonFiles } from '../check.js';
import { readConfig } from '../config.js';
import { lossyAt } from '../json.js';
import { loadDoc } from '../load-doc.js';
import { UsageError, jsonText, number, parseArgs, readUtf8, writeWords } from '../shared.js';
import { tagPages } from '../tag-pages.js';
import { retag, similar, tagRows, tagsOf } from '../tags-core.js';
import { addTags, suggestTags } from '../tags-suggest.js';
import { shown } from '../words.js';
import { MAX_DOCS, MAX_DOC_BYTES } from './rename.js';

export { retag, similar, similarKey, tagRows, tagsOf } from '../tags-core.js';

export const order = 7.653;
export const synopsis = '<file or folder...> [--rename <old> <new>] [--remove <tag>]';
export const summary = 'list the tags across docs with their counts, group near-duplicates, or rename or remove one everywhere';
export const usage = `Usage: portable-doc tags <file or folder...> [--docs] [--similar] [--json]
                         [--rename <old> <new> | --remove <tag>] [--write | --dry-run]
                         [--index [--out <folder>]]
                         [--suggest [--all] [--min-score <n>] [--top <n>] [--apply [--dry-run]]]

Lists each tag the docs use, in meta.tags and as #tag nodes or marks in their text, with its
count of uses, most used first. A nested tag such as ops/oncall is a tag of its own.
A folder stands for every .json doc under it; at most ${MAX_DOCS} docs, each at most 32 MiB.
  --docs      list the docs that use each tag under it
  --similar   list the groups of tags that differ only by case, a plural s or a hyphen
              (ops, Ops and op; on-call and oncall), each tag with its count
  --json      print a JSON list of { tag, count, docs }, with --similar of { uses, tags }
  --rename    rewrite the tag <old> to <new> in each doc's meta.tags (a tag already there is
              not repeated) and in each #tag node or mark, nested ones too: renaming ops turns
              #ops/oncall into #operations/oncall. Prints each change
  --remove    drop the tag, and the tags nested under it, from meta.tags; a #tag node goes
              from the text and a tag mark from its text. Prints each change
  --write     write each changed doc that still validates; one that would not is left as it is
  --dry-run   print the changes and write nothing (the default)
  --index     write <out>/tags/<tag>.json for each tag, a list of links to the docs carrying it, each with
              its meta.summary or first words, by title, and <out>/tags/index.json, each tag with its count
              of docs; each page has meta.generated true, is rewritten on each run, and is not read as a
              doc. With lint.tags in portable-doc.json, a tag outside it is skipped with a note
  --out <folder>  with --index: where tags/ goes (default: the first folder given, else .)
  --suggest   for each doc with no tags, the tags the other docs use, each scored 0 to 1 by how alike
              the doc's words are to the words of the docs carrying it (weighed as related weighs
              them), best first; no model, no network. With lint.tags, only a tag it allows
  --all       with --suggest: every doc, each scored on the tags it does not carry yet
  --min-score <n>  with --suggest: the least score listed, 0 to 1 (default 0.3)
  --top <n>   with --suggest: at most n tags for each doc, 1 to 10 (default 3)
  --apply     with --suggest: add the tags listed to each doc's meta.tags, after those it has, and
              write it if it still validates; with --dry-run, print the changes and write nothing
Exit: 0 listed, written or changed, 1 a doc would not validate after the change and is not written,
2 usage error, unreadable file, bad JSON, not a doc, a doc whose repeated key or inexact number
a rewrite would change, a file that cannot be written, or with --index a symlink or a file not a
tag page where a tag page goes (nothing is written).`;

export const flags = { '--docs': 'docs', '--similar': 'similar', '--json': 'json', '--rename': 'rename', '--remove': 'remove=', '--write': 'write', '--dry-run': 'dryRun', '--index': 'index', '--out': 'out=', '--suggest': 'suggest', '--all': 'all', '--min-score': 'minScore=', '--top': 'top=', '--apply': 'apply' };

/** Why `file` may not be replaced by a tag page (a symlink, or not a doc with meta.generated true), or null when it may. */
function inTheWay(file) {
  let stat;
  try {
    stat = fs.lstatSync(file);
  } catch {
    return null;
  }
  if (stat.isSymbolicLink()) return 'a symlink';
  if (!stat.isFile() || stat.size > MAX_DOC_BYTES) return 'a file that is not a tag page';
  let doc;
  try {
    doc = JSON.parse(readUtf8(file).replace(/^\uFEFF/, ''));
  } catch {
    doc = null;
  }
  return doc?.meta?.generated === true ? null : 'a file that is not a tag page';
}

/** --index: write the tag pages of `docs` under <out>/tags/; the exit code. */
function writeIndex(docs, out, allowed, io) {
  const dir = path.join(out, 'tags');
  const { pages, skipped } = tagPages(docs.map((d) => ({ file: path.resolve(d.file), doc: d.doc })), path.resolve(dir), allowed);
  for (const tag of skipped) io.stderr(`portable-doc tags: ${shown(tag)} is not in lint.tags; no page written for it\n`);
  if (fs.lstatSync(dir, { throwIfNoEntry: false })?.isSymbolicLink()) return io.stderr(`${shown(dir)}: a symlink is where --index puts the tag pages; nothing written\n`), 2;
  for (const p of pages) {
    const name = path.join(dir, path.basename(p.file));
    const why = inTheWay(name);
    if (why) return io.stderr(`${shown(name)}: ${why} is where --index puts a tag page; nothing written\n`), 2;
  }
  try {
    fs.mkdirSync(dir, { recursive: true });
    for (const p of pages) fs.writeFileSync(p.file, jsonText(p.doc));
  } catch (error) {
    io.stderr(`${shown(dir)}: cannot write: ${writeWords(error)}\n`);
    return 2;
  }
  const n = pages.length - 1;
  io.stderr(`${shown(dir)}: ${n} tag ${n === 1 ? 'page' : 'pages'} and index.json written\n`);
  return 0;
}

/** --suggest: print each doc's suggested tags, or with --apply add them to meta.tags; the exit code. */
function suggest(docs, allowed, opts, io) {
  const rows = suggestTags(docs, { top: opts.top, minScore: opts.minScore, all: opts.all, allowed });
  if (!opts.apply) {
    io.stdout(rows.map((r) => `${r.doc}\n${r.tags.length ? r.tags.map((t) => `  ${t.score.toFixed(2)}  ${shown(t.tag)}\n`).join('') : '  no tag scores high enough\n'}`).join(''));
    return 0;
  }
  const byFile = new Map(docs.map((d) => [d.file, d.doc]));
  let code = 0;
  let total = 0;
  for (const { doc: file, tags } of rows) {
    const doc = byFile.get(file);
    const added = addTags(doc, tags.map((t) => t.tag));
    if (!added.length) continue;
    total += added.length;
    io.stdout(added.map((tag) => `${file}: /meta/tags: + ${shown(tag)}\n`).join(''));
    if (opts.dryRun) continue;
    const result = validate(doc);
    if (!result.ok) {
      io.stderr(`${file}: not changed, the doc would not validate: ${shown(result.errors[0]?.message ?? '')}\n`);
      code = Math.max(code, 1);
      continue;
    }
    const lossy = lossyAt(readUtf8(file).replace(/^\uFEFF/, ''));
    if (lossy) {
      io.stderr(`${file}: ${shown(`left as it is, as a rewrite would change a value at line ${lossy.line}, column ${lossy.column}: ${lossy.message}`)}\n`);
      code = 2;
      continue;
    }
    try {
      fs.writeFileSync(file, jsonText(doc));
    } catch (error) {
      io.stderr(`${file}: cannot write: ${writeWords(error)}\n`);
      code = 2;
    }
  }
  io.stdout(`${total} ${total === 1 ? 'tag' : 'tags'} added${opts.dryRun ? ', nothing written: --dry-run' : ''}\n`);
  return code;
}

/** Rewrite each doc for --rename or --remove; the exit code. */
function rewrite(docs, from, to, opts, io) {
  let code = 0;
  let total = 0;
  for (const { file, doc } of docs) {
    const changes = retag(doc, from, to);
    if (!changes.length) continue;
    total += changes.length;
    io.stdout(changes.map((c) => `${file}: ${shown(c.at)}: ${shown(c.before)} -> ${c.after === null ? '(removed)' : shown(c.after)}\n`).join(''));
    if (!opts.write) continue;
    const result = validate(doc);
    if (!result.ok) {
      io.stderr(`${file}: not changed, the doc would not validate: ${shown(result.errors[0]?.message ?? '')}\n`);
      code = Math.max(code, 1);
      continue;
    }
    const lossy = lossyAt(readUtf8(file).replace(/^\uFEFF/, ''));
    if (lossy) {
      io.stderr(`${file}: ${shown(`left as it is, as a rewrite would change a value at line ${lossy.line}, column ${lossy.column}: ${lossy.message}`)}\n`);
      code = 2;
      continue;
    }
    try {
      fs.writeFileSync(file, jsonText(doc));
    } catch (error) {
      io.stderr(`${file}: cannot write: ${writeWords(error)}\n`);
      code = 2;
    }
  }
  io.stdout(`${total} ${total === 1 ? 'change' : 'changes'}${opts.write ? '' : ', nothing written: add --write'}\n`);
  return code;
}

export async function run(args, io) {
  const { files: words, opts } = parseArgs(flags, args);
  if (opts.rename && opts.remove !== undefined) throw new UsageError('--rename and --remove cannot go together');
  if (opts.write && opts.dryRun) throw new UsageError('--write and --dry-run cannot go together');
  const changing = opts.rename || opts.remove !== undefined;
  if (opts.suggest && (changing || opts.index || opts.json || opts.docs || opts.similar || opts.write)) throw new UsageError('--suggest does not go with --rename, --remove, --index, --json, --docs, --similar or --write; --apply writes its tags');
  for (const [key, flag] of [['all', '--all'], ['minScore', '--min-score'], ['top', '--top'], ['apply', '--apply']]) if (!opts.suggest && opts[key] !== undefined && opts[key] !== false) throw new UsageError(`${flag} goes with --suggest`);
  if (opts.suggest && opts.dryRun && !opts.apply) throw new UsageError('--dry-run goes with --apply');
  if (opts.suggest) Object.assign(opts, { top: number('--top', opts.top, { max: 10, fallback: 3 }), minScore: number('--min-score', opts.minScore, { min: 0, max: 1, integer: false, fallback: 0.3 }) });
  if (!changing && !opts.suggest && (opts.write || opts.dryRun)) throw new UsageError(`${opts.write ? '--write' : '--dry-run'} goes with --rename or --remove`);
  if (opts.out !== undefined && !opts.index) throw new UsageError('--out goes with --index');
  if (opts.index && (changing || opts.json || opts.docs || opts.similar)) throw new UsageError('--index writes the tag pages; it does not go with --json, --docs, --similar, --rename or --remove');
  if (opts.out === '' || opts.out === '-') throw new UsageError('--out takes the folder to write tags/ in');
  if (changing && (opts.json || opts.docs || opts.similar)) throw new UsageError('--json, --docs and --similar list tags; they do not go with --rename or --remove');
  const [from, to] = opts.rename ? words : [opts.remove, null];
  const files = opts.rename ? words.slice(2) : words;
  if (opts.rename && (to === undefined || from === '' || to === '')) throw new UsageError('--rename needs the old tag and the new one: portable-doc tags --rename ops operations docs');
  if (opts.rename && from === to) throw new UsageError('the old and new tags are the same');
  if (changing && (from.startsWith('#') || (to ?? '').startsWith('#'))) throw new UsageError('give the tag without its #');
  if (!files.length) throw new UsageError('give a file or folder to read');
  if (files.includes('-')) throw new UsageError('tags reads files and folders, not stdin');
  const inputs = files.flatMap((f) => (isFolder(f) ? jsonFiles(f) : [f]));
  if (inputs.length > MAX_DOCS) throw new UsageError(`${inputs.length} docs, more than ${MAX_DOCS}; give a smaller folder`);
  const docs = [];
  let failed = false;
  for (const file of inputs) {
    if (fs.existsSync(file) && fs.statSync(file).size > MAX_DOC_BYTES) throw new UsageError(`${shown(file)} is over 32 MiB; give a folder without it`);
    const input = await loadDoc(file, io);
    if (input.failure) {
      failed = true;
      io.stderr(`${input.name}: ${input.failure.message}\n`);
    } else docs.push({ file: input.name, doc: input.doc });
  }
  if (changing) {
    if (failed && opts.write) io.stderr('portable-doc tags: nothing written, as a doc could not be read\n');
    return Math.max(rewrite(docs, from, to, failed ? { ...opts, write: false } : opts, io), failed ? 2 : 0);
  }
  if (opts.suggest) {
    if (failed && opts.apply && !opts.dryRun) return io.stderr('portable-doc tags: nothing written, as a doc could not be read\n'), 2;
    const config = readConfig(path.resolve(isFolder(files[0]) ? files[0] : path.dirname(files[0])));
    return Math.max(suggest(docs, config?.lint?.tags, opts, io), failed ? 2 : 0);
  }
  if (opts.index && failed) return io.stderr('portable-doc tags: no tag pages written, as a doc could not be read\n'), 2;
  if (opts.index) {
    const out = opts.out ?? files.find((f) => isFolder(f)) ?? '.';
    const config = readConfig(path.resolve(isFolder(files[0]) ? files[0] : path.dirname(files[0])));
    return writeIndex(docs, out, config?.lint?.tags, io);
  }
  const rows = tagRows(docs);
  if (opts.similar) {
    const groups = similar(rows);
    if (opts.json) io.stdout(jsonText(groups));
    else io.stdout(groups.map((g) => `${shown(g.tags[0].tag)} (${g.uses} uses)\n${g.tags.map((t) => `  ${t.count}  ${shown(t.tag)}\n`).join('')}`).join(''));
  } else if (opts.json) io.stdout(jsonText(rows));
  else io.stdout(rows.map((r) => `${r.count}  ${shown(r.tag)}\n${opts.docs ? r.docs.map((d) => `    ${d}\n`).join('') : ''}`).join(''));
  return failed ? 2 : 0;
}

export const readme = `## Tags

\`\`\`console
$ npx portable-doc tags docs
3  ops
1  Ops
1  ops/oncall
$ npx portable-doc tags docs --similar
ops (4 uses)
  3  ops
  1  Ops
$ npx portable-doc tags --rename ops operations docs --write
docs/pager.json: /meta/tags: ops -> operations
docs/pager.json: /blocks/1/content/1: #ops/oncall -> #operations/oncall
2 changes
\`\`\`

Docs carry tags in \`meta.tags\` (from front matter, Notion, Keep, Bear and more)
and as \`#tag\` nodes in their text, and a folder grows near-duplicates such as
\`ops\`, \`Ops\` and \`operations\`. \`tags\` lists each tag with its count of uses,
most used first; a nested tag such as \`ops/oncall\` is a tag of its own.
\`--docs\` lists the docs that use each tag, \`--similar\` groups the tags that
differ only by case, a plural s or a hyphen, and \`--json\` prints a list of
\`{ tag, count, docs }\` (with \`--similar\`, of \`{ uses, tags }\`).

\`--rename <old> <new>\` rewrites the tag in each doc's \`meta.tags\` (a tag already
there is not repeated) and in each \`#tag\` node or mark, nested tags too:
renaming \`ops\` turns \`#ops/oncall\` into \`#operations/oncall\`. \`--remove <tag>\`
drops the tag and those nested under it; a \`#tag\` node goes from the text. Each
change is printed; nothing is written without \`--write\` (\`--dry-run\` says so
outright), and a doc that would not validate after the change is left as it is
(exit 1). A folder stands for every \`.json\` doc under it; at most 10,000 docs
are read, each at most 32 MiB. Exit 2 for an unreadable file, bad JSON, a file
that is not a doc or one that cannot be written.

\`--index\` writes a page per topic: \`tags/<tag>.json\` under the first folder
given (or \`--out <folder>\`), each a list of links to the docs carrying the tag
with their \`meta.summary\` or first words, by title, and \`tags/index.json\`
linking every tag page with its count of docs. The pages carry
\`meta.generated: true\`, are rewritten on each run and are never read back as
docs; with \`lint.tags\` set, a tag outside it gets no page and a note.
\`publish --tag-pages\` adds the same pages to a site, in its own form.`;
