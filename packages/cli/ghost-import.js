// SPDX-License-Identifier: Apache-2.0
// `import ghost.json -o folder`: a Ghost blog export (Settings > Labs > Export: one JSON file, db[0].data
// with posts, tags, posts_tags, users and posts_authors). One doc per post of type post or page:
//   slug (else a slug of the title)   the file, under posts/ or pages/, or drafts/ when not published
//   title                             the doc's title
//   published_at / updated_at         meta.date / meta.updated, ISO 8601
//   posts_tags + tags                 meta.tags, in their sort_order
//   posts_authors + users             meta.author (one name, or a list), in their sort_order
//   status                            meta.status, as written (published, draft, scheduled, sent)
//   custom_excerpt                    meta.excerpt
//   html                              the blocks, read as an HTML page is (readHtml, fromHtml's reader), with
//                                     __GHOST_URL__ (the site's own address) in it as baseUrl when given, else
//                                     dropped, so __GHOST_URL__/x reads /x: the HTML reader keeps no address it
//                                     does not know as one (one ghost_url_relative notice counts those posts)
// Lexical and mobiledoc are never parsed: html is what Ghost rendered from them. Every step (each tag, user,
// join row and post, each post's HTML) draws on the import's one meter (import-work.js), so a huge or hostile
// export is cut where the work passes the budget. Image addresses and __GHOST_URL__ are only names: nothing
// is fetched, and the input file is the one thing read.
// It is no row of import's table (import-formats.js): .json is a doc to convert, so import alone tells
// this export by its content.

import fs from 'node:fs';
import path from 'node:path';
import { importMeta, meterFor, readHtml } from '@portable-doc/text';
import { slug } from './anchors.js';
import { isFolder } from './check.js';
import { MAX_ENTRIES, unique } from './feed-import.js';
import { withIds } from './import-ids.js';
import { notJson } from './json.js';
import { UsageError, jsonText, readWords, writeWords } from './shared.js';
import { shown } from './words.js';

/** The largest export read, in bytes. */
export const MAX_GHOST = 256 * 1024 * 1024;
/** The placeholder Ghost writes for the site's own address, with the slash after it. */
const GHOST_URL = /__GHOST_URL__(\/?)/g;
// What one post costs the meter before its HTML (about a short paragraph), and one tag, user or join row.
const POST_WORK = 256;
const ROW_WORK = 16;

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const str = (v) => (typeof v === 'string' ? v : '');
const rows = (v) => (Array.isArray(v) ? v : []);
const squash = (s) => s.replace(/\s+/g, ' ').trim();
// A date as ISO 8601 (Ghost writes 2024-01-15T09:30:00.000Z; older exports milliseconds), else undefined.
const iso = (v) => {
  const t = typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v) ? Date.parse(v) : typeof v === 'number' ? v : NaN;
  return Number.isFinite(t) && Math.abs(t) <= 8.64e15 ? new Date(t).toISOString().replace(/\.000Z$/, 'Z') : undefined;
};

/** A .json file whose text opens as an object with a "db" list: a Ghost export, not a doc. */
export function isGhost(file) {
  if (typeof file !== 'string' || !/\.json$/i.test(file)) return false;
  try {
    const fd = fs.openSync(file, 'r');
    try {
      const head = Buffer.alloc(4096);
      const text = head.subarray(0, fs.readSync(fd, head, 0, head.length, 0)).toString('utf8');
      return /^\uFEFF?\s*\{\s*"db"\s*:\s*\[/.test(text);
    } finally {
      fs.closeSync(fd);
    }
  } catch {
    return false;
  }
}

/**
 * An export's text as { docs: [{ folder, name, doc, notices }], notices }: each doc goes to
 * `folder`/`name`.json, `name` clash-safe within its folder. { error: { kind, message } } when it is not
 * one. `publishedOnly` leaves out every post whose status is not published; `baseUrl` replaces
 * __GHOST_URL__ in the HTML (else it reads as /). `limits` are readHtml's; every step draws on one meter. Fetches nothing.
 */
export function readGhost(text, { publishedOnly = false, baseUrl, limits } = {}) {
  let data;
  try {
    data = JSON.parse(typeof text === 'string' ? text.replace(/^\uFEFF/, '') : '');
  } catch {
    return { error: { kind: 'read', message: notJson(typeof text === 'string' ? text.replace(/^\uFEFF/, '') : '') } };
  }
  const db = isObject(data) && Array.isArray(data.db) && isObject(data.db[0]) ? data.db[0].data : undefined;
  if (!isObject(db) || !Array.isArray(db.posts)) return { error: { kind: 'read', message: 'not a Ghost export: it has no db[0].data.posts' } };
  const meter = meterFor(limits);
  const base = typeof baseUrl === 'string' ? baseUrl.replace(/\/+$/, '') : undefined;
  // Each tag's and user's name by its id, then each post's names by its id, in sort_order.
  const names = (list) => {
    const by = new Map();
    for (const row of rows(list)) {
      if (!meter.spend(ROW_WORK)) break;
      if (isObject(row) && str(row.name).trim()) by.set(String(row.id), row.name.trim());
    }
    return by;
  };
  const joined = (list, key, named) => {
    const by = new Map();
    for (const row of rows(list)) {
      if (!meter.spend(ROW_WORK)) break;
      const name = isObject(row) ? named.get(String(row[key])) : undefined;
      if (name === undefined) continue;
      if (!by.has(String(row.post_id))) by.set(String(row.post_id), []);
      by.get(String(row.post_id)).push({ at: Number(row.sort_order) || 0, name });
    }
    return (id) => [...new Set((by.get(id) ?? []).sort((a, b) => a.at - b.at).map((e) => e.name))];
  };
  const tagsOf = joined(db.posts_tags, 'tag_id', names(db.tags));
  const authorsOf = joined(db.posts_authors, 'author_id', names(db.users));
  const notices = [];
  const left = {};
  const kept = [];
  let read = 0;
  let relative = 0;
  for (const post of db.posts) {
    if (!meter.spend(POST_WORK)) break;
    read += 1;
    if (!isObject(post)) continue;
    const type = str(post.type) || (post.page === true || post.page === 1 ? 'page' : 'post');
    const status = str(post.status) || 'published';
    const why = type !== 'post' && type !== 'page' ? type : publishedOnly && status !== 'published' ? `${status} ${type}` : '';
    if (why) left[why] = (left[why] ?? 0) + 1;
    else kept.push({ post, type, status });
  }
  if (read < db.posts.length) notices.push({ code: meter.limits.notice, rule: 'budget', path: 'db[0].data.posts', posts: db.posts.length - read, fix: `the export is over the import budget: ${db.posts.length - read} post(s) not read; split it` });
  const count = Object.values(left).reduce((a, b) => a + b, 0);
  if (count) notices.push({ code: 'ghost_posts_left_out', path: 'db[0].data.posts', count, kinds: left, fix: `not a post or page${publishedOnly ? ', or not published' : ''}: ${Object.entries(left).map(([k, n]) => `${n} ${k}`).join(', ')}` });
  if (kept.length > MAX_ENTRIES) notices.push({ code: 'ghost_entries_left_out', path: 'db[0].data.posts', count: kept.length - MAX_ENTRIES, fix: `an export imports at most ${MAX_ENTRIES} posts and pages; split it` });
  const taken = new Map();
  const docs = [];
  for (const { post, type, status } of kept.slice(0, MAX_ENTRIES)) {
    const folder = status === 'published' ? `${type}s` : 'drafts';
    if (!taken.has(folder)) taken.set(folder, { names: new Set(), next: new Map() });
    const title = str(post.title).trim();
    const name = unique(slug((str(post.slug) || title).slice(0, 200)).slice(0, 80).replace(/-+$/, '') || type, taken.get(folder).names, taken.get(folder).next);
    const raw = str(post.html);
    // Past the budget a post keeps its title and meta, and its HTML is not read: the notice says so.
    const spent = raw.trim() !== '' && !meter.spend(raw.length);
    if (!spent && base === undefined && raw.includes('__GHOST_URL__')) relative += 1;
    const html = spent ? raw : raw.replace(GHOST_URL, (_, slash) => (base === undefined ? '/' : `${base}${slash}`));
    const got = html.trim() && !spent ? readHtml(html, { wholePage: true, limits: meter }) : { blocks: [], notices: spent ? [{ code: meter.limits.notice, rule: 'budget', path: '/blocks', line: 1, lines: 1 }] : [] };
    const id = String(post.id);
    const meta = Object.fromEntries(
      [
        ['date', iso(post.published_at)],
        ['updated', iso(post.updated_at)],
        ['status', status],
        ['tags', tagsOf(id)],
        ['authors', authorsOf(id)],
        ['excerpt', squash(str(post.custom_excerpt))],
      ].filter(([, v]) => v !== undefined && v.length),
    );
    docs.push({ folder, name, doc: importMeta({ ...(title ? { title } : {}), meta, blocks: got.blocks }), notices: got.notices });
  }
  if (relative) notices.push({ code: 'ghost_url_relative', path: 'db[0].data.posts', count: relative, fix: `${relative} post(s) name the site as __GHOST_URL__, written as /: give --base-url <the site's address> for full addresses` });
  return { docs, notices };
}

/** Import the export `file` into `folder`: { docs: [{ output, notices }], notices } or { error, output? }. */
export function importGhost(file, folder, { ids = false, publishedOnly = false, baseUrl } = {}) {
  let text;
  try {
    if (fs.statSync(file).size > MAX_GHOST) return { error: { kind: 'read', message: `the export is over ${MAX_GHOST} bytes; split it` } };
    text = fs.readFileSync(file, 'utf8');
  } catch (error) {
    return { error: { kind: 'read', message: readWords(error) } };
  }
  const got = readGhost(text, { publishedOnly, baseUrl });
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
    docs.push({ output: shown(target), notices: entry.notices.map((n) => ({ ...n, entry: `${entry.folder}/${entry.name}.json` })) });
  }
  return { docs, notices: got.notices };
}

/** `import ghost.json -o folder`: one doc per post and page; 0, or 2 when the export cannot be read or a file written. */
export function importGhostExport(file, output, opts, io) {
  if (output === undefined) throw new UsageError('importing a Ghost export needs -o naming a folder');
  if (opts.check || opts.report) throw new UsageError(`${opts.check ? '--check' : '--report'} does not read a Ghost export`);
  if (fs.existsSync(output) && !isFolder(output)) throw new UsageError('-o must name a folder when importing a Ghost export');
  if (opts.baseUrl !== undefined && !/^https?:\/\/[^\s"'<>]+$/i.test(opts.baseUrl)) throw new UsageError('--base-url takes an http or https address');
  const got = importGhost(file, output, { ids: opts.ids, publishedOnly: opts.publishedOnly === true, baseUrl: opts.baseUrl });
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
