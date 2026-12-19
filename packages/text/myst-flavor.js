// SPDX-License-Identifier: Apache-2.0
// toMarkdown's flavor: 'myst': MyST Markdown for Jupyter Book and Sphinx with myst-parser, in the
// forms myst-import.js reads back:
//   a callout                 ```{note} (tip, warning, danger) … ```; titled ```{admonition} Title + :class:
//   code with a filename      ```{code-block} lang + :caption: name
//   a figure of an image      ```{figure} src + :alt: words, then the caption
//   an equation               ```{math} … ``` on display, {math}`tex` inline
//   a heading with an id      (id)= on the line before it
//   a #link to such a heading {ref}`words <id>`
//   a link to a relative .json {doc}`words <path>`, the extension gone
// A directive's fence is longer than any fence its body opens a line with, and a tilde fence when
// its argument holds a backtick. Options sit right under the directive line, and a blank line
// follows them (or opens a body whose first line starts with : or ---), so no body line reads as
// an option. In the doc's words $, {{, and a line opening
// with %, +++, ::: or (x)= are escaped, so no word becomes maths, a substitution, a comment, a
// break, a colon fence or a target.

import { escLineStart, isMap, nonblank, safeImageUrl, str } from './util.js';

/** Whether toMarkdown writes MyST. */
export const mystOf = (ctx) => ctx.md && isMap(ctx.options) && ctx.options.flavor === 'myst';

// A target or role label, as the import reads it (myst-import.js LABEL), and a {doc} path (PATH).
const LABEL = /^[\w.:/-]+$/;
const DOC = /^((?:\.{1,2}\/)*[\w-][\w./-]*)\.json$/;
const HEADINGS = new Set(['heading', 'h1', 'h2', 'h3']);

const oneLine = (v) => str(v).replace(/\s+/g, ' ').trim();

/** The ids of a doc's headings that take an (id)= target, at any depth (to a fixed one). */
export function targetIdsOf(blocks) {
  const ids = new Set();
  const walk = (v, depth) => {
    if (depth > 64 || v === null || typeof v !== 'object') return;
    if (Array.isArray(v)) return v.forEach((x) => walk(x, depth + 1));
    if (HEADINGS.has(v.type) && typeof v.id === 'string' && LABEL.test(v.id)) ids.add(v.id);
    for (const k of Object.keys(v)) if (k !== 'content' && k !== 'text') walk(v[k], depth + 1);
  };
  walk(blocks, 0);
  return ids;
}

/** The doc's words escaped for MyST beyond Markdown: every $ (dollar maths) and {{ (a substitution). */
export const escMystText = (s) => s.replace(/\$/g, '\\$').replace(/\{(?=\{)/g, '\\{');

/** escLineStart, and a line opening a MyST comment (%), block break (+++), colon fence (:::) or target ((x)=) escaped. */
export const mystLineStart = (line) => escLineStart(line).replace(/^(?=%|\+{3}|:{3}|\([^()]*\)=\s*$)/, '\\');

/** A role around `s`, its backticks longer than any run inside, as a code span's. */
function role(name, s) {
  let longest = 0;
  for (const r of s.match(/`+/g) ?? []) longest = Math.max(longest, r.length);
  const f = '`'.repeat(longest + 1);
  const pad = s.startsWith('`') || s.endsWith('`') ? ' ' : '';
  return `{${name}}${f}${pad}${s}${pad}${f}`;
}

/**
 * A link as a role: a #id of one of `ids` as {ref}, a relative .json doc as {doc}; `label` its
 * rendered words. Null when it is neither, or its words hold Markdown a role would show as typed.
 */
export function mystLink(label, url, ids) {
  if (label !== label.trim() || /[[\]\r\n\\*_`<>{}$]/.test(label)) return null;
  const words = (target) => (label === '' ? target : `${label} <${target}>`);
  const h = /^#(.+)$/.exec(str(url));
  if (h) return LABEL.test(h[1]) && ids.has(h[1]) ? role('ref', words(h[1])) : null;
  const d = DOC.exec(str(url));
  const path = d ? d[1].replace(/^\.\//, '') : '';
  return d && !path.split('/').includes('') ? role('doc', words(path)) : null;
}

/** A directive: its fence, `{name} arg`, its option lines, a blank line and its body, then the fence. */
function directive(name, arg, options, body) {
  const ch = arg.includes('`') ? '~' : '`';
  let longest = 2;
  for (const m of body.matchAll(ch === '`' ? /^[ \t]*(`+)/gm : /^[ \t]*(~+)/gm)) longest = Math.max(longest, m[1].length);
  const f = ch.repeat(longest + 1);
  const opts = options.filter(([, v]) => v !== '').map(([k, v]) => `:${k}: ${v}`);
  const gap = opts.length || /^[ \t]*(?::|---)/.test(body) ? [''] : [];
  return [`${f}{${name}}${arg ? ` ${arg}` : ''}`, ...opts, ...(body === '' ? [] : [...gap, body]), f].join('\n');
}

// Each tone's directive, as the import reads it back; info, neutral and peace are note.
const TYPES = { success: 'tip', warning: 'warning', danger: 'danger', loss: 'danger' };

/** A callout as its directive: `content` its rendered text, `rest` its body's rendered blocks. */
export function mystCallout(b, ctx, tone, content, rest) {
  const type = TYPES[tone] ?? 'note';
  const body = [content, rest].filter((p) => p !== '').join('\n\n');
  const title = ctx.text(nonblank(b.title), { oneLine: true });
  return title === '' ? directive(type, '', [], body) : directive('admonition', title, [['class', type]], body);
}

/** Code with a filename as a code-block captioned with it; else null. */
export function mystCode(b, ctx, source, lang) {
  const file = ctx.text(oneLine(b.filename), { oneLine: true });
  if (file === '') return null;
  const word = /^[\w+#.-]+$/.test(lang) ? lang : '';
  return directive('code-block', word, [['caption', file]], dropTrailingBreaks(source));
}

/**
 * `s` without its trailing line breaks, as `s.replace(/\n+$/, '')` gives it, by a walk back from the end:
 * that regex retries from each break of a long run in the middle of a source, a square on a hostile one.
 */
function dropTrailingBreaks(s) {
  let end = s.length;
  while (end > 0 && s.charCodeAt(end - 1) === 10) end--;
  return s.slice(0, end);
}

/** A figure of an image as a figure directive, its alt an option and its caption the body; else null. */
export function mystFigure(b, ctx) {
  const child = isMap(b.child) ? b.child : null;
  const src = child?.type === 'image' ? safeImageUrl(str(child.src).trim()) : null;
  if (!src) return null;
  return directive('figure', src.replace(/\s/g, (c) => encodeURIComponent(c)), [['alt', oneLine(child.alt)]], ctx.line(str(b.caption)));
}

// Each white-space run holding a line break is one space, other runs kept, as /\s*\n\s*/g wrote. Every run is
// matched whole (\s+), so a long run with no break is read once, not again from each of its characters.
const oneSpace = (s) => s.replace(/\s+/g, (r) => (r.includes('\n') ? ' ' : r));

/** An equation: a math directive on display, else a {math} role. */
export const mystEquation = (b, tex) => (b.display === true ? directive('math', '', [], tex) : role('math', oneSpace(tex)));

/** A heading's (id)= target line, with its line end; '' when it has no id a target can hold. */
export const mystTarget = (ctx, b) => (mystOf(ctx) && typeof b.id === 'string' && LABEL.test(b.id) ? `(${b.id})=\n` : '');
