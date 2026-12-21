// SPDX-License-Identifier: Apache-2.0
// toRevealJs: a PortableDoc document as reveal.js slides, the <section> markup reveal.js, its
// themes and plugins and slides.com read. The doc is cut as render --format slides cuts it: the
// blocks before the first top-level heading (the doc's highest heading level) make a title slide
// under the doc's title, then each top-level heading starts a <section>. A section with headings
// one level below holds them as vertical slides, each a <section> nested in it. Blocks are the
// HTML the MJML writer puts in its <mj-text> (mjml.js), but code is <pre><code class="language-x"
// data-trim> for reveal.js's highlight plugin, a list's items get class="fragment" with
// `fragments`, and a notes block or a callout titled Notes is <aside class="notes">, the speaker
// notes. Every piece of the doc's text is escaped for HTML; a link keeps only an http, https or
// mailto address, an image only an http or https one. Nothing is fetched or read: with
// `standalone`, the page names reveal.js at a pinned version on a CDN for the browser to load.

import { LIST_TYPES, body, codeSource } from './blocks-prose.js';
import { inlineText } from './inline.js';
import { esc, fallback, htmlBlock, htmlCallout, htmlInline, htmlList, isHeading, join, levelOf, notesOf, oneLine, para } from './mjml.js';
import { fieldOf } from './read-aliases.js';
import { asList, isMap, nonblank, str } from './util.js';

const CDN = 'https://cdn.jsdelivr.net/npm/reveal.js@5.1.0';
const LANG = /^[A-Za-z]{1,8}(?:-[A-Za-z0-9]{1,8})*$/;

function heading(b) {
  const level = levelOf(b);
  const t = oneLine(htmlInline(body(b)));
  return t === '' ? '' : `<h${level}>${t}</h${level}>`;
}
function code(source, lang) {
  // The last line ends cut in one walk back from the end: /\n+$/ was tried again from each line end of a run.
  const whole = str(source);
  let end = whole.length;
  while (end > 0 && whole.charCodeAt(end - 1) === 10) end--;
  const src = whole.slice(0, end);
  const name = oneLine(str(lang));
  return src.trim() === '' ? '' : `<pre><code${/^[\w+#.-]+$/.test(name) ? ` class="language-${name}"` : ''} data-trim>${esc(src)}</code></pre>`;
}
const aside = (html) => (html === '' ? '' : `<aside class="notes">\n${html}\n</aside>`);
const isNotes = (b) => isMap(b) && b.type === 'callout' && oneLine(str(b.title)).toLowerCase() === 'notes';

/** The handlers that differ from the MJML writer's HTML, given to it as c.own so they hold at every depth. */
function handlers(fragments) {
  // How many lists are being written round this one. Only the outermost marks its items, nested lists' too,
  // so a list nested n deep is not read again by each of the n lists round it.
  let open = 0;
  const list = (t) => (b, c) => {
    open++;
    let html;
    try {
      html = htmlList(b, c, b.ordered === true || t === 'ordered-list' || t === 'numbered_list');
    } finally {
      open--;
    }
    // A doc's < is &lt;, so every <li> here is the writer's own.
    return fragments && open === 0 ? html.replaceAll('<li>', '<li class="fragment">') : html;
  };
  return {
    heading, h1: heading, h2: heading, h3: heading,
    code: (b) => code(codeSource(b), fieldOf(b, 'lang')),
    notes: (b) => aside(fallback(b)),
    callout: (b, c) => {
      if (!isNotes(b)) return htmlCallout(b, c);
      return aside(join([para(htmlInline(body(b))), ...asList(isMap(b.slots) ? b.slots.body : []).map((x) => htmlBlock(x, { ...c, depth: c.depth + 1 }))]));
    },
    ...Object.fromEntries(LIST_TYPES.map((t) => [t, list(t)])),
  };
}

/** The doc cut as the slides writer cuts it: `before` the first top-level heading, then each `section` from one. */
function cut(all) {
  let top = 6;
  for (const b of all) if (isHeading(b)) top = Math.min(top, levelOf(b));
  const groups = [[]];
  for (const b of all) {
    if (isHeading(b) && levelOf(b) <= top) groups.push([]);
    groups.at(-1).push(b);
  }
  return { before: groups[0], sections: groups.slice(1), top };
}

/**
 * The document as reveal.js slides: a <div class="slides"> of <section>s, or with `standalone` one
 * whole page that loads reveal.js, its notes and highlight plugins from a CDN at a pinned version.
 */
export function toRevealJs(doc, { standalone = false, fragments = false } = {}) {
  const all = Array.isArray(doc) ? doc : isMap(doc) && Array.isArray(doc.blocks) ? doc.blocks : [];
  const isDoc = isMap(doc) && !Array.isArray(doc);
  const named = isDoc ? oneLine(nonblank(doc.title)) : '';
  const first = all.find(isMap);
  const said = isHeading(first) && oneLine(inlineText(body(first))) === named;
  const notesBlock = all.find((b) => isMap(b) && b.type === 'footnote');
  const own = handlers(fragments);
  const c = { depth: 0, notesBlock, own };
  const write = (list) => join(list.map((b) => htmlBlock(b, c)));
  const slide = (html) => (html === '' ? '' : `<section>\n${html}\n</section>`);
  const { before, sections, top } = cut(all);
  const slides = [slide(join([named && !said ? `<h1>${esc(named)}</h1>` : '', write(before)]))];
  for (const s of sections) {
    // Each heading one level below the section's starts a vertical slide.
    const parts = [[]];
    for (const b of s) {
      if (parts.at(-1).length && isHeading(b) && levelOf(b) === top + 1) parts.push([]);
      parts.at(-1).push(b);
    }
    slides.push(parts.length === 1 ? slide(write(s)) : `<section>\n${join(parts.map((p) => slide(write(p))))}\n</section>`);
  }
  // The doc's notes as a numbered list on a last slide, each note its own item, so the nth item is note n.
  const notes = notesBlock ? notesOf(notesBlock) : [];
  if (notes.some(Boolean)) slides.push(slide(`<ol class="footnotes">\n${notes.map((t) => `<li>${esc(t)}</li>`).join('\n')}\n</ol>`));
  const deck = `<div class="slides">\n${join(slides)}\n</div>`;
  if (!standalone) return `${deck}\n`;
  const lang = isDoc && isMap(doc.meta) && typeof doc.meta.lang === 'string' && LANG.test(doc.meta.lang) ? doc.meta.lang : 'en';
  return `<!doctype html>
<html lang="${lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(named || 'Slides')}</title>
<link rel="stylesheet" href="${CDN}/dist/reveal.css">
<link rel="stylesheet" href="${CDN}/dist/theme/white.css">
<link rel="stylesheet" href="${CDN}/plugin/highlight/monokai.css">
</head>
<body>
<div class="reveal">
${deck}
</div>
<script src="${CDN}/dist/reveal.js"></script>
<script src="${CDN}/plugin/notes/notes.js"></script>
<script src="${CDN}/plugin/highlight/highlight.js"></script>
<script>Reveal.initialize({ hash: true, plugins: [RevealNotes, RevealHighlight] });</script>
</body>
</html>
`;
}
