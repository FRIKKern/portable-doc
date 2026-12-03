// SPDX-License-Identifier: Apache-2.0
// `import bookmarks.html -o list.json`: saved links as one reading-list doc, its export told by its shape:
//   <!DOCTYPE NETSCAPE-Bookmark-file-1>   a browser's bookmarks: <H3> folders, nested <DL> as deeper headings
//   <h1>Unread</h1>, <h1>Read Archive</h1> Pocket's ril_export.html (Instapaper's HTML too): each <h1> a section
//   URL,Title,Selection,Folder,Timestamp  Instapaper's CSV: each Folder a section
// Each link is a list item: its saved title linked, its date (ADD_DATE, time_added, Timestamp) as ISO 8601
// and its tags as #tag nodes. Only http, https, ftp and mailto addresses are kept; the rest (javascript:,
// data:) are dropped and counted. The file is read once, nothing is fetched and no other file is opened.
// The one scan charges each step on the import's meter (import-work.js), its bytes times how many folders
// it sits in, so a huge or deeply nested export is cut where the work passes the budget, with its notice.

import fs from 'node:fs';
import path from 'node:path';
import { meterFor } from '@portable-doc/text';
import { slug } from './anchors.js';
import { isFolder } from './check.js';
import { unique } from './feed-import.js';
import { withIds } from './import-ids.js';
import { UsageError, jsonText, readWords, sameFile, writeWords } from './shared.js';
import { shown } from './words.js';

/** The largest export read, in bytes. */
export const MAX_LIST = 256 * 1024 * 1024;

const CSV_HEAD = /^﻿?"?URL"?,"?Title"?,"?Selection"?,"?Folder"?,"?Timestamp"?/i;
/** The export `head` (its first bytes) is, by its shape: 'bookmarks', 'pocket', 'instapaper-csv', or null. */
export function kindOf(head) {
  if (/<!DOCTYPE\s+NETSCAPE-Bookmark-file-1\s*>/i.test(head)) return 'bookmarks';
  if (/<h1>\s*(?:Unread|Read Archive)\s*<\/h1>/i.test(head)) return 'pocket';
  return CSV_HEAD.test(head) ? 'instapaper-csv' : null;
}

/** An .html, .htm or .csv file whose first 4 kB are one of those exports. */
export function isReadingList(file) {
  if (typeof file !== 'string' || !/\.(?:html?|csv)$/i.test(file)) return false;
  try {
    const fd = fs.openSync(file, 'r');
    try {
      const head = Buffer.alloc(4096);
      return kindOf(head.subarray(0, fs.readSync(fd, head, 0, head.length, 0)).toString('utf8')) !== null;
    } finally {
      fs.closeSync(fd);
    }
  } catch {
    return false;
  }
}

const ENTITY = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
const point = (n) => (Number.isInteger(n) && n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : '�');
const decode = (s) => s.replace(/&(?:#x([0-9a-f]+)|#(\d+)|(amp|lt|gt|quot|apos|nbsp));/gi, (m, hex, dec, name) => (hex ? point(parseInt(hex, 16)) : dec ? point(Number(dec)) : ENTITY[name.toLowerCase()]));
const squash = (s) => s.replace(/\s+/g, ' ').trim();
const ATTR = /([\w-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/g;
const SAFE = /^(?:https?:\/\/|ftp:\/\/|mailto:)/i;
// A saved time in seconds since 1970 as ISO 8601, else ''.
function iso(said) {
  const n = Number(said);
  if (!/^\d{1,12}$/.test(String(said ?? '').trim()) || !Number.isSafeInteger(n)) return '';
  return new Date(n * 1000).toISOString().replace('.000Z', 'Z');
}
// A saved tag as a #tag name: its spaces as -, what a tag cannot hold left out; '' when nothing is left.
function tagName(said) {
  const name = squash(said).replace(/ /g, '-').replace(/[^\p{L}\p{N}_\-/]/gu, '').replace(/^\/+|\/+$/g, '');
  return /^[\p{L}\p{N}_-]/u.test(name) && /[\p{L}_-]/u.test(name) ? name : '';
}
const tagsOf = (said) => [...new Set(String(said ?? '').replace(/^\s*\[|\]\s*$/g, '').split(',').map((t) => tagName(t.replace(/^\s*["']|["']\s*$/g, ''))).filter(Boolean))];

/**
 * The export's text as { title, sections, dropped, cut }: `sections` in document order, each { name, depth,
 * file, links: [{ title, href, date, tags }] }, the first the links outside any folder (depth 0); `cut` the
 * line (from 1) where the meter ran out, else 0. The one loop, every step charged on `meter`.
 */
export function parseList(s, kind, meter) {
  const root = { name: '', depth: 0, file: '', links: [] };
  const sections = [root];
  const folders = [];
  const out = { title: '', sections, dropped: 0, cut: 0 };
  const section = (name, parent) => {
    const made = { name: name || 'Untitled folder', depth: parent.depth + 1, file: [parent.file, slug(name)].filter(Boolean).join('-').slice(0, 80).replace(/-+$/, ''), links: [] };
    sections.push(made);
    return made;
  };
  const add = (into, href, title, date, tags) => {
    const address = decode(href ?? '').trim();
    if (!SAFE.test(address) || /[\x00-\x1f\x7f]/.test(address)) out.dropped++;
    else into.links.push({ title: squash(decode(title ?? '')) || address, href: address, date: iso(date), tags: tagsOf(decode(tags ?? '')) });
  };
  const stop = (i) => {
    out.cut = s.slice(0, i).split('\n').length;
  };
  if (kind === 'instapaper-csv') {
    // RFC 4180 fields, a record ending at a line break outside quotes; the first record names the columns.
    const FIELD = /(?:"((?:[^"]|"")*)"|([^,\r\n]*))(,|\r\n|\n|\r|$)/y;
    const byFolder = new Map();
    let cols = null;
    let fields = [];
    FIELD.lastIndex = s.charCodeAt(0) === 0xfeff ? 1 : 0;
    while (FIELD.lastIndex < s.length) {
      const at = FIELD.lastIndex;
      const m = FIELD.exec(s);
      if (!meter.spend(m[0].length + 2)) {
        stop(at);
        return out;
      }
      fields.push(m[1] === undefined ? m[2] : m[1].replace(/""/g, '"'));
      if (m[3] === ',') continue;
      if (!cols) cols = new Map(fields.map((f, i) => [f.trim().toLowerCase(), i]));
      else if (fields.some((f) => f !== '')) {
        const f = (name) => fields[cols.get(name)] ?? '';
        const folder = squash(f('folder')) || 'Unread';
        if (!byFolder.has(folder)) byFolder.set(folder, section(folder, root));
        add(byFolder.get(folder), f('url'), f('title'), f('timestamp'), f('tags'));
      }
      fields = [];
    }
    out.title = 'Instapaper';
    return out;
  }
  // An HTML export: tags and the text between them, each step charged before it is read.
  let current = root;
  let pending = null; // a bookmarks <H3> folder name, waiting for its <DL>
  let into = null; // the element whose words are being read: { name, attrs, text }
  for (let i = 0; i < s.length; ) {
    const lt = s.indexOf('<', i);
    const gt = lt === -1 ? -1 : s.indexOf('>', lt);
    const end = gt === -1 ? s.length : gt + 1;
    if (!meter.spend((folders.length + 1) * (end - i + 2))) {
      stop(i);
      return out;
    }
    if (into) into.text += s.slice(i, lt === -1 ? s.length : lt);
    i = end;
    if (gt === -1) break;
    const tag = s.slice(lt, end);
    const m = /^<(\/?)([a-z][\w-]*)/i.exec(tag);
    if (!m) continue;
    const name = m[2].toLowerCase();
    if (!m[1]) {
      if (name === 'dl') {
        if (pending !== null) current = section(pending, current);
        folders.push(current);
        pending = null;
      } else if (/^(?:a|title|h[1-6])$/.test(name)) into = { name, attrs: new Map([...tag.matchAll(ATTR)].map((a) => [a[1].toLowerCase(), a[2] ?? a[3] ?? a[4]])), text: '' };
      continue;
    }
    if (name === 'dl') {
      folders.pop();
      current = folders.at(-1) ?? root;
    }
    if (!into || into.name !== name) continue;
    const words = squash(decode(into.text));
    const a = into.attrs;
    if (name === 'a') add(current, a.get('href'), into.text, a.get('add_date') ?? a.get('time_added'), a.get('tags'));
    else if (name === 'title') out.title ||= words;
    else if (kind === 'bookmarks' && name === 'h3') pending = words;
    else if (kind === 'bookmarks') out.title ||= words;
    else if (name === 'h1') current = section(words, root);
    into = null;
  }
  return out;
}

const text = (value, marks) => ({ type: 'text', value, ...(marks ? { marks } : {}) });
const items = (links) => links.map((l) => [text(l.title, [{ type: 'link', href: l.href }]), ...(l.date ? [text(` · ${l.date}`)] : []), ...l.tags.flatMap((t) => [text(' '), { type: 'tag', name: t }])]);
const listOf = (links) => (links.length ? [{ type: 'list', ordered: false, items: items(links) }] : []);

/**
 * An export's text as { doc, docs, notices }: `doc` one reading list, a heading per folder (level 2 for a
 * top folder, deeper ones deeper, 6 at most) over the list of its links; `docs` one { name, doc } per folder
 * with links, for --split. `kind` as kindOf gives; `limits` are readMarkdown's. Fetches nothing.
 */
export function readReadingList(s, kind, { name = 'reading-list', limits } = {}) {
  const meter = meterFor(limits);
  const got = parseList(typeof s === 'string' ? s : '', kind, meter);
  const title = got.title || name;
  const notices = [];
  if (got.dropped) notices.push({ code: 'reading_list_links_dropped', path: 'blocks', count: got.dropped, fix: 'only http, https, ftp and mailto addresses are kept; javascript:, data: and others are left out' });
  if (got.cut) notices.push({ code: meter.limits.notice, rule: 'budget', path: 'blocks', line: got.cut, lines: Math.max(1, s.split('\n').length - got.cut + 1) });
  const blocks = got.sections.flatMap((x) => [...(x.depth ? [{ type: 'heading', level: Math.min(6, x.depth + 1), content: [text(x.name)] }] : []), ...listOf(x.links)]);
  const taken = new Set();
  const next = new Map();
  const docs = got.sections.filter((x) => x.links.length).map((x) => ({ name: unique(x.file || slug(title) || 'reading-list', taken, next), doc: { title: x.depth ? x.name : title, blocks: listOf(x.links) } }));
  return { doc: { title, blocks }, docs, notices };
}

/** `import <export> [-o file]`, or `--split -o folder`: 0, or 2 when the export cannot be read or a doc written. */
export function runReadingList(file, output, opts, io) {
  if (opts.check || opts.report) throw new UsageError(`${opts.check ? '--check' : '--report'} does not read a reading-list export`);
  if (opts.split && output === undefined) throw new UsageError('--split writes one doc per folder, so it needs -o naming a folder');
  if (opts.split && fs.existsSync(output) && !isFolder(output)) throw new UsageError('-o must name a folder with --split');
  if (!opts.split && output !== undefined && sameFile(file, output)) throw new UsageError('-o would overwrite the input file');
  const fail = (error, at) => {
    if (opts.json) io.stdout(jsonText({ ok: false, file: shown(file), ...(at ? { output: shown(at) } : {}), error }));
    else io.stderr(`${shown(at ?? file)}: ${error.message}\n`);
    return 2;
  };
  let s;
  try {
    if (fs.statSync(file).size > MAX_LIST) return fail({ kind: 'read', message: `the export is over ${MAX_LIST} bytes; split it` });
    s = fs.readFileSync(file, 'utf8');
  } catch (error) {
    return fail({ kind: 'read', message: readWords(error) });
  }
  const got = readReadingList(s, kindOf(s.slice(0, 4096)), { name: path.basename(file, path.extname(file)) });
  const wrote = [];
  const save = (target, doc, notices) => {
    if (opts.ids) withIds(doc, notices);
    if (target === undefined) return;
    try {
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, jsonText(doc));
    } catch (error) {
      return { kind: 'write', message: `cannot write: ${writeWords(error)}` };
    }
    wrote.push({ output: shown(target), notices });
  };
  const parts = opts.split ? got.docs.map((d) => ({ target: path.join(output, `${d.name}.json`), doc: d.doc, notices: [] })) : [{ target: output, doc: got.doc, notices: got.notices }];
  for (const p of parts) {
    const error = save(p.target, p.doc, p.notices);
    if (error) return fail(error, p.target);
  }
  const lines = got.notices.map((n) => `${shown(file)}${n.line ? `:${n.line}` : ''}: ${n.code} at ${n.path}${n.count ? ` (${n.count})` : ''}${n.fix ? `: ${n.fix}` : ''}\n`);
  if (opts.json) io.stdout(jsonText(opts.split ? { ok: true, file: shown(file), files: wrote, notices: got.notices } : { ok: true, file: shown(file), ...(output === undefined ? { doc: got.doc } : { output: shown(output) }), notices: got.notices }));
  else {
    if (output === undefined) io.stdout(jsonText(got.doc));
    else io.stdout(wrote.map((w) => `${shown(file)} -> ${w.output}\n`).join(''));
    if (lines.length) io.stderr(lines.join(''));
  }
  return 0;
}
