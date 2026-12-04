// SPDX-License-Identifier: Apache-2.0
// `import <joplin-raw-folder> -o folder`: a Joplin RAW export, one <id>.md file per item, each ending in a
// trailer of key: value lines (id, parent_id, created_time, updated_time, type_) after a blank line.
//   type_ 1, a note       one doc, <notebook path>/<slug of its title or first words>.json (-2, -3 for a clash);
//                         its first line the title, the rest read as Markdown, created_time and updated_time as
//                         meta.date and meta.updated, the tags its note-tag items name as meta.tags
//   type_ 2, a notebook   a folder, named for it (made safe), nested by parent_id
//   type_ 4, a resource   resources/<id>.<ext>, copied to <doc>-files/ where a note links :/<id>
//   type_ 5 and 6         a tag and a note-tag link
// Any other item is not written. A :/<id> link to a note becomes the relative path of its doc.
// Each item draws on its own meter (import-work.js): its text is charged its length, each trailer line, each
// notebook step, each link and each tag its work, and the Markdown read draws on the same meter. Past the
// budget the item is left out with the meter's notice. Only the folder's own files are read; nothing is fetched.
// A .jex archive, Joplin's default export, is a tar of the same folder: read in memory (tar.js), then as the folder.

import fs from 'node:fs';
import path from 'node:path';
import { importMeta, meterFor } from '@portable-doc/text';
import { slug } from './anchors.js';
import { isFolder } from './check.js';
import { convert } from './commands/import.js';
import { unique } from './feed-import.js';
import { MAX_ATTACHMENT } from './keep-import.js';
import { UsageError, jsonText, readWords, writeWords } from './shared.js';
import { untar } from './tar.js';
import { shown } from './words.js';
import { TOTAL_CAP_MB } from './zip.js';

// What one file, trailer line, notebook step, link or tag costs the meter beyond its bytes (import-work.js CELL_WORK).
const ENTRY_WORK = 64;
// How many notebooks up a parent_id chain are followed; past it the chain starts at the top.
const MAX_NOTEBOOK_CHAIN = 64;
const ID = /^[0-9a-f]{32}$/;
const LINK = /:\/([0-9a-f]{32})/g;
// The item .md files directly in `folder` (a symlink is not one), sorted, each listed on `meter`.
const itemFiles = (folder, meter) => fs.readdirSync(folder, { withFileTypes: true }).filter((e) => meter.spend(ENTRY_WORK) && e.isFile() && /\.md$/i.test(e.name)).map((e) => e.name).sort();
const over = (meter) => ({ skip: { code: meter.limits.notice, fix: `the item is over the import's work budget of ${meter.limits.budget}` } });
// File `rel` under the export at real path `root` (resolved once per import, so swapping the folder itself for a
// link part way through moves nothing): undefined when there is none, { left: why } when it is not read, else
// { size, data, copy(to) }, its bytes held only when size <= max. Only a file whose real path is inside the folder's real
// path is read, so a link anywhere on the way (resources/ itself, or the file) cannot reach a file outside the
// export; the real path is then opened without following a link and without waiting (a FIFO would block), checked
// to be a regular file with one name (a hard link can be a file from outside), and read from that same handle. The
// path is resolved again after the open and must still name that same file, inside: a folder on the way swapped for
// a link between the two is then refused. One swapped and swapped back in that moment is not caught; that needs
// someone writing in the export while it is imported, who could read the file anyway.
function inside(root, rel, max) {
  const real = () => {
    const at = fs.realpathSync(path.join(root, rel));
    const under = path.relative(root, at);
    return !under || under === '..' || under.startsWith(`..${path.sep}`) || path.isAbsolute(under) ? undefined : at;
  };
  let at;
  try {
    at = real();
  } catch (error) {
    return error.code === 'ENOENT' || error.code === 'ENOTDIR' ? undefined : { left: readWords(error) };
  }
  if (!at) return { left: 'it leads outside the export, so it is not read' };
  let fd;
  try {
    if (!fs.lstatSync(at).isFile()) return undefined;
    fd = fs.openSync(at, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0) | (fs.constants.O_NONBLOCK ?? 0));
    const stat = fs.fstatSync(fd);
    if (!stat.isFile()) return undefined;
    const again = real();
    const now = again && fs.statSync(again);
    if (!now || now.dev !== stat.dev || now.ino !== stat.ino) return { left: 'it leads outside the export, so it is not read' };
    if (stat.nlink > 1) return { left: 'it is a hard link, which can be a file from outside the export, so it is not read' };
    if (stat.size > max) return { size: stat.size };
    const data = Buffer.alloc(stat.size);
    let got = 0;
    for (let n = 1; n && got < stat.size; got += n) n = fs.readSync(fd, data, got, stat.size - got, got);
    const bytes = data.subarray(0, got);
    return { size: stat.size, data: bytes, copy: (to) => fs.writeFileSync(to, bytes) };
  } catch (error) {
    return { left: readWords(error) };
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
  }
}

// The export's files: from `folder`, or from `entries` (a .jex archive's, untar) in memory. Its item names at the top,
// and an item or a file under it as inside() tells it (an archive's entry is always inside): an item's name is read
// through the same guard as a resource, since it can be swapped for a link after the listing or be a hard link.
function source(folder, entries) {
  if (!entries) {
    let root;
    const real = () => (root ??= fs.realpathSync(folder));
    return {
      names: (meter) => itemFiles(real(), meter),
      file: (rel, max) => inside(real(), rel, max),
    };
  }
  const held = new Map(entries.map((e) => [e.name, e.data]));
  return {
    names: (meter) => [...held.keys()].filter((name) => meter.spend(ENTRY_WORK) && /^[^/\\]+\.md$/i.test(name)).sort(),
    file: (rel) => (held.has(rel) ? { size: held.get(rel).length, data: held.get(rel), copy: (to) => fs.writeFileSync(to, held.get(rel)) } : undefined),
  };
}
const safe = (name, or) => slug(name.slice(0, 200)).slice(0, 80).replace(/-+$/, '') || or;

/** A folder holding a Joplin RAW export: one of its first 20 .md files (each up to 1 MiB) ends in a trailer with an id and a type_. */
export function isJoplin(folder) {
  try {
    const meter = meterFor();
    const root = fs.realpathSync(folder);
    return itemFiles(root, meter).slice(0, 20).some((name) => {
      const tail = (inside(root, name, 1 << 20)?.data?.toString('utf8') ?? '').trimEnd().slice(-4096);
      return /(?:^|\n)id: [0-9a-f]{32}\n/.test(tail) && /\ntype_: \d+$/.test(tail);
    });
  } catch {
    return false;
  }
}

/**
 * One item's text as { props, title, body } (body only for a note), or { skip: { code, fix } }: the trailer read
 * from the end up to the blank line before it, as Joplin reads it. `limits` are readMarkdown's, or a meter.
 */
export function readJoplinItem(text, limits) {
  const meter = meterFor(limits);
  const s = (typeof text === 'string' ? text : '').trimEnd();
  if (!meter.spend(s.length)) return over(meter);
  const props = {};
  let end = s.length;
  while (end > 0) {
    const start = s.lastIndexOf('\n', end - 1) + 1;
    if (!meter.spend(ENTRY_WORK + 2 * (end - start))) return over(meter);
    const line = s.slice(start, end).trim();
    end = start - 1;
    if (!line) break;
    const at = line.indexOf(':');
    if (at < 1) return { skip: { code: 'joplin_item_unreadable', fix: 'its last lines are not key: value lines' } };
    props[line.slice(0, at).trim()] = line.slice(at + 1).trim();
  }
  if (!ID.test(props.id ?? '') || !/^\d+$/.test(props.type_ ?? '')) return { skip: { code: 'joplin_item_unreadable', fix: 'its trailer has no id or type_' } };
  const head = end > 0 ? s.slice(0, end) : '';
  const nl = head.indexOf('\n');
  const title = (nl < 0 ? head : head.slice(0, nl)).trim();
  const body = nl < 0 ? '' : head.slice(nl + 1).replace(/^\n/, '');
  return { props, title, body };
}

// A Joplin stamp as ISO 8601, whole seconds without .000.
function iso(stamp) {
  const ms = Date.parse(stamp ?? '');
  return Number.isFinite(ms) && ms > 0 ? new Date(ms).toISOString().replace('.000Z', 'Z') : undefined;
}

/**
 * Import the Joplin RAW `folder` into `out`: { docs: [{ output, notices }], notices } or { error, output? }.
 * With `entries` (untar's, of a .jex archive) the export is read from them, not from `folder`.
 */
export function importJoplin(folder, out, { ids = false, limits, maxAttachment = MAX_ATTACHMENT, entries } = {}) {
  const items = new Map();
  const notices = [];
  const listing = meterFor(limits);
  const src = source(folder, entries);
  let names;
  try {
    names = src.names(listing);
  } catch (error) {
    return { error: { kind: 'read', message: readWords(error) } };
  }
  if (listing.over) notices.push({ ...over(listing).skip, path: '', fix: "the folder lists more files than the import's work budget holds; the rest are left out" });
  for (const name of names) {
    const meter = meterFor(limits);
    let got;
    try {
      const at = src.file(name, meter.limits.budget);
      if (!at || at.left) got = { skip: { code: 'joplin_item_unreadable', fix: at?.left ?? 'it is no longer a regular file in the folder' } };
      else got = at.size > meter.limits.budget ? over(meter) : readJoplinItem(at.data.toString('utf8'), meter);
    } catch (error) {
      got = { skip: { code: 'joplin_item_unreadable', fix: readWords(error) } };
    }
    if (got.skip) notices.push({ ...got.skip, path: name });
    else items.set(got.props.id, { ...got, meter, type: Number(got.props.type_) });
  }
  const typed = (type) => [...items.values()].filter((it) => it.type === type);
  // Each notebook's folder from its parent_id chain, each step charged to the note's meter; a loop ends at the top.
  const notebooks = new Map();
  const shelf = new Map();
  const notebook = (id, meter, seen = new Set()) => {
    const it = items.get(id);
    if (!it || it.type !== 2 || seen.has(id) || seen.size >= MAX_NOTEBOOK_CHAIN || !meter.spend(ENTRY_WORK)) return '';
    if (!notebooks.has(id)) {
      seen.add(id);
      const parent = notebook(it.props.parent_id, meter, seen);
      if (!shelf.has(parent)) shelf.set(parent, { taken: new Set(), next: new Map() });
      const room = shelf.get(parent);
      notebooks.set(id, path.posix.join(parent, unique(safe(it.title, 'notebook'), room.taken, room.next)));
    }
    return notebooks.get(id);
  };
  const tagNames = new Map(typed(5).map((t) => [t.props.id, t.title]));
  const tagsOf = new Map();
  for (const link of typed(6)) {
    const tag = tagNames.get(link.props.tag_id);
    if (!tag || !link.meter.spend(ENTRY_WORK + tag.length)) continue;
    if (!tagsOf.has(link.props.note_id)) tagsOf.set(link.props.note_id, []);
    tagsOf.get(link.props.note_id).push(tag);
  }
  // Every note's doc path first, so links between notes can point at docs not yet written.
  const notes = typed(1);
  const rooms = new Map();
  for (const note of notes) {
    note.meter.spend(ENTRY_WORK);
    const dir = notebook(note.props.parent_id, note.meter);
    if (!rooms.has(dir)) rooms.set(dir, { taken: new Set(), next: new Map() });
    const words = note.body.slice(0, 200).replace(/[^\p{L}\p{N}]+/gu, ' ').trim().split(' ').slice(0, 6).join(' ');
    note.base = unique(safe(note.title || words, 'note'), rooms.get(dir).taken, rooms.get(dir).next);
    note.dir = dir;
  }
  const docs = [];
  for (const note of notes) {
    const { meter, dir, base } = note;
    const docNotices = [];
    const copied = new Map();
    const taken = new Set();
    let unresolved = 0;
    const target = path.join(out, dir, `${base}.json`);
    try {
      const pointed = note.body.replace(LINK, (whole, id) => {
        const it = items.get(id);
        if (!meter.spend(ENTRY_WORK)) return whole;
        if (!it) {
          unresolved += 1;
          return whole;
        }
        if (it.type === 1) {
          const rel = path.posix.relative(dir, path.posix.join(it.dir, `${it.base}.json`));
          return rel.startsWith('../') ? rel : `./${rel}`;
        }
        if (it.type !== 4) return whole;
        if (!copied.has(id)) copied.set(id, copy(src, out, dir, base, it, taken, maxAttachment, docNotices));
        return copied.get(id) ?? whole;
      });
      if (unresolved) docNotices.push({ code: 'joplin_link_unresolved', path: '', count: unresolved, fix: 'the export holds no item with that id; export the linked note or resource too' });
      const imported = convert(pointed, ids, false, false, meter);
      const { title, meta, ...rest } = imported.doc;
      const tags = [...new Set(tagsOf.get(note.props.id) ?? [])];
      const ours = Object.fromEntries([['tags', tags.length ? tags : undefined], ['date', iso(note.props.created_time)], ['updated', iso(note.props.updated_time)]].filter(([, v]) => v !== undefined));
      const doc = importMeta({ ...(note.title || title ? { title: note.title || title } : {}), ...(meta || Object.keys(ours).length ? { meta: { ...meta, ...ours } } : {}), ...rest });
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, jsonText(doc));
      docs.push({ output: shown(target), notices: [...imported.notices, ...docNotices].map((n) => ({ ...n, note: `${note.props.id}.md` })) });
    } catch (error) {
      return { error: { kind: 'write', message: `cannot write: ${writeWords(error)}` }, output: shown(target) };
    }
  }
  if (!docs.length && !notices.length) return { error: { kind: 'read', message: entries ? 'no note in the archive: is it a Joplin .jex export?' : 'no note in the folder: is it a Joplin RAW export?' } };
  return { docs, notices };
}

// Resource `it` copied to <out>/<dir>/<base>-files/: its address from the doc, or undefined with a notice.
function copy(src, out, dir, base, it, taken, maxAttachment, notices) {
  const ext = /^[a-z0-9]{1,10}$/i.test(it.props.file_extension ?? '') ? `.${it.props.file_extension}` : '';
  const stat = src.file(`resources/${it.props.id}${ext}`, maxAttachment);
  if (!stat || stat.left) return void notices.push({ code: 'joplin_resource_missing', path: '', file: `resources/${it.props.id}${ext}`, fix: stat?.left ?? 'the export holds no such file under resources/; export it again' });
  if (stat.size > maxAttachment) return void notices.push({ code: 'joplin_resource_too_large', path: '', file: `resources/${it.props.id}${ext}`, bytes: stat.size, fix: `resources over ${maxAttachment} bytes are left out` });
  const stem = safe(path.basename(it.title, path.extname(it.title)), it.props.id);
  const name = `${unique(stem, taken, new Map())}${ext.toLowerCase()}`;
  fs.mkdirSync(path.join(out, dir, `${base}-files`), { recursive: true });
  stat.copy(path.join(out, dir, `${base}-files`, name));
  return `./${base}-files/${name}`;
}

/** `import joplin-export -o folder`: one doc per note; 0, or 2 when the folder cannot be read or a file written. */
export function runJoplin(folder, output, opts, io) {
  if (output === undefined) throw new UsageError('importing a Joplin RAW export needs -o naming a folder');
  const other = ['check', 'report', 'watch'].find((k) => opts[k]);
  if (other) throw new UsageError(`--${other} does not read a Joplin RAW export`);
  const inside = path.relative(path.resolve(folder), path.resolve(output));
  if (!inside || (inside !== '..' && !inside.startsWith(`..${path.sep}`) && !path.isAbsolute(inside))) throw new UsageError('-o cannot be inside the input folder');
  if (fs.existsSync(output) && !isFolder(output)) throw new UsageError('-o must name a folder when importing a Joplin RAW export');
  return told(folder, importJoplin(folder, output, { ids: opts.ids }), opts, io);
}

/** `import notes.jex -o folder`: Joplin's archive, a tar of a RAW export, read in memory and then as runJoplin reads the folder. */
export function importJexExport(file, output, opts, io) {
  if (output === undefined) throw new UsageError('importing a Joplin .jex archive needs -o naming a folder');
  const other = ['check', 'report', 'watch'].find((k) => opts[k]);
  if (other) throw new UsageError(`--${other} does not read a Joplin .jex archive`);
  if (fs.existsSync(output) && !isFolder(output)) throw new UsageError('-o must name a folder when importing a Joplin .jex archive');
  let got;
  try {
    if (fs.statSync(file).size > TOTAL_CAP_MB * 1024 * 1024) throw new Error(`the archive is past ${TOTAL_CAP_MB} MB`);
    const tar = untar(fs.readFileSync(file));
    got = importJoplin(file, output, { ids: opts.ids, entries: tar.entries });
    if (!got.error) got = { ...got, notices: [...tar.notices, ...got.notices] };
  } catch (error) {
    got = { error: { kind: 'read', message: readWords(error) } };
  }
  return told(file, got, opts, io);
}

// What an import of `folder` (or archive) did, told on stdout and stderr as --json asks; 0, or 2 on an error.
function told(folder, got, opts, io) {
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
