// SPDX-License-Identifier: Apache-2.0
// toMarkdown's flavor: 'myst': MyST Markdown, for Jupyter Book and Sphinx with myst-parser:
//   a callout                       ```{note} … ```  ({tip} {warning} {danger}); titled: ```{admonition} Title + :class: note
//   code with a filename            ```{code-block} lang + :caption: file
//   a figure of an image            ```{figure} src + :alt: words, the caption as its body
//   an equation                     ```{math} … ``` on display, else {math}`tex`
//   a heading with an id            (id)= on the line above it
//   a link to a heading's #id       {ref}`words <id>`
//   a link to a relative .json doc  {doc}`words <path>`, the extension dropped
// Each fence is longer than any run of its character inside, and a backtick fence never carries a
// backtick on its info line (a title with one takes ~~~). A body's first line that would read as
// the directive's options (:key: or ---) is escaped. Role words holding ` < > or \ stay a link.

import { codeSpan, fullUrl, isMap, maxOf, nonblank, paras, safeImageUrl, str } from './util.js';

/** Whether toMarkdown writes MyST. */
export const mystOf = (ctx) => ctx.md && isMap(ctx.options) && ctx.options.flavor === 'myst';

// A label MyST takes as is in (id)= and inside {ref}`…`.
const LABEL = /^[A-Za-z0-9_][\w.-]{0,127}$/;
const HEADINGS = new Set(['heading', 'h1', 'h2', 'h3']);

/** The ids of the doc's headings a (id)= target can name, for {ref} links to them. */
export function mystIdsOf(blocks) {
  const ids = new Set();
  const walk = (v, depth) => {
    if (depth > 64 || v === null || typeof v !== 'object') return;
    if (Array.isArray(v)) return v.forEach((x) => walk(x, depth + 1));
    if (HEADINGS.has(v.type) && typeof v.id === 'string' && LABEL.test(v.id)) ids.add(v.id);
    for (const k of Object.keys(v)) walk(v[k], depth + 1);
  };
  walk(blocks, 0);
  return ids;
}

// Each tone's directive; info, neutral and peace are note, loss is danger.
const TYPES = { success: 'tip', warning: 'warning', danger: 'danger', loss: 'danger' };

const oneLine = (s) => str(s).replace(/\s+/g, ' ').trim();
// A body line MyST would read as the directive's options: :key: value, or a --- YAML block.
const OPTION_LIKE = /^(?=:|---)/;

/** A directive: `head` its {name} and argument, `options` [key, value] pairs, `body` its text. */
function directive(head, options, body) {
  const text = paras(options.map(([k, v]) => `:${k}: ${v}`).join('\n'), body);
  const ch = head.includes('`') ? '~' : '`';
  const longest = maxOf((text.match(ch === '`' ? /`+/g : /~+/g) ?? []).map((r) => r.length), 0);
  const f = ch.repeat(Math.max(3, longest + 1));
  return text === '' ? `${f}${head}\n${f}` : `${f}${head}\n${text}\n${f}`;
}

/** A callout as a directive: `content` its rendered text, `rest` its body's rendered blocks. */
export function mystCallout(b, ctx, tone, content, rest) {
  const type = TYPES[tone] ?? 'note';
  const title = ctx.text(nonblank(b.title), { oneLine: true });
  const body = paras(content, rest).replace(OPTION_LIKE, '\\');
  return title === '' ? directive(`{${type}}`, [], body) : directive(`{admonition} ${title}`, [['class', type]], body);
}

/** A code block with a filename as a code-block captioned with it; else null. */
export function mystCode(b, ctx, source, lang) {
  const file = ctx.text(nonblank(b.filename), { oneLine: true });
  if (file === '') return null;
  const word = /^[\w+#.-]+$/.test(lang) ? lang : 'text';
  return directive(`{code-block} ${word}`, [['caption', file]], source.replace(/\n+$/, ''));
}

/** A figure of an image as a figure directive, its caption the body; else null. */
export function mystFigure(b, ctx) {
  const child = isMap(b.child) ? b.child : null;
  if (child === null || child.type !== 'image') return null;
  const safe = safeImageUrl(str(child.src).trim());
  const src = safe && fullUrl(safe, ctx.state.base ?? null);
  // The address is the directive's argument: one word, and no backtick on a fence's info line.
  if (!src || /[\s`]/.test(src)) return null;
  const options = [];
  if (oneLine(child.alt) !== '') options.push(['alt', oneLine(child.alt)]);
  for (const k of ['width', 'height']) if (Number.isInteger(child[k]) && child[k] > 0) options.push([k, `${child[k]}px`]);
  return directive(`{figure} ${src}`, options, ctx.text(str(b.caption), { oneLine: true }).replace(OPTION_LIKE, '\\'));
}

/** An equation as a math directive on display, else the {math} role; a leading space keeps TeX from reading as options. */
export const mystEquation = (b, tex) => (b.display === true ? directive('{math}', [], tex.replace(OPTION_LIKE, ' ')) : `{math}${codeSpan(tex)}`);

/** A heading's (id)= target line, once per id; '' when it has none MyST can take. */
export function mystTarget(b, ctx) {
  const id = str(b.id);
  const written = ctx.state.myst?.written;
  if (!LABEL.test(id) || !written || written.has(id)) return '';
  written.add(id);
  return `(${id})=\n`;
}

/**
 * A link as a role: to a heading's #id as {ref}`words <id>`, to a relative .json doc as
 * {doc}`words <path>`; else null, and it stays a Markdown link. `words` is the link's plain text.
 */
export function mystRole(words, url, ids) {
  const w = oneLine(words);
  if (/[`<>\\]/.test(w)) return null;
  const titled = (target) => (w === '' ? target : `${w} <${target}>`);
  const hash = /^#(.+)$/.exec(url);
  if (hash) return LABEL.test(hash[1]) && ids.has(hash[1]) ? `{ref}\`${titled(hash[1])}\`` : null;
  const doc = /^((?:\.{1,2}\/)*[\w-][\w./-]*)\.json$/.exec(url);
  return doc ? `{doc}\`${titled(doc[1].replace(/^\.\//, ''))}\`` : null;
}
