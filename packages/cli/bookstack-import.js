// SPDX-License-Identifier: Apache-2.0
// `import book.zip -o folder`: a BookStack book export (its portable ZIP: data.json holding the book's chapters,
// pages, tags and order, and files/ holding its images). The book becomes a folder: a folder per chapter, one doc
// per page in BookStack's order (meta.order, from 1) and index.json listing them as split --index does. Each page
// reads as Markdown when it has Markdown, else as HTML; its name, tags and dates are its title, meta.tags, meta.date
// and meta.updated. A [[bsexport:page:N]] reference or a /books/<book>/page/<page> link becomes the target doc's
// relative path; a [[bsexport:image:N]] image is copied from the zip to <doc>-images/ beside its doc, and an image
// referenced by address stays as written. The zip is read with zip.js's caps; the walk through its files and the
// book's structure draws from one work meter and each page's read and link walk from its own (meterFor), so a book
// of 100,000 pages is cut where the meter runs out, not walked whole. Nothing is fetched, nothing outside the zip read.

import fs from 'node:fs';
import path from 'node:path';
import { meterFor, readHtml } from '@portable-doc/text';
import { MAX_VALUE_DEPTH } from '@portable-doc/validate';
import { slug } from './anchors.js';
import { isFolder } from './check.js';
import { unique } from './feed-import.js';
import { markdownDoc } from './import-formats.js';
import { withIds } from './import-ids.js';
import { UsageError, jsonText, readWords, writeWords } from './shared.js';
import { shown } from './words.js';
import { unzip } from './zip.js';

/** A .zip: read as a BookStack export, the one zip import takes (importBookStack refuses one whose data.json holds no book). */
export const isBookStack = (file) => typeof file === 'string' && /\.zip$/i.test(file);

// What one zip entry, chapter or page costs the meter before it is looked at: about a short line of text.
const ENTRY_WORK = 64;
const REF = /\[\[bsexport:([a-z]+):(\d+)\]\]/g;
const PAGE_URL = /\/books\/[^/?#\s]+\/page\/([^/?#\s]+)\/?(#[^\s]*)?$/;
const list = (v) => (Array.isArray(v) ? v.filter((x) => x && typeof x === 'object') : []);
const byPriority = (a, b) => (Number(a.priority) || 0) - (Number(b.priority) || 0);
const words = (v) => (typeof v === 'string' && v.trim() ? v.trim() : undefined);
const iso = (v) => {
  const t = typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v) ? Date.parse(v) : NaN;
  return Number.isNaN(t) ? undefined : new Date(t).toISOString().replace(/\.000Z$/, 'Z');
};
const relTo = (from, to) => {
  const r = path.posix.relative(path.posix.dirname(from), to);
  return r.startsWith('.') ? r : `./${r}`;
};
const decoded = (s) => {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
};
const text = (value, href) => [{ type: 'text', value, ...(href ? { marks: [{ type: 'link', href }] } : {}) }];


/**
 * The book's pages in order while `meter` lasts: { pages: [{ page, dir, chapter, at }] (at: the doc's path in the
 * folder), byId and bySlug (a page's id and slug to its path), images (an image's id to the image), cut }.
 */
function planOf(book, meter) {
  const top = [...list(book.chapters).map((c) => ({ ...c, isChapter: true })), ...list(book.pages)].sort(byPriority);
  const plan = { pages: [], byId: new Map(), bySlug: new Map(), images: new Map(), cut: false };
  const rootTaken = new Set(['index']);
  const rootNext = new Map();
  // A page costs the walk ENTRY_WORK, and as much again for each image it lists; false when the meter ran out.
  const add = (page, dir, chapter, taken, next) => {
    const at = `${dir ? `${dir}/` : ''}${unique(slug(String(page.name ?? '')).slice(0, 80) || 'page', taken, next)}.json`;
    plan.pages.push({ page, dir, chapter, at });
    plan.byId.set(String(page.id), at);
    for (const key of [page.slug, slug(String(page.name ?? ''))]) if (words(key) && !plan.bySlug.has(key.toLowerCase())) plan.bySlug.set(key.toLowerCase(), at);
    const images = list(page.images);
    if (!meter.spend(ENTRY_WORK * (1 + images.length))) return false;
    for (const image of images) plan.images.set(String(image.id), image);
    return true;
  };
  for (const item of top) {
    if (!meter.spend(ENTRY_WORK)) return { ...plan, cut: true };
    if (!item.isChapter) {
      if (!add(item, undefined, undefined, rootTaken, rootNext)) return { ...plan, cut: true };
      continue;
    }
    const dir = unique(slug(String(item.name ?? '')).slice(0, 80) || 'chapter', rootTaken, rootNext);
    const [taken, next] = [new Set(), new Map()];
    for (const page of list(item.pages).sort(byPriority)) if (!add(page, dir, words(item.name) ?? dir, taken, next)) return { ...plan, cut: true };
  }
  return plan;
}

/** Each href in `doc` naming a /books/<book>/page/<page> link to a page of the export, rewritten to its doc's path from `at`. */
function relink(doc, at, bySlug, meter) {
  const walk = (v, depth) => {
    if (depth >= MAX_VALUE_DEPTH || v === null || typeof v !== 'object' || !meter.spend(1)) return;
    const m = typeof v.href === 'string' ? PAGE_URL.exec(v.href) : null;
    const target = m && bySlug.get(decoded(m[1]).toLowerCase());
    if (target) v.href = `${relTo(at, target)}${m[2] ?? ''}`;
    for (const x of Object.values(v)) walk(x, depth + 1);
  };
  walk(doc.blocks, 0);
}

/**
 * One planned page as { at, dir, chapter, doc, copies, notices }: its text with each [[bsexport:…]] reference
 * swapped for a path, read as Markdown or HTML on `meter`, its links relinked, its name, tags and dates as meta.
 */
function pageDoc(p, order, plan, files, meter, ids) {
  const stem = path.posix.basename(p.at, '.json');
  const copies = new Map();
  let kept = 0;
  const markdown = words(p.page.markdown);
  const source = markdown ?? (typeof p.page.html === 'string' ? p.page.html : '');
  const swapped = source.replace(REF, (whole, kind, id) => {
    if (kind === 'page' && plan.byId.has(id)) return relTo(p.at, plan.byId.get(id));
    if (kind === 'book' || kind === 'chapter') return relTo(p.at, 'index.json');
    const image = kind === 'image' ? plan.images.get(id) : undefined;
    const bytes = image && (files.get(`files/${image.file}`) ?? files.get(String(image.file)));
    if (!bytes) {
      kept++;
      return whole;
    }
    const name = path.posix.basename(String(image.file)).replace(/[^\w.-]+/g, '-').replace(/^\.+/, '') || `image-${id}`;
    copies.set(`${stem}-images/${name}`, bytes);
    return `./${stem}-images/${name}`;
  });
  const read = markdown ? markdownDoc(swapped, { limits: meter }) : (({ blocks, notices }) => ({ doc: { blocks }, notices }))(readHtml(swapped, { limits: meter }));
  relink(read.doc, p.at, plan.bySlug, meter);
  const given = list(p.page.tags);
  const tags = meter.spend(ENTRY_WORK * given.length) ? given.filter((t) => words(t.name)).map((t) => (words(t.value) ? `${words(t.name)}: ${words(t.value)}` : words(t.name))) : [];
  const pairs = [['order', order], ['tags', tags.length ? tags : undefined], ['date', iso(p.page.created_at)], ['updated', iso(p.page.updated_at)]];
  const doc = { title: words(p.page.name) ?? stem, meta: { ...read.doc.meta, ...Object.fromEntries(pairs.filter(([, v]) => v !== undefined)) }, blocks: read.doc.blocks };
  const notices = read.notices.map((n) => ({ ...n, note: p.at }));
  if (ids) withIds(doc, notices);
  if (kept) notices.push({ code: 'bookstack_refs_kept', path: '', count: kept, note: p.at, fix: 'an attachment, or a page or image not in the export, keeps its [[bsexport:…]] reference' });
  return { at: p.at, dir: p.dir, chapter: p.chapter, doc, copies, notices };
}

/** The index doc: the book's name, then each run of pages in order, a chapter's under an h2 of its name, each linking its doc. */
function indexOf(book, docs) {
  const blocks = [{ type: 'heading', level: 1, content: text(words(book.name) ?? 'Contents') }];
  let items = null;
  let dir;
  for (const d of docs) {
    if (items === null || d.dir !== dir) {
      if (d.chapter) blocks.push({ type: 'heading', level: 2, content: text(d.chapter) });
      items = [];
      blocks.push({ type: 'list', ordered: true, items });
      dir = d.dir;
    }
    items.push(text(d.doc.title, `./${d.at}`));
  }
  return { ...(words(book.name) ? { title: words(book.name) } : {}), blocks };
}

/**
 * Import the BookStack export `file` into `folder`: { docs: [{ output, notices }], notices } or { error: { kind, message }, output? }.
 * `limits`: the work limits of the walk through the zip and the book's structure, and of each page's read.
 */
export function importBookStack(file, folder, { ids = false, limits } = {}) {
  const meter = meterFor(limits);
  let entries;
  try {
    entries = unzip(fs.readFileSync(file));
  } catch (error) {
    return { error: { kind: 'read', message: readWords(error) } };
  }
  if (!meter.spend(ENTRY_WORK * entries.length)) return { error: { kind: 'read', message: `the zip's ${entries.length} files are over the import's work budget of ${meter.limits.budget}` } };
  const files = new Map(entries.map((e) => [e.name, e.data]));
  const data = files.get('data.json');
  if (data && !meter.spend(data.length)) return { error: { kind: 'read', message: `data.json is over the import's work budget of ${meter.limits.budget}` } };
  let book;
  try {
    book = data && JSON.parse(data.toString('utf8'))?.book;
  } catch {
    // not JSON: refused below
  }
  if (!book || typeof book !== 'object') return { error: { kind: 'read', message: 'no book in data.json: is it a BookStack book export (.zip)?' } };
  const plan = planOf(book, meter);
  const notices = plan.cut ? [{ code: meter.limits.notice, path: '', fix: `the book is over the import's work budget of ${meter.limits.budget}; the pages past it are left out` }] : [];
  // The pages are those the walk's meter planned; each page's read and walk draw from its own meter.
  const docs = plan.pages.map((p, i) => pageDoc(p, i + 1, plan, files, meterFor(limits), ids));
  docs.push({ at: 'index.json', doc: indexOf(book, docs), copies: new Map(), notices: [] });
  const out = [];
  for (const d of docs) {
    const target = path.join(folder, d.at);
    let at = target;
    try {
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, jsonText(d.doc));
      for (const [name, bytes] of d.copies) {
        at = path.join(path.dirname(target), name);
        fs.mkdirSync(path.dirname(at), { recursive: true });
        fs.writeFileSync(at, bytes);
      }
    } catch (e) {
      return { error: { kind: 'write', message: `cannot write: ${writeWords(e)}` }, output: shown(at) };
    }
    out.push({ output: shown(target), notices: d.notices });
  }
  return { docs: out, notices };
}

/** `import book.zip -o folder`: a folder of docs for the book; 0, or 2 when the export cannot be read or a file written. */
export function runBookStack(file, output, opts, io) {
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
    const lines = all.map((n) => `${shown(file)}${n.note ? `:${n.note}` : ''}: ${n.code}${n.path ? ` at ${n.path}` : ''}${n.fix ? `: ${n.fix}` : ''}\n`);
    if (lines.length) io.stderr(lines.join(''));
  }
  return 0;
}
