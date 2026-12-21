// SPDX-License-Identifier: Apache-2.0
// toWikitext: a PortableDoc document as MediaWiki wikitext. Each field is read as the plain-text
// writer reads it, as toMan and toConfluence do, so the word test (writers-keep-words.test.mjs)
// holds this writer to the same words. Text wikitext would read as markup ('' quotes, [ ] links,
// { } templates, | and !! cells, < tags, ~~~ signatures, __ magic words, a line opening with
// * # : ; = or ----) gets <nowiki> around the smallest run; & is written &amp;.

import { MAX_VALUE_DEPTH } from '@portable-doc/validate';
import { codeValue, inlineText, leafValue, objectText, unknownRun } from './inline.js';
import { LIST_TYPES, body, codeSource } from './blocks-prose.js';
import { toneLabel } from './callout-tone.js';
import { fieldOf, itemOf } from './read-aliases.js';
import { MAX_DEPTH, TOO_DEEP, asList, isMap, nonblank, safeUrl, str } from './util.js';
import { cellContent, heldText, itemContent, listChildren, tableParts } from './confluence.js';

const nowiki = (s) => `<nowiki>${s}</nowiki>`;
const RUN = /(?:'{2,}|^'|'$|[[\]{}|<]|!!|~{3,}|_{2,})+/g;
/** Text as wikitext that shows it as written: each line escaped, lines parted by <br />. */
const esc = (s) => str(s).split(/\r\n?|\n/).map((l) => l.replace(/&/g, '&amp;').replace(RUN, nowiki)).join('<br />');
/** A line that would open a list, a heading or a rule shows its first characters as written. */
const atStart = (s) => s.replace(/^(?:[*#:;=]|-{4,})/, nowiki);
const oneLine = (s) => s.replace(/\s+/g, ' ').trim();
const join = (parts, sep = '\n\n') => parts.filter((p) => p !== '').join(sep);
const para = (s) => atStart(oneLine(s));
// '' and ''' read a run's own edge apostrophe as more markup; such a run takes the tag instead.
const font = (q, tag, s) => (s.trim() === '' ? s : /^'|'$/.test(s) ? `<${tag}>${s}</${tag}>` : `${q}${s}${q}`);

/* ── links ── */

const ABSOLUTE = /^[a-z][a-z0-9+.-]*:/i;
const urlEsc = (u) => u.replace(/[\s[\]<>"'|{}]/g, (c) => encodeURIComponent(c));
const pageName = (s) => s.replace(/[[\]{}|<>]/g, '').trim();
// A space at either edge of a link's words is written beside the link, as [url words] and [[Page|words]]
// read back trimmed. One scan in from each end, so a long run of spaces inside the words stays linear.
const SPACE = /\s/;
function link(href, label, c) {
  let i = 0;
  while (i < label.length && SPACE.test(label[i])) i++;
  let e = label.length;
  while (e > i && SPACE.test(label[e - 1])) e--;
  if (i === 0 && e === label.length) return linkWords(href, label, c);
  const words = linkWords(href, label.slice(i, e), c);
  return `${label.slice(0, i)}${words}${label.slice(e)}`;
}

/** A link: [url words] for an address, [[Page|words]] for a relative .json doc, [[#anchor|words]] in the doc. */
function linkWords(href, label, c) {
  const wiki = (page) => `[[${page}${label.trim() === '' ? '' : `|${label}`}]]`;
  const doc = /^(?:\.\/)?([^?#:]*\.json)(#.*)?$/i.exec(str(href).trim());
  if (doc) return wiki(pageName(`${c.pagePrefix}${doc[1].split('/').pop().replace(/\.json$/i, '')}${doc[2] ?? ''}`));
  const url = safeUrl(href);
  if (url === null) return label;
  if (url.startsWith('#')) return wiki(pageName(url));
  if (ABSOLUTE.test(url)) return `[${urlEsc(url)}${label.trim() === '' ? '' : ` ${label}`}]`;
  return `${label} (${esc(url)})`.trim();
}

/* ── inline ── */

const markName = (m) => (typeof m === 'string' ? m : isMap(m) ? str(m.type) : '');
const markAttr = (m, k) => str((isMap(m) && isMap(m.attrs) ? m.attrs[k] : undefined) ?? (isMap(m) ? m[k] : ''));
const unwrap = (nodes) => nodes.flatMap((n) => (isMap(n) && Array.isArray(n.content) && n.content.length ? n.content : [n]));

/** Prose: a footnote marker [n] the doc's notes hold is a <ref>, the note's text in it the first time. */
function prose(t, c) {
  return t
    .split(/(\[\d+\])/)
    .map((part, i) => {
      const n = i % 2 ? Number(part.slice(1, -1)) : 0;
      const note = n >= 1 ? c.notes[n - 1] : '';
      if (!note) return esc(part);
      if (c.used.has(n)) return `<ref name="fn-${n}" />`;
      c.used.add(n);
      return `<ref name="fn-${n}">${esc(note)}</ref>`;
    })
    .join('');
}

function leaf(n, c, linked) {
  let t = leafValue(n);
  const f = new Set();
  let url;
  const raw = asList(n.marks);
  const firstLink = raw.findIndex((m) => markName(m) === 'link');
  // Last to first, as the plain-text writer reads them: the first mark that replaces the text wins.
  for (let i = raw.length - 1; i >= 0; i--) {
    const m = raw[i];
    switch (markName(m)) {
      case 'bold': case 'strong': f.add('b'); break;
      case 'italic': case 'em': f.add('i'); break;
      case 'underline': f.add('u'); break;
      case 'strike': case 's': case 'strikethrough': f.add('s'); break;
      case 'code': f.add('code'); break;
      case 'link': if (i === firstLink && !linked) url = markAttr(m, 'href'); break;
      case 'wikilink': t = markAttr(m, 'alias') || t; break;
      case 'blockref': t = `^${markAttr(m, 'anchor')}`; break;
      case 'tag': t = `#${markAttr(m, 'name')}`; break;
      case 'valueref': t = markAttr(m, 'fallback'); break;
      default: break;
    }
  }
  let out = f.has('code') ? `<code>${esc(t)}</code>` : prose(t, c);
  if (f.has('s')) out = `<s>${out}</s>`;
  if (f.has('u')) out = `<u>${out}</u>`;
  if (f.has('i')) out = font("''", 'i', out);
  if (f.has('b')) out = font("'''", 'b', out);
  return url === undefined ? out : link(url, out, c);
}

// Runs side by side: a mark's closing quotes then the next one's opening quotes would be read as one
// longer run, so a <nowiki/> parts them.
function glue(parts) {
  const out = [];
  let last = '';
  for (const p of parts) {
    if (p === '') continue;
    if (last.endsWith("'") && p.startsWith("'")) out.push('<nowiki/>');
    out.push(p);
    last = p;
  }
  return out.join('');
}

/** Inline content as wikitext, counting levels as the plain-text writer does, to MAX_VALUE_DEPTH. */
function inline(nodes, c, depth = 0, linked = false) {
  if (depth >= MAX_VALUE_DEPTH) return esc(TOO_DEEP);
  if (typeof nodes === 'string' || typeof nodes === 'number') return prose(str(nodes), c);
  if (Array.isArray(nodes)) return glue(unwrap(nodes).map((n) => inline(n, c, depth + 1, linked)));
  if (!isMap(nodes)) return '';
  const n = nodes;
  const kids = (inLink = linked) => inline(asList(n.children), c, depth + 1, inLink);
  switch (str(n.type)) {
    case 'text': return leaf(n, c, linked);
    case 'strong': case 'bold': return font("'''", 'b', kids());
    case 'em': case 'italic': return font("''", 'i', kids());
    case 'underline': return `<u>${kids()}</u>`;
    case 'strike': case 's': case 'strikethrough': return `<s>${kids()}</s>`;
    case 'code': return `<code>${esc(codeValue(n))}</code>`;
    case 'link': return linked ? kids() : link(str(n.href), kids(true), c);
    case 'wikilink': {
      const words = esc((str(n.alias) || inlineText(n.children) || str(n.target)).trim());
      const page = pageName(str(n.target));
      return linked || page === '' ? words : `[[${page}${words === esc(str(n.target).trim()) ? '' : `|${words}`}]]`;
    }
    case 'blockref': return esc(`^${str(n.anchor)}`);
    case 'tag': return esc(`#${str(n.name)}`);
    case 'chip': return esc([str(n.text), str(n.note)].filter(Boolean).join(' — '));
    case 'valueref': return esc(typeof n.resolved === 'string' && n.resolved !== '' ? n.resolved : str(n.fallback));
    default: {
      // A node of a type no writer knows: every word it holds, read as the plain-text writer reads it.
      const run = unknownRun(n);
      return run ? inline(run, c, depth + 1, linked) : esc(objectText(n));
    }
  }
}

/* ── blocks ── */

const levelOf = (b, fixed) => {
  const n = fixed ?? (typeof b.level === 'string' && /^[0-9]+$/.test(b.level) ? Number(b.level) : b.level);
  return Number.isSafeInteger(n) && n >= 1 && n <= 6 ? n : 2;
};
const FIXED = { h1: 1, h2: 2, h3: 3 };
const isHeading = (b) => isMap(b) && (b.type === 'heading' || Object.hasOwn(FIXED, b.type));

// The run of = at each end of a heading's words in <nowiki>, found by one scan in from each end:
// /=+$/ started again at each = of a run that stops before the words do, so a long one took its square.
function edgeEquals(t) {
  let i = 0;
  while (i < t.length && t[i] === '=') i++;
  if (i === t.length) return i ? nowiki(t) : t;
  let e = t.length;
  while (t[e - 1] === '=') e--;
  return `${i ? nowiki(t.slice(0, i)) : ''}${t.slice(i, e)}${e < t.length ? nowiki(t.slice(e)) : ''}`;
}

// Level n is n = signs each side; an = at either end of the words is shown as written.
function heading(b, c, fixed) {
  const t = edgeEquals(oneLine(inline(body(b), c)));
  const eq = '='.repeat(levelOf(b, fixed));
  return t === '' ? '' : `${eq} ${t} ${eq}`;
}

// One line an item, * or # for each level; a checklist's box ☐ or ☑. An item's other blocks
// continue it as a : line when they are one line, else follow the list on their own.
function list(b, c, ordered = b.ordered === true) {
  const prefix = `${c.prefix}${ordered ? '#' : '*'}`;
  const lines = [];
  for (const it of asList(b.items)) {
    const box = b.task === true ? (isMap(it) && it.checked === true ? '☑ ' : '☐ ') : '';
    lines.push(`${prefix} ${box}${oneLine(inline(itemContent(it), c))}`.trimEnd());
    for (const k of listChildren(it)) {
      const out = block(k, { ...c, depth: c.depth + 1, prefix: LIST_TYPES.includes(k.type) ? prefix : '' });
      if (out === '') continue;
      if (LIST_TYPES.includes(k.type) && /^[*#]/.test(out)) lines.push(out);
      else if (!/\n|^(?:=|\{\||----|<div|<syntaxhighlight|<pre|<blockquote|\{\{)/.test(out)) lines.push(`${prefix}: ${out}`);
      else lines.push(`\n${out}\n`);
    }
  }
  return lines.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

// A div with the tone's class, its label and title in bold, the content, then every block of the
// body; with `calloutTemplate`, that template with type, title and the rest as 1 (a table keeps the div).
function callout(b, c) {
  const tone = str(b.tone).trim().replace(/[^\w-]/g, '') || 'note';
  const label = [toneLabel(b.tone), oneLine(nonblank(b.title))].filter(Boolean).join(': ');
  const inner = join([para(inline(body(b), c)), blocks(isMap(b.slots) ? asList(b.slots.body) : [], c)]);
  if (c.calloutTemplate && !/^[{|!]/m.test(inner)) return `{{${c.calloutTemplate}|type=${tone}|title=${esc(oneLine(nonblank(b.title)))}|1=\n${inner}\n}}`;
  return join([`<div class="pd-callout pd-callout-${tone}">`, join([font("'''", 'b', esc(label)), inner]), '</div>'], '\n');
}

// Languages SyntaxHighlight names (Pygments' lexers); another is written with none.
const LANGS = new Set('bash c clojure cpp csharp css dart diff docker dockerfile elixir erlang go graphql haskell html ini java javascript js json jsx kotlin latex lua make makefile markdown matlab nginx objective-c ocaml perl php powershell protobuf python py r ruby rust scala scss sh shell sql swift tex text toml ts tsx typescript vb xml yaml yml zsh'.split(' '));
// Code's line ends at its end are dropped by one walk back from the end: /\n+$/ started again at each
// line end of a run that stops before the code does, so a long one took its square.
function code(source, lang) {
  let end = source.length;
  while (end > 0 && source.charCodeAt(end - 1) === 10) end--;
  const src = source.slice(0, end);
  if (src.trim() === '') return '';
  // The one thing the tag cannot hold is its own end: such code is a <pre> with < and & as entities.
  if (/<\/syntaxhighlight/i.test(src)) return `<pre>${src.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</pre>`;
  const l = str(lang).trim().toLowerCase();
  return `<syntaxhighlight${LANGS.has(l) ? ` lang="${l}"` : ''}>\n${src}\n</syntaxhighlight>`;
}

function math(tex, display) {
  const t = str(tex).trim();
  if (t === '') return '';
  if (/<\/math/i.test(t)) return `<code>${esc(t)}</code>`;
  return display ? `<math display="block">${t}</math>` : `<math>${t}</math>`;
}

function image(b, c, caption = '') {
  const src = str(b.src).trim();
  const alt = esc(oneLine(str(b.alt)));
  const cap = esc(oneLine(caption));
  const url = safeUrl(src);
  // A web address is a link to it: a wiki shows only its own uploads as pictures.
  if (url !== null && ABSOLUTE.test(url)) return join([`[${urlEsc(url)}${alt ? ` ${alt}` : ''}]`, font("''", 'i', cap)], '<br />');
  const file = pageName(src.split('/').pop() ?? '');
  if (file === '' || ABSOLUTE.test(src)) return join([alt, cap], ' ');
  return `[[File:${file}|thumb${alt ? `|alt=${alt}` : ''}${cap ? `|${cap}` : ''}]]`;
}

// {| class="wikitable": ! head cells, | cells, one a line; a number column (cols type num) and a
// column with align left, center or right gets that text-align.
function table(b, c) {
  const parts = tableParts(b);
  if (parts === null) return fallback(b, c);
  const { head, cells, n } = parts;
  if (n === 0) return '';
  const cols = asList(b.columns).length ? asList(b.columns) : asList(b.cols);
  const align = Array.from({ length: n }, (_, j) => {
    const col = isMap(cols[j]) ? cols[j] : {};
    const a = str(col.align);
    return ['left', 'center', 'right'].includes(a) ? a : col.type === 'num' ? 'right' : '';
  });
  const cell = (mark, x, j) => `${mark}${align[j] ? ` style="text-align:${align[j]}" |` : ''} ${oneLine(inline(cellContent(x ?? ''), c))}`.trimEnd();
  const row = (r, mark) => Array.from({ length: n }, (_, j) => cell(mark, r[j], j)).join('\n');
  const rows = cells.flatMap((r, i) => [...(head.length || i ? ['|-'] : []), row(r, '|')]);
  return ['{| class="wikitable"', ...(head.length ? [row(head, '!')] : []), ...rows, '|}'].join('\n');
}

// The doc's notes go in each [n] marker as a <ref>; here, <references /> and any note no marker used.
function footnote(b, c) {
  const own = asList(b.notes).map((note) => (isMap(note) ? oneLine(str(note.text)) : ''));
  const mine = c.notes.length === own.length && own.every((t, i) => t === c.notes[i]);
  const rest = own.map((t, i) => [i + 1, t]).filter(([i, t]) => t !== '' && !(mine && c.used.has(i)));
  return join([mine && c.used.size ? '<references />' : '', ...rest.map(([i, t]) => `${i}. ${esc(t)}`)], '\n');
}

function quote(b, c, cite = nonblank(fieldOf(b, 'cite'))) {
  const t = oneLine(inline(body(b), c));
  return t === '' && !cite ? '' : `<blockquote>${t}${cite ? `<br />— ${esc(oneLine(cite))}` : ''}</blockquote>`;
}

// Another block: its plain text as paragraphs, each equation in it kept as <math>.
const fallback = (b) => heldText(b, (t) => join(t.split(/\n[ \t]*\n\s*/).map((p) => atStart(esc(p.trim())))), (tex) => math(tex, false));

const HANDLERS = {
  heading: (b, c) => heading(b, c),
  h1: (b, c) => heading(b, c, 1),
  h2: (b, c) => heading(b, c, 2),
  h3: (b, c) => heading(b, c, 3),
  paragraph: (b, c) => para(inline(body(b), c)),
  ingress: (b, c) => para(inline(body(b), c)),
  eyebrow: (b, c) => para(inline(body(b), c)),
  blockquote: (b, c) => quote(b, c),
  quote: (b, c) => quote(b, c),
  pullquote: (b, c) => quote(b, c, ''),
  ...Object.fromEntries(LIST_TYPES.map((t) => [t, (b, c) => list(b, c, b.ordered === true || t === 'ordered-list' || t === 'numbered_list')])),
  callout,
  code: (b) => code(codeSource(b), fieldOf(b, 'lang')),
  'code-tabs': (b) => join(asList(b.tabs).filter(isMap).map((t) => join([nonblank(t.label) && font("'''", 'b', esc(oneLine(str(t.label)))), code(codeSource({ type: 'code', value: itemOf(t, 'code-tabs.tabs[]', 'value') }), t.language || t.lang)]))),
  diff: (b) => join([para(esc([str(b.file).trim(), str(b.lang).trim()].filter(Boolean).join(' · '))), code(str(b.diff), 'diff')]),
  terminal: (b, c) => join([nonblank(b.title) && font("'''", 'b', esc(oneLine(str(b.title)))), blocks(asList(fieldOf(b, 'children')), c), para(esc(str(b.footer)))]),
  equation: (b) => math(b.tex, b.display === true),
  expandable: (b, c) => join([nonblank(b.summary) && font("'''", 'b', esc(oneLine(str(b.summary)))), blocks(asList(fieldOf(b, 'blocks')), c)]),
  // Each tab its label in bold over its blocks, so a heading in a tab stays a heading.
  tabs: (b, c) => join(asList(b.tabs).filter(isMap).map((t) => join([nonblank(t.label) && font("'''", 'b', esc(oneLine(str(t.label)))), blocks(asList(t.blocks), c)]))),
  image: (b, c) => image(b, c),
  figure: (b, c) => (isMap(b.child) && b.child.type === 'image' ? image(b.child, c, str(b.caption)) : join([isMap(b.child) ? blocks([b.child], c) : '', para(font("''", 'i', esc(oneLine(str(b.caption)))))])),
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

/** Blocks one level below the context's, out of any list. */
function blocks(list, c) {
  const inner = { ...c, depth: c.depth + 1, prefix: '' };
  return join(asList(list).map((b) => block(b, inner)));
}

/**
 * The document as MediaWiki wikitext: the title as a bold lead line (`title: false` leaves it to
 * the page's own title; a doc whose first block is a heading saying it has none), then the blocks.
 * `pagePrefix` goes before the page a relative .json link names; `calloutTemplate` names a
 * template to write callouts with in place of the div.
 */
export function toWikitext(doc, { title = true, pagePrefix = '', calloutTemplate = '' } = {}) {
  const all = Array.isArray(doc) ? doc : isMap(doc) && Array.isArray(doc.blocks) ? doc.blocks : [];
  const named = isMap(doc) && !Array.isArray(doc) ? oneLine(nonblank(doc.title)) : '';
  const first = all.find(isMap);
  const said = isHeading(first) && oneLine(inlineText(body(first))) === named;
  const notesBlock = all.find((b) => isMap(b) && b.type === 'footnote');
  const notes = notesBlock ? asList(notesBlock.notes).map((note) => (isMap(note) ? oneLine(str(note.text)) : '')) : [];
  const c = { depth: 0, prefix: '', notes, used: new Set(), pagePrefix: str(pagePrefix), calloutTemplate: pageName(str(calloutTemplate)) };
  const lead = title && named && !said ? font("'''", 'b', esc(named)) : '';
  const out = join([lead, ...all.map((b) => block(b, c))]);
  return out === '' ? '' : `${out}\n`;
}
