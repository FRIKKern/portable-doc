// SPDX-License-Identifier: Apache-2.0
// `portable-doc digest`: one email of the docs published or changed since a date or a git commit, each
// doc's title as a link, its excerpt and its date, as HTML through toEmailHtml and text through toPlainText.

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { toEmailHtml, toExcerpt, toPlainText } from '@portable-doc/text';
import { isFolder, jsonFiles } from '../check.js';
import { UsageError, isRenderable, load, parseArgs, sameFile, writeWords } from '../shared.js';
import { shown } from '../words.js';
import { docAt, fromTop, since } from './anchors.js';
import { EXT, feedRoot, tagsOf, titleOf } from './feed.js';
import { MAX_DOCS } from './rename.js';

export const order = 7.68;
export const synopsis = '<folder> --since <date> --base-url <url>';
export const summary = 'write one HTML and plain-text email of the docs published or changed since a date or a git commit';
export const usage = `Usage: portable-doc digest <folder> --since <date or ref> --base-url <url> [-o digest.eml] [--html f] [--text f]
                         [--title T] [--by tag] [--ext .html]

One email of the .json docs under the folder published or changed since --since, newest first (then
by path), drafts (meta.draft true) left out. Each doc is its title as a link to its path under
--base-url with .json replaced by --ext, its 160-character excerpt and its date.
  --since <when>     a day (2026-11-01): the docs whose meta.date, meta.published or meta.updated is
                     on or after it; else a git commit (main, v1.2, HEAD~5): the docs added or changed since it
  --base-url <url>   the http or https address the pages live under (required); only written into links
  -o, --output <f>   write a .eml file with a plain-text and an HTML part (stdout when no file is given)
  --html <f>         write the HTML body to this file instead
  --text <f>         write the plain-text body, wrapped at 72 with numbered link notes, to this file instead
  --title <T>        the subject and heading ("Docs since <when>" when not given)
  --by tag           group the docs under each tag in their meta.tags (a doc with none under Other)
  --ext <e>          what replaces .json in each link: .html (the default), another .ext or /
Nothing is sent and nothing is fetched.
Exit: 0 written, 2 usage error, unreadable file, bad JSON, not a doc, no such commit, or an output that
cannot be written.`;

export const flags = { '--since': 'since=', '--base-url': 'baseUrl=', '--output': 'output=', '-o': 'output=', '--html': 'html=', '--text': 'text=', '--title': 'title=', '--by': 'by=', '--ext': 'ext=' };

const DAY = /^\d{4}-\d{2}-\d{2}$/;
/** `value` as a real day YYYY-MM-DD (its date part when it is a date-time), else null. */
export function dayOf(value) {
  const day = typeof value === 'string' ? value.trim().slice(0, 10) : '';
  if (!DAY.test(day)) return null;
  const t = Date.parse(`${day}T00:00:00Z`);
  return !Number.isNaN(t) && new Date(t).toISOString().slice(0, 10) === day ? day : null;
}

function options(files, opts) {
  if (files.length !== 1) throw new UsageError('give one folder of docs');
  if (files[0] === '-' || !isFolder(files[0])) throw new UsageError(`${shown(files[0])} is not a folder; digest reads a folder of docs`);
  if (opts.since === undefined || opts.since === '') throw new UsageError('give a day or a git commit with --since, such as --since 2026-11-01');
  if (DAY.test(opts.since) && !dayOf(opts.since)) throw new UsageError(`--since ${shown(opts.since)} is no day of the calendar`);
  if (opts.baseUrl === undefined) throw new UsageError('give the address the pages live under with --base-url https://…');
  const root = feedRoot(opts.baseUrl);
  if (!root) throw new UsageError(`--base-url must be an http or https address, not ${shown(opts.baseUrl)}`);
  if (opts.by !== undefined && opts.by !== 'tag') throw new UsageError(`--by takes tag, not ${shown(opts.by)}`);
  const ext = opts.ext ?? '.html';
  if (!EXT.test(ext)) throw new UsageError(`--ext is an extension such as .html, or /, not ${shown(ext)}`);
  if (opts.output !== undefined && (opts.html !== undefined || opts.text !== undefined)) throw new UsageError('-o writes one .eml with both parts; leave it out to write --html and --text as files');
  return { folder: files[0], day: dayOf(opts.since), root, ext };
}

/** The digest as a doc: a level 1 title, then each doc's linked title, excerpt and date, under its tag with `byTag`. */
export function digestDoc(title, entries, byTag) {
  const blocks = [{ type: 'heading', level: 1, text: title }];
  if (!entries.length) blocks.push({ type: 'paragraph', text: 'No doc was published or changed in this time.' });
  const add = (e, level) => {
    blocks.push({ type: 'heading', level, content: [{ type: 'text', value: e.title, marks: [{ type: 'link', href: e.url }] }] });
    if (e.excerpt) blocks.push({ type: 'paragraph', text: e.excerpt });
    if (e.date) blocks.push({ type: 'paragraph', content: [{ type: 'text', value: e.date, marks: ['italic'] }] });
  };
  if (!byTag) entries.forEach((e) => add(e, 2));
  else {
    const tags = [...new Set(entries.flatMap((e) => e.tags))].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    const groups = [...tags.map((tag) => [tag, entries.filter((e) => e.tags.includes(tag))]), ['Other', entries.filter((e) => !e.tags.length)]];
    for (const [tag, list] of groups.filter(([, list]) => list.length)) {
      blocks.push({ type: 'heading', level: 2, text: tag });
      list.forEach((e) => add(e, 3));
    }
  }
  return { title, blocks };
}

const base64 = (text) => Buffer.from(text, 'utf8').toString('base64').match(/.{1,76}/g)?.join('\r\n') ?? '';

/** A Subject header's value: plain ASCII as is, anything else as UTF-8 encoded words, folded. */
function subject(text) {
  const one = text.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim();
  if (/^[\x20-\x7e]{0,70}$/.test(one)) return one;
  const words = [''];
  for (const ch of one) {
    if (Buffer.byteLength(words.at(-1) + ch) > 45) words.push('');
    words[words.length - 1] += ch;
  }
  return words.map((w) => `=?UTF-8?B?${Buffer.from(w).toString('base64')}?=`).join('\r\n ');
}

/** One .eml, ready to send: a plain-text part, then the HTML part mail apps show first, each base64. */
export function emlText(title, html, text) {
  const boundary = `=_digest_${crypto.createHash('sha256').update(`${html}\n${text}`).digest('hex').slice(0, 24)}`;
  const part = (type, body) => `--${boundary}\r\nContent-Type: ${type}; charset=utf-8\r\nContent-Transfer-Encoding: base64\r\n\r\n${base64(body)}\r\n`;
  const head = `MIME-Version: 1.0\r\nSubject: ${subject(title)}\r\nX-Unsent: 1\r\nContent-Type: multipart/alternative; boundary="${boundary}"\r\n\r\n`;
  return `${head}${part('text/plain', text)}${part('text/html', html)}--${boundary}--\r\n`;
}

/** A doc's newest day of meta.date, meta.published and meta.updated, as "2026-11-02" or "Updated 2026-11-20", and that day. */
function dated(meta) {
  const published = dayOf(meta.date) ?? dayOf(meta.published);
  const updated = dayOf(meta.updated);
  if (updated && (!published || updated > published)) return { day: updated, date: `Updated ${updated}` };
  return { day: published, date: published ?? '' };
}

/**
 * The digest entry of `doc` at `rel` (its /-separated path under the folder), linked under `root` with .json
 * replaced by `ext`; null for a draft, or for a doc not published or changed on or after `day` when one is given.
 * The digest command and the MCP digest tool both gather with this.
 */
export function digestEntry(doc, rel, root, ext, day) {
  const meta = !Array.isArray(doc) && doc.meta !== null && typeof doc.meta === 'object' ? doc.meta : {};
  if (meta.draft === true) return null;
  const when = dated(meta);
  if (day && !(when.day && when.day >= day)) return null;
  const href = rel.replace(/\.json$/i, ext === '/' ? '' : ext) + (ext === '/' ? '/' : '');
  const url = new URL(href.split('/').map(encodeURIComponent).join('/'), root).href;
  return { rel, title: titleOf(doc, rel), url, excerpt: toExcerpt(doc, { chars: 160 }), ...when, tags: tagsOf(doc) };
}

/** The email's HTML and plain-text bodies for `entries`, which it sorts newest first, then by path. */
export function digestMail(title, entries, byTag) {
  entries.sort((a, b) => (b.day ?? '').localeCompare(a.day ?? '') || (a.rel < b.rel ? -1 : a.rel > b.rel ? 1 : 0));
  const doc = digestDoc(title, entries, byTag);
  const html = `<!doctype html>\n<html><head><meta charset="utf-8"></head><body style="margin:0">${toEmailHtml(doc)}</body></html>\n`;
  return { html, text: toPlainText(doc, { links: 'notes', width: 72 }) };
}

function write(file, text, count, io) {
  try {
    fs.mkdirSync(path.dirname(path.resolve(file)), { recursive: true });
    fs.writeFileSync(file, text);
  } catch (error) {
    return io.stderr(`${shown(file)}: cannot write: ${writeWords(error)}\n`), false;
  }
  io.stderr(`${shown(file)}: ${count} ${count === 1 ? 'doc' : 'docs'}\n`);
  return true;
}

export async function run(args, io) {
  const { files, opts } = parseArgs(flags, args);
  const { folder, day, root, ext } = options(files, opts);
  const outputs = [opts.output, opts.html, opts.text].filter((f) => f !== undefined && f !== '-');
  const docs = jsonFiles(folder).filter((file) => !outputs.some((out) => sameFile(file, out)));
  const repo = day ? null : since(opts.since, folder);
  if (repo?.error) return io.stderr(`${repo.error}\n`), 2;
  if (repo && docs.length > MAX_DOCS) throw new UsageError(`${docs.length} docs, more than ${MAX_DOCS} at once: give a smaller folder`);
  const entries = [];
  let failed = false;
  for (const file of docs) {
    const input = await load(file, io);
    const why = input.failure ? input.failure.message : isRenderable(input.doc) ? null : 'not a doc: a blocks array or { "blocks": [...] }';
    if (why) {
      failed = true;
      io.stderr(`${input.name}: ${why}\n`);
      continue;
    }
    const entry = digestEntry(input.doc, path.relative(folder, file).split(path.sep).join('/'), root, ext, day);
    if (!entry) continue;
    if (repo) {
      const rel = fromTop(repo.top, file);
      const old = await docAt(repo.top, repo.commit, repo.renamed.get(rel) ?? rel);
      if (old.failure) {
        failed = true;
        io.stderr(`${input.name}@${shown(opts.since)}: ${old.failure}\n`);
        continue;
      }
      if (old.doc && JSON.stringify(old.doc) === JSON.stringify(input.doc)) continue;
    }
    entries.push(entry);
  }
  if (failed) return 2;
  const title = opts.title ?? `Docs since ${opts.since}`;
  const { html, text } = digestMail(title, entries, opts.by === 'tag');
  if (opts.html !== undefined || opts.text !== undefined) {
    if (opts.html !== undefined && !write(opts.html, html, entries.length, io)) return 2;
    if (opts.text !== undefined && !write(opts.text, text, entries.length, io)) return 2;
    return 0;
  }
  const eml = emlText(title, html, text);
  if (opts.output === undefined || opts.output === '-') return io.stdout(eml), 0;
  return write(opts.output, eml, entries.length, io) ? 0 : 2;
}

export const readme = `## Digest

\`\`\`console
$ npx portable-doc digest posts --since 2026-11-01 --base-url https://example.org/docs -o digest.eml
digest.eml: 2 docs
\`\`\`

The weekly "what changed in the docs" email, drafted for you. \`--since\` takes a
day (\`2026-11-01\`: the docs whose \`meta.date\`, \`meta.published\` or
\`meta.updated\` is on or after it) or a git commit (\`main\`, \`v1.2\`: the
docs added or changed since it, as \`stats --since\` reads them). Drafts
(\`meta.draft\` true) are left out. Each doc, newest first, is its title as a
link under \`--base-url\` (\`.json\` replaced by \`--ext\`, \`.html\` by
default), its 160-character \`toExcerpt\` and its date; \`--by tag\` groups
them under each tag in \`meta.tags\`. The HTML body comes from the email
writer (\`toEmailHtml\`), the text body from \`toPlainText\`, wrapped at 72
with numbered link notes. \`-o\` writes one \`.eml\` with both parts that a
mail app opens as a draft; \`--html\` and \`--text\` write them as files
instead; with neither, the \`.eml\` goes to stdout. \`--title\` sets the
subject ("Docs since <since>" by default). Nothing is sent and nothing is
fetched: \`--base-url\` is only written into links.`;
