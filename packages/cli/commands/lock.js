// SPDX-License-Identifier: Apache-2.0
// `portable-doc lock`: set locked on a block, or on every block of a heading's section, with a reason kept in
// meta.locks, so approved text is frozen without editing JSON; --list names each locked block across docs.
// `portable-doc unlock` (unlock.js) runs the same code the other way.

import fs from 'node:fs';
import { toPlainText } from '@portable-doc/text';
import { validate } from '@portable-doc/validate';
import { eachBlock } from '../block-walk.js';
import { isFolder, jsonFiles } from '../check.js';
import { closest } from '../closest.js';
import { lossyAt } from '../json.js';
import { loadDoc } from '../load-doc.js';
import { heads, locate } from '../move-section-core.js';
import { UsageError, errorLine, isRenderable, jsonText, moreLine, parseArgs, parseDoc, read, writeWords } from '../shared.js';
import { shown } from '../words.js';
import { utcToday } from './tasks.js';
import { MAX_DOCS, MAX_DOC_BYTES } from './rename.js';

export const order = 7.76;
export const synopsis = '<file>#<block> [--section] [--reason <text>] [--list]';
export const summary = "lock a block, or a heading's whole section, so approved text stays as it is, with the reason kept; or list the locked blocks";
export const usage = `Usage: portable-doc lock <file>#<block> [--section] [--reason <text>] [--date <day>]
       [--list <file or folder...>]

Sets locked true on one block, named after the # by a heading's #anchor or id (as section names
it), any block's id, or a block path such as /blocks/4; "guide.json legal" works as "guide.json#legal".
The editor's lsp then warns on an edit inside it. The doc is rewritten laid out as format lays it out.
  --section        lock the heading and every block of its section, up to the next heading as high
  --reason <text>  keep why in meta.locks, under the block's id (else its path), with the day
  --date <day>     the day kept with the reason, as YYYY-MM-DD (default today, UTC)
  --list           list each locked block in the docs given (a folder is every .json doc under it):
                   its doc, path, first words and reason
unlock <file>#<block> [--section] takes the lock and its reason off again.
Exit: 0 locked or listed, 1 the doc would not validate locked (nothing written), 2 usage error,
unreadable file, bad JSON, not a doc, a block or section the doc has not (naming the closest), a doc
whose repeated key or inexact number a rewrite would change, or a file that cannot be written.`;

export const flags = { '--section': 'section', '--reason': 'reason=', '--date': 'date=', '--list': 'list' };

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const hasId = (b) => typeof b.id === 'string' && b.id !== '';

/** The file and block a target names: "guide.json#legal", or the file and the block as two words. */
function target(files, verb) {
  const [first, second, ...extra] = files;
  if (first === undefined) throw new UsageError(`give a doc and a block: portable-doc ${verb} guide.json#legal`);
  if (first === '-' || first.startsWith('-#')) throw new UsageError(`${verb} rewrites a doc file, not stdin`);
  const at = second === undefined ? first.indexOf('#') : -1;
  const [file, key] = at === -1 ? [first, second] : [first.slice(0, at), first.slice(at + 1)];
  if (extra.length || (at !== -1 && second !== undefined)) throw new UsageError(`${verb} takes one doc and one block`);
  if (key === undefined || key === '' || key === '#') throw new UsageError(`give the block after a #: ${shown(file)}#<anchor, id or /blocks/n>`);
  return { file, key: key.startsWith('/') ? key : key.replace(/^#/, '') };
}

/** The blocks `key` names in `blocks`, each { block, path }: a section's top blocks with `section`, else the one block; or { near }. */
export function lockTargets(blocks, key, section) {
  // A heading by its id, #anchor or /blocks/n, as section finds it.
  const hit = locate(blocks, key);
  if (section) {
    if (hit.from === undefined) return { near: hit.near };
    return { blocks: blocks.slice(hit.from, hit.to).map((block, i) => ({ block, path: `/blocks/${hit.from + i}` })) };
  }
  if (hit.from !== undefined) return { blocks: [{ block: blocks[hit.from], path: `/blocks/${hit.from}` }] };
  let one;
  const ids = [];
  eachBlock(blocks, (b, path) => {
    if (hasId(b)) ids.push(b.id);
    if (!one && (path === key || b.id === key)) one = { block: b, path };
  });
  if (one) return { blocks: [one] };
  return { near: closest(key, [...heads(blocks).flatMap((h) => [...(h.id === null ? [] : [h.id]), `#${h.anchor}`]), ...ids]) };
}

/** meta.locks' entry for a block, kept under its id or its path, as an object or a list of { id }: { reason, date } or null. */
export function lockOf(doc, block, path) {
  const locks = isMap(doc) && isMap(doc.meta) ? doc.meta.locks : undefined;
  const keys = [...(hasId(block) ? [block.id] : []), path];
  const entry = Array.isArray(locks) ? locks.find((l) => isMap(l) && keys.includes(l.id)) : isMap(locks) ? keys.map((k) => locks[k]).find((e) => e !== undefined) : undefined;
  if (typeof entry === 'string') return { reason: entry };
  return isMap(entry) ? entry : null;
}

/** Lock (or with `unlock`, unlock) `targets` in `doc` in place; returns how many blocks changed. */
export function setLocks(doc, targets, { unlock = false, reason, date } = {}) {
  let changed = 0;
  for (const { block, path } of targets) {
    if (unlock ? Object.hasOwn(block, 'locked') : block.locked !== true) changed++;
    if (unlock) delete block.locked;
    else block.locked = true;
    // A meta that is not a map is left for validate to name.
    if (!isMap(doc) || (unlock ? !isMap(doc.meta) : reason === undefined || (doc.meta !== undefined && !isMap(doc.meta)))) continue;
    const key = hasId(block) ? block.id : path;
    const meta = doc.meta ?? (doc.meta = {});
    if (unlock) {
      if (Array.isArray(meta.locks)) meta.locks = meta.locks.filter((l) => !(isMap(l) && [key, path].includes(l.id)));
      else if (isMap(meta.locks)) for (const k of [key, path]) delete meta.locks[k];
      // The last lock gone takes meta.locks with it, and a meta it leaves empty.
      if ((Array.isArray(meta.locks) || isMap(meta.locks)) && Object.keys(meta.locks).length === 0) {
        delete meta.locks;
        if (Object.keys(meta).length === 0) delete doc.meta;
      }
    } else if (Array.isArray(meta.locks)) meta.locks = [...meta.locks.filter((l) => !(isMap(l) && l.id === key)), { id: key, reason, date }];
    else meta.locks = { ...(isMap(meta.locks) ? meta.locks : {}), [key]: { reason, date } };
  }
  return changed;
}

/** The first words of a block's text, at most 8, for --list. */
function firstWords(block) {
  const words = toPlainText([block]).split(/\s+/).filter(Boolean);
  return words.slice(0, 8).join(' ') + (words.length > 8 ? ' …' : '');
}

async function list(files, io) {
  if (!files.length) throw new UsageError('--list needs a doc or folder to read');
  if (files.includes('-')) throw new UsageError('--list reads files and folders, not stdin');
  const inputs = files.flatMap((f) => (isFolder(f) ? jsonFiles(f) : [f]));
  if (inputs.length > MAX_DOCS) throw new UsageError(`${inputs.length} docs, more than ${MAX_DOCS}; give a smaller folder`);
  let failed = false;
  const rows = [];
  for (const file of inputs) {
    if (fs.existsSync(file) && fs.statSync(file).size > MAX_DOC_BYTES) throw new UsageError(`${shown(file)} is over 32 MiB; give a folder without it`);
    const input = await loadDoc(file, io);
    if (input.failure) {
      failed = true;
      io.stderr(`${input.name}: ${input.failure.message}\n`);
      continue;
    }
    eachBlock(Array.isArray(input.doc) ? input.doc : input.doc.blocks, (block, path) => {
      if (block.locked !== true) return;
      const reason = lockOf(input.doc, block, path)?.reason;
      rows.push(`${shown(input.name)}  ${path}  ${shown(firstWords(block))}${typeof reason === 'string' ? `  (${shown(reason)})` : ''}\n`);
    });
  }
  io.stdout(rows.length ? rows.join('') : 'no locked blocks\n');
  return failed ? 2 : 0;
}

/** lock and unlock: `verb` is the command's name. */
export async function lockRun(args, io, verb) {
  const unlock = verb === 'unlock';
  const { files, opts } = parseArgs(unlock ? { '--section': 'section' } : flags, args);
  if (opts.list) {
    if (opts.section || opts.reason !== undefined || opts.date !== undefined) throw new UsageError('--list lists locks, so it takes no --section, --reason or --date');
    return list(files, io);
  }
  if (opts.date !== undefined && opts.reason === undefined) throw new UsageError('--date is the day kept with --reason');
  if (opts.date !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(opts.date)) throw new UsageError(`--date must be YYYY-MM-DD, not "${shown(opts.date)}"`);
  if (opts.reason !== undefined && opts.reason.trim() === '') throw new UsageError('--reason needs words');
  const { file, key } = target(files, verb);

  const input = await read(file, io);
  if (input.failure) return io.stderr(`${input.name}: ${input.failure.message}\n`), 2;
  const parsed = parseDoc(input.name, input.text);
  if (parsed.failure) return io.stderr(`${input.name}: ${parsed.failure.message}\n`), 2;
  const doc = parsed.doc;
  if (!isRenderable(doc)) return io.stderr(`${input.name}: not a doc: a blocks array or { "blocks": [...] }\n`), 2;
  if (Array.isArray(doc) && opts.reason !== undefined) return io.stderr(`${input.name}: a bare blocks array has no meta to keep --reason in\n`), 2;
  const found = lockTargets(Array.isArray(doc) ? doc : doc.blocks, key, opts.section);
  if (!found.blocks) {
    const what = opts.section ? 'section' : 'block';
    return io.stderr(`${input.name}: no ${what} ${shown(key)}${found.near === undefined ? '' : `\nDid you mean ${shown(found.near)}?`}\n`), 2;
  }
  const before = jsonText(doc);
  const changed = setLocks(doc, found.blocks, { unlock, reason: opts.reason, date: opts.date ?? utcToday() });
  const n = found.blocks.length;
  const where = `${n} block${n === 1 ? '' : 's'} at ${shown(key)}`;
  if (jsonText(doc) === before) return io.stdout(`${input.name}: nothing to ${verb}, ${where} ${unlock ? 'not locked' : 'locked already'}\n`), 0;
  const result = validate(doc);
  if (!result.ok) {
    io.stderr(result.errors.map((e) => `${errorLine(input.name, e)}\n`).join('') + moreLine(input.name, result.more));
    return io.stderr(`${input.name}: not ${verb}ed, the doc would not validate\n`), 1;
  }
  const lossy = lossyAt(input.text);
  if (lossy) return io.stderr(`${input.name}: left as it is, as a rewrite would change a value at line ${lossy.line}, column ${lossy.column}: ${shown(lossy.message)}\n`), 2;
  try {
    fs.writeFileSync(file, jsonText(doc));
  } catch (error) {
    return io.stderr(`${shown(file)}: cannot write: ${writeWords(error)}\n`), 2;
  }
  io.stdout(`${input.name}: ${verb}ed ${where}${changed === n ? '' : ` (${changed} changed)`}${opts.reason === undefined ? '' : ', reason kept'}\n`);
  return 0;
}

export const run = (args, io) => lockRun(args, io, 'lock');

export const readme = `## Lock

\`\`\`console
$ npx portable-doc lock guide.json#install --section --reason "Approved by counsel"
guide.json: locked 2 blocks at install, reason kept
$ npx portable-doc lock --list docs
no locked blocks
$ npx portable-doc unlock guide.json#install --section
guide.json: unlocked 2 blocks at install
\`\`\`

Approved legal or policy text is frozen by setting \`locked\` on its blocks, which
the editor's \`lsp\` then warns on when edited. \`lock\` sets it without editing JSON:
on one block, named after the \`#\` by a heading's anchor or id (as \`section\` names
it), any block's id or a block path such as \`/blocks/4\`, or with \`--section\` on the
heading and every block of its section. \`--reason\` keeps why in \`meta.locks\`, under
the block's id (else its path), with the day (\`--date YYYY-MM-DD\`, default today).
A name the doc has not exits 2 and names the closest. The doc is rewritten as
\`format\` lays it out, and only when it still validates. \`unlock\` takes the lock
and its reason off again. \`lock --list\` prints each locked block in the docs or
folders given, with its doc, path, first words and reason.`;
