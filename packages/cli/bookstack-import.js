// SPDX-License-Identifier: Apache-2.0
// `import book.zip -o folder`: a BookStack book export (a zip whose data.json holds the book's chapters and pages) as a
// folder: one doc per page under a folder per chapter, in BookStack's order (meta.order, and index.json listing them),
// Markdown pages read as Markdown and the rest as HTML. [[bsexport:page:N]] references and /books/<b>/page/<p> links
// become the target doc's path, [[bsexport:image:N]] an image copied from the zip beside the doc; addresses stay as
// written. Nothing is fetched or read outside the zip (zip.js's caps); the walk draws from one work meter and each
// page's read from its own (meterFor), so a book of 100,000 pages is cut where the meter runs out.

import fs from 'node:fs';
import path from 'node:path';
import { meterFor, readHtml, readMarkdown } from '@portable-doc/text';
import { slug } from './anchors.js';
import { isFolder } from './check.js';
import { unique } from './feed-import.js';
import { withIds } from './import-ids.js';
import { addresses } from './link-list.js';
import { entryWriter } from './inside-folder.js';
import { jsonOf } from './json.js';
import { UsageError, jsonText, readWords, writeWords } from './shared.js';
import { shown } from './words.js';
import { unzip } from './zip.js';

// What one page or chapter costs the walk's meter, and one [[bsexport:…]] reference a page's.
const PAGE_WORK = 4000;
const REF_WORK = 16;
const REF = /\[\[bsexport:(page|image|chapter|book|attachment):(\d+)\]\]/y;
const PAGE_URL = /^(?:https?:\/\/[^/?#]+)?(?:\/[^?#]*)?\/books\/[^/?#]+\/page\/([^/?#]+)\/?(#.*)?$/i;
// The central directory sits at a zip's end; its names are stored as written.
const TAIL = 4 * 1024 * 1024;

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const list = (v) => (Array.isArray(v) ? v.filter(isObject) : []);
const named = (v, fallback) => slug(String(v ?? '')).slice(0, 80).replace(/-+$/, '') || fallback;
const iso = (v) => {
  const t = typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v) ? Date.parse(v) : NaN;
  return Number.isNaN(t) ? undefined : new Date(t).toISOString().replace(/\.000Z$/, 'Z');
};
// BookStack orders a book's chapters and pages together by priority; one without keeps its place.
const ordered = (items) => items.map((v, i) => [v, Number.isFinite(v.priority) ? v.priority : Infinity, i]).sort((a, b) => a[1] - b[1] || a[2] - b[2]).map(([v]) => v);
const decoded = (s) => { try { return decodeURIComponent(s); } catch { return s; } };
const relative = (from, to) => {
  const rel = path.posix.relative(path.posix.dirname(from), to);
  return rel.startsWith('../') ? rel : `./${rel}`;
};

/** A .zip whose central directory names a data.json: a BookStack export. */
export function isBookStack(file) {
  if (typeof file !== 'string' || !/\.zip$/i.test(file)) return false;
  let fd;
  try {
    fd = fs.openSync(file, 'r');
    const size = fs.fstatSync(fd).size;
    const tail = Buffer.alloc(Math.min(size, TAIL));
    fs.readSync(fd, tail, 0, tail.length, size - tail.length);
    return tail.includes('data.json');
  } catch {
    return false;
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
  }
}

/** Replace each [[bsexport:kind:id]] in `text` that `resolve(kind, id)` knows, while `meter` lasts; the rest stays. */
function withRefs(text, resolve, meter) {
  let out = '';
  let at = 0;
  let kept = 0;
  for (let i = text.indexOf('[[bsexport:'); i !== -1; i = text.indexOf('[[bsexport:', at)) {
    if (!meter.spend(REF_WORK)) break;
    REF.lastIndex = i;
    const m = REF.exec(text);
    const to = m ? resolve(m[1], Number(m[2])) : undefined;
    if (to === undefined) kept++;
    out += text.slice(at, i) + (to ?? (m ? m[0] : '[[bsexport:'));
    at = i + (m ? m[0].length : '[[bsexport:'.length);
  }
  return { text: out + text.slice(at), kept };
}

/**
 * The BookStack export in `bytes` as docs in memory: { docs: [{ file, doc, notices, images }], index, notices }, or
 * { error }. `file` is each doc's path under the out folder, with /; `images` the files to write beside it.
 */
export function readBookStack(bytes, { ids = false, limits } = {}) {
  const meter = meterFor(limits);
  let entries;
  let data;
  try {
    entries = unzip(bytes);
    const json = entries.find((e) => e.name === 'data.json');
    if (!json) return { error: { kind: 'read', message: 'no data.json in the zip: is it a BookStack export?' } };
    if (!meter.spend(json.data.length)) return { error: { kind: 'read', message: `data.json is over the import's work budget of ${meter.limits.budget}` } };
    data = jsonOf(json.data.toString('utf8'), 'data.json');
  } catch (error) {
    return { error: { kind: 'read', message: readWords(error) } };
  }
  const book = isObject(data?.book) ? data.book : isObject(data?.chapter) ? { name: data.chapter.name, chapters: [data.chapter] } : isObject(data?.page) ? { name: data.page.name, pages: [data.page] } : null;
  if (!book) return { error: { kind: 'read', message: 'data.json holds no book, chapter or page' } };
  const files = new Map(entries.map((e) => [e.name, e.data]));
  // Each page's place: its doc's path, chapter and order. The walk draws from the meter; pages past it are cut.
  const pages = [];
  const sections = [];
  const topNames = new Set(['index']);
  const folders = new Set();
  const next = new Map();
  // No more items are looked at than the meter could pay for, so a list of millions is never sorted.
  const room = Math.floor(meter.limits.budget / PAGE_WORK) + 1;
  const some = (v) => list(v).slice(0, room);
  let cut = Math.max(0, list(book.chapters).length - room) + Math.max(0, list(book.pages).length - room);
  const place = (page, folder, names, nextName, section) => {
    if (!meter.spend(PAGE_WORK)) return void cut++;
    const name = unique(named(page.name, 'page'), names, nextName);
    const file = folder ? `${folder}/${name}.json` : `${name}.json`;
    pages.push({ page, file, name, order: pages.length + 1 });
    section.items.push({ file, words: String(page.name ?? name) });
  };
  for (const item of ordered([...some(book.chapters).map((c) => ({ ...c, chapter: true })), ...some(book.pages)])) {
    if (item.chapter) {
      if (!meter.spend(PAGE_WORK)) {
        cut += 1 + list(item.pages).length;
        continue;
      }
      const folder = unique(named(item.name, 'chapter'), folders, next);
      const section = { title: String(item.name ?? folder), items: [] };
      sections.push(section);
      const names = new Set();
      const nextName = new Map();
      cut += Math.max(0, list(item.pages).length - room);
      for (const page of ordered(some(item.pages))) place(page, folder, names, nextName, section);
    } else {
      if (!sections.length || sections.at(-1).title !== undefined) sections.push({ items: [] });
      place(item, '', topNames, next, sections.at(-1));
    }
  }
  const byId = new Map(pages.filter((p) => p.page.id !== undefined).map((p) => [Number(p.page.id), p]));
  const bySlug = new Map();
  for (const p of pages) for (const s of [p.page.slug, named(p.page.name, '')]) if (typeof s === 'string' && s && !bySlug.has(s)) bySlug.set(s, p);
  const images = new Map();
  for (const p of pages) some(p.page.images).every((img) => meter.spend(REF_WORK) && images.set(Number(img.id), img));
  const docs = [];
  for (const p of pages) {
    const own = meterFor(limits);
    const copied = new Map();
    const taken = new Set();
    const resolve = (kind, id) => {
      if (kind === 'page') return byId.has(id) ? relative(p.file, byId.get(id).file) : undefined;
      const img = kind === 'image' ? images.get(id) : undefined;
      const data = img && (files.get(`files/${img.file}`) ?? files.get(String(img.file)));
      if (!data) return undefined;
      if (!copied.has(id)) {
        const base = String(/\.\w+$/.test(String(img.name)) ? img.name : img.file).replace(/^.*[/\\]/, '').replace(/[^\w.-]+/g, '-').replace(/^\.+/, '') || 'image';
        copied.set(id, { name: `${p.name}-images/${unique(base, taken, new Map())}`, data });
      }
      return `./${copied.get(id).name}`;
    };
    const markdown = typeof p.page.markdown === 'string' && p.page.markdown.trim() ? p.page.markdown : '';
    const { text, kept } = withRefs(markdown || (typeof p.page.html === 'string' ? p.page.html : ''), resolve, own);
    const read = !text.trim() ? { blocks: [], notices: [] } : markdown ? readMarkdown(text, own) : readHtml(text, { limits: own, wholePage: true });
    const notices = [...read.notices];
    if (kept) notices.push({ code: 'bookstack_ref_kept', path: '', count: kept, fix: 'the export holds no page or image file for it; it stays as written' });
    for (const { href, sets } of addresses(read.blocks)) {
      if (!own.spend(REF_WORK)) break;
      const m = PAGE_URL.exec(href);
      const target = m && bySlug.get(decoded(m[1]).toLowerCase());
      if (target) for (const set of sets) set(relative(p.file, target.file) + (m[2] ?? ''));
    }
    const tags = list(p.page.tags).slice(0, 1000).map((t) => (t.value ? `${t.name}: ${t.value}` : String(t.name ?? ''))).filter(Boolean);
    const meta = Object.fromEntries([['order', p.order], ['tags', tags.length ? tags : undefined], ['date', iso(p.page.created_at)], ['updated', iso(p.page.updated_at)]].filter(([, v]) => v !== undefined));
    const doc = { title: String(p.page.name ?? p.name), meta, blocks: read.blocks };
    if (ids) withIds(doc, notices);
    docs.push({ file: p.file, doc, notices, images: [...copied.values()] });
  }
  const notices = cut ? [{ code: meter.limits.notice, path: '', count: cut, fix: `the book is over the import's work budget of ${meter.limits.budget}; the pages past it are left out` }] : [];
  const title = String(book.name ?? 'Contents');
  const text = (value, href) => [{ type: 'text', value, ...(href ? { marks: [{ type: 'link', href }] } : {}) }];
  const blocks = [{ type: 'heading', level: 1, content: text(title) }];
  for (const s of sections.filter((x) => x.items.length)) {
    if (s.title !== undefined) blocks.push({ type: 'heading', level: 2, content: text(s.title) });
    blocks.push({ type: 'list', ordered: true, items: s.items.map((i) => text(i.words, `./${i.file}`)) });
  }
  return { docs, index: { title, blocks }, notices };
}

/** Import the BookStack export `file` into `folder`: { docs: [{ output, notices }], notices } or { error, output? }. */
export function importBookStack(file, folder, opts = {}) {
  let got;
  try {
    got = readBookStack(fs.readFileSync(file), opts);
  } catch (error) {
    return { error: { kind: 'read', message: readWords(error) } };
  }
  if (got.error) return got;
  const docs = [];
  let at = folder;
  // Every name comes from the export: written only inside the folder, never twice (inside-folder.js).
  const write = entryWriter(folder);
  try {
    for (const d of [{ file: 'index.json', doc: got.index, notices: [], images: [] }, ...got.docs]) {
      at = path.join(folder, String(d.file));
      write(d.file, jsonText(d.doc));
      docs.push({ output: shown(at), notices: d.notices.map((n) => ({ ...n, page: d.file })) });
      for (const img of d.images) {
        // Beside its page: the page's folder and the file's name, as one name from the export.
        const name = [...path.posix.dirname(String(d.file)).split('/').filter((s) => s !== '.'), String(img.name)].join('/');
        at = path.join(folder, name);
        write(name, img.data);
      }
    }
  } catch (error) {
    return { error: { kind: 'write', message: `cannot write: ${writeWords(error)}` }, output: shown(at) };
  }
  return { docs, notices: got.notices };
}

/** `import book.zip -o folder`: the book as a folder of docs; 0, or 2 when the export cannot be read or a file written. */
export function importBookStackExport(file, output, opts, io) {
  if (output === undefined) throw new UsageError('importing a BookStack export needs -o naming a folder');
  const other = ['check', 'report', 'watch'].find((k) => opts[k]);
  if (other) throw new UsageError(`--${other} does not read a BookStack export`);
  if (fs.existsSync(output) && !isFolder(output)) throw new UsageError('-o must name a folder when importing a BookStack export');
  const got = importBookStack(file, output, { ids: opts.ids });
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
