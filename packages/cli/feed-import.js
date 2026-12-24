// SPDX-License-Identifier: Apache-2.0
// `import blog.rss -o folder`: a saved RSS or Atom feed (a blog's export), one doc per <item> or <entry>.
//   <title>                                   the doc's title
//   pubDate, published, updated, dc:date      meta.date, ISO 8601
//   author, dc:creator, Atom <author><name>   meta.author (an Atom entry without one takes the feed's)
//   category (its text, or Atom's term)       meta.tags
//   link (Atom's alternate href), guid        meta.source, kept as text, never fetched
//   content:encoded, content, description,    the blocks, read as HTML by readHtml; images keep
//   summary                                   their addresses as written, never downloaded
// The file is read once and nothing else is: no address is fetched, no other file opened. Each step
// of the parse (a tag and the text before it) is charged on the import's one meter (import-work.js) by
// its bytes times its depth, and each entry's HTML is read on the same meter, so a deep, huge or
// repetitive feed is cut where the work passes the budget, with the meter's notice.

import fs from 'node:fs';
import path from 'node:path';
import { importMeta, meterFor, readHtml } from '@portable-doc/text';
import { slug } from './anchors.js';
import { isFolder } from './check.js';
import { FEED_ROOT } from './import-kit.js';
import { withIds } from './import-ids.js';
import { UsageError, jsonText, readWords, writeWords } from './shared.js';
import { shown } from './words.js';

/** The most entries one feed imports; past it the rest are left out with one notice. */
export const MAX_ENTRIES = 10_000;
/** The largest feed file read, in bytes. */
export const MAX_FEED = 256 * 1024 * 1024;

/** A .rss or .atom file, or a .xml one whose root element is <rss> or <feed> (a Confluence page is not). */
export function isFeed(file) {
  if (typeof file !== 'string') return false;
  if (/\.(?:rss|atom)$/i.test(file)) return true;
  if (!/\.xml$/i.test(file)) return false;
  try {
    const fd = fs.openSync(file, 'r');
    try {
      const head = Buffer.alloc(4096);
      return FEED_ROOT.test(head.subarray(0, fs.readSync(fd, head, 0, head.length, 0)).toString('utf8'));
    } finally {
      fs.closeSync(fd);
    }
  } catch {
    return false;
  }
}

const ENTITY = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const point = (n) => (Number.isInteger(n) && n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : '�');
const decode = (s) => s.replace(/&(?:#x([0-9a-f]+)|#(\d+)|(amp|lt|gt|quot|apos));/gi, (m, hex, dec, name) => (hex ? point(parseInt(hex, 16)) : dec ? point(Number(dec)) : ENTITY[name.toLowerCase()]));
const escape = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const NAME = /<(\/?)([A-Za-z_][\w.:-]*)/y;
// A tag's name="value" and name='value' pairs, as /([A-Za-z_][\w.:-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g finds
// them, in one walk: the regex tried again from each letter of a name that no = and quote follow, so a long
// run of name letters (or an unclosed value full of them) took time squared in its length. Every start
// inside the run ends at the same place and fails the same way, so the walk goes on after the run.
const nameStart = (c) => (c >= 65 && c <= 90) || (c >= 97 && c <= 122) || c === 95;
const nameChar = (c) => nameStart(c) || (c >= 48 && c <= 58) || c === 45 || c === 46; // 0-9 :, - .
const SPACE = /\s/;
function attrsOf(t) {
  const out = [];
  let p = 0;
  while (p < t.length) {
    if (!nameStart(t.charCodeAt(p))) {
      p++;
      continue;
    }
    let q = p + 1;
    while (q < t.length && nameChar(t.charCodeAt(q))) q++;
    let r = q;
    while (r < t.length && SPACE.test(t[r])) r++;
    if (t[r] === '=') {
      r++;
      while (r < t.length && SPACE.test(t[r])) r++;
      const quote = t[r];
      const close = quote === '"' || quote === "'" ? t.indexOf(quote, r + 1) : -1;
      if (close !== -1) {
        out.push([t.slice(p, q), t.slice(r + 1, close)]);
        p = close + 1;
        continue;
      }
    }
    p = q;
  }
  return out;
}

/**
 * The feed's elements as a tree, { root, cut }: each element { name (lowercased), attrs, kids, text,
 * from, to }, `text` its own text and CDATA decoded, `from`..`to` its inner markup in `s` (one left open
 * ends where the element around it closes, else at the end of `s`). `cut` the line (from 1) where the
 * meter ran out, else 0. A root other than <rss> or <feed> stops the read.
 * The one loop, every step charged on `meter`.
 */
export function parseFeed(s, meter) {
  const top = { name: '#doc', attrs: new Map(), kids: [], text: '', from: 0, to: s.length };
  const stack = [top];
  // How many open elements have each name: a closing tag none of them has is passed over without a walk
  // down the stack (n of them under n open elements took a square).
  const open = new Map();
  let cut = 0;
  let i = 0;
  while (i < s.length) {
    const lt = s.indexOf('<', i);
    let end = lt === -1 ? s.length : lt;
    if (lt !== -1) {
      const close = s.startsWith('<![CDATA[', lt) ? ']]>' : s.startsWith('<!--', lt) ? '-->' : '';
      if (close) {
        const at = s.indexOf(close, lt + 1);
        end = at === -1 ? s.length : at + close.length;
      } else {
        // A tag ends at its first > outside quotes; the scan never goes past what the budget has left.
        const limit = Math.min(s.length, lt + 1 + Math.max(0, meter.limits.budget - meter.spent));
        let j = lt + 1;
        for (let q = ''; j < limit && (q || s[j] !== '>'); j++) if (q ? s[j] === q : s[j] === '"' || s[j] === "'") q = q ? '' : s[j];
        end = Math.min(j + 1, s.length);
      }
    }
    // The step's work: its bytes, once for each element it sits in and once at the top.
    if (!meter.spend(stack.length * (end - i + 2))) {
      cut = s.slice(0, i).split('\n').length;
      break;
    }
    const here = stack.at(-1);
    here.text += decode(s.slice(i, lt === -1 ? s.length : lt));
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
      const k = open.get(name) ? stack.findLastIndex((e) => e.name === name) : -1;
      if (k > 0) {
        // The element ends here, and so does each one left open inside it: kept to the end of `s`, each of
        // n misnested <title type="xhtml"> read the rest of the feed as its words (a square, in time and size).
        for (let e = stack.length - 1; e >= k; e--) {
          stack[e].to = lt;
          open.set(stack[e].name, open.get(stack[e].name) - 1);
        }
        stack.length = k;
      }
      if (stack.length === 1) break; // the root closed
      continue;
    }
    const attrs = new Map(attrsOf(tag.slice(NAME.lastIndex)).map(([key, value]) => [key.toLowerCase(), decode(value)]));
    const node = { name, attrs, kids: [], text: '', from: end, to: s.length };
    here.kids.push(node);
    if (stack.length === 1 && name !== 'rss' && name !== 'feed') break;
    if (!/\/\s*>$/.test(tag)) {
      stack.push(node);
      open.set(name, (open.get(name) ?? 0) + 1);
    } else node.to = end;
  }
  return { root: top.kids[0] ?? null, cut };
}

export const kid = (node, ...names) => {
  for (const name of names) {
    const found = node?.kids.find((k) => k.name === name);
    if (found) return found;
  }
  return undefined;
};
// The meter's notice where the parse ran out, the shape readMarkdown's budget notice has.
const budgetNotice = (meter, path, line, lines) => ({ code: meter.limits.notice, rule: 'budget', path, line, lines: Math.max(1, lines) });
const squash = (s) => s.replace(/\s+/g, ' ').trim();
// The name without the dashes at its end, walked back once: /-+$/ tried again from each dash of a run
// (the name is at most 80 long here, so it never cost much, but no square is left in the file).
const dashless = (s) => {
  let end = s.length;
  while (end > 0 && s.charCodeAt(end - 1) === 45) end--;
  return s.slice(0, end);
};
// An element's words: its own text, or for Atom's type="html" and "xhtml" the text its markup holds.
export function words(node, s) {
  if (!node) return '';
  const type = (node.attrs.get('type') ?? '').toLowerCase();
  if (type === 'xhtml') return squash(decode(s.slice(node.from, node.to).replace(/<[^<>]*>/g, ' ')));
  return squash(type === 'html' ? decode(node.text.replace(/<[^<>]*>/g, ' ')) : node.text);
}
// An entry's HTML: RSS's content:encoded or description, Atom's content or summary (xhtml as written, text escaped).
function htmlOf(entry, s) {
  const node = kid(entry, 'content:encoded', 'content', 'description', 'summary');
  if (!node || node.attrs.has('src')) return '';
  const type = (node.attrs.get('type') ?? '').toLowerCase();
  if (type === 'xhtml') return s.slice(node.from, node.to);
  if (type === 'text' || type === 'text/plain') return `<p>${escape(node.text)}</p>`;
  return node.text;
}
// An RSS author is often "mail@example.com (Name)": the name.
const person = (said) => /\(([^()]+)\)\s*$/.exec(said)?.[1].trim() || said;
// `feedName` is the words of the feed's own Atom <author><name>, read once, not once per entry (10,000
// entries without an author each read a long one again: a square), or undefined when it has none.
function authorOf(entry, feedName, s) {
  const own = kid(entry, 'author');
  if (own ? own.kids.length : feedName !== undefined) return own ? words(kid(own, 'name'), s) : feedName;
  return person(words(kid(entry, 'dc:creator', 'author'), s));
}
function dateOf(entry, s) {
  const said = words(kid(entry, 'pubdate', 'published', 'updated', 'dc:date'), s);
  if (!said || /^\d{4}-\d{2}-\d{2}/.test(said)) return said;
  const t = Date.parse(said);
  return Number.isNaN(t) ? said : new Date(t).toISOString().replace('.000Z', 'Z');
}
function sourceOf(entry, s) {
  const links = entry.kids.filter((k) => k.name === 'link');
  const atom = links.find((l) => l.attrs.has('href') && ['', 'alternate'].includes(l.attrs.get('rel') ?? ''));
  if (atom) return squash(atom.attrs.get('href'));
  const rss = links.map((l) => words(l, s)).find(Boolean);
  if (rss) return rss;
  const guid = kid(entry, 'guid');
  return guid && guid.attrs.get('ispermalink') !== 'false' && /^https?:\/\//i.test(words(guid, s)) ? words(guid, s) : '';
}

/**
 * `base`, else `base-2`, `base-3`… the first `taken` lacks (any case), added to it. `next` keeps each
 * base's next suffix to try, so 10,000 entries of one title cost one step each, not one per clash.
 */
export function unique(base, taken, next) {
  const key = base.toLowerCase();
  let n = next.get(key) ?? 1;
  let name = n === 1 ? base : `${base}-${n}`;
  while (taken.has(name.toLowerCase())) name = `${base}-${++n}`;
  next.set(key, n + 1);
  taken.add(name.toLowerCase());
  return name;
}

/**
 * A feed's text as { docs: [{ name, doc, notices }], notices } (each doc named `name`.json, a slug of its
 * slug or title, clash-safe), or { error: { kind, message } } for a root other than <rss> or <feed>, or no
 * entry. `limits` are readMarkdown's; the parse and every entry's HTML draw on one meter. Fetches nothing.
 */
export function readFeed(text, limits) {
  const s = typeof text === 'string' ? text : '';
  const meter = meterFor(limits);
  const { root, cut } = parseFeed(s, meter);
  if (!root || (root.name !== 'rss' && root.name !== 'feed')) {
    return { error: { kind: 'read', message: root ? `not an RSS or Atom feed: its root element is ${/^html$/i.test(root.name) ? '<html>' : 'another'}, not <rss> or <feed>` : 'not an RSS or Atom feed: it has no <rss> or <feed> root element' } };
  }
  const feed = root.name === 'rss' ? kid(root, 'channel') : root;
  const entries = (feed?.kids ?? []).filter((k) => k.name === (root.name === 'rss' ? 'item' : 'entry'));
  if (!entries.length) return { error: { kind: 'read', message: `the feed has no <${root.name === 'rss' ? 'item' : 'entry'}>: nothing to import` } };
  const notices = [];
  if (cut) notices.push(budgetNotice(meter, 'feed', cut, s.split('\n').length - cut + 1));
  if (entries.length > MAX_ENTRIES) notices.push({ code: 'feed_entries_left_out', path: 'feed', count: entries.length - MAX_ENTRIES, fix: `a feed imports at most ${MAX_ENTRIES} entries; split the export` });
  const taken = new Set();
  const next = new Map();
  const feedAuthor = kid(feed, 'author');
  const feedName = feedAuthor?.kids.length ? words(kid(feedAuthor, 'name'), s) : undefined;
  const docs = entries.slice(0, MAX_ENTRIES).map((entry) => {
    const title = words(kid(entry, 'title'), s);
    const name = unique(dashless(slug(words(kid(entry, 'wp:post_name'), s) || title).slice(0, 80)) || 'entry', taken, next);
    const html = htmlOf(entry, s);
    const read = html.trim() ? readHtml(html, { wholePage: true, limits: meter }) : { blocks: [], notices: [] };
    const tags = [...new Set(entry.kids.filter((k) => k.name === 'category').map((c) => squash(c.attrs.get('term') ?? '') || words(c, s)).filter(Boolean))];
    const meta = Object.fromEntries(
      [
        ['author', authorOf(entry, feedName, s)],
        ['date', dateOf(entry, s)],
        ['tags', tags.length ? tags : ''],
        ['source', sourceOf(entry, s)],
      ].filter(([, v]) => v),
    );
    const doc = importMeta({ ...(title ? { title } : {}), ...(Object.keys(meta).length ? { meta } : {}), blocks: read.blocks });
    return { name, doc, notices: read.notices };
  });
  return { docs, notices };
}

/** Import the feed `file` into `folder`: { docs: [{ output, notices }], notices } or { error, output? }. */
export function importFeed(file, folder, { ids = false } = {}) {
  let text;
  try {
    if (fs.statSync(file).size > MAX_FEED) return { error: { kind: 'read', message: `the feed is over ${MAX_FEED} bytes; split the export` } };
    text = fs.readFileSync(file, 'utf8');
  } catch (error) {
    return { error: { kind: 'read', message: readWords(error) } };
  }
  const got = readFeed(text);
  if (got.error) return got;
  try {
    fs.mkdirSync(folder, { recursive: true });
  } catch (error) {
    return { error: { kind: 'write', message: `cannot write: ${writeWords(error)}` }, output: shown(folder) };
  }
  const docs = [];
  for (const entry of got.docs) {
    if (ids) withIds(entry.doc, entry.notices);
    const target = path.join(folder, `${entry.name}.json`);
    try {
      fs.writeFileSync(target, jsonText(entry.doc));
    } catch (error) {
      return { error: { kind: 'write', message: `cannot write: ${writeWords(error)}` }, output: shown(target) };
    }
    docs.push({ output: shown(target), notices: entry.notices.map((n) => ({ ...n, entry: `${entry.name}.json` })) });
  }
  return { docs, notices: got.notices };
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
