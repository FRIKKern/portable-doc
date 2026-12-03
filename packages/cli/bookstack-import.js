// SPDX-License-Identifier: Apache-2.0
// `import book.zip -o folder`: a BookStack export (its portable zip, data.json beside files/), a book, chapter or page.
// Each chapter a folder, each page a doc, numbered in BookStack's order (priority) with meta.order, and an index doc
// per folder listing them as split --index writes one. A page reads through the Markdown import when it has
// Markdown, else the HTML import: its name the title, its tags meta.tags, its created and updated times meta.date and
// meta.updated. A link to another page of the export, [[bsexport:page:N]] or /books/<book>/page/<page>, becomes that
// doc's relative path; an image of the zip, [[bsexport:image:N]], is copied beside the doc. An image named by address
// stays as written and is never fetched. The zip is read with zip.js's caps, and all the work, the walk, the rewrites
// and each page's read, draws from one meter (meterFor). Nothing outside the zip is read and nothing is fetched.

import fs from 'node:fs';
import path from 'node:path';
import { importMeta, meterFor, readHtml } from '@portable-doc/text';
import { slug } from './anchors.js';
import { isFolder } from './check.js';
import { markdownDoc } from './import-formats.js';
import { UsageError, jsonText, readWords, writeWords } from './shared.js';
import { shown } from './words.js';
import { unzip } from './zip.js';


// What one item of the export (a chapter, a page, an image) and one rewritten reference cost the meter.
const ITEM_WORK = 64;
const REF = /\[\[bsexport:(page|chapter|book|image):(\d+)\]\]|(?:https?:\/\/[^\s"'()<>[\]]*)?\/books\/[\w-]+\/page\/([\w-]+)/g;

const list = (v) => (Array.isArray(v) ? v.filter((x) => x && typeof x === 'object') : []);
const byPriority = (items) => items.map((x, i) => [x, i]).sort(([a, i], [b, j]) => (Number(a.priority) || 0) - (Number(b.priority) || 0) || i - j).map(([x]) => x);
const iso = (v) => {
  const t = typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v) ? Date.parse(v) : NaN;
  return Number.isNaN(t) ? undefined : new Date(t).toISOString().replace(/\.000Z$/, 'Z');
};
const tagWords = (tags) => list(tags).filter((t) => typeof t.name === 'string' && t.name.trim()).map((t) => (t.value ? `${t.name.trim()}: ${String(t.value).trim()}` : t.name.trim()));
const numbered = (n, of, name) => `${String(n).padStart(String(of).length, '0')}-${slug(String(name ?? '')).slice(0, 60).replace(/-+$/, '') || 'page'}`;
const relative = (from, to) => {
  const rel = path.posix.relative(path.posix.dirname(from), to);
  return rel.startsWith('.') ? rel : `./${rel}`;
};
const linked = (value, href) => [{ type: 'text', value, marks: [{ type: 'link', href }] }];

/** The index doc for one folder: its title, an h1 and an ordered list linking each item. */
const indexDoc = (title, items) => ({ title, blocks: [{ type: 'heading', level: 1, content: [{ type: 'text', value: title }] }, { type: 'list', ordered: true, items: items.map((x) => linked(x.title, x.href)) }] });

/**
 * The export's plan while `meter` lasts: { title, pages, indexes, images } with each page's file (posix, under the
 * output folder), each index's file and items, and `cut`, the items past the meter.
 */
function plan(data, meter) {
  const kind = ['book', 'chapter', 'page'].find((k) => data[k] && typeof data[k] === 'object');
  const root = data[kind];
  const out = { title: String(root.name ?? 'Book'), pages: [], indexes: [], images: new Map(), ids: new Map(), cut: 0 };
  const take = (page, file, order) => {
    out.pages.push({ page, file, order });
    out.ids.set(`page:${page.id}`, file);
    out.ids.set(`slug:${page.slug ?? slug(String(page.name ?? ''))}`, file);
    for (const image of list(page.images)) if (typeof image.file === 'string') out.images.set(String(image.id), path.basename(image.file).replace(/[^\w.-]+/g, '-'));
  };
  const folder = (items, dir, title, top) => {
    const entries = [];
    items.forEach((item, i) => {
      if (!meter.spend(ITEM_WORK)) return void out.cut++;
      const name = numbered(i + 1, items.length, item.name);
      if (top && Array.isArray(item.pages)) {
        out.ids.set(`chapter:${item.id}`, `${dir}${name}/index.json`);
        folder(byPriority(list(item.pages)), `${dir}${name}/`, String(item.name ?? 'Chapter'), false);
        entries.push({ title: String(item.name ?? 'Chapter'), href: `./${name}/index.json` });
      } else {
        take(item, `${dir}${name}.json`, i + 1);
        entries.push({ title: String(item.name ?? 'Page'), href: `./${name}.json` });
      }
    });
    out.indexes.push({ file: `${dir}index.json`, doc: indexDoc(title, entries) });
  };
  if (kind === 'page') take(root, `${numbered(1, 1, root.name)}.json`, 1);
  else folder(byPriority(kind === 'book' ? [...list(root.chapters).map((c) => ({ ...c, pages: list(c.pages) })), ...list(root.pages)] : list(root.pages)), '', out.title, kind === 'book');
  if (kind !== 'page') out.ids.set(`${kind}:${root.id}`, 'index.json');
  return out;
}

/** One page's doc: its text with each reference rewritten (and the images it uses named in `used`), then read. */
function pageDoc({ page, file, order }, found, meter, used) {
  const markdown = typeof page.markdown === 'string' && page.markdown.trim() ? page.markdown : undefined;
  const text = markdown ?? (typeof page.html === 'string' ? page.html : '');
  const rewritten = text.replace(REF, (all, kind, id, pageSlug) => {
    if (!meter.spend(ITEM_WORK)) return all;
    if (kind === 'image') {
      const name = found.images.get(id);
      if (!name) return all;
      used.add(name);
      return relative(file, `${path.posix.dirname(file)}/${name}`);
    }
    const to = found.ids.get(kind ? `${kind}:${id}` : `slug:${pageSlug}`);
    return to ? relative(file, to) : all;
  });
  const read = markdown === undefined ? (({ blocks, notices }) => ({ doc: { blocks }, notices }))(readHtml(rewritten, { limits: meter })) : markdownDoc(rewritten, { limits: meter });
  const pairs = [['order', order], ['tags', tagWords(page.tags)], ['date', iso(page.created_at)], ['updated', iso(page.updated_at)]];
  const meta = { ...read.doc.meta, ...Object.fromEntries(pairs.filter(([, v]) => v !== undefined && !(Array.isArray(v) && !v.length))) };
  return { doc: importMeta({ title: String(page.name ?? 'Page'), meta, blocks: read.doc.blocks }), notices: read.notices };
}

/** Import the BookStack export `file` into `folder`: { docs: [{ output, notices }], notices } or { error: { kind, message }, output? }. */
export function importBookStack(file, folder, { limits } = {}) {
  const meter = meterFor(limits);
  let entries;
  let data;
  try {
    entries = unzip(fs.readFileSync(file));
    const json = entries.find((e) => e.name === 'data.json');
    if (!json) return { error: { kind: 'read', message: 'no data.json in the zip: is it a BookStack export?' } };
    meter.spend(json.data.length);
    data = JSON.parse(json.data.toString('utf8'));
  } catch (error) {
    return { error: { kind: 'read', message: readWords(error) } };
  }
  if (!['book', 'chapter', 'page'].some((k) => data?.[k] && typeof data[k] === 'object')) return { error: { kind: 'read', message: 'data.json holds no book, chapter or page: is it a BookStack export?' } };
  const found = plan(data, meter);
  const files = new Map(entries.filter((e) => e.name.startsWith('files/')).map((e) => [path.basename(e.name).replace(/[^\w.-]+/g, '-'), e.data]));
  const notices = found.cut ? [{ code: meter.limits.notice, path: '', count: found.cut, fix: `the export is over the import's work budget of ${meter.limits.budget}; the items past it are left out` }] : [];
  const docs = [];
  let at = folder;
  try {
    for (const index of found.indexes) {
      at = path.join(folder, index.file);
      fs.mkdirSync(path.dirname(at), { recursive: true });
      fs.writeFileSync(at, jsonText(index.doc));
    }
    for (const item of found.pages) {
      const used = new Set();
      const { doc, notices: own } = pageDoc(item, found, meter, used);
      at = path.join(folder, item.file);
      fs.mkdirSync(path.dirname(at), { recursive: true });
      fs.writeFileSync(at, jsonText(doc));
      docs.push({ output: shown(at), notices: own.map((n) => ({ ...n, note: item.file })) });
      for (const name of used) {
        at = path.join(path.dirname(path.join(folder, item.file)), name);
        if (files.has(name)) fs.writeFileSync(at, files.get(name));
        else notices.push({ code: 'bookstack_image_missing', path: item.file, fix: `files/${name} is not in the zip` });
      }
    }
  } catch (error) {
    return { error: { kind: 'write', message: `cannot write: ${writeWords(error)}` }, output: shown(at) };
  }
  return { docs, notices };
}

/** `import book.zip -o folder`: 0, or 2 when the export cannot be read or a file written. */
export function runBookStack(file, output, opts, io) {
  if (output === undefined) throw new UsageError('importing a BookStack export needs -o naming a folder');
  const other = ['check', 'report', 'watch'].find((k) => opts[k]);
  if (other) throw new UsageError(`--${other} does not read a BookStack export`);
  if (fs.existsSync(output) && !isFolder(output)) throw new UsageError('-o must name a folder when importing a BookStack export');
  const got = importBookStack(file, output);
  if (got.error) {
    if (opts.json) io.stdout(jsonText({ ok: false, file: shown(file), ...(got.output ? { output: got.output } : {}), error: got.error }));
    else io.stderr(`${got.output ?? shown(file)}: ${got.error.message}\n`);
    return 2;
  }
  if (opts.json) io.stdout(jsonText({ ok: true, file: shown(file), files: got.docs, notices: got.notices }));
  else {
    io.stdout(got.docs.map((d) => `${shown(file)} -> ${d.output}\n`).join(''));
    const lines = [...got.notices, ...got.docs.flatMap((d) => d.notices)].map((n) => `${shown(file)}${n.note ? `:${n.note}` : ''}: ${n.code}${n.path ? ` at ${n.path}` : ''}${n.fix ? `: ${n.fix}` : ''}\n`);
    if (lines.length) io.stderr(lines.join(''));
  }
  return 0;
}
