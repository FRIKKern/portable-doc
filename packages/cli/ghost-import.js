// SPDX-License-Identifier: Apache-2.0
// `import ghost.json -o folder`: a Ghost blog's JSON export (db[0].data), one doc per post.
//   title                       the doc's title
//   slug (else title)           its file name, <slug>.json (-2, -3 for a clash in one folder)
//   published_at, updated_at    meta.date and meta.updated, ISO 8601
//   tags, users via posts_tags  meta.tags and meta.author (a list for more than one; importMeta's one
//   and posts_authors           shape, authors its alias), in Ghost's sort_order
//   status, custom_excerpt      meta.status and meta.excerpt
//   html                        the blocks, read by readHtml; __GHOST_URL__ in it becomes --base-url when
//                               given, else nothing, so /path stays a site path (readHtml drops an address
//                               that starts __GHOST_URL__/); images keep their addresses
// A published post lands in the folder, a draft or scheduled one under drafts/ (left out with
// --published-only), a page (type page) under pages/. lexical and mobiledoc are never read.
// The file is read once with JSON.parse (at most MAX_EXPORT bytes) and nothing else is: no address
// is fetched, no other file opened. Every loop after it charges the import's one meter (import-work.js),
// each post's HTML is read on that meter, and the posts past the budget are left out with its notice.

import fs from 'node:fs';
import path from 'node:path';
import { importMeta, meterFor, readHtml } from '@portable-doc/text';
import { slug } from './anchors.js';
import { isFolder } from './check.js';
import { unique } from './feed-import.js';
import { withIds } from './import-ids.js';
import { UsageError, jsonText, readWords, writeWords } from './shared.js';
import { shown } from './words.js';

/** The largest export read, in bytes. */
export const MAX_EXPORT = 256 * 1024 * 1024;
/** A post's work besides its text and HTML: the doc made and the file written for it. */
export const POST_WORK = 1024;
/** A row of tags, users or a join table: one lookup each. */
const ROW_WORK = 16;

/** A .json file that begins as a Ghost export, {"db":[...; a doc never does. */
export function isGhostExport(file) {
  if (typeof file !== 'string' || !/\.json$/i.test(file)) return false;
  try {
    const fd = fs.openSync(file, 'r');
    try {
      const head = Buffer.alloc(256);
      return /^\uFEFF?\s*\{\s*"db"\s*:\s*\[/.test(head.subarray(0, fs.readSync(fd, head, 0, head.length, 0)).toString('utf8'));
    } finally {
      fs.closeSync(fd);
    }
  } catch {
    return false;
  }
}

const text = (v) => (typeof v === 'string' ? v.trim() : '');
const list = (v) => (Array.isArray(v) ? v : []);
const iso = (v) => {
  const t = typeof v === 'string' || typeof v === 'number' ? Date.parse(v) : NaN;
  return Number.isNaN(t) ? '' : new Date(t).toISOString().replace('.000Z', 'Z');
};

/**
 * Each post's names from a join table (posts_tags, posts_authors): Map post_id -> [name] in sort_order.
 * `names` maps the joined id to its name; every row is charged on `meter`, and the read stops once it is over.
 */
function joined(rows, key, names, meter) {
  const out = new Map();
  for (const row of rows) {
    if (!meter.spend(ROW_WORK)) break;
    const name = names.get(row?.[key]);
    if (!name) continue;
    if (!out.has(row.post_id)) out.set(row.post_id, []);
    out.get(row.post_id).push([Number(row.sort_order) || 0, name]);
  }
  for (const [id, got] of out) out.set(id, [...new Set(got.sort((a, b) => a[0] - b[0]).map(([, name]) => name))]);
  return out;
}
function named(rows, meter) {
  const out = new Map();
  for (const row of rows) {
    if (!meter.spend(ROW_WORK)) break;
    const name = text(row?.name);
    if (name) out.set(row.id, name);
  }
  return out;
}

/**
 * A Ghost export's text as { docs: [{ folder, name, doc, notices }], notices }: `folder` is '', 'drafts',
 * 'pages' or 'drafts/pages'. Or { error: { kind, message } } when it is not JSON or has no db[0].data.posts.
 * `baseUrl` replaces __GHOST_URL__ (else it is dropped, leaving a site path); `publishedOnly` leaves drafts out; `limits` are readMarkdown's.
 */
export function readGhost(json, { baseUrl, publishedOnly = false, limits } = {}) {
  let data;
  try {
    data = JSON.parse(typeof json === 'string' ? json : '')?.db?.[0]?.data;
  } catch (error) {
    return { error: { kind: 'read', message: `not a Ghost export: ${error.message}` } };
  }
  if (!Array.isArray(data?.posts)) return { error: { kind: 'read', message: 'not a Ghost export: it has no db[0].data.posts list' } };
  const meter = meterFor(limits);
  const tags = joined(list(data.posts_tags), 'tag_id', named(list(data.tags), meter), meter);
  const authors = joined(list(data.posts_authors), 'author_id', named(list(data.users), meter), meter);
  const base = typeof baseUrl === 'string' ? baseUrl.replace(/\/+$/, '') : '';
  const notices = [];
  const folders = new Map();
  const docs = [];
  for (let i = 0; i < data.posts.length; i++) {
    const post = data.posts[i] && typeof data.posts[i] === 'object' ? data.posts[i] : {};
    const title = text(post.title);
    const html = typeof post.html === 'string' ? post.html : '';
    if (!meter.spend(POST_WORK + title.length + text(post.slug).length + text(post.custom_excerpt).length)) {
      notices.push({ code: meter.limits.notice, rule: 'budget', path: `posts[${i}]`, count: data.posts.length - i, fix: 'the posts past the import budget are left out; split the export' });
      break;
    }
    const draft = text(post.status) !== 'published';
    if (draft && publishedOnly) continue;
    const folder = [draft ? 'drafts' : '', post.type === 'page' ? 'pages' : ''].filter(Boolean).join('/');
    if (!folders.has(folder)) folders.set(folder, { taken: new Set(), next: new Map() });
    const { taken, next } = folders.get(folder);
    const name = unique(slug(text(post.slug) || title).slice(0, 80).replace(/-+$/, '') || 'post', taken, next);
    const body = html.split('__GHOST_URL__').join(base);
    const read = body.trim() ? readHtml(body, { wholePage: true, limits: meter }) : { blocks: [], notices: [] };
    const meta = Object.fromEntries(
      [
        ['date', iso(post.published_at)],
        ['updated', iso(post.updated_at)],
        ['tags', tags.get(post.id) ?? ''],
        ['authors', authors.get(post.id) ?? ''],
        ['status', text(post.status)],
        ['excerpt', text(post.custom_excerpt)],
      ].filter(([, v]) => v.length),
    );
    const doc = importMeta({ ...(title ? { title } : {}), ...(Object.keys(meta).length ? { meta } : {}), blocks: read.blocks });
    docs.push({ folder, name, doc, notices: read.notices });
  }
  return { docs, notices };
}

/** Import the export `file` into `folder`: { docs: [{ output, notices }], notices } or { error, output? }. */
export function importGhost(file, folder, { ids = false, ...options } = {}) {
  let json;
  try {
    if (fs.statSync(file).size > MAX_EXPORT) return { error: { kind: 'read', message: `the export is over ${MAX_EXPORT} bytes; split it` } };
    json = fs.readFileSync(file, 'utf8');
  } catch (error) {
    return { error: { kind: 'read', message: readWords(error) } };
  }
  const got = readGhost(json, options);
  if (got.error) return got;
  const docs = [];
  for (const entry of got.docs) {
    if (ids) withIds(entry.doc, entry.notices);
    const named = path.join(entry.folder, `${entry.name}.json`);
    const target = path.join(folder, named);
    try {
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, jsonText(entry.doc));
    } catch (error) {
      return { error: { kind: 'write', message: `cannot write: ${writeWords(error)}` }, output: shown(target) };
    }
    docs.push({ output: shown(target), notices: entry.notices.map((n) => ({ ...n, entry: named })) });
  }
  return { docs, notices: got.notices };
}

/** `import ghost.json -o folder`: one doc per post; 0, or 2 when the export cannot be read or a file written. */
export function importGhostExport(file, output, opts, io) {
  if (output === undefined) throw new UsageError('importing a Ghost export needs -o naming a folder');
  if (opts.check || opts.report) throw new UsageError(`${opts.check ? '--check' : '--report'} does not read a Ghost export`);
  if (fs.existsSync(output) && !isFolder(output)) throw new UsageError('-o must name a folder when importing a Ghost export');
  const got = importGhost(file, output, { ids: opts.ids, baseUrl: opts.baseUrl, publishedOnly: opts.publishedOnly });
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
