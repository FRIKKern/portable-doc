// SPDX-License-Identifier: Apache-2.0
// `portable-doc feed`: a folder of dated docs, a blog or changelog, as an Atom feed or a JSON Feed.

import fs from 'node:fs';
import path from 'node:path';
import { toExcerpt, toPlainText } from '@portable-doc/text';
import { isHeading } from '../block-walk.js';
import { isFolder, jsonFiles } from '../check.js';
import { UsageError, isRenderable, jsonText, load, parseArgs, renderHtml, sameFile, writeWords } from '../shared.js';
import { shown } from '../words.js';

export const order = 7.67;
export const synopsis = '<folder> --base-url <url>';
export const summary = 'write an Atom feed or a JSON Feed of the dated docs in a folder, newest first';
export const usage = `Usage: portable-doc feed <folder> --base-url <url> [-o out] [--format atom|json] [--title T] [--author A] [--limit N] [--ext .html] [--content]

Each .json doc under the folder is one entry, newest first (then by path): its title (else its first
heading, else its file name), meta.date or meta.published as the date, meta.updated as when it
changed, a 160-character excerpt as the summary and a link to its path under --base-url with .json
replaced by --ext. A doc with meta.draft true is left out; so is one with no ISO date, named on stderr.
  --base-url <url>   the http or https address the pages live under (required)
  -o, --output <f>   the file to write (stdout when not given); inside the folder it is not read as a doc
  --format <f>       atom (the default, Atom 1.0) or json (JSON Feed 1.1)
  --title <T>        the feed's title (the folder's name when not given)
  --author <A>       the feed's author (the title when not given)
  --limit N          at most N entries, the newest
  --ext <e>          what replaces .json in each link: .html (the default), another .ext or /
  --content          add each doc's rendered HTML as the entry's content
Exit: 0 written (undated docs only named), 2 usage error, unreadable file, bad JSON, not a doc,
--content before @portable-doc/react is built, or an output that cannot be written.`;

export const flags = { '--base-url': 'baseUrl=', '--output': 'output=', '-o': 'output=', '--format': 'format=', '--title': 'title=', '--author': 'author=', '--limit': 'limit=', '--ext': 'ext=', '--content': 'content' };

/** Text safe in XML content and attributes: & < > " ' escaped, characters XML forbids dropped. */
const xml = (s) =>
  String(s)
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');

const ISO = /^(\d{4}-\d{2}-\d{2})(?:T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2}))?$/;

/** An ISO date or date-time as RFC 3339 in UTC (a bare 2026-12-01 is midnight UTC), or null. */
export function isoOf(value) {
  if (typeof value !== 'string') return null;
  const m = value.trim().match(ISO);
  if (!m) return null;
  const t = Date.parse(m[0] === m[1] ? `${m[1]}T00:00:00Z` : m[0]);
  if (Number.isNaN(t)) return null;
  const out = new Date(t).toISOString().replace('.000Z', 'Z');
  // 2026-02-31 parses to March; the day as written must be the day it means.
  return m[0] === m[1] && out.slice(0, 10) !== m[1] ? null : out;
}

const isMap = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

/** Why a doc is not an entry, as feed says it after the file's name (a draft is said only by the MCP feed tool). */
export const LEFT_OUT = { draft: 'meta.draft is true, left out of the feed', undated: 'no meta.date or meta.published as an ISO date, left out of the feed' };

/** What --ext may be: an extension such as .html, or / for folder-style addresses. */
export const EXT = /^(?:(?:\.[A-Za-z0-9_-]+)+|\/)$/;

/** The address the pages live under as the feed's root (no query or hash, its path ending in /), or null when it is not http or https. */
export function feedRoot(baseUrl) {
  let url;
  try {
    url = new URL(baseUrl);
  } catch {
    return null;
  }
  if (!['http:', 'https:'].includes(url.protocol)) return null;
  url.search = '';
  url.hash = '';
  if (!url.pathname.endsWith('/')) url.pathname += '/';
  return url;
}

export function titleOf(doc, file) {
  if (isMap(doc) && typeof doc.title === 'string' && doc.title.trim()) return doc.title.trim();
  const blocks = Array.isArray(doc) ? doc : doc.blocks;
  const head = blocks.find((b) => isMap(b) && typeof b.type === 'string' && isHeading(b));
  const text = head ? toPlainText([head]).trim() : '';
  return text || path.basename(file).replace(/\.json$/i, '');
}

/** The checked flags: { root, format, limit, ext }, or a UsageError. */
function options(files, opts) {
  if (files.length !== 1) throw new UsageError('give one folder of docs');
  if (files[0] === '-' || !isFolder(files[0])) throw new UsageError(`${shown(files[0])} is not a folder; feed reads a folder of docs`);
  if (opts.baseUrl === undefined) throw new UsageError('give the address the pages live under with --base-url https://…');
  const url = feedRoot(opts.baseUrl);
  if (!url) throw new UsageError(`--base-url must be an http or https address, not ${shown(opts.baseUrl)}`);
  const format = opts.format ?? 'atom';
  if (!['atom', 'json'].includes(format)) throw new UsageError(`--format is atom or json, not ${shown(format)}`);
  const limit = opts.limit === undefined ? Infinity : /^[0-9]+$/.test(opts.limit) && Number(opts.limit) >= 1 ? Number(opts.limit) : NaN;
  if (Number.isNaN(limit)) throw new UsageError('--limit must be a whole number, 1 or more');
  const ext = opts.ext ?? '.html';
  if (!EXT.test(ext)) throw new UsageError(`--ext is an extension such as .html, or /, not ${shown(ext)}`);
  return { folder: files[0], root: url, format, limit, ext };
}

function atom(feed) {
  const entries = feed.entries.map(
    (e) => `  <entry>
    <title>${xml(e.title)}</title>
    <id>${xml(e.id)}</id>
    <link rel="alternate" href="${xml(e.url)}"/>
    <published>${e.published}</published>
    <updated>${e.updated}</updated>
    <summary>${xml(e.summary)}</summary>
${e.html === undefined ? '' : `    <content type="html">${xml(e.html)}</content>\n`}  </entry>
`,
  );
  return `<?xml version="1.0" encoding="utf-8"?>
<feed xmlns="http://www.w3.org/2005/Atom">
  <title>${xml(feed.title)}</title>
  <id>${xml(feed.home)}</id>
  <link rel="alternate" href="${xml(feed.home)}"/>
  <updated>${feed.updated}</updated>
  <author><name>${xml(feed.author)}</name></author>
${entries.join('')}</feed>
`;
}

function jsonFeed(feed) {
  const items = feed.entries.map((e) => ({
    id: e.id,
    url: e.url,
    title: e.title,
    summary: e.summary,
    ...(e.html === undefined ? { content_text: e.summary } : { content_html: e.html }),
    date_published: e.published,
    ...(e.changed ? { date_modified: e.updated } : {}),
  }));
  return jsonText({ version: 'https://jsonfeed.org/version/1.1', title: feed.title, home_page_url: feed.home, authors: [{ name: feed.author }], items });
}

/**
 * The doc at `rel` (its /-separated .json path under the folder) as { entry }, or { left: 'draft' | 'undated' }
 * when it is no entry. `root` is from feedRoot and `ext` replaces .json in its link.
 */
export function feedEntry(doc, rel, root, ext) {
  const meta = isMap(doc) && isMap(doc.meta) ? doc.meta : {};
  if (meta.draft === true) return { left: 'draft' };
  const published = isoOf(meta.date) ?? isoOf(meta.published);
  if (!published) return { left: 'undated' };
  const href = rel.replace(/\.json$/i, ext === '/' ? '' : ext) + (ext === '/' ? '/' : '');
  const url = new URL(href.split('/').map(encodeURIComponent).join('/'), root);
  const changed = isoOf(meta.updated);
  const entry = { rel, doc, title: titleOf(doc, rel), url: url.href, id: `tag:${url.hostname},${published.slice(0, 10)}:${url.pathname}`, published, updated: changed ?? published, changed: Boolean(changed), summary: toExcerpt(doc, { chars: 160 }) };
  return { entry };
}

/**
 * The feed of `entries` (from feedEntry), newest first and then by path: { out, kept } with out the Atom
 * or JSON Feed text and kept the entries in it, or { missing } when content needs @portable-doc/react built.
 */
export async function feedText(entries, { root, format = 'atom', limit = Infinity, title, author, content = false }) {
  const kept = [...entries].sort((a, b) => Date.parse(b.published) - Date.parse(a.published) || (a.rel < b.rel ? -1 : a.rel > b.rel ? 1 : 0)).slice(0, limit);
  if (content) {
    for (const e of kept) {
      const r = await renderHtml(e.doc, { headingIds: true });
      if (r.missing) return { missing: r.missing };
      e.html = r.html;
    }
  }
  const newest = kept.reduce((a, e) => (a === undefined || Date.parse(e.updated) > Date.parse(a) ? e.updated : a), undefined) ?? '1970-01-01T00:00:00Z';
  const feed = { title, author: author ?? title, home: root.href, updated: newest, entries: kept };
  return { out: format === 'json' ? jsonFeed(feed) : atom(feed), kept };
}

export async function run(args, io) {
  const { files, opts } = parseArgs(flags, args);
  const { folder, root, format, limit, ext } = options(files, opts);
  const entries = [];
  let failed = false;
  // The feed written last time (-o posts/feed.json) is not a doc; read it as one and the next run fails.
  const output = opts.output === undefined || opts.output === '-' ? null : opts.output;
  for (const file of jsonFiles(folder)) {
    if (output !== null && sameFile(file, output)) continue;
    const input = await load(file, io);
    const why = input.failure ? input.failure.message : isRenderable(input.doc) ? null : 'not a doc: a blocks array or { "blocks": [...] }';
    if (why) {
      failed = true;
      io.stderr(`${input.name}: ${why}\n`);
      continue;
    }
    const made = feedEntry(input.doc, path.relative(folder, file).split(path.sep).join('/'), root, ext);
    if (made.left === 'undated') io.stderr(`${shown(file)}: ${LEFT_OUT.undated}\n`);
    if (made.entry) entries.push(made.entry);
  }
  if (failed) return 2;
  const title = opts.title ?? (path.basename(path.resolve(folder)) || 'Feed');
  const written = await feedText(entries, { root, format, limit, title, author: opts.author, content: Boolean(opts.content) });
  if (written.missing) return io.stderr(`${written.missing}\n`), 2;
  const { out, kept } = written;
  if (opts.output === undefined || opts.output === '-') return io.stdout(out), 0;
  try {
    fs.writeFileSync(opts.output, out);
  } catch (error) {
    return io.stderr(`${shown(opts.output)}: cannot write: ${writeWords(error)}\n`), 2;
  }
  io.stderr(`${shown(opts.output)}: ${kept.length} ${kept.length === 1 ? 'entry' : 'entries'}\n`);
  return 0;
}

export const readme = `## Feed

\`\`\`console
$ npx portable-doc feed posts --base-url https://example.org/blog -o feed.xml
posts/notes.json: no meta.date or meta.published as an ISO date, left out of the feed
feed.xml: 12 entries
\`\`\`

A blog or changelog kept as docs gets a feed readers can follow. Each \`.json\`
doc under the folder is one entry, newest first and then by path: its title
(else its first heading, else its file name), \`meta.date\` or
\`meta.published\` (an ISO date, a bare day being midnight UTC) as published,
\`meta.updated\` as when it changed, a 160-character \`toExcerpt\` summary and a
link to its path under \`--base-url\`, \`.json\` replaced by \`--ext\` (\`.html\`
by default, or \`/\` for folder-style addresses). Its id is a \`tag:\` URI from
the host, the published day and the path, so it holds from one build to the
next. A doc with \`meta.draft\` true is left out; so is a doc with no date,
named in one stderr line. \`--format atom\` (the default) writes Atom 1.0, every
text XML-escaped; \`--format json\` writes JSON Feed 1.1. \`--title\` and
\`--author\` name the feed (the folder's name by default), \`--limit N\` keeps
the newest N and \`--content\` adds each doc's rendered HTML. \`-o\` writes a
file instead of stdout. \`--base-url\` is required and must be http or https;
without it, or with an unreadable doc or bad JSON, feed exits 2 and writes nothing.`;
