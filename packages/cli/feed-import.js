// SPDX-License-Identifier: Apache-2.0
// `import blog.rss -o folder`: an RSS or Atom feed, a blog's export, one doc per <item> or <entry>. The XML is
// read on one work meter (meterFor), each step charged before it is taken. Each entry's HTML is its own doc, read
// by readHtml on a meter of its own from the same limits (as each Evernote note is), so a large blog is not cut
// short; its bytes were charged on the feed's meter. Nothing is fetched: links stay text, images keep addresses.

import fs from 'node:fs';
import path from 'node:path';
import { importMeta, meterFor, readHtml } from '@portable-doc/text';
import { slug } from './anchors.js';
import { isFolder } from './check.js';
import { withIds } from './import-ids.js';
import { UsageError, jsonText, readWords, writeWords } from './shared.js';
import { shown } from './words.js';

/** The most entries one feed imports; past them the rest is left out with one feed_entries_left_out notice. */
export const MAX_ENTRIES = 10_000;
/** The largest feed file read, in bytes. */
export const MAX_FEED_BYTES = 64 * 1024 * 1024;

const ENTITY = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const point = (n) => (Number.isInteger(n) && n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : '\ufffd');
const decode = (s) => s.replace(/&(?:#x([0-9a-f]+)|#(\d+)|([a-z]+));/gi, (m, hex, dec, name) => (hex ? point(parseInt(hex, 16)) : dec ? point(Number(dec)) : ENTITY[name] ?? m));
const escape = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
// What a tag costs beyond its length: it makes or closes a node, as about 16 bytes of text cost.
const TAG_WORK = 16;
// A tag holds no < or >, so a tag that does not match stops at the next <, read from there as text.
const TAG = /<(\/?)([A-Za-z_][\w:.-]*)([^<>]*?)(\/?)>/y;
// Where each other kind of markup ends: a comment, CDATA, a processing instruction, a DOCTYPE, another <!.
const ENDS = [['<!--', '-->'], ['<![CDATA[', ']]>'], ['<?', '?>'], ['<!DOCTYPE', '>'], ['<!', '>']];

/**
 * The feed's XML `text` as a tree of { name, attrs, children, text, start, end } (text its own decoded text
 * and CDATA, start and end its inner markup's bounds, end undefined while it is open), read leniently: a
 * close with no open element of its name is skipped, and one closes the elements open inside it. Each step
 * is charged on `meter` before it is taken: text and other markup 2 + its length; a tag TAG_WORK + its
 * length + its depth, and a close also each level it looks down. So deep nesting, a huge line and many
 * repeats all reach the budget, and the read stops there, `cut` the offset. `stopAt(node, depth)` true
 * ends the read right after that start tag.
 */
export function readXml(text, meter, stopAt = () => false) {
  const root = { name: '', attrs: '', children: [], text: '', start: 0, end: text.length };
  const stack = [root];
  let i = 0;
  while (i < text.length) {
    const top = stack.at(-1);
    const lt = text.indexOf('<', i);
    if (lt !== i) {
      const end = lt < 0 ? text.length : lt;
      if (!meter.spend(2 + end - i)) return { root, cut: i };
      top.text += decode(text.slice(i, end));
      i = end;
      continue;
    }
    const kind = ENDS.find(([open]) => text.startsWith(open, i));
    if (kind) {
      const close = kind[0] === '<!DOCTYPE' && /^<!DOCTYPE[^<>[]*\[/.test(text.slice(i, i + 1024)) ? ']>' : kind[1];
      const at = text.indexOf(close, i + kind[0].length);
      const end = at < 0 ? text.length : at + close.length;
      if (!meter.spend(2 + end - i)) return { root, cut: i };
      if (kind[0] === '<![CDATA[') top.text += text.slice(i + 9, at < 0 ? end : at);
      i = end;
      continue;
    }
    TAG.lastIndex = i;
    const m = TAG.exec(text);
    const end = m ? TAG.lastIndex : i + 1;
    if (!meter.spend(TAG_WORK + end - i + stack.length)) return { root, cut: i };
    i = end;
    if (!m) top.text += '<';
    else if (m[1]) {
      let n = stack.length - 1;
      while (n > 0 && stack[n].name !== m[2]) n--;
      if (!meter.spend(stack.length - n)) return { root, cut: lt };
      if (n > 0) for (const node of stack.splice(n)) node.end ??= lt;
    } else {
      const node = { name: m[2], attrs: m[3], children: [], text: '', start: end, end: m[4] ? end : undefined };
      top.children.push(node);
      if (stopAt(node, stack.length)) return { root };
      if (!m[4]) stack.push(node);
    }
  }
  return { root };
}

const local = (name) => name.slice(name.indexOf(':') + 1);
const kids = (node, names) => node?.children.filter((c) => names.includes(c.name)) ?? [];
/** The first child named as `names` lists, in that order of preference. */
const kid = (node, names) => names.map((name) => node?.children.find((c) => c.name === name)).find(Boolean);
const attr = (node, key) => {
  const m = new RegExp(`(?:^|\\s)${key}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`).exec(node?.attrs ?? '');
  return m ? decode(m[1] ?? m[2]) : undefined;
};
const raw = (text, node) => (node.end === undefined ? '' : text.slice(node.start, node.end));
/** An element's words: its text, its markup taken out when its type says it holds HTML or XHTML. */
function plain(text, node) {
  if (!node) return '';
  const type = attr(node, 'type');
  const said = type === 'xhtml' ? decode(raw(text, node).replace(/<[^<>]*>/g, '')) : type === 'html' ? decode(node.text.replace(/<[^<>]*>/g, '')) : node.text;
  return said.replace(/\s+/g, ' ').trim();
}
/** An entry's content as HTML: RSS content:encoded, else Atom content (not one at a src) or summary, else RSS description. */
function contentHtml(text, entry) {
  const node = kid(entry, ['content:encoded']) ?? kids(entry, ['content']).find((c) => attr(c, 'src') === undefined) ?? kid(entry, ['summary', 'description']);
  if (!node) return '';
  if (node.name === 'content:encoded' || node.name === 'description') return node.text;
  const type = attr(node, 'type') ?? 'text';
  if (type === 'xhtml') return raw(text, node);
  if (type === 'html' || type === 'text/html') return node.text;
  return node.text.trim().split(/\n\s*\n/).map((p) => `<p>${escape(p.trim())}</p>`).join('');
}
/** A date in any form Date reads (RFC 822 pubDate, ISO 8601) as ISO 8601 in UTC, else undefined. */
const isoOf = (s) => (s && !Number.isNaN(Date.parse(s)) ? new Date(Date.parse(s)).toISOString().replace('.000Z', 'Z') : undefined);

/** `base`, else `base-2`, `base-3`... the first `taken` lacks (any case), added to it; `next` keeps each base's count, so a run of clashes costs no rescan. */
function unique(base, taken, next) {
  const key = base.toLowerCase();
  let n = next.get(key) ?? 2;
  let name = base;
  while (taken.has(name.toLowerCase())) name = `${base}-${n++}`;
  next.set(key, n);
  taken.add(name.toLowerCase());
  return name;
}

/** One <item> or <entry> as { name, doc, notices }: its doc named from its slug (WordPress wp:post_name) or title. */
function readEntry(text, entry, feedAuthor, names, limits) {
  const title = plain(text, kid(entry, ['title']));
  const base = (slug(plain(text, kid(entry, ['wp:post_name']))) || slug(title) || 'entry').slice(0, 80).replace(/-+$/, '') || 'entry';
  const name = unique(base, names.taken, names.next);
  const read = readHtml(contentHtml(text, entry), { wholePage: true, limits: meterFor(limits) });
  const link = kids(entry, ['link']).find((l) => (attr(l, 'rel') ?? 'alternate') === 'alternate');
  const author = plain(text, kid(kid(entry, ['author']), ['name']) ?? kid(entry, ['dc:creator', 'author']));
  const tags = [...new Set(kids(entry, ['category']).map((c) => (attr(c, 'term') ?? c.text).trim()).filter(Boolean))];
  const meta = Object.fromEntries([
    ['author', author || feedAuthor || undefined],
    ['tags', tags.length ? tags : undefined],
    ['date', isoOf(plain(text, kid(entry, ['pubDate', 'published', 'dc:date', 'updated'])))],
    ['source', (link && (attr(link, 'href') ?? link.text).trim()) || undefined],
  ].filter(([, v]) => v !== undefined));
  const doc = importMeta({ ...(title ? { title } : {}), ...(Object.keys(meta).length ? { meta } : {}), blocks: read.blocks });
  return { name, doc, notices: read.notices };
}

/** The name of the root element of the XML file `file` (read from its first 64 kB), or '' when it has none. */
export function feedRoot(file) {
  const bytes = Buffer.alloc(65536);
  let fd;
  try {
    fd = fs.openSync(file, 'r');
    const head = bytes.subarray(0, fs.readSync(fd, bytes, 0, bytes.length, 0)).toString('utf8').replace(/^\uFEFF/, '');
    return readXml(head, meterFor(), () => true).root.children[0]?.name ?? '';
  } catch {
    return '';
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
  }
}

/** A .rss or .atom file, or a .xml file whose root is <rss> or <feed> (a Confluence page's is neither). */
export const isFeed = (file) => typeof file === 'string' && (/\.(?:rss|atom)$/i.test(file) || (/\.xml$/i.test(file) && ['rss', 'feed'].includes(local(feedRoot(file)))));

/**
 * Import the feed `file` into `folder`, one doc per entry: { docs: [{ output, notices }], notices } or
 * { error: { kind, message }, output? }. `limits` are the work meter's (import-work.js), `max` the most entries.
 */
export function importFeed(file, folder, { ids = false, limits, max = MAX_ENTRIES } = {}) {
  let text;
  try {
    if (fs.statSync(file).size > MAX_FEED_BYTES) return { error: { kind: 'read', message: `the feed is over ${MAX_FEED_BYTES} bytes; split the export` } };
    text = fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '');
  } catch (error) {
    return { error: { kind: 'read', message: readWords(error) } };
  }
  const meter = meterFor(limits);
  let seen = 0;
  const { root, cut } = readXml(text, meter, (node, depth) => ['item', 'entry'].includes(local(node.name)) && depth <= 3 && ++seen > max);
  const top = root.children[0];
  const kind = local(top?.name ?? '');
  if (kind !== 'rss' && kind !== 'feed') return { error: { kind: 'read', message: `not an RSS or Atom feed: its root is ${top ? `<${top.name}>` : 'missing'}, not <rss> or <feed>` } };
  const home = kind === 'rss' ? kid(top, ['channel']) : top;
  const entries = kids(home, [kind === 'rss' ? 'item' : 'entry']).filter((e) => e.end !== undefined).slice(0, max);
  const notices = [];
  if (cut !== undefined) {
    const line = text.slice(0, cut).split('\n').length;
    notices.push({ code: meter.limits.notice, rule: 'budget', path: 'feed', line, lines: Math.max(1, text.split('\n').length - line + 1), fix: 'the feed passed the import work budget here; the entries from here on are left out' });
  }
  if (seen > max) notices.push({ code: 'feed_entries_left_out', path: 'feed', fix: `a feed imports at most ${max} entries; split the export` });
  if (!entries.length) return { error: { kind: 'read', message: cut === undefined ? `no <${kind === 'rss' ? 'item' : 'entry'}> in the feed` : 'the feed passed the import work budget before its first entry ended' } };
  const feedAuthor = kind === 'feed' ? plain(text, kid(kid(top, ['author']), ['name'])) : '';
  try {
    fs.mkdirSync(folder, { recursive: true });
  } catch (error) {
    return { error: { kind: 'write', message: `cannot write: ${writeWords(error)}` }, output: shown(folder) };
  }
  const names = { taken: new Set(), next: new Map() };
  const docs = [];
  for (const entry of entries) {
    const got = readEntry(text, entry, feedAuthor, names, meter.limits);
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
  if (output === undefined) throw new UsageError('importing an RSS or Atom feed needs -o naming a folder');
  if (opts.check || opts.report) throw new UsageError(`${opts.check ? '--check' : '--report'} does not read a feed`);
  if (fs.existsSync(output) && !isFolder(output)) throw new UsageError('-o must name a folder when importing a feed');
  const got = importFeed(file, output, { ids: opts.ids });
  if (got.error) {
    if (opts.json) io.stdout(jsonText({ ok: false, file: shown(file), ...(got.output ? { output: got.output } : {}), error: got.error }));
    else io.stderr(`${got.output ?? shown(file)}: ${got.error.message}\n`);
    return 2;
  }
  if (opts.json) {
    io.stdout(jsonText({ ok: true, file: shown(file), files: got.docs, notices: got.notices }));
    return 0;
  }
  io.stdout(got.docs.map((d) => `${shown(file)} -> ${d.output}\n`).join(''));
  const all = [...got.notices, ...got.docs.flatMap((d) => d.notices)];
  if (all.length) io.stderr(all.map((n) => `${shown(file)}${n.entry ? `:${n.entry}` : ''}${n.line ? `:${n.line}` : ''}: ${n.code} at ${n.path}${n.fix ? `: ${n.fix}` : ''}\n`).join(''));
  return 0;
}
