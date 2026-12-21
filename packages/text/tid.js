// SPDX-License-Identifier: Apache-2.0
// toTid: a PortableDoc document as a TiddlyWiki .tid tiddler, to drag into a wiki. The header (title,
// tags, created and modified as 17-digit UTC stamps, type), a blank line, then the body in TiddlyWiki
// wikitext: ! to !!!!!! headings, '' // __ ~~ ^^ ,, and `code` marks, [[words|target]] links (another
// doc by its name, an address as is), [img[alt|src]] images, * and # lists nested by repeat, ; term
// and : definition for a list of bold terms, | tables with |h head and |c caption rows, ``` fences,
// <<< quotes, a callout as an @@.tc-<tone> block, --- dividers and the notes as a # list at the end.
// Each field is read as the plain-text writer reads it, as toCreole does. Doc text goes through one
// escape, esc: a character TiddlyWiki reads as markup becomes its numeric entity, which shows as the
// character, and a WikiWord gets a ~ so it is no link. Nothing is fetched or read.

import { MAX_VALUE_DEPTH } from '@portable-doc/validate';
import { codeValue, inlineText, leafValue, objectText, unknownRun } from './inline.js';
import { LIST_TYPES, body, codeSource } from './blocks-prose.js';
import { calloutLabel } from './callout-tone.js';
import { fieldOf, itemOf } from './read-aliases.js';
import { MAX_DEPTH, TOO_DEEP, asList, isMap, nonblank, safeImageUrl, safeUrl, str } from './util.js';
import { cellContent, heldText, itemContent, listChildren, tableParts } from './confluence.js';

// In one pass: what always opens markup (& < > { } [ ] | ` ~ \), a run of two or more of one mark
// character (' / _ ^ , - @ $ "), a ' / _ or ^ at either end of a run of text (where it could join a
// mark this writer puts beside it), and a WikiWord, which TiddlyWiki would link.
const MARKUP = /[&<>{}[\]|`~\\]|([-'/_^,@$"])\1+|^['/_^]|['/_^]$|(?<![\p{L}\p{N}])\p{Lu}+\p{Ll}+\p{Lu}\p{L}*/gu;
const entity = (s) => s.replace(/./gsu, (ch) => `&#${ch.codePointAt(0)};`);
const escRun = (s) => s.replace(MARKUP, (m) => (/^\p{L}/u.test(m) ? `~${m}` : entity(m)));
// A web address in text stays as written, so the wiki links it; it ends where TiddlyWiki's would.
const URL_RUN = /https?:\/\/[^\s<>"'[\]{}|`~\\^]+/g;
/** Text as TiddlyWiki shows it as written: the one escape every word of the doc goes through. */
const esc = (s) => {
  const t = str(s);
  let out = '';
  let at = 0;
  for (const m of t.matchAll(URL_RUN)) {
    out += escRun(t.slice(at, m.index)) + m[0];
    at = m.index + m[0].length;
  }
  return out + escRun(t.slice(at));
};
// A line that would open a heading, a list or a definition shows its first character as written.
const atStart = (l) => l.replace(/^[!*#;:]/, entity);
const oneLine = (s) => s.replace(/\s+/g, ' ').trim();
// What a link or inline code writes, with a space beside it for each edge of its words that is
// space, as effect keeps a mark's edge spaces outside it: a, a link to " b" and c reads a b c, not abc.
function edged(raw, out) {
  if (out === '' || raw.trim() === '') return out;
  return `${raw.trimStart().length < raw.length ? ' ' : ''}${out}${raw.trimEnd().length < raw.length ? ' ' : ''}`;
}
const join = (parts, sep = '\n\n') => parts.filter((p) => p !== '').join(sep);
// Inline content as one paragraph: each line guarded, a blank one dropped, <br> breaking them.
const para = (s) => s.split('\n').map((l) => atStart(l.trim())).filter(Boolean).join('<br>\n');
const lines = (s) => join(s.split(/\n[ \t]*\n\s*/).map(para));
// A ,, or ^^ mark ends at the first pair of its character, so a lone , or ^ at its words' edge
// (subscript ",") is written as an entity: ,,&#44;,, and not ,,,,, which reads as empty.
const PAIR_EDGE = { ',,': /^,(?!,)|(?<!,),$/g, '^^': /^\^(?!\^)|(?<!\^)\^$/g };
function effect(m, s) {
  let core = s.trim();
  if (core === '') return s;
  const lead = s.length - s.trimStart().length;
  const tail = s.slice(lead + core.length);
  if (Object.hasOwn(PAIR_EDGE, m)) core = core.replace(PAIR_EDGE[m], entity);
  return `${s.slice(0, lead)}${m}${core}${m}${tail}`;
}
// Runs written side by side, where a , or ^ ending one and another starting the next would read as a
// ,, or ^^ mark: the next run's lone one is escaped, or, when the next run opens a mark, this one's.
// Each run is copied at most once, so many runs stay linear.
function glue(parts) {
  const out = parts.filter((p) => p !== '');
  for (let i = 1; i < out.length; i++) {
    const a = out[i - 1];
    const b = out[i];
    const c = b[0];
    if ((c !== ',' && c !== '^') || !a.endsWith(c)) continue;
    if (b[1] !== c) out[i] = entity(c) + b.slice(1);
    else if (a.at(-2) !== c) out[i - 1] = a.slice(0, -1) + entity(c);
  }
  return out.join('');
}
const bold = (s) => (nonblank(s) ? effect("''", esc(oneLine(str(s)))) : '');

/* ── inline ── */

const urlEsc = (u) => u.replace(/[\s|[\]{}"<>`~\\]/g, (ch) => encodeURIComponent(ch));
// Another doc beside this one, a relative .json: its name, the .json and any #part dropped.
const DOC = /^(?:\.\/)?([^?#:]*\.json)(?:#.*)?$/i;
// [[words|target]]: another doc by its name, an address as is. Words a [[ ]] cannot hold (a | or a
// bracket) go in a <$link> or <a>, escaped; a section of this doc or a refused address is its words.
const link = (href, label) => edged(str(label), linkCore(href, label));
function linkCore(href, label) {
  const words = oneLine(str(label));
  const doc = DOC.exec(str(href).trim());
  const url = doc ? null : safeUrl(href);
  const to = doc ? doc[1].split('/').pop().replace(/\.json$/i, '').replace(/[[\]{}|"<>]/g, '').trim() : url === null || url.startsWith('#') ? '' : urlEsc(url);
  if (to === '') return esc(words);
  if (words === '' || words === to) return `[[${to}]]`;
  if (!/[|[\]]/.test(words)) return `[[${words}|${to}]]`;
  return doc ? `<$link to="${to}">${esc(words)}</$link>` : `<a href="${to}">${esc(words)}</a>`;
}

const markName = (m) => (typeof m === 'string' ? m : isMap(m) ? str(m.type) : '');
const markAttr = (m, k) => (isMap(m) ? str((isMap(m.attrs) ? m.attrs[k] : undefined) ?? m[k]) : '');
const unwrap = (nodes) => nodes.flatMap((n) => (isMap(n) && Array.isArray(n.content) && n.content.length ? n.content : [n]));
const MARKS = { strong: "''", em: '//', u: '__', s: '~~', sup: '^^', sub: ',,' };
const MARK_OF = { bold: 'strong', strong: 'strong', italic: 'em', em: 'em', underline: 'u', strike: 's', s: 's', strikethrough: 's', sup: 'sup', superscript: 'sup', sub: 'sub', subscript: 'sub' };
// Inline code on one line in ` `, or `` `` when it holds a backtick; code holding both is escaped text.
function mono(v) {
  const s = oneLine(str(v));
  if (s === '') return v === '' ? '' : ' ';
  return edged(str(v), !s.includes('`') ? `\`${s}\`` : !s.includes('``') ? `\`\` ${s} \`\`` : esc(s));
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
    const name = markName(m);
    if (Object.hasOwn(MARK_OF, name)) wraps.push(MARK_OF[name]);
    else if (name === 'code') code = true;
    else if (name === 'link') { if (i === firstLink && !linked) url = markAttr(m, 'href'); }
    else if (name === 'wikilink') text = markAttr(m, 'alias') || text;
    else if (name === 'blockref') text = `^${markAttr(m, 'anchor')}`;
    else if (name === 'tag') text = `#${markAttr(m, 'name')}`;
    else if (name === 'valueref') text = markAttr(m, 'fallback');
  }
  // A link's words are its own in [[ ]]: the marks go round the whole link.
  let out = url !== undefined ? link(url, text) : code ? mono(text) : esc(text);
  for (const w of wraps) out = effect(MARKS[w], out);
  return out;
}

/** Inline content as wikitext, counting levels as the plain-text writer does, to MAX_VALUE_DEPTH. */
function inline(nodes, depth = 0, linked = false) {
  if (depth >= MAX_VALUE_DEPTH) return esc(TOO_DEEP);
  if (typeof nodes === 'string' || typeof nodes === 'number') return esc(str(nodes));
  if (Array.isArray(nodes)) return glue(unwrap(nodes).map((n) => inline(n, depth + 1, linked)));
  if (!isMap(nodes)) return '';
  const n = nodes;
  const kids = () => inline(asList(n.children), depth + 1, linked);
  const type = str(n.type);
  if (Object.hasOwn(MARK_OF, type)) return effect(MARKS[MARK_OF[type]], kids());
  switch (type) {
    case 'text': return leaf(n, linked);
    case 'code': return mono(codeValue(n));
    case 'link': return linked ? kids() : link(str(n.href), inlineText(asList(n.children)));
    case 'hardBreak': case 'break': return '\n';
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

const LEVELS = { h1: 1, h2: 2, h3: 3 };
function levelOf(b) {
  const n = LEVELS[b.type] ?? (typeof b.level === 'string' && /^[0-9]+$/.test(b.level) ? Number(b.level) : b.level);
  return Number.isSafeInteger(n) && n >= 1 && n <= 6 ? n : 2;
}
function heading(b) {
  const t = oneLine(inline(body(b)));
  return t === '' ? '' : `${'!'.repeat(levelOf(b))} ${t}`;
}

// A list whose every item is a bold term over paragraphs, as importers write a definition list.
const isBoldRun = (n) => isMap(n) && (MARK_OF[str(n.type)] === 'strong' || (n.type === 'text' && asList(n.marks).some((m) => MARK_OF[markName(m)] === 'strong')));
const isTerm = (it) => isMap(it) && asList(itemContent(it)).length === 1 && isBoldRun(asList(itemContent(it))[0]) && asList(it.children).length > 0 && asList(it.children).every((k) => isMap(k) && k.type === 'paragraph');
const definitions = (b) => asList(b.items).map((it) => [`; ${atStart(oneLine(esc(inlineText(itemContent(it)))))}`, ...asList(it.children).map((k) => `: ${oneLine(inline(body(k)))}`)].join('\n')).join('\n');

// What cannot sit on a list item's line: more than one line, or a line that opens a block.
const BLOCKISH = /\n|^(?:!|```|\||---|<<<|@@|[*#;:]+ )/;
// One line an item, * or # for each level; a checklist's box ☐ or ☒. An item's other blocks
// continue its line after a <br> when they are one line, else follow the list on their own.
function list(b, c, ordered = b.ordered === true) {
  const items = asList(b.items);
  if (!ordered && b.task !== true && items.length && c.prefix === '' && items.every(isTerm)) return definitions(b);
  const prefix = `${c.prefix}${ordered ? '#' : '*'}`;
  const out = [];
  for (const it of items) {
    const box = b.task === true ? (isMap(it) && it.checked === true ? '☒ ' : '☐ ') : '';
    let line = `${prefix} ${box}${oneLine(inline(itemContent(it)))}`.trimEnd();
    for (const k of listChildren(it)) {
      const nested = LIST_TYPES.includes(k.type);
      const s = block(k, { ...c, depth: c.depth + 1, prefix: nested ? prefix : '' });
      if (s === '') continue;
      if (nested && /^[*#]/.test(s)) {
        if (line !== '') out.push(line);
        line = s;
      } else if (!BLOCKISH.test(s)) line += `<br>${s}`;
      else {
        if (line !== '') out.push(line);
        out.push(`\n${s}\n`);
        line = '';
      }
    }
    if (line !== '') out.push(line);
  }
  return out.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

// An @@ block with the tone as its class: the tone's label (and title) in bold, the content, then the body.
function callout(b, c) {
  const tone = str(b.tone).toLowerCase().replace(/[^a-z0-9-]/g, '') || 'note';
  return `@@.tc-${tone}\n${join([bold(calloutLabel(b)), para(inline(body(b))), blocks(isMap(b.slots) ? asList(b.slots.body) : [], c)])}\n@@`;
}

/** s without its trailing line ends, walked back from the end: /\n+$/ retries at every \n of a long run. */
function dropTrailingNewlines(s) {
  let end = s.length;
  while (end > 0 && s.charCodeAt(end - 1) === 10) end--;
  return s.slice(0, end);
}

// The source as written in a ``` fence with its language; a line of only ``` would end it early, so it
// gets a space before it.
function code(source, lang = '') {
  const src = dropTrailingNewlines(str(source));
  if (src.trim() === '') return '';
  const l = str(lang).trim();
  return `\`\`\`${/^[\w+#.-]{1,40}$/.test(l) ? l : ''}\n${src.replace(/^```$/gm, ' ```')}\n\`\`\``;
}

// TiddlyWiki has no math: a displayed equation is its TeX as a code block, an inline one in ` `.
const inlineMath = (tex) => mono(tex);
function equation(b) {
  const tex = str(b.tex).trim();
  if (tex === '') return '';
  return b.display === true ? code(tex) : inlineMath(tex);
}

// <<< the words <<< and the source on the closing line.
function quote(b, cite = nonblank(fieldOf(b, 'cite'))) {
  const t = para(inline(body(b)));
  if (t === '' && !cite) return '';
  return `<<<\n${t}\n<<<${cite ? ` ${esc(oneLine(cite))}` : ''}`;
}

// [img[alt|src]]; with a caption, the caption in italics under it. An unsafe address is its words only.
function image(b, caption = '') {
  const src = str(b.src).trim();
  const url = src === '' ? null : safeImageUrl(src);
  const alt = oneLine(str(b.alt));
  const cap = oneLine(str(caption));
  if (url === null) return lines(esc([alt, cap].filter(Boolean).join('\n\n')));
  return join([`[img[${alt && `${oneLine(alt.replace(/[|[\]]/g, ' '))}|`}${urlEsc(url)}]]`, cap && effect('//', esc(cap))]);
}

function figure(b, c) {
  if (isMap(b.child) && b.child.type === 'image') return image(b.child, str(b.caption));
  if (isMap(b.child) && b.child.type === 'table' && tableParts(b.child) !== null) return table(b.child, str(b.caption));
  const caption = esc(oneLine(str(b.caption)));
  return join([isMap(b.child) ? blocks([b.child], c) : '', caption && effect('//', caption)]);
}

// |caption|c, then |head|head|h, then |cell|cell|, one row a line; an empty cell holds a space, and a
// cell's own opening ! (a head cell's mark) is escaped, and so is an opening ^ or , where TiddlyWiki
// reads it as top or bottom alignment and drops it: not followed by its twin, or followed by two.
// A ^^ superscript or ,, subscript the cell opens with is left as written.
const ALIGN = /^!|^([\^,])(?!\1(?!\1))/;
const cell = (x) => oneLine(inline(cellContent(x))).replace(ALIGN, entity) || ' ';
function table(b, caption = '') {
  const parts = tableParts(b);
  if (parts === null) return fallback(b);
  const { head, cells, n } = parts;
  if (n === 0) return '';
  const row = (r) => `|${Array.from({ length: n }, (_, j) => cell(r[j] ?? '')).join('|')}|`;
  const cap = esc(oneLine(caption));
  return [...(cap ? [`|${cap}|c`] : []), ...(head.length ? [`${row(head)}h`] : []), ...cells.map(row)].join('\n');
}

const noteList = (notes) => (notes.some(Boolean) ? notes.map((t) => `# ${t ? esc(t) : '—'}`).join('\n') : '');
const notesOf = (b) => asList(b.notes).map((note) => (isMap(note) ? oneLine(str(note.text)) : ''));
const footnote = (b, c) => (b === c.notesBlock ? '' : noteList(notesOf(b)));

// Another block: its plain text as paragraphs, each equation in it kept as its TeX in ` `.
const fallback = (b) => heldText(b, (t) => lines(esc(t)), inlineMath);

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
  code: (b) => code(codeSource(b), fieldOf(b, 'lang')),
  'code-tabs': (b) => join(asList(b.tabs).filter(isMap).map((t) => join([bold(t.label), code(str(itemOf(t, 'code-tabs.tabs[]', 'value')), t.language || t.lang)]))),
  diff: (b) => join([lines(esc([str(b.file).trim(), str(b.lang).trim()].filter(Boolean).join(' · '))), code(str(b.diff), 'diff')]),
  terminal: (b, c) => join([bold(b.title), blocks(asList(fieldOf(b, 'children')), c), lines(esc(str(b.footer)))]),
  equation,
  expandable: (b, c) => join([bold(b.summary), blocks(asList(fieldOf(b, 'blocks')), c)]),
  tabs: (b, c) => join(asList(b.tabs).filter(isMap).map((t) => join([bold(t.label), blocks(asList(t.blocks), c)]))),
  image: (b) => image(b),
  figure,
  table: (b) => table(b),
  footnote,
  divider: () => '---',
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

const blocks = (list, c) => join(asList(list).map((b) => block(b, { ...c, depth: c.depth + 1, prefix: '' })));

/* ── header ── */

const field = (v) => oneLine(str(v).replace(/[\x00-\x1f\x7f]/g, ' '));
/** A date (2026-12-05, or with a time and zone; no zone is UTC) as TiddlyWiki's YYYYMMDDhhmmssSSS, or ''. */
function stamp(v) {
  const m = /^(\d{4}-\d{2}-\d{2})(?:[T ](\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?)(Z|[+-]\d{2}:\d{2})?)?$/.exec(typeof v === 'string' ? v.trim() : '');
  const t = m ? Date.parse(`${m[1]}T${m[2] ?? '00:00'}${m[3] ?? 'Z'}`) : NaN;
  return Number.isFinite(t) ? new Date(t).toISOString().slice(0, 23).replace(/\D/g, '') : '';
}
function header(doc) {
  const meta = isMap(doc) && isMap(doc.meta) ? doc.meta : {};
  const tags = asList(meta.tags).map((t) => field(t).replace(/\[\[|\]\]/g, '')).filter(Boolean).map((t) => (/\s/.test(t) ? `[[${t}]]` : t));
  const fields = [['title', isMap(doc) ? field(doc.title) : ''], ['tags', tags.join(' ')], ['created', stamp(meta.date)], ['modified', stamp(meta.updated)], ['type', 'text/vnd.tiddlywiki']];
  return fields.filter(([, v]) => v !== '').map(([k, v]) => `${k}: ${v}\n`).join('');
}

/**
 * The document as a .tid tiddler: the header, a blank line, then the blocks in wikitext and the doc's
 * footnotes as a numbered list. `body: true` leaves the header out, as Zim's body does: the text
 * alone, for a writer that reads only the doc's words.
 */
export function toTid(doc, { body: bare = false } = {}) {
  const all = Array.isArray(doc) ? doc : isMap(doc) && Array.isArray(doc.blocks) ? doc.blocks : [];
  const notesBlock = all.find((b) => isMap(b) && b.type === 'footnote');
  const c = { depth: 0, prefix: '', notesBlock };
  const out = join([...all.map((b) => block(b, c)), notesBlock ? noteList(notesOf(notesBlock)) : '']);
  const text = out === '' ? '' : `${out}\n`;
  return bare ? text : `${header(Array.isArray(doc) ? {} : doc)}\n${text}`;
}
