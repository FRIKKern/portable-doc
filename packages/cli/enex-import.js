// SPDX-License-Identifier: Apache-2.0
// `import notebook.enex -o folder`: an Evernote export, one doc per note. The file is read a chunk at a
// time and each <note> parsed alone (xml-read.js), so a large export never loads whole; its ENML is read
// by readHtml, en-todo as checklists, en-media as images or links to the attachments written beside it.

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { StringDecoder } from 'node:string_decoder';
import { importMeta, readHtml } from '@portable-doc/text';
import { slug } from './anchors.js';
import { isFolder } from './check.js';
import { writeDataImages } from './data-images.js';
import { withIds } from './import-ids.js';
import { addresses } from './link-list.js';
import { UsageError, jsonText, readWords, writeWords } from './shared.js';
import { shown } from './words.js';
import { parseXml } from './xml-read.js';

export const isEnex = (file) => typeof file === 'string' && /\.enex$/i.test(file);

/** The largest attachment written, in bytes; a larger one is left out with a notice. */
export const MAX_RESOURCE = 25 * 1024 * 1024;
/** The longest note read, in characters (its attachments' base64 included); a longer one is skipped with a notice. */
export const MAX_NOTE = 128 * 1024 * 1024;

const ENTITY = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const point = (n) => (Number.isInteger(n) && n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : '�');
const decode = (s) => s.replace(/&(?:#x([0-9a-f]+)|#(\d+)|([a-z]+));/gi, (m, hex, dec, name) => (hex ? point(parseInt(hex, 16)) : dec ? point(Number(dec)) : ENTITY[name] ?? m));
const attr = (s) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const child = (node, name) => node?.children.find((c) => c.name === name);
const said = (node) => (node ? decode(node.text).trim() : '');
// Evernote's 20240115T093000Z as ISO 8601, 2024-01-15T09:30:00Z.
const iso = (s) => s.replace(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/, '$1-$2-$3T$4:$5:$6Z');
// A file name with no folder and nothing a path or an address would read as more than a name.
const safeName = (name) => path.posix.basename(name.replace(/\\/g, '/')).replace(/[^\p{L}\p{N}._-]+/gu, '-').replace(/^[.-]+/, '');

/** `base`, else `base-2`, `base-3`… the first `taken` lacks, added to it. */
function unique(base, taken, ext = '') {
  let name = `${base}${ext}`;
  for (let n = 2; taken.has(name.toLowerCase()); n++) name = `${base}-${n}${ext}`;
  taken.add(name.toLowerCase());
  return name;
}

/**
 * Each <note>…</note> of the .enex `file` as { text }, read `chunk` bytes at a time so only one note is held;
 * a note longer than `max` characters as { tooLarge: true }, skipped to its end.
 */
export function* enexNotes(file, { max = MAX_NOTE, chunk = 1 << 20 } = {}) {
  const fd = fs.openSync(file, 'r');
  const decoder = new StringDecoder('utf8');
  const bytes = Buffer.alloc(chunk);
  let text = '';
  let from = 0;
  let skipping = false;
  try {
    for (;;) {
      const n = fs.readSync(fd, bytes, 0, chunk, null);
      text += n ? decoder.write(bytes.subarray(0, n)) : decoder.end();
      for (;;) {
        if (skipping) {
          const end = text.indexOf('</note>', from);
          if (end < 0) {
            text = text.slice(-7);
            break;
          }
          text = text.slice(end + 7);
          skipping = false;
          from = 0;
          yield { tooLarge: true };
          continue;
        }
        const start = text.search(/<note[\s>]/);
        if (start < 0) {
          text = text.slice(-6);
          break;
        }
        const end = text.indexOf('</note>', Math.max(start, from));
        if (end < 0) {
          text = text.slice(start);
          from = Math.max(0, text.length - 7);
          if (text.length > max) {
            skipping = true;
            text = text.slice(-7);
            from = 0;
          }
          break;
        }
        yield { text: text.slice(start, end + 7) };
        text = text.slice(end + 7);
        from = 0;
      }
      if (!n) break;
    }
  } finally {
    fs.closeSync(fd);
  }
}

/** A <note>'s ENML as HTML readHtml reads: en-todo as checkboxes, en-media as `media` names them, en-crypt counted and left out, evernote: links as #enex-note-N into `links`. */
function enmlHtml(enml, media, links) {
  let crypts = 0;
  let missing = 0;
  const box = (attrs) => `<input type="checkbox"${/checked\s*=\s*["']true["']/i.test(attrs) ? ' checked' : ''}>`;
  const html = enml
    .replace(/<\?xml[^>]*\?>|<!DOCTYPE[^>]*>/gi, '')
    .replace(/<en-crypt\b[^>]*\/>|<en-crypt\b[^>]*>[\s\S]*?<\/en-crypt>/gi, () => (crypts++, ''))
    // A line that opens with a box is a checklist item; neighbouring ones join into one list.
    .replace(/<(div|p)\b[^>]*>\s*<en-todo\b([^>]*?)\/?>(?:<\/en-todo>)?([\s\S]*?)<\/\1>/gi, (_, tag, attrs, rest) => `<ul data-enex-todo><li>${box(attrs)}${rest}</li></ul><!--enex-todo-->`)
    .replace(/<\/ul><!--enex-todo-->\s*<ul data-enex-todo>/g, '')
    .replace(/<!--enex-todo-->/g, '')
    .replace(/<en-todo\b([^>]*?)\/?>(?:<\/en-todo>)?/gi, (_, attrs) => box(attrs))
    // Evernote's newer checklists: <ul style="--en-todo:true"><li style="--en-checked:true">.
    .replace(/<li\b[^>]*--en-checked:\s*(true|false)[^>]*>/gi, (m, checked) => `${m}<input type="checkbox"${checked === 'true' ? ' checked' : ''}>`)
    .replace(/<en-media\b([^>]*?)\/?>(?:\s*<\/en-media>)?/gi, (_, attrs) => {
      const r = media.get(/hash\s*=\s*["']([0-9a-f]+)["']/i.exec(attrs)?.[1]?.toLowerCase());
      if (!r) return (missing++, '');
      if (r.tooLarge) return attr(r.name);
      return r.image ? `<img src="${attr(r.src)}" alt="${attr(r.name)}">` : `<a href="${attr(r.src)}">${attr(r.name)}</a>`;
    })
    .replace(/(<a\b[^>]*?\shref\s*=\s*)(["'])(evernote:[^"']*)\2/gi, (_, before, q, href) => `${before}${q}#enex-note-${links.push(decode(href)) - 1}${q}`)
    .replace(/<(\/?)en-note\b/gi, '<$1div');
  return { html, crypts, missing };
}

/**
 * One parsed <note> as { name, doc, notices, links, files }: its doc named `name`.json (a slug of its title,
 * clash-safe in `taken`), its attachments as files [{ name, data }] under <name>-files/.
 */
function readNote(note, taken, maxResource) {
  const title = said(child(note, 'title'));
  const name = unique(slug(title) || 'note', taken);
  const notices = [];
  const files = [];
  const media = new Map();
  const used = new Set();
  for (const r of note.children.filter((c) => c.name === 'resource')) {
    const data = Buffer.from(child(r, 'data')?.text.replace(/\s+/g, '') ?? '', 'base64');
    const mime = said(child(r, 'mime')).toLowerCase();
    const hash = crypto.createHash('md5').update(data).digest('hex');
    const ext = /^[\w.+-]+\/([a-z0-9]+)/.exec(mime)?.[1].replace(/^jpeg$/, 'jpg');
    const given = safeName(said(child(child(r, 'resource-attributes'), 'file-name')));
    const file = given ? unique(path.posix.basename(given, path.posix.extname(given)), used, path.posix.extname(given)) : unique(hash, used, ext ? `.${ext}` : '');
    const tooLarge = data.length > maxResource;
    if (tooLarge) notices.push({ code: 'enex_resource_too_large', path: '/blocks', file, bytes: data.length, fix: `attachments over ${maxResource} bytes are left out; save it from Evernote by hand` });
    else files.push({ name: `${name}-files/${file}`, data });
    media.set(hash, { name: file, src: `./${name}-files/${file}`, image: /^image\/(?:png|jpeg|gif|webp)$/.test(mime), tooLarge });
  }
  const content = child(note, 'content')?.text ?? '';
  const links = [];
  const { html, crypts, missing } = enmlHtml(content.includes('<') ? content : decode(content), media, links);
  const read = readHtml(html, { wholePage: true });
  for (const n of read.notices) notices.push(n);
  if (crypts) notices.push({ code: 'enex_encrypted_left_out', path: '/blocks', count: crypts, fix: 'decrypt the text in Evernote before exporting to keep it' });
  if (missing) notices.push({ code: 'enex_media_missing', path: '/blocks', count: missing, fix: 'the export holds no attachment with that hash; export the note again' });
  const attributes = child(note, 'note-attributes');
  const tags = note.children.filter((c) => c.name === 'tag').map(said).filter(Boolean);
  const meta = Object.fromEntries([
    ['author', said(child(attributes, 'author')) || undefined],
    ['tags', tags.length ? tags : undefined],
    ['date', iso(said(child(note, 'created'))) || undefined],
    ['updated', iso(said(child(note, 'updated'))) || undefined],
    ['source', said(child(attributes, 'source-url')) || undefined],
  ].filter(([, v]) => v !== undefined));
  const doc = importMeta({ ...(title ? { title } : {}), ...(Object.keys(meta).length ? { meta } : {}), blocks: read.blocks });
  return { name, title, doc, notices, links, files };
}

/**
 * Import the .enex `file` into `folder`: each note's attachments written as it is read, then each doc,
 * a link to another note of the export (matched by its text, the note's title, as Evernote writes it)
 * renamed to ./<its doc>.json. { docs: [{ output, notices }], notices } or { error: { kind, message }, output? }.
 */
export function importEnex(file, folder, { ids = false, maxResource = MAX_RESOURCE, maxNote = MAX_NOTE, chunk } = {}) {
  const taken = new Set();
  const notes = [];
  const notices = [];
  try {
    let n = 0;
    for (const got of enexNotes(file, { max: maxNote, chunk })) {
      n++;
      if (got.tooLarge) {
        notices.push({ code: 'enex_note_too_large', path: `note ${n}`, fix: `notes over ${maxNote} characters are skipped; export it alone, without its largest attachments` });
        continue;
      }
      let xml;
      try {
        xml = parseXml(got.text);
      } catch (error) {
        notices.push({ code: 'enex_note_unreadable', path: `note ${n}`, fix: error.message });
        continue;
      }
      const note = readNote(xml, taken, maxResource);
      const error = writeDataImages(note.files, folder);
      if (error) return { error, output: shown(folder) };
      note.files = undefined;
      notes.push(note);
    }
    if (!n) return { error: { kind: 'read', message: 'no <note> in the file: is it an Evernote export (.enex)?' } };
  } catch (error) {
    return { error: { kind: 'read', message: readWords(error) } };
  }
  const byTitle = new Map();
  for (const note of notes) if (note.title && !byTitle.has(note.title)) byTitle.set(note.title, note.name);
  const docs = [];
  try {
    fs.mkdirSync(folder, { recursive: true });
  } catch (error) {
    return { error: { kind: 'write', message: `cannot write: ${writeWords(error)}` }, output: shown(folder) };
  }
  for (const note of notes) {
    for (const a of addresses(note.doc.blocks)) {
      const at = /^#enex-note-(\d+)$/.exec(a.href);
      if (!at) continue;
      const target = byTitle.get(a.text.trim());
      for (const set of a.sets) set(target ? `./${target}.json` : note.links[Number(at[1])]);
      if (!target) note.notices.push({ code: 'enex_note_link_kept', path: a.path, href: note.links[Number(at[1])], fix: 'the note it opens is not in this export (matched by its title); link it by hand' });
    }
    if (ids) withIds(note.doc, note.notices);
    const target = path.join(folder, `${note.name}.json`);
    try {
      fs.writeFileSync(target, jsonText(note.doc));
    } catch (error) {
      return { error: { kind: 'write', message: `cannot write: ${writeWords(error)}` }, output: shown(target) };
    }
    docs.push({ output: shown(target), notices: note.notices.map((x) => ({ ...x, note: `${note.name}.json` })) });
  }
  return { docs, notices };
}

/** `import notebook.enex -o folder`: one doc per note; 0, or 2 when the export cannot be read or a file written. */
export function runEnex(file, output, opts, io) {
  if (output === undefined) throw new UsageError('importing an Evernote export needs -o naming a folder');
  if (opts.check || opts.report) throw new UsageError(`${opts.check ? '--check' : '--report'} does not read an Evernote export`);
  if (fs.existsSync(output) && !isFolder(output)) throw new UsageError('-o must name a folder when importing an Evernote export');
  const got = importEnex(file, output, { ids: opts.ids });
  if (got.error) {
    if (opts.json) io.stdout(jsonText({ ok: false, file: shown(file), ...(got.output ? { output: got.output } : {}), error: got.error }));
    else io.stderr(`${got.output ?? shown(file)}: ${got.error.message}\n`);
    return 2;
  }
  if (opts.json) io.stdout(jsonText({ ok: true, file: shown(file), files: got.docs, notices: got.notices }));
  else {
    io.stdout(got.docs.map((d) => `${shown(file)} -> ${d.output}\n`).join(''));
    const all = [...got.notices, ...got.docs.flatMap((d) => d.notices)];
    const lines = all.map((n) => `${shown(file)}${n.note ? `:${n.note}` : ''}${n.line ? `:${n.line}` : ''}: ${n.code} at ${n.path}${n.fix ? `: ${n.fix}` : ''}\n`);
    if (lines.length) io.stderr(lines.join(''));
  }
  return 0;
}
