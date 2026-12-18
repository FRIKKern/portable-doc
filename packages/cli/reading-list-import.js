// SPDX-License-Identifier: Apache-2.0
// `import <export> [-o doc | --split -o folder]`: saved links as one reading-list doc. A browser's bookmarks
// file (<!DOCTYPE NETSCAPE-Bookmark-file-1>: each <H3> folder a heading, one level deeper per <DL>), Pocket's
// ril_export.html and Instapaper's HTML (each <h1> a section), Instapaper's or Pocket's CSV (a section per
// Folder, or status). Each link a list item: its saved title, its date (ADD_DATE, time_added, Timestamp) as
// ISO 8601, its tags as #tag nodes; only http, https, ftp and mailto links are kept, the rest counted. Every
// step of the scan (a tag, an attribute, a CSV field) draws on the import's one meter (import-work.js), so a
// huge or deep export is cut at the budget. Nothing is fetched; no file but the export is read.

import fs from 'node:fs';
import path from 'node:path';
import { importMeta, meterFor } from '@portable-doc/text';
import { slug } from './anchors.js';
import { isFolder } from './check.js';
import { MAX_ENTRIES, unique } from './feed-import.js';
import { withIds } from './import-ids.js';
import { UsageError, jsonText, readWords, sameFile, writeWords } from './shared.js';
import { shown } from './words.js';

/** The largest export read, in bytes. */
export const MAX_READING_LIST = 256 * 1024 * 1024;
const STEP = 8;
const SAFE = /^(?:https?|ftp|mailto):/i;
const BOOKMARKS = /<!DOCTYPE\s+NETSCAPE-Bookmark-file/i;
const SAVED = /<title>\s*(?:Pocket Export|Instapaper: Export)\s*<\/title>|<h1>\s*(?:Unread|Read Archive)\s*<\/h1>/i;
const CSV_HEAD = /^\uFEFF?(?:URL,Title,Selection,Folder,Timestamp|title,url,time_added)\b/i;
// A tag with its attributes; [^<>] keeps each try to the next '<', so a tag never left open costs one pass. A
// name always runs to its last letter or digit (a shorter one leaves [^<>]* the same stop), so (?![a-z0-9])
// stops a long name left open from being tried again at each shorter length.
const TAG = /<(\/?)([a-z][a-z0-9]*)(?![a-z0-9])([^<>]*)>/gi;
const ATTR = /(?:^|\s)([a-z_:][-a-z0-9_:.]*)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/gi;
// A tag that ends an open link, heading or title whose close tag is missing.
const BREAKS = new Set(['a', 'dl', 'dt', 'dd', 'ul', 'ol', 'li', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'title', 'head', 'body']);
const STATUS = { unread: 'Unread', archive: 'Read Archive' };
const NAMED = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
const TAG_NAME = /^[\p{L}\p{N}_-][\p{L}\p{N}_\-/]*$/u;

const decode = (s) =>
  s.replace(/&(?:#(\d{1,7})|#x([0-9a-f]{1,6})|([a-z]{2,6}));/gi, (m, d, h, n) => {
    if (n) return NAMED[n.toLowerCase()] ?? m;
    const c = d ? Number(d) : parseInt(h, 16);
    return c > 0 && c <= 0x10ffff && (c < 0xd800 || c > 0xdfff) ? String.fromCodePoint(c) : '\uFFFD';
  });
const words = (s) => decode(s).replace(/\s+/g, ' ').trim();
/** A Unix time in seconds (milliseconds or microseconds by its size) as ISO 8601, else undefined. */
export const isoOf = (v) => {
  const n = /^\s*\d{1,17}\s*$/.test(String(v ?? '')) ? Number(v) : NaN;
  const ms = n > 1e14 ? n / 1000 : n > 1e11 ? n : n * 1000;
  return ms > 0 && ms <= 8.64e15 ? new Date(Math.floor(ms)).toISOString().replace(/\.000Z$/, 'Z') : undefined;
};
// `t` without its trailing '/'s, read back once from its end (a /\/+$/ tries each '/' of a run in turn).
const noTrailingSlash = (t) => {
  let end = t.length;
  while (end > 0 && t.charCodeAt(end - 1) === 47) end -= 1;
  return t.slice(0, end);
};
const tagsOf = (v) => [...new Set(String(v ?? '').replace(/[[\]"]/g, '').split(/[,|]/).map((t) => noTrailingSlash(t.trim().replace(/\s+/g, '-').replace(/[^\p{L}\p{N}_\-/]/gu, ''))).filter(Boolean))];

/** Which export `head` (the file's first bytes) is: 'bookmarks', 'saved' (Pocket or Instapaper HTML), 'csv', or undefined. */
export function kindOf(head, name = '') {
  if (/\.csv$/i.test(name)) return CSV_HEAD.test(head) ? 'csv' : undefined;
  return BOOKMARKS.test(head) ? 'bookmarks' : SAVED.test(head) ? 'saved' : undefined;
}

/** True for a .html, .htm or .csv file that opens as a bookmarks, Pocket or Instapaper export. */
export function isReadingList(file) {
  if (typeof file !== 'string' || !/\.(?:html?|csv)$/i.test(file)) return false;
  const head = Buffer.alloc(4096);
  let fd;
  try {
    fd = fs.openSync(file, 'r');
    return kindOf(head.subarray(0, fs.readSync(fd, head, 0, head.length, 0)).toString('utf8'), file) !== undefined;
  } catch {
    return false;
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
  }
}

// One export's folders, in order, each { name, depth, trail, items }, the first the links in no folder.
function lister(meter) {
  const root = { name: '', depth: 0, trail: '', items: [] };
  const list = { root, groups: [root], unsafe: 0, cut: false, title: undefined };
  list.folder = (name, parent) => {
    const trail = parent.trail && parent.trail.length < 200 ? `${parent.trail} / ${name}` : name;
    const g = { name, depth: parent.depth + 1, trail, items: [] };
    list.groups.push(g);
    return g;
  };
  list.add = (group, href, title, date, tags) => {
    const h = String(href ?? '').replace(/[\x00-\x20\x7f]/g, '');
    if (!SAFE.test(h)) return (list.unsafe += 1);
    const content = [{ type: 'link', href: h, children: [{ type: 'text', value: title || h }] }];
    let tail = date ? ` (${date})` : '';
    for (const t of tags) {
      if (!TAG_NAME.test(t) || !/[\p{L}_-]/u.test(t)) tail += ` #${t}`;
      else {
        content.push({ type: 'text', value: `${tail} ` }, { type: 'tag', name: t });
        tail = '';
      }
    }
    if (tail) content.push({ type: 'text', value: tail });
    group.items.push({ content });
  };
  list.spend = (n) => {
    if (!meter.spend(n)) list.cut = true;
    return !list.cut;
  };
  return list;
}

// A bookmarks file (`kind` 'bookmarks': <DL> nests folders) or a Pocket or Instapaper page ('saved').
function scanHtml(s, kind, list) {
  const stack = [list.root];
  let open;
  let pending;
  let at = 0;
  const finish = (o) => {
    const text = words(o.text);
    if (o.name === 'title' || (o.name === 'h1' && kind === 'bookmarks')) list.title ??= text || undefined;
    else if (o.name !== 'a' && kind === 'bookmarks') pending = text;
    else if (o.name !== 'a') stack.splice(1, Infinity, list.folder(text, list.root));
    else {
      const attrs = new Map();
      ATTR.lastIndex = 0;
      for (let m = ATTR.exec(o.attrs); m && list.spend(STEP); m = ATTR.exec(o.attrs)) if (!attrs.has(m[1].toLowerCase())) attrs.set(m[1].toLowerCase(), decode(m[2] ?? m[3] ?? m[4]));
      list.add(stack.at(-1), attrs.get('href'), text, isoOf(attrs.get('add_date') ?? attrs.get('time_added')), tagsOf(attrs.get('tags')));
    }
  };
  TAG.lastIndex = 0;
  for (let m = TAG.exec(s); m; m = TAG.exec(s)) {
    if (!list.spend(STEP + m[0].length + m.index - at)) break;
    if (open) open.text += s.slice(at, m.index);
    at = TAG.lastIndex;
    const close = m[1] === '/';
    const name = m[2].toLowerCase();
    if (open && (name === open.name || BREAKS.has(name))) {
      const done = open;
      open = undefined;
      finish(done);
      if (close && name === done.name) continue;
    }
    if (close) {
      if (name === 'dl' && kind === 'bookmarks' && stack.length > 1) stack.pop();
    } else if (name === 'title' || name === 'a' || /^h[1-6]$/.test(name)) open = { name, attrs: m[3], text: '' };
    else if (name === 'dl' && kind === 'bookmarks') {
      stack.push(pending === undefined ? stack.at(-1) : list.folder(pending, stack.at(-1)));
      pending = undefined;
    }
  }
}

// An Instapaper or Pocket CSV: a quoted field read up to each '"' in turn, so "" runs cost one step each.
function scanCsv(s, list) {
  const PLAIN = /[^,\r\n]*/y;
  const folders = new Map();
  // Each header name's first column, found once: a row's head.indexOf would read a wide header again per row.
  const columns = new Map();
  let head;
  let row = [];
  let at = s.charCodeAt(0) === 0xfeff ? 1 : 0;
  while (at <= s.length && list.spend(STEP)) {
    let value = '';
    if (s[at] === '"') {
      let q = s.indexOf('"', at + 1);
      while (q >= 0 && s[q + 1] === '"' && list.spend(STEP)) q = s.indexOf('"', q + 2);
      const end = q < 0 ? s.length : q;
      value = s.slice(at + 1, end).replace(/""/g, '"');
      at = Math.min(end + 1, s.length);
    }
    PLAIN.lastIndex = at;
    value += PLAIN.exec(s)[0];
    at = PLAIN.lastIndex;
    if (!list.spend(value.length)) break;
    row.push(value);
    if (s[at] === ',') {
      at += 1;
      continue;
    }
    at += s[at] === '\r' && s[at + 1] === '\n' ? 2 : 1;
    if (!head) {
      head = row.map((h) => h.trim().toLowerCase());
      for (let i = head.length - 1; i >= 0; i--) columns.set(head[i], i);
    } else if (row.length > 1 || row[0] !== '') {
      const col = (...names) => names.map((n) => row[columns.get(n) ?? -1]).find((v) => v !== undefined && v !== '') ?? '';
      const name = col('folder') || STATUS[col('status').toLowerCase()] || '';
      if (name && !folders.has(name)) folders.set(name, list.folder(name, list.root));
      list.add(name ? folders.get(name) : list.root, col('url'), words(col('title')), isoOf(col('timestamp', 'time_added')), tagsOf(col('tags')));
    }
    row = [];
  }
  list.title = head?.includes('selection') ? 'Instapaper' : 'Pocket';
}

/**
 * An export's text as { docs: [{ name, doc }], notices }: one doc (`name` undefined), or with `split` one
 * per folder with links, `name` a clash-safe slug of its folder path. `kind` is kindOf's; `limits` the
 * meter's. Fetches nothing and reads no file.
 */
export function readReadingList(text, { kind, split = false, limits } = {}) {
  const s = typeof text === 'string' ? text : '';
  const meter = meterFor(limits);
  const list = lister(meter);
  if (kind === 'csv') scanCsv(s, list);
  else scanHtml(s, kind, list);
  const title = list.title || 'Bookmarks';
  const notices = [];
  if (list.unsafe) notices.push({ code: 'reading_list_unsafe_dropped', path: '/blocks', count: list.unsafe, fix: `${list.unsafe} link(s) not http, https, ftp or mailto (javascript:, data:) left out` });
  if (list.cut) notices.push({ code: meter.limits.notice, rule: 'budget', path: '/blocks', fix: 'the export is over the import budget: the links after the cut were not read; split it' });
  const docs = [];
  if (split) {
    const taken = new Set();
    const next = new Map();
    const full = list.groups.filter((g) => g.items.length);
    if (full.length > MAX_ENTRIES) notices.push({ code: 'reading_list_folders_left_out', path: '/blocks', count: full.length - MAX_ENTRIES, fix: `--split writes at most ${MAX_ENTRIES} docs; import it whole` });
    for (const g of full.slice(0, MAX_ENTRIES)) {
      const named = g.trail || title;
      docs.push({ name: unique(slug(named.slice(0, 200)).slice(0, 80).replace(/-+$/, '') || 'links', taken, next), doc: importMeta({ title: named, blocks: [{ type: 'list', ordered: false, items: g.items }] }) });
    }
    return { docs, notices };
  }
  const blocks = [];
  for (const g of list.groups) {
    if (g.depth) blocks.push({ type: 'heading', level: Math.min(g.depth + 1, 6), content: [{ type: 'text', value: g.name || 'Untitled folder' }] });
    if (g.items.length) blocks.push({ type: 'list', ordered: false, items: g.items });
  }
  return { docs: [{ doc: importMeta({ title, blocks }) }], notices };
}

/** `import <export> [-o doc | --split -o folder]`: 0, or 2 when the export cannot be read or a doc written. */
export function importReadingListExport(file, output, opts, io) {
  if (opts.check || opts.report) throw new UsageError(`${opts.check ? '--check' : '--report'} does not read a reading list`);
  if (opts.split && output === undefined) throw new UsageError('--split with a reading list needs -o naming a folder');
  if (opts.split && fs.existsSync(output) && !isFolder(output)) throw new UsageError('-o must name a folder with --split');
  if (!opts.split && output !== undefined && sameFile(file, output)) throw new UsageError('-o would overwrite the input file');
  const fail = (error, at = shown(file)) => {
    if (opts.json) io.stdout(jsonText({ ok: false, file: shown(file), ...(at === shown(file) ? {} : { output: at }), error }));
    else io.stderr(`${at}: ${error.message}\n`);
    return 2;
  };
  let text;
  try {
    if (fs.statSync(file).size > MAX_READING_LIST) return fail({ kind: 'read', message: `the export is over ${MAX_READING_LIST} bytes; split it` });
    text = fs.readFileSync(file, 'utf8');
  } catch (error) {
    return fail({ kind: 'read', message: readWords(error) });
  }
  const got = readReadingList(text, { kind: kindOf(text.slice(0, 4096), file), split: opts.split === true });
  const { docs, notices } = got;
  if (opts.ids) for (const entry of docs) withIds(entry.doc, notices);
  const written = [];
  for (const { name, doc } of output === undefined ? [] : docs) {
    const target = name === undefined ? output : path.join(output, `${name}.json`);
    try {
      if (name !== undefined) fs.mkdirSync(output, { recursive: true });
      fs.writeFileSync(target, jsonText(doc));
    } catch (error) {
      return fail({ kind: 'write', message: `cannot write: ${writeWords(error)}` }, shown(target));
    }
    written.push(shown(target));
  }
  const doc = output === undefined ? docs[0].doc : undefined;
  const files = opts.split ? { files: written.map((o) => ({ output: o, notices: [] })) } : { output: written[0] };
  if (opts.json) io.stdout(jsonText({ ok: true, file: shown(file), ...(doc ? { doc } : files), notices }));
  else {
    if (doc || opts.split) io.stdout(doc ? jsonText(doc) : written.map((o) => `${shown(file)} -> ${o}\n`).join(''));
    if (notices.length) io.stderr(notices.map((n) => `${shown(file)}: ${n.code} at ${n.path}${n.fix ? `: ${n.fix}` : ''}\n`).join(''));
  }
  return 0;
}
