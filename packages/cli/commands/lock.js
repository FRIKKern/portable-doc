// SPDX-License-Identifier: Apache-2.0
// `portable-doc lock` and `unlock`: set or clear locked: true on a block, or on every block of a heading's section,
// named by #anchor, id or block path, and keep a reason and a day in meta.locks, so approved text is frozen without
// editing JSON by hand. check --locked-changed and the editor hold locked blocks; lock --list names them.

import path from 'node:path';
import { eachBlock } from '../block-walk.js';
import { isFolder, jsonFiles } from '../check.js';
import { firstWords } from '../check-locked.js';
import { closest } from '../closest.js';
import { readConfig } from '../config.js';
import { writeFileGiven } from '../inside-folder.js';
import { lossyAt } from '../json.js';
import { loadDoc } from '../load-doc.js';
import { locate } from '../move-section-core.js';
import { UsageError, isRenderable, jsonText, parseArgs, parseDoc, read, writeWords } from '../shared.js';
import { shown } from '../words.js';
import { utcToday } from './tasks.js';

export const order = 8.86;
export const synopsis = '<file>#<anchor or /blocks/n> [--section] [--reason <text>] [--date <date>] [--list]';
export const summary = 'lock a block or a whole section so its approved text cannot change silently, or list the locked blocks';
export const usage = `Usage: portable-doc lock <file>#<anchor | id | /blocks/n> [--section] [--reason <text>] [--date <date>]
       portable-doc lock --list <folder>

Sets locked: true on the block named by its #anchor, its id or its block path (also given apart,
as <file> <anchor>), as section names a heading. check --locked-changed then fails a change to it,
and the editor warns on one. unlock clears it.
  --section        lock the heading and every block of its section, up to the next heading as high
  --reason <text>  keep why in the doc's meta.locks, by block id (by block path for a block with no id),
                   as { reason, date }
  --date <date>    the day kept with --reason, as YYYY-MM-DD; today (UTC) when not given
  --list           list each locked block under the folders and files given (the working folder when
                   none): its doc, path, first words and reason
Exit: 0 locked or listed, 2 usage error, unreadable file, bad JSON, not a doc, a block the doc has not
(naming the closest), or a file it cannot write.`;

export const flags = { '--section': 'section', '--reason': 'reason=', '--date': 'date=', '--list': 'list' };

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const isDay = (d) => DAY.test(d) && !Number.isNaN(Date.parse(`${d}T00:00:00Z`)) && new Date(`${d}T00:00:00Z`).toISOString().startsWith(d);
const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const idOf = (block) => (typeof block.id === 'string' && block.id !== '' ? block.id : undefined);

export const run = (args, io) => change(args, io, true);

/** The meta.locks entry of a block at `at`, by its id or its path, as { reason, date }; undefined when none. */
export function lockOf(locks, block, at) {
  const names = [idOf(block), at].filter(Boolean);
  const entry = Array.isArray(locks) ? locks.find((l) => isMap(l) && names.includes(l.id)) : isMap(locks) ? names.map((n) => (Object.hasOwn(locks, n) ? locks[n] : undefined)).find((e) => e !== undefined) : undefined;
  return typeof entry === 'string' ? { reason: entry } : isMap(entry) ? entry : undefined;
}

/** The blocks `key` names under `blocks`: { hits: [{ block, path }] }, or { near } (the closest name, maybe undefined). */
export function targets(blocks, key, section) {
  if (section) {
    const found = locate(blocks, key);
    if (found.from === undefined) return { near: found.near };
    return { hits: blocks.slice(found.from, found.to).map((block, i) => ({ block, path: `/blocks/${found.from + i}` })) };
  }
  const all = [];
  eachBlock(blocks, (block, at) => void all.push({ block, path: at }));
  const hit = all.find((h) => h.path === key) ?? all.find((h) => idOf(h.block) === key);
  if (hit) return { hits: [hit] };
  const found = locate(blocks, key);
  if (found.from !== undefined) return { hits: [{ block: blocks[found.from], path: `/blocks/${found.from}` }] };
  return { near: found.near ?? closest(key, all.map((h) => idOf(h.block)).filter(Boolean)) };
}

/** lock (`on` true) or unlock: one doc's blocks, written back as format writes it. */
export async function change(args, io, on) {
  const verb = on ? 'lock' : 'unlock';
  const { files, opts } = parseArgs(on ? flags : { '--section': 'section' }, args);
  if (files.includes('-')) throw new UsageError(`${verb} reads files and folders, not stdin`);
  if (opts.list) {
    if (opts.section || opts.reason !== undefined || opts.date !== undefined) throw new UsageError('--list lists the locked blocks, so it takes no --section, --reason or --date');
    return list(files.length ? files : ['.'], io);
  }
  const [target, second, ...extra] = files;
  if (target === undefined) throw new UsageError(`give a block to ${verb}: <file>#<anchor>, <file>#/blocks/n or <file> <id>`);
  if (extra.length) throw new UsageError(`${verb} takes one doc and one block`);
  const cut = second === undefined ? target.indexOf('#') : -1;
  const file = cut < 0 ? target : target.slice(0, cut);
  const key = second ?? (cut < 0 ? '' : target.slice(cut + 1));
  if (!key) throw new UsageError(`name the block after the doc: ${shown(file)}#<anchor>, ${shown(file)}#/blocks/n or ${shown(file)} <id>`);
  if (isFolder(file)) throw new UsageError(`${shown(file)} is a folder: ${verb} takes one doc${on ? ', --list lists a folder' : ''}`);
  if (opts.date !== undefined && opts.reason === undefined) throw new UsageError('--date is the day kept with --reason');
  const reason = opts.reason?.trim();
  if (opts.reason !== undefined && !reason) throw new UsageError('--reason needs words: why the text is locked');
  const date = opts.date ?? utcToday();
  if (!isDay(date)) throw new UsageError(`--date ${shown(date)} is not a day as YYYY-MM-DD`);

  const raw = await read(file, io);
  const input = raw.failure ? raw : parseDoc(raw.name, raw.text);
  if (input.failure) return io.stderr(`${input.name}: ${input.failure.message}\n`), 2;
  const doc = input.doc;
  if (!isRenderable(doc)) return io.stderr(`${input.name}: not a doc: a blocks array or { "blocks": [...] }\n`), 2;
  // A doc whose keys or numbers JSON.parse would not keep as written is refused, as format refuses it.
  const lossy = lossyAt(raw.text);
  if (lossy) return io.stderr(`${input.name}: ${shown(`left as it is, as a rewrite would change a value at line ${lossy.line}, column ${lossy.column}: ${lossy.message}`)}\n`), 2;
  if (reason && Array.isArray(doc)) return io.stderr(`${input.name}: a bare blocks array has no meta to keep --reason in; make it { "blocks": [...] }\n`), 2;
  const found = targets(Array.isArray(doc) ? doc : doc.blocks, key, opts.section);
  if (!found.hits) return io.stderr(`${input.name}: no ${opts.section ? 'section' : 'block'} ${shown(key)}${found.near === undefined ? '' : `\nDid you mean ${shown(found.near)}?`}\n`), 2;

  const meta = isMap(doc) && isMap(doc.meta) ? doc.meta : undefined;
  for (const { block, path: at } of found.hits) {
    const name = idOf(block) ?? at;
    const locks = meta?.locks;
    // unlock drops the block's reason; lock drops it only for the new one --reason gives.
    if (Array.isArray(locks) && (!on || reason)) meta.locks = locks.filter((l) => !(isMap(l) && (l.id === name || l.id === at)));
    else if (isMap(locks) && (!on || reason)) for (const n of new Set([name, at])) delete locks[n];
    if (on) {
      block.locked = true;
      if (reason) {
        doc.meta = isMap(doc.meta) ? doc.meta : {};
        if (Array.isArray(doc.meta.locks)) doc.meta.locks.push({ id: name, reason, date });
        else doc.meta.locks = { ...(isMap(doc.meta.locks) ? doc.meta.locks : {}), [name]: { reason, date } };
      }
    } else delete block.locked;
  }
  if (isMap(doc) && isMap(doc.meta) && doc.meta.locks !== undefined && Object.keys(doc.meta.locks).length === 0) delete doc.meta.locks;
  try {
    writeFileGiven(file, jsonText(doc));
  } catch (error) {
    return io.stderr(`${shown(file)}: cannot write: ${writeWords(error)}\n`), 2;
  }
  const n = found.hits.length;
  io.stdout(`${input.name}: ${verb}ed ${shown(key)}, ${n} block${n === 1 ? '' : 's'}${reason ? ` (${shown(reason)}, ${date})` : ''}\n`);
  return 0;
}

/** --list: each locked block under `inputs`, with its doc, path, first words and reason. */
async function list(inputs, io) {
  const config = readConfig(isFolder(inputs[0]) ? inputs[0] : path.dirname(path.resolve(inputs[0])));
  const lines = [];
  let failed = false;
  for (const file of inputs.flatMap((f) => (isFolder(f) ? jsonFiles(f, config) : [f]))) {
    const input = await loadDoc(file, io);
    if (input.failure) {
      failed = true;
      io.stderr(`${input.name}: ${input.failure.message}\n`);
      continue;
    }
    const { doc } = input;
    const locks = isMap(doc) && isMap(doc.meta) ? doc.meta.locks : undefined;
    eachBlock(Array.isArray(doc) ? doc : doc.blocks, (block, at) => {
      if (block.locked !== true) return;
      const lock = lockOf(locks, block, at);
      const why = typeof lock?.reason === 'string' && lock.reason.trim() ? `: ${shown(lock.reason.trim())}${typeof lock.date === 'string' ? ` (${shown(lock.date)})` : ''}` : '';
      lines.push(`${shown(input.name)} ${at} ${firstWords(block)}${why}\n`);
    });
  }
  if (failed) return 2;
  io.stdout(lines.length ? lines.join('') : 'no locked blocks\n');
  return 0;
}

export const readme = `## Lock

\`\`\`console
$ npx portable-doc lock guide.json#install --section --reason "approved by counsel" --date 2026-12-01
guide.json: locked install, 2 blocks (approved by counsel, 2026-12-01)
$ npx portable-doc lock --list guide.json
guide.json /blocks/2 "Install": approved by counsel (2026-12-01)
guide.json /blocks/3 "Install the CLI with npm, then run check…": approved by counsel (2026-12-01)
\`\`\`

Legal and policy text, once approved, should not change in passing. \`lock\`
sets \`locked: true\` on the block named after the doc by its \`#anchor\`, its
id or its block path (\`guide.json#/blocks/4\`), and with \`--section\` on the
heading and every block of its section, cut as \`section\` cuts it.
\`--reason\` keeps why in the doc's \`meta.locks\`, by block id (by block path
for a block with no id), as \`{ reason, date }\` (\`--date\`, else today), where
\`check --locked-changed\` and the editor's hover read it. The doc is written
back as \`format\` writes it. A name the doc has not exits 2 and names the
closest. \`lock --list docs\` prints each locked block with its doc, path,
first words and reason. \`portable-doc unlock guide.json#install --section\`
clears the locks and their reasons.`;
