// SPDX-License-Identifier: Apache-2.0
// The footer of a render --standalone page, and a --template's {{updated}} and {{editUrl}}: when the doc
// last changed, and where to edit it, from portable-doc.json's editUrl.

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { readConfig } from './config.js';
import { pageLang } from './page-lang.js';

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const metaOf = (doc) => (doc !== null && typeof doc === 'object' && !Array.isArray(doc) && doc.meta !== null && typeof doc.meta === 'object' && !Array.isArray(doc.meta) ? doc.meta : {});
const git = (dir, args) => spawnSync('git', ['-C', dir, ...args], { stdio: ['ignore', 'pipe', 'ignore'], encoding: 'utf8' });

/** When the doc at `file` (null or '-' for none) last changed: meta.updated as written, else its last commit's time, else its file's modified time; null with none. */
export function lastUpdated(doc, file) {
  const updated = metaOf(doc).updated;
  if (typeof updated === 'string' && updated.trim() !== '') return updated.trim();
  if (!file || file === '-') return null;
  const at = path.resolve(file);
  // git runs with no shell, the file's name as an argument after --.
  const log = git(path.dirname(at), ['log', '-1', '--format=%cI', '--', path.basename(at)]);
  if (log.status === 0 && log.stdout.trim() !== '') return log.stdout.trim();
  try {
    return fs.statSync(at).mtime.toISOString();
  } catch {
    return null;
  }
}

/** `when` (lastUpdated's) as { iso: YYYY-MM-DD, text } in `lang`, in UTC so a commit gives the same day anywhere; text is `when` as written when it is no date. */
export function dayOf(when, lang = 'en') {
  const date = /^\d{4}-\d{2}-\d{2}$/.test(when) ? new Date(`${when}T00:00:00Z`) : new Date(when);
  if (Number.isNaN(date.getTime())) return { iso: null, text: when };
  const style = { dateStyle: 'long', timeZone: 'UTC' };
  let text;
  try {
    text = new Intl.DateTimeFormat(lang, style).format(date);
  } catch {
    text = new Intl.DateTimeFormat('en', style).format(date);
  }
  return { iso: date.toISOString().slice(0, 10), text };
}

/** `template` (editUrl) with {path} as the doc's path from its repo's root (from `base`, the config's folder, outside git), each part URL-encoded. */
export function editHref(template, file, base) {
  const at = path.resolve(file);
  const top = git(path.dirname(at), ['rev-parse', '--show-toplevel']);
  const root = top.status === 0 && top.stdout.trim() !== '' ? fs.realpathSync(top.stdout.trim()) : base;
  const real = fs.existsSync(at) ? fs.realpathSync(at) : at;
  const rel = path.relative(root, real).split(path.sep).map(encodeURIComponent).join('/');
  return template.replaceAll('{path}', rel);
}

/**
 * The footer parts for `doc` at `file`: { updated, editUrl, html }. updated is the date as shown (escaped, '' with
 * none), editUrl the edit address (escaped, '' when `editUrl` is unset or there is no file), html the <footer>
 * landmark ('' with neither).
 */
export function pageFooter(doc, file, { editUrl, base } = {}) {
  const when = lastUpdated(doc, file);
  const day = when === null ? null : dayOf(when, pageLang(doc).lang);
  const href = editUrl && file && file !== '-' ? editHref(editUrl, file, base ?? path.dirname(path.resolve(file))) : '';
  const parts = [];
  if (day) parts.push(`Last updated ${day.iso ? `<time datetime="${day.iso}">${esc(day.text)}</time>` : esc(day.text)}`);
  if (href) parts.push(`<a href="${esc(href)}">Edit this page</a>`);
  const html = parts.length ? `<footer role="contentinfo" class="pd-page-footer"><p>${parts.join(' · ')}</p></footer>` : '';
  return { updated: day ? esc(day.text) : '', editUrl: esc(href), html };
}

/** pageFooter for the doc at `file` ('-' for stdin), with editUrl from the portable-doc.json above it; a bad one is a usage error. */
export function footerFor(doc, file) {
  const config = file && file !== '-' ? readConfig(path.dirname(path.resolve(file))) : null;
  return pageFooter(doc, file, { editUrl: config?.editUrl ?? undefined, base: config?.dir });
}
