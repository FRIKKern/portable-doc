// SPDX-License-Identifier: Apache-2.0
// `portable-doc feed`: an Atom or JSON Feed of a folder of dated docs, for a blog or a changelog.

import fs from 'node:fs';
import path from 'node:path';
import { toExcerpt, toPlainText } from '@portable-doc/text';
import { isHeading } from '../block-walk.js';
import { isFolder, jsonFiles } from '../check.js';
import { UsageError, isRenderable, jsonText, load, parseArgs, renderHtml, writeWords } from '../shared.js';
import { shown } from '../words.js';

export const order = 7.67;
export const synopsis = '<folder> --base-url <url>';
export const summary = 'write an Atom or JSON Feed of the dated docs in a folder, newest first';
export const usage = `Usage: portable-doc feed <folder> --base-url <url> [-o file] [--format atom|json] [--title T] [--limit N] [--ext .html] [--content]

One entry per doc under the folder with a meta.date or meta.published (an ISO date such as
2026-12-01 or 2026-12-01T09:30:00Z), newest first, then by path. A doc with meta.draft true is
left out; one with no date is left out and named on stderr. Each entry has the doc's title (else
its first heading, else its file name), the date, meta.updated as its update time, a 160-character
excerpt as summary, a link to the base URL plus the doc's path with .json as --ext, and a tag: id
that stays the same as long as the path does.
  --base-url <url>    the http or https address the pages live under (required)
  -o, --output <file> write the feed there, not to stdout
  --format atom|json  Atom 1.0 (default) or JSON Feed 1.1
  --title T           the feed's title (default the folder's name)
  --limit N           at most N entries, the newest
  --ext .html         the ending each link takes in place of .json (default .html)
  --content           add each doc's rendered HTML as its content
Exit: 0 written, 2 usage error, or a file that cannot be read or is not a doc (the feed is still written).`;

const flags = { '--base-url': 'base=', '--output': 'output=', '-o': 'output=', '--format': 'format=', '--title': 'title=', '--limit': 'limit=', '--ext': 'ext=', '--content': 'content' };

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Text safe in XML content and attributes: & < > " ' escaped, characters XML forbids dropped. */
const xml = (s) =>
  String(s)
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');

const ISO = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])(T([01]\d|2[0-3]):[0-5]\d(:[0-5]\d(\.\d+)?)?(Z|[+-]([01]\d|2[0-3]):[0-5]\d))?$/;

/** An ISO date or date-time as an RFC 3339 UTC time (a bare date is midnight UTC), or null. */
function timeOf(value) {
  if (typeof value !== 'string' || !ISO.test(value.trim())) return null;
  const v = value.trim();
  const t = Date.parse(v.length === 10 ? `${v}T00:00:00Z` : v);
  return Number.isNaN(t) ? null : new Date(t).toISOString().replace(/\.\d{3}Z$/, 'Z');
}

/** The doc's title, else its first heading's text, else the file name without .json. */
function titleOf(doc, file) {
  if (isMap(doc) && typeof doc.title === 'string' && doc.title.trim()) return doc.title.trim();
  const head = (Array.isArray(doc) ? doc : doc.blocks).find((b) => isMap(b) && typeof b.type === 'string' && isHeading(b));
  const text = head ? toPlainText([head]).trim() : '';
  return text || path.basename(file, '.json');
}

/** The entries of the dated, non-draft docs, newest first, then by path. */
async function entriesOf(folder, files, { root, ext, content }, io) {
  // A tag: URI names its host and a date the host was held; a fixed date keeps each id the path's own.
  const tag = (rel) => `tag:${root.hostname},2026:${root.pathname}${rel}`;
  const entries = [];
  let failed = false;
  for (const file of files) {
    const input = await load(file, io);
    const failure = input.failure?.message ?? (isRenderable(input.doc) ? null : 'not a doc: a blocks array or { "blocks": [...] }');
    if (failure) {
      failed = true;
      io.stderr(`${input.name}: ${failure}\n`);
      continue;
    }
    const doc = input.doc;
    const meta = isMap(doc) && isMap(doc.meta) ? doc.meta : {};
    if (meta.draft === true) continue;
    const published = timeOf(meta.date) ?? timeOf(meta.published);
    if (!published) {
      io.stderr(`${input.name}: no ISO meta.date or meta.published, left out of the feed\n`);
      continue;
    }
    const rel = path.relative(folder, file).split(path.sep).map(encodeURIComponent).join('/').replace(/\.json$/, ext);
    const html = content ? await renderHtml(doc) : null;
    if (html?.missing) throw new UsageError(`--content: ${html.missing}`);
    entries.push({ rel, title: titleOf(doc, file), published, updated: timeOf(meta.updated) ?? published, summary: toExcerpt(doc, { chars: 160 }), link: new URL(rel, root).href, id: tag(rel), html: html?.html });
  }
  entries.sort((a, b) => b.published.localeCompare(a.published) || (a.rel < b.rel ? -1 : a.rel > b.rel ? 1 : 0));
  return { entries, failed };
}

function atom(entries, { root, title }) {
  const newest = entries.reduce((m, e) => (e.updated > m ? e.updated : m), '1970-01-01T00:00:00Z');
  const body = entries.map((e) => [
    '  <entry>',
    `    <title>${xml(e.title)}</title>`,
    `    <id>${xml(e.id)}</id>`,
    `    <link href="${xml(e.link)}"/>`,
    `    <published>${e.published}</published>`,
    `    <updated>${e.updated}</updated>`,
    ...(e.summary ? [`    <summary>${xml(e.summary)}</summary>`] : []),
    ...(e.html === undefined ? [] : [`    <content type="html">${xml(e.html)}</content>`]),
    '  </entry>',
  ].join('\n'));
  return ['<?xml version="1.0" encoding="utf-8"?>', '<feed xmlns="http://www.w3.org/2005/Atom">', `  <title>${xml(title)}</title>`, `  <id>${xml(root.href)}</id>`, `  <link href="${xml(root.href)}"/>`,
    `  <updated>${newest}</updated>`, `  <author><name>${xml(title)}</name></author>`, ...body, '</feed>', ''].join('\n');
}

function jsonFeed(entries, { root, title }) {
  const items = entries.map((e) => ({ id: e.id, url: e.link, title: e.title, ...(e.summary ? { summary: e.summary } : {}),
    ...(e.html === undefined ? { content_text: e.summary } : { content_html: e.html }), date_published: e.published, date_modified: e.updated }));
  return jsonText({ version: 'https://jsonfeed.org/version/1.1', title, home_page_url: root.href, items });
}

export async function run(args, io) {
  const { files, opts } = parseArgs(flags, args);
  if (files.length !== 1 || files[0] === '-') throw new UsageError('give one folder of docs');
  const [folder] = files;
  if (!isFolder(folder)) throw new UsageError(`${shown(folder)} is not a folder`);
  if (opts.base === undefined) throw new UsageError('give --base-url, the http or https address the pages live under');
  let root;
  try {
    root = new URL(opts.base.endsWith('/') ? opts.base : `${opts.base}/`);
  } catch {
    root = null;
  }
  if (!root || !['http:', 'https:'].includes(root.protocol) || !root.hostname) throw new UsageError(`--base-url takes an http or https address, not "${shown(opts.base)}"`);
  const format = opts.format ?? 'atom';
  if (!['atom', 'json'].includes(format)) throw new UsageError(`--format takes atom or json, not "${shown(format)}"`);
  if (opts.limit !== undefined && !/^[1-9]\d*$/.test(opts.limit)) throw new UsageError(`--limit takes a whole number from 1, not "${shown(opts.limit)}"`);
  const ext = opts.ext ?? '.html';
  if (!/^\.[A-Za-z0-9-]+$/.test(ext)) throw new UsageError(`--ext takes an ending such as .html, not "${shown(ext)}"`);
  const output = opts.output;
  // A JSON Feed written into the folder is not a doc to read back on the next run.
  const docs = jsonFiles(folder).filter((f) => output === undefined || path.resolve(f) !== path.resolve(output));
  const { entries, failed } = await entriesOf(folder, docs, { root, ext, content: Boolean(opts.content) }, io);
  const shownEntries = opts.limit === undefined ? entries : entries.slice(0, Number(opts.limit));
  const title = opts.title ?? (path.basename(path.resolve(folder)) || 'Feed');
  const out = (format === 'json' ? jsonFeed : atom)(shownEntries, { root, title });
  if (output === undefined) io.stdout(out);
  else {
    try {
      fs.writeFileSync(output, out);
    } catch (error) {
      return io.stderr(`${shown(output)}: cannot write: ${writeWords(error)}\n`), 2;
    }
  }
  return failed ? 2 : 0;
}

export const readme = `## Feed

\`\`\`console
$ npx portable-doc feed posts --base-url https://example.org/blog -o feed.xml
posts/notes.json: no ISO meta.date or meta.published, left out of the feed
\`\`\`

A blog or changelog kept as a folder of docs gets its feed with one command.
Each doc with a \`meta.date\` or \`meta.published\` (an ISO date such as
\`2026-12-01\`, or a date-time) is one entry, newest first, then by path; a doc
with \`meta.draft: true\` is left out, and so is one with no date, named on
stderr. An entry has the doc's \`title\` (else its first heading, else its file
name), the date as published, \`meta.updated\` as its update time, a
160-character \`excerpt\` as summary, a link to \`--base-url\` plus the doc's
path with \`.json\` as \`--ext\` (default \`.html\`), and a \`tag:\` id that stays
the same as long as the path does. \`--format atom\` (default) writes Atom 1.0,
every text XML-escaped; \`--format json\` writes JSON Feed 1.1. \`--content\`
adds each doc's rendered HTML. \`--title\` names the feed (default the folder's
name), \`--limit 20\` keeps the newest twenty, \`-o feed.xml\` writes a file, not
stdout. \`--base-url\` must be http or https.
Exit 0 written, 2 for a usage error or a file that cannot be read or is not a
doc (the feed is still written without it).`;
