// SPDX-License-Identifier: Apache-2.0
// `portable-doc feed`: an Atom or JSON Feed from a folder of dated docs, for a blog or changelog kept as docs.

import fs from 'node:fs';
import path from 'node:path';
import { toExcerpt } from '@portable-doc/text';
import { isFolder, jsonFiles } from '../check.js';
import { loadDoc } from '../load-doc.js';
import { UsageError, jsonText, parseArgs, renderHtml, sameFile, writeWords } from '../shared.js';
import { shown } from '../words.js';
import { outline } from './outline.js';

export const order = 3.25;
export const synopsis = '<folder> --base-url <url>';
export const summary = 'write an Atom or JSON Feed of the dated docs in a folder, newest first, drafts left out';
export const usage = `Usage: portable-doc feed <folder> --base-url <https://...> [-o <file>] [--format atom|json] [--title <text>] [--limit N] [--ext .html] [--content]

One entry per .json doc under the folder with a meta.date or meta.published (an ISO date), newest
first, then by path. A doc with neither is left out and named on stderr; a doc with meta.draft true is left out.
  --base-url <url>   the site the pages live under, http or https; each entry links to it plus the
                     doc's path, .json replaced by --ext
  -o, --output <file>
                     the feed to write; stdout when not given
  --format atom|json Atom 1.0 (the default) or JSON Feed 1.1
  --title <text>     the feed's title; else the folder's name
  --limit N          at most N entries, the newest
  --ext <.ext>       the pages' file ending, .html when not given
  --content          add each doc's rendered HTML as the entry's content
Exit: 0 written, 2 usage error, unreadable file, bad JSON, not a doc, html asked for before
@portable-doc/react is built, or an output that cannot be written.`;

const flags = { '--base-url': 'base=', '--output': 'output=', '-o': 'output=', '--format': 'format=', '--title': 'title=', '--limit': 'limit=', '--ext': 'ext=', '--content': 'content' };

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const blocksOf = (doc) => (Array.isArray(doc) ? doc : doc.blocks);

/** Text safe in XML content and attributes: & < > " ' escaped, characters XML forbids dropped. */
export const xml = (s) =>
  String(s)
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');

/** An ISO date or date-time as an RFC 3339 UTC time (a bare 2026-12-01 is midnight UTC), or null when it is not one. */
export function isoTime(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?)?$/i.test(value.trim())) return null;
  const v = value.trim();
  const t = Date.parse(v.length === 10 ? `${v}T00:00:00Z` : v);
  return Number.isNaN(t) ? null : new Date(t).toISOString().replace('.000Z', 'Z');
}

/** The doc's title, else its first heading's text, else its file name. */
function titleOf(doc, rel) {
  if (isMap(doc) && typeof doc.title === 'string' && doc.title.trim()) return doc.title.trim();
  const head = outline(blocksOf(doc)).find((h) => h.text.trim());
  return head ? head.text.trim() : path.posix.basename(rel).replace(/\.json$/i, '');
}

/** The feed's entries: [{ rel, title, published, updated, summary, url, id, doc }], newest first then by path; skipped is [why]. */
export function feedEntries(docs, { base, ext = '.html' }) {
  const root = new URL(base.endsWith('/') ? base : `${base}/`);
  const entries = [];
  const skipped = [];
  for (const { rel, doc } of docs) {
    const meta = isMap(doc) && isMap(doc.meta) ? doc.meta : {};
    if (meta.draft === true) continue;
    const given = meta.date ?? meta.published;
    const published = isoTime(given);
    if (!published) {
      skipped.push(`${rel}: ${given === undefined ? 'no meta.date or meta.published' : `meta.${meta.date !== undefined ? 'date' : 'published'} is not an ISO date`}, left out of the feed`);
      continue;
    }
    const page = rel.replace(/\.json$/i, ext);
    const url = new URL(page.split('/').map(encodeURIComponent).join('/'), root).href;
    const id = `tag:${root.hostname},2000:${root.pathname}${page.split('/').map(encodeURIComponent).join('/')}`;
    entries.push({ rel, title: titleOf(doc, rel), published, updated: isoTime(meta.updated) ?? published, summary: toExcerpt(doc, { chars: 200 }), url, id, doc });
  }
  entries.sort((a, b) => Date.parse(b.published) - Date.parse(a.published) || (a.rel < b.rel ? -1 : a.rel > b.rel ? 1 : 0));
  return { root: root.href, entries, skipped };
}

/** An Atom 1.0 feed of `entries`, each with its html when `content` has it. */
export function atom({ title, root, entries }) {
  const newest = entries.reduce((m, e) => (Date.parse(e.updated) > Date.parse(m) ? e.updated : m), entries[0]?.updated ?? '1970-01-01T00:00:00Z');
  const body = entries.map(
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
  <title>${xml(title)}</title>
  <id>${xml(root)}</id>
  <link rel="alternate" href="${xml(root)}"/>
  <updated>${newest}</updated>
  <author><name>${xml(title)}</name></author>
${body.join('')}</feed>
`;
}

/** A JSON Feed 1.1 of `entries`; an entry without html carries its summary as content_text. */
export const jsonFeed = ({ title, root, entries }) =>
  jsonText({
    version: 'https://jsonfeed.org/version/1.1',
    title,
    home_page_url: root,
    items: entries.map((e) => ({
      id: e.id,
      url: e.url,
      title: e.title,
      summary: e.summary,
      ...(e.html === undefined ? { content_text: e.summary } : { content_html: e.html }),
      date_published: e.published,
      date_modified: e.updated,
    })),
  });

export async function run(args, io) {
  const { files, opts } = parseArgs(flags, args);
  if (files.length !== 1 || files[0] === '-') throw new UsageError('feed takes one folder of docs');
  if (!isFolder(files[0])) throw new UsageError(`${shown(files[0])} is not a folder`);
  if (opts.base === undefined) throw new UsageError('give the site the pages live under with --base-url <https://...>');
  let base;
  try {
    base = new URL(opts.base);
  } catch {
    base = null;
  }
  if (!base || !['http:', 'https:'].includes(base.protocol)) throw new UsageError(`--base-url takes an http or https URL, not ${shown(opts.base)}`);
  const format = opts.format ?? 'atom';
  if (!['atom', 'json'].includes(format)) throw new UsageError(`--format takes atom or json, not ${shown(format)}`);
  if (opts.title !== undefined && opts.title.trim() === '') throw new UsageError('--title takes some text');
  if (opts.limit !== undefined && !/^[1-9][0-9]*$/.test(opts.limit)) throw new UsageError(`--limit takes a whole number from 1, not ${shown(opts.limit)}`);
  const ext = opts.ext ?? '.html';
  if (!/^\.[A-Za-z0-9]+$/.test(ext)) throw new UsageError(`--ext takes a file ending such as .html, not ${shown(ext)}`);
  const list = jsonFiles(files[0]);
  if (opts.output !== undefined && opts.output !== '-' && list.some((f) => sameFile(f, opts.output))) throw new UsageError('-o would overwrite an input file');
  const docs = [];
  for (const file of list) {
    const input = await loadDoc(file, io);
    if (input.failure) return io.stderr(`${input.name}: ${input.failure.message}\n`), 2;
    docs.push({ rel: path.relative(files[0], file).split(path.sep).join('/'), doc: input.doc });
  }
  const { root, entries, skipped } = feedEntries(docs, { base: base.href, ext });
  for (const line of skipped) io.stderr(`${shown(line)}\n`);
  const kept = opts.limit === undefined ? entries : entries.slice(0, Number(opts.limit));
  if (opts.content) {
    for (const e of kept) {
      const r = await renderHtml(e.doc);
      if (r.missing) return io.stderr(`portable-doc feed: ${r.missing}\n`), 2;
      e.html = r.html;
    }
  }
  const title = opts.title?.trim() || path.basename(path.resolve(files[0]));
  const out = (format === 'json' ? jsonFeed : atom)({ title, root, entries: kept });
  if (opts.output === undefined || opts.output === '-') {
    io.stdout(out);
    return 0;
  }
  try {
    fs.writeFileSync(opts.output, out);
  } catch (error) {
    return io.stderr(`${shown(opts.output)}: cannot write: ${writeWords(error)}\n`), 2;
  }
  io.stderr(`${shown(opts.output)}: ${kept.length} entr${kept.length === 1 ? 'y' : 'ies'} from ${list.length} doc${list.length === 1 ? '' : 's'}\n`);
  return 0;
}

export const readme = `## Feed

\`\`\`console
$ npx portable-doc feed posts/ --base-url https://example.org/blog -o feed.xml
$ npx portable-doc feed posts/ --base-url https://example.org/blog --format json -o feed.json
\`\`\`

- Writes an Atom 1.0 feed (\`--format json\`: a JSON Feed 1.1) of a blog or
  changelog kept as docs, so readers can follow it. Without \`-o\` it prints the feed.
- Each \`.json\` doc under the folder with a \`meta.date\` or \`meta.published\`
  (an ISO date, \`2026-12-01\` or a date-time) is one entry, newest first, then
  by path. A doc with neither is left out and named on stderr; a doc with
  \`meta.draft: true\` is left out.
- An entry's title is the doc's \`title\`, else its first heading, else its
  file name; its updated time is \`meta.updated\`, else its date; its summary
  is a 200-character \`toExcerpt\`. It links to \`--base-url\` (http or https)
  plus the doc's path with \`.json\` replaced by \`--ext\` (\`.html\` when not
  given), and its id is a tag URI made from the base URL's host and that path,
  so it stays the same however the doc changes.
- \`--title\` names the feed (else the folder's name), \`--limit N\` keeps the
  newest N, and \`--content\` adds each doc's rendered HTML as its content
  (run \`npm run react:build\` once first).`;
