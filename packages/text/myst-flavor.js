// SPDX-License-Identifier: Apache-2.0
// toMarkdown's flavor: 'myst': MyST Markdown, for Jupyter Book and Sphinx with myst-parser:
//   a callout                     ```{warning} … ```; titled, ```{admonition} Title with :class: warning
//   code with a filename          ```{code-block} js with :caption: a.js
//   a figure of an image          ```{figure} src with :alt: (and :width:), its caption the body
//   an equation                   ```{math} … ``` on its own line, {math}`tex` inline
//   a heading with an id          an (id)= target on the line above it
//   a link to a heading's #id     {ref}`words <id>`
//   a link to a relative .json    {doc}`words <path>`, the path without .json
// A directive's fence is longer than any backtick run inside it, and a body whose first line MyST
// would read as options (: or ---) or drop (a blank) has a blank line before it, which MyST drops.
// Doc text: an option value is one line, YAML-quoted unless plain words; a title's backticks are
// &#96;; a role's words sit in a span longer than their backtick runs; and the text MyST alone
// reads ($ maths, % comments, {role}, (x)= targets, ::: and +++) is escaped (mystText).

import { fullUrl, isMap, maxOf, nonblank, paras, safeImageUrl, str } from './util.js';

/** Whether toMarkdown writes MyST. */
export const mystOf = (ctx) => ctx.md && isMap(ctx.options) && ctx.options.flavor === 'myst';

/** Text already escaped for Markdown, with what MyST alone would read escaped too. */
export const mystText = (s) => s.replace(/[$%{]/g, '\\$&').replaceAll(')=', ')\\=').replace(/:{3,}|\+{3,}/g, '\\$&');

// A target name Sphinx and MyST both take as written.
const LABEL = /^[A-Za-z0-9_][\w.-]{0,199}$/;
const HEADINGS = new Set(['heading', 'h1', 'h2', 'h3']);

/** The ids of the doc's headings, at any depth, that can be MyST targets: the #links {ref} may name. */
export function mystIds(blocks) {
  const ids = new Set();
  const seen = new Set();
  const todo = [blocks];
  while (todo.length) {
    const v = todo.pop();
    if (v === null || typeof v !== 'object' || seen.has(v)) continue;
    seen.add(v);
    if (HEADINGS.has(v.type) && typeof v.id === 'string' && LABEL.test(v.id)) ids.add(v.id);
    for (const k in v) if (Object.hasOwn(v, k) && typeof v[k] === 'object') todo.push(v[k]);
  }
  return ids;
}

/** A heading's (id)= target line, the first time its id is written; else ''. */
export function mystTarget(b, ctx) {
  const m = ctx.state.myst;
  if (!m || !m.ids.has(b.id) || m.written.has(b.id)) return '';
  m.written.add(b.id);
  return `(${b.id})=\n`;
}

// A role around `text`: a span longer than any backtick run in it, a space inside where it starts
// or ends with one.
function role(name, text) {
  const f = '`'.repeat(maxOf((text.match(/`+/g) ?? []).map((r) => r.length), 0) + 1);
  return `{${name}}${f}${text.startsWith('`') ? ' ' : ''}${text}${text.endsWith('`') ? ' ' : ''}${f}`;
}

/** A link to one of `ids` (#id) as {ref}, to a relative .json doc as {doc}; else null. */
export function mystLink(ids, href, words) {
  const w = str(words).replace(/\s+/g, ' ').trim();
  const at = (target) => (w === '' ? target : `${w} <${target}>`);
  const hash = /^#(.+)$/.exec(href);
  if (hash) return ids.has(hash[1]) ? role('ref', at(hash[1])) : null;
  const doc = /^((?:\.{1,2}\/)*[\w-][^:?#"\s<>`\\]*)\.json$/.exec(href);
  return doc ? role('doc', at(doc[1])) : null;
}

// An option value on one line: plain when it is words YAML reads as a string, else double-quoted.
const PLAIN = /^[\p{L}_][\p{L}\p{N}_ ./()+-]*$/u;
const KEYWORD = /^(?:true|false|yes|no|on|off|null|y|n)$/i;
function yamlValue(v) {
  const t = v.replace(/\s+/g, ' ').trim();
  // \s took every line break, U+2028 and U+2029 too, so the quoted form is one line.
  return PLAIN.test(t) && !KEYWORD.test(t) ? t : JSON.stringify(t);
}

// A directive: `arg` and option names never hold a backtick (an opening fence's info cannot).
function directive(name, arg, options, body) {
  const head = [`{${name}}${arg ? ` ${arg}` : ''}`, ...options.map(([k, v]) => `:${k}: ${yamlValue(v)}`)].join('\n');
  const text = str(body).replace(/\n+$/, '');
  const f = '`'.repeat(Math.max(3, maxOf((text.match(/`+/g) ?? []).map((r) => r.length), 0) + 1));
  if (text === '') return `${f}${head}\n${f}`;
  const gap = /^(?:[ \t]*:|---|[ \t]*(?:\n|$))/.test(text) ? '\n' : '';
  return `${f}${head}\n${gap}${text}\n${f}`;
}

// A title as a directive's argument: one line of Markdown, each backtick its entity.
const argText = (ctx, s) => ctx.text(s, { oneLine: true }).replace(/\\?`/g, '&#96;');

// Each tone's admonition; neutral, info and peace are note, loss is danger.
const KINDS = { success: 'tip', warning: 'warning', danger: 'danger', loss: 'danger' };

/** A callout as its admonition directive: `content` its rendered text, `rest` its body's rendered blocks. */
export function mystCallout(b, ctx, tone, content, rest) {
  const kind = KINDS[tone] ?? 'note';
  const title = nonblank(b.title) ? argText(ctx, b.title) : '';
  const body = paras(ctx.wrap(content), rest);
  return title ? directive('admonition', title, [['class', kind]], body) : directive(kind, '', [], body);
}

/** A code block with a filename as {code-block} captioned with it; else null. */
export function mystCode(b, ctx, source, lang) {
  if (nonblank(b.filename) === '') return null;
  const word = str(lang).trim().split(/\s/)[0].replace(/[^\w+#.-]/g, '');
  return directive('code-block', word, [['caption', ctx.text(b.filename, { oneLine: true })]], source);
}

/** A figure of an image as {figure} with its alt and width, the caption its body; else null. */
export function mystFigure(b, ctx) {
  const child = isMap(b.child) ? b.child : null;
  const src = child?.type === 'image' ? safeImageUrl(str(child.src).trim()) : null;
  if (!src || /[\s`]/.test(src)) return null;
  const options = nonblank(child.alt) ? [['alt', nonblank(child.alt)]] : [];
  if (Number.isInteger(child.width) && child.width > 0) options.push(['width', `${child.width}px`]);
  return directive('figure', fullUrl(src, ctx.state.base ?? null), options, ctx.text(str(b.caption), { oneLine: true }));
}

/** An equation as {math}: a directive when displayed, else a role. */
export const mystEquation = (b, tex) => (b.display === true ? directive('math', '', [], tex) : role('math', tex.replace(/\s+/g, ' ')));

