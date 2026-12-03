// SPDX-License-Identifier: Apache-2.0
// toRevealJs: a PortableDoc document as reveal.js slides. The slides are cut as render --format slides
// cuts them (packages/cli/slide-cut.js): the blocks before the first top-level heading make a title
// slide under the doc's title, then each top-level heading starts a <section> holding it and the
// blocks after it, and a heading one level below starts a vertical slide nested in its section (the
// top-level heading on a slide of its own when blocks come before its first subheading). A
// notes block, or a callout titled Notes, is its slide's <aside class="notes">. Each field is read as
// the plain-text writer reads it, as toConfluence does, so the word test holds this writer to the
// same words. Every piece of the doc's text is escaped HTML, and a link or an image keeps only a safe
// address. Nothing is fetched or read: a standalone page names reveal.js on a pinned CDN version.

import { MAX_VALUE_DEPTH } from '@portable-doc/validate';
import { codeValue, inlineText, leafValue, objectText, unknownRun } from './inline.js';
import { LIST_TYPES, body, codeSource } from './blocks-prose.js';
import { calloutLabel, calloutTone } from './callout-tone.js';
import { fieldOf, itemOf } from './read-aliases.js';
import { texText } from './tex-text.js';
import { MAX_DEPTH, TOO_DEEP, asList, isMap, nonblank, safeImageUrl, safeUrl, str } from './util.js';
import { cellContent, heldText, itemContent, listChildren, tableParts } from './confluence.js';

const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const esc = (s) => str(s).replace(/[&<>"']/g, (c) => ESC[c]);
const oneLine = (s) => s.replace(/\s*\n\s*/g, ' ').trim();
const brs = (s) => s.split('\n').map((l) => l.trim()).filter(Boolean).join('<br>');
const para = (s) => (brs(s) === '' ? '' : `<p>${brs(s)}</p>`);
const lines = (s) => s.split(/\n[ \t]*\n\s*/).map(para).join('');
const join = (parts) => parts.filter((p) => p !== '').join('\n');
const strong = (s) => (nonblank(s) ? `<p><strong>${oneLine(esc(s))}</strong></p>` : '');

/* ── inline ── */

const markName = (m) => (typeof m === 'string' ? m : isMap(m) ? str(m.type) : '');
const markAttr = (m, k) => (isMap(m) ? str((isMap(m.attrs) ? m.attrs[k] : undefined) ?? m[k]) : '');
const unwrap = (nodes) => nodes.flatMap((n) => (isMap(n) && Array.isArray(n.content) && n.content.length ? n.content : [n]));
const wrap = (tag, s) => (s.trim() === '' ? s : `<${tag}>${s}</${tag}>`);

function href(url, label) {
  if (url === null || url.startsWith('#')) return label;
  return `<a href="${esc(url)}">${label.trim() === '' ? esc(url) : label}</a>`;
}

function leaf(n, linked) {
  let text = leafValue(n);
  let code = false;
  const wraps = [];
  let url;
  const raw = asList(n.marks);
  const firstLink = raw.findIndex((m) => markName(m) === 'link');
  // Last to first, as the plain-text writer reads them: the first mark that replaces the text wins.
  for (let i = raw.length - 1; i >= 0; i--) {
    const m = raw[i];
    switch (markName(m)) {
      case 'bold': case 'strong': wraps.push('strong'); break;
      case 'italic': case 'em': wraps.push('em'); break;
      case 'strike': case 's': case 'strikethrough': wraps.push('s'); break;
      case 'underline': wraps.push('u'); break;
      case 'code': code = true; break;
      case 'link': if (i === firstLink && !linked) url = safeUrl(markAttr(m, 'href')); break;
      case 'wikilink': text = markAttr(m, 'alias') || text; break;
      case 'blockref': text = `^${markAttr(m, 'anchor')}`; break;
      case 'tag': text = `#${markAttr(m, 'name')}`; break;
      case 'valueref': text = markAttr(m, 'fallback'); break;
      default: break;
    }
  }
  let out = code ? wrap('code', esc(text)) : esc(text);
  for (const w of wraps) out = wrap(w, out);
  return url === undefined ? out : href(url, out);
}

/** Inline content as HTML, counting levels as the plain-text writer does, to MAX_VALUE_DEPTH. */
function inline(nodes, depth = 0, linked = false) {
  if (depth >= MAX_VALUE_DEPTH) return esc(TOO_DEEP);
  if (typeof nodes === 'string' || typeof nodes === 'number') return esc(str(nodes));
  if (Array.isArray(nodes)) return unwrap(nodes).map((n) => inline(n, depth + 1, linked)).join('');
  if (!isMap(nodes)) return '';
  const n = nodes;
  const kids = (inLink = linked) => inline(asList(n.children), depth + 1, inLink);
  switch (str(n.type)) {
    case 'text': return leaf(n, linked);
    case 'strong': case 'bold': return wrap('strong', kids());
    case 'em': case 'italic': return wrap('em', kids());
    case 'strike': case 's': case 'strikethrough': return wrap('s', kids());
    case 'underline': return wrap('u', kids());
    case 'code': return wrap('code', esc(codeValue(n)));
    case 'link': return linked ? kids() : href(safeUrl(str(n.href)), kids(true));
    case 'wikilink': return esc((str(n.alias) || inlineText(n.children) || str(n.target)).trim());
    case 'blockref': return esc(`^${str(n.anchor)}`);
    case 'tag': return esc(`#${str(n.name)}`);
    case 'chip': return esc([str(n.text), str(n.note)].filter(Boolean).join(' — '));
    case 'valueref': return esc(typeof n.resolved === 'string' && n.resolved !== '' ? n.resolved : str(n.fallback));
    default: {
      // A node of a type no writer knows: every word it holds, read as the plain-text writer reads it.
      const run = unknownRun(n);
      return run ? inline(run, depth + 1, linked) : esc(objectText(n));
    }
  }
}

/* ── blocks ── */

const isHeading = (b) => isMap(b) && /^(heading|h[1-6])$/.test(str(b.type));
// As slide-cut.js reads it: h1..h6 by name, else a whole number 1 to 6, else 2.
function levelOf(b) {
  const named = /^h([1-6])$/.exec(str(b.type));
  if (named) return Number(named[1]);
  const n = typeof b.level === 'string' && /^[0-9]+$/.test(b.level) ? Number(b.level) : b.level;
  return Number.isSafeInteger(n) && n >= 1 && n <= 6 ? n : 2;
}

function heading(b) {
  const t = oneLine(inline(body(b)));
  const n = levelOf(b);
  return t === '' ? '' : `<h${n}>${t}</h${n}>`;
}

// Each item an <li> (a fragment, shown one at a time, with fragments), a checklist's led by its box.
function list(b, c, ordered) {
  const items = asList(b.items);
  if (!items.length) return '';
  const box = (item) => (b.task !== true ? '' : isMap(item) && item.checked === true ? '☑ ' : '☐ ');
  const li = c.fragments ? '<li class="fragment">' : '<li>';
  const start = ordered && Number.isSafeInteger(b.start) && b.start !== 1 ? ` start="${b.start}"` : '';
  const tag = ordered ? 'ol' : 'ul';
  return `<${tag}${start}>${items.map((item) => `${li}${box(item)}${brs(inline(itemContent(item)))}${blocks(listChildren(item), c)}</li>`).join('')}</${tag}>`;
}

const isNotes = (b) => nonblank(b.title).trim().toLowerCase() === 'notes';

// A callout: its label (tone and title) in bold, its content, then every block of its body; one
// titled Notes is the slide's speaker notes, its content and body alone.
function callout(b, c) {
  const inner = join([para(inline(body(b))), blocks(isMap(b.slots) ? asList(b.slots.body) : [], c)]);
  if (isNotes(b)) return `<aside class="notes">${inner}</aside>`;
  return `<div class="callout callout-${calloutTone(b.tone)}">${join([strong(calloutLabel(b)), inner])}</div>`;
}

// A language as a class reveal.js's highlight plugin reads; another is not written, so no attribute takes doc text as it is.
const LANGUAGE = /^[a-z0-9][\w+#.-]*$/;
function code(source, lang) {
  const src = str(source).replace(/\n+$/, '');
  if (src.trim() === '') return '';
  const l = str(lang).trim().toLowerCase();
  return `<pre><code${LANGUAGE.test(l) ? ` class="language-${esc(l)}"` : ''} data-trim>${esc(src)}</code></pre>`;
}

function quote(b, cite = nonblank(fieldOf(b, 'cite'))) {
  const t = para(inline(body(b))) + (cite && `<p>— ${esc(cite)}</p>`);
  return t === '' ? '' : `<blockquote>${t}</blockquote>`;
}

// An image with a safe address (a web or a relative one) as <img>; any other is its alt as words.
function image(b) {
  const alt = oneLine(str(b.alt));
  const url = safeImageUrl(str(b.src));
  if (url === null) return para(esc(alt));
  const size = ['width', 'height'].map((k) => (Number.isSafeInteger(b[k]) && b[k] > 0 ? ` ${k}="${b[k]}"` : '')).join('');
  return `<img src="${esc(url)}" alt="${esc(alt)}"${size}>`;
}

function figure(b, c) {
  const caption = oneLine(esc(str(b.caption)));
  return `<figure>${join([isMap(b.child) ? blocks([b.child], c) : '', caption && `<figcaption>${caption}</figcaption>`])}</figure>`;
}

function table(b, c) {
  const parts = tableParts(b);
  if (parts === null) return fallback(b, c);
  const { head, cells, n } = parts;
  if (n === 0) return '';
  const row = (r, tag) => `<tr>${Array.from({ length: n }, (_, j) => `<${tag}>${oneLine(inline(cellContent(r[j] ?? '')))}</${tag}>`).join('')}</tr>`;
  return `<table>${head.length ? `<thead>${row(head, 'th')}</thead>` : ''}<tbody>${cells.map((r) => row(r, 'td')).join('')}</tbody></table>`;
}

// The notes, each its number's item where the block is.
function footnote(b) {
  const notes = asList(b.notes).map((note, i) => [i + 1, isMap(note) ? oneLine(str(note.text)) : '']).filter(([, t]) => t !== '');
  return notes.length ? `<ol class="footnotes">${notes.map(([i, t]) => `<li value="${i}">${esc(t)}</li>`).join('')}</ol>` : '';
}

// Another block: its plain text as paragraphs, each equation in it as its symbols.
const fallback = (b) => heldText(b, (text) => lines(esc(text)), (tex) => esc(texText(tex)));

const HANDLERS = {
  heading,
  h1: heading,
  h2: heading,
  h3: heading,
  paragraph: (b) => para(inline(body(b))),
  ingress: (b) => para(inline(body(b))),
  eyebrow: (b) => para(inline(body(b))),
  blockquote: (b) => quote(b),
  quote: (b) => quote(b),
  pullquote: (b) => quote(b, ''),
  ...Object.fromEntries(LIST_TYPES.map((t) => [t, (b, c) => list(b, c, b.ordered === true || t === 'ordered-list' || t === 'numbered_list')])),
  callout,
  notes: (b) => `<aside class="notes">${fallback(b)}</aside>`,
  code: (b) => code(codeSource(b), fieldOf(b, 'lang')),
  'code-tabs': (b) => join(asList(b.tabs).filter(isMap).map((t) => join([strong(t.label), code(str(itemOf(t, 'code-tabs.tabs[]', 'value')), str(t.language))]))),
  diff: (b) => join([lines(esc([str(b.file).trim(), str(b.lang).trim()].filter(Boolean).join(' · '))), code(str(b.diff), 'diff')]),
  terminal: (b, c) => join([strong(b.title), blocks(asList(fieldOf(b, 'children')), c), lines(esc(str(b.footer)))]),
  // No maths on a slide without a plugin: an equation is its own paragraph, as plain text writes it (E = mc²).
  equation: (b) => (str(b.tex).trim() === '' ? '' : `<p>${esc(texText(str(b.tex).trim()))}</p>`),
  tabs: (b, c) => join(asList(b.tabs).filter(isMap).map((t) => join([strong(t.label), blocks(asList(t.blocks), c)]))),
  expandable: (b, c) => join([strong(b.summary), blocks(asList(fieldOf(b, 'blocks')), c)]),
  image,
  figure,
  table,
  footnote,
  divider: () => '<hr>',
};

function block(b, c) {
  if (!isMap(b)) return '';
  if (c.depth >= MAX_DEPTH) return `<p>${esc(TOO_DEEP)}</p>`;
  const type = str(b.type);
  try {
    return (Object.hasOwn(HANDLERS, type) ? HANDLERS[type] : fallback)(b, c).trim();
  } catch {
    return '';
  }
}

/** Blocks one level below the context's. */
const blocks = (list, c) => join(asList(list).map((b) => block(b, { ...c, depth: c.depth + 1 })));

/* ── slides ── */

/** `list` cut at each heading of level `at` or higher: the blocks before the first, and each part, its heading first. */
function cut(list, at) {
  const starts = list.flatMap((b, i) => (isHeading(b) && levelOf(b) <= at ? [i] : []));
  return { before: list.slice(0, starts.length ? starts[0] : list.length), parts: starts.map((s, k) => list.slice(s, starts[k + 1] ?? list.length)) };
}

const section = (inner) => `<section>\n${inner}\n</section>`;

// A language tag as BCP 47 spells one; another is not written, so no attribute takes doc text as it is.
const LANG = /^[A-Za-z]{2,8}(?:-[A-Za-z0-9]{1,8})*$/;
// reveal.js on a pinned version: the page loads the same code every time it is opened.
const CDN = 'https://cdn.jsdelivr.net/npm/reveal.js@5.1.0';

/**
 * The document as reveal.js slides: `<div class="slides">` holding a title <section> (the doc's
 * title, unless its first block is a heading saying it, and the blocks before the first top-level
 * heading), then a <section> per top-level heading, its subheadings' vertical slides nested in it.
 * `fragments` writes each list item as a fragment; `standalone` a whole page loading reveal.js.
 */
export function toRevealJs(doc, { standalone = false, fragments = false } = {}) {
  const all = Array.isArray(doc) ? doc : isMap(doc) && Array.isArray(doc.blocks) ? doc.blocks : [];
  const named = isMap(doc) && !Array.isArray(doc) ? oneLine(nonblank(doc.title)) : '';
  const lang = isMap(doc) && isMap(doc.meta) && typeof doc.meta.lang === 'string' && LANG.test(doc.meta.lang) ? doc.meta.lang : '';
  const c = { depth: -1, fragments: fragments === true };
  const top = all.filter(isHeading).reduce((m, b) => Math.min(m, levelOf(b)), 6);
  const { before, parts } = cut(all, top);
  const first = all.find(isMap);
  const saysTitle = isHeading(first) && oneLine(inlineText(body(first))) === named;
  const opening = join([named && !saysTitle ? `<h1>${esc(named)}</h1>` : '', blocks(before, c)]);
  const slides = parts.map((part) => {
    const sub = cut(part.slice(1), top + 1);
    if (!sub.parts.length) return section(blocks(part, c));
    // The heading's own slide when blocks come before its first subheading, else it opens the first vertical slide.
    const [one, ...rest] = sub.parts;
    const stack = sub.before.length ? [[part[0], ...sub.before], ...sub.parts] : [[part[0], ...one], ...rest];
    return section(stack.map((p) => section(blocks(p, c))).join('\n'));
  });
  const deck = `<div class="slides"${lang ? ` lang="${lang}"` : ''}>\n${[...(opening ? [section(opening)] : []), ...slides].join('\n')}\n</div>\n`;
  if (standalone !== true) return deck;
  const title = named || (first && isHeading(first) ? oneLine(inlineText(body(first))) : '') || 'Slides';
  return `<!doctype html>
<html lang="${lang || 'en'}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<link rel="stylesheet" href="${CDN}/dist/reveal.css">
<link rel="stylesheet" href="${CDN}/dist/theme/white.css">
<link rel="stylesheet" href="${CDN}/plugin/highlight/monokai.css">
</head>
<body>
<div class="reveal">
${deck}</div>
<script src="${CDN}/dist/reveal.js"></script>
<script src="${CDN}/plugin/notes/notes.js"></script>
<script src="${CDN}/plugin/highlight/highlight.js"></script>
<script>Reveal.initialize({ hash: true, plugins: [RevealNotes, RevealHighlight] });</script>
</body>
</html>
`;
}
