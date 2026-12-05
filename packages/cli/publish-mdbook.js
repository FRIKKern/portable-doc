// SPDX-License-Identifier: Apache-2.0
// publish --to mdbook: each doc as a chapter of an mdBook source, src/SUMMARY.md in outline order and book.toml.

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const isIndex = (id) => /^index$/i.test(id.split('/').pop());

/** A doc's chapter: src/<id>.md. */
export const mdbookPage = (id) => `src/${id}.md`;

/** Whether a doc's chapter would be src/SUMMARY.md (any case), the book's own file. */
export const isSummary = (id) => /^summary$/i.test(id);

/**
 * A chapter's Markdown with no mdBook link of doc text left in it. mdBook runs {{#include path}}, {{#title}}
 * and the like anywhere in a chapter, code too, so each {{# is written \{{# (mdBook's escape, shown as {{#);
 * one that escape cannot hold (a space before #, or no }} on its line) gets its second brace escaped.
 */
export const mdbookText = (md) => md.replace(/\{\{(\s*)#(?=([^\n]*))/g, (m, ws, rest) => (ws === '' && rest.includes('}}') ? `\\${m}` : `{\\{${ws}#`));

const words = (s) => s.replace(/\s+/g, ' ').trim().replace(/[\\`*_[\]<>|~!&{}]/g, '\\$&');
// A chapter's path in a SUMMARY.md link: as it is when plain, else in <...>, as mdBook reads the file's own name.
const dest = (id) => (/^[\w./-]+$/.test(id) ? `${id}.md` : `<${id.replace(/[\\<>]/g, '\\$&')}.md>`);

/**
 * src/SUMMARY.md from the outline (navTree): the folder's top index doc as the introduction, then each doc a
 * chapter in outline order, a folder's index doc as its chapter with the folder's docs nested under it (a folder
 * with none as a draft chapter by its name).
 */
export function mdbookSummary(nav) {
  const list = (items, pad) =>
    items
      .map((n) => {
        if (n.folder === undefined) return `${pad}- [${words(n.title)}](${dest(n.id)})\n`;
        const head = n.items.find((c) => c.folder === undefined && isIndex(c.id));
        return `${pad}- [${words(head ? head.title : n.folder)}](${head ? dest(head.id) : ''})\n${list(n.items.filter((c) => c !== head), `${pad}  `)}`;
      })
      .join('');
  const intro = nav.find((n) => n.folder === undefined && isIndex(n.id));
  const rest = list(nav.filter((n) => n !== intro), '');
  return `# Summary\n\n${intro ? `[${words(intro.title)}](${dest(intro.id)})\n\n` : ''}${rest}`;
}

// A TOML basic string: JSON's escapes are TOML's, less a lone surrogate (TOML holds only whole characters) and DEL.
const toml = (s) => JSON.stringify(s.replace(/[\ud800-\udfff]/gu, '\ufffd')).replace(/\x7f/g, '\\u007F');

/** book.toml: the book's title, its authors (meta.author, one name or a list) and language (meta.lang, else en). */
export function bookToml(title, meta) {
  const m = isMap(meta) ? meta : {};
  const authors = (Array.isArray(m.author) ? m.author : [m.author]).filter((a) => typeof a === 'string' && a.trim() !== '');
  const lang = typeof m.lang === 'string' && /^[a-z]{2,3}(?:-[\w-]+)?$/i.test(m.lang) ? m.lang : 'en';
  return `[book]\ntitle = ${toml(title)}\nauthors = [${authors.map(toml).join(', ')}]\nlanguage = ${toml(lang)}\nsrc = "src"\n`;
}
