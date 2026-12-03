// SPDX-License-Identifier: Apache-2.0
// `import <Joplin RAW export> -o folder`: one .md file per item, its text then a trailer of key: value
// lines (id, parent_id, created_time, updated_time, …, type_), read from the end up to a blank line as
// Joplin reads it. type_ 1 is a note, 2 a notebook, 4 a resource (its file in resources/<id>.<ext>),
// 5 a tag and 6 a note-tag link. Each note is a doc at <notebook path>/<slug of its title or first
// words>.json (-2, -3 for a clash), the notebooks' names slugs of theirs: title from its first line,
// meta.tags from its note-tag links, meta.date and meta.updated as ISO 8601, its body read as Markdown.
// A :/<id> address is the resource's file, copied to <doc>-files/, or the other note's doc, relative.
// Each item draws on its own meter (import-work.js): charged its length before it is read and each
// trailer line a block's work; the note's Markdown is read on the same meter and so is each step up its
// notebooks and each :/ address. Only the folder's own files are read (no symlink); nothing is fetched.

import fs from 'node:fs';
import path from 'node:path';
import { meterFor } from '@portable-doc/text';
import { slug } from './anchors.js';
import { convert } from './commands/import.js';
import { unique } from './feed-import.js';
import { isFolder } from './check.js';
import { MAX_ATTACHMENT } from './keep-import.js';
import { UsageError, jsonText, readWords, writeWords } from './shared.js';
import { shown } from './words.js';

// A block's work beyond its bytes, what a table cell costs (import-work.js CELL_WORK).
const BLOCK_WORK = 64;
const ID = /^[0-9a-f]{32}$/;
const files = (folder) => fs.readdirSync(folder, { withFileTypes: true }).filter((e) => e.isFile()).map((e) => e.name).sort();
const items = (folder) => files(folder).filter((n) => /\.md$/i.test(n));
const trailed = (s) => /(?:^|\n)id: [0-9a-f]{32}\r?\n/.test(s) && /(?:^|\n)type_: \d+\s*$/.test(s);

/** A Joplin RAW export: one of its first 20 .md files (each up to 1 MiB) ends in a trailer with an id and a type_. */
export function isJoplin(folder) {
  try {
    const small = (file) => fs.statSync(file).size <= 1 << 20;
    return items(folder).slice(0, 20).some((n) => small(path.join(folder, n)) && trailed(fs.readFileSync(path.join(folder, n), 'utf8')));
  } catch {
    return false;
  }
}

// A Joplin time (ISO 8601 or milliseconds) as ISO 8601, whole seconds without .000.
function iso(value) {
  const ms = /^\d+$/.test(value ?? '') ? Number(value) : Date.parse(value ?? '');
  return Number.isFinite(ms) && ms > 0 && ms <= 8.64e15 ? new Date(ms).toISOString().replace('.000Z', 'Z') : undefined;
}

/**
 * One item's text as { props, title, body, meter } or { skip: { code, fix } }: the trailer's key: value
 * lines read from the end to the first blank line, the first line above it the title, the rest after
 * one blank line the body. `limits` are readMarkdown's, or a meter; the item's meter is handed back.
 */
export function readJoplinItem(text, limits) {
  const meter = meterFor(limits);
  const over = { skip: { code: meter.limits.notice, fix: `the item is over the import's work budget of ${meter.limits.budget}` } };
  const s = typeof text === 'string' ? text.replace(/\r\n?/g, '\n') : '';
  if (!meter.spend(s.length)) return over;
  const lines = s.split('\n');
  const props = {};
  let at = lines.length - 1;
  for (; at >= 0 && lines[at].trim(); at--) {
    if (!meter.spend(BLOCK_WORK + lines[at].length)) return over;
    const colon = lines[at].indexOf(':');
    if (colon < 0) return { skip: { code: 'joplin_item_unreadable', fix: `its trailer line ${at + 1} is not key: value` } };
    props[lines[at].slice(0, colon).trim()] = lines[at].slice(colon + 1).trim();
  }
  if (!/^\d+$/.test(props.type_ ?? '') || !ID.test(props.id ?? '')) return { skip: { code: 'joplin_item_unreadable', fix: 'its trailer has no id or type_' } };
  const above = at > 0 ? lines.slice(0, at) : [];
  return { props, title: (above[0] ?? '').trim(), body: above.slice(2).join('\n'), meter };
}

/** Resource `r` (`id`) copied to <dir>/<base>-files/, named for its title (else its id; `used`: name -> id): { to }, or { notice }. */
function copyResource(folder, r, id, dir, base, maxAttachment, used) {
  if (!r?.file) return { notice: { code: 'joplin_resource_missing', path: '', id, fix: 'the export holds no such file in resources/; export it again' } };
  const from = path.join(folder, 'resources', r.file);
  const size = fs.lstatSync(from).size;
  if (size > maxAttachment) return { notice: { code: 'joplin_resource_too_large', path: '', id, bytes: size, fix: `resources over ${maxAttachment} bytes are left out` } };
  const ext = path.extname(r.file);
  let named = `${slug(path.basename(r.title, path.extname(r.title))).slice(0, 80) || id}${ext}`;
  if (used.has(named) && used.get(named) !== id) named = `${id}${ext}`;
  used.set(named, id);
  fs.mkdirSync(path.join(dir, `${base}-files`), { recursive: true });
  fs.copyFileSync(from, path.join(dir, `${base}-files`, named));
  return { to: `./${base}-files/${named}` };
}

/** One planned note written to its target: { output, notices }. Throws when a file cannot be written. */
function writeNote({ note, dir, base, target }, { folder, targets, tags, tagged, resources, ids, maxAttachment }) {
  const got = [];
  const used = new Map();
  // Each :/<id> address: a note's doc relative to this one, else its resource copied to <base>-files/.
  const body = note.body.replace(/\]\(:\/([0-9a-f]{32})(?=[#)\s])/g, (all, id) => {
    if (!note.meter.spend(BLOCK_WORK)) return all;
    if (targets.has(id)) return `](${path.relative(dir, targets.get(id)).split(path.sep).join('/').replace(/^(?!\.\.\/)/, './')}`;
    const { to, notice } = copyResource(folder, resources.get(id), id, dir, base, maxAttachment, used);
    if (notice) got.push(notice);
    return to ? `](${to}` : all;
  });
  const read = convert(note.meter.spend(body.length) ? body : note.body, ids, false, false, note.meter);
  const tagList = [...new Set((tagged.get(note.props.id) ?? []).filter((t) => note.meter.spend(BLOCK_WORK) && tags.get(t)).map((t) => tags.get(t)))];
  const meta = Object.fromEntries([['tags', tagList.length ? tagList : undefined], ['date', iso(note.props.created_time)], ['updated', iso(note.props.updated_time)]].filter(([, v]) => v !== undefined));
  const { title, meta: front, ...rest } = read.doc;
  const doc = { ...(note.title || title ? { title: note.title || title } : {}), ...(front || Object.keys(meta).length ? { meta: { ...front, ...meta } } : {}), ...rest };
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(target, jsonText(doc));
  return { output: shown(target), notices: [...got, ...read.notices].map((n) => ({ ...n, note: note.name })) };
}

/** Import the Joplin RAW `folder` into `out`: { docs: [{ output, notices }], notices } or { error, output? }. */
export function importJoplin(folder, out, { ids = false, limits, maxAttachment = MAX_ATTACHMENT } = {}) {
  const notices = [];
  const byType = new Map();
  let names;
  let stored = [];
  try {
    names = items(folder);
    const res = path.join(folder, 'resources');
    if (fs.lstatSync(res, { throwIfNoEntry: false })?.isDirectory()) stored = files(res);
  } catch (error) {
    return { error: { kind: 'read', message: readWords(error) } };
  }
  for (const name of names) {
    const meter = meterFor(limits);
    let got;
    try {
      const file = path.join(folder, name);
      const big = fs.statSync(file).size > meter.limits.budget;
      got = big ? { skip: { code: meter.limits.notice, fix: `the item is over the import's work budget of ${meter.limits.budget}` } } : readJoplinItem(fs.readFileSync(file, 'utf8'), meter);
    } catch (error) {
      got = { skip: { code: 'joplin_item_unreadable', fix: readWords(error) } };
    }
    if (got.props?.encryption_applied === '1') got = { skip: { code: 'joplin_item_encrypted', fix: 'export it again from Joplin with encryption off' } };
    if (got.skip) notices.push({ ...got.skip, path: name });
    else (byType.get(got.props.type_) ?? byType.set(got.props.type_, []).get(got.props.type_)).push({ ...got, name });
  }
  const of = (type) => byType.get(type) ?? [];
  const books = new Map(of('2').map((b) => [b.props.id, b]));
  const tags = new Map(of('5').map((t) => [t.props.id, t.title]));
  const tagged = new Map();
  for (const l of of('6')) (tagged.get(l.props.note_id) ?? tagged.set(l.props.note_id, []).get(l.props.note_id)).push(l.props.tag_id);
  const resources = new Map(of('4').map((r) => [r.props.id, { title: r.title, file: stored.find((f) => f.slice(0, 32) === r.props.id && /^[0-9a-f]{32}(?:\.[\w-]+)?$/.test(f)) }]));
  // Each note's doc: under its notebooks' slugs (each step up charged on its meter), unique in that folder.
  const folders = new Map();
  const plan = of('1').map((note) => {
    const parts = [];
    for (let id = note.props.parent_id, seen = new Set(); books.has(id) && !seen.has(id) && note.meter.spend(BLOCK_WORK); id = books.get(id).props.parent_id) {
      seen.add(id);
      parts.unshift(slug(books.get(id).title).slice(0, 80) || 'notebook');
    }
    const dir = path.join(out, parts.join(path.sep));
    const words = note.body.slice(0, 200).replace(/[#*_>`[\]()!-]+/g, ' ').split(/\s+/).filter(Boolean).slice(0, 6).join(' ');
    const room = folders.get(dir) ?? folders.set(dir, { taken: new Set(), next: new Map() }).get(dir);
    const base = unique(slug(note.title || words).slice(0, 80).replace(/-+$/, '') || 'note', room.taken, room.next);
    return { note, dir, base, target: path.join(dir, `${base}.json`) };
  });
  const targets = new Map(plan.map((p) => [p.note.props.id, p.target]));
  const docs = [];
  for (const one of plan) {
    try {
      docs.push(writeNote(one, { folder, targets, tags, tagged, resources, ids, maxAttachment }));
    } catch (error) {
      return { error: { kind: 'write', message: `cannot write: ${writeWords(error)}` }, output: shown(one.target) };
    }
  }
  if (!docs.length && !notices.length) return { error: { kind: 'read', message: 'no Joplin item .md file in the folder: is it a Joplin RAW export?' } };
  return { docs, notices };
}

/** `import <Joplin RAW folder> -o folder`: one doc per note; 0, or 2 when the folder cannot be read or a file written. */
export function runJoplin(folder, output, opts, io) {
  if (output === undefined) throw new UsageError('importing a Joplin RAW export needs -o naming a folder');
  const other = ['check', 'report', 'watch'].find((k) => opts[k]);
  if (other) throw new UsageError(`--${other} does not read a Joplin RAW export`);
  const inside = path.relative(path.resolve(folder), path.resolve(output));
  if (!inside || (inside !== '..' && !inside.startsWith(`..${path.sep}`) && !path.isAbsolute(inside))) throw new UsageError('-o cannot be inside the input folder');
  if (fs.existsSync(output) && !isFolder(output)) throw new UsageError('-o must name a folder when importing a Joplin RAW export');
  const got = importJoplin(folder, output, { ids: opts.ids });
  if (got.error) {
    if (opts.json) io.stdout(jsonText({ ok: false, file: shown(folder), ...(got.output ? { output: got.output } : {}), error: got.error }));
    else io.stderr(`${got.output ?? shown(folder)}: ${got.error.message}\n`);
    return 2;
  }
  if (opts.json) io.stdout(jsonText({ ok: true, file: shown(folder), files: got.docs, notices: got.notices }));
  else {
    io.stdout(got.docs.map((d) => `${shown(folder)} -> ${d.output}\n`).join(''));
    const all = [...got.notices.map((n) => ({ ...n, note: n.path, path: '' })), ...got.docs.flatMap((d) => d.notices)];
    if (all.length) io.stderr(all.map((n) => `${shown(folder)}:${n.note}: ${n.code}${n.path ? ` at ${n.path}` : ''}${n.fix ? `: ${n.fix}` : ''}\n`).join(''));
  }
  return 0;
}
