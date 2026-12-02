// SPDX-License-Identifier: Apache-2.0
// `import blog.rss -o folder`: an RSS or Atom feed, a blog's export, one doc per <item> or <entry>. Every
// step of the read is charged on the import's one work meter (packages/text/import-work.js), and each
// entry's HTML is read by readHtml on that same meter, so a hostile feed stops at the budget. Nothing
// is fetched: links stay text and images keep their addresses as written.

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
// What a tag costs beyond its length, once per level it sits at: it makes a node, as about 16 bytes of text cost.
const TAG_WORK = 16;
const TAG = /<(\/?)([A-Za-z_][\w:.-]*)([^<>]*?)(\/?)>/y;
// Where each kind of markup ends: a comment, CDATA, a processing instruction, a DOCTYPE (with its [subset]).
const ENDS = [['<!--', '-->'], ['<![CDATA[', ']]>'], ['<?', '?>'], ['<!DOCTYPE', '>'], ['<!', '>']];

/**
 * The feed's XML `text` as a tree of { name, attrs, children, text, start, end } (text its own decoded
 * text and CDATA, start and end its inner markup's bounds), read leniently: an unmatched close is
 * skipped and one closes the elements open inside it. Each step is charged on `meter` before it is
 * taken: text and markup 2 + its length, a tag its depth × (TAG_WORK + its length), as it makes a
 * node, a close looks down the open elements and an entry's HTML is read again per level; so deep
 * nesting, a huge line and many repeats all reach the budget, and the read stops there, `cut` the
 * offset. `stopAt(node, depth)` true ends the read after a start tag.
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
      const at = text.indexOf(close, i);
      const end = at < 0 ? text.length : at + close.length;
      if (!meter.spend(2 + end - i)) return { root, cut: i };
      if (kind[0] === '<![CDATA[') top.text += text.slice(i + 9, at < 0 ? end : at);
      i = end;
      continue;
    }
    TAG.lastIndex = i;
    const m = TAG.exec(text);
    const end = m ? TAG.lastIndex : i + 1;
    if (!meter.spend(stack.length * (TAG_WORK + end - i))) return { root, cut: i };
    i = end;
    if (!m) top.text += '<';
    else if (m[1]) {
      let n = stack.length - 1;
      while (n > 0 && stack[n].name !== m[2]) n--;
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
const kid = (node, names) => kids(node, names)[0];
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
/** An entry's content as HTML: RSS content:encoded, else Atom content or summary, else RSS description. */
function contentHtml(text, entry) {
  const node = kid(entry, ['content:encoded']) ?? kids(entry, ['content']).find((c) => attr(c, 'src') === undefined) ?? kid(entry, ['summary', 'description']);
  if (!node) return '';
  if (node.name === 'content:encoded' || node.name === 'description') return node.text;
  const type = attr(node, 'type') ?? 'text';
  if (type === 'xhtml') return raw(text, node);
  if (type === 'html' || type === 'text/html') return node.text;
  return node.text.trim().split(/\n\s*\n/).map((p) => `<p>${escape(p.trim())}</p>`).join('');
}
const isoOf = (s) => {
  const t = Date.parse(s.trim());
  return s.trim() && !Number.isNaN(t) ? new Date(t).toISOString().replace('.000Z', 'Z') : undefined;
};

/** `base`, else `base-2`, `base-3`… the first `taken` lacks (any case), added to it. */
function unique(base, taken) {
  let name = base;
  for (let n = 2; taken.has(name.toLowerCase()); n++) name = `${base}-${n}`;
  taken.add(name.toLowerCase());
  return name;
}

/** One <item> or <entry> as { name, doc, notices }. */
function readEntry(text, entry, feedAuthor, taken, meter) {
  const title = plain(text, kid(entry, ['title']));
  const base = (slug(plain(text, kid(entry, ['wp:post_name']))) || slug(title) || 'entry').slice(0, 80).replace(/-+$/, '') || 'entry';
  const name = unique(base, taken);
  const read = readHtml(contentHtml(text, entry), { wholePage: true, limits: meter });
  const link = kids(entry, ['link']).find((l) => (attr(l, 'rel') ?? 'alternate') === 'alternate');
  const atomAuthor = kid(kid(entry, ['author']), ['name']);
  const tags = [...new Set(kids(entry, ['category']).map((c) => (attr(c, 'term') ?? c.text).trim()).filter(Boolean))];
  const meta = Object.fromEntries([
    ['author', plain(text, atomAuthor ?? kid(entry, ['dc:creator', 'author'])) || feedAuthor || undefined],
    ['tags', tags.length ? tags : undefined],
    ['date', isoOf(plain(text, kid(entry, ['pubDate', 'dc:date', 'published', 'updated'])))],
    ['source', (link && (attr(link, 'href') ?? link.text).trim()) || undefined],
  ].filter(([, v]) => v !== undefined));
  const doc = importMeta({ ...(title ? { title } : {}), ...(Object.keys(meta).length ? { meta } : {}), blocks: read.blocks });
  return { name, doc, notices: read.notices };
}

/** The name of the root element of the XML file `file` (read from its first 64 kB), or '' when it has none. */
export function feedRoot(file) {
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
  return readXml(head.replace(/^\uFEFF/, ''), meterFor(), () => true).root.children[0]?.name ?? '';
}

/** A .rss or .atom file, or a .xml file whose root is <rss> or <feed>. */
export const isFeed = (file) => typeof file === 'string' && (/\.(?:rss|atom)$/i.test(file) || (/\.xml$/i.test(file) && ['rss', 'feed'].includes(local(feedRoot(file)))));

/**
 * Import the feed `file` into `folder`, one doc per entry: { docs: [{ output, notices }], notices } or
 * { error: { kind, message }, output? }. `limits` are the work meter's (import-work.js), `max` the most entries.
 */
export function importFeed(file, folder, { ids = false, limits, max = MAX_ENTRIES } = {}) {
  let text;
  try {
    if (fs.statSync(file).size > MAX_FEED_BYTES) return { error: { kind: 'read', message: `the feed is over ${MAX_FEED_BYTES} bytes` } };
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
    notices.push({ code: meter.limits.notice, rule: 'budget', path: 'feed', line, lines: Math.max(1, text.split('\n').length - line + 1), fix: 'the feed passed the import work budget here; the entries after it are left out' });
  }
  if (seen > max) notices.push({ code: 'feed_entries_left_out', path: 'feed', fix: `a feed imports at most ${max} entries; split the export` });
  if (!entries.length) return { error: { kind: 'read', message: cut === undefined ? `no <${kind === 'rss' ? 'item' : 'entry'}> in the feed` : 'the feed passed the import work budget before its first entry ended' } };
  const feedAuthor = kind === 'feed' ? plain(text, kid(kid(top, ['author']), ['name'])) : '';
  try {
    fs.mkdirSync(folder, { recursive: true });
  } catch (error) {
    return { error: { kind: 'write', message: `cannot write: ${writeWords(error)}` }, output: shown(folder) };
  }
  const taken = new Set();
  const docs = [];
  for (const entry of entries) {
    const got = readEntry(text, entry, feedAuthor, taken, meter);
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
  if (opts.json) io.stdout(jsonText({ ok: true, file: shown(file), files: got.docs, notices: got.notices }));
  else {
    io.stdout(got.docs.map((d) => `${shown(file)} -> ${d.output}\n`).join(''));
    const all = [...got.notices, ...got.docs.flatMap((d) => d.notices)];
    if (all.length) io.stderr(all.map((n) => `${shown(file)}${n.entry ? `:${n.entry}` : ''}${n.line ? `:${n.line}` : ''}: ${n.code} at ${n.path}${n.fix ? `: ${n.fix}` : ''}\n`).join(''));
  }
  return 0;
}
