// SPDX-License-Identifier: Apache-2.0
// A standalone page of a doc kept in several languages: an hreflang <link> per language version (and x-default for
// the source) in its head, and a language menu at its top, from the pairing portable-doc translations uses.

import fs from 'node:fs';
import path from 'node:path';
import { jsonFiles } from './check.js';
import { findConfig, readConfig } from './config.js';
import { languageVersions } from './commands/translations.js';
import { MAX_DOCS } from './commands/rename.js';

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

// A folder named by a language tag (en, nb, pt-BR, zh-Hant-TW); narrower than a doc's lang, so a folder such as
// tmp-abc123 is not taken for one.
const FOLDER_TAG = /^[a-z]{2,3}(?:-[a-z]{4})?(?:-(?:[a-z]{2}|\d{3}))?$/i;
const isJson = (e) => e.isFile() && /\.json$/i.test(e.name);

function entries(dir) {
  try {
    return fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return [];
  }
}

/**
 * The docs the doc at `file` may pair with, /-separated from `root`: with a portable-doc.json above it, every doc of
 * that folder, as portable-doc translations reads it; else, without walking down, the docs beside it, or, when its
 * folder is named by a language tag, the docs in each language folder beside that one.
 */
function candidates(file) {
  const dir = path.dirname(file);
  const found = findConfig(dir);
  if (found) {
    const root = path.dirname(found);
    const config = readConfig(dir);
    return { root, config, names: jsonFiles(root, config).map((f) => posix(path.relative(root, path.resolve(f)))) };
  }
  if (!FOLDER_TAG.test(path.basename(dir))) return { root: dir, config: null, names: entries(dir).filter(isJson).map((e) => e.name) };
  const root = path.dirname(dir);
  const names = entries(root).filter((e) => e.isDirectory() && FOLDER_TAG.test(e.name)).flatMap((d) => entries(path.join(root, d.name)).filter(isJson).map((e) => `${d.name}/${e.name}`));
  return { root, config: null, names };
}

/**
 * The language versions of the doc at `file` ([{ lang, name }], names /-separated from the folder they share, as
 * languageVersions pairs them; here, this doc's name); null when it has no translation or the folder holds too many docs.
 */
export function versionsOf(file, source = 'en') {
  if (!file || file === '-') return null;
  const { root, config, names } = candidates(path.resolve(file));
  if (names.length > MAX_DOCS) return null;
  const here = posix(path.relative(root, path.resolve(file)));
  const versions = languageVersions(names, here, source, config?.translations?.layout ?? null);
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
