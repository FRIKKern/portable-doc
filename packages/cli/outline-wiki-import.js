// SPDX-License-Identifier: Apache-2.0
// `import export.zip -o folder`: an Outline wiki export (a zip with one folder per collection, each document a .md file,
// a document's children in a folder of its name beside it) as a folder of docs: one folder per collection, each document
// at its nesting path, a parent with children as <its folder>/index.json. Each body is read as Markdown. A JSON file at
// the top or in a collection holding { collection: { name }, documents } (Outline's metadata) gives each document of that
// collection and title its title, dates and id; one archived or deleted there is left out, counted, unless --archived.
// Links between documents (/doc/<slug>-<id> addresses, relative .md paths) become the target doc's path; attachments in
// the zip a document links to are copied to <doc>-files/ beside it. Nothing is fetched or read outside the zip (zip.js's
// caps); the walk draws from one work meter and each document's read from its own (meterFor).

import fs from 'node:fs';
import path from 'node:path';
import { meterFor, readMarkdown } from '@portable-doc/text';
import { slug } from './anchors.js';
import { isFolder } from './check.js';
import { unique } from './feed-import.js';
import { withIds } from './import-ids.js';
import { dotRelative } from './import-url.js';
import { addresses } from './link-list.js';
import { UsageError, jsonText, readWords, writeWords } from './shared.js';
import { shown } from './words.js';
import { unzip } from './zip.js';

// What one document costs the walk's meter, and one other entry, metadata document or link.
const DOC_WORK = 4000;
const REF_WORK = 16;
// The central directory sits at a zip's end; past this many folders deep a name is not a document's.
const TAIL = 4 * 1024 * 1024;
const MAX_DEPTH = 64;
const EOCD = Buffer.from([0x50, 0x4b, 0x05, 0x06]);
const DOC_URL = /^(?:https?:\/\/[^/?#]+)?\/doc\/(?:([^/?#]*)-)?([A-Za-z0-9]+)\/?(?:\?[^#]*)?(#.*)?$/;
const ATTACHMENT_URL = /^(?:https?:\/\/[^/?#]+)?\/api\/attachments\.redirect\?id=([0-9a-f-]{36})\b/i;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const named = (v, fallback) => slug(String(v ?? '')).slice(0, 80).replace(/-+$/, '') || fallback;
const iso = (v) => {
  const t = typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v) ? Date.parse(v) : NaN;
  return Number.isNaN(t) ? undefined : new Date(t).toISOString().replace(/\.000Z$/, 'Z');
};
const decoded = (s) => { try { return decodeURIComponent(s); } catch { return s; } };
const relative = (from, to) => {
  const rel = path.posix.relative(path.posix.dirname(from), to);
  return rel.startsWith('../') ? rel : `./${rel}`;
};
const safe = (parts) => parts.length <= MAX_DEPTH && parts.every((s) => s && s !== '.' && s !== '..' && !s.includes('\\'));

/** The names in the central directory at the end of zip `file`, as far as its last 4 MB hold them. */
function zipNames(file) {
  let fd;
  try {
    fd = fs.openSync(file, 'r');
    const size = fs.fstatSync(fd).size;
    const tail = Buffer.alloc(Math.min(size, TAIL));
    fs.readSync(fd, tail, 0, tail.length, size - tail.length);
    const end = tail.lastIndexOf(EOCD);
    if (end < 0 || end + 22 > tail.length) return [];
    const meter = meterFor();
    const names = [];
    let at = tail.readUInt32LE(end + 16) - (size - tail.length);
    for (let n = tail.readUInt16LE(end + 10); n > 0 && at >= 0 && at + 46 <= end && tail.readUInt32LE(at) === 0x02014b50 && meter.spend(REF_WORK); n--) {
      const length = tail.readUInt16LE(at + 28);
      names.push(tail.toString('utf8', at + 46, at + 46 + length));
      at += 46 + length + tail.readUInt16LE(at + 30) + tail.readUInt16LE(at + 32);
    }
    return names;
  } catch {
    return [];
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
  }
}

/** A .zip with no data.json whose .md files all sit in folders: an Outline export, its folders the collections. */
export function isOutline(file) {
  if (typeof file !== 'string' || !/\.zip$/i.test(file)) return false;
  const names = zipNames(file);
  const md = names.filter((n) => /\.md$/i.test(n));
  return md.length > 0 && md.every((n) => n.includes('/')) && !names.includes('data.json');
}

/**
 * The Outline export in `bytes` as docs in memory: { docs: [{ file, doc, notices, files }], notices }, or { error }.
 * `file` is each doc's path under the out folder, with /; `files` the attachments to write beside it.
 */
export function readOutline(bytes, { ids = false, limits, archived = false } = {}) {
  const meter = meterFor(limits);
  let entries;
  try { entries = unzip(bytes); } catch (error) { return { error: { kind: 'read', message: readWords(error) } }; }
  // Sort the entries: documents (in a collection folder), metadata JSON and attachments, each drawn from the meter.
  const sources = [];
  const metas = [];
  const files = new Map();
  const byUuid = new Map();
  let cut = 0;
  for (const e of entries) {
    const parts = e.name.split('/');
    const md = /\.md$/i.test(e.name) && parts.length > 1;
    if (!meter.spend((md ? DOC_WORK : REF_WORK) + e.name.length)) { cut += md ? 1 : 0; continue; }
    if (!safe(parts)) continue;
    if (md) sources.push({ key: e.name.slice(0, -3), data: e.data });
    else if (/\.json$/i.test(e.name) && parts.length <= 2) metas.push(e);
    else if (!/\.md$/i.test(e.name)) {
      files.set(e.name, e.data);
      for (const s of parts) if (UUID.test(s) && !byUuid.has(s.toLowerCase())) byUuid.set(s.toLowerCase(), e.name);
    }
  }
  if (!sources.length && !cut) return { error: { kind: 'read', message: 'no Markdown documents in collection folders: is it an Outline export?' } };
  // Metadata: each document under <slug of its collection>/<slug of its title>, the first for a title first.
  const known = new Map();
  for (const e of metas) {
    if (!meter.spend(e.data.length)) break;
    let json;
    try { json = JSON.parse(e.data.toString('utf8')); } catch { continue; }
    if (!isObject(json?.collection) || !(isObject(json.documents) || Array.isArray(json.documents))) continue;
    const collection = named(json.collection.name, '');
    for (const d of Object.values(json.documents)) {
      if (!meter.spend(REF_WORK)) break;
      if (!isObject(d) || typeof d.title !== 'string') continue;
      const key = `${collection}/${named(d.title, '')}`;
      if (!known.has(key)) known.set(key, { list: [], at: 0 });
      known.get(key).list.push(d);
    }
  }
  // Each document's place: a folder per collection and per parent, clash-safe; a parent with children is index.json.
  const parents = new Set(sources.map((s) => path.posix.dirname(s.key)));
  const taken = new Map();
  const nameIn = (dir, base) => {
    if (!taken.has(dir)) taken.set(dir, { names: new Set(['index']), next: new Map() });
    return unique(base, taken.get(dir).names, taken.get(dir).next);
  };
  const outDirs = new Map();
  const outDir = (dir) => {
    if (!outDirs.has(dir)) {
      const up = path.posix.dirname(dir);
      const parent = up === '.' ? '' : outDir(up);
      const name = nameIn(parent, named(path.posix.basename(dir), up === '.' ? 'collection' : 'doc'));
      outDirs.set(dir, parent ? `${parent}/${name}` : name);
    }
    return outDirs.get(dir);
  };
  let skipped = 0;
  const docs = [];
  const byKey = new Map();
  const byId = new Map();
  const bySlug = new Map();
  for (const s of sources) {
    const base = path.posix.basename(s.key);
    const same = known.get(`${named(s.key.split('/')[0], '')}/${named(base, '')}`);
    const meta = same?.list[same.at++] ?? {};
    if ((meta.archivedAt || meta.deletedAt) && !archived) { skipped++; continue; }
    const kids = parents.has(s.key);
    const file = kids ? `${outDir(s.key)}/index.json` : `${outDir(path.posix.dirname(s.key))}/${nameIn(outDir(path.posix.dirname(s.key)), named(base, 'doc'))}.json`;
    const d = { ...s, file, meta, title: typeof meta.title === 'string' ? meta.title : base };
    docs.push(d);
    if (!byKey.has(s.key)) byKey.set(s.key, d);
    for (const id of [meta.urlId, meta.id]) if (typeof id === 'string' && !byId.has(id)) byId.set(id, d);
    if (!bySlug.has(named(d.title, ''))) bySlug.set(named(d.title, ''), d);
  }
  const out = [];
  for (const d of docs) {
    const own = meterFor(limits);
    // Outline writes attachment and document paths bare (uploads/a.png); led by ./ the reader keeps them. That pass is charged first.
    const text = d.data.toString('utf8');
    const read = text.trim() && own.spend(text.length) ? readMarkdown(dotRelative(text), own) : { blocks: [], notices: [] };
    const copied = new Map();
    const names = new Set();
    const stem = path.posix.basename(d.file, '.json');
    const attach = (name) => {
      if (!copied.has(name)) copied.set(name, { name: `${stem}-files/${unique(path.posix.basename(name).replace(/[^\w.-]+/g, '-').replace(/^\.+/, '') || 'file', names, new Map())}`, data: files.get(name) });
      return `./${copied.get(name).name}`;
    };
    const target = (href) => {
      const doc = DOC_URL.exec(href);
      if (doc) {
        const to = byId.get(doc[2]) ?? bySlug.get(named(decoded(doc[1] ?? ''), '')) ?? bySlug.get(named(decoded(`${doc[1] ?? ''}-${doc[2]}`), ''));
        return to && relative(d.file, to.file) + (doc[3] ?? '');
      }
      const upload = ATTACHMENT_URL.exec(href);
      if (upload) return byUuid.has(upload[1].toLowerCase()) ? attach(byUuid.get(upload[1].toLowerCase())) : undefined;
      if (/^(?:[a-z][a-z0-9+.-]*:|[/#])/i.test(href)) return undefined;
      const [, rel, hash = ''] = /^([^?#]*)[^#]*(#.*)?$/.exec(href);
      for (const at of [path.posix.join(path.posix.dirname(d.key), decoded(rel)), path.posix.normalize(decoded(rel))]) {
        if (/\.md$/i.test(at) && byKey.has(at.slice(0, -3))) return relative(d.file, byKey.get(at.slice(0, -3)).file) + hash;
        if (files.has(at)) return attach(at);
      }
      return undefined;
    };
    for (const { href, sets } of addresses(read.blocks)) {
      if (!own.spend(REF_WORK)) break;
      const to = typeof href === 'string' ? target(href) : undefined;
      if (to !== undefined) for (const set of sets) set(to);
    }
    const meta = Object.fromEntries([['date', iso(d.meta.createdAt)], ['updated', iso(d.meta.updatedAt)], ['archived', d.meta.archivedAt || d.meta.deletedAt ? true : undefined]].filter(([, v]) => v !== undefined));
    const doc = { title: d.title, ...(Object.keys(meta).length ? { meta } : {}), blocks: read.blocks };
    const notices = [...read.notices];
    if (ids) withIds(doc, notices);
    out.push({ file: d.file, doc, notices, files: [...copied.values()] });
  }
  const notices = [];
  if (skipped) notices.push({ code: 'outline_archived_left_out', path: '', count: skipped, fix: 'archived or deleted in the export\'s metadata; --archived imports them too' });
  if (cut) notices.push({ code: meter.limits.notice, path: '', count: cut, fix: `the export is over the import's work budget of ${meter.limits.budget}; the documents past it are left out` });
  return { docs: out, notices };
}

/** `import export.zip -o folder`: the wiki as a folder of docs; 0, or 2 when the export cannot be read or a file written. */
export function importOutlineExport(file, output, opts, io) {
  if (output === undefined) throw new UsageError('importing an Outline export needs -o naming a folder');
  const other = ['check', 'report', 'watch'].find((k) => opts[k]);
  if (other) throw new UsageError(`--${other} does not read an Outline export`);
  if (fs.existsSync(output) && !isFolder(output)) throw new UsageError('-o must name a folder when importing an Outline export');
  const docs = [];
  let got;
  let at;
  try {
    got = readOutline(fs.readFileSync(file), { ids: opts.ids, archived: opts.archived });
    for (const d of got.docs ?? []) {
      at = path.join(output, d.file);
      fs.mkdirSync(path.dirname(at), { recursive: true });
      fs.writeFileSync(at, jsonText(d.doc));
      docs.push({ output: shown(at), notices: d.notices.map((n) => ({ ...n, doc: d.file })) });
      for (const f of d.files) {
        at = path.join(output, path.dirname(d.file), f.name);
        fs.mkdirSync(path.dirname(at), { recursive: true });
        fs.writeFileSync(at, f.data);
      }
    }
  } catch (error) {
    got = { error: at ? { kind: 'write', message: `cannot write: ${writeWords(error)}` } : { kind: 'read', message: readWords(error) } };
  }
  if (got.error) {
    if (opts.json) io.stdout(jsonText({ ok: false, file: shown(file), ...(at ? { output: shown(at) } : {}), error: got.error }));
    else io.stderr(`${at ? shown(at) : shown(file)}: ${got.error.message}\n`);
    return 2;
  }
  if (opts.json) io.stdout(jsonText({ ok: true, file: shown(file), files: docs, notices: got.notices }));
  else {
    io.stdout(docs.map((d) => `${shown(file)} -> ${d.output}\n`).join(''));
    const lines = [...got.notices, ...docs.flatMap((d) => d.notices)].map((n) => `${shown(file)}${n.doc ? `:${n.doc}` : ''}${n.line ? `:${n.line}` : ''}: ${n.code}${n.path ? ` at ${n.path}` : ''}${n.fix ? `: ${n.fix}` : ''}\n`);
    if (lines.length) io.stderr(lines.join(''));
  }
  return 0;
}
