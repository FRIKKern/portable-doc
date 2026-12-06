// SPDX-License-Identifier: Apache-2.0
// publish --to mdbook: a folder of docs as an mdBook source, ready for `mdbook build` (no mdbook is run):
//   book.toml        [book] title, authors and language from the top index doc, src = "src"
//   src/SUMMARY.md   the top index doc as the introduction, then a link per page in outline order, nested by folder
//   src/<name>.md    each page, led by its title; callouts as quotes with a bold tone label (mdBook has no admonitions)
// mdBook's links preprocessor reads {{#include …}} anywhere in a page, code too, so mdbookText escapes each one.

import { toMarkdown } from '@portable-doc/text';
import { docsifyPage } from './publish-docsify.js';

/** A doc's chapter under src/: <id>.md, a folder's index doc as its README.md (mdBook serves it as the folder's index.html). */
export const mdbookChapter = docsifyPage;
/** A doc's page in the book's folder. */
export const mdbookPage = (id) => `src/${mdbookChapter(id)}`;

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const isIndex = (n) => n.folder === undefined && /^index$/i.test(n.id.split('/').pop());
const words = (s) => s.replace(/\s+/g, ' ').trim().replace(/[\\`*_[\]<>|~!&{}]/g, '\\$&');
// A link's address in SUMMARY.md: as it is, or in <…> when it holds a space or a bracket (mdBook does not decode %20).
const dest = (p) => (/[\s()<>\\]/.test(p) ? `<${p.replace(/[<>\\]/g, '\\$&')}>` : p);
const toml = (s) => `"${s.replace(/[\\"\p{Cc}]/gu, (c) => (c === '\\' || c === '"' ? `\\${c}` : `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`))}"`;

/**
 * Page Markdown with each {{ that opens an mdBook link ({{#include}}, {{ #title }}, …) made words: \{{#…}} when its
 * }} is on the line (mdBook drops the \ and keeps the rest as written), else {\{, which no link reads.
 */
export function mdbookText(md) {
  let lineEnd = -1;
  let close = -1;
  return md.replace(/\{\{(?=\s*#)/g, (m, at) => {
    if (at > lineEnd) {
      lineEnd = md.indexOf('\n', at);
      if (lineEnd === -1) lineEnd = md.length;
      const last = md.slice(at, lineEnd).lastIndexOf('}}');
      close = last === -1 ? -1 : at + last;
    }
    return md[at + 2] === '#' && close > at + 2 ? '\\{{' : '{\\{';
  });
}

/** A doc's page: its title as the # heading (unless it opens with one), then its blocks as GitHub-flavoured Markdown. */
export function mdbookDoc(blocks, title) {
  const lead = isMap(blocks[0]) && blocks[0].type === 'heading' && blocks[0].level === 1 ? [] : [{ type: 'heading', level: 1, content: [{ type: 'text', value: title }] }];
  return mdbookText(toMarkdown({ blocks: [...lead, ...blocks] }));
}

/**
 * src/SUMMARY.md from the outline (navTree): the top index doc as the introduction (a prefix chapter), then a
 * bullet link per page by its title; a folder with an index doc is that chapter with its other pages nested under
 * it, one with none lists them in its place.
 */
export function mdbookSummary(nav) {
  const link = (n) => `[${words(n.title) || words(n.id.split('/').pop())}](${dest(mdbookChapter(n.id))})`;
  const walk = (items, pad) =>
    [...items.filter(isIndex), ...items.filter((n) => !isIndex(n))]
      .map((n) => {
        if (n.folder === undefined) return `${pad}- ${link(n)}\n`;
        const index = n.items.find(isIndex);
        return index ? `${pad}- ${link(index)}\n${walk(n.items.filter((x) => x !== index), `${pad}    `)}` : walk(n.items, pad);
      })
      .join('');
  const intro = nav.find(isIndex);
  const list = walk(nav.filter((n) => n !== intro), '');
  return `# Summary\n\n${[intro ? `${link(intro)}\n` : '', list].filter(Boolean).join('\n')}`;
}

/** book.toml: the title, meta.author (one name or a list) as authors and meta.lang as language, from the top index doc. */
export function mdbookToml(title, meta) {
  const m = isMap(meta) ? meta : {};
  const authors = (Array.isArray(m.author) ? m.author : [m.author])
    .map((a) => (isMap(a) ? a.name : a))
    .filter((a) => typeof a === 'string' && a.trim() !== '')
    .map((a) => toml(a.trim()));
  const lang = typeof m.lang === 'string' && /^[A-Za-z]{2,8}(?:-[A-Za-z0-9]{1,8})*$/.test(m.lang) ? m.lang : null;
  return `[book]\ntitle = ${toml(title)}\n${authors.length ? `authors = [${authors.join(', ')}]\n` : ''}${lang ? `language = ${toml(lang)}\n` : ''}src = "src"\n`;
}
