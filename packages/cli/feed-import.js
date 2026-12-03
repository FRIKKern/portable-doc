// SPDX-License-Identifier: Apache-2.0
// `import blog.rss -o folder`: an RSS 2.0 or Atom feed, a blog's export, one doc per <item> or <entry>.
// The XML is read by one pass that charges each step to the import's work meter (import-work.js), so
// deep nesting, a huge line or many repeats stop where the budget does; each entry's HTML is read by
// readHtml under the same limits. Nothing is fetched: links and image addresses stay as written.

import fs from 'node:fs';
import path from 'node:path';
import { importMeta, meterFor, readHtml } from '@portable-doc/text';
import { slug } from './anchors.js';
import { isFolder } from './check.js';
import { withIds } from './import-ids.js';
import { UsageError, jsonText, readWords, writeWords } from './shared.js';
import { shown } from './words.js';

/** The most entries one feed imports; the rest are left out with one notice. */
export const MAX_ENTRIES = 10_000;

/** The start of a file read to tell a feed by its root element. */
const HEAD = 64 * 1024;
const ROOT = /^﻿?(?:\s|<\?[^?]*\?>|<!--(?:[^-]|-(?!->))*-->|<!DOCTYPE[^<>[]*>)*<((?:[\w.-]+:)?(?:rss|feed))[\s/>]/;

/** A .rss or .atom file, or a .xml file whose root element is <rss> or <feed>. */
export function isFeed(file) {
  if (typeof file !== 'string') return false;
  if (/\.(?:rss|atom)$/i.test(file)) return true;
  if (!/\.xml$/i.test(file)) return false;
  try {
    const fd = fs.openSync(file, 'r');
    try {
      const bytes = Buffer.alloc(HEAD);
      return ROOT.test(bytes.toString('utf8', 0, fs.readSync(fd, bytes, 0, HEAD, 0)));
    } finally {
      fs.closeSync(fd);
    }
  } catch {
    return false;
  }
}

const ENTITY = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const point = (n) => (Number.isInteger(n) && n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : '�');
const decode = (s) => s.replace(/&(?:#x([0-9a-f]+)|#(\d+)|(amp|lt|gt|quot|apos));/gi, (m, hex, dec, name) => (hex ? point(parseInt(hex, 16)) : dec ? point(Number(dec)) : ENTITY[name.toLowerCase()] ?? m));
const TAG = /<(\/?)([A-Za-z_][\w:.-]*)((?:\s+[A-Za-z_][\w:.-]*\s*=\s*(?:"[^"<]*"|'[^'<]*'))*)\s*(\/?)>/y;
const ATTR = /([A-Za-z_][\w:.-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
const local = (name) => name.slice(name.indexOf(':') + 1);
/** Elements this deep and less are kept (root 1, channel 2, item 3, its fields 4); deeper ones are only matched. */
const KEEP = 4;

/**
 * The feed `text` as { root, cut, entries }: elements to depth KEEP as { name, attrs, start, end, children }
 * (start and end bound the element's inner source; end -1 while open). Every step is charged to `meter`;
 * where it runs out the read stops, `cut` the index there. Reading stops too at the entry after MAX_ENTRIES.
 * Throws "line N: …" for XML that is not well-formed.
 */
export function parseFeed(text, meter, max = MAX_ENTRIES) {
  const fail = (why, at) => {
    throw new Error(`line ${text.slice(0, at).split('\n').length}: ${why}`);
  };
  const top = { name: '', children: [] };
  const stack = [top];
  let entries = 0;
  let cut = -1;
  let i = 0;
  const after = (close, from, what) => {
    const at = text.indexOf(close, from);
    if (at < 0) fail(`${what} is not closed`, from);
    return at + close.length;
  };
  while (i < text.length) {
    const lt = text.indexOf('<', i);
    if (stack.length === 1 && text.slice(i, lt < 0 ? text.length : lt).trim()) fail('text outside the root element', i);
    let end;
    let m = null;
    if (lt < 0) end = text.length;
    else if (text.startsWith('<!--', lt)) end = after('-->', lt + 4, 'a comment');
    else if (text.startsWith('<?', lt)) end = after('?>', lt + 2, 'a processing instruction');
    else if (text.startsWith('<![CDATA[', lt)) {
      if (stack.length === 1) fail('CDATA outside the root element', lt);
      end = after(']]>', lt + 9, 'a CDATA section');
    } else if (text.startsWith('<!DOCTYPE', lt)) {
      // Its entities are never read, so none expands.
      if (top.children.length) fail('a DOCTYPE after the root element', lt);
      end = after(/^<!DOCTYPE[^<>[]*\[/.test(text.slice(lt, lt + 1024)) ? ']>' : '>', lt, 'the DOCTYPE');
    } else {
      TAG.lastIndex = lt;
      m = TAG.exec(text);
      if (!m) fail('a tag that is not well-formed', lt);
      end = lt + m[0].length;
    }
    // The step read the text from i to end: it is charged before it counts.
    if (!meter.spend(end - i + 1)) {
      cut = i;
      break;
    }
    i = end;
    if (!m) continue;
    const [, close, name, attrText, selfClosing] = m;
    if (close) {
      if (attrText || selfClosing) fail(`</${name}> has attributes`, lt);
      if (stack.length === 1 || stack.at(-1).name !== name) fail(stack.length > 1 ? `</${name}> closes <${stack.at(-1).name}>` : `</${name}> closes no open tag`, lt);
      stack.pop().end = lt;
      continue;
    }
    if (stack.length === 1 && top.children.length) fail(`a second root element <${name}>`, lt);
    const parent = stack.at(-1);
    const isEntry = (name === 'item' && parent.name === 'channel') || (local(name) === 'entry' && stack.length === 2);
    if (isEntry && ++entries > max) {
      cut = lt;
      break;
    }
    const node = { name, attrs: {}, start: end, end: selfClosing ? end : -1, children: [] };
    if (stack.length <= KEEP) {
      for (const [, key, double, single] of attrText.matchAll(ATTR)) node.attrs[key] = decode(double ?? single);
      parent.children.push(node);
    }
    if (!selfClosing) stack.push(node);
  }
  if (cut < 0 && stack.length > 1) fail(`<${stack.at(-1).name}> is not closed`, text.length);
  return { root: top.children[0], cut, entries: Math.min(entries, max), more: entries > max };
}

const kids = (node, name) => node?.children.filter((c) => c.name === name && c.end >= 0) ?? [];
const kid = (node, ...names) => names.map((name) => kids(node, name)[0]).find(Boolean);
/** An element's inner source as it is written. */
const inner = (text, node) => (node ? text.slice(node.start, node.end) : '');
/** An element's inner source with its CDATA as written, the rest with its entities decoded and any tag dropped. */
const unwrap = (text, node) => inner(text, node).replace(/<!\[CDATA\[([\s\S]*?)\]\]>|([^<]+)|<[^<>]*>/g, (_, cdata, plain) => cdata ?? (plain === undefined ? '' : decode(plain)));
/** An element's text, with whitespace collapsed (and an Atom type="html" title's tags dropped). */
function said(text, node) {
  if (!node) return '';
  const html = node.attrs.type === 'html' || node.attrs.type === 'xhtml';
  const out = unwrap(text, node);
  return (html ? out.replace(/<[^<>]*>/g, '') : out).replace(/\s+/g, ' ').trim();
}

/** A feed date (RSS's RFC 822 pubDate, Atom's RFC 3339) as ISO 8601 in UTC, or undefined. */
function isoOf(value) {
  const t = value && value.length <= 100 ? Date.parse(value) : NaN;
  return Number.isNaN(t) ? undefined : new Date(t).toISOString().replace('.000Z', 'Z');
}

/** An author as named: Atom's <name>, RSS's "mail (Name)" as Name, dc:creator as written. */
function authorOf(text, node) {
  const atom = kid(kid(node, 'author'), 'name');
  if (atom) return said(text, atom) || undefined;
  const rss = said(text, kid(node, 'dc:creator', 'author', 'itunes:author'));
  return (/^\S+@\S+\s*\((.+)\)$/.exec(rss)?.[1] ?? rss) || undefined;
}

/** The entry's content as HTML: content:encoded, Atom content (xhtml as written, text escaped), else description or summary. */
function htmlOf(text, entry) {
  const node = kid(entry, 'content:encoded', 'content', 'description', 'summary');
  if (!node) return '';
  const type = node.attrs.type ?? (node.name === 'content' || node.name === 'summary' ? 'text' : 'html');
  if (type === 'xhtml') return inner(text, node);
  const body = unwrap(text, node);
  if (type === 'html' || type === 'text/html') return body;
  const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  return body.split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean).map((p) => `<p>${esc(p)}</p>`).join('');
}

/** The entry's link, kept as text: Atom's alternate href, RSS's <link>, else a permalink <guid>. */
function linkOf(text, entry) {
  const atom = kids(entry, 'link').find((l) => l.attrs.href !== undefined && (l.attrs.rel ?? 'alternate') === 'alternate');
  if (atom) return atom.attrs.href.trim() || undefined;
  const link = said(text, kid(entry, 'link'));
  if (link) return link;
  const guid = kid(entry, 'guid');
  return guid && guid.attrs.isPermaLink !== 'false' && /^https?:\/\//i.test(said(text, guid)) ? said(text, guid) : undefined;
}

/** `base`, else `base-2`, `base-3`…, the first `taken` lacks (names compared lowercased, as a folder may). */
function unique(base, taken) {
  let name = base;
  let n = taken.get(base.toLowerCase()) ?? 1;
  while (taken.has(name.toLowerCase())) name = `${base}-${++n}`;
  taken.set(base.toLowerCase(), n);
  taken.set(name.toLowerCase(), 1);
  return name;
}

/** One entry as { name, doc, notices }: its doc named from its slug (wp:post_name) or title. */
function readEntry(text, entry, feedAuthor, taken, limits) {
  const title = said(text, kid(entry, 'title'));
  const base = (slug(said(text, kid(entry, 'wp:post_name'))) || slug(title.slice(0, 200))).slice(0, 80).replace(/-+$/, '') || 'entry';
  const name = unique(base, taken);
  const tags = [...new Set(kids(entry, 'category').map((c) => c.attrs.term ?? said(text, c)).map((t) => t.trim()).filter(Boolean))];
  const meta = Object.fromEntries([
    ['date', isoOf(said(text, kid(entry, 'pubDate', 'published', 'dc:date', 'updated')))],
    ['author', authorOf(text, entry) ?? feedAuthor],
    ['tags', tags.length ? tags : undefined],
    ['source', linkOf(text, entry)],
  ].filter(([, v]) => v !== undefined));
  const read = readHtml(htmlOf(text, entry), { wholePage: true, limits });
  const doc = importMeta({ ...(title ? { title } : {}), ...(Object.keys(meta).length ? { meta } : {}), blocks: read.blocks });
  return { name, doc, notices: read.notices };
}

/**
 * Import the RSS or Atom feed `file` into `folder`, one doc per entry, <slug>.json. `limits` are the
 * import's (IMPORT_WORK by default). { docs: [{ output, notices }], notices } or { error: { kind, message }, output? }.
 */
export function importFeed(file, folder, { ids = false, limits, max = MAX_ENTRIES } = {}) {
  let text;
  let parsed;
  const meter = meterFor(limits);
  try {
    text = fs.readFileSync(file, 'utf8');
    parsed = parseFeed(text, meter, max);
  } catch (error) {
    return { error: { kind: 'read', message: error instanceof Error && /^line \d+:/.test(error.message) ? `not well-formed XML, ${error.message}` : readWords(error) } };
  }
  const { root } = parsed;
  const kind = root && local(root.name);
  if (kind !== 'rss' && kind !== 'feed') return { error: { kind: 'read', message: 'the root element is neither <rss> nor <feed>: is it an RSS or Atom feed?' } };
  // A read the meter cut leaves the channel open; its entries closed before the cut are whole.
  const channel = kind === 'rss' ? root.children.find((c) => c.name === 'channel') : root;
  const entries = kids(channel, kind === 'rss' ? 'item' : root.name.replace(/feed$/, 'entry'));
  const notices = [];
  if (parsed.cut >= 0 && !parsed.more) {
    const line = text.slice(0, parsed.cut).split('\n').length;
    notices.push({ code: meter.limits.notice, rule: 'budget', path: 'feed', line, lines: text.split('\n').length - line + 1, fix: 'entries from here on are left out; import the export in parts' });
  }
  if (parsed.more) notices.push({ code: 'feed_entries_left_out', path: 'feed', fix: `a feed imports at most ${max} entries; the rest are left out` });
  if (!entries.length) return { error: { kind: 'read', message: notices.length ? 'no whole entry was read within the import\'s work limit' : 'the feed has no <item> or <entry>' } };
  try {
    fs.mkdirSync(folder, { recursive: true });
  } catch (error) {
    return { error: { kind: 'write', message: `cannot write: ${writeWords(error)}` }, output: shown(folder) };
  }
  const feedAuthor = authorOf(text, channel);
  const taken = new Map();
  const docs = [];
  for (const entry of entries) {
    const got = readEntry(text, entry, feedAuthor, taken, limits);
    if (ids) withIds(got.doc, got.notices);
    const target = path.join(folder, `${got.name}.json`);
    try {
      fs.writeFileSync(target, jsonText(got.doc));
    } catch (error) {
      return { error: { kind: 'write', message: `cannot write: ${writeWords(error)}` }, output: shown(target) };
    }
    docs.push({ output: shown(target), notices: got.notices.map((x) => ({ ...x, entry: `${got.name}.json` })) });
  }
  return { docs, notices };
}

/** `import blog.rss -o folder`: one doc per entry; 0, or 2 when the feed cannot be read or a file written. */
export function runFeed(file, output, opts, io) {
  if (output === undefined) throw new UsageError('importing a feed needs -o naming a folder');
  if (opts.check || opts.report) throw new UsageError(`${opts.check ? '--check' : '--report'} does not read a feed`);
  if (fs.existsSync(output) && !isFolder(output)) throw new UsageError('-o must name a folder when importing a feed');
  const got = importFeed(file, output, { ids: opts.ids });
  if (got.error) {
    if (opts.json) io.stdout(jsonText({ ok: false, file: shown(file), ...(got.output ? { output: got.output } : {}), error: got.error }));
    else io.stderr(`${got.output ?? shown(file)}: ${got.error.message}\n`);
    return 2;
  }
  if (opts.json) io.stdout(jsonText({ ok: true, file: shown(file), files: got.docs, notices: got.notices }));
  else {
    io.stdout(got.docs.map((d) => `${shown(file)} -> ${d.output}\n`).join(''));
    const all = [...got.notices, ...got.docs.flatMap((d) => d.notices)];
    const lines = all.map((n) => `${shown(file)}${n.entry ? `:${n.entry}` : ''}${n.line ? `:${n.line}` : ''}: ${n.code} at ${n.path}${n.fix ? `: ${n.fix}` : ''}\n`);
    if (lines.length) io.stderr(lines.join(''));
  }
  return 0;
}
