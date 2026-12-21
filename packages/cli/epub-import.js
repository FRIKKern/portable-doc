// SPDX-License-Identifier: Apache-2.0
// `import book.epub`: an EPUB's chapters in spine order as one doc, or one doc per chapter with --split.
// The zip is read by zip.js (its inflate caps hold), the package found through META-INF/container.xml,
// each XHTML chapter read by readHtml; the book's images are written beside the doc, links between chapters relinked.

import fs from 'node:fs';
import path from 'node:path';
import { importMeta, readHtml } from '@portable-doc/text';
import { slug } from './anchors.js';
import { fragment } from './commands/links.js';
import { writeDataImages } from './data-images.js';
import { withIds } from './import-ids.js';
import { addresses } from './link-list.js';
import { hash, headingAnchors } from './merge-links.js';
import { UsageError, jsonText, readWords, sameFile, writeWords } from './shared.js';
import { shown } from './words.js';
import { unzip } from './zip.js';

export const isEpub = (file) => typeof file === 'string' && /\.epub$/i.test(file);

const NAMED = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const point = (n) => (Number.isInteger(n) && n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : '�');
const unescape = (s) => s.replace(/&(?:#x([0-9a-f]+)|#(\d+)|([a-z]+));/gi, (m, hex, dec, name) => (hex ? point(parseInt(hex, 16)) : dec ? point(Number(dec)) : NAMED[name] ?? m));
// A name starts only where a run of name characters does, and a tag stops at the next < or >: a long name with no = after
// it, or many openers with no >, is read in one pass, where a match tried again from each character of it took a square.
const attrs = (tag) => Object.fromEntries([...tag.matchAll(/(?<![\w:.-])([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)].map((m) => [m[1], unescape(m[2] ?? m[3])]));
// Each <name ...> tag's attributes, with or without a namespace prefix (opf:item).
const tags = (xml, name) => [...xml.matchAll(new RegExp(`<(?:[\\w-]+:)?${name}\\b([^<>]*)>`, 'g'))].map((m) => attrs(m[1]));
// `s` with each < and what follows it up to the next > dropped, as /<[^>]*>/g drops them (a comment <!-- <x --> whole),
// in one pass: once a < has no > after it, no later one does, and the rest is kept as it is.
function untag(s) {
  let out = '';
  let at = 0;
  for (let lt = s.indexOf('<'); lt >= 0; lt = s.indexOf('<', at)) {
    const gt = s.indexOf('>', lt);
    if (gt < 0) break;
    out += s.slice(at, lt);
    at = gt + 1;
  }
  return out + s.slice(at);
}
// The first <dc:name>'s words, tags inside dropped; undefined when blank. Its closer is looked for once, after the
// first opener: when that opener has none after it, no later one does.
function dc(xml, name) {
  const open = new RegExp(`<dc:${name}\\b[^<>]*>`).exec(xml);
  const from = open ? open.index + open[0].length : -1;
  const close = open ? xml.indexOf(`</dc:${name}>`, from) : -1;
  return (close >= 0 && unescape(untag(xml.slice(from, close))).replace(/\s+/g, ' ').trim()) || undefined;
}
const undo = (href) => {
  try {
    return decodeURIComponent(href);
  } catch {
    return href;
  }
};
// The zip path `href` names from the entry `from`, its ?query and #fragment dropped.
const inZip = (from, href) => path.posix.normalize(path.posix.join(path.posix.dirname(from), undo(href.replace(/[?#][\s\S]*$/, '')))).replace(/^\.\//, '');
// A bare relative src or href (images/a.png, chapter-2.xhtml#x) given ./ so readHtml keeps it as a relative address.
const dotted = (html) => html.replace(/(\s(?:src|href)\s*=\s*)(["'])(?![a-z][a-z0-9+.-]*:|[#/?]|\.\.?\/)/gi, '$1$2./');
const isPicture = (b) => b.type === 'image' || b.type === 'figure';

/**
 * EPUB `bytes` as { title, meta, chapters: [{ file, title, blocks, notices }], files, images } or { error }:
 * the spine's XHTML items in order, the nav document and a cover-only page skipped; meta the book's
 * dc:language, dc:creator and dc:date as lang, author and date; images the zip paths of the manifest's images.
 */
export function readEpub(bytes) {
  let entries;
  try {
    entries = unzip(bytes);
  } catch (error) {
    return { error: error.message };
  }
  const files = new Map(entries.map((e) => [e.name, e.data]));
  if (files.has('META-INF/encryption.xml')) return { error: 'the book is DRM-protected (it has META-INF/encryption.xml); only books without DRM import' };
  const container = files.get('META-INF/container.xml')?.toString('utf8') ?? '';
  const opfPath = tags(container, 'rootfile').find((r) => r['full-path'])?.['full-path'];
  const opf = opfPath === undefined ? undefined : files.get(opfPath)?.toString('utf8');
  if (opf === undefined) return { error: 'no package: META-INF/container.xml names no .opf in the book' };
  const items = new Map(tags(opf, 'item').filter((i) => i.id && i.href).map((i) => [i.id, { ...i, file: inZip(opfPath, i.href) }]));
  const images = new Set([...items.values()].filter((i) => /^image\//.test(i['media-type'] ?? '')).map((i) => i.file));
  const meta = Object.fromEntries([['lang', 'language'], ['author', 'creator'], ['date', 'date']].map(([key, name]) => [key, dc(opf, name)]).filter(([, v]) => v !== undefined));
  const chapters = [];
  for (const ref of tags(opf, 'itemref')) {
    const item = items.get(ref.idref);
    if (!item || !/html/.test(item['media-type'] ?? '') || /\bnav\b/.test(item.properties ?? '')) continue;
    const text = files.get(item.file)?.toString('utf8');
    if (text === undefined) continue;
    const { blocks, notices, title } = readHtml(dotted(text), { wholePage: true });
    const cover = blocks.every(isPicture) && (!chapters.length || /cover/i.test(`${ref.idref} ${item.href} ${item.properties ?? ''}`));
    if (!blocks.length || cover) continue;
    chapters.push({ file: item.file, title, blocks, notices: notices.map((n) => ({ ...n, chapter: item.file })) });
  }
  if (!chapters.length) return { error: 'its spine names no chapter to read' };
  return { title: dc(opf, 'title'), meta, chapters, files, images };
}

/**
 * The book as docs to write, [{ name, doc, notices, pictures }]: one doc named `stem`.json, or with `split`
 * one per chapter, NN-<slug of its title>.json as split names parts. A link to another chapter becomes
 * #anchor within one doc (renamed as the joined headings name it) or ./NN-<slug>.json#anchor; an image of
 * the book becomes ./<doc name>-images/<file>, its bytes in pictures [{ name, data }].
 */
export function bookDocs(book, { stem, split = false }) {
  const { chapters } = book;
  const width = Math.max(2, String(chapters.length).length);
  const names = chapters.map((c, j) => `${String(j + 1).padStart(width, '0')}-${slug(c.title ?? '') || 'chapter'}`);
  const own = chapters.map((c) => headingAnchors(c.blocks));
  const joined = new Map(headingAnchors(chapters.flatMap((c) => c.blocks)).map(([anchor, b]) => [b, anchor]));
  // Where a link from chapter i to chapter j, #name (or none), now points.
  const place = (i, j, name) => {
    if (split) return name ? `${i === j ? '' : `./${names[j]}.json`}${hash(name)}` : `./${names[j]}.json`;
    const block = name ? own[j].find(([anchor]) => anchor === name)?.[1] : own[j][0]?.[1];
    const anchor = block ? joined.get(block) : name;
    return anchor ? hash(anchor) : null;
  };
  const index = new Map(chapters.map((c, j) => [c.file, j]));
  const pictures = new Map();
  const picture = (base, file) => {
    const taken = pictures.get(base) ?? pictures.set(base, new Map()).get(base);
    if (!taken.has(file)) {
      const used = new Set([...taken.values()].map((p) => p.name));
      const ext = path.posix.extname(file);
      let name = `${base}-images/${path.posix.basename(file)}`;
      for (let n = 2; used.has(name); n++) name = `${base}-images/${path.posix.basename(file, ext)}-${n}${ext}`;
      taken.set(file, { name, data: book.files.get(file) });
    }
    return `./${taken.get(file).name}`;
  };
  chapters.forEach((c, i) => {
    for (const a of addresses(c.blocks)) {
      if (/^(?:[a-z][a-z0-9+.-]*:|\/)/i.test(a.href)) continue;
      const file = a.href.startsWith('#') ? c.file : inZip(c.file, a.href);
      const j = index.get(file);
      const to = j !== undefined ? place(i, j, fragment(a.href)) : book.images.has(file) && book.files.has(file) ? picture(split ? names[i] : stem, file) : null;
      if (to !== null && to !== a.href) for (const set of a.sets) set(to);
    }
  });
  const meta = Object.keys(book.meta).length ? { meta: book.meta } : {};
  const doc = (title, blocks) => importMeta({ ...(title ? { title } : {}), ...meta, blocks });
  const files = (base) => [...(pictures.get(base)?.values() ?? [])];
  if (split) return chapters.map((c, i) => ({ name: `${names[i]}.json`, doc: doc(c.title, c.blocks), notices: c.notices, pictures: files(names[i]) }));
  return [{ name: `${stem}.json`, doc: doc(book.title, chapters.flatMap((c) => c.blocks)), notices: chapters.flatMap((c) => c.notices), pictures: files(stem) }];
}

/** `import book.epub -o doc.json`, or `--split -o folder`: write the docs and their images; 0, or 2 when the book cannot be read or a file written. */
export function runEpub(file, output, opts, io) {
  if (output === undefined) throw new UsageError(`importing an EPUB needs -o naming the ${opts.split ? 'folder' : 'doc'} to write`);
  if (opts.check || opts.report) throw new UsageError(`${opts.check ? '--check' : '--report'} does not read an EPUB`);
  if (!opts.split && sameFile(file, output)) throw new UsageError('-o would overwrite the input file');
  const fail = (said, error, extra = {}) => {
    if (opts.json) io.stdout(jsonText({ ok: false, file: shown(file), ...extra, error }));
    else io.stderr(`${said}: ${error.message}\n`);
    return 2;
  };
  let book;
  try {
    book = readEpub(fs.readFileSync(file));
  } catch (error) {
    return fail(shown(file), { kind: 'read', message: readWords(error) });
  }
  if (book.error) return fail(shown(file), { kind: 'read', message: book.error });
  const folder = opts.split ? output : path.dirname(output);
  const docs = bookDocs(book, { stem: path.basename(output, path.extname(output)), split: opts.split });
  const written = [];
  for (const d of docs) {
    const target = opts.split ? path.join(folder, d.name) : output;
    if (opts.ids) withIds(d.doc, d.notices);
    try {
      fs.mkdirSync(folder, { recursive: true });
      fs.writeFileSync(target, jsonText(d.doc));
    } catch (error) {
      return fail(shown(target), { kind: 'write', message: `cannot write: ${writeWords(error)}` }, { output: shown(target) });
    }
    const error = writeDataImages(d.pictures, folder);
    if (error) return fail(shown(target), error, { output: shown(target) });
    written.push({ output: shown(target), notices: d.notices });
  }
  io.onNotices?.(written.flatMap((w) => w.notices));
  if (opts.json) io.stdout(jsonText(opts.split ? { ok: true, file: shown(file), files: written } : { ok: true, file: shown(file), ...written[0] }));
  else {
    if (opts.split) io.stdout(written.map((w) => `${shown(file)} -> ${w.output}\n`).join(''));
    const lines = written.flatMap((w) => w.notices.map((n) => `${shown(file)}${n.chapter ? `:${n.chapter}` : ''}${n.line ? `:${n.line}` : ''}: ${n.code} at ${n.path}${n.fix ? `: ${n.fix}` : ''}\n`));
    if (lines.length) io.stderr(lines.join(''));
  }
  return 0;
}
