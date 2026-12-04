// SPDX-License-Identifier: Apache-2.0
// publish and index --sitemap: sitemap.xml with each page's address and the day its doc last changed, and robots.txt naming it.

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { pageUrl } from './index-file.js';
import { shown } from './words.js';
import { writeWords } from './shared.js';

/** The most addresses one sitemap file holds, as the protocol allows; more are split under a sitemap index. */
export const MAX_URLS = 50000;
const HEAD = '<?xml version="1.0" encoding="UTF-8"?>\n';
const NS = 'http://www.sitemaps.org/schemas/sitemap/0.9';
const ENTITY = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' };
const xml = (s) => s.replace(/[&<>"']/g, (c) => ENTITY[c]);
const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** Whether a doc stays out of the sitemap: its meta.draft or meta.noindex is true. */
export function unlisted(doc) {
  const meta = typeof doc === 'object' && doc !== null && !Array.isArray(doc) ? doc.meta : undefined;
  return typeof meta === 'object' && meta !== null && (meta.draft === true || meta.noindex === true);
}

/**
 * The day of the last commit that touched each file under `dir`, by its /-separated path there: one `git log`,
 * run with no shell. Empty when `dir` is outside git or git cannot run.
 */
export function gitDates(dir) {
  const dates = new Map();
  const run = spawnSync('git', ['-C', dir, 'log', '--format=%x01%cs', '--name-only', '-z', '--relative', '--', '.'], { stdio: ['ignore', 'pipe', 'ignore'], encoding: 'utf8', maxBuffer: 1 << 28 });
  if (run.status !== 0 || typeof run.stdout !== 'string') return dates;
  let date = null;
  let first = false;
  // Newest first: "\x01<day>", then the commit's names, each NUL-ended, the first led by a newline.
  for (const part of run.stdout.split('\0')) {
    if (part.startsWith('\x01')) {
      date = DAY.test(part.slice(1)) ? part.slice(1) : null;
      first = true;
      continue;
    }
    const name = first && part.startsWith('\n') ? part.slice(1) : part;
    first = false;
    if (date !== null && name !== '' && !dates.has(name)) dates.set(name, date);
  }
  return dates;
}

/** The day `file` last changed as YYYY-MM-DD: its last commit's, from `dates` (gitDates of `dir`), else its modified time's (UTC); null when unreadable. */
export function lastmodOf(file, dir, dates) {
  const day = dates.get(path.relative(dir, file).split(path.sep).join('/'));
  if (day !== undefined) return day;
  try {
    return fs.statSync(file).mtime.toISOString().slice(0, 10);
  } catch {
    return null;
  }
}

/**
 * The sitemap entries of `docs` ([{ file, rel, dir, doc }], rel its /-separated path under folder `dir`): each doc
 * not unlisted, at its address under `root` (a URL ending in /) with .json, .md or .markdown replaced by `ext`, its
 * lastmod, and start for the top `index` doc (else the first doc).
 */
export function sitemapPages(docs, root, ext) {
  const byDir = new Map();
  const listed = docs.filter((d) => !unlisted(d.doc));
  const home = listed.find((d) => /^index\.(?:json|md|markdown)$/i.test(d.rel)) ?? listed[0];
  return listed.map((d) => {
    if (!byDir.has(d.dir)) byDir.set(d.dir, gitDates(d.dir));
    return { loc: pageUrl(d.rel, root, ext), lastmod: lastmodOf(d.file, d.dir, byDir.get(d.dir)), start: d === home };
  });
}

/**
 * The sitemap files of `pages` ([{ loc, lastmod, start }]), entries sorted by address: sitemap.xml alone up to
 * MAX_URLS, else sitemap-1.xml, sitemap-2.xml, ... and sitemap.xml as their index, each file at its name under `root`.
 */
export function sitemapFiles(pages, root) {
  const sorted = pages.slice().sort((a, b) => (a.loc < b.loc ? -1 : a.loc > b.loc ? 1 : 0));
  const url = (p) => `  <url>\n    <loc>${xml(p.loc)}</loc>\n${p.lastmod ? `    <lastmod>${p.lastmod}</lastmod>\n` : ''}    <priority>${p.start ? '1.0' : '0.5'}</priority>\n  </url>\n`;
  const urlset = (list) => `${HEAD}<urlset xmlns="${NS}">\n${list.map(url).join('')}</urlset>\n`;
  const files = new Map();
  if (sorted.length <= MAX_URLS) return files.set('sitemap.xml', urlset(sorted));
  for (let i = 0; i < sorted.length; i += MAX_URLS) files.set(`sitemap-${files.size + 1}.xml`, urlset(sorted.slice(i, i + MAX_URLS)));
  const parts = [...files.keys()].map((name) => `  <sitemap>\n    <loc>${xml(new URL(name, root).href)}</loc>\n  </sitemap>\n`);
  return files.set('sitemap.xml', `${HEAD}<sitemapindex xmlns="${NS}">\n${parts.join('')}</sitemapindex>\n`);
}

/** robots.txt letting every crawler in and naming the sitemap under `root`. */
export const robotsTxt = (root) => `User-agent: *\nAllow: /\n\nSitemap: ${new URL('sitemap.xml', root).href}\n`;

// A line inside a sitemap file sitemapFiles writes: an entry's tags, or its loc, lastmod or priority.
const LINE = /^(?: {2}<\/?(?:url|sitemap)>| {4}<(loc|lastmod|priority)>[^<]*<\/\1>)$/;

/** Whether `text` is a sitemap file sitemapFiles writes: our head, a urlset or sitemapindex of the sitemaps.org namespace, and only the lines it writes. */
export function isOurSitemap(text) {
  // A checkout may have turned our \n into \r\n (git autocrlf) or an editor added a byte order mark: still ours.
  const lines = text.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').split('\n');
  const top = /^<(urlset|sitemapindex) xmlns="([^"]*)">$/.exec(lines[1] ?? '');
  return `${lines[0]}\n` === HEAD && top !== null && top[2] === NS && lines.at(-1) === '' && lines.at(-2) === `</${top[1]}>` && lines.slice(2, -2).every((l) => LINE.test(l));
}

/** Whether the file at `file` may be written over without --force: there is none, or it is a sitemap sitemapFiles wrote. */
function ours(file) {
  try {
    return isOurSitemap(fs.readFileSync(file, 'utf8'));
  } catch (error) {
    return error.code === 'ENOENT';
  }
}

/**
 * Why index --sitemap writes nothing into `dir` for `pages` (one stderr line), or null: a sitemap file it would
 * write is there and is not one it wrote, and not `force`. index asks before it writes the index itself.
 */
export function sitemapRefusal(dir, pages, root, force) {
  const kept = force ? [] : [...sitemapFiles(pages, root).keys()].filter((name) => !ours(path.join(dir, name)));
  if (!kept.length) return null;
  const one = kept.length === 1;
  return `${kept.map((name) => shown(path.join(dir, name))).join(', ')}: ${one ? 'is' : 'are'} there and not a sitemap index --sitemap wrote; kept as ${one ? 'it is' : 'they are'} and nothing written (--force writes over ${one ? 'it' : 'them'})\n`;
}

/**
 * index --sitemap: the sitemap files of `pages` into `dir`, and robots.txt when none is there (or `force`). A sitemap
 * file there that is not one it wrote is kept and nothing is written (exit 2), unless `force`. Returns an exit code.
 */
export function writeSitemap(dir, pages, root, force, io) {
  const refused = sitemapRefusal(dir, pages, root, force);
  if (refused) return io.stderr(refused), 2;
  const files = sitemapFiles(pages, root);
  if (force || !fs.existsSync(path.join(dir, 'robots.txt'))) files.set('robots.txt', robotsTxt(root));
  for (const [name, text] of files) {
    try {
      fs.writeFileSync(path.join(dir, name), text);
    } catch (error) {
      return io.stderr(`${shown(path.join(dir, name))}: cannot write: ${writeWords(error)}\n`), 2;
    }
  }
  io.stderr(`${shown(path.join(dir, 'sitemap.xml'))}: ${pages.length} ${pages.length === 1 ? 'page' : 'pages'}${files.has('robots.txt') ? ', and robots.txt' : '; robots.txt kept as it is'}\n`);
  return 0;
}
