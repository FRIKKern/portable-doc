// SPDX-License-Identifier: Apache-2.0
// `import wiki.zip -o folder`: an Outline wiki export (a zip of collection folders of Markdown documents, a document's
// children in a folder of its name, attachments beside them, and in newer versions a metadata.json) as a folder: one
// folder per collection, one doc per document at its place in the wiki (a document with children as <it>/index.json),
// each body read as Markdown. metadata.json's documents ({ path, urlId, title, createdAt, updatedAt, archivedAt,
// deletedAt }) give titles and dates; archived or deleted ones are skipped, counted, unless --archived. Links between
// documents (/doc/<slug>-<urlId>, relative .md paths) become the target doc's path; a file of the zip a doc points at
// (a relative path, or /api/attachments.redirect?id= naming one of metadata.json's attachments) is copied beside it, to
// <doc>-files/. Nothing is fetched or read outside the zip (zip.js's caps); the walk draws from one work meter and each
// document's read from its own (meterFor), so an export of 40,000 documents is cut where the meter runs out.

import fs from 'node:fs';
import path from 'node:path';
import { meterFor, readMarkdown } from '@portable-doc/text';
import { slug } from './anchors.js';
import { isFolder } from './check.js';
import { unique } from './feed-import.js';
import { withIds } from './import-ids.js';
import { addresses, decoded, target } from './link-list.js';
import { entryWriter } from './inside-folder.js';
import { jsonOf } from './json.js';
import { UsageError, jsonText, readWords, writeWords } from './shared.js';
import { shown } from './words.js';
import { unzip } from './zip.js';

// What one entry or reference costs a meter and one document the walk's; the most folders in a document's path.
const REF_WORK = 16;
const DOC_WORK = 4000;
const MAX_PARTS = 32;
const DOC_URL = /^(?:https?:\/\/[^/?#]+)?\/doc\/([^/?#]+)\/?(?:\?[^#]*)?(#.*)?$/i;
const ATTACHMENT_URL = /^(?:https?:\/\/[^/?#]+)?\/api\/attachments\.redirect\?(?:[^#]*&)?id=([^&#]+)/i;
// The central directory sits at a zip's end.
const TAIL = 4 * 1024 * 1024;

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const named = (v, fallback) => slug(String(v ?? '')).slice(0, 80).replace(/-+$/, '') || fallback;
const iso = (v) => {
  const t = typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v) ? Date.parse(v) : NaN;
  return Number.isNaN(t) ? undefined : new Date(t).toISOString().replace(/\.000Z$/, 'Z');
};
const relative = (from, to) => {
  const rel = path.posix.relative(path.posix.dirname(from), to);
  return rel.startsWith('../') ? rel : `./${rel}`;
};
const words = (block) => (Array.isArray(block?.content) ? block.content.map((x) => (typeof x?.value === 'string' ? x.value : '')).join('') : '');
const skippedName = (name) => name.endsWith('/') || /(?:^|\/)(?:__MACOSX|\.)/.test(name);

/** The entry names in the central directory of the zip `file`, when it sits in the file's last TAIL bytes; else []. */
function zipNames(file) {
  let fd;
  try {
    fd = fs.openSync(file, 'r');
    const size = fs.fstatSync(fd).size;
    const tail = Buffer.alloc(Math.min(size, TAIL));
    fs.readSync(fd, tail, 0, tail.length, size - tail.length);
    const end = tail.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
    if (end < 0 || end + 22 > tail.length) return [];
    const names = [];
    let at = tail.readUInt32LE(end + 16) - (size - tail.length);
    for (let n = tail.readUInt16LE(end + 10); n > 0 && at >= 0 && at + 46 <= end && tail.readUInt32LE(at) === 0x02014b50; n--) {
      const length = tail.readUInt16LE(at + 28);
      names.push(tail.subarray(at + 46, at + 46 + length).toString('utf8'));
      at += 46 + length + tail.readUInt16LE(at + 30) + tail.readUInt16LE(at + 32);
    }
    return names;
  } catch {
    return [];
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
  }
}

/** A .zip holding a Markdown file inside a folder and no data.json at its top (a BookStack export): an Outline export. */
export function isOutline(file) {
  if (typeof file !== 'string' || !/\.zip$/i.test(file)) return false;
  const names = zipNames(file);
  return !names.includes('data.json') && names.some((n) => !skippedName(n) && /^[^/]+\/.*\.md$/i.test(n));
}

/**
 * The Outline export in `bytes` as docs in memory: { docs: [{ file, doc, notices, files }], notices }, or { error }.
 * `file` is each doc's path under the out folder, with /; `files` the attachments to write beside it.
 */
export function readOutline(bytes, { ids = false, archived = false, limits } = {}) {
  const meter = meterFor(limits);
  let entries;
  let metadata = {};
  try {
    entries = unzip(bytes);
    const json = entries.find((e) => e.name === 'metadata.json');
    if (json && !meter.spend(json.data.length)) return { error: { kind: 'read', message: `metadata.json is over the import's work budget of ${meter.limits.budget}` } };
    if (json) metadata = jsonOf(json.data.toString('utf8'), 'metadata.json') ?? {};
  } catch (error) {
    return { error: { kind: 'read', message: readWords(error) } };
  }
  const listOf = (v) => (Array.isArray(v) ? v : isObject(v) ? Object.values(v) : []);
  // Each document's metadata by its path in the zip, else by a title no other document shares; each attachment's path by id.
  const byPath = new Map();
  const byTitle = new Map();
  const attachments = new Map();
  for (const d of listOf(metadata.documents)) {
    if (!meter.spend(REF_WORK)) break;
    if (!isObject(d)) continue;
    if (typeof d.path === 'string') byPath.set(d.path.replace(/^\/+/, ''), d);
    else if (typeof d.title === 'string') byTitle.set(d.title, byTitle.has(d.title) ? null : d);
  }
  for (const a of listOf(metadata.attachments)) {
    if (!meter.spend(REF_WORK)) break;
    const at = isObject(a) ? (a.path ?? a.key) : undefined;
    if (typeof a?.id === 'string' && typeof at === 'string') attachments.set(a.id, path.posix.normalize(at.replace(/^\/+/, '')));
  }
  const files = new Map();
  const found = [];
  const above = new Set();
  let cut = 0;
  let skipped = 0;
  for (const e of entries) {
    const name = e.name.replace(/\\/g, '/');
    const md = /\.md$/i.test(name);
    if (!meter.spend(md ? DOC_WORK : REF_WORK)) {
      cut++;
      continue;
    }
    if (skippedName(name)) continue;
    files.set(name, e.data);
    if (!md) continue;
    if (name.split('/').length > MAX_PARTS) {
      cut++;
      continue;
    }
    const stem = path.posix.basename(name).replace(/\.md$/i, '');
    const info = byPath.get(name) ?? byTitle.get(stem) ?? undefined;
    if (!archived && (info?.archivedAt || info?.deletedAt)) {
      skipped++;
      continue;
    }
    found.push({ name, stem, info, data: e.data });
    for (let d = path.posix.dirname(name); d !== '.' && !above.has(d); d = path.posix.dirname(d)) above.add(d);
  }
  // Each zip folder's out folder, named once and unique among its siblings; files and folders are named apart, and
  // `index` is kept for a parent's own doc.
  const dirs = new Map([['.', { at: '', folders: new Set(), nextFolder: new Map(), docs: new Set(['index']), nextDoc: new Map() }]]);
  const dirOf = (d) => {
    let at = '.';
    let cur = dirs.get('.');
    for (const part of d === '.' ? [] : d.split('/')) {
      at = at === '.' ? part : `${at}/${part}`;
      if (!dirs.has(at)) dirs.set(at, { at: (cur.at ? `${cur.at}/` : '') + unique(named(part, 'folder'), cur.folders, cur.nextFolder), folders: new Set(), nextFolder: new Map(), docs: new Set(['index']), nextDoc: new Map() });
      cur = dirs.get(at);
    }
    return cur;
  };
  const byZip = new Map();
  const byUrl = new Map();
  const bySlug = new Map();
  for (const d of found) {
    const own = d.name.replace(/\.md$/i, '');
    const dir = dirOf(path.posix.dirname(d.name));
    d.file = above.has(own) ? `${dirOf(own).at}/index.json` : `${dir.at ? `${dir.at}/` : ''}${unique(named(d.stem, 'document'), dir.docs, dir.nextDoc)}.json`;
    byZip.set(d.name, d);
    if (typeof d.info?.urlId === 'string') byUrl.set(d.info.urlId, d);
    const key = named(d.info?.title ?? d.stem, '');
    if (key && !bySlug.has(key)) bySlug.set(key, d);
  }
  const docs = [];
  for (const d of found) {
    const own = meterFor(limits);
    const dir = path.posix.dirname(d.name);
    // A bare relative path (uploads/a.png, Other.md) reads as text, so one naming a file of the zip is led by ./ first.
    const text = d.data.toString('utf8').replace(/\]\(([^\s()<>#?:/.][^\s()<>#?:]*)/g, (all, p) => (own.spend(REF_WORK) && files.has(path.posix.join(dir, decoded(p))) ? `](./${p}` : all));
    const read = text.trim() ? readMarkdown(text, own) : { blocks: [], notices: [] };
    const title = String(d.info?.title ?? d.stem);
    // Outline writes the title as the body's first line, a # heading.
    if (read.blocks[0]?.type === 'heading' && read.blocks[0].level === 1 && words(read.blocks[0]).trim() === title.trim()) read.blocks.shift();
    const copied = new Map();
    const taken = new Set();
    const next = new Map();
    const base = path.posix.basename(d.file, '.json');
    const copy = (at) => {
      const name = path.posix.basename(at).replace(/[^\w.-]+/g, '-').replace(/^\.+/, '') || 'file';
      if (!copied.has(at)) copied.set(at, { name: `${base}-files/${unique(name, taken, next)}`, data: files.get(at) });
      return `./${copied.get(at).name}`;
    };
    for (const { href, sets } of addresses(read.blocks)) {
      if (!own.spend(REF_WORK)) break;
      let to;
      const m = DOC_URL.exec(href);
      const a = !m && ATTACHMENT_URL.exec(href);
      if (m) {
        const key = decoded(m[1]);
        const dash = key.lastIndexOf('-');
        const t = byUrl.get(key.slice(dash + 1)) ?? bySlug.get(key.toLowerCase()) ?? (dash > 0 ? bySlug.get(key.slice(0, dash).toLowerCase()) : undefined);
        if (t) to = relative(d.file, t.file) + (m[2] ?? '');
      } else if (a) {
        const at = attachments.get(decoded(a[1]));
        if (at && files.has(at)) to = copy(at);
      } else if (href && !/^(?:[a-z][a-z0-9+.-]*:|\/\/|#)/i.test(href)) {
        const want = target(href);
        const at = [path.posix.join(dir, want), want.replace(/^\/+/, '')].map((x) => path.posix.normalize(x)).find((x) => !x.startsWith('../') && (byZip.has(x) || (files.has(x) && !/\.md$/i.test(x))));
        const hash = /#[\s\S]*$/.exec(href)?.[0] ?? '';
        if (at && byZip.has(at)) to = relative(d.file, byZip.get(at).file) + hash;
        else if (at) to = copy(at);
      }
      if (to !== undefined) for (const set of sets) set(to);
    }
    const meta = Object.fromEntries([['date', iso(d.info?.createdAt)], ['updated', iso(d.info?.updatedAt)]].filter(([, v]) => v !== undefined));
    const doc = { title, ...(Object.keys(meta).length ? { meta } : {}), blocks: read.blocks };
    const notices = [...read.notices];
    if (ids) withIds(doc, notices);
    docs.push({ file: d.file, doc, notices, files: [...copied.values()] });
  }
  const notices = [];
  if (cut) notices.push({ code: meter.limits.notice, path: '', count: cut, fix: `the export is over the import's work budget of ${meter.limits.budget}, or a path has over ${MAX_PARTS} parts; those entries are left out` });
  if (skipped) notices.push({ code: 'outline_archived_skipped', path: '', count: skipped, fix: 'archived and deleted documents are skipped; give --archived to import them' });
  return { docs, notices };
}

/** Import the Outline export `file` into `folder`: { docs: [{ output, notices }], notices } or { error, output? }. */
export function importOutline(file, folder, opts = {}) {
  let got;
  try {
    got = readOutline(fs.readFileSync(file), opts);
  } catch (error) {
    return { error: { kind: 'read', message: readWords(error) } };
  }
  if (got.error) return got;
  const docs = [];
  let at = folder;
  // Every name comes from the export: written only inside the folder, never twice (inside-folder.js).
  const write = entryWriter(folder);
  try {
    for (const d of got.docs) {
      at = path.join(folder, String(d.file));
      write(d.file, jsonText(d.doc));
      docs.push({ output: shown(at), notices: d.notices.map((n) => ({ ...n, page: d.file })) });
      for (const f of d.files) {
        // Beside its page: the page's folder and the file's name, as one name from the export.
        const name = [...path.posix.dirname(String(d.file)).split('/').filter((s) => s !== '.'), String(f.name)].join('/');
        at = path.join(folder, name);
        write(name, f.data);
      }
    }
  } catch (error) {
    return { error: { kind: 'write', message: `cannot write: ${writeWords(error)}` }, output: shown(at) };
  }
  return { docs, notices: got.notices };
}

/** `import wiki.zip -o folder`: the wiki as a folder of docs; 0, or 2 when the export cannot be read or a file written. */
export function importOutlineExport(file, output, opts, io) {
  if (output === undefined) throw new UsageError('importing an Outline export needs -o naming a folder');
  const other = ['check', 'report', 'watch'].find((k) => opts[k]);
  if (other) throw new UsageError(`--${other} does not read an Outline export`);
  if (fs.existsSync(output) && !isFolder(output)) throw new UsageError('-o must name a folder when importing an Outline export');
  const got = importOutline(file, output, { ids: opts.ids, archived: opts.archived });
  if (got.error) {
    if (opts.json) io.stdout(jsonText({ ok: false, file: shown(file), ...(got.output ? { output: got.output } : {}), error: got.error }));
    else io.stderr(`${got.output ?? shown(file)}: ${got.error.message}\n`);
    return 2;
  }
  if (opts.json) io.stdout(jsonText({ ok: true, file: shown(file), files: got.docs, notices: got.notices }));
  else {
    io.stdout(got.docs.map((d) => `${shown(file)} -> ${d.output}\n`).join(''));
    const all = [...got.notices, ...got.docs.flatMap((d) => d.notices)];
    const lines = all.map((n) => `${shown(file)}${n.page ? `:${n.page}` : ''}${n.line ? `:${n.line}` : ''}: ${n.code}${n.path ? ` at ${n.path}` : ''}${n.fix ? `: ${n.fix}` : ''}\n`);
    if (lines.length) io.stderr(lines.join(''));
  }
  return 0;
}
