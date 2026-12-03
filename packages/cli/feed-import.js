// SPDX-License-Identifier: Apache-2.0
// `import blog.rss -o folder`: an RSS or Atom feed, as a blog exports it, one doc per <item> or <entry>: its
// title, date (ISO 8601), author, categories as tags, link as meta.source (never fetched), and its HTML
// (content:encoded, description / content, summary) read by readHtml, images keeping their addresses.
// Each step of the scan (a tag and the text before it) is charged on the import's one meter
// (import-work.js) by its bytes and its depth, and each entry's HTML is read on the same meter, so a
// deep or huge feed is cut where the work passes the budget. Only the input file is read.

import fs from 'node:fs';
import path from 'node:path';
import { importMeta, meterFor, readHtml } from '@portable-doc/text';
import { slug } from './anchors.js';
import { isFolder } from './check.js';
import { withIds } from './import-ids.js';
import { UsageError, jsonText, readWords, writeWords } from './shared.js';
import { shown } from './words.js';

/** The most entries imported; the rest are left out with one notice. */
export const MAX_ENTRIES = 10_000;
/** The feed import's work budget: one meter for the scan and every entry's HTML. */
export const FEED_WORK = 64_000_000;

const ENTITY = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const point = (n) => (Number.isInteger(n) && n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : '\ufffd');
const decode = (s) => s.replace(/&(?:#x([0-9a-f]{1,8})|#(\d{1,8})|([a-z]{2,4}));/gi, (m, hex, dec, name) => (hex ? point(parseInt(hex, 16)) : dec ? point(Number(dec)) : ENTITY[name] ?? m));
const escape = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const NAME = /<(\/?)([A-Za-z_][\w.:-]*)/y;
const ATTR = /([^\s"'>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'))?/g;
const local = (name) => name.slice(name.indexOf(':') + 1);

/** The root element's name of the XML in `file`, lowercased and without a prefix, from its first 64 kB; '' when none. */
export function rootOf(file) {
  let head = '';
  try {
    const fd = fs.openSync(file, 'r');
    try {
      const bytes = Buffer.alloc(65536);
      head = bytes.subarray(0, fs.readSync(fd, bytes, 0, bytes.length, 0)).toString('utf8');
    } finally {
      fs.closeSync(fd);
    }
  } catch {
    return '';
  }
  // Past the <?xml?>, comments and DOCTYPE before it: at most 64 of them, each found with one indexOf.
  for (let i = 0, n = 0; n < 64; n++) {
    const lt = head.indexOf('<', i);
    if (lt < 0) return '';
    const close = head.startsWith('<?', lt) ? '?>' : head.startsWith('<!--', lt) ? '-->' : head.startsWith('<!', lt) ? '>' : '';
    if (!close) return local(/^<([A-Za-z_][\w.:-]*)/.exec(head.slice(lt, lt + 256))?.[1].toLowerCase() ?? '');
    const end = head.indexOf(close, lt + 2);
    if (end < 0) return '';
    i = end + close.length;
  }
  return '';
}

/** A .rss or .atom file (not a folder), or a .xml file whose root is <rss> or <feed> (any other .xml, such as Confluence's, is not). */
export const isFeed = (file) => typeof file === 'string' && /\.(?:rss|atom|xml)$/i.test(file) && !isFolder(file) && (!/\.xml$/i.test(file) || ['rss', 'feed'].includes(rootOf(file)));

/**
 * The feed's text `s` as { root, cut }: root its first element { name, attrs, kids, text, from, to }
 * (names lowercased, prefixes kept; from..to the source of what is inside), cut the offset where the
 * meter ran out, else null. Every step is charged on `meter` before it is taken.
 */
function parse(s, meter) {
  const top = { name: '', attrs: {}, kids: [], text: '', from: 0, to: 0 };
  const stack = [top];
  let i = 0;
  while (i < s.length) {
    const lt = s.indexOf('<', i);
    const stop = lt === -1 ? s.length : lt;
    let end = stop;
    if (lt !== -1) {
      const close = s.startsWith('<![CDATA[', lt) ? ']]>' : s.startsWith('<!--', lt) ? '-->' : s.startsWith('<?', lt) ? '?>' : '';
      if (close) {
        const at = s.indexOf(close, lt + 1);
        end = at === -1 ? s.length : at + close.length;
      } else {
        // A tag ends at its first > outside quotes; one never closed runs to the end.
        let j = lt + 1;
        for (let q = ''; j < s.length && (q || s[j] !== '>'); j++) if (q ? s[j] === q : s[j] === '"' || s[j] === "'") q = q ? '' : s[j];
        end = Math.min(j + 1, s.length);
      }
    }
    // The step's work: its bytes, and the open elements a close tag looks through.
    if (!meter.spend(end - i + stack.length + 1)) return { root: top.kids[0], cut: i };
    const here = stack.at(-1);
    here.text += decode(s.slice(i, stop));
    i = end;
    if (lt === -1) break;
    const tag = s.slice(lt, end);
    if (tag.startsWith('<![CDATA[')) {
      here.text += tag.slice(9, tag.endsWith(']]>') ? -3 : undefined);
      continue;
    }
    NAME.lastIndex = 0;
    const m = NAME.exec(tag);
    if (!m) continue; // <?xml?>, <!DOCTYPE>, a comment or a stray <
    const name = m[2].toLowerCase();
    if (m[1]) {
      const k = stack.findLastIndex((e) => e.name === name);
      if (k > 0) {
        for (let n = k; n < stack.length; n++) stack[n].to = lt;
        stack.length = k;
      }
      continue;
    }
    const attrs = Object.fromEntries([...tag.slice(NAME.lastIndex).matchAll(ATTR)].map((a) => [a[1].toLowerCase(), decode(a[2] ?? a[3] ?? '')]));
    const node = { name, attrs, kids: [], text: '', from: end, to: end };
    here.kids.push(node);
    if (!/\/\s*>$/.test(tag)) stack.push(node);
  }
  return { root: top.kids[0], cut: null };
}

const kid = (n, ...names) => n?.kids.find((k) => names.includes(k.name));
const kids = (n, name) => n?.kids.filter((k) => k.name === name) ?? [];
const said = (n) => (n ? n.text.replace(/\s+/g, ' ').trim() : '');
// A date as ISO 8601 (RSS's "Tue, 01 Dec 2026 09:30:00 GMT" too), else as written.
const iso = (text) => (Number.isNaN(Date.parse(text)) ? text : new Date(Date.parse(text)).toISOString().replace(/\.000Z$/, 'Z'));
// RSS's <author>joe@example.org (Joe)</author> as Joe.
const person = (text) => /\(([^()]+)\)\s*$/.exec(text)?.[1].trim() ?? text;
const atomAuthors = (n) => kids(n, 'author').map((a) => said(kid(a, 'name'))).filter(Boolean);

// An element's content as HTML: its inner source when it holds elements (Atom's xhtml, or HTML a feed
// left unescaped), its text when it is HTML, else its text escaped as paragraphs (Atom's text).
function htmlOf(n, s, atom) {
  if (!n) return '';
  if (n.kids.length) return s.slice(n.from, n.to);
  const type = (n.attrs.type ?? '').toLowerCase();
  if (atom && (type === '' || type === 'text')) return n.text.split(/\n\s*\n/).map((p) => p.trim() && `<p>${escape(p.trim())}</p>`).join('');
  return n.text;
}

/** One <item> or <entry> as { name, doc, notices }: its doc named `name`.json, clash-safe in `taken`. */
function readEntry(e, { s, atom, feedAuthors, taken, meter }) {
  let title = said(kid(e, 'title'));
  if ((kid(e, 'title')?.attrs.type ?? '').toLowerCase() === 'html') title = decode(title.replace(/<[^<>]*>/g, '')).trim();
  const link = atom ? (e.kids.find((k) => k.name === 'link' && (k.attrs.rel ?? 'alternate') === 'alternate')?.attrs.href ?? '').trim() : said(kid(e, 'link'));
  // Its slug: WordPress's post_name, else the last part of its link's path, else its title.
  const stem = said(kid(e, 'wp:post_name')) || (/^[a-z][a-z0-9+.-]*:\/\/[^/?#]*\/([^?#]*)/i.exec(link)?.[1] ?? '').split('/').filter(Boolean).pop()?.replace(/\.[a-z0-9]+$/i, '');
  const short = (text) => slug(text ?? '').slice(0, 80).replace(/-+$/, '');
  const base = short(stem) || short(title) || 'entry';
  // -2, -3 for a clash; each base's next number kept, so many entries of one title cost one step each.
  let name = base;
  let n = taken.next.get(base) ?? 2;
  while (taken.names.has(name)) name = `${base}-${n++}`;
  taken.next.set(base, n);
  taken.names.add(name);
  const date = atom ? said(kid(e, 'published')) || said(kid(e, 'updated')) : said(kid(e, 'pubdate')) || said(kid(e, 'dc:date'));
  const updated = atom && said(kid(e, 'published')) ? said(kid(e, 'updated')) : '';
  const authors = atom ? atomAuthors(e) : [...kids(e, 'dc:creator'), ...kids(e, 'author')].map((a) => person(said(a))).filter(Boolean);
  const named = authors.length ? authors : feedAuthors;
  const tags = [...new Set(kids(e, 'category').map((c) => (atom ? (c.attrs.term ?? '').trim() : said(c))).filter(Boolean))];
  const body = atom ? htmlOf(kid(e, 'content'), s, true) || htmlOf(kid(e, 'summary'), s, true) : htmlOf(kid(e, 'content:encoded'), s, false) || htmlOf(kid(e, 'description'), s, false);
  const read = body.trim() ? readHtml(body, { wholePage: true, limits: meter }) : { blocks: [], notices: [] };
  const meta = Object.fromEntries([
    ['date', date ? iso(date) : undefined],
    ['updated', updated && updated !== date ? iso(updated) : undefined],
    ['author', named.length > 1 ? named : named[0]],
    ['tags', tags.length ? tags : undefined],
    ['source', link || undefined],
  ].filter(([, v]) => v !== undefined));
  const doc = importMeta({ ...(title ? { title } : {}), ...(Object.keys(meta).length ? { meta } : {}), blocks: read.blocks });
  return { name, doc, notices: read.notices };
}

/**
 * The feed's text as { entries: [{ name, doc, notices }], notices }, or { error: { kind, message } } when
 * its root is neither <rss> nor <feed> or it has no entry. `limits` are the meter's (FEED_WORK by default).
 */
export function readFeed(text, { limits = { budget: FEED_WORK } } = {}) {
  const meter = meterFor(limits);
  const { root, cut } = parse(text, meter);
  const kind = root ? local(root.name) : '';
  if (kind !== 'rss' && kind !== 'feed') {
    return { error: { kind: 'read', message: kind ? `not an RSS or Atom feed: its root element is <${root.name}>, not <rss> or <feed>` : 'not an RSS or Atom feed: it has no <rss> or <feed> root element' } };
  }
  const atom = kind === 'feed';
  const channel = atom ? root : kid(root, 'channel');
  const all = kids(channel, atom ? 'entry' : 'item');
  const notices = [];
  const line = cut === null ? 0 : text.slice(0, cut).split('\n').length;
  if (cut !== null) notices.push({ code: meter.limits.notice, rule: 'budget', path: 'feed', line, fix: `the feed passed the import's work budget at line ${line}; the rest of the feed from there is left out` });
  if (!all.length) return { error: { kind: 'read', message: `no <item> or <entry> in the feed: nothing to import${cut === null ? '' : ` (the work budget cut it at line ${line})`}` } };
  if (all.length > MAX_ENTRIES) notices.push({ code: 'feed_entries_left_out', path: 'feed', count: all.length - MAX_ENTRIES, fix: `a feed imports at most ${MAX_ENTRIES} entries; split it to import the rest` });
  const feedAuthors = atom ? atomAuthors(root) : [];
  const taken = { names: new Set(), next: new Map() };
  const entries = all.slice(0, MAX_ENTRIES).map((e) => readEntry(e, { s: text, atom, feedAuthors, taken, meter }));
  return { entries, notices };
}

/** `import blog.rss -o folder`: one doc per entry; 0, or 2 when the feed cannot be read or a file written. */
export function runFeed(file, output, opts, io) {
  if (output === undefined) throw new UsageError('importing an RSS or Atom feed needs -o naming a folder');
  if (opts.check || opts.report) throw new UsageError(`${opts.check ? '--check' : '--report'} does not read a feed`);
  if (fs.existsSync(output) && !isFolder(output)) throw new UsageError('-o must name a folder when importing a feed');
  const fail = (error, at = shown(file)) => {
    if (opts.json) io.stdout(jsonText({ ok: false, file: shown(file), ...(at === shown(file) ? {} : { output: at }), error }));
    else io.stderr(`${at}: ${error.message}\n`);
    return 2;
  };
  let got;
  try {
    got = readFeed(fs.readFileSync(file, 'utf8'));
  } catch (error) {
    return fail({ kind: 'read', message: readWords(error) });
  }
  if (got.error) return fail(got.error);
  const docs = [];
  for (const entry of got.entries) {
    if (opts.ids) withIds(entry.doc, entry.notices);
    const target = path.join(output, `${entry.name}.json`);
    try {
      fs.mkdirSync(output, { recursive: true });
      fs.writeFileSync(target, jsonText(entry.doc));
    } catch (error) {
      return fail({ kind: 'write', message: `cannot write: ${writeWords(error)}` }, shown(target));
    }
    docs.push({ output: shown(target), notices: entry.notices.map((x) => ({ ...x, entry: `${entry.name}.json` })) });
  }
  if (opts.json) io.stdout(jsonText({ ok: true, file: shown(file), files: docs, notices: got.notices }));
  else {
    io.stdout(docs.map((d) => `${shown(file)} -> ${d.output}\n`).join(''));
    const lines = [...got.notices, ...docs.flatMap((d) => d.notices)].map((n) => `${shown(file)}${n.entry ? `:${n.entry}` : ''}${n.line ? `:${n.line}` : ''}: ${n.code} at ${n.path}${n.fix ? `: ${n.fix}` : ''}\n`);
    if (lines.length) io.stderr(lines.join(''));
  }
  return 0;
}
