// SPDX-License-Identifier: Apache-2.0
// The JSON-LD a render --standalone page carries in its <head>, so search engines show the page with its dates,
// authors and place in the docs: a TechArticle from the doc's meta, and a BreadcrumbList from its folder path
// under the portable-doc.json (else the git repo) above it. Nothing is fetched; git is read as the footer reads it.

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { toExcerpt } from '@portable-doc/text';
import { readConfig } from './config.js';
import { dayOf, lastUpdated } from './page-footer.js';
import { pageLang } from './page-lang.js';
import { baseUrl, pageUrl } from './social-meta.js';

const isMap = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const metaOf = (doc) => (isMap(doc) && isMap(doc.meta) ? doc.meta : {});
const blocksOf = (doc) => (Array.isArray(doc) ? doc : isMap(doc) && Array.isArray(doc.blocks) ? doc.blocks : []);
const text = (v) => (typeof v === 'string' && v.trim() !== '' ? v.trim() : null);
const onDisk = (file) => Boolean(file) && file !== '-' && fs.existsSync(file);
const git = (dir, args) => spawnSync('git', ['-C', dir, ...args], { stdio: ['ignore', 'pipe', 'ignore'], encoding: 'utf8' });

/** `when` as an ISO 8601 date: as written when it is one, else its day when it reads as a date, else null. */
export function isoDate(when) {
  const value = text(when);
  if (value === null) return null;
  if (/^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})?)?$/.test(value)) return value;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString().slice(0, 10);
}

// The doc's first commit's time, or null outside git.
function firstCommit(file) {
  const at = path.resolve(file);
  const log = git(path.dirname(at), ['log', '--reverse', '--format=%cI', '--', path.basename(at)]);
  return log.status === 0 ? text(log.stdout.split('\n')[0]) : null;
}

// meta.author (a name, or a list of names or { name }s) as Person entries.
function authorsOf(meta) {
  const list = Array.isArray(meta.author) ? meta.author : [meta.author];
  return list.map((a) => text(isMap(a) ? a.name : a)).filter(Boolean).map((name) => ({ '@type': 'Person', name }));
}

/** The folder the breadcrumbs start from: the portable-doc.json's, else the git repo's; null outside both. */
export function rootOf(file) {
  const dir = path.dirname(fs.realpathSync(file));
  let config = null;
  try {
    config = readConfig(dir);
  } catch {
    config = null;
  }
  if (config?.dir) return config.dir;
  const top = git(dir, ['rev-parse', '--show-toplevel']);
  return top.status === 0 && text(top.stdout) ? fs.realpathSync(top.stdout.trim()) : null;
}

// A folder's name in the trail: its index.json doc's title, else the folder's own name.
function folderName(dir, fallback) {
  try {
    return text(JSON.parse(fs.readFileSync(path.join(dir, 'index.json'), 'utf8'))?.title) ?? fallback;
  } catch {
    return fallback;
  }
}

/** The BreadcrumbList for the doc at `file`: Home, each folder down to its own, then `title`; null with fewer than two steps. */
export function breadcrumbs(file, { title, base, output } = {}) {
  if (!onDisk(file)) return null;
  const root = rootOf(file);
  const real = fs.realpathSync(file);
  if (root === null || path.relative(root, real).startsWith('..')) return null;
  const folders = path.relative(root, path.dirname(real)).split(path.sep).filter(Boolean);
  const own = path.basename(real) === 'index.json';
  const baseHref = base ? baseUrl(String(base)) : null;
  // The page is published at the base, so a folder k steps up is ../ k times from it.
  const at = (up) => (baseHref ? new URL('../'.repeat(up), baseHref).href : null);
  const steps = [{ name: folderName(root, 'Home'), up: folders.length }];
  let dir = root;
  folders.forEach((name, i) => {
    dir = path.join(dir, name);
    steps.push({ name: folderName(dir, name), up: folders.length - i - 1 });
  });
  // An index doc is its folder's own page, so its folder's step is the page.
  if (own) steps.pop();
  steps.push({ name: title, page: true });
  if (steps.length < 2) return null;
  const items = steps.map((step, i) => {
    const url = step.page ? pageUrl(base, output) : at(step.up);
    return { '@type': 'ListItem', position: i + 1, name: step.name, ...(url ? { item: url } : {}) };
  });
  return { '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: items };
}

/** The TechArticle for `doc` at `file` ('-' or null for none) shown as `title`; `base` (a --base-url) gives url. */
export function techArticle(doc, file, { title, base, output } = {}) {
  const meta = metaOf(doc);
  const saved = onDisk(file);
  const published = isoDate(meta.date) ?? (saved ? isoDate(firstCommit(file)) : null);
  // The footer's day, not its time: a file time moves on each save, and the preview must match render.
  const footerDay = saved ? lastUpdated(doc, file) : null;
  const modified = isoDate(text(meta.updated) ?? meta.date) ?? (footerDay ? dayOf(footerDay).iso : null);
  const authors = authorsOf(meta);
  const url = pageUrl(base, output);
  const description = text(meta.summary) ?? text(meta.description) ?? text(toExcerpt(blocksOf(doc), { chars: 160 }));
  const { lang } = pageLang(doc);
  return {
    '@context': 'https://schema.org',
    '@type': 'TechArticle',
    headline: title,
    ...(description ? { description } : {}),
    ...(published ? { datePublished: published } : {}),
    ...(modified ? { dateModified: modified } : {}),
    ...(authors.length ? { author: authors } : {}),
    ...(lang ? { inLanguage: lang } : {}),
    ...(url ? { url } : {}),
  };
}

/** JSON for inside a <script>: <, > and & as \u escapes, so no doc text can close the script or open a comment. */
export const scriptJson = (value) => JSON.stringify(value).replace(/[<>&\u2028\u2029]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`);

/** The page's one <script type="application/ld+json">: the TechArticle, and the BreadcrumbList when the doc has a place in a folder. */
export function structuredData(doc, file, { title, base, output } = {}) {
  const trail = breadcrumbs(file, { title, base, output });
  const article = techArticle(doc, file, { title, base, output });
  return `<script type="application/ld+json">${scriptJson(trail ? [article, trail] : article)}</script>`;
}
