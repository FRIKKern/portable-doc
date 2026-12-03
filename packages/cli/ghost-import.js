// SPDX-License-Identifier: Apache-2.0
// `import ghost.json -o folder`: a Ghost blog export (Settings > Labs > Export: { db: [{ meta, data }] },
// data holding posts, tags, posts_tags, users and posts_authors). One doc per post or page:
//   slug (else a slug of the title)   the file, under posts/ or pages/, or drafts/ when not published
//   title                             the doc's title
//   published_at / updated_at         meta.date / meta.updated, ISO 8601
//   posts_tags -> tags                meta.tags, by sort_order
//   posts_authors -> users            meta.author, by sort_order: one a string, more a list (an old
//                                     export's author_id when none)
//   status                            meta.status, as written (published, draft, scheduled, sent)
//   custom_excerpt                    meta.excerpt
//   html                              the blocks, read as an HTML page is (readHtml, fromHtml's reader)
// __GHOST_URL__ in the html is Ghost's stand-in for the site's address: replaced by --base-url when it is
// given, else dropped, so the address is a path from the site's root (/content/images/…; one notice counts
// them), as __GHOST_URL__/… is no address a doc keeps. Every address, images too, is only a name: nothing is
// fetched. lexical
// and mobiledoc are never walked; html is Ghost's own rendering of them. Each post, tag, user and join
// row costs the import's one meter (import-work.js), and each post's html is read on the same meter, so a
// huge or hostile export is cut where the work passes the budget. The file is read once and nothing else is.
// It is no row of import's table (import-formats.js): .json is a doc to convert, so import alone tells
// this export by its content.

import fs from 'node:fs';
import path from 'node:path';
import { importMeta, meterFor, readHtml } from '@portable-doc/text';
import { slug } from './anchors.js';
import { isFolder } from './check.js';
import { unique } from './feed-import.js';
import { withIds } from './import-ids.js';
import { UsageError, jsonText, readWords, writeWords } from './shared.js';
import { shown } from './words.js';

/** The most posts and pages one export imports; past it the rest are left out with one notice. */
export const MAX_GHOST_POSTS = 10_000;
/** The largest export read, in bytes. */
export const MAX_GHOST_JSON = 256 * 1024 * 1024;
export const GHOST_POSTS_LEFT_OUT = 'ghost_posts_left_out';
export const GHOST_URL_SITE_RELATIVE = 'ghost_url_site_relative';
// What one post costs the meter before its html; a tag, user or join row costs JOIN_WORK.
const POST_WORK = 4000;
const JOIN_WORK = 16;

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const list = (v) => (Array.isArray(v) ? v : []);
const str = (v) => (typeof v === 'string' ? v : '');
const key = (v) => (typeof v === 'string' || typeof v === 'number' ? String(v) : '');
// Ghost writes 2024-01-15T09:30:00.000Z; an older export 2024-01-15 09:30:00 (UTC).
const iso = (v) => {
  const s = str(v).trim().replace(' ', 'T');
  const t = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(s) ? Date.parse(/[zZ]|[+-]\d{2}:?\d{2}$/.test(s) ? s : `${s}Z`) : NaN;
  return Number.isFinite(t) ? new Date(t).toISOString().replace(/\.000Z$/, 'Z') : '';
};

/** A .json file whose text opens as { "db": [ …: a Ghost export, not a doc. */
export function isGhost(file) {
  if (typeof file !== 'string' || !/\.json$/i.test(file)) return false;
  try {
    const fd = fs.openSync(file, 'r');
    try {
      const head = Buffer.alloc(256);
      const text = head.subarray(0, fs.readSync(fd, head, 0, head.length, 0)).toString('utf8');
      return /^﻿?\s*\{\s*"db"\s*:\s*\[/.test(text);
    } finally {
      fs.closeSync(fd);
    }
  } catch {
    return false;
  }
}

// Each post's names from a join table (post_id -> other id), in sort_order, every row charged on the meter.
function joined(rows, other, names, meter) {
  const by = new Map();
  for (const row of rows) {
    if (!meter.spend(JOIN_WORK)) break;
    const name = isObject(row) ? names.get(key(row[other])) : undefined;
    if (!name) continue;
    const post = key(row.post_id);
    if (!by.has(post)) by.set(post, []);
    by.get(post).push([Number(row.sort_order) || 0, name]);
  }
  for (const [post, pairs] of by) by.set(post, [...new Set(pairs.sort((a, b) => a[0] - b[0]).map((p) => p[1]))]);
  return by;
}

// Each row's id to its name (else its slug), every row charged on the meter.
function named(rows, meter) {
  const names = new Map();
  for (const row of rows) {
    if (!meter.spend(JOIN_WORK)) break;
    const name = isObject(row) ? (str(row.name) || str(row.slug)).trim() : '';
    if (name) names.set(key(row.id), name);
  }
  return names;
}

/**
 * A Ghost export's text as { docs: [{ folder, name, doc, notices }], notices }: each doc goes to
 * `folder`/`name`.json, `name` clash-safe within its folder. { error: { kind, message } } when it is not
 * one. `publishedOnly` leaves out every post not published; `baseUrl` replaces __GHOST_URL__ (else it is
 * dropped, the address a path from the site's root). Fetches nothing.
 */
export function readGhost(text, { publishedOnly = false, baseUrl, limits } = {}) {
  let data;
  try {
    data = JSON.parse(typeof text === 'string' ? text.replace(/^﻿/, '') : '');
  } catch (error) {
    return { error: { kind: 'read', message: `not JSON: ${error.message}` } };
  }
  data = isObject(data) && Array.isArray(data.db) && isObject(data.db[0]) ? data.db[0].data : undefined;
  if (!isObject(data) || !Array.isArray(data.posts)) return { error: { kind: 'read', message: 'not a Ghost export: it has no db[0].data.posts' } };
  const meter = meterFor(limits);
  const tags = joined(list(data.posts_tags), 'tag_id', named(list(data.tags), meter), meter);
  const users = named(list(data.users), meter);
  const authors = joined(list(data.posts_authors), 'author_id', users, meter);
  const base = typeof baseUrl === 'string' ? baseUrl.replace(/\/+$/, '') : undefined;
  const notices = [];
  const left = {};
  const names = new Map();
  const docs = [];
  let cut = 0;
  let kept = 0;
  let relative = 0;
  for (let at = 0; at < data.posts.length; at++) {
    if (!meter.spend(POST_WORK)) {
      cut = data.posts.length - at;
      break;
    }
    const post = data.posts[at];
    if (!isObject(post)) continue;
    const type = post.type === 'page' || post.page === true || post.page === 1 ? 'page' : 'post';
    const status = str(post.status) || 'published';
    const live = status === 'published' || status === 'sent';
    if (publishedOnly && !live) {
      left[`${status} ${type}`] = (left[`${status} ${type}`] ?? 0) + 1;
      continue;
    }
    if (++kept > MAX_GHOST_POSTS) continue;
    const folder = live ? `${type}s` : 'drafts';
    if (!names.has(folder)) names.set(folder, { taken: new Set(), next: new Map() });
    const title = str(post.title).trim();
    const name = unique(slug(str(post.slug) || title.slice(0, 200)).slice(0, 80).replace(/-+$/, '') || type, names.get(folder).taken, names.get(folder).next);
    const parts = str(post.html).split('__GHOST_URL__');
    if (base === undefined) relative += parts.length - 1;
    const html = parts.join(base ?? '');
    // Past the budget a post keeps its title and meta, and its html is not read: the notice says so.
    const spent = html.trim() !== '' && !meter.spend(html.length);
    const read = html.trim() && !spent ? readHtml(html, { wholePage: true, limits: meter }) : { blocks: [], notices: spent ? [{ code: meter.limits.notice, rule: 'budget', path: '/blocks', line: 1, lines: 1 }] : [] };
    const id = key(post.id);
    const meta = Object.fromEntries(
      [
        ['date', iso(post.published_at)],
        ['updated', iso(post.updated_at)],
        ['tags', tags.get(id) ?? []],
        ['author', authors.get(id) ?? (users.has(key(post.author_id)) ? [users.get(key(post.author_id))] : [])],
        ['status', status],
        ['excerpt', str(post.custom_excerpt).replace(/\s+/g, ' ').trim()],
      ].filter(([, v]) => v.length),
    );
    docs.push({ folder, name, doc: importMeta({ ...(title ? { title } : {}), meta, blocks: read.blocks }), notices: read.notices });
  }
  if (cut) notices.push({ code: meter.limits.notice, rule: 'budget', path: 'posts', posts: cut, fix: `the export is over the import budget: ${cut} post(s) not read; split it` });
  if (relative) notices.push({ code: GHOST_URL_SITE_RELATIVE, path: 'posts', count: relative, fix: `${relative} __GHOST_URL__ address(es) kept as paths from the site's root; give --base-url to make them full` });
  const count = Object.values(left).reduce((a, b) => a + b, 0);
  if (count) notices.push({ code: GHOST_POSTS_LEFT_OUT, path: 'posts', count, kinds: left, fix: `not published: ${Object.entries(left).map(([k, n]) => `${n} ${k}`).join(', ')}` });
  if (kept > MAX_GHOST_POSTS) notices.push({ code: 'ghost_entries_left_out', path: 'posts', count: kept - MAX_GHOST_POSTS, fix: `an export imports at most ${MAX_GHOST_POSTS} posts and pages; split it` });
  return { docs, notices };
}

/** Import the export `file` into `folder`: { docs: [{ output, notices }], notices } or { error, output? }. */
export function importGhost(file, folder, { ids = false, publishedOnly = false, baseUrl } = {}) {
  let text;
  try {
    if (fs.statSync(file).size > MAX_GHOST_JSON) return { error: { kind: 'read', message: `the export is over ${MAX_GHOST_JSON} bytes; split it` } };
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
    const at = `${entry.folder}/${entry.name}.json`;
    docs.push({ output: shown(target), notices: entry.notices.map((n) => ({ ...n, entry: at })) });
  }
  return { docs, notices: got.notices };
}

/** `import ghost.json -o folder`: one doc per post and page; 0, or 2 when the export cannot be read or a file written. */
export function importGhostExport(file, output, opts, io) {
  if (output === undefined) throw new UsageError('importing a Ghost export needs -o naming a folder');
  if (opts.check || opts.report) throw new UsageError(`${opts.check ? '--check' : '--report'} does not read a Ghost export`);
  if (fs.existsSync(output) && !isFolder(output)) throw new UsageError('-o must name a folder when importing a Ghost export');
  if (opts.baseUrl !== undefined && !/^https?:\/\/[^\s/?#]+/i.test(opts.baseUrl)) throw new UsageError('--base-url takes the http or https address the blog lives at');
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
