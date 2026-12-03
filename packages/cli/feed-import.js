// SPDX-License-Identifier: Apache-2.0
// `import blog.rss -o folder`: a saved RSS 2.0 or Atom feed, one doc per <item> or <entry>.
//   title                                 the doc's title (tags dropped)
//   pubDate, dc:date, published, updated  meta.date, ISO 8601 (midnight UTC as the bare day, as feed reads it)
//   author, dc:creator, author/name       meta.author, else the feed's own author
//   category (its text or term)           meta.tags
//   link (rel alternate, else the first)  meta.source, kept as text, never fetched
//   content:encoded, content, description, summary   the blocks, read by readHtml; images keep their addresses
// A small XML reader gives the tree. Each step (a tag and the text before it) is charged on one work
// meter (import-work.js) by its bytes times its depth, and readHtml reads each entry on the same meter, so a
// deep, huge or repetitive file is cut where the work passes the budget, with the meter's notice. The budget
// grows with the file (WORK_PER_BYTE), so an ordinary export of any size reads whole. At most MAX_ENTRIES
// entries are read. Nothing is fetched and no file but the feed is read.

import fs from 'node:fs';
import path from 'node:path';
import { IMPORT_WORK, importMeta, meterFor, readHtml } from '@portable-doc/text';
import { slug } from './anchors.js';
import { isFolder } from './check.js';
import { withIds } from './import-ids.js';
import { UsageError, jsonText, readWords, writeWords } from './shared.js';
import { shown } from './words.js';

/** The most entries read from one feed; the rest are left out with one notice. */
export const MAX_ENTRIES = 10_000;
/** The meter's budget per byte of the feed, when that is more than IMPORT_WORK.budget. */
export const WORK_PER_BYTE = 64;

const NAME = /<(\/?)([A-Za-z_][\w.:-]*)/y;
const ATTR = /([^\s"'>/=]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
const ENTITY = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const point = (n) => (Number.isInteger(n) && n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : '\uFFFD');
const decode = (s) => s.replace(/&(?:#x([0-9a-f]{1,6})|#(\d{1,7})|(amp|lt|gt|quot|apos));/gi, (m, hex, dec, name) => (hex ? point(parseInt(hex, 16)) : dec ? point(Number(dec)) : ENTITY[name.toLowerCase()]));
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const newlines = (s, from, to) => {
  let n = 0;
  for (let k = from; k < to; k++) if (s.charCodeAt(k) === 10) n++;
  return n;
};

/** True for a file import reads as a feed: .rss or .atom, or .xml whose root is <rss> or <feed>. */
export function isFeed(file) {
  if (typeof file !== 'string' || !/\.(?:rss|atom|xml)$/i.test(file)) return false;
  try {
    if (!fs.statSync(file).isFile()) return false;
    return /\.xml$/i.test(file) ? ['rss', 'feed'].includes(parse(fs.readFileSync(file, 'utf8'), meterFor(), true).root) : true;
  } catch {
    return false;
  }
}

// The feed's text as { root, top, entries, cut, capped }: elements { name, attrs, kids, text, from, to }.
// `rootOnly` stops at the root element. The parse stops where the meter runs out (`cut`, its line) or at the
// entry past MAX_ENTRIES (`capped`).
function parse(s, meter, rootOnly = false) {
  const top = { name: '#doc', kids: [], text: '' };
  const stack = [top];
  const out = { root: null, top: null, entries: [], cut: 0, capped: false };
  let i = 0;
  let line = 1;
  while (i < s.length) {
    const lt = s.indexOf('<', i);
    const stop = lt === -1 ? s.length : lt;
    let end = stop;
    if (lt !== -1) {
      const close = s.startsWith('<![CDATA[', lt) ? ']]>' : s.startsWith('<!--', lt) ? '-->' : s.startsWith('<?', lt) ? '?>' : '>';
      const at = s.indexOf(close, lt + 1);
      end = at === -1 ? s.length : at + close.length;
    }
    if (!meter.spend(stack.length * (end - i + 2))) {
      out.cut = line + newlines(s, i, Math.min(s.length, i + Math.max(0, s.slice(i, i + 4096).search(/\S/))));
      break;
    }
    const here = stack.at(-1);
    here.text += decode(s.slice(i, stop));
    line += newlines(s, i, end);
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
        for (const e of stack.slice(k)) e.to ??= lt;
        stack.length = k;
      }
      continue;
    }
    if (!out.root) {
      out.root = name;
      if (rootOnly || (name !== 'rss' && name !== 'feed')) break;
    }
    const node = { name, attrs: Object.fromEntries([...tag.slice(NAME.lastIndex).matchAll(ATTR)].map((a) => [a[1].toLowerCase(), decode(a[2] ?? a[3])])), kids: [], text: '', from: end, to: undefined };
    if ((name === 'channel' && here.name === 'rss') || (name === 'feed' && here === top)) out.top = node;
    if ((name === 'item' && here.name === 'channel') || (name === 'entry' && here.name === 'feed')) {
      if (out.entries.length === MAX_ENTRIES) {
        out.capped = true;
        break;
      }
      out.entries.push(node);
    }
    here.kids.push(node);
    if (!/\/\s*>$/.test(tag)) stack.push(node);
  }
  return out;
}

const kid = (node, ...names) => names.map((n) => node?.kids.find((k) => k.name === n)).find(Boolean);
const said = (node) => (node ? node.text.trim() : '');
const plain = (node) => said(node).replace(/<[^<>]*>/g, '').replace(/\s+/g, ' ').trim();
const authorOf = (node) => {
  const a = kid(node, 'author', 'dc:creator');
  if (!a) return '';
  const name = kid(a, 'name');
  if (name) return plain(name);
  // RSS writes an address, often as "who@example.com (Who)".
  const text = plain(a);
  return /^\S+@\S+\s*\(([^()]+)\)$/.exec(text)?.[1].trim() ?? text;
};

/** A feed date (RFC 822 or ISO 8601) as ISO 8601: the bare day for midnight UTC, else to the second; '' when it reads as no date. */
function isoDate(text) {
  const t = Date.parse(text);
  if (!text || Number.isNaN(t)) return '';
  const iso = new Date(t).toISOString().replace('.000Z', 'Z');
  return iso.endsWith('T00:00:00Z') ? iso.slice(0, 10) : iso;
}

// An entry's HTML: content:encoded, else content (html as is, xhtml its markup, text escaped), else description or summary.
function htmlOf(entry, s) {
  const c = kid(entry, 'content:encoded', 'content', 'description', 'summary');
  if (!c) return '';
  const type = (c.attrs.type ?? (c.name === 'content' || c.name === 'summary' ? 'text' : 'html')).toLowerCase();
  if (type === 'xhtml') return s.slice(c.from, c.to ?? s.length);
  if (type === 'text' || type === 'text/plain') return said(c).split(/\n\s*\n/).map((p) => `<p>${esc(p)}</p>`).join('');
  return c.text;
}

/**
 * A feed's text as { entries: [{ name, doc, notices }], notices }, each doc's name a slug of its wp:post_name or
 * title (else "entry"), -2, -3 for a clash; or { failure: { kind, message } } when the root is not <rss> or
 * <feed>, or it has no entry. `limits.budget` replaces the budget the file's size gives. Never throws.
 */
export function readFeed(text, limits = {}) {
  const s = typeof text === 'string' ? text : '';
  const meter = meterFor({ ...limits, budget: limits.budget ?? Math.max(IMPORT_WORK.budget, s.length * WORK_PER_BYTE) });
  let feed;
  try {
    feed = parse(s, meter);
  } catch {
    feed = { root: null };
  }
  if (feed.root !== 'rss' && feed.root !== 'feed') {
    const message = feed.root ? `not an RSS or Atom feed: its root element is <${feed.root}>, not <rss> or <feed>` : 'not an RSS or Atom feed: it has no <rss> or <feed> root element';
    return { failure: { kind: 'read', message } };
  }
  if (!feed.entries.length) return { failure: { kind: 'read', message: `no ${feed.root === 'rss' ? '<item>' : '<entry>'} in the feed${feed.cut ? `: its work ran out at line ${feed.cut}` : ''}` } };
  const notices = [];
  if (feed.cut) notices.push({ code: meter.limits.notice, rule: 'budget', path: '/', line: feed.cut, lines: Math.max(1, newlines(s, 0, s.length) + 2 - feed.cut), fix: 'the feed past this line was not read: the work it took passed the budget' });
  if (feed.capped) notices.push({ code: 'feed_entries_capped', path: '/', fix: `only the first ${MAX_ENTRIES} entries are read; split the feed to read the rest` });
  const feedAuthor = authorOf(feed.top);
  const taken = new Set();
  const next = new Map();
  const entries = feed.entries.map((entry) => {
    const title = plain(kid(entry, 'title'));
    const base = (slug(said(kid(entry, 'wp:post_name'))) || slug(title)).slice(0, 80).replace(/-+$/, '') || 'entry';
    let name = base;
    // -2, -3 for a clash, counted on from the last one given, so many alike take one step each.
    for (let n = next.get(base) ?? 2; taken.has(name); n++) {
      name = `${base}-${n}`;
      next.set(base, n + 1);
    }
    taken.add(name);
    const link = entry.kids.find((k) => k.name === 'link' && (k.attrs.rel ?? 'alternate') === 'alternate') ?? kid(entry, 'link');
    const tags = [...new Set(entry.kids.filter((k) => k.name === 'category').map((k) => (k.attrs.term ?? plain(k)).trim()).filter(Boolean))];
    const meta = Object.fromEntries(
      [
        ['date', isoDate(said(kid(entry, 'pubdate', 'dc:date', 'published', 'updated')))],
        ['author', authorOf(entry) || feedAuthor],
        ['tags', tags.length ? tags : ''],
        ['source', (link?.attrs.href ?? said(link)).trim()],
      ].filter(([, v]) => v),
    );
    const html = htmlOf(entry, s);
    const read = html.trim() ? readHtml(html, { limits: meter, wholePage: true }) : { blocks: [], notices: [] };
    const doc = importMeta({ ...(title ? { title } : {}), ...(Object.keys(meta).length ? { meta } : {}), blocks: read.blocks });
    return { name, doc, notices: read.notices };
  });
  return { entries, notices };
}

/** `import blog.rss -o folder`: one doc per entry; 0, or 2 when the feed cannot be read or a doc written. */
export function runFeed(file, output, opts, io) {
  if (output === undefined) throw new UsageError('importing a feed needs -o naming a folder');
  if (opts.check || opts.report) throw new UsageError(`${opts.check ? '--check' : '--report'} does not read a feed`);
  if (fs.existsSync(output) && !isFolder(output)) throw new UsageError('-o must name a folder when importing a feed');
  const fail = (error, at = shown(file)) => {
    if (opts.json) io.stdout(jsonText({ ok: false, file: shown(file), ...(at === shown(file) ? {} : { output: at }), error }));
    else io.stderr(`${at}: ${error.message}\n`);
    return 2;
  };
  let text;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch (error) {
    return fail({ kind: 'read', message: readWords(error) });
  }
  const got = readFeed(text);
  if (got.failure) return fail(got.failure);
  const files = [];
  for (const { name, doc, notices } of got.entries) {
    const target = path.join(output, `${name}.json`);
    if (opts.ids) withIds(doc, notices);
    try {
      fs.mkdirSync(output, { recursive: true });
      fs.writeFileSync(target, jsonText(doc));
    } catch (error) {
      return fail({ kind: 'write', message: `cannot write: ${writeWords(error)}` }, shown(target));
    }
    files.push({ output: shown(target), notices: notices.map((n) => ({ ...n, doc: `${name}.json` })) });
  }
  if (opts.json) io.stdout(jsonText({ ok: true, file: shown(file), files, notices: got.notices }));
  else {
    io.stdout(files.map((f) => `${shown(file)} -> ${f.output}\n`).join(''));
    const all = [...got.notices, ...files.flatMap((f) => f.notices)];
    if (all.length) io.stderr(all.map((n) => `${shown(file)}${n.doc ? `:${n.doc}` : ''}${n.line ? `:${n.line}` : ''}: ${n.code} at ${n.path}${n.fix ? `: ${n.fix}` : ''}\n`).join(''));
  }
  return 0;
}
