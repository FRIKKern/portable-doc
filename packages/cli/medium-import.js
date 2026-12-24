// SPDX-License-Identifier: Apache-2.0
// `import medium-export -o folder`: Medium's account export, one doc per post .html file in posts/.
//   h3.graf--title                            the doc's title (else the page's h1.p-name)
//   h4.graf--subtitle                         meta.description
//   <time class="dt-published" datetime>      meta.date, ISO 8601
//   <a class="p-canonical" href>              meta.source, kept as text, never fetched
//   the body (data-field="body")              read as HTML by readHtml, the title and subtitle taken out,
//                                             h3 and h4 as h2 and h3; pullquotes as quotes, pre as code,
//                                             figures with their captions; Medium's footer left out
//   draft_*.html                              skipped with a notice, unless --drafts
// Each post draws on its own meter (import-work.js): the scans here are charged the post's length before
// they run, and readHtml reads the body on the same meter, so a huge or deep post is cut with the meter's
// notice. Only the posts folder's own files are read (a symlink is not one); no address is fetched.

import fs from 'node:fs';
import path from 'node:path';
import { importMeta, meterFor, readHtml } from '@portable-doc/text';
import { slug } from './anchors.js';
import { isFolder } from './check.js';
import { unique } from './feed-import.js';
import { withIds } from './import-ids.js';
import { UsageError, jsonText, readWords, writeWords } from './shared.js';
import { shown } from './words.js';

const MARK = /\bgraf--(?:title|p)\b/;
const ENTITY = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
const point = (n) => (Number.isInteger(n) && n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : '�');
const decode = (s) => s.replace(/&(?:#x([0-9a-f]{1,6})|#(\d{1,7})|(amp|lt|gt|quot|apos|nbsp));/gi, (m, hex, dec, name) => (hex ? point(parseInt(hex, 16)) : dec ? point(Number(dec)) : ENTITY[name.toLowerCase()]));
// An element's words: its tags dropped (a scan stops at the next <, so it stays linear), entities decoded.
const words = (html) => decode(html.replace(/<[^<>]*>/g, '')).replace(/\s+/g, ' ').trim();
const attr = (tag, name) => decode(new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'i').exec(tag)?.slice(1).find((v) => v !== undefined) ?? '');
const isDir = (at) => fs.lstatSync(at, { throwIfNoEntry: false })?.isDirectory() === true;
// The folder holding the posts: <folder>/posts when it is a real folder, else the folder itself.
const postsOf = (folder) => (isDir(path.join(folder, 'posts')) ? path.join(folder, 'posts') : folder);
// The post .html files directly in `dir` (a symlink is not one), sorted.
const postFiles = (dir) => fs.readdirSync(dir, { withFileTypes: true }).filter((e) => e.isFile() && /\.html?$/i.test(e.name)).map((e) => e.name).sort();
// A post's name as Medium writes it, 2019-01-15_My-Post-1a2b3c4d5e6f.html, as its slug, my-post.
const nameSlug = (name) => slug(name.replace(/\.html?$/i, '').replace(/^draft_/i, '').replace(/^\d{4}-\d{2}-\d{2}_/, '').replace(/-[0-9a-f]{8,16}$/i, ''));

/** A Medium export folder: one of the first 20 .html files of its posts/ (or of itself) has Medium's graf-- classes in its first 64 KiB. */
export function isMedium(folder) {
  try {
    const dir = postsOf(folder);
    return postFiles(dir).slice(0, 20).some((name) => {
      const fd = fs.openSync(path.join(dir, name), 'r');
      try {
        const head = Buffer.alloc(64 * 1024);
        return MARK.test(head.subarray(0, fs.readSync(fd, head, 0, head.length, 0)).toString('utf8'));
      } finally {
        fs.closeSync(fd);
      }
    });
  } catch {
    return false;
  }
}

/** The first element in `s` from `from` whose tag holds `cls`: { tag, inner, from, to }, else undefined. */
function element(s, cls, from = 0) {
  const at = s.indexOf(cls, from);
  if (at === -1) return undefined;
  const lt = s.lastIndexOf('<', at);
  const gt = s.indexOf('>', at);
  if (lt === -1 || gt === -1 || s.lastIndexOf('>', at) > lt) return undefined;
  const name = /^<([a-z][a-z0-9]*)/i.exec(s.slice(lt, Math.min(gt, lt + 20)))?.[1].toLowerCase();
  if (!name) return undefined;
  const close = s.indexOf(`</${name}`, gt);
  const end = close === -1 ? gt + 1 : s.indexOf('>', close) + 1 || s.length;
  return { tag: s.slice(lt, gt + 1), inner: close === -1 ? '' : s.slice(gt + 1, close), from: lt, to: end };
}

// `body` with its first <hr> whose tag names section-divider taken out, as
// body.replace(/<hr\b[^<>]*\bsection-divider\b[^<>]*>/i, '') takes it, in linear time: that pattern
// goes back over a tag's every section-divider when no > closes it, so an <hr holding many is a square.
// Here each <hr's tag is scanned once, to the first < or > after it, and the tags never overlap.
function withoutDivider(body) {
  const hr = /<hr\b/gi;
  const edge = /[<>]/g;
  for (let m; (m = hr.exec(body)); ) {
    edge.lastIndex = m.index + 3;
    const end = edge.exec(body);
    if (!end) break;
    if (end[0] === '>' && /\bsection-divider\b/i.test(body.slice(m.index + 3, end.index))) return body.slice(0, m.index) + body.slice(end.index + 1);
    hr.lastIndex = end.index;
  }
  return body;
}

// An ISO 8601 stamp, whole seconds without .000.
function iso(said) {
  const ms = Date.parse(said);
  return Number.isFinite(ms) && /^\d{4}-\d{2}-\d{2}/.test(said) ? new Date(ms).toISOString().replace('.000Z', 'Z') : undefined;
}

/**
 * One post's HTML as { title, meta, blocks, notices }, or { skip: { code, fix } } when it is over the
 * budget. `limits` are readMarkdown's, or a meter: the scans are charged the post's length, and
 * readHtml reads the body on the same meter.
 */
export function readMediumPost(html, limits) {
  const meter = meterFor(limits);
  const s = typeof html === 'string' ? html : '';
  if (!meter.spend(s.length)) return { skip: { code: meter.limits.notice, fix: `the post is over the import's work budget of ${meter.limits.budget}` } };
  const footer = s.indexOf('<footer');
  const field = element(s, 'data-field="body"');
  const start = field ? field.from + field.tag.length : Math.max(0, s.indexOf('<body'));
  let body = s.slice(start, footer > start ? footer : s.length);
  const title = element(body, 'graf--title') ?? element(s, 'p-name');
  const subtitle = element(body, 'graf--subtitle') ?? element(s, 'p-summary');
  // The title and subtitle out of the body (the subtitle first, as it follows the title).
  for (const part of [element(body, 'graf--subtitle'), element(body, 'graf--title')]) if (part) body = body.slice(0, part.from) + body.slice(part.to);
  body = withoutDivider(body).replace(/<(\/?)h([34])(?=[\s/>])/gi, (m, close, n) => `<${close}h${Number(n) - 1}`);
  const read = readHtml(body, { wholePage: true, limits: meter });
  const time = element(s, 'dt-published', Math.max(0, footer));
  const link = element(s, 'p-canonical', Math.max(0, footer));
  const source = link ? attr(link.tag, 'href') : '';
  const pairs = [['description', subtitle ? words(subtitle.inner) : ''], ['date', time ? iso(attr(time.tag, 'datetime')) : undefined], ['source', /^https?:\/\//i.test(source) ? source : '']];
  const meta = Object.fromEntries(pairs.filter(([, v]) => v));
  return { title: title ? words(title.inner) : '', meta, blocks: read.blocks, notices: read.notices };
}

/** Import the Medium export `folder` into `out`: { docs: [{ output, notices }], notices } or { error, output? }. */
export function importMedium(folder, out, { ids = false, drafts = false, limits, onRead } = {}) {
  const taken = new Set();
  const next = new Map();
  const docs = [];
  const notices = [];
  const dir = postsOf(folder);
  let names;
  try {
    names = postFiles(dir);
  } catch (error) {
    return { error: { kind: 'read', message: readWords(error) } };
  }
  for (const name of names) {
    onRead?.(path.relative(folder, path.join(dir, name)));
    if (!drafts && /^draft_/i.test(name)) {
      notices.push({ code: 'medium_draft_skipped', path: name, fix: 'drafts are skipped; give --drafts to import them' });
      continue;
    }
    const meter = meterFor(limits);
    let got;
    try {
      const file = path.join(dir, name);
      got = fs.statSync(file).size > meter.limits.budget ? { skip: { code: meter.limits.notice, fix: `the post is over the import's work budget of ${meter.limits.budget}` } } : readMediumPost(fs.readFileSync(file, 'utf8'), meter);
    } catch (error) {
      got = { skip: { code: 'medium_post_unreadable', fix: readWords(error) } };
    }
    if (got.skip) {
      notices.push({ ...got.skip, path: name });
      continue;
    }
    const base = unique(nameSlug(name).slice(0, 80).replace(/-+$/, '') || slug(got.title).slice(0, 80).replace(/-+$/, '') || 'post', taken, next);
    const target = path.join(out, `${base}.json`);
    try {
      fs.mkdirSync(out, { recursive: true });
      const doc = importMeta({ ...(got.title ? { title: got.title } : {}), ...(Object.keys(got.meta).length ? { meta: got.meta } : {}), blocks: got.blocks });
      if (ids) withIds(doc, got.notices);
      fs.writeFileSync(target, jsonText(doc));
    } catch (error) {
      return { error: { kind: 'write', message: `cannot write: ${writeWords(error)}` }, output: shown(target) };
    }
    docs.push({ output: shown(target), notices: got.notices.map((n) => ({ ...n, post: name })) });
  }
  return { docs, notices };
}

/** `import medium-export -o folder`: one doc per published post; 0, or 2 when the folder cannot be read or a file written. */
export function runMedium(folder, output, opts, io) {
  if (output === undefined) throw new UsageError('importing a Medium export needs -o naming a folder');
  const other = ['check', 'report', 'watch'].find((k) => opts[k]);
  if (other) throw new UsageError(`--${other} does not read a Medium export`);
  const inside = path.relative(path.resolve(folder), path.resolve(output));
  if (!inside || (inside !== '..' && !inside.startsWith(`..${path.sep}`) && !path.isAbsolute(inside))) throw new UsageError('-o cannot be inside the input folder');
  if (fs.existsSync(output) && !isFolder(output)) throw new UsageError('-o must name a folder when importing a Medium export');
  const got = importMedium(folder, output, { ids: opts.ids, drafts: opts.drafts, onRead: io.onRead });
  if (got.error) {
    if (opts.json) io.stdout(jsonText({ ok: false, file: shown(folder), ...(got.output ? { output: got.output } : {}), error: got.error }));
    else io.stderr(`${got.output ?? shown(folder)}: ${got.error.message}\n`);
    return 2;
  }
  if (opts.json) io.stdout(jsonText({ ok: true, file: shown(folder), files: got.docs, notices: got.notices }));
  else {
    io.stdout(got.docs.map((d) => `${shown(folder)} -> ${d.output}\n`).join(''));
    const all = [...got.notices.map((n) => ({ ...n, post: n.path, path: '' })), ...got.docs.flatMap((d) => d.notices)];
    const lines = all.map((n) => `${shown(folder)}:${n.post}: ${n.code}${n.path ? ` at ${n.path}` : ''}${n.fix ? `: ${n.fix}` : ''}\n`);
    if (lines.length) io.stderr(lines.join(''));
  }
  return 0;
}
