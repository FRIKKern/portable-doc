// SPDX-License-Identifier: Apache-2.0
// `portable-doc tags`: every tag across docs, in meta.tags and as #tag nodes, with its count and docs;
// --similar groups near-duplicates, --rename and --remove rewrite a tag everywhere if each doc still validates.

import fs from 'node:fs';
import { MAX_VALUE_DEPTH, validate } from '@portable-doc/validate';
import { isFolder, jsonFiles } from '../check.js';
import { lossyAt } from '../json.js';
import { loadDoc } from '../load-doc.js';
import { UsageError, jsonText, parseArgs, readUtf8, writeWords } from '../shared.js';
import { shown } from '../words.js';
import { MAX_DOCS, MAX_DOC_BYTES } from './rename.js';

export const order = 7.652;
export const synopsis = '<file or folder...> [--rename <old> <new>] [--remove <tag>]';
export const summary = 'list the tags across docs with their counts, group near-duplicates, or rename or remove one everywhere';
export const usage = `Usage: portable-doc tags <file or folder...> [--docs] [--similar] [--json]
                         [--rename <old> <new> | --remove <tag>] [--write | --dry-run]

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
Exit: 0 listed or changed, 1 a doc would not validate after the change and is not written,
2 usage error, unreadable file, bad JSON, not a doc, a doc whose repeated key or inexact number
a rewrite would change, or a file that cannot be written.`;

export const flags = { '--docs': 'docs', '--similar': 'similar', '--json': 'json', '--rename': 'rename', '--remove': 'remove=', '--write': 'write', '--dry-run': 'dryRun' };

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
/** A tag's group key for --similar: case folded, hyphens out and a plural s off each part. */
export const similarKey = (tag) => tag.toLowerCase().split('/').map((p) => p.replace(/-/g, '').replace(/(.)s$/, '$1')).join('/');
const tagName = (v) => (typeof v.name === 'string' ? v.name : isMap(v.attrs) && typeof v.attrs.name === 'string' ? v.attrs.name : undefined);

/** Each tag in `doc`: { tag, at, holder, key, index }, where holder[key] is the name, or holder (a list) holds the node at index. */
export function* tagsOf(doc) {
  if (isMap(doc) && isMap(doc.meta) && Array.isArray(doc.meta.tags)) {
    for (const [i, tag] of doc.meta.tags.entries()) if (typeof tag === 'string') yield { tag, at: '/meta/tags', meta: true, index: i };
  }
  const walk = function* (v, at, depth) {
    if (depth >= MAX_VALUE_DEPTH || v === null || typeof v !== 'object') return;
    if (Array.isArray(v)) {
      for (let i = 0; i < v.length; i++) {
        const x = v[i];
        const name = isMap(x) && x.type === 'tag' ? tagName(x) : undefined;
        if (name !== undefined) yield { tag: name, at: `${at}/${i}`, list: v, index: i, node: x };
        else yield* walk(x, `${at}/${i}`, depth + 1);
      }
      return;
    }
    for (const [k, x] of Object.entries(v)) yield* walk(x, `${at}/${k}`, depth + 1);
  };
  yield* walk(Array.isArray(doc) ? doc : doc.blocks, Array.isArray(doc) ? '' : '/blocks', 0);
}

const under = (tag, old) => tag === old || tag.startsWith(`${old}/`);

/** Rename `from` to `to` (or remove it when `to` is null) in `doc`, in place: [{ at, before, after }]. */
export function retag(doc, from, to) {
  const changes = [];
  const found = [...tagsOf(doc)].filter((t) => under(t.tag, from));
  // Back to front, so a node taken out of a list leaves the earlier indexes as they were.
  for (const t of found.filter((t) => !t.meta).reverse()) {
    const after = to === null ? null : to + t.tag.slice(from.length);
    if (after === null) t.list.splice(t.index, 1);
    else if (typeof t.node.name === 'string') t.node.name = after;
    else t.node.attrs.name = after;
    changes.unshift({ at: t.at, before: `#${t.tag}`, after: after === null ? null : `#${after}` });
  }
  const metaChanges = [];
  if (found.some((t) => t.meta)) {
    const next = [];
    for (const tag of doc.meta.tags) {
      const after = typeof tag !== 'string' || !under(tag, from) ? tag : to === null ? null : to + tag.slice(from.length);
      if (after !== tag) metaChanges.push({ at: '/meta/tags', before: tag, after });
      if (after !== null && !next.includes(after)) next.push(after);
    }
    doc.meta.tags = next;
  }
  return [...metaChanges, ...changes];
}

/** The rows of `docs` ([{ file, doc }]): [{ tag, count, docs }], most used first. */
export function tagRows(docs) {
  const rows = new Map();
  for (const { file, doc } of docs) {
    for (const { tag } of tagsOf(doc)) {
      const row = rows.get(tag) ?? { tag, count: 0, docs: [] };
      rows.set(tag, row);
      row.count++;
      if (row.docs.at(-1) !== file) row.docs.push(file);
    }
  }
  return [...rows.values()].sort((a, b) => b.count - a.count || (a.tag < b.tag ? -1 : a.tag > b.tag ? 1 : 0));
}

/** The groups of `rows` that differ only by case, a plural s or a hyphen: [{ uses, tags: [{ tag, count }] }], two tags or more. */
export function similar(rows) {
  const groups = new Map();
  for (const { tag, count } of rows) {
    const key = similarKey(tag);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push({ tag, count });
  }
  return [...groups.values()].filter((g) => g.length > 1).map((tags) => ({ uses: tags.reduce((n, t) => n + t.count, 0), tags })).sort((a, b) => b.uses - a.uses);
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
  if (!changing && (opts.write || opts.dryRun)) throw new UsageError(`${opts.write ? '--write' : '--dry-run'} goes with --rename or --remove`);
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
that is not a doc or one that cannot be written.`;
