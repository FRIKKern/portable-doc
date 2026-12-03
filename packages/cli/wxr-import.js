// SPDX-License-Identifier: Apache-2.0
// `import site.xml -o folder`: a WordPress export (Tools > Export, WXR: RSS with wp:, content:, excerpt:
// and dc: fields), told from a plain feed by its <wp:wxr_version>. One doc per item of wp:post_type post or page:
//   wp:post_name (else a slug of the title)   the file, under posts/ or pages/, or drafts/ when not published
//   title                                     the doc's title
//   wp:post_date_gmt (else wp:post_date)      meta.date, ISO 8601
//   category domain="category" / "post_tag"   meta.categories / meta.tags
//   dc:creator                                meta.author
//   wp:status                                 meta.status, as written (publish, draft, pending, private, future)
//   excerpt:encoded                           meta.excerpt, its words
//   content:encoded                           the blocks, read as an HTML page is (readHtml, fromHtml's reader):
//                                             block comments (<!-- wp:paragraph -->) are comments it leaves out,
//                                             [caption] a figure, [gallery] a list of its images
// Attachments, menu items and every other kind are left out, counted in one notice; an attachment's
// wp:attachment_url is only an address a [gallery] lists as written, never fetched. The XML walk is the feed
// import's (parseFeed): every step charged on the import's one meter (import-work.js), and each item's HTML
// read on the same meter, so a huge or hostile export is cut where the work passes the budget. A DOCTYPE and
// its entities are skipped, never resolved: only &amp; &lt; &gt; &quot; &apos; and numeric references are
// read. The file is read once and nothing else is.

import fs from 'node:fs';
import path from 'node:path';
import { importMeta, meterFor, readHtml } from '@portable-doc/text';
import { slug } from './anchors.js';
import { isFolder } from './check.js';
import { MAX_ENTRIES, MAX_FEED, kid, parseFeed, unique, words } from './feed-import.js';
import { FEED_ROOT } from './import-formats.js';
import { withIds } from './import-ids.js';
import { UsageError, jsonText, readWords, writeWords } from './shared.js';
import { shown } from './words.js';

/** A .xml file whose root is <rss> and whose head (the first 64 kB) holds a <wp:wxr_version>. */
export function isWxr(file) {
  if (typeof file !== 'string' || !/\.xml$/i.test(file)) return false;
  try {
    const fd = fs.openSync(file, 'r');
    try {
      const head = Buffer.alloc(64 * 1024);
      const text = head.subarray(0, fs.readSync(fd, head, 0, head.length, 0)).toString('utf8');
      return FEED_ROOT.test(text) && text.includes('<wp:wxr_version>');
    } finally {
      fs.closeSync(fd);
    }
  } catch {
    return false;
  }
}

const squash = (s) => s.replace(/\s+/g, ' ').trim();
const attr = (s) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
// A run of text that starts a block of its own, so the paragraph pass leaves it as it is.
const BLOCKY = /^\s*(?:<(?:p|div|pre|h[1-6]|ul|ol|li|table|blockquote|figure|hr|dl)[\s/>]|\[(?:caption|gallery)\b)/i;

// Classic-editor posts have no <p>: WordPress makes one of each run of text between blank lines when it
// shows the post (wpautop). Done here only for a post with no <p> or <pre> of its own.
function paragraphs(html) {
  if (/<(?:p|pre)[\s>]/i.test(html)) return html;
  return html
    .split(/\n[ \t]*\n/)
    .map((part) => (!part.trim() || BLOCKY.test(part) ? part : `<p>${part}</p>`))
    .join('\n');
}

// [caption …]<img> or <a><img></a> and its words[/caption] as a <figure>. The text is split at each
// [/caption] and each piece searched once, so an unclosed one costs no second scan.
function captions(html) {
  const parts = html.split('[/caption]');
  return parts
    .map((part, i) => {
      const k = i === parts.length - 1 ? -1 : part.lastIndexOf('[caption');
      const end = k === -1 ? -1 : part.indexOf(']', k);
      if (end === -1) return i === parts.length - 1 ? part : `${part}[/caption]`;
      const body = part.slice(end + 1);
      const img = /<a\b[^<>]*>\s*<img\b[^<>]*>\s*<\/a>|<img\b[^<>]*>/i.exec(body);
      if (!img) return part.slice(0, k) + body;
      const said = (body.slice(0, img.index) + body.slice(img.index + img[0].length)).trim() || (/\bcaption="([^"]*)"/.exec(part.slice(k, end))?.[1] ?? '');
      return `${part.slice(0, k)}<figure>${img[0]}${said ? `<figcaption>${said}</figcaption>` : ''}</figure>`;
    })
    .join('');
}

// [gallery ids="4,5"] as a list of those attachments' images; with no ids, the images attached to the post.
function galleries(html, urls, attached) {
  return html.replace(/\[gallery\b([^[\]]*)\]/g, (_, attrs) => {
    const ids = /\bids\s*=\s*["']?([\d,\s]+)/.exec(attrs)?.[1].split(',').map((id) => id.trim()).filter(Boolean);
    const list = (ids ? ids.map((id) => urls.get(id)) : attached).filter(Boolean);
    return list.length ? `<ul>${list.map((url) => `<li><img src="${attr(url)}" alt=""></li>`).join('')}</ul>` : '';
  });
}

const WHEN = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}:\d{2})$/;
// wp:post_date_gmt as UTC; a draft's is 0000-00-00, so then wp:post_date, the site's own time.
function dateOf(item, s) {
  const gmt = WHEN.exec(words(kid(item, 'wp:post_date_gmt'), s));
  if (gmt && !gmt[1].startsWith('0000')) return `${gmt[1]}T${gmt[2]}Z`;
  const local = WHEN.exec(words(kid(item, 'wp:post_date'), s));
  return local && !local[1].startsWith('0000') ? `${local[1]}T${local[2]}` : '';
}

/**
 * A WXR export's text as { docs: [{ folder, name, doc, notices }], notices }: each doc goes to
 * `folder`/`name`.json, `name` clash-safe within its folder. { error: { kind, message } } when it is not
 * one. `publishedOnly` leaves out every item whose wp:status is not publish. Fetches nothing.
 */
export function readWxr(text, { publishedOnly = false, limits } = {}) {
  const s = typeof text === 'string' ? text : '';
  const meter = meterFor(limits);
  const { root, cut } = parseFeed(s, meter);
  const channel = root?.name === 'rss' ? kid(root, 'channel') : undefined;
  if (!kid(channel, 'wp:wxr_version')) return { error: { kind: 'read', message: 'not a WordPress export: it has no <rss><channel> holding a <wp:wxr_version>' } };
  const field = (item, name) => words(kid(item, name), s);
  const urls = new Map();
  const attached = new Map();
  const left = {};
  const kept = [];
  for (const item of channel.kids.filter((k) => k.name === 'item')) {
    const type = field(item, 'wp:post_type') || 'post';
    const status = field(item, 'wp:status') || 'publish';
    if (type === 'attachment' && field(item, 'wp:attachment_url')) {
      const url = field(item, 'wp:attachment_url');
      urls.set(field(item, 'wp:post_id'), url);
      const parent = field(item, 'wp:post_parent');
      if (!attached.has(parent)) attached.set(parent, []);
      attached.get(parent).push(url);
    }
    const why = type !== 'post' && type !== 'page' ? type : publishedOnly && status !== 'publish' ? `${status} ${type}` : '';
    if (why) left[why] = (left[why] ?? 0) + 1;
    else kept.push({ item, type, status });
  }
  const notices = [];
  if (cut) notices.push({ code: meter.limits.notice, rule: 'budget', path: 'channel', line: cut, lines: Math.max(1, s.split('\n').length - cut + 1) });
  const count = Object.values(left).reduce((a, b) => a + b, 0);
  if (count) notices.push({ code: 'wxr_items_left_out', path: 'channel', count, kinds: left, fix: `not a post or page${publishedOnly ? ', or not published' : ''}: ${Object.entries(left).map(([k, n]) => `${n} ${k}`).join(', ')}` });
  if (kept.length > MAX_ENTRIES) notices.push({ code: 'wxr_entries_left_out', path: 'channel', count: kept.length - MAX_ENTRIES, fix: `an export imports at most ${MAX_ENTRIES} posts and pages; split it` });
  const names = new Map();
  const docs = [];
  for (const { item, type, status } of kept.slice(0, MAX_ENTRIES)) {
    const folder = status === 'publish' ? `${type}s` : 'drafts';
    if (!names.has(folder)) names.set(folder, { taken: new Set(), next: new Map() });
    const title = field(item, 'title');
    const name = unique(slug(field(item, 'wp:post_name') || title).slice(0, 80).replace(/-+$/, '') || type, names.get(folder).taken, names.get(folder).next);
    const html = kid(item, 'content:encoded')?.text ?? '';
    // Past the budget an item keeps its title and meta, and its content is not read: the notice says so.
    const spent = html.trim() !== '' && !meter.spend(html.length);
    const ready = html.trim() && !spent ? galleries(captions(paragraphs(html)), urls, attached.get(field(item, 'wp:post_id')) ?? []) : '';
    const read = ready.trim() ? readHtml(ready, { wholePage: true, limits: meter }) : { blocks: [], notices: spent ? [{ code: meter.limits.notice, rule: 'budget', path: '/blocks', line: 1, lines: 1 }] : [] };
    const terms = (domain) => [...new Set(item.kids.filter((k) => k.name === 'category' && k.attrs.get('domain') === domain).map((c) => words(c, s)).filter(Boolean))];
    const meta = Object.fromEntries(
      [
        ['author', field(item, 'dc:creator')],
        ['date', dateOf(item, s)],
        ['status', status],
        ['categories', terms('category')],
        ['tags', terms('post_tag')],
        ['excerpt', squash(field(item, 'excerpt:encoded').replace(/<[^<>]*>/g, ' '))],
      ].filter(([, v]) => v.length),
    );
    docs.push({ folder, name, doc: importMeta({ ...(title ? { title } : {}), meta, blocks: read.blocks }), notices: read.notices });
  }
  return { docs, notices };
}

/** Import the export `file` into `folder`: { docs: [{ output, notices }], notices } or { error, output? }. */
export function importWxr(file, folder, { ids = false, publishedOnly = false } = {}) {
  let text;
  try {
    if (fs.statSync(file).size > MAX_FEED) return { error: { kind: 'read', message: `the export is over ${MAX_FEED} bytes; split it` } };
    text = fs.readFileSync(file, 'utf8');
  } catch (error) {
    return { error: { kind: 'read', message: readWords(error) } };
  }
  const got = readWxr(text, { publishedOnly });
  if (got.error) return got;
  const docs = [];
  for (const entry of got.docs) {
    if (ids) withIds(entry.doc, entry.notices);
    const target = path.join(folder, entry.folder, `${entry.name}.json`);
    try {
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, jsonText(entry.doc));
    } catch (error) {
      return { error: { kind: 'write', message: `cannot write: ${writeWords(error)}` }, output: shown(target) };
    }
    const at = `${entry.folder}/${entry.name}.json`;
    docs.push({ output: shown(target), notices: entry.notices.map((n) => ({ ...n, entry: at })) });
  }
  return { docs, notices: got.notices };
}

/** `import site.xml -o folder`: one doc per post and page; 0, or 2 when the export cannot be read or a file written. */
export function importWxrExport(file, output, opts, io) {
  if (output === undefined) throw new UsageError('importing a WordPress export needs -o naming a folder');
  if (opts.check || opts.report) throw new UsageError(`${opts.check ? '--check' : '--report'} does not read a WordPress export`);
  if (fs.existsSync(output) && !isFolder(output)) throw new UsageError('-o must name a folder when importing a WordPress export');
  const got = importWxr(file, output, { ids: opts.ids, publishedOnly: opts.publishedOnly === true });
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
