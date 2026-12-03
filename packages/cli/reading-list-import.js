// SPDX-License-Identifier: Apache-2.0
// `import bookmarks.html -o list.json`: saved links as one reading-list doc, told by the file's shape: a browser's
// Netscape bookmarks file (each <H3> folder a heading, nested ones deeper, 6 at most; ADD_DATE, TAGS), Pocket's
// ril_export.html or Instapaper's HTML (each <h1>, Unread or Read Archive, a section; time_added, tags) or Instapaper's
// CSV (each Folder a heading; Timestamp, Tags). Each link a list item: its title as a link, its date as ISO 8601, its
// tags as #tag nodes; one not http, https or mailto (javascript:, data:) is dropped, counted. --split: a doc per top
// folder. Only the file is read, nothing fetched; every step of the one read loop is charged on the import's meter
// (import-work.js), so a huge or deeply nested export is cut where the work passes the budget, with its notice.

import fs from 'node:fs';
import path from 'node:path';
import { importMeta, meterFor } from '@portable-doc/text';
import { slug } from './anchors.js';
import { isFolder } from './check.js';
import { unique } from './feed-import.js';
import { withIds } from './import-ids.js';
import { UsageError, jsonText, readWords, sameFile, writeWords } from './shared.js';
import { shown } from './words.js';

/** The largest export read, in bytes; ITEM_WORK what a link or folder costs the meter on top of its bytes. */
export const MAX_LIST = 256 * 1024 * 1024;
export const ITEM_WORK = 64;
export const UNSAFE_LINK_DROPPED = 'reading_list_unsafe_link_dropped';

/** The export's kind from its first bytes and name: 'bookmarks', 'sections', 'csv', or null. */
export function readingListKind(head, name = '') {
  if (/\.csv$/i.test(name)) return /^\uFEFF?"?url"?,"?title"?,"?selection"?,"?folder"?/i.test(head) ? 'csv' : null;
  if (/<!DOCTYPE\s+NETSCAPE-Bookmark-file-1/i.test(head)) return 'bookmarks';
  return /<title>\s*Instapaper: Export\s*<\/title>|<h1>\s*(?:Unread|Read Archive)\s*<\/h1>/i.test(head) ? 'sections' : null;
}

/** A .html or .csv file shaped as a bookmarks, Pocket or Instapaper export. */
export function isReadingList(file) {
  if (typeof file !== 'string' || !/\.(?:html?|csv)$/i.test(file)) return false;
  let fd;
  try {
    fd = fs.openSync(file, 'r');
    const head = Buffer.alloc(8192);
    return readingListKind(head.subarray(0, fs.readSync(fd, head, 0, head.length, 0)).toString('utf8'), file) !== null;
  } catch {
    return false;
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
  }
}

const ENTITY = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0' };
const point = (n) => (Number.isInteger(n) && n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : '\uFFFD');
const decode = (s) => s.replace(/&(?:#x([0-9a-f]{1,6})|#(\d{1,7})|(amp|lt|gt|quot|apos|nbsp));/gi, (m, hex, dec, name) => (hex ? point(parseInt(hex, 16)) : dec ? point(Number(dec)) : ENTITY[name.toLowerCase()]));
const squash = (s) => s.replace(/\s+/g, ' ').trim();
const ATTR = /([A-Za-z_][\w:.-]*)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/g;
const attrsOf = (tag) => new Map(Array.from(tag.matchAll(ATTR), (a) => [a[1].toLowerCase(), decode(a[2] ?? a[3] ?? a[4])]));
const folder = (name) => ({ name, links: [], kids: [] });
const lineAt = (s, i) => s.slice(0, i).split('\n').length;

/** Seconds since 1970 (time_added, ADD_DATE, Timestamp) as ISO 8601, else ''. */
export function isoOf(said) {
  const t = (said ?? '').trim();
  return /^\d{1,11}$/.test(t) && Number(t) > 0 ? new Date(Number(t) * 1000).toISOString().replace('.000Z', 'Z') : '';
}

/** Tag names from "a,b", Instapaper's ["a","b"] or a space-holding "read later": each a valid #tag name, once. */
export function tagNames(said) {
  const names = (said ?? '').replace(/^\s*\[|\]\s*$/g, '').split(',').map((t) => squash(t.trim().replace(/^"|"$/g, '').replace(/^#/, '')).replace(/ /g, '-').replace(/[^\p{L}\p{N}_\-/]/gu, '').replace(/\/+$/, ''));
  return [...new Set(names.filter((n) => /^[\p{L}\p{N}_-]/u.test(n) && /[\p{L}_-]/u.test(n)))];
}

// One export's read: `add` keeps a link in `into`, or counts it dropped.
function reader() {
  const r = { title: '', root: folder(''), dropped: 0, cut: 0 };
  r.add = (into, href, words, date, tags, at = (href ?? '').trim()) =>
    /^(?:https?|mailto):/i.test(at) ? into.links.push({ href: at, title: squash(words) || at, date: isoOf(date), tags: tagNames(tags) }) : r.dropped++;
  return r;
}

/** An HTML export's one read loop: each tag and the text before it charged on `meter`. */
function readHtmlList(s, kind, meter) {
  const r = reader();
  let stack = [r.root];
  let pending = null; // a bookmarks <H3> folder, until its <DL> opens it
  let open = null; // the <a>, heading or <title> whose words are being read
  for (let i = 0; i < s.length; ) {
    const lt = s.indexOf('<', i);
    let end = lt === -1 ? s.length : lt;
    if (lt !== -1 && s.startsWith('<!--', lt)) {
      const at = s.indexOf('-->', lt + 4);
      end = at === -1 ? s.length : at + 3;
    } else if (lt !== -1) {
      // A tag ends at its first > outside quotes; the scan never goes past what the budget has left.
      const limit = Math.min(s.length, lt + 1 + Math.max(0, meter.limits.budget - meter.spent));
      let j = lt + 1;
      for (let q = ''; j < limit && (q || s[j] !== '>'); j++) if (q ? s[j] === q : s[j] === '"' || s[j] === "'") q = q ? '' : s[j];
      end = Math.min(j + 1, s.length);
    }
    const tag = lt === -1 ? '' : s.slice(lt, end);
    const m = /^<(\/?)([A-Za-z][\w:-]*)/.exec(tag);
    const name = m ? m[2].toLowerCase() : '';
    const closes = m?.[1] === '/' && open?.tag === name;
    if (!meter.spend(end - i + 2 + (closes ? ITEM_WORK : 0))) return Object.assign(r, { cut: lineAt(s, i) });
    if (open) open.text += s.slice(i, lt === -1 ? s.length : lt);
    i = end;
    if (!m) continue;
    if (closes) {
      const words = squash(decode(open.text));
      if (name === 'a') r.add(stack.at(-1), open.attrs.get('href'), words, open.attrs.get('add_date') ?? open.attrs.get('time_added'), open.attrs.get('tags'));
      else if (name === 'title' || (name === 'h1' && kind === 'bookmarks')) r.title ||= words;
      else if (kind === 'bookmarks') stack.at(-1).kids.push((pending = folder(words)));
      else {
        stack = [r.root, folder(words)];
        r.root.kids.push(stack[1]);
      }
      open = null;
    } else if (!m[1] && (name === 'a' || name === 'title' || /^h[1-6]$/.test(name))) open = { tag: name, attrs: attrsOf(tag), text: '' };
    else if (kind === 'bookmarks' && name === 'dl') {
      if (!m[1]) stack.push(pending ?? stack.at(-1));
      else if (stack.length > 1) stack.pop();
      pending = null;
    }
  }
  return r;
}

/** Instapaper's CSV, its one read loop: each field charged on `meter`, each row a link in its Folder. */
function readCsvList(s, meter) {
  const r = reader();
  const folders = new Map();
  let head = null;
  let row = [];
  const DELIM = /[,\r\n]/g;
  for (let i = s.charCodeAt(0) === 0xfeff ? 1 : 0; i < s.length; ) {
    // A quoted field runs to its closing quote, "" a quote inside it; what follows, up to the delimiter, joins it.
    let field = '';
    let j = i;
    for (let q = s[i] === '"' ? i : -1, close; q !== -1; q = close !== -1 && s[j] === '"' ? j : -1) {
      close = s.indexOf('"', q + 1);
      j = close === -1 ? s.length : close + 1;
      field += (q > i ? '"' : '') + s.slice(q + 1, close === -1 ? s.length : close);
    }
    DELIM.lastIndex = j;
    const d = DELIM.exec(s);
    const at = d ? d.index : s.length;
    field += s.slice(j, at);
    const next = s[at] === '\r' && s[at + 1] === '\n' ? at + 2 : at + 1;
    const rowEnds = !d || d[0] !== ',';
    if (!meter.spend(next - i + 2 + (rowEnds ? ITEM_WORK : 0))) return Object.assign(r, { cut: lineAt(s, i) });
    row.push(field);
    i = next;
    if (!rowEnds) continue;
    if (!head) head = new Map(row.map((h, k) => [h.trim().toLowerCase(), k]));
    else if (row.some((f) => f.trim())) {
      const get = (key) => (head.has(key) ? row[head.get(key)] ?? '' : '');
      const where = squash(get('folder')) || 'Unread';
      if (!folders.has(where)) r.root.kids.push(folders.set(where, folder(where)).get(where));
      r.add(folders.get(where), get('url'), get('title'), get('timestamp'), get('tags'));
    }
    row = [];
  }
  return r;
}

const text = (value) => ({ type: 'text', value });
const item = (l) => {
  const content = [{ type: 'link', href: l.href, children: [text(l.title)] }];
  if (l.date) content.push(text(` \u00b7 ${l.date}`));
  for (const name of l.tags) content.push(text(' '), { type: 'tag', name });
  return content;
};

/** `top`'s blocks: its links as a list, then each folder in it (one walk, no recursion) as a heading and its own. */
function blocksOf(top) {
  const blocks = [];
  const todo = [[top, 0]];
  while (todo.length) {
    const [f, d] = todo.pop();
    if (d) blocks.push({ type: 'heading', level: Math.min(6, d), content: [text(f.name || 'Untitled')] });
    if (f.links.length) blocks.push({ type: 'list', ordered: false, items: f.links.map(item) });
    for (let k = f.kids.length - 1; k >= 0; k--) todo.push([f.kids[k], d + 1]);
  }
  return blocks;
}

/**
 * An export's text as { docs: [{ name, doc }], notices }: one doc, or with `split` one per top folder (and
 * one for links outside any), each `name` a clash-safe slug. `kind` from readingListKind; `limits` the meter's.
 */
export function readReadingList(text, { kind, name = '', split = false, limits } = {}) {
  const s = typeof text === 'string' ? text : '';
  const meter = meterFor(limits);
  const as = kind ?? readingListKind(s.slice(0, 8192), name) ?? 'sections';
  const got = as === 'csv' ? readCsvList(s, meter) : readHtmlList(s, as, meter);
  const title = got.title || path.basename(name, path.extname(name)) || 'Reading list';
  const notices = [];
  if (got.cut) notices.push({ code: meter.limits.notice, rule: 'budget', path: 'reading-list', line: got.cut, lines: Math.max(1, lineAt(s, s.length) - got.cut + 1) });
  if (got.dropped) notices.push({ code: UNSAFE_LINK_DROPPED, path: 'reading-list', count: got.dropped, fix: `${got.dropped} not http, https or mailto (javascript:, data:), left out` });
  const parts = split ? [{ ...got.root, kids: [], name: title }, ...got.root.kids].filter((f, k) => k || f.links.length) : [{ ...got.root, name: title }];
  const taken = new Set();
  const next = new Map();
  const docs = parts.map((f) => ({ name: unique(slug(f.name).slice(0, 80).replace(/-+$/, '') || 'reading-list', taken, next), doc: importMeta({ title: f.name || 'Untitled', blocks: blocksOf(f) }) }));
  return { docs, notices };
}

/** `import export.html -o list.json` (--split: -o a folder): 0, or 2 when the export cannot be read or a doc written. */
export function runReadingList(file, output, opts, io) {
  if (output === undefined) throw new UsageError(`importing a reading list needs -o naming ${opts.split ? 'a folder' : 'a file'}`);
  if (opts.check || opts.report) throw new UsageError(`${opts.check ? '--check' : '--report'} does not read a reading list`);
  if (sameFile(file, output)) throw new UsageError('-o would overwrite the input file');
  if (fs.existsSync(output) && isFolder(output) !== Boolean(opts.split)) throw new UsageError(opts.split ? '-o must name a folder with --split' : '-o must name a file; --split writes a folder of docs');
  const fail = (error, where) => (opts.json ? io.stdout(jsonText({ ok: false, file: shown(file), ...(where ? { output: shown(where) } : {}), error })) : io.stderr(`${shown(where ?? file)}: ${error.message}\n`), 2);
  let s;
  try {
    if (fs.statSync(file).size > MAX_LIST) return fail({ kind: 'read', message: `the export is over ${MAX_LIST} bytes; split it` });
    s = fs.readFileSync(file, 'utf8');
  } catch (error) {
    return fail({ kind: 'read', message: readWords(error) });
  }
  const got = readReadingList(s, { name: file, split: opts.split });
  const written = [];
  for (const { name, doc } of got.docs) {
    const target = opts.split ? path.join(output, `${name}.json`) : output;
    const notices = opts.ids ? withIds(doc).notices : [];
    try {
      if (opts.split) fs.mkdirSync(output, { recursive: true });
      fs.writeFileSync(target, jsonText(doc));
    } catch (error) {
      return fail({ kind: 'write', message: `cannot write: ${writeWords(error)}` }, target);
    }
    written.push({ output: shown(target), notices });
  }
  if (opts.json) return io.stdout(jsonText({ ok: true, file: shown(file), ...(opts.split ? { files: written } : { output: written[0].output }), notices: got.notices })), 0;
  io.stdout(written.map((w) => `${shown(file)} -> ${w.output}\n`).join(''));
  io.stderr(got.notices.map((n) => `${shown(file)}${n.line ? `:${n.line}` : ''}: ${n.code} at ${n.path}${n.fix ? `: ${n.fix}` : ''}\n`).join(''));
  return 0;
}
