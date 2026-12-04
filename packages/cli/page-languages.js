// SPDX-License-Identifier: Apache-2.0
// render --standalone: a page whose doc has translations, paired as portable-doc translations pairs them
// (guide.json beside guide.nb.json, or en/ beside nb/), gets <link rel="alternate" hreflang> for each language
// version and x-default for the source in its head, and a language menu at its top. Addresses are publish's
// page addresses (pageUrl) under --base-url, else relative ones; a missing translation is left out.

import fs from 'node:fs';
import path from 'node:path';
import { jsonFiles } from './check.js';
import { readConfig } from './config.js';
import { pageUrl } from './index-file.js';
import { MAX_DOCS } from './commands/rename.js';
import { TAG, layoutOf, pairUp } from './commands/translations.js';

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const byText = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

/** A language's name in that language (en English, nb norsk bokmål, de Deutsch), else its tag. */
export function languageName(lang) {
  try {
    return new Intl.DisplayNames([lang], { type: 'language' }).of(lang) || lang;
  } catch {
    return lang;
  }
}

/** The language versions of the doc at `here` among `names` (/-separated paths), source first: [{ lang, name }]; [] when it has no translation. */
export function languageVersions(names, here, source = 'en', layout = null) {
  const { sources, langs } = pairUp(names, source, layout ?? layoutOf(names, source));
  for (const [key, name] of sources) {
    const found = [...langs].filter(([, got]) => got.has(key)).map(([lang, got]) => ({ lang, name: got.get(key) }));
    const all = [{ lang: source, name }, ...found.sort((a, b) => byText(a.lang, b.lang))];
    if (found.length && all.some((v) => v.name === here)) return all;
  }
  return [];
}

/** The page address of `name` seen from the page of `here`: publish's pageUrl under `base`, else a relative one; .html pages. */
export function versionHref(name, here, base) {
  if (base) return pageUrl(name, base, '.html');
  const from = path.posix.dirname(here);
  return path.posix.relative(from, name).replace(/\.json$/i, '.html').split('/').map(encodeURIComponent).join('/');
}

/** The head links and the menu for `versions` with `here` the current page: { head, top, style }; null with none. */
export function languageParts(versions, here, base) {
  if (versions.length < 2) return null;
  const href = (v) => esc(versionHref(v.name, here, base));
  const links = versions.map((v) => `<link rel="alternate" hreflang="${esc(v.lang)}" href="${href(v)}">`);
  links.push(`<link rel="alternate" hreflang="x-default" href="${href(versions[0])}">`);
  const items = versions.map((v) => `<li><a href="${href(v)}" hreflang="${esc(v.lang)}" lang="${esc(v.lang)}"${v.name === here ? ' aria-current="page"' : ''}>${esc(languageName(v.lang))}</a></li>`);
  return {
    head: links.join('\n'),
    top: `<nav class="pd-languages" aria-label="Languages"><ul>${items.join('')}</ul></nav>`,
    style: '<style>.pd-languages ul{display:flex;flex-wrap:wrap;gap:.25rem 1rem;justify-content:flex-end;list-style:none;margin:0;padding:.5rem 1rem;font-size:.9em}.pd-languages a[aria-current]{font-weight:bold;text-decoration:none}@media print{.pd-languages{display:none}}</style>',
  };
}

const jsonNames = (dir) => {
  try {
    return fs.readdirSync(dir).filter((n) => /\.json$/i.test(n) && n !== 'portable-doc.json');
  } catch {
    return [];
  }
};

/** languageParts for the doc file `file` from the docs beside it (guide.nb.json) or under its language folder's parent (en/, nb/); null for stdin or one language. */
export function languagesOf(file, base) {
  if (file === '-') return null;
  const abs = path.resolve(file);
  const dir = path.dirname(abs);
  let config = null;
  try {
    config = readConfig(dir);
  } catch {
    config = null;
  }
  const layout = config?.translations?.layout ?? null;
  if (layout !== 'folders') {
    const parts = languageParts(languageVersions(jsonNames(dir), path.basename(abs), 'en', 'suffix'), path.basename(abs), base);
    if (parts || layout === 'suffix') return parts;
  }
  // en/guide.json: the nearest folder above, at most 4 up, named by a language tag beside en/ and another tag's folder.
  for (let at = dir, up = 0; up < 4 && path.dirname(at) !== at; at = path.dirname(at), up++) {
    if (!TAG.test(path.basename(at))) continue;
    const root = path.dirname(at);
    let tags;
    try {
      tags = fs.readdirSync(root, { withFileTypes: true }).filter((e) => e.isDirectory() && TAG.test(e.name)).map((e) => e.name.toLowerCase());
    } catch {
      return null;
    }
    if (tags.length < 2 || !tags.includes('en')) continue;
    let files;
    try {
      files = jsonFiles(root, config);
    } catch {
      return null;
    }
    if (files.length > MAX_DOCS) return null;
    const names = files.map((f) => path.relative(root, f).split(path.sep).join('/'));
    const here = path.relative(root, abs).split(path.sep).join('/');
    return languageParts(languageVersions(names, here, 'en', 'folders'), here, base);
  }
  return null;
}
