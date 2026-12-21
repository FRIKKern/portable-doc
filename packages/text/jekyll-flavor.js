// SPDX-License-Identifier: Apache-2.0
// toMarkdown's flavor: 'jekyll': kramdown and Liquid for a Jekyll site (Just the Docs, Minimal
// Mistakes, GitHub Pages), in the forms liquid-import.js reads back:
//   a callout              a quote, its title a bold line, then {: .note } (.warning, .important, .highlight)
//   code with a filename   **a.js**, then {% highlight lang %} … {% endhighlight %}
//   a heading with an id   {: #id } on the line under it
//   front matter           --- YAML: the title, layout (jekyllLayout, else the meta's, else page), the meta
// Jekyll runs Liquid over the whole page, code too, before kramdown reads it, so jekyllText wraps
// each {{ or {% the doc's text holds in {% raw %}; only the highlight tags above stay live. In the
// words kramdown would read as a table (|), maths ($$), an attribute list ({:), a definition (a
// line opening with :) or an end-of-block mark (^) is escaped, and each backslash escape kramdown
// does not know (\& \~ \% \/ \^) is written as kramdown shows the character.

import { escLineStart, isMap, nonblank, paras, quote } from './util.js';

// The writer's own {% and %} carry a mark until jekyllText, as hugo-flavor.js's shortcodes do.
const MARK = Array.from(crypto.getRandomValues(new Uint8Array(16)), (n) => String.fromCharCode(0x300 + (n % 0x70))).join('');
const tag = (inner) => `{${MARK}% ${inner} %${MARK}}`;

/** Whether toMarkdown writes for Jekyll. */
export const jekyllOf = (ctx) => ctx.md && isMap(ctx.options) && ctx.options.flavor === 'jekyll';

// Each backslash escape kramdown does not know, as the character it shows.
const SHOWN = { '&': '&amp;', '~': '&#126;', '%': '%', '/': '/', '^': '&#94;' };

/** The doc's words, already escaped for Markdown, escaped for kramdown too. */
export const escKramdown = (s) =>
  s.replace(/\\\\|\\([&~%/^])|\||\$|\{(?=:)/g, (m, e) => (m === '\\\\' ? m : e ? SHOWN[e] : m === '|' ? '&#124;' : `\\${m}`));

/** escLineStart, and a line opening a kramdown definition (:) or an end-of-block mark (^ alone) escaped. */
export const jekyllLineStart = (line) => {
  const l = escLineStart(line);
  return l.startsWith(':') ? `\\${l}` : /^\^\s*$/.test(l) ? `&#94;${l.slice(1)}` : l;
};

// Each tone's Just the Docs callout class: info, neutral and peace are note.
const CLASSES = { success: 'highlight', warning: 'warning', danger: 'important', loss: 'important' };

/** A callout as a quote, its title a bold first line, with its class's {: .note } under it; '' when it holds nothing. */
export function jekyllCallout(b, ctx, tone, content, rest) {
  const title = ctx.bold(ctx.text(nonblank(b.title), { oneLine: true }));
  const inner = paras(title, content, rest);
  if (inner === '') return '';
  // A titled quote opens with an empty > line, so import reads its bold line as the title.
  return `${quote(title ? `\n${inner}` : inner)}\n{: .${CLASSES[tone] ?? 'note'} }`;
}

/** A code block with a filename as its bold name and a Liquid highlight block; else null. */
export function jekyllCode(b, ctx, source, lang) {
  const file = nonblank(b.filename);
  // Code that ends a highlight block itself stays a fence.
  if (file === '' || /endhighlight/i.test(source)) return null;
  const word = /^[\w+#.-]+$/.test(lang) ? lang : 'text';
  return `${ctx.bold(ctx.text(file, { oneLine: true }))}\n\n${tag(`highlight ${word}`)}\n${dropTrailingBreaks(source)}\n${tag('endhighlight')}`;
}

// source without its trailing line breaks, as source.replace(/\n+$/, '') gives it, by one walk back from the end:
// that regex tried again from each break of a long run something follows, a square in its length.
function dropTrailingBreaks(s) {
  let end = s.length;
  while (end > 0 && s.charCodeAt(end - 1) === 10) end--;
  return s.slice(0, end);
}

/** A heading's id as kramdown's {: #id } line under it, when it is one kramdown reads; else ''. */
export const jekyllHeadingId = (ctx, b) => (jekyllOf(ctx) && typeof b.id === 'string' && /^[\w-]+$/.test(b.id) ? `\n{: #${b.id} }` : '');

/** The doc as Jekyll's front matter writes it: `layout` (else the meta's, else page) first in its meta. */
export function jekyllFront(doc, layout) {
  const d = isMap(doc) ? doc : {};
  const { layout: own, ...meta } = isMap(d.meta) ? d.meta : {};
  return { ...d, meta: { layout: layout ?? (nonblank(own) || 'page'), ...meta } };
}

// A run that holds no "endraw", in {% raw %}: one cut there would close it early.
const raw = (s) => `{% raw %}${s.replace(/(?<=end)(?=raw)/gi, '{% endraw %}{% raw %}')}{% endraw %}`;

/**
 * One line with each {{ or {% in it inert: from each one to the next (the last to the line's end)
 * in its own {% raw %}, so no run holds two openers Liquid could read as one tag. The first run
 * takes in the { and \ before it: a { just before {% raw %} would make it {{ and no tag.
 */
function inertLine(line) {
  const at = Array.from(line.matchAll(/\{[{%]/g), (m) => m.index);
  if (!at.length) return line;
  while (at[0] > 0 && (line[at[0] - 1] === '{' || line[at[0] - 1] === '\\')) at[0]--;
  let out = line.slice(0, at[0]);
  for (let k = 0; k < at.length; k++) out += raw(line.slice(at[k], at[k + 1] ?? line.length));
  return out;
}

/** The page's text with every {{ and {% from the doc in {% raw %}, the writer's own tags kept live. */
export const jekyllText = (md) => md.split('\n').map(inertLine).join('\n').replaceAll(MARK, '');

/** toMarkdown's `jekyllLayout`: absent, or a page layout name on one line. */
export const isLayout = (v) => typeof v === 'string' && /^[\w./-]+$/.test(v);
