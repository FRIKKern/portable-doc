// SPDX-License-Identifier: Apache-2.0
// toWikitext: a PortableDoc document as MediaWiki wikitext, for a company wiki. A block with no
// wikitext form is its plain text, escaped, an equation in it as <math>. Fields are read as the
// Confluence writer reads them, so the word test (writers-keep-words.test.mjs) holds this one too.

import { MAX_VALUE_DEPTH } from '@portable-doc/validate';
import { codeValue, inlineText, leafValue, objectText } from './inline.js';
import { LIST_TYPES, body, codeSource } from './blocks-prose.js';
import { cellContent, heldText, itemContent, listChildren, tableParts } from './confluence.js';
import { fieldOf, itemOf } from './read-aliases.js';
import { MAX_DEPTH, TOO_DEEP, asList, isMap, nonblank, safeUrl, str } from './util.js';
import { toPlainText } from './index.js';

const ENT = { '&': '&amp;', '<': '&lt;' };
// What wikitext reads as markup inside a line: quote runs, brackets, braces, pipes, signatures, magic words.
const WIKI = /''+|\[+|\]+|\{\{+|\}\}+|\|+|!!+|~{3,}|__[A-Z]+__/g;
const nowiki = (s) => `<nowiki>${s}</nowiki>`;
// Text shown as written: & and < as entities, each markup run in its own <nowiki>, a ' at either end
// as &#39; (so it cannot join a bold or italic run), a line break as <br /> (so it starts no line).
const esc = (s) => str(s).replace(/[&<]/g, (c) => ENT[c]).replace(WIKI, nowiki).replace(/^'|'$/g, '&#39;').replace(/[ \t]*\r?\n[ \t]*/g, '<br />');
// A block's first characters that would make it a list, an indent, a heading or a rule.
const lineStart = (s) => s.trim().replace(/^(?:[*#:;=]+|-{4,})/, nowiki);
const join = (parts, sep = '\n') => parts.filter((p) => p !== '').join(sep);
// Escaped plain text as paragraphs: a blank line parts them.
const lines = (s) => join(s.split(/(?:<br \/>){2,}/).map(lineStart), '\n\n');
const wrap = (open, s, close = open) => (s.trim() === '' ? s : `${open}${s}${close}`);
// Two quote runs side by side ('''a''''' ''b'') would read as one: an empty nowiki parts them.
const joinInline = (parts) => parts.reduce((out, p) => (out.endsWith("'") && p.startsWith("'") ? `${out}<nowiki/>${p}` : out + p), '');

// Languages <syntaxhighlight> (Pygments) names; any other is written with none.
const LANGS = new Set(('bash sh shell zsh console c cpp c++ csharp cs css diff dockerfile elixir erlang go golang graphql groovy haskell hcl html ini java ' +
  'javascript js json jsx kotlin latex tex less lua make makefile markdown md matlab objective-c ocaml perl php powershell ps1 python py ' +
  'python3 r ruby rb rust rs sass scala scheme scss sql swift terraform text toml ts tsx typescript vb vim xml yaml yml').split(' '));
const PAGE_BAD = /[[\]{}|<>\n]/;
const ALIGNS = ['left', 'center', 'right'];

const markName = (m) => (typeof m === 'string' ? m : isMap(m) ? str(m.type) : '');
const markAttr = (m, k) => (isMap(m) ? str((isMap(m.attrs) ? m.attrs[k] : undefined) ?? m[k]) : '');
const unwrap = (nodes) => nodes.flatMap((n) => (isMap(n) && Array.isArray(n.content) && n.content.length ? n.content : [n]));
const wikilink = (target, label) => (target === '' || PAGE_BAD.test(target) ? label : `[[${target}${label.trim() === '' ? '' : `|${label}`}]]`);

// A link: [url words] for a web address, [[Page|words]] for another doc's .json (named by its file) or [[#anchor|words]].
function link(url, label, c) {
  if (url === null) return label;
  if (url.startsWith('#')) return wikilink(url, label);
  const doc = /^(?:[^?#]*\/)?([^/?#]+)\.json(#[^?]*)?$/i.exec(url);
  if (doc && !/^[a-z][a-z0-9+.-]*:/i.test(url)) return wikilink(`${c.prefix}${doc[1]}${doc[2] ?? ''}`, label);
  if (!/^[a-z][a-z0-9+.-]*:/i.test(url)) return label;
  const target = url.replace(/[\s[\]<>"'|{}]/g, (ch) => (ch === "'" ? '%27' : encodeURIComponent(ch)));
  return `[${target} ${label.trim() === '' ? esc(url) : label}]`;
}

// Text with each footnote marker [n] the doc has a note for as a <ref>: the note's text the first time, its name after.
function refs(text, c) {
  if (!c.notes.length) return esc(text);
  return str(text).split(/(\[\d+\])/).map((part, i) => {
    const n = i % 2 ? Number(part.slice(1, -1)) : 0;
    if (!(n >= 1 && n <= c.notes.length && c.notes[n - 1] !== '')) return esc(part);
    if (c.used.has(n)) return `<ref name="fn${n}" />`;
    c.used.add(n);
    return `<ref name="fn${n}">${esc(c.notes[n - 1])}</ref>`;
  }).join('');
}

function leaf(n, c, linked) {
  let text = leafValue(n);
  let code = false;
  let url;
  let target;
  const wraps = [];
  const raw = asList(n.marks);
  const firstLink = raw.findIndex((m) => markName(m) === 'link');
  // Last to first, as the plain-text writer reads them: the first mark that replaces the text wins.
  for (let i = raw.length - 1; i >= 0; i--) {
    const m = raw[i];
    switch (markName(m)) {
      case 'bold': case 'strong': wraps.push(["'''"]); break;
      case 'italic': case 'em': wraps.push(["''"]); break;
      case 'strike': case 's': case 'strikethrough': wraps.push(['<s>', '</s>']); break;
      case 'underline': wraps.push(['<u>', '</u>']); break;
      case 'code': code = true; break;
      case 'link': if (i === firstLink && !linked) url = safeUrl(markAttr(m, 'href')); break;
      case 'wikilink': target = markAttr(m, 'target').trim(); text = markAttr(m, 'alias') || text; break;
      case 'blockref': text = `^${markAttr(m, 'anchor')}`; break;
      case 'tag': text = `#${markAttr(m, 'name')}`; break;
      case 'valueref': text = markAttr(m, 'fallback'); break;
      default: break;
    }
  }
  let out = code ? wrap('<code>', esc(text), '</code>') : refs(text, c);
  for (const [open, close] of wraps) out = wrap(open, out, close);
  if (url !== undefined) return link(url, out, c);
  return target && !linked ? wikilink(target, out) : out;
}

/** Inline content as wikitext on one line, counting levels as the plain-text writer does, to MAX_VALUE_DEPTH. */
function inline(nodes, c, depth = 0, linked = false) {
  if (depth >= MAX_VALUE_DEPTH) return esc(TOO_DEEP);
  if (typeof nodes === 'string' || typeof nodes === 'number') return refs(str(nodes), c);
  if (Array.isArray(nodes)) return joinInline(unwrap(nodes).map((n) => inline(n, c, depth + 1, linked)));
  if (!isMap(nodes)) return '';
  const n = nodes;
  const kids = (inLink = linked) => inline(asList(n.children), c, depth + 1, inLink);
  switch (str(n.type)) {
    case 'text': return leaf(n, c, linked);
    case 'strong': case 'bold': return wrap("'''", kids());
    case 'em': case 'italic': return wrap("''", kids());
    case 'strike': case 's': case 'strikethrough': return wrap('<s>', kids(), '</s>');
    case 'underline': return wrap('<u>', kids(), '</u>');
    case 'code': return wrap('<code>', esc(codeValue(n)), '</code>');
    case 'link': return linked ? kids() : link(safeUrl(str(n.href)), kids(true), c);
    case 'wikilink': {
      const words = esc((str(n.alias) || inlineText(n.children) || str(n.target)).trim());
      return linked ? words : wikilink(str(n.target).trim(), words);
    }
    case 'blockref': return esc(`^${str(n.anchor)}`);
    case 'tag': return esc(`#${str(n.name)}`);
    case 'chip': return esc([str(n.text), str(n.note)].filter(Boolean).join(' — '));
    case 'valueref': return esc(typeof n.resolved === 'string' && n.resolved !== '' ? n.resolved : str(n.fallback));
    default: return asList(n.children).length || 'content' in n ? kids() : esc(objectText(n));
  }
}

const para = (b, c) => lineStart(inline(body(b), c));

function heading(b, c, fixed) {
  const t = inline(body(b), c).trim().replace(/^=+|=+$/g, nowiki);
  const n = fixed ?? (typeof b.level === 'string' && /^[0-9]+$/.test(b.level) ? Number(b.level) : b.level);
  const marks = '='.repeat(Number.isSafeInteger(n) && n >= 1 && n <= 6 ? n : 2);
  return t === '' ? '' : `${marks} ${t} ${marks}`;
}

// Each item a line under its marks (*, #, nested as *#), a checklist's box first; a block under an item on a : line after it.
function list(b, c, ordered, marks = '') {
  const items = asList(b.items);
  const own = marks + (ordered ? '#' : '*');
  const inner = { ...c, depth: c.depth + 1 };
  return join(items.map((item) => {
    const box = b.task === true ? (isMap(item) && item.checked === true ? '☑ ' : '☐ ') : '';
    const kids = listChildren(item).map((k) => {
      if (!LIST_TYPES.includes(k.type) || inner.depth >= MAX_DEPTH) return join([block(k, inner)].map((s) => s && `${own}: ${s}`));
      return list(k, inner, k.ordered === true || k.type === 'ordered-list' || k.type === 'numbered_list', own);
    });
    return join([`${own} ${box}${inline(itemContent(item), c)}`.trimEnd(), ...kids]);
  }));
}

// A callout: a <div> of its tone's classes (or the template the options name) holding its title in bold, its content and its body.
function callout(b, c) {
  const tone = /^[a-z][a-z-]*$/i.test(str(b.tone)) ? str(b.tone) : 'info';
  // Its title in bold, else its tone's name: Warning.
  const title = esc(nonblank(b.title)) || tone[0].toUpperCase() + tone.slice(1);
  const inner = join([`'''${title}'''`, para(b, c), blocks(isMap(b.slots) ? asList(b.slots.body) : [], c)], '\n\n');
  if (c.template) return `{{${c.template}|1=\n${inner}\n}}`;
  return `<div class="pd-callout pd-callout-${tone}">\n${inner}\n</div>`;
}

function code(source, lang) {
  const text = source.replace(/\n+$/, '');
  if (text.trim() === '') return '';
  // Nothing ends a <syntaxhighlight> early but its own end tag: code that holds one is a <pre> of escaped text.
  if (/<\/syntaxhighlight/i.test(text)) return `<pre>${text.replace(/[&<]/g, (ch) => ENT[ch])}</pre>`;
  const name = str(lang).trim().toLowerCase();
  return `<syntaxhighlight${LANGS.has(name) ? ` lang="${name}"` : ''}>\n${text}\n</syntaxhighlight>`;
}

const equation = (b) => (str(b.tex).trim() === '' ? '' : `<math${b.display === true ? ' display="block"' : ''}>${str(b.tex).trim()}</math>`);

// An image: [[File:name|thumb|alt=…|caption]], the name its address's last part; a web address is the link too.
function image(b, caption = '') {
  const src = str(b.src).trim();
  const name = src.split(/[?#]/)[0].split('/').pop();
  const alt = esc(str(b.alt).trim());
  const other = (/^[a-z][a-z0-9+.-]*:/i.test(src) && !/^https?:/i.test(src)) || src.startsWith('//');
  if (!name || other || PAGE_BAD.test(name)) return lineStart(join([alt, caption], ' '));
  const web = /^https?:/i.test(src) ? `|link=${src.replace(/[\s|[\]{}<>]/g, encodeURIComponent)}` : '';
  return `[[File:${name}|thumb${web}${alt && `|alt=${alt}`}${caption && `|${caption}`}]]`;
}

function figure(b, c) {
  const caption = esc(str(b.caption).trim());
  if (isMap(b.child) && b.child.type === 'image') return image(b.child, caption);
  return join([isMap(b.child) ? blocks([b.child], c) : '', caption && `''${caption}''`]);
}

function table(b, c) {
  const parts = tableParts(b);
  if (parts === null) return fallback(b, c);
  const { head, cells, n } = parts;
  if (n === 0) return '';
  const align = Array.from({ length: n }, (_, j) => {
    const x = [asList(b.columns)[j], asList(b.cols)[j]].find((y) => isMap(y) && (ALIGNS.includes(y.align) || y.type === 'num'));
    return x ? (ALIGNS.includes(x.align) ? x.align : 'right') : null;
  });
  const cell = (mark, r, j) => `${mark}${align[j] ? ` style="text-align:${align[j]}" |` : ''} ${inline(cellContent(r[j] ?? ''), c).trim()}`;
  const row = (r, mark) => Array.from({ length: n }, (_, j) => cell(mark, r, j)).join('\n');
  return join(['{| class="wikitable"', head.length ? row(head, '!') : '', ...cells.map((r) => `|-\n${row(r, '|')}`), '|}']);
}

// A note no marker points to is a line of its own where the footnotes stand; the rest are <ref>s, listed at the end.
function footnote(b, c) {
  const start = c.starts.get(b) ?? -Infinity;
  return join(asList(b.notes).map((note, i) => (isMap(note) && !c.used.has(start + i + 1) ? nonblank(note.text) : '')).filter(Boolean).map((t) => `* ${esc(t)}`));
}

const fallback = (b) => heldText(b, (text) => lines(esc(text)), (tex) => `<math>${tex}</math>`);

const HANDLERS = {
  heading: (b, c) => heading(b, c),
  h1: (b, c) => heading(b, c, 1),
  h2: (b, c) => heading(b, c, 2),
  h3: (b, c) => heading(b, c, 3),
  paragraph: para,
  ingress: para,
  eyebrow: para,
  ...Object.fromEntries(['blockquote', 'quote', 'pullquote'].map((t) => [t, (b, c) => {
    const cite = t === 'pullquote' ? '' : esc(nonblank(fieldOf(b, 'cite')));
    const inner = join([inline(body(b), c).trim(), cite && `— ${cite}`], '<br />');
    return inner === '' ? '' : `<blockquote>${inner}</blockquote>`;
  }])),
  ...Object.fromEntries(LIST_TYPES.map((t) => [t, (b, c) => list(b, c, b.ordered === true || t === 'ordered-list' || t === 'numbered_list')])),
  callout,
  code: (b) => code(codeSource(b), fieldOf(b, 'lang')),
  // Each code tab its label in bold over its code; a diff its file and language over its own.
  'code-tabs': (b) => join(asList(b.tabs).filter(isMap).map((t) => join([nonblank(t.label) && `'''${esc(str(t.label).trim())}'''`, code(str(itemOf(t, 'code-tabs.tabs[]', 'value')), t.language)]))),
  diff: (b) => join([lines(esc([str(b.file).trim(), str(b.lang).trim()].filter(Boolean).join(' · '))), code(str(b.diff), 'diff')]),
  terminal: (b, c) => join([nonblank(b.title) && `'''${esc(str(b.title).trim())}'''`, blocks(asList(fieldOf(b, 'children')), c), lines(esc(str(b.footer)))]),
  equation,
  expandable: (b, c) => `<div class="mw-collapsible mw-collapsed">\n'''${esc(nonblank(b.summary))}'''\n<div class="mw-collapsible-content">\n${blocks(asList(fieldOf(b, 'blocks')), c)}\n</div>\n</div>`,
  image: (b) => image(b),
  figure,
  table,
  footnote,
  divider: () => '----',
};

function block(b, c) {
  if (!isMap(b)) return '';
  if (c.depth >= MAX_DEPTH) return esc(TOO_DEEP);
  const type = str(b.type);
  try {
    return (Object.hasOwn(HANDLERS, type) ? HANDLERS[type] : fallback)(b, c).trim();
  } catch {
    return '';
  }
}

/** Blocks one level below the context's, a blank line between each. */
function blocks(list, c) {
  const inner = { ...c, depth: c.depth + 1 };
  return join(asList(list).map((b) => block(b, inner)), '\n\n');
}

/**
 * The document as MediaWiki wikitext. The title is a bold first line, unless the first heading
 * says it or `title` is false (the wiki page's own title holds it). `pagePrefix` goes before the
 * page a link to another doc's .json names; `template` writes each callout as that template.
 */
export function toWikitext(doc, { title = true, pagePrefix = '', template = '' } = {}) {
  const all = Array.isArray(doc) ? doc : isMap(doc) && Array.isArray(doc.blocks) ? doc.blocks : [];
  // Footnote markers count the notes of every footnote block, in order.
  const notes = [];
  const starts = new Map();
  for (const b of all.filter((x) => isMap(x) && x.type === 'footnote')) {
    starts.set(b, notes.length);
    for (const n of asList(b.notes)) notes.push(isMap(n) ? nonblank(n.text) : '');
  }
  const c = { depth: -1, notes, starts, used: new Set(), prefix: str(pagePrefix), template: /^[^{}|[\]<>\n]+$/.test(str(template)) ? str(template) : '' };
  const head = !Array.isArray(doc) && isMap(doc) && title !== false ? nonblank(doc.title) : '';
  const first = all.find((b) => isMap(b) && /^(heading|h[1-3])$/.test(str(b.type)));
  const lead = head && !(first && toPlainText([first]).trim() === head) ? `'''${esc(head)}'''` : '';
  const out = join([lead, blocks(all, c), c.used.size ? '<references />' : ''], '\n\n');
  return out === '' ? '' : `${out}\n`;
}
