// SPDX-License-Identifier: Apache-2.0
// `import joplin-raw -o folder`: a Joplin RAW export, one .md file per item, each ending in a trailer of key: value
// lines (id, parent_id, created_time, updated_time, type_). Read as plain Markdown every note would end in that
// trailer and every :/<id> link would be dead, so the folder is read as Joplin keeps it:
//   type_ 1, a note        one doc, title from its first line (else its first words), the rest read as Markdown
//   type_ 2, a notebook    a folder of the -o folder, nested by parent_id, its name made safe
//   type_ 4, a resource    resources/<id>.<ext> copied to <doc>-files/ where a note links it as :/<id>
//   type_ 5 and 6          a tag and a note's tag: meta.tags
// created_time and updated_time are meta.date and meta.updated (ISO 8601). A :/<id> link to a note becomes the
// relative path of its doc. Other items are not written. Every item draws on its own meter (import-work.js): each
// trailer line is charged as it is read, a note's body before its links are rewritten and then by the Markdown
// reader. Past the budget the item is skipped with the meter's notice. Only the folder and its resources/ are read.

import fs from 'node:fs';
import path from 'node:path';
import { importMeta, meterFor } from '@portable-doc/text';
import { slug } from './anchors.js';
import { isFolder } from './check.js';
import { convert } from './commands/import.js';
import { unique } from './feed-import.js';
import { MAX_ATTACHMENT } from './keep-import.js';
import { UsageError, jsonText, readWords, writeWords } from './shared.js';
import { shown } from './words.js';

// A trailer line's work beyond its bytes, what a table cell costs (import-work.js CELL_WORK).
const LINE_WORK = 64;
const NOTE = '1';
const NOTEBOOK = '2';
const RESOURCE = '4';
const TAG = '5';
const NOTE_TAG = '6';
const ID = /^[0-9a-f]{32}$/;
// A Joplin link, :/ and a 32-hex id, not inside a word or an address.
const LINK = /(?<![\w/:]):\/([0-9a-f]{32})(?![0-9a-f])/g;
// The item .md files directly in `folder` (a symlink is not one), sorted.
const itemFiles = (folder) => fs.readdirSync(folder, { withFileTypes: true }).filter((e) => e.isFile() && /\.md$/i.test(e.name)).map((e) => e.name).sort();
const trailed = (said) => /^id: [0-9a-f]{32}\s*$/m.test(said.slice(-4096)) && /^type_: \d+\s*$/m.test(said.slice(-4096));
const safe = (name, fallback) => slug(name).slice(0, 80).replace(/-+$/, '') || fallback;

/** A Joplin RAW export: one of the folder's first 20 .md files (each up to 1 MiB) ends in a trailer with an id and type_. */
export function isJoplin(folder) {
  try {
    const small = (file) => fs.statSync(file).size <= 1 << 20;
    return itemFiles(folder).slice(0, 20).some((name) => small(path.join(folder, name)) && trailed(fs.readFileSync(path.join(folder, name), 'utf8')));
  } catch {
    return false;
  }
}

// A Joplin time as ISO 8601, whole seconds without .000.
function iso(said) {
  const ms = Date.parse(said);
  return Number.isFinite(ms) && ms > 0 ? new Date(ms).toISOString().replace('.000Z', 'Z') : undefined;
}

/**
 * One item's text as { props, title, body, meter }, read as Joplin reads it: key: value lines from the end up to
 * the first blank line, then the title line, a blank line and the body. { skip: { code, fix } } when the meter
 * runs out in the trailer or the item has no id and type_. `limits` are readMarkdown's, or a meter.
 */
export function readJoplinItem(text, limits) {
  const meter = meterFor(limits);
  const lines = String(text).replace(/\r\n?/g, '\n').split('\n');
  const props = {};
  let end = lines.length;
  let read = false;
  for (; end > 0; end--) {
    const line = lines[end - 1].trim();
    if (!meter.spend(LINE_WORK + line.length)) return { skip: { code: meter.limits.notice, fix: `the item's metadata is over the import's work budget of ${meter.limits.budget}` } };
    if (line === '' && !read) continue;
    if (line === '') break;
    read = true;
    const at = line.indexOf(':');
    if (at < 1) return { skip: { code: 'joplin_item_unreadable', fix: 'its metadata has a line that is not key: value' } };
    props[line.slice(0, at).trim()] ??= line.slice(at + 1).trim();
  }
  if (!ID.test(props.id ?? '') || !/^\d+$/.test(props.type_ ?? '')) return { skip: { code: 'joplin_item_unreadable', fix: 'it has no id and type_; is it from a Joplin RAW export?' } };
  const rest = lines.slice(0, Math.max(0, end - 1));
  return { props, title: (rest[0] ?? '').trim(), body: rest.slice(2).join('\n').replace(/\s+$/, ''), meter };
}

/** The relative address of `to` from the doc at `from` (both under the -o folder, with /), led by ./ or ../. */
function relative(from, to) {
  const rel = path.posix.relative(path.posix.dirname(from), to);
  return rel.startsWith('../') ? rel : `./${rel}`;
}

/** Import the Joplin RAW `folder` into `out`: { docs: [{ output, notices }], notices } or { error, output? }. */
export function importJoplin(folder, out, { ids = false, limits, maxAttachment = MAX_ATTACHMENT } = {}) {
  const notices = [];
  const items = new Map();
  let names;
  try {
    names = itemFiles(folder);
  } catch (error) {
    return { error: { kind: 'read', message: readWords(error) } };
  }
  for (const name of names) {
    const meter = meterFor(limits);
    let got;
    try {
      const file = path.join(folder, name);
      got = fs.statSync(file).size > meter.limits.budget ? { skip: { code: meter.limits.notice, fix: `the item is over the import's work budget of ${meter.limits.budget}` } } : readJoplinItem(fs.readFileSync(file, 'utf8'), meter);
    } catch (error) {
      got = { skip: { code: 'joplin_item_unreadable', fix: readWords(error) } };
    }
    if (!got.skip && got.props.encryption_applied === '1') got = { skip: { code: 'joplin_item_encrypted', fix: 'export it again with encryption turned off' } };
    if (got.skip) notices.push({ ...got.skip, path: name });
    else items.set(got.props.id, { ...got, name });
  }
  const of = (type) => [...items.values()].filter((it) => it.props.type_ === type);
  // Each notebook's folder under `out`, by its parent_id chain; a chain that loops or runs deep stops there.
  const folders = new Map();
  const taken = new Map();
  const next = new Map();
  const place = (dir) => (taken.has(dir) ? taken.get(dir) : (taken.set(dir, new Set()), next.set(dir, new Map()), taken.get(dir)));
  const folderOf = (id, seen = new Set()) => {
    const book = items.get(id);
    if (!book || book.props.type_ !== NOTEBOOK || seen.has(id) || seen.size > 32) return '';
    if (!folders.has(id)) {
      seen.add(id);
      const parent = folderOf(book.props.parent_id, seen);
      folders.set(id, path.posix.join(parent, unique(safe(book.title, 'notebook'), place(parent), next.get(parent))));
    }
    return folders.get(id);
  };
  const tagNames = new Map(of(TAG).map((t) => [t.props.id, t.title]));
  const tags = new Map();
  for (const link of of(NOTE_TAG)) {
    const tag = tagNames.get(link.props.tag_id)?.trim();
    if (tag) tags.set(link.props.note_id, [...new Set([...(tags.get(link.props.note_id) ?? []), tag])]);
  }
  let stored = [];
  try {
    stored = fs.readdirSync(path.join(folder, 'resources'), { withFileTypes: true }).filter((e) => e.isFile()).map((e) => e.name);
  } catch {}
  const resources = new Map(stored.filter((n) => ID.test(n.slice(0, 32)) && (n.length === 32 || n[32] === '.')).map((n) => [n.slice(0, 32), n]));
  const notes = of(NOTE).map((note) => {
    const dir = folderOf(note.props.parent_id);
    const words = note.body.slice(0, 400).replace(/\]\([^()]*\)/g, ' ').replace(/[#>*_`[\]()!]/g, ' ').split(/\s+/).filter(Boolean).slice(0, 6).join(' ');
    return { note, dir, doc: path.posix.join(dir, `${unique(safe(note.title || words, 'note'), place(dir), next.get(dir))}.json`) };
  });
  const docOf = new Map(notes.map((n) => [n.note.props.id, n.doc]));
  const docs = [];
  for (const { note, doc } of notes) {
    const { meter, props } = note;
    const base = doc.slice(0, -'.json'.length);
    const target = path.join(out, ...doc.split('/'));
    const own = [];
    const copies = new Map();
    const to = (id) => {
      if (docOf.has(id)) return relative(doc, docOf.get(id));
      const resource = items.get(id);
      if (resource?.props.type_ !== RESOURCE) return null;
      if (!copies.has(id)) {
        const from = resources.get(id) && path.join(folder, 'resources', resources.get(id));
        const size = (from && fs.lstatSync(from, { throwIfNoEntry: false })?.size) ?? -1;
        if (size < 0 || size > maxAttachment) {
          own.push({ code: size < 0 ? 'joplin_resource_missing' : 'joplin_resource_too_large', path: '', resource: id, fix: size < 0 ? 'resources/ holds no such file; export it again' : `resources over ${maxAttachment} bytes are left out` });
          copies.set(id, null);
        } else {
          const ext = path.extname(resources.get(id)) || (/^\w{1,10}$/.test(resource.props.file_extension ?? '') ? `.${resource.props.file_extension}` : '');
          const label = (resource.title || id).replace(/[^\p{L}\p{N}._-]+/gu, '-').replace(/^[.-]+/, '') || id;
          const kept = `${path.posix.basename(base)}-files/${path.extname(label) ? label : `${label}${ext}`}`;
          copies.set(id, { from, kept: [...copies.values()].some((c) => c?.kept === kept) ? `${path.posix.basename(base)}-files/${id}${ext}` : kept });
        }
      }
      const copy = copies.get(id);
      return copy && `./${copy.kept}`;
    };
    // The body's links pointed at their docs and files; past the budget the Markdown reader cuts it anyway.
    const body = meter.spend(note.body.length) ? note.body.replace(LINK, (link, id) => to(id) ?? link) : note.body;
    const imported = convert(body, ids, false, false, meter);
    const { title: front, meta: given, ...rest } = imported.doc;
    const pairs = [['tags', tags.get(props.id)], ['date', iso(props.user_created_time) ?? iso(props.created_time)], ['updated', iso(props.user_updated_time) ?? iso(props.updated_time)]];
    const meta = { ...given, ...Object.fromEntries(pairs.filter(([, v]) => v !== undefined)) };
    const title = note.title || front;
    const written = importMeta({ ...(title ? { title } : {}), ...(Object.keys(meta).length ? { meta } : {}), ...rest });
    try {
      fs.mkdirSync(path.dirname(target), { recursive: true });
      for (const copy of copies.values()) {
        if (!copy) continue;
        fs.mkdirSync(path.join(path.dirname(target), path.posix.dirname(copy.kept)), { recursive: true });
        fs.copyFileSync(copy.from, path.join(path.dirname(target), copy.kept));
      }
      fs.writeFileSync(target, jsonText(written));
    } catch (error) {
      return { error: { kind: 'write', message: `cannot write: ${writeWords(error)}` }, output: shown(target) };
    }
    docs.push({ output: shown(target), notices: [...imported.notices, ...own].map((n) => ({ ...n, note: note.name })) });
  }
  if (!docs.length && !notices.length) return { error: { kind: 'read', message: 'no note in the folder: is it a Joplin RAW export?' } };
  return { docs, notices };
}

/** `import joplin-raw -o folder`: one doc per note; 0, or 2 when the folder cannot be read or a file written. */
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
    const lines = all.map((n) => `${shown(folder)}:${n.note}: ${n.code}${n.path ? ` at ${n.path}` : ''}${n.fix ? `: ${n.fix}` : ''}\n`);
    if (lines.length) io.stderr(lines.join(''));
  }
  return 0;
}
