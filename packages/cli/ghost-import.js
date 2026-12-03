// SPDX-License-Identifier: Apache-2.0
// `import ghost.json -o folder`: a Ghost blog export (Settings > Labs > Export: one JSON file whose
// db[0].data holds posts, tags, posts_tags, users and posts_authors). One doc per post:
//   slug (else a slug of the title)        the file, under posts/ or pages/ (type page), or drafts/ when
//                                          not published (draft, scheduled); --published-only leaves those out
//   title                                  the doc's title
//   published_at, updated_at               meta.date and meta.updated, ISO 8601
//   posts_tags -> tags                     meta.tags, in their sort_order
//   posts_authors -> users                 meta.author (a list for more than one), in their sort_order
//   status                                 meta.status, as written (published, draft, scheduled)
//   custom_excerpt                         meta.excerpt
//   html                                   the blocks, read as an HTML page is (readHtml, fromHtml's reader);
//                                          __GHOST_URL__ in it is the base address given, else the site's root,
//                                          /content/… (an address left as __GHOST_URL__/… is no address, so dropped)
// lexical and mobiledoc are left alone: Ghost writes html beside them. Every step (each row of each table,
// each post and its html) is charged on the import's one meter (import-work.js), and each html is read on the
// same meter, so a huge or hostile export is cut where the work passes the budget. The file is read once and
// nothing else is: no address (an image's, __GHOST_URL__) is fetched. It is no row of import's table
// (import-formats.js): .json is a doc to convert and the playground, so import alone tells it by its content.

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
export const MAX_GHOST = 256 * 1024 * 1024;
// What a post costs the meter beside its words: a doc, its file and its meta, about what 256 bytes of text cost.
const POST_WORK = 256;
const TABLES = 'db[0].data';

/** A .json file whose text opens as an object whose first key is "db" holding an array: a Ghost export, not a doc. */
export function isGhost(file) {
  if (typeof file !== 'string' || !/\.json$/i.test(file)) return false;
  try {
    const fd = fs.openSync(file, 'r');
    try {
      const head = Buffer.alloc(4096);
      const text = head.subarray(0, fs.readSync(fd, head, 0, head.length, 0)).toString('utf8');
      return /^﻿?\s*\{\s*"db"\s*:\s*\[/.test(text);
    } finally {
      fs.closeSync(fd);
    }
  } catch {
    return false;
  }
}

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const text = (v) => (typeof v === 'string' ? v.trim() : '');
// Ghost's stamps (2024-01-15T09:30:00.000Z, or an older 2024-01-15 09:30:00, UTC) as ISO 8601.
function iso(v) {
  const m = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}:\d{2})(?:\.\d+)?(Z|[+-]\d{2}:?\d{2})?$/.exec(text(v));
  return m ? `${m[1]}T${m[2]}${m[3] ?? 'Z'}` : '';
}

/**
 * Each object row of `rows` to `take`, every one charged on `meter` (2 and its `size`); false once the
 * meter runs out, the rest not taken. The one loop over a table.
 */
function each(rows, meter, take, size = () => 0) {
  for (const row of Array.isArray(rows) ? rows : []) {
    if (!meter.spend(2 + size(row))) return false;
    if (isObject(row)) take(row);
  }
  return true;
}

// A join table (posts_tags, posts_authors) as post id -> the names `names` gives its `key` ids, by sort_order.
function joined(rows, key, names, meter) {
  const by = new Map();
  const whole = each(rows, meter, (row) => {
    const name = names.get(row[key]);
    if (!name) return;
    if (!by.has(row.post_id)) by.set(row.post_id, []);
    by.get(row.post_id).push({ name, at: Number.isFinite(row.sort_order) ? row.sort_order : 0 });
  });
  const lists = new Map([...by].map(([id, list]) => [id, [...new Set(list.sort((a, b) => a.at - b.at).map((e) => e.name))]]));
  return { lists, whole };
}

/**
 * A Ghost export's text as { docs: [{ folder, name, doc, notices }], notices }: each doc goes to
 * `folder`/`name`.json, `name` clash-safe within its folder. { error: { kind, message } } when it is not
 * one. `publishedOnly` leaves out every post whose status is not published; `baseUrl` stands for
 * __GHOST_URL__ in the html. Fetches nothing.
 */
export function readGhost(source, { publishedOnly = false, baseUrl, limits } = {}) {
  let root;
  try {
    root = JSON.parse(typeof source === 'string' ? source.replace(/^﻿/, '') : '');
  } catch (error) {
    return { error: { kind: 'read', message: `not JSON: ${error.message}` } };
  }
  const data = Array.isArray(root?.db) && isObject(root.db[0]) ? root.db[0].data : undefined;
  if (!isObject(data) || !Array.isArray(data.posts)) return { error: { kind: 'read', message: 'not a Ghost export: it has no db[0].data.posts' } };
  const meter = meterFor(limits);
  const base = typeof baseUrl === 'string' ? baseUrl.replace(/\/+$/, '') : undefined;
  const names = (rows, field) => {
    const map = new Map();
    each(rows, meter, (row) => text(row[field]) && map.set(row.id, text(row[field])), (row) => text(row?.[field]).length);
    return map;
  };
  const tags = joined(data.posts_tags, 'tag_id', names(data.tags, 'name'), meter);
  const authors = joined(data.posts_authors, 'author_id', names(data.users, 'name'), meter);
  const notices = [];
  const left = {};
  const named = new Map();
  const docs = [];
  let cut = 0;
  let rooted = 0;
  data.posts.every((post, at) => {
    const title = text(post?.title);
    if (!meter.spend(POST_WORK + title.length)) {
      cut = data.posts.length - at;
      return false;
    }
    if (!isObject(post)) return true;
    const type = post.type === 'page' ? 'page' : 'post';
    const status = text(post.status) || 'published';
    if (publishedOnly && status !== 'published') {
      left[`${status} ${type}`] = (left[`${status} ${type}`] ?? 0) + 1;
      return true;
    }
    const folder = status === 'published' ? `${type}s` : 'drafts';
    if (!named.has(folder)) named.set(folder, { taken: new Set(), next: new Map() });
    const name = unique(slug(text(post.slug) || title).slice(0, 80).replace(/-+$/, '') || type, named.get(folder).taken, named.get(folder).next);
    const html = typeof post.html === 'string' ? post.html : '';
    // Past the budget a post keeps its title and meta, and its html is not read: the notice says so.
    const spent = html.trim() !== '' && !meter.spend(html.length);
    const ready = spent || !html.includes('__GHOST_URL__') ? html : html.replace(/__GHOST_URL__(\/?)/g, (_, slash) => (base === undefined ? '/' : `${base}${slash}`));
    if (ready !== html && base === undefined) rooted += 1;
    const read = ready.trim() && !spent ? readHtml(ready, { wholePage: true, limits: meter }) : { blocks: [], notices: spent ? [{ code: meter.limits.notice, rule: 'budget', path: '/blocks', line: 1, lines: 1 }] : [] };
    const meta = Object.fromEntries(
      [
        ['date', iso(post.published_at)],
        ['updated', iso(post.updated_at)],
        ['status', status],
        ['tags', tags.lists.get(post.id) ?? []],
        ['authors', authors.lists.get(post.id) ?? []],
        ['excerpt', text(post.custom_excerpt).replace(/\s+/g, ' ')],
      ].filter(([, v]) => v.length),
    );
    docs.push({ folder, name, doc: importMeta({ ...(title ? { title } : {}), meta, blocks: read.blocks }), notices: read.notices });
    return true;
  });
  if (!tags.whole || !authors.whole || cut) notices.push({ code: meter.limits.notice, rule: 'budget', path: TABLES, posts: cut, fix: `the export is over the import budget: ${cut ? `${cut} post(s) left out` : 'tags or authors left out'}; split it` });
  if (rooted) notices.push({ code: 'ghost_url_rooted', path: `${TABLES}.posts`, count: rooted, fix: `${rooted} post(s) name the site as __GHOST_URL__, written /…; give --base-url https://… for full addresses` });
  const count = Object.values(left).reduce((a, b) => a + b, 0);
  if (count) notices.push({ code: 'ghost_posts_left_out', path: `${TABLES}.posts`, count, kinds: left, fix: `not published: ${Object.entries(left).map(([k, n]) => `${n} ${k}`).join(', ')}` });
  return { docs, notices };
}

/** Import the export `file` into `folder`: { docs: [{ output, notices }], notices } or { error, output? }. */
export function importGhost(file, folder, { ids = false, publishedOnly = false, baseUrl } = {}) {
  let source;
  try {
    if (fs.statSync(file).size > MAX_GHOST) return { error: { kind: 'read', message: `the export is over ${MAX_GHOST} bytes; split it` } };
    source = fs.readFileSync(file, 'utf8');
  } catch (error) {
    return { error: { kind: 'read', message: readWords(error) } };
  }
  const got = readGhost(source, { publishedOnly, baseUrl });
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
  if (opts.baseUrl !== undefined && !/^https?:\/\/[^\s/]+/i.test(opts.baseUrl)) throw new UsageError('--base-url takes an http or https address, https://blog.example');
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
