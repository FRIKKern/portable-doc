// SPDX-License-Identifier: Apache-2.0
// A standalone page of a doc kept in several languages: an hreflang <link> per language version (and x-default for
// the source) in its head, and a language menu at its top, from the pairing portable-doc translations uses.

import path from 'node:path';
import { jsonFiles } from './check.js';
import { findConfig, readConfig } from './config.js';
import { languageVersions } from './commands/translations.js';
import { MAX_DOCS } from './commands/rename.js';

const TAG = /^[a-z]{2,3}(?:-[a-z0-9]{2,8})*$/i;
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const posix = (p) => p.split(path.sep).join('/');

export const LANGUAGES_STYLE = `<style>
.pd-languages ul { list-style: none; display: flex; flex-wrap: wrap; gap: 0.25rem 1rem; justify-content: flex-end; max-width: 48rem; margin: 0 auto 1rem; padding: 0; }
.pd-languages a[aria-current] { font-weight: bold; text-decoration: none; color: inherit; }
@media print { .pd-languages { display: none; } }
</style>`;

/** A language's name in itself, as Intl.DisplayNames gives it (norsk bokmål for nb); the tag when it has none. */
export function languageName(tag) {
  try {
    return new Intl.DisplayNames([tag], { type: 'language' }).of(tag) ?? tag;
  } catch {
    return tag;
  }
}

/**
 * The language versions of the doc at `file` ([{ lang, name }], names /-separated from the folder they share, as
 * languageVersions pairs them; here, this doc's name), read from the folder of the nearest portable-doc.json, else the
 * doc's folder (its parent when that folder is named by a language tag); null when it has no translation.
 */
export function versionsOf(file, source = 'en') {
  if (!file || file === '-') return null;
  const dir = path.dirname(path.resolve(file));
  const found = findConfig(dir);
  const root = found ? path.dirname(found) : TAG.test(path.basename(dir)) ? path.dirname(dir) : dir;
  const config = readConfig(dir);
  const files = jsonFiles(root, config);
  if (files.length > MAX_DOCS) return null;
  const here = posix(path.relative(root, path.resolve(file)));
  const versions = languageVersions(files.map((f) => posix(path.relative(root, path.resolve(f)))), here, source, config?.translations?.layout ?? null);
  return versions.length ? { here, versions } : null;
}

/** The address of the page of doc `to` from the page of doc `from` (both /-separated names): relative, or under `base` (a URL, as --base-url) as publish builds page addresses. */
export function versionHref(from, to, base) {
  const rel = path.posix.relative(path.posix.dirname(from), to).replace(/\.json$/i, '.html').split('/').map(encodeURIComponent).join('/');
  return base ? new URL(rel, base).href : rel;
}

/** { head, top, style } for a standalone page: an hreflang link per version and x-default for the source, and a nav landmark naming each language in itself, this one aria-current. */
export function languageParts({ here, versions }, base) {
  const links = versions.map((v) => `<link rel="alternate" hreflang="${esc(v.lang)}" href="${esc(versionHref(here, v.name, base))}">`);
  links.push(`<link rel="alternate" hreflang="x-default" href="${esc(versionHref(here, versions[0].name, base))}">`);
  const items = versions.map((v) => `<li><a href="${esc(versionHref(here, v.name, base))}" hreflang="${esc(v.lang)}" lang="${esc(v.lang)}"${v.name === here ? ' aria-current="page"' : ''}>${esc(languageName(v.lang))}</a></li>`);
  return { head: links.join('\n'), top: `<nav class="pd-languages" aria-label="Languages"><ul>\n${items.join('\n')}\n</ul></nav>`, style: LANGUAGES_STYLE };
}
