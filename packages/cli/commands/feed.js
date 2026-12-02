// SPDX-License-Identifier: Apache-2.0
// `portable-doc feed <folder> --base-url <url>`: an Atom or JSON Feed of a folder of dated docs, newest first.

import fs from 'node:fs';
import path from 'node:path';
import { toExcerpt } from '@portable-doc/text';
import { UsageError, jsonText, parseArgs, renderHtml, sameFile, writeWords } from '../shared.js';
import { isFolder, jsonFiles } from '../check.js';
import { loadDoc } from '../load-doc.js';
import { shown } from '../words.js';
import { outline } from './outline.js';

export const order = 3.4;
export const synopsis = '<folder> --base-url <url>';
export const summary = 'write an Atom or JSON Feed of a folder of dated docs, newest first, drafts left out';
export const usage = `Usage: portable-doc feed <folder> --base-url <url> [-o <file>] [--format atom|json] [--title <text>] [--limit N] [--ext <ending>] [--content]

One entry per .json doc under the folder with a meta.date or meta.published (an ISO date such
as 2026-12-01 or 2026-12-01T09:30:00Z), newest first, then by path. A doc with neither is left
out and named on stderr; a doc with meta.draft true is left out.
Each entry: the doc's title, else its first heading, else its file name; the date, and
meta.updated when given; a 160-character excerpt as its summary; a link to the base URL plus
the doc's path with .json replaced by --ext; and a tag: id that stays the same for the path.
  --base-url <url>      the http or https address the pages live under
  -o, --output <file>   write the feed there; else it is printed
  --format atom|json    Atom 1.0 (default) or JSON Feed 1.1
  --title <text>        the feed's title; else the folder's name
  --limit N             at most N entries, the newest
  --ext <ending>        what replaces .json in each link (default .html)
  --content             add each doc's rendered HTML as the entry's content
Exit: 0 written, 2 usage error, unreadable file, bad JSON, a file that is not a doc, html asked
for before @portable-doc/react is built, or an output that cannot be written.`;

const flags = { '--base-url': 'base=', '--output': 'output=', '-o': 'output=', '--format': 'format=', '--title': 'title=', '--limit': 'limit=', '--ext': 'ext=', '--content': 'content' };

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const blocksOf = (doc) => (Array.isArray(doc) ? doc : isMap(doc) && Array.isArray(doc.blocks) ? doc.blocks : []);

/** Text safe in XML content and attributes: & < > " ' escaped, characters XML forbids dropped. */
export const xml = (s) =>
  String(s)
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');

const ISO = /^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2}))?$/;

/** An ISO date or date-time as RFC 3339 in UTC (a bare 2026-12-01 is midnight UTC), or null when it is none. */
export function isoDate(value) {
  if (typeof value !== 'string' || !ISO.test(value.trim())) return null;
  const v = value.trim();
  const t = Date.parse(v.length === 10 ? `${v}T00:00:00Z` : v);
  if (Number.isNaN(t)) return null;
  const out = new Date(t).toISOString().replace('.000Z', 'Z');
  // 2026-02-30 parses as March 2: a day the calendar does not have is no date.
  return v.length === 10 && out.slice(0, 10) !== v ? null : out;
}

/** The entry for one doc, or { skip } with why it is left out (null when silently, as a draft). */
function entryOf(doc, rel, { root, host, ext }) {
  const meta = isMap(doc) && isMap(doc.meta) ? doc.meta : {};
  if (meta.draft === true) return { skip: null };
  const raw = meta.date ?? meta.published;
  const published = isoDate(raw);
  if (!published) return { skip: raw === undefined ? 'no meta.date or meta.published, left out of the feed' : `meta.${meta.date === undefined ? 'published' : 'date'} is not an ISO date, left out of the feed` };
  const stem = rel.replace(/\.json$/i, '');
  const title = (isMap(doc) && typeof doc.title === 'string' ? doc.title.trim() : '') || outline(blocksOf(doc))[0]?.text || path.posix.basename(stem);
  const at = stem.split('/').map(encodeURIComponent).join('/');
  const url = new URL(`${at}${ext}`, root).href;
  // The tag date is fixed, so an entry keeps its id when its title, date or --ext changes.
  const id = `tag:${host},2000:${new URL(at, root).pathname}`;
  const author = typeof meta.author === 'string' && meta.author.trim() ? meta.author.trim() : null;
  return { rel, title, published, updated: isoDate(meta.updated) ?? published, summary: toExcerpt(doc, { chars: 160 }), url, id, author };
}

/** Atom 1.0: the feed's own fields, then each entry; every text escaped. */
export function atom({ title, root, entries }) {
  const body = entries.map((e) => [
    '  <entry>',
    `    <title>${xml(e.title)}</title>`,
    `    <id>${xml(e.id)}</id>`,
    `    <link rel="alternate" type="text/html" href="${xml(e.url)}"/>`,
    `    <published>${e.published}</published>`,
    `    <updated>${e.updated}</updated>`,
    ...(e.author ? [`    <author><name>${xml(e.author)}</name></author>`] : []),
    `    <summary>${xml(e.summary)}</summary>`,
    ...(e.html === undefined ? [] : [`    <content type="html">${xml(e.html)}</content>`]),
    '  </entry>',
  ].join('\n'));
  const updated = entries.reduce((max, e) => (e.updated > max ? e.updated : max), '1970-01-01T00:00:00Z');
  return `<?xml version="1.0" encoding="utf-8"?>
<feed xmlns="http://www.w3.org/2005/Atom">
  <title>${xml(title)}</title>
  <id>${xml(root)}</id>
  <link rel="alternate" type="text/html" href="${xml(root)}"/>
  <updated>${updated}</updated>
  <author><name>${xml(title)}</name></author>
${body.map((b) => `${b}\n`).join('')}</feed>
`;
}

/** JSON Feed 1.1: content_html with --content, else the summary as content_text. */
export function jsonFeed({ title, root, entries }) {
  const items = entries.map((e) => ({
    id: e.id,
    url: e.url,
    title: e.title,
    summary: e.summary,
    ...(e.html === undefined ? { content_text: e.summary } : { content_html: e.html }),
    date_published: e.published,
    ...(e.updated === e.published ? {} : { date_modified: e.updated }),
    ...(e.author ? { authors: [{ name: e.author }] } : {}),
  }));
  return jsonText({ version: 'https://jsonfeed.org/version/1.1', title, home_page_url: root, items });
}

export async function run(args, io) {
  const { files, opts } = parseArgs(flags, args);
  if (files.length !== 1) throw new UsageError('feed takes one folder');
  if (files[0] === '-') throw new UsageError('feed reads a folder, not stdin');
  if (opts.base === undefined) throw new UsageError('give the address the pages live under with --base-url <https://...>');
  let base = null;
  try {
    base = new URL(opts.base);
  } catch {}
  if (base?.protocol !== 'http:' && base?.protocol !== 'https:') throw new UsageError(`--base-url takes an http or https address, not ${shown(opts.base)}`);
  const format = opts.format ?? 'atom';
  if (format !== 'atom' && format !== 'json') throw new UsageError(`--format takes atom or json, not ${shown(format)}`);
  if (opts.title !== undefined && opts.title.trim() === '') throw new UsageError('--title takes some text');
  if (opts.limit !== undefined && !/^[1-9]\d*$/.test(opts.limit)) throw new UsageError(`--limit takes a whole number from 1, not ${shown(opts.limit)}`);
  const ext = opts.ext ?? '.html';
  if (!/^[./][A-Za-z0-9._/-]*$/.test(ext)) throw new UsageError(`--ext takes an ending such as .html or /, not ${shown(ext)}`);
  if (!isFolder(files[0])) throw new UsageError(`${shown(files[0])} is not a folder`);
  const list = jsonFiles(files[0]);
  if (opts.output !== undefined && list.some((f) => sameFile(f, opts.output))) throw new UsageError('-o would overwrite an input file');
  base.search = '';
  base.hash = '';
  if (!base.pathname.endsWith('/')) base.pathname += '/';
  const at = { root: base.href, host: base.hostname, ext };
  let entries = [];
  for (const file of list) {
    const input = await loadDoc(file, io);
    if (input.failure) return io.stderr(`${input.name}: ${input.failure.message}\n`), 2;
    const entry = entryOf(input.doc, path.relative(files[0], file).split(path.sep).join('/'), at);
    if ('skip' in entry) {
      if (entry.skip) io.stderr(`${shown(file)}: ${entry.skip}\n`);
      continue;
    }
    entries.push({ ...entry, doc: input.doc });
  }
  entries.sort((a, b) => Date.parse(b.published) - Date.parse(a.published) || (a.rel < b.rel ? -1 : a.rel > b.rel ? 1 : 0));
  if (opts.limit !== undefined) entries = entries.slice(0, Number(opts.limit));
  if (opts.content) {
    for (const e of entries) {
      const r = await renderHtml(blocksOf(e.doc));
      if (r.missing) return io.stderr(`portable-doc feed: ${r.missing}\n`), 2;
      e.html = r.html;
    }
  }
  const title = opts.title?.trim() || path.basename(path.resolve(files[0]));
  const text = (format === 'json' ? jsonFeed : atom)({ title, root: at.root, entries });
  if (opts.output === undefined || opts.output === '-') return io.stdout(text), 0;
  try {
    fs.writeFileSync(opts.output, text);
  } catch (error) {
    return io.stderr(`${shown(opts.output)}: cannot write: ${writeWords(error)}\n`), 2;
  }
  io.stderr(`${shown(opts.output)}: ${entries.length} ${entries.length === 1 ? 'entry' : 'entries'} from ${list.length} ${list.length === 1 ? 'doc' : 'docs'}\n`);
  return 0;
}

export const readme = `## Feed

\`\`\`console
$ npx portable-doc feed blog --base-url https://example.org/blog -o feed.xml
blog/notes.json: no meta.date or meta.published, left out of the feed
feed.xml: 12 entries from 14 docs
$ npx portable-doc feed blog --base-url https://example.org/blog --format json -o feed.json
\`\`\`

A blog or changelog kept as a folder of docs gets a feed readers can follow,
with no script of its own. Each \`.json\` doc under the folder with a
\`meta.date\` or \`meta.published\` (an ISO date such as \`2026-12-01\` or
\`2026-12-01T09:30:00Z\`) is one entry, newest first, then by path; a doc with
neither is left out with one stderr line naming it, and a doc with
\`meta.draft: true\` is left out. An entry's title is the doc's \`title\`, else
its first heading, else its file name; \`meta.updated\` is its updated time
when given; its summary is a 160-character \`toExcerpt\`; its link is
\`--base-url\` plus the doc's path with \`.json\` replaced by \`--ext\`
(default \`.html\`, \`--ext /\` for folder-style addresses); and its id is a
\`tag:\` URI built from the host and that path alone, so it stays the same when
the title or date changes. \`--format atom\` (default) writes Atom 1.0 with
every text XML-escaped; \`--format json\` writes JSON Feed 1.1. \`--title\` names
the feed (default the folder's name), \`--limit 20\` keeps the newest 20, and
\`--content\` adds each doc's rendered HTML as its content (it loads the built
renderer, so run \`npm run react:build\` once first). \`--base-url\` must be http
or https. \`-o\` writes the file; without it the feed is printed.`;
