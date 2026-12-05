// SPDX-License-Identifier: Apache-2.0
// `portable-doc lock`: set locked on a block, or on every block of a heading's section, named by
// <file>#<anchor, id or block path>, with --reason kept in meta.locks; --list names every locked
// block under a folder. `portable-doc unlock` (unlock.js) takes them off again.

import fs from 'node:fs';
import path from 'node:path';
import { toPlainText } from '@portable-doc/text';
import { eachBlock } from '../block-walk.js';
import { isFolder, jsonFiles } from '../check.js';
import { closest } from '../closest.js';
import { readConfig } from '../config.js';
import { lossyAt } from '../json.js';
import { loadDoc } from '../load-doc.js';
import { heads, locate } from '../move-section-core.js';
import { UsageError, isRenderable, jsonText, parseArgs, parseDoc, read, writeWords } from '../shared.js';
import { shown } from '../words.js';
import { utcToday } from './tasks.js';

export const order = 8.812;
export const synopsis = '<file#target> [--section] [--reason <text>] [--date <date>] [--list]';
export const summary = 'freeze a block or a whole section, named by anchor, id or path, with a reason; or list the locked blocks';
export const usage = `Usage: portable-doc lock <file>#<target> [--section] [--reason <text>] [--date <date>]
       portable-doc lock --list <folder>

Sets locked: true on the block <target> names: a heading's #anchor (as render --heading-ids writes
it), any block's id, or a block path such as /blocks/4 (guide.json#/blocks/4); the target may also
come as a second argument. The reason goes in the doc's meta.locks, keyed by the block's id (its
path when it has none), as { reason, date }, which the editor's hover on the block shows. The doc
is written back laid out as format lays it out. unlock takes a lock off again.
  --section        the target is a top-level heading: lock it and every block up to the next
                   heading as high, as section cuts it
  --reason <text>  why the text is frozen, such as who approved it
  --date <date>    the day of the lock, as YYYY-MM-DD; today (UTC) when not given
  --list           name every locked block in the docs under the folders and files given (the
                   working folder when none): doc, path, first words and reason; a JSON
                   file in a folder that is no doc is passed over
Exit: 0 locked or listed, 2 usage error, unreadable file, bad JSON, not a doc, a target the doc
has not (naming the closest), or a file it cannot write.`;

export const flags = { '--section': 'section', '--reason': 'reason=', '--date': 'date=', '--list': 'list' };

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const isDay = (d) => DAY.test(d) && !Number.isNaN(Date.parse(`${d}T00:00:00Z`)) && new Date(`${d}T00:00:00Z`).toISOString().startsWith(d);
const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const hasId = (b) => typeof b.id === 'string' && b.id !== '';
const topOf = (at) => Number(/^\/blocks\/(\d+)/.exec(at)[1]);

/** <file>#<target>, or <file> <target>: { file, target }. */
function split(files, verb) {
  if (files.includes('-')) throw new UsageError(`${verb} reads a doc file, not stdin`);
  const [first, second, ...extra] = files;
  if (first === undefined) throw new UsageError(`give a doc and a block: ${verb} guide.json#legal`);
  const hash = second === undefined ? first.indexOf('#') : -1;
  if (extra.length) throw new UsageError(`${verb} takes one doc and one target`);
  const target = second ?? (hash > 0 ? first.slice(hash + 1) : '');
  if (!target) throw new UsageError(`name the block after a #: ${verb} ${shown(first)}#<anchor, id or /blocks/n>`);
  return { file: hash > 0 ? first.slice(0, hash) : first, target };
}

/**
 * The blocks `target` (an id, a heading's anchor with or without #, or a block path) names in `blocks`, as
 * [{ block, path }]: that one block, or with `section` the heading's whole section, nested blocks too.
 * Else { near }, the closest id or #anchor, and `heading: false` when the block is there but no heading.
 */
export function targets(blocks, target, section) {
  const all = [];
  eachBlock(blocks, (block, at) => void all.push({ block, path: at }));
  const key = target.startsWith('#/') ? target.slice(1) : target;
  const found = locate(blocks, key);
  if (section) {
    if (found.from !== undefined) return { at: all.filter((b) => topOf(b.path) >= found.from && topOf(b.path) < found.to) };
    return { near: found.near, heading: all.some((b) => b.path === key || b.block.id === key) ? false : undefined };
  }
  const hit = all.find((b) => b.path === key) ?? all.find((b) => b.block.id === key) ?? all.find((b) => found.from !== undefined && b.path === `/blocks/${found.from}`);
  if (hit) return { at: [hit] };
  return { near: closest(key, [...all.filter((b) => hasId(b.block)).map((b) => b.block.id), ...heads(blocks).map((h) => `#${h.anchor}`)]) };
}

/** A meta.locks value (a map by id or path, or a list of { id, reason, date }) with the entries for `keys` taken out and `put` ([key, { reason, date }]) put in. */
export function relock(locks, keys, put = []) {
  if (Array.isArray(locks)) return [...locks.filter((e) => !(isMap(e) && keys.includes(e.id))), ...put.map(([id, entry]) => ({ id, ...entry }))];
  const out = Object.fromEntries(Object.entries(isMap(locks) ? locks : {}).filter(([k]) => !keys.includes(k)));
  for (const [k, entry] of put) out[k] = entry;
  return out;
}

/** The meta.locks entry of a block: { reason, date } or {}. */
function lockOf(locks, block, at) {
  const keys = [...(hasId(block) ? [block.id] : []), at];
  const entry = Array.isArray(locks) ? locks.find((e) => isMap(e) && keys.includes(e.id)) : isMap(locks) ? keys.map((k) => locks[k]).find((e) => e !== undefined) : undefined;
  if (typeof entry === 'string') return { reason: entry };
  return isMap(entry) ? { ...(typeof entry.reason === 'string' ? { reason: entry.reason } : {}), ...(typeof entry.date === 'string' ? { date: entry.date } : {}) } : {};
}

/** lock and unlock of one doc's blocks: `on` true locks, false unlocks. */
export async function change(args, io, on) {
  const verb = on ? 'lock' : 'unlock';
  const { files, opts } = parseArgs(on ? flags : { '--section': 'section' }, args);
  const { file, target } = split(files, verb);
  if (isFolder(file)) throw new UsageError(`${shown(file)} is a folder: ${verb} takes one doc${on ? ', --list lists a folder' : ''}`);
  const date = opts.date ?? utcToday();
  if (on && !isDay(date)) throw new UsageError(`--date ${shown(date)} is not a day as YYYY-MM-DD`);
  if (on && opts.reason !== undefined && !opts.reason.trim()) throw new UsageError('--reason is empty: say why the text is frozen');
  const raw = await read(file, io);
  const input = raw.failure ? raw : parseDoc(raw.name, raw.text);
  if (input.failure) return io.stderr(`${input.name}: ${input.failure.message}\n`), 2;
  const doc = input.doc;
  if (!isRenderable(doc)) return io.stderr(`${input.name}: not a doc: a blocks array or { "blocks": [...] }\n`), 2;
  if (Array.isArray(doc) && opts.reason !== undefined) return io.stderr(`${input.name}: a bare blocks list has no meta to keep --reason in\n`), 2;
  const found = targets(Array.isArray(doc) ? doc : doc.blocks, target, opts.section);
  if (!found.at) {
    const why = found.heading === false ? `${shown(target)} is no top-level heading, so --section has no section to ${verb}` : `no block ${shown(target)}`;
    return io.stderr(`${input.name}: ${why}${found.near === undefined ? '' : `\nDid you mean ${shown(found.near)}?`}\n`), 2;
  }
  // A doc whose keys or numbers JSON.parse would not keep as written is refused, as format refuses it.
  const lossy = lossyAt(raw.text);
  if (lossy) return io.stderr(`${input.name}: ${shown(`left as it is, as a rewrite would change a value at line ${lossy.line}, column ${lossy.column}: ${lossy.message}`)}\n`), 2;
  for (const { block } of found.at) {
    if (on) block.locked = true;
    else delete block.locked;
  }
  let out = doc;
  const meta = isMap(doc.meta) ? doc.meta : undefined;
  if (!Array.isArray(doc) && (meta?.locks !== undefined || opts.reason !== undefined)) {
    const keys = found.at.flatMap(({ block, path: at }) => [at, ...(hasId(block) ? [block.id] : [])]);
    const put = on && opts.reason !== undefined ? found.at.map(({ block, path: at }) => [hasId(block) ? block.id : at, { reason: opts.reason, date }]) : [];
    const locks = relock(meta?.locks, keys, put);
    const next = { ...meta, locks };
    if (!(Array.isArray(locks) ? locks.length : Object.keys(locks).length)) delete next.locks;
    out = { ...doc, meta: next };
    // meta that held only the locks just taken off goes with them.
    if (!Object.keys(next).length) delete out.meta;
  }
  try {
    fs.writeFileSync(file, jsonText(out));
  } catch (error) {
    return io.stderr(`${shown(file)}: cannot write: ${writeWords(error)}\n`), 2;
  }
  const n = found.at.length;
  io.stdout(`${input.name}: ${verb}ed ${n} block${n === 1 ? '' : 's'} at ${shown(target)}\n`);
  return 0;
}

export async function run(args, io) {
  const { files, opts } = parseArgs(flags, args);
  if (!opts.list) return change(args, io, true);
  const given = [['--section', opts.section], ['--reason', opts.reason], ['--date', opts.date]].find(([, v]) => v !== undefined);
  if (given) throw new UsageError(`${given[0]} locks a block, so it cannot go with --list`);
  if (files.includes('-')) throw new UsageError('lock --list reads files and folders, not stdin');
  const inputs = files.length ? files : ['.'];
  const config = readConfig(isFolder(inputs[0]) ? inputs[0] : path.dirname(path.resolve(inputs[0])));
  const lines = [];
  let failed = false;
  // A JSON file found in a folder that is no doc (package.json, a broken draft) holds no locked
  // block, so it is passed over; a file named on its own must be a doc.
  for (const { name, found } of inputs.flatMap((f) => (isFolder(f) ? jsonFiles(f, config).map((n) => ({ name: n, found: true })) : [{ name: f }]))) {
    const input = await loadDoc(name, io);
    if (input.failure) {
      if (found) continue;
      failed = true;
      io.stderr(`${input.name}: ${input.failure.message}\n`);
      continue;
    }
    const locks = isMap(input.doc.meta) ? input.doc.meta.locks : undefined;
    eachBlock(Array.isArray(input.doc) ? input.doc : input.doc.blocks, (block, at) => {
      if (block.locked !== true) return;
      const { reason, date } = lockOf(locks, block, at);
      const words = toPlainText([block]).trim().split(/\s+/).filter(Boolean);
      const first = words.length > 8 ? `${words.slice(0, 8).join(' ')}…` : words.join(' ');
      lines.push(`${shown(input.name)} ${at}  ${first ? shown(first) : `(${block.type})`}${reason === undefined ? '' : `  ${shown(reason)}${date === undefined ? '' : ` (${shown(date)})`}`}\n`);
    });
  }
  if (failed) return 2;
  io.stdout(lines.length ? lines.join('') : 'no locked blocks\n');
  return 0;
}

export const readme = `## Locking blocks

\`\`\`console
$ npx portable-doc lock 'guide.json#install' --section --reason 'approved by counsel'
guide.json: locked 4 blocks at install
$ npx portable-doc lock --list .
\`\`\`

Approved legal or policy text is frozen by setting \`locked\` on its blocks;
\`lock\` does that without hand-editing JSON. \`lock guide.json#legal\` sets
\`locked: true\` on the block the target names: a heading's \`#anchor\` (as
\`render --heading-ids\` writes it), any block's id, or a block path such as
\`guide.json#/blocks/4\`. \`--section\` locks the heading and every block up to
the next heading as high, as \`section\` cuts it. \`--reason\` keeps why in
\`meta.locks\`, keyed by the block's id (its path when it has none), as
\`{ reason, date }\` (\`--date\` sets the day, today when not given), which the
editor's hover on a locked block shows. A target the doc has not exits 2 and
names the closest. \`unlock guide.json#legal\` (\`--section\` for the whole
section) takes the locks and their reasons off again. \`lock --list docs\`
names every locked block under the folder with its doc, path, first words
and reason.`;
