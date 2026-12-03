// SPDX-License-Identifier: Apache-2.0
// `import wiki.zip -o folder`: an Outline wiki export (a zip of collection folders of Markdown documents, a document's
// children in a folder of its name, attachments beside them, and in newer versions a metadata.json) as a folder: one
// folder per collection, one doc per document at its nesting path (a document with children as <it>/index.json), each
// body read as Markdown. metadata.json's documents ({ path, urlId, title, createdAt, updatedAt, archivedAt, deletedAt })
// give titles and dates; archived or deleted ones are skipped, counted, unless --archived. Links between documents
// (/doc/<slug>-<urlId>, relative .md paths) become the target doc's path; a file of the zip a doc points at is copied
// beside it, to <doc>-files/. Nothing is fetched or read outside the zip (zip.js's caps); the walk draws from one work
// meter and each document's read from its own (meterFor), so an export of 40,000 documents is cut where it runs out.

import fs from 'node:fs';
import path from 'node:path';
import { meterFor, readMarkdown } from '@portable-doc/text';
import { slug } from './anchors.js';
import { isFolder } from './check.js';
import { unique } from './feed-import.js';
import { withIds } from './import-ids.js';
import { addresses, decoded, target } from './link-list.js';
import { UsageError, jsonText, readWords, writeWords } from './shared.js';
import { shown } from './words.js';
import { unzip } from './zip.js';

// What one entry or reference costs a meter, one document the walk's, and the deepest nesting read.
const REF_WORK = 16;
const DOC_WORK = 4000;
const MAX_DEPTH = 32;
const DOC_URL = /^(?:https?:\/\/[^/?#]+)?\/doc\/([^/?#]+)\/?(?:\?[^#]*)?(#.*)?$/i;
// The central directory sits at a zip's end; an entry there named <folder>/<name>.md marks an export, and one named
// data.json at the top a BookStack export (its isBookStack also takes a metadata.json, so this is asked first).
const TAIL = 4 * 1024 * 1024;
const MD_IN_FOLDER = /PK\x01\x02[\s\S]{42}[^\x00-\x1f/]+\/[^\x00-\x1f]*\.md/i;
const BOOKSTACK = /PK\x01\x02[\s\S]{42}data\.json/;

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

/** A .zip whose central directory names a Markdown file inside a folder: an Outline export. */
export function isOutline(file) {
  if (typeof file !== 'string' || !/\.zip$/i.test(file)) return false;
  let fd;
  try {
    fd = fs.openSync(file, 'r');
    const size = fs.fstatSync(fd).size;
    const tail = Buffer.alloc(Math.min(size, TAIL));
    fs.readSync(fd, tail, 0, tail.length, size - tail.length);
    const names = tail.toString('latin1');
    return MD_IN_FOLDER.test(names) && !BOOKSTACK.test(names);
  } catch {
    return false;
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
  }
}

/**
 * The Outline export in `bytes` as docs in memory: { docs: [{ file, doc, notices, files }], notices }, or { error }.
 * `file` is each doc's path under the out folder, with /; `files` the attachments to write beside it.
 */
export function readOutline(bytes, { ids = false, archived = false, limits } = {}) {
  const meter = meterFor(limits);
  let entries;
  let listed = [];
  try {
    entries = unzip(bytes);
    const json = entries.find((e) => e.name === 'metadata.json');
    if (json && !meter.spend(json.data.length)) return { error: { kind: 'read', message: `metadata.json is over the import's work budget of ${meter.limits.budget}` } };
    const docs = json ? JSON.parse(json.data.toString('utf8'))?.documents : undefined;
    listed = Array.isArray(docs) ? docs : isObject(docs) ? Object.values(docs) : [];
  } catch (error) {
    return { error: { kind: 'read', message: readWords(error) } };
  }
  // Each document's metadata, by its path in the zip, else by a title no other document shares.
  const byPath = new Map();
  const byTitle = new Map();
  for (const d of listed) {
    if (!meter.spend(REF_WORK)) break;
    if (!isObject(d)) continue;
    if (typeof d.path === 'string') byPath.set(d.path.replace(/^\/+/, ''), d);
    else if (typeof d.title === 'string') byTitle.set(d.title, byTitle.has(d.title) ? null : d);
  }
  const files = new Map();
  const found = [];
  const above = new Set();
  let cut = 0;
  let skipped = 0;
  for (const e of entries) {
    const name = e.name.replace(/\\/g, '/');
    if (!meter.spend(/\.md$/i.test(name) ? DOC_WORK : REF_WORK)) {
      cut++;
      continue;
    }
    if (name.endsWith('/') || /(?:^|\/)(?:__MACOSX|\.)/.test(name)) continue;
    files.set(name, e.data);
    if (!/\.md$/i.test(name)) continue;
    if (name.split('/').length > MAX_DEPTH) {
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
  // Each zip folder's out folder, named once, unique among its siblings; `index` is a parent's own doc.
  const dirs = new Map([['.', { at: '', taken: new Set(['index']), next: new Map() }]]);
  const dirOf = (d) => {
    let at = '.';
    let cur = dirs.get('.');
    for (const part of d === '.' ? [] : d.split('/')) {
      at = at === '.' ? part : `${at}/${part}`;
      if (!dirs.has(at)) dirs.set(at, { at: (cur.at ? `${cur.at}/` : '') + unique(named(part, 'folder'), cur.taken, cur.next), taken: new Set(['index']), next: new Map() });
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
    d.file = above.has(own) ? `${dirOf(own).at}/index.json` : `${dir.at ? `${dir.at}/` : ''}${unique(named(d.stem, 'document'), dir.taken, dir.next)}.json`;
    byZip.set(d.name, d);
    if (typeof d.info?.urlId === 'string') byUrl.set(d.info.urlId, d);
    const key = named(d.info?.title ?? d.stem, '');
    if (key && !bySlug.has(key)) bySlug.set(key, d);
  }
  const docs = [];
  for (const d of found) {
    const own = meterFor(limits);
    // A bare relative path (uploads/a.png, Other.md) reads as text, so one naming a file of the zip is led by ./ first.
    const dir = path.posix.dirname(d.name);
    const text = d.data.toString('utf8').replace(/\]\(([^\s()<>#?:/.][^\s()<>#?:]*)/g, (all, p) => (own.spend(REF_WORK) && files.has(path.posix.join(dir, decoded(p))) ? `](./${p}` : all));
    const read = text.trim() ? readMarkdown(text, own) : { blocks: [], notices: [] };
    const title = String(d.info?.title ?? d.stem);
    // Outline writes the title as the body's first line, a # heading.
    if (read.blocks[0]?.type === 'heading' && read.blocks[0].level === 1 && words(read.blocks[0]).trim() === title.trim()) read.blocks.shift();
    const copied = new Map();
    const taken = new Set();
    const next = new Map();
    const base = path.posix.basename(d.file, '.json');
    for (const { href, sets } of addresses(read.blocks)) {
      if (!own.spend(REF_WORK)) break;
      let to;
      const m = DOC_URL.exec(href);
      if (m) {
        const key = decoded(m[1]);
        const dash = key.lastIndexOf('-');
        const t = byUrl.get(key.slice(dash + 1)) ?? bySlug.get(key.toLowerCase()) ?? (dash > 0 ? bySlug.get(key.slice(0, dash).toLowerCase()) : undefined);
        if (t) to = relative(d.file, t.file) + (m[2] ?? '');
      } else if (href && !/^(?:[a-z][a-z0-9+.-]*:|\/\/|#)/i.test(href)) {
        const want = target(href);
        const at = [path.posix.join(dir, want), want.replace(/^\/+/, '')].map((x) => path.posix.normalize(x)).find((x) => !x.startsWith('../') && (byZip.has(x) || (files.has(x) && !/\.md$/i.test(x))));
        const hash = /#[\s\S]*$/.exec(href)?.[0] ?? '';
        if (at && byZip.has(at)) to = relative(d.file, byZip.get(at).file) + hash;
        else if (at) {
          const name = path.posix.basename(at).replace(/[^\w.-]+/g, '-').replace(/^\.+/, '') || 'file';
          if (!copied.has(at)) copied.set(at, { name: `${base}-files/${unique(name, taken, next)}`, data: files.get(at) });
          to = `./${copied.get(at).name}`;
        }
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
  if (cut) notices.push({ code: meter.limits.notice, path: '', count: cut, fix: `the export is over the import's work budget of ${meter.limits.budget} or nested past ${MAX_DEPTH}; the entries past it are left out` });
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
  try {
    for (const d of got.docs) {
      at = path.join(folder, d.file);
      fs.mkdirSync(path.dirname(at), { recursive: true });
      fs.writeFileSync(at, jsonText(d.doc));
      docs.push({ output: shown(at), notices: d.notices.map((n) => ({ ...n, page: d.file })) });
      for (const f of d.files) {
        at = path.join(path.dirname(path.join(folder, d.file)), f.name);
        fs.mkdirSync(path.dirname(at), { recursive: true });
        fs.writeFileSync(at, f.data);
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
