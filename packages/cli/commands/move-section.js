// SPDX-License-Identifier: Apache-2.0
// `portable-doc move-section`: cut one heading's section out of a doc into another, renaming ids that
// would clash there, and rewrite every #link to it across the folder.

import fs from 'node:fs';
import path from 'node:path';
import { toPlainText } from '@portable-doc/text';
import { validate } from '@portable-doc/validate';
import { isFolder, jsonFiles } from '../check.js';
import { readConfig } from '../config.js';
import { lossyAt } from '../json.js';
import { addresses } from '../link-list.js';
import { loadDoc } from '../load-doc.js';
import { hash, headingAnchors } from '../merge-links.js';
import { UsageError, errorLine, jsonText, parseArgs, readUtf8, writeWords } from '../shared.js';
import { places } from '../split-links.js';
import { shown } from '../words.js';
import { fragment, isRelative, target } from './links.js';
import { renameClashes } from './merge.js';
import { eachBlock } from './outline.js';
import { moved } from './relink.js';
import { MAX_DOCS, MAX_DOC_BYTES, gitTop, hrefTo } from './rename.js';
import { locate } from './section.js';

export const order = 9.75;
export const synopsis = '<from.json> <section> <to.json>';
export const summary = "move one heading's section into another doc and rewrite every #link to it";
export const usage = `Usage: portable-doc move-section <from.json> <#anchor | id> <to.json> [--after #anchor | --at end] [--root <folder>] [--dry-run] [--json]

Cuts the top-level heading named by its id or #anchor and the blocks after it up to the next heading
as high, as section cuts it, and puts them at the end of <to.json> (made, titled with the heading's
text, when it is not there). A block id the target already has gets -2, -3, as merge renames it.
Every #link to a block that moved, in the doc it left and in each doc under the root (./from.json#name),
becomes ./to.json#<its anchor there>, relative to the doc that links it, and the moved blocks' own
links still name the same places. It prints the move, each renamed id and each rewritten link.
  --after <#anchor>  put the section after that section of the target, not at its end
  --at end           put it at the end (the default)
  --root <folder>    the docs whose links follow (default: the git top, else the current folder),
                     less those portable-doc.json's exclude globs leave out
  --dry-run          print what would change; write nothing
  --json             print { moved: { from, to, section, blocks }, renamed: [{ path, from, to }],
                     changed: [{ file, path, from, to }] }
At most ${MAX_DOCS} docs are read, each at most 32 MiB, else it stops.
Exit: 0 moved (or, with --dry-run, would move), 1 a doc would not validate after the move (nothing
is written), 2 usage error, unreadable file, bad JSON, not a doc, a section the doc has not (naming
the closest), a doc whose rewrite would change a value, or a file that cannot be written.`;

export const flags = { '--after': 'after=', '--at': 'at=', '--root': 'root=', '--dry-run': 'dryRun', '--json': 'json' };
const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const blocksOf = (doc) => (Array.isArray(doc) ? doc : doc.blocks);
const hasId = (b) => typeof b.id === 'string' && b.id.trim() !== '';
const topOf = (p) => Number(/^\/blocks\/(\d+)/.exec(p)[1]);
const missing = (file, key, near) => `${shown(file)}: no section ${shown(key)}${near === undefined ? '' : `\nDid you mean ${shown(near)}?`}`;

/** Each block's #name after the move: its heading anchor, else its id. */
function namesOf(blocks) {
  const heads = new Map(headingAnchors(blocks).map(([name, b]) => [b, name]));
  return (b) => heads.get(b) ?? (hasId(b) ? b.id : null);
}

/**
 * The move in memory: `docs` ([{ file, doc, existed }], files absolute; the doc the section leaves first, then the
 * target when it is on disk, then every other doc whose links follow) are changed in place, each marked `changed`,
 * and a target not there is made, titled with the heading's text. { src, tgt, found, cut, renamed, changed }, or
 * { missing: { in: 'from' | 'to', key, near } } for a section a doc has not. The editor's Move section uses it too.
 */
export function moveSection(docs, key, toAbs, afterKey) {
  const src = docs[0];
  const fromAbs = src.file;
  const found = locate(blocksOf(src.doc), key);
  if (found.from === undefined) return { missing: { in: 'from', key, near: found.near } };
  const cut = blocksOf(src.doc).slice(found.from, found.to);
  const title = toPlainText([cut[0]]).trim();
  const fresh = docs[1]?.file !== toAbs;
  const tgt = fresh ? { file: toAbs, doc: { ...(title ? { title } : {}), blocks: [] }, existed: false } : docs[1];
  if (fresh) docs.splice(1, 0, tgt);
  let at = blocksOf(tgt.doc).length;
  if (afterKey !== undefined) {
    const after = locate(blocksOf(tgt.doc), afterKey);
    if (after.from === undefined) return { missing: { in: 'to', key: afterKey, near: after.near } };
    at = after.to;
  }

  // Every #name each of the two docs answers now, to the block it names; blocks keep who they are through the move.
  const before = new Map([[fromAbs, places(blocksOf(src.doc))], [toAbs, places(blocksOf(tgt.doc))]]);
  const goes = new Set();
  eachBlock(cut, (b) => void goes.add(b));
  const used = new Set();
  eachBlock(blocksOf(tgt.doc), (b) => void (hasId(b) && used.add(b.id)));
  const renamed = renameClashes(cut, used, toAbs).map((r) => ({ path: r.path.replace(/^\/blocks\/(\d+)/, (_, k) => `/blocks/${at + Number(k)}`), from: r.from, to: r.to }));
  blocksOf(src.doc).splice(found.from, cut.length);
  const joined = [...blocksOf(tgt.doc).slice(0, at), ...cut, ...blocksOf(tgt.doc).slice(at)];
  tgt.doc = Array.isArray(tgt.doc) ? joined : { ...tgt.doc, blocks: joined };
  const after = new Map([[fromAbs, namesOf(blocksOf(src.doc))], [toAbs, namesOf(joined)]]);

  const changed = [];
  for (const d of docs) {
    const blocks = blocksOf(d.doc);
    d.changed = d === src || d === tgt;
    for (const a of addresses(blocks)) {
      // A moved block's links were written in the doc it left: read them from there, write them for here.
      const origin = d === tgt && goes.has(blocks[topOf(a.path)]) ? fromAbs : d.file;
      if (!a.href.startsWith('#') && !isRelative(a.href)) continue;
      const file = a.href.startsWith('#') ? origin : path.resolve(path.dirname(origin), target(a.href));
      const name = fragment(a.href);
      const block = name === '' ? undefined : before.get(file)?.get(name);
      let href = null;
      if (block !== undefined) {
        const home = goes.has(block) ? toAbs : file;
        const now = after.get(home)(block);
        if (now === null || (home === file && now === name && origin === d.file)) continue;
        href = home === d.file ? hash(now) : `${hrefTo(path.dirname(d.file), home, a.href.startsWith('#') ? './' : a.href)}${hash(now)}`;
      } else if (origin !== d.file && isRelative(a.href)) {
        const part = a.href.replace(/[?#][\s\S]*$/, '');
        href = moved(a.href, part, hrefTo(path.dirname(d.file), file, part));
      }
      if (href === null || href === a.href) continue;
      for (const set of a.sets) set(href);
      changed.push({ file: path.relative('.', d.file), path: a.path, from: a.href, to: href });
      d.changed = true;
    }
  }
  return { src, tgt, found, cut, renamed, changed };
}

export async function run(args, io) {
  const { files: words, opts } = parseArgs(flags, args);
  if (words.length !== 3) throw new UsageError('give the doc, the section and the doc it goes to: move-section <from.json> <#anchor | id> <to.json>');
  const [from, key, to] = words;
  if (![from, to].every((f) => /\.json$/i.test(f))) throw new UsageError('both docs are .json files');
  const [fromAbs, toAbs] = [path.resolve(from), path.resolve(to)];
  if (fromAbs === toAbs) throw new UsageError('the section is in that doc already; name another doc');
  if (opts.after !== undefined && opts.at !== undefined) throw new UsageError('give --after or --at, not both');
  if (opts.at !== undefined && opts.at !== 'end') throw new UsageError(`--at takes only end, not "${shown(opts.at)}"`);
  const root = opts.root ?? gitTop();
  if (!isFolder(root)) throw new UsageError(`--root ${shown(root)} is not a folder`);
  const refuse = (why, code = 2) => (io.stderr(`${why}\n`), code);

  const fresh = !fs.existsSync(toAbs);
  const others = jsonFiles(root, readConfig(root)).map((f) => path.resolve(f)).filter((f) => f !== fromAbs && f !== toAbs);
  const list = [fromAbs, ...(fresh ? [] : [toAbs]), ...others];
  if (list.length > MAX_DOCS) throw new UsageError(`${list.length} .json files under ${shown(root)}, more than ${MAX_DOCS}; give a smaller --root`);
  const docs = [];
  for (const file of list) {
    if (fs.existsSync(file) && fs.statSync(file).size > MAX_DOC_BYTES) return refuse(`${shown(path.relative('.', file))} is over 32 MiB; give a --root without it`);
    const input = await loadDoc(file, io);
    if (input.failure && file !== fromAbs && file !== toAbs) continue; // a .json that is not a doc holds no link
    if (input.failure) return refuse(`${shown(input.name)}: ${input.failure.message}`);
    docs.push({ file, doc: input.doc, existed: true });
  }
  const result = moveSection(docs, key, toAbs, opts.after);
  if (result.missing) return refuse(missing(result.missing.in === 'from' ? from : to, result.missing.key, result.missing.near));
  const { cut, renamed, changed } = result;

  // Nothing is written until every doc it changes validates and keeps its values.
  const writes = docs.filter((d) => d.changed);
  for (const d of writes) {
    const name = shown(path.relative('.', d.file));
    const result = validate(d.doc);
    if (!result.ok) return refuse(`${errorLine(name, result.errors[0])}\nafter the move it would not validate, so nothing was moved`, 1);
    const lossy = d.existed ? lossyAt(readUtf8(d.file).replace(/^\uFEFF/, '')) : null;
    if (lossy) return refuse(`${name}: a rewrite would change a value at line ${lossy.line}, column ${lossy.column}, so nothing was moved`);
  }
  if (!opts.dryRun) {
    try {
      fs.mkdirSync(path.dirname(toAbs), { recursive: true });
      for (const d of writes) fs.writeFileSync(d.file, jsonText(d.doc));
    } catch (error) {
      return refuse(`cannot move: ${writeWords(error)}`);
    }
  }
  if (opts.json) return io.stdout(jsonText({ moved: { from, to, section: key, blocks: cut.length }, renamed, changed })), 0;
  const n = `${cut.length} block${cut.length === 1 ? '' : 's'}`;
  io.stdout(`${shown(from)} ${shown(key)} -> ${shown(to)}: ${n}${opts.dryRun ? ' (dry run)' : ''}\n`);
  io.stdout(renamed.map((r) => `${shown(to)}: ${shown(r.path)}: id ${shown(r.from)} -> ${shown(r.to)}\n`).join(''));
  io.stdout(changed.map((c) => `${shown(c.file)}: ${shown(c.path)}: ${shown(c.from)} -> ${shown(c.to)}\n`).join(''));
  return 0;
}

export const readme = `## Move section

\`\`\`console
$ npx portable-doc move-section guide.json '#install' install.json
guide.json #install -> install.json: 3 blocks
install.json: /blocks/2: id note -> note-2
guide.json: /blocks/1: #install -> ./install.json#install
notes/todo.json: /blocks/0: ../guide.json#install -> ../install.json#install
\`\`\`

Splitting a long guide one section at a time by hand means cutting JSON
from one file, pasting it into another and hunting down every \`#anchor\`
link. \`move-section\` cuts one top-level heading and the blocks under it, up
to the next heading as high, as \`section\` cuts it, and puts them at the end
of the target doc, or after one of its sections with \`--after #anchor\`. A
target that is not there is made, titled with the heading's text. A block id
the target already has gets \`-2\`, \`-3\`, as \`merge\` renames it. A section
the doc has not exits 2 and names the closest.

Every \`#link\` to a block that moved follows it: in the doc it left, and as
\`./from.json#name\` in each doc under the root (the git top, else the
current folder, or \`--root <folder>\`), each becomes \`./to.json#<its anchor
there>\`, relative to the doc that links it. The moved blocks' own links still
name the same places from their new doc. It prints the move, each renamed id
and each rewritten link; \`--dry-run\` prints the same and writes nothing, and
\`--json\` prints \`{ moved, renamed, changed }\`. Both docs, and each doc whose
links changed, must validate after the move, else nothing is written (exit
1). It reads at most 10,000 docs, each at most 32 MiB.`;
