// SPDX-License-Identifier: Apache-2.0
// `import book.epub`: an EPUB as one doc, or with --split one doc per chapter. The zip is read with
// zip.js's caps, the package through META-INF/container.xml, and each spine page through readHtml.

import fs from 'node:fs';
import path from 'node:path';
import { readHtml } from '@portable-doc/text';
import { addresses } from './link-list.js';
import { slug } from './anchors.js';
import { eachBlock, isHeading, outline } from './commands/outline.js';
import { hash, headingAnchors } from './merge-links.js';
import { withIds } from './import-ids.js';
import { UsageError, jsonText, readWords, writeWords } from './shared.js';
import { elements, localName, parseXml } from './xml-read.js';
import { shown } from './words.js';
import { unzip } from './zip.js';

export const isEpub = (file) => typeof file === 'string' && /\.epub$/i.test(file);

// encryption.xml that only obfuscates fonts (IDPF and Adobe) is not DRM; anything else is.
const FONT_ONLY = new Set(['http://www.idpf.org/2008/embedding', 'http://ns.adobe.com/pdf/enc#RC']);
const ENTITY = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
// The XML of book file `name`, or an Error naming the file.
function xml(name, data) {
  try {
    return [...elements(parseXml(data.toString('utf8')))];
  } catch (error) {
    throw new Error(`${name}: ${error.message}`);
  }
}
const decode = (s) => s.replace(/&(amp|lt|gt|quot|apos|#\d+|#x[0-9a-fA-F]+);/gi, (_, e) => ENTITY[e.toLowerCase()] ?? String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : Number(e.slice(1))));
const ID = /(?:^|\s)id\s*=\s*(?:"([^"]*)"|'([^']*)')/i;
const REF = /(\s(?:href|src)\s*=\s*)(?:"([^"]*)"|'([^']*)')/gi;
const MARK = /^\.\/epub-ref-(\d+)$/;

/** `href` read from the page at zip path `base` as { file, frag }, file a zip path; null for a full address or one leaving the book. */
function resolve(base, href) {
  if (/^[a-z][a-z0-9+.-]*:|^\/\//i.test(href)) return null;
  const cut = href.indexOf('#');
  const [p, frag] = cut < 0 ? [href, ''] : [href.slice(0, cut), href.slice(cut + 1)];
  let file;
  try {
    file = path.posix.normalize(path.posix.join(path.posix.dirname(base), decodeURIComponent(p.replace(/\?.*$/, ''))));
  } catch {
    return null;
  }
  if (p === '') file = base;
  return file.startsWith('../') || file === '..' ? null : { file: file.replace(/^\/+/, ''), frag: (() => { try { return decodeURIComponent(frag); } catch { return frag; } })() };
}

/**
 * The book in zip `bytes` as { title, meta, chapters: [{ file, title, blocks, notices, ids, slugs }], images, refs }.
 * Throws an Error saying why it cannot be read: a broken zip, past zip.js's caps, no package, or DRM.
 */
export function readEpub(bytes) {
  const entries = new Map(unzip(bytes).map((e) => [e.name, e.data]));
  const enc = entries.get('META-INF/encryption.xml');
  if (enc) {
    const ways = xml('META-INF/encryption.xml', enc).filter((e) => localName(e.name) === 'EncryptionMethod').map((e) => e.attrs.Algorithm);
    if (ways.some((w) => !FONT_ONLY.has(w))) throw new Error('the book is DRM-protected (META-INF/encryption.xml); only an unprotected EPUB imports');
  }
  const container = entries.get('META-INF/container.xml');
  if (!container) throw new Error('not an EPUB: META-INF/container.xml is missing');
  const root = xml('META-INF/container.xml', container).find((e) => localName(e.name) === 'rootfile')?.attrs['full-path'];
  const opfText = root && entries.get(root);
  if (!opfText) throw new Error(root ? `not an EPUB: its package ${shown(root)} is missing` : 'not an EPUB: container.xml names no package');
  const opf = xml(root, opfText);
  const dc = (name) => opf.filter((e) => localName(e.name) === name && /^dc:/.test(e.name)).map((e) => decode(e.text).trim()).filter(Boolean);
  const manifest = new Map();
  for (const e of opf) if (localName(e.name) === 'item' && e.attrs.id) manifest.set(e.attrs.id, { file: resolve(root, e.attrs.href ?? '')?.file, media: e.attrs['media-type'] ?? '', props: (e.attrs.properties ?? '').split(/\s+/) });
  const images = new Map();
  for (const item of manifest.values()) if (/^image\//.test(item.media) && item.file && entries.has(item.file)) images.set(item.file, entries.get(item.file));
  const refs = [];
  const chapters = [];
  for (const e of opf) {
    if (localName(e.name) !== 'itemref') continue;
    const item = manifest.get(e.attrs.idref);
    if (!item?.file || item.props.includes('nav') || !/html/.test(item.media) || !entries.has(item.file)) continue;
    const html = entries.get(item.file).toString('utf8');
    // Each heading tag's id, in order, to find its heading block after readHtml.
    const headIds = [...html.matchAll(/<h[1-6]\b([^>]*)>/gi)].map((m) => { const id = ID.exec(m[1]); return id ? decode(id[1] ?? id[2]) : null; });
    // Each address inside the book as ./epub-ref-N, which readHtml keeps; resolved once every chapter is read.
    const page = html.replace(REF, (whole, lead, dq, sq) => {
      const at = resolve(item.file, decode(dq ?? sq));
      if (!at) return whole;
      refs.push({ ...at, raw: decode(dq ?? sq) });
      return `${lead}"./epub-ref-${refs.length - 1}"`;
    });
    const { blocks, notices, title } = readHtml(page);
    // A cover page: no words, only a picture.
    if (blocks.every((b) => b.type === 'image' || (b.type === 'figure' && !b.caption))) continue;
    const heads = [];
    eachBlock(blocks, (b) => void (isHeading(b) && heads.push(b)));
    const ids = new Map();
    if (heads.length === headIds.length) headIds.forEach((id, i) => id && !ids.has(id) && ids.set(id, heads[i]));
    const slugs = new Map(headingAnchors(blocks).map(([anchor, b]) => [anchor, b]));
    chapters.push({ file: item.file, title: title || '', blocks, notices, ids, slugs, first: heads[0] });
  }
  if (!chapters.length) throw new Error('the book has no chapter with words in its spine');
  const [lang] = dc('language');
  const creators = dc('creator');
  const [date] = dc('date');
  const meta = { ...(lang ? { lang } : {}), ...(creators.length ? { author: creators.join(', ') } : {}), ...(date ? { date } : {}) };
  return { title: dc('title')[0] ?? '', meta, chapters, images, refs };
}

/** Each ./epub-ref-N in `docs` ([{ name, blocks, chapters }]) pointed at its place: an image under `folder`, a chapter's #anchor. Returns the images to write [{ name, data }]. */
function relink(book, docs, folder) {
  const home = new Map();
  docs.forEach((d, i) => d.chapters.forEach((c) => home.set(c.file, { doc: i, chapter: c })));
  const anchorOf = docs.map((d) => new Map(headingAnchors(d.blocks).map(([anchor, b]) => [b, anchor])));
  const written = new Map();
  const used = new Set();
  const imageName = (file) => {
    if (!written.has(file)) {
      const base = path.posix.basename(file).replace(/[^\w.-]+/g, '-');
      let name = base;
      for (let n = 2; used.has(name.toLowerCase()); n++) name = `${n}-${base}`;
      used.add(name.toLowerCase());
      written.set(file, name);
    }
    return `./${folder}/${written.get(file)}`;
  };
  docs.forEach((d, i) => {
    for (const a of addresses(d.blocks)) {
      const m = MARK.exec(a.href);
      if (!m) continue;
      const r = book.refs[Number(m[1])];
      const to = home.get(r.file);
      let href = r.raw;
      if (book.images.has(r.file)) href = imageName(r.file);
      else if (to) {
        const c = to.chapter;
        const block = (r.frag && (c.ids.get(r.frag) ?? c.slugs.get(r.frag) ?? c.slugs.get(slug(r.frag)))) || c.first;
        const anchor = block ? anchorOf[to.doc].get(block) : undefined;
        href = `${to.doc === i ? '' : `./${docs[to.doc].name}`}${anchor ? hash(anchor) : ''}` || '#';
      }
      for (const set of a.sets) set(href);
    }
  });
  return [...written].map(([file, name]) => ({ name: `${folder}/${name}`, data: book.images.get(file) }));
}

// A notice's /blocks/N path moved down by `by` blocks, for a chapter put after others.
const moved = (n, by) => ({ ...n, path: typeof n.path === 'string' ? n.path.replace(/^\/blocks\/(\d+)/, (_, i) => `/blocks/${Number(i) + by}`) : n.path });

/** `import book.epub -o doc.json`, or `--split -o folder`: write the doc(s) and the book's images beside them. */
export async function runEpub(file, output, opts, io, noticeLine) {
  if (output === undefined) throw new UsageError(`importing an EPUB needs -o naming the doc to write${opts.split ? ', or with --split a folder' : ''}`);
  if (opts.report || opts.check || opts.keepLinks) throw new UsageError(`${opts.report ? '--report' : opts.check ? '--check' : '--keep-links'} does not go with an EPUB`);
  if (opts.split && fs.existsSync(output) && !fs.statSync(output).isDirectory()) throw new UsageError('-o must name a folder with --split');
  const fail = (error, extra = {}) => {
    if (opts.json) io.stdout(jsonText({ ok: false, file: shown(file), ...extra, error }));
    else io.stderr(`${shown(extra.output ?? file)}: ${error.message}\n`);
    return 2;
  };
  let book;
  try {
    book = readEpub(fs.readFileSync(file));
  } catch (error) {
    return fail({ kind: 'read', message: error.code ? `cannot read: ${readWords(error)}` : error.message });
  }
  const stem = path.basename(opts.split ? file : output, path.extname(opts.split ? file : output));
  const width = Math.max(2, String(book.chapters.length).length);
  const docs = opts.split
    ? book.chapters.map((c, i) => {
        const title = c.title || outline(c.blocks)[0]?.text || `Chapter ${i + 1}`;
        return { name: `${String(i + 1).padStart(width, '0')}-${slug(title) || 'chapter'}.json`, title, blocks: c.blocks, chapters: [c], notices: c.notices };
      })
    : [{ name: path.basename(output), title: book.title || book.chapters[0].title, blocks: book.chapters.flatMap((c) => c.blocks), chapters: book.chapters, notices: book.chapters.flatMap((c, i) => c.notices.map((n) => moved(n, book.chapters.slice(0, i).reduce((s, x) => s + x.blocks.length, 0)))) }];
  const folder = opts.split ? output : path.dirname(output);
  const pictures = relink(book, docs, `${stem}-images`);
  const files = [];
  try {
    fs.mkdirSync(folder, { recursive: true });
    for (const d of docs) {
      const doc = { ...(d.title ? { title: d.title } : {}), ...(Object.keys(book.meta).length ? { meta: book.meta } : {}), blocks: d.blocks };
      const { doc: out, notices } = opts.ids ? withIds(doc, d.notices) : { doc, notices: d.notices };
      const at = opts.split ? path.join(folder, d.name) : output;
      fs.writeFileSync(at, jsonText(out));
      files.push({ output: shown(at), notices });
    }
    for (const p of pictures) {
      fs.mkdirSync(path.join(folder, path.dirname(p.name)), { recursive: true });
      fs.writeFileSync(path.join(folder, p.name), p.data);
    }
  } catch (error) {
    return fail({ kind: 'write', message: `cannot write: ${writeWords(error)}` }, { output: shown(output) });
  }
  if (opts.json) io.stdout(jsonText(opts.split ? { ok: true, file: shown(file), files } : { ok: true, file: shown(file), output: files[0].output, notices: files[0].notices }));
  else {
    if (opts.split) io.stdout(files.map((f) => `${shown(file)} -> ${f.output}\n`).join(''));
    for (const f of files) if (f.notices.length) io.stderr(f.notices.map((n) => noticeLine(shown(file), n)).join(''));
  }
  return 0;
}
