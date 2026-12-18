// SPDX-License-Identifier: Apache-2.0
// toMjml: a PortableDoc document as MJML, the newsletter markup mjml and email platforms compile
// to HTML that Outlook and Gmail show. <mj-head> holds the title as <mj-title> and the excerpt as
// <mj-preview>; <mj-body> holds one <mj-section> with one <mj-column> per top-level section (a
// level 1 or 2 heading starts the next). Headings, paragraphs, lists, quotes and the like are
// <mj-text> of plain HTML; code is <mj-text> in a monospace font; a callout an <mj-text> with a
// left border in its tone's colour, led by its label; a card's actions and an action block
// <mj-button>; an image <mj-image> with its alt and size; a divider <mj-divider>; a table
// <mj-table>; columns a table of one row, a cell for each column. Each field is read as the plain-text writer reads it, as toBBCode does, so the word
// test (writers-keep-words.test.mjs) holds this writer to the same words. Every piece of the doc's
// text is escaped for XML and HTML; a link or a button keeps only an http, https or mailto
// address, an image only an http or https one. Nothing is fetched or read.

import { MAX_VALUE_DEPTH } from '@portable-doc/validate';
import { codeValue, inlineText, leafValue, objectText, unknownRun } from './inline.js';
import { LIST_TYPES, body, codeSource } from './blocks-prose.js';
import { calloutLabel, calloutTone } from './callout-tone.js';
import { fieldOf, itemOf } from './read-aliases.js';
import { MAX_DEPTH, TOO_DEEP, asList, isMap, nonblank, safeImageUrl, safeUrl, str } from './util.js';
import { cellContent, heldText, itemContent, listChildren, tableParts } from './confluence.js';
import { toExcerpt } from './index.js';

const INK = '#1f2933';
const ACCENT = '#1e5347';
const RULE = '#d9dedc';
const TONES = { info: '#2d5e8f', success: '#1e6b52', warning: '#8a6420', danger: '#a63a2e', loss: '#a63a2e', neutral: '#4a544f', peace: '#4a544f' };
const MONO = 'Menlo, Consolas, monospace';

const ENT = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
// What XML 1.0 cannot hold: control characters but tab and line ends, U+FFFE, U+FFFF and a lone surrogate.
const NOT_XML = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]|[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g;
/** Text as XML and HTML show it: every & < > " ' a reference, so no word becomes markup; what XML cannot hold left out. */
const esc = (s) => str(s).replace(NOT_XML, '').replace(/[&<>"']/g, (c) => ENT[c]);
const oneLine = (s) => s.replace(/\s+/g, ' ').trim();
const join = (parts, sep = '\n') => parts.filter((p) => p !== '').join(sep);
// A line break with the spaces and tabs before it and the white space after it. A try starts only at the first
// space or tab of a run: /[ \t]*\n\s*/ tried again from each one of a long run with no line end after it, a square.
const BREAK = /(?<![ \t])[ \t]*\n\s*/g;
/** Words as an HTML paragraph, each line break a <br/>. */
const para = (s) => (s.trim() === '' ? '' : `<p style="margin:0 0 12px">${s.trim().replace(BREAK, '<br/>\n')}</p>`);
/** Markup round words, the spaces round them kept outside. */
function wrap(s, open, close) {
  const core = s.trim();
  if (core === '') return s;
  const lead = s.length - s.trimStart().length;
  return `${s.slice(0, lead)}${open}${core}${close}${s.slice(lead + core.length)}`;
}
const bold = (s) => (nonblank(s) ? `<strong>${esc(oneLine(str(s)))}</strong>` : '');

/* ── inline ── */

const SENT = /^(?:https?:\/\/[^/\s]|mailto:[^\s])/i;
const WEB = /^https?:\/\/[^/\s]/i;
/**
 * <a href> for an http, https or mailto address. An unsafe one is its words alone; any other safe
 * one (a path, a #section) its words and the address after them as text, as plain text writes it,
 * since a mail has no place it could lead.
 */
function link(url, label) {
  if (url === null) return label;
  if (!SENT.test(url)) return label.trim() === '' || label.trim() === esc(url) ? esc(url) : `${label} (${esc(url)})`;
  const a = `<a href="${esc(url)}" style="color:${ACCENT}">`;
  return label.trim() === '' ? `${a}${esc(url)}</a>` : wrap(label, a, '</a>');
}
function mono(v) {
  const s = oneLine(str(v));
  if (s === '') return v === '' ? '' : ' ';
  return `<code>${esc(s)}</code>`;
}

const markName = (m) => (typeof m === 'string' ? m : isMap(m) ? str(m.type) : '');
const markAttr = (m, k) => (isMap(m) ? str((isMap(m.attrs) ? m.attrs[k] : undefined) ?? m[k]) : '');
const unwrap = (nodes) => nodes.flatMap((n) => (isMap(n) && Array.isArray(n.content) && n.content.length ? n.content : [n]));
const tag = (name) => (s) => wrap(s, `<${name}>`, `</${name}>`);
const TAGS = { strong: tag('strong'), em: tag('em'), s: tag('s'), u: tag('u') };
/**
 * `s` in each named tag, the first innermost, as wrapping it in one tag after another gives it: the spaces round
 * its words are found once. Each tag in turn trimmed the whole text again, so a long run of marks took time squared.
 */
function wrapEach(s, names) {
  if (names.length === 0) return s;
  const core = s.trim();
  if (core === '') return s;
  const lead = s.length - s.trimStart().length;
  const open = names.map((name) => `<${name}>`).reverse().join('');
  const close = names.map((name) => `</${name}>`).join('');
  return `${s.slice(0, lead)}${open}${core}${close}${s.slice(lead + core.length)}`;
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
  const out = wrapEach(code ? mono(text) : esc(text), wraps);
  return url === undefined ? out : link(url, out);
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
    case 'strong': case 'bold': return TAGS.strong(kids());
    case 'em': case 'italic': return TAGS.em(kids());
    case 'strike': case 's': case 'strikethrough': return TAGS.s(kids());
    case 'underline': return TAGS.u(kids());
    case 'code': return mono(codeValue(n));
    case 'link': return linked ? kids() : link(safeUrl(str(n.href)), kids(true));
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

/* ── blocks, as HTML inside an <mj-text> ── */

const HEADING_TYPES = { h1: 1, h2: 2, h3: 3 };
function levelOf(b) {
  const n = HEADING_TYPES[b.type] ?? (typeof b.level === 'string' && /^[0-9]+$/.test(b.level) ? Number(b.level) : b.level);
  return Number.isSafeInteger(n) && n >= 1 && n <= 6 ? n : 2;
}
const isHeading = (b) => isMap(b) && (b.type === 'heading' || Object.hasOwn(HEADING_TYPES, b.type));
const SIZES = { 1: 28, 2: 22, 3: 18, 4: 16, 5: 15, 6: 14 };
const headingOf = (level, t) => (t === '' ? '' : `<h${level} style="margin:0 0 8px;font-size:${SIZES[level]}px;line-height:1.3">${t}</h${level}>`);
const heading = (b) => headingOf(levelOf(b), oneLine(inline(body(b))));

// <ul> or <ol> of <li> items, a checklist's box ☐ or ☒; an item's other blocks, a nested list too, in its <li>.
function list(b, c, ordered = b.ordered === true) {
  const items = asList(b.items).map((it) => {
    const box = b.task === true ? (isMap(it) && it.checked === true ? '☒ ' : '☐ ') : '';
    const kids = listChildren(it).map((k) => block(k, { ...c, depth: c.depth + 1 }));
    return `<li>${join([`${box}${oneLine(inline(itemContent(it)))}`.trimEnd(), ...kids])}</li>`;
  });
  const t = ordered ? 'ol' : 'ul';
  return items.length ? `<${t} style="margin:0 0 12px;padding-left:24px">\n${items.join('\n')}\n</${t}>` : '';
}

// A callout: a box with a left border in its tone's colour, led by its label (and title) in bold.
function callout(b, c) {
  const inner = join([bold(calloutLabel(b)), para(inline(body(b))), blocks(isMap(b.slots) ? asList(b.slots.body) : [], c)]);
  return `<div style="border-left:4px solid ${TONES[calloutTone(b.tone)]};padding:8px 14px;margin:0 0 12px">\n${inner}\n</div>`;
}

/** `s` without its last line ends, cut in one walk back from the end: /\n+$/ tried each line end of a run as a start. */
function trimBreaks(s) {
  let end = s.length;
  while (end > 0 && s.charCodeAt(end - 1) === 10) end--;
  return s.slice(0, end);
}
function code(source) {
  const src = trimBreaks(str(source));
  return src.trim() === '' ? '' : `<pre style="margin:0 0 12px;font-family:${MONO};white-space:pre-wrap">${esc(src)}</pre>`;
}
// MJML has no maths: an equation is its TeX as code, a displayed one a block of its own.
function equation(b) {
  const tex = str(b.tex).trim();
  if (tex === '') return '';
  return b.display === true ? code(tex) : para(mono(tex));
}

function quote(b, cite = nonblank(fieldOf(b, 'cite'))) {
  const t = inline(body(b)).split('\n').map((l) => l.trim()).filter(Boolean).join('<br/>\n');
  const inner = join([t, cite && `— ${esc(oneLine(cite))}`], '<br/>\n');
  return inner === '' ? '' : `<blockquote style="margin:0 0 12px;padding-left:14px;border-left:3px solid ${RULE};font-style:italic">${inner}</blockquote>`;
}

const size = (v) => (Number.isSafeInteger(v) && v > 0 ? v : null);
/** An image's address when a mail may load it: http or https only. */
const webImage = (b) => {
  const src = str(b.src).trim();
  const url = src === '' ? null : safeImageUrl(src);
  return url !== null && WEB.test(url) ? url : null;
};
// A web image as <img>, its caption in italics under it. Any other image is its alt, and a safe
// address that is no web one (a path beside the doc) as text after it, as plain text writes it.
function image(b, caption = '') {
  const url = webImage(b);
  const alt = esc(oneLine(str(b.alt)));
  const cap = esc(oneLine(str(caption)));
  if (url === null) {
    const src = str(b.src).trim();
    const safe = src === '' ? null : safeImageUrl(src);
    return join([para(safe === null ? alt : alt ? `${alt} (${esc(safe)})` : esc(safe)), para(cap && `<em>${cap}</em>`)]);
  }
  const w = size(b.width);
  return join([`<img src="${esc(url)}" alt="${alt}"${w ? ` width="${w}"` : ''} style="max-width:100%;height:auto"/>`, para(cap && `<em>${cap}</em>`)]);
}
function figure(b, c) {
  if (isMap(b.child) && b.child.type === 'image') return image(b.child, str(b.caption));
  const caption = esc(oneLine(str(b.caption)));
  return join([isMap(b.child) ? blocks([b.child], c) : '', para(caption && `<em>${caption}</em>`)]);
}

const CELL = 'padding:4px 8px;text-align:left;vertical-align:top';
/** A table's rows as <tr>, a head row of <th>; null where the plain-text writer's form is kept. */
function tableRows(b) {
  const parts = tableParts(b);
  if (parts === null) return null;
  const { head, cells, n } = parts;
  const row = (r, t, style) => `<tr>${Array.from({ length: n }, (_, j) => `<${t} style="${style}">${oneLine(inline(cellContent(r[j] ?? '')))}</${t}>`).join('')}</tr>`;
  return n === 0 ? '' : [...(head.length ? [row(head, 'th', `${CELL};border-bottom:2px solid ${INK}`)] : []), ...cells.map((r) => row(r, 'td', `${CELL};border-bottom:1px solid ${RULE}`))].join('\n');
}
function table(b) {
  const rows = tableRows(b);
  if (rows === null) return fallback(b);
  return rows === '' ? '' : `<table style="border-collapse:collapse;width:100%;margin:0 0 12px">\n${rows}\n</table>`;
}

// An action: a link of its label, or its label alone when its address is unsafe.
const action = (b) => para(link(safeUrl(str(b.href)), esc(oneLine(str(b.label)))));
// A card: its media, title, body and actions, in the plain-text writer's order.
function cardParts(b) {
  const slot = (name) => (isMap(b.slots) ? asList(b.slots[name]) : []);
  return [...slot('media').map((el) => (isMap(el) && !('type' in el) ? { ...el, type: 'image' } : el)), ...slot('title'), ...slot('body'), ...slot('action')];
}

const notesOf = (b) => asList(b.notes).map((note) => (isMap(note) ? oneLine(str(note.text)) : ''));
// The doc's notes go at its end; another footnote block's notes are numbered lines in place.
const footnote = (b, c) => (b === c.notesBlock ? '' : para(notesOf(b).map((t, i) => (t ? `${i + 1}. ${esc(t)}` : '')).filter(Boolean).join('\n')));

// Another block: its plain text as paragraphs, each equation in it kept as its TeX in <code>.
const fallback = (b) => heldText(b, (t) => t.split(/\n[ \t]*\n\s*/).map((p) => para(esc(p))).filter(Boolean).join('\n'), mono);

const HANDLERS = {
  heading, h1: heading, h2: heading, h3: heading,
  paragraph: (b) => para(inline(body(b))),
  ingress: (b) => para(inline(body(b))),
  eyebrow: (b) => para(inline(body(b))),
  blockquote: (b) => quote(b),
  quote: (b) => quote(b),
  pullquote: (b) => quote(b, ''),
  ...Object.fromEntries(LIST_TYPES.map((t) => [t, (b, c) => list(b, c, b.ordered === true || t === 'ordered-list' || t === 'numbered_list')])),
  callout,
  code: (b) => code(codeSource(b)),
  // Each code tab its label in bold over its code; a diff its file and language over its own.
  'code-tabs': (b) => join(asList(b.tabs).filter(isMap).map((t) => join([para(bold(t.label)), code(str(itemOf(t, 'code-tabs.tabs[]', 'value')))]))),
  diff: (b) => join([para(esc([str(b.file).trim(), str(b.lang).trim()].filter(Boolean).join(' · '))), code(str(b.diff))]),
  terminal: (b, c) => join([para(bold(b.title)), blocks(asList(fieldOf(b, 'children')), c), para(esc(str(b.footer)))]),
  equation,
  expandable: (b, c) => join([para(bold(b.summary)), blocks(asList(fieldOf(b, 'blocks')), c)]),
  tabs: (b, c) => join(asList(b.tabs).filter(isMap).map((t) => join([para(bold(t.label)), blocks(asList(t.blocks), c)]))),
  image: (b) => image(b),
  figure,
  table,
  footnote,
  action,
  card: (b, c) => blocks(cardParts(b), c),
  // Columns side by side, as an email lays them out: one table row, each column a cell of its blocks.
  columns: (b, c) => {
    const cells = asList(b.columns).map((col) => `<td class="bp-cols__c" style="vertical-align:top;padding:0 8px 0 0">\n${blocks(asList(col), c)}\n</td>`);
    return cells.length ? `<table class="bp-cols" role="presentation" style="width:100%;border-collapse:collapse;margin:0 0 12px"><tr>\n${cells.join('\n')}\n</tr></table>` : '';
  },
  divider: () => `<hr style="border:none;border-top:1px solid ${RULE};margin:12px 0"/>`,
};

/** Runs `write`, giving the too-deep notice past MAX_DEPTH, and nothing for a block that throws. */
function guarded(b, c, write) {
  if (!isMap(b)) return '';
  if (c.depth >= MAX_DEPTH) return esc(TOO_DEEP);
  try {
    return write(b, c).trim();
  } catch {
    return '';
  }
}
// A writer built on these blocks (toRevealJs) gives its own handlers as c.own; they win at every depth.
const handlerOf = (c, type) => (isMap(c.own) && Object.hasOwn(c.own, type) ? c.own[type] : Object.hasOwn(HANDLERS, type) ? HANDLERS[type] : fallback);
const block = (b, c) => guarded(b, c, (x) => handlerOf(c, str(x.type))(x, c));
/** Blocks one level below the context's. */
const blocks = (list, c) => join(asList(list).map((b) => block(b, { ...c, depth: c.depth + 1 })));

/* ── top-level blocks, as MJML elements ── */

const mjText = (html, attrs = '') => (html === '' ? '' : `<mj-text${attrs}>\n${html}\n</mj-text>`);
const BUTTON = `background-color="${ACCENT}" color="#ffffff" align="left" border-radius="4px"`;
const TOP = {
  image: (b) => {
    const url = webImage(b);
    if (url === null) return mjText(image(b));
    const [w, h] = [size(b.width), size(b.height)];
    return `<mj-image src="${esc(url)}" alt="${esc(oneLine(str(b.alt)))}"${w ? ` width="${w}px"` : ''}${h ? ` height="${h}px"` : ''} align="left" />`;
  },
  figure: (b, c) => (isMap(b.child) && b.child.type === 'image' && webImage(b.child) !== null ? join([TOP.image(b.child), mjText(para(nonblank(b.caption) && `<em>${esc(oneLine(str(b.caption)))}</em>`))]) : mjText(figure(b, c))),
  divider: () => `<mj-divider border-width="1px" border-color="${RULE}" />`,
  table: (b) => {
    const rows = tableRows(b);
    return rows === null ? mjText(fallback(b)) : rows === '' ? '' : `<mj-table>\n${rows}\n</mj-table>`;
  },
  code: (b) => mjText(code(codeSource(b)), ` font-family="${MONO}"`),
  action: (b) => {
    const url = safeUrl(str(b.href));
    const label = oneLine(str(b.label));
    return url !== null && SENT.test(url) && label !== '' ? `<mj-button href="${esc(url)}" ${BUTTON}>${esc(label)}</mj-button>` : mjText(action(b));
  },
  card: (b, c) => join(cardParts(b).map((x) => top(x, { ...c, depth: c.depth + 1 }))),
};
const top = (b, c) => guarded(b, c, (x) => (Object.hasOwn(TOP, str(x.type)) ? TOP[str(x.type)](x, c) : mjText(block(x, c))));

const section = (parts) => (parts.length ? `<mj-section>\n<mj-column>\n${parts.join('\n')}\n</mj-column>\n</mj-section>` : '');
const LANG = /^[A-Za-z]{1,8}(?:-[A-Za-z0-9]{1,8})*$/;

/**
 * The document as MJML: <mj-title> and <mj-preview> from its title and excerpt (a doc, not bare
 * blocks), the title again as a level 1 heading unless the first block says it, then one
 * <mj-section> per top-level section, and the doc's footnotes as a numbered list at the end.
 */
export function toMjml(doc) {
  const all = Array.isArray(doc) ? doc : isMap(doc) && Array.isArray(doc.blocks) ? doc.blocks : [];
  const isDoc = isMap(doc) && !Array.isArray(doc);
  const named = isDoc ? oneLine(nonblank(doc.title)) : '';
  const first = all.find(isMap);
  const said = isHeading(first) && oneLine(inlineText(body(first))) === named;
  const notesBlock = all.find((b) => isMap(b) && b.type === 'footnote');
  const notes = notesBlock ? notesOf(notesBlock) : [];
  const c = { depth: 0, notesBlock };
  const groups = [[]];
  if (named && !said) groups[0].push(mjText(headingOf(1, esc(named))));
  let held = 0;
  for (const b of all) {
    if (isHeading(b) && levelOf(b) <= 2 && held > 0) groups.push([]), (held = 0);
    const out = top(b, c);
    if (out !== '') groups.at(-1).push(out), held++;
  }
  // Each note its own item, an empty one too, so the nth item is note n.
  if (notes.some(Boolean)) groups.at(-1).push(mjText(`<ol class="footnotes" style="margin:0;padding-left:24px;font-size:13px">\n${notes.map((t) => `<li>${esc(t)}</li>`).join('\n')}\n</ol>`));
  const lang = isDoc && isMap(doc.meta) && typeof doc.meta.lang === 'string' && LANG.test(doc.meta.lang) ? ` lang="${doc.meta.lang}"` : '';
  const preview = isDoc ? oneLine(toExcerpt({ blocks: said ? all.slice(all.indexOf(first) + 1) : all }, { chars: 150 }).replaceAll(TOO_DEEP, '')) : '';
  const head = [named && `<mj-title>${esc(named)}</mj-title>`, preview && `<mj-preview>${esc(preview)}</mj-preview>`, '<mj-attributes>', `<mj-text font-family="Georgia, 'Times New Roman', serif" font-size="16px" line-height="1.55" color="${INK}" />`, '</mj-attributes>'];
  return `${join([`<mjml${lang}>`, '<mj-head>', ...head, '</mj-head>', '<mj-body background-color="#ffffff">', ...groups.map(section), '</mj-body>', '</mjml>'])}\n`;
}

// The HTML of the blocks above, for toRevealJs, which writes the same blocks inside reveal.js sections.
export { block as htmlBlock, callout as htmlCallout, esc, fallback, inline as htmlInline, isHeading, join, levelOf, list as htmlList, notesOf, oneLine, para };
