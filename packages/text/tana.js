// SPDX-License-Identifier: Apache-2.0
// toTana: a PortableDoc document as Tana Paste, the text Tana's importer turns into a node tree when
// it is pasted. %%tana%%, then the title as the root node with meta.tags as #tags, then every block a
// node under it, two spaces an indent: a heading holds the blocks under it (a lower heading nests in a
// higher one), a list item its nested items, a task item opens with [ ] or [x], a list of bold terms is
// term:: definition fields, a table row is a node with header:: value fields, a code block a ``` fence
// in its node, a callout or quote opens with its tone in bold, an image is ![alt](src). Marks are
// **bold**, __italic__, ~~strike~~, ^^highlight^^ and `code`; links [words](url), another doc [[Title]].
// Each block is read as the plain-text writer reads it, as toTid does. Doc text goes through one
// escape, esc: a backslash before each character Tana Paste reads as markup. Nothing is fetched or read.

import { MAX_VALUE_DEPTH } from '@portable-doc/validate';
import { codeValue, inlineText, leafValue, objectText, unknownRun } from './inline.js';
import { LIST_TYPES, body, codeSource } from './blocks-prose.js';
import { calloutLabel } from './callout-tone.js';
import { fieldOf, itemOf } from './read-aliases.js';
import { MAX_DEPTH, TOO_DEEP, asList, isMap, nonblank, safeImageUrl, safeUrl, str } from './util.js';
import { cellContent, heldText, itemContent, listChildren, tableParts } from './confluence.js';

// What Tana Paste reads as markup: a field's ::, a %% directive, the marks, brackets, a # tag, a
// backslash, and a - or ! opening a node (a bullet, a heading).
const MARKUP = /\\|::|%%|[*_~^`[\]#]|^[-!]/g;
const escRun = (s) => s.replace(MARKUP, (m) => (m.length === 2 ? `${m[0]}\\${m[1]}` : `\\${m}`));
// A web address in text stays as written, so Tana links it; it ends before a mark or a bracket.
const URL_RUN = /https?:\/\/[^\s<>"'[\]{}|`~\\^*]+/g;
/** Text as Tana shows it as written: the one escape every word of the doc goes through. */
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
const oneLine = (s) => s.replace(/\s+/g, ' ').trim();
// Marks hug the words, the spaces around them stay outside: ms innermost first, all in one pass. Each
// mark wrapped by itself trimmed the whole text again, so a run with many marks took marks x text.
function effects(ms, s) {
  if (ms.length === 0) return s;
  const core = s.trim();
  if (core === '') return s;
  const lead = s.length - s.trimStart().length;
  return `${s.slice(0, lead)}${[...ms].reverse().join('')}${core}${ms.join('')}${s.slice(lead + core.length)}`;
}
const effect = (m, s) => effects([m], s);
const bold = (s) => (nonblank(s) ? effect('**', esc(oneLine(str(s)))) : '');
// A node: one line of text (a code node's fence runs on), its children under it. One with no text
// gives its children its place, so nothing writes an empty bullet but an empty list item or cell.
const node = (text, kids = []) => ({ text, kids });
const nodes = (text, kids = []) => (text === '' ? kids : [node(text, kids)]);

/* ── inline ── */

const urlEsc = (u) => u.replace(/[\s()[\]<>"`\\]/g, (ch) => encodeURIComponent(ch));
// Another doc beside this one, a relative .json: its name, the .json and any #part dropped.
const DOC = /^(?:\.\/)?([^?#:]*\.json)(?:#.*)?$/i;
const refName = (s) => oneLine(s.replace(/[[\]]/g, ' ').replace(/::+/g, ':').replace(/%%+/g, '%'));
// [words](url) for an address, [[Title]] for another doc (its words, else its file's name); a section
// of this doc or a refused address is its words.
function link(href, label) {
  const words = oneLine(str(label));
  const doc = DOC.exec(str(href).trim());
  if (doc) return `[[${refName(words) || refName(doc[1].split('/').pop().replace(/\.json$/i, ''))}]]`;
  const url = safeUrl(href);
  if (url === null || url.startsWith('#')) return esc(words);
  return words === '' ? urlEsc(url) : `[${esc(words)}](${urlEsc(url)})`;
}

const markName = (m) => (typeof m === 'string' ? m : isMap(m) ? str(m.type) : '');
const markAttr = (m, k) => (isMap(m) ? str((isMap(m.attrs) ? m.attrs[k] : undefined) ?? m[k]) : '');
const unwrap = (nodes) => nodes.flatMap((n) => (isMap(n) && Array.isArray(n.content) && n.content.length ? n.content : [n]));
// Tana has no underline, superscript or subscript: their words are plain text.
const MARKS = { strong: '**', em: '__', s: '~~', mark: '^^' };
const MARK_OF = { bold: 'strong', strong: 'strong', italic: 'em', em: 'em', strike: 's', s: 's', strikethrough: 's', mark: 'mark', highlight: 'mark' };
const PLAIN = new Set(['underline', 'u', 'sup', 'superscript', 'sub', 'subscript']);
// Inline code on one line in ` `; code holding a backtick is escaped text.
function mono(v) {
  const s = oneLine(str(v));
  if (s === '') return v === '' ? '' : ' ';
  return s.includes('`') ? esc(s) : `\`${s}\``;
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
  const out = url !== undefined ? link(url, text) : code ? mono(text) : esc(text);
  return effects(wraps.map((w) => MARKS[w]), out);
}

/** Inline content as Tana Paste, counting levels as the plain-text writer does, to MAX_VALUE_DEPTH. */
function inline(nodes, depth = 0, linked = false) {
  if (depth >= MAX_VALUE_DEPTH) return esc(TOO_DEEP);
  if (typeof nodes === 'string' || typeof nodes === 'number') return esc(str(nodes));
  if (Array.isArray(nodes)) return unwrap(nodes).map((n) => inline(n, depth + 1, linked)).join('');
  if (!isMap(nodes)) return '';
  const n = nodes;
  const kids = () => inline(asList(n.children), depth + 1, linked);
  const type = str(n.type);
  if (Object.hasOwn(MARK_OF, type)) return effect(MARKS[MARK_OF[type]], kids());
  if (PLAIN.has(type)) return kids();
  switch (type) {
    case 'text': return leaf(n, linked);
    case 'code': return mono(codeValue(n));
    case 'link': return linked ? kids() : link(str(n.href), inlineText(asList(n.children)));
    case 'hardBreak': case 'break': return ' ';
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
const line = (content) => oneLine(inline(content));

/* ── blocks: each gives a list of nodes ── */

const HEADINGS = { heading: 2, h1: 1, h2: 2, h3: 3 };
function levelOf(b) {
  const n = b.type === 'heading' ? (typeof b.level === 'string' && /^[0-9]+$/.test(b.level) ? Number(b.level) : b.level) : HEADINGS[b.type];
  return Number.isSafeInteger(n) && n >= 1 && n <= 6 ? n : 2;
}

// A list whose every item is a bold term over paragraphs, as importers write a definition list.
const isBoldRun = (n) => isMap(n) && (MARK_OF[str(n.type)] === 'strong' || (n.type === 'text' && asList(n.marks).some((m) => MARK_OF[markName(m)] === 'strong')));
const isTerm = (it) => isMap(it) && asList(itemContent(it)).length === 1 && isBoldRun(asList(itemContent(it))[0]) && asList(it.children).length > 0 && asList(it.children).every((k) => isMap(k) && k.type === 'paragraph');
// term:: definition, a field; a term of more than one definition holds them as its values.
function definitions(b) {
  return asList(b.items).map((it) => {
    const term = oneLine(esc(inlineText(itemContent(it)))).replace(/:$/, '\\:');
    const defs = asList(it.children).map((k) => line(body(k))).filter(Boolean);
    return defs.length === 1 ? node(`${term}:: ${defs[0]}`) : node(`${term}::`, defs.map((d) => node(d)));
  });
}

// One node an item, a task item's box first; its nested lists and other blocks are its children.
function list(b, c, ordered = b.ordered === true) {
  const items = asList(b.items);
  if (!ordered && b.task !== true && items.length && items.every(isTerm)) return definitions(b);
  return items.map((it) => {
    const box = b.task === true ? (isMap(it) && it.checked === true ? '[x] ' : '[ ] ') : '';
    return node(`${box}${line(itemContent(it))}`.trimEnd(), listChildren(it).flatMap((k) => block(k, { ...c, depth: c.depth + 1 })));
  });
}

// The tone's label (and title) in bold, then the content; the body its children.
const callout = (b, c) => nodes([bold(calloutLabel(b)), line(body(b))].filter(Boolean).join(' '), blocks(isMap(b.slots) ? asList(b.slots.body) : [], c));

// The source in a ``` fence with its language; a line of only ``` would end it early, so it gets a space before it.
function code(source, lang = '') {
  // The line ends at the end cut by a walk back from it: /\n+$/ tried a long run of them again from each one.
  const raw = str(source);
  let end = raw.length;
  while (end > 0 && raw.charCodeAt(end - 1) === 10) end--;
  const src = raw.slice(0, end);
  if (src.trim() === '') return [];
  const l = str(lang).trim();
  return [node(`\`\`\`${/^[\w+#.-]{1,40}$/.test(l) ? l : ''}\n${src.replace(/^`{3,}[ \t]*$/gm, (m) => ` ${m}`)}\n\`\`\``)];
}

const equation = (b) => (str(b.tex).trim() === '' ? [] : b.display === true ? code(str(b.tex).trim(), 'latex') : nodes(mono(str(b.tex).trim())));

// **Quote** and the words; the source a child.
function quote(b, cite = nonblank(fieldOf(b, 'cite'))) {
  const t = line(body(b));
  if (t === '' && !cite) return [];
  return [node(`**Quote** ${t}`.trimEnd(), cite ? [node(`— ${esc(oneLine(cite))}`)] : [])];
}

// ![alt](src), the caption its child. An unsafe address is its words only.
function image(b, caption = '') {
  const src = str(b.src).trim();
  const url = src === '' ? null : safeImageUrl(src);
  const alt = oneLine(str(b.alt));
  const cap = esc(oneLine(str(caption)));
  if (url === null) return nodes(esc(alt), nodes(cap));
  return [node(`![${esc(alt)}](${urlEsc(url)})`, nodes(cap))];
}

function figure(b, c) {
  if (isMap(b.child) && b.child.type === 'image') return image(b.child, str(b.caption));
  if (isMap(b.child) && b.child.type === 'table' && tableParts(b.child) !== null) return table(b.child, str(b.caption));
  return [...(isMap(b.child) ? blocks([b.child], c) : []), ...nodes(esc(oneLine(str(b.caption))))];
}

// A row a node, named by its first cell, the others header:: value fields (Column n where there is no
// header); the rows under the caption and the first header, when there are.
function table(b, caption = '') {
  const parts = tableParts(b);
  if (parts === null) return fallback(b);
  const { head, cells, n } = parts;
  if (n === 0) return [];
  // Each text or object cell read once: keyed columns may share a key, so one row value fills many
  // cells. A number or other value is short, and read each time.
  const read = new Map();
  const cell = (x) => {
    const v = x ?? '';
    if (typeof v !== 'string' && typeof v !== 'object') return line(cellContent(v));
    let s = read.get(v);
    if (s === undefined) read.set(v, (s = line(cellContent(v))));
    return s;
  };
  const names = Array.from({ length: n }, (_, j) => cell(head[j]).replace(/:$/, '\\:') || `Column ${j + 1}`);
  const rows = cells.map((r) => node(cell(r[0]), names.slice(1).map((name, j) => node(`${name}:: ${cell(r[j + 1])}`.trimEnd()))));
  return nodes([esc(oneLine(caption)), head.length ? cell(head[0]) : ''].filter(Boolean).join(' — '), rows);
}

const notesOf = (b) => asList(b.notes).map((note) => (isMap(note) ? oneLine(str(note.text)) : ''));
const noteNodes = (notes) => (notes.some(Boolean) ? notes.map((t, i) => node(`${i + 1}. ${t ? esc(t) : '—'}`)) : []);
const footnote = (b, c) => (b === c.notesBlock ? [] : noteNodes(notesOf(b)));

// Another block: its plain text, a node a line, each equation in it kept as its TeX in ` `.
const fallback = (b) => heldText(b, (t) => t.split('\n').map((l) => esc(l.trim())).join('\n'), mono).split('\n').filter(Boolean).map((l) => node(l));

const titled = (title, kids) => nodes(bold(title), kids);
const HANDLERS = {
  ...Object.fromEntries(Object.keys(HEADINGS).map((t) => [t, (b) => nodes(line(body(b)))])),
  paragraph: (b) => nodes(line(body(b))),
  ingress: (b) => nodes(line(body(b))),
  eyebrow: (b) => nodes(line(body(b))),
  blockquote: (b) => quote(b),
  quote: (b) => quote(b),
  pullquote: (b) => quote(b, ''),
  ...Object.fromEntries(LIST_TYPES.map((t) => [t, (b, c) => list(b, c, b.ordered === true || t === 'ordered-list' || t === 'numbered_list')])),
  callout,
  code: (b) => code(codeSource(b), fieldOf(b, 'lang')),
  'code-tabs': (b) => asList(b.tabs).filter(isMap).flatMap((t) => titled(t.label, code(str(itemOf(t, 'code-tabs.tabs[]', 'value')), t.language || t.lang))),
  diff: (b) => [...nodes(esc([str(b.file).trim(), str(b.lang).trim()].filter(Boolean).join(' · '))), ...code(str(b.diff), 'diff')],
  terminal: (b, c) => titled(b.title, [...blocks(asList(fieldOf(b, 'children')), c), ...nodes(esc(oneLine(str(b.footer))))]),
  equation,
  expandable: (b, c) => titled(b.summary, blocks(asList(fieldOf(b, 'blocks')), c)),
  tabs: (b, c) => asList(b.tabs).filter(isMap).flatMap((t) => titled(t.label, blocks(asList(t.blocks), c))),
  image: (b) => image(b),
  figure,
  table: (b) => table(b),
  footnote,
  divider: () => [],
};

function block(b, c) {
  if (!isMap(b)) return [];
  if (c.depth >= MAX_DEPTH) return [node(esc(TOO_DEEP))];
  const type = str(b.type);
  try {
    return (Object.hasOwn(HANDLERS, type) ? HANDLERS[type] : fallback)(b, c);
  } catch {
    return [];
  }
}

// A run of blocks: each heading holds what follows it, up to the next heading of its level or higher.
function run(list, c) {
  const top = [];
  const open = [];
  for (const b of asList(list)) {
    const made = block(b, c);
    const level = isMap(b) && Object.hasOwn(HEADINGS, b.type) && made.length === 1 ? levelOf(b) : 0;
    while (level && open.length && open.at(-1).level >= level) open.pop();
    const into = open.length ? open.at(-1).node.kids : top;
    for (const n of made) into.push(n);
    if (level) open.push({ level, node: made[0] });
  }
  return top;
}
const blocks = (list, c) => run(list, { ...c, depth: c.depth + 1 });

/** The nodes as Tana Paste lines: "- " and the text, two spaces more for each level, a fence's lines under its first. */
function lines(list, indent = '', out = []) {
  for (const n of list) {
    const [first, ...rest] = n.text.split('\n');
    out.push(`${indent}- ${first}`.trimEnd());
    for (const l of rest) out.push(l === '' ? '' : `${indent}  ${l}`);
    lines(n.kids, `${indent}  `, out);
  }
  return out;
}

// A tag as Tana writes it: #word, or #[[two words]]; brackets, # and %% are dropped from its name.
function tag(t) {
  const name = refName(str(t).replace(/#/g, ' '));
  return name === '' ? '' : /^[\p{L}\p{N}_-]+$/u.test(name) ? `#${name}` : `#[[${name}]]`;
}

/**
 * The document as Tana Paste: %%tana%%, then the title and meta.tags as the root node with every block
 * under it, and the doc's footnotes as numbered nodes at the end. `body: true` writes the blocks alone,
 * with no %%tana%% line and no root node, for a writer that reads only the doc's words.
 */
export function toTana(doc, { body: bare = false } = {}) {
  const all = Array.isArray(doc) ? doc : isMap(doc) && Array.isArray(doc.blocks) ? doc.blocks : [];
  const notesBlock = all.find((b) => isMap(b) && b.type === 'footnote');
  const tree = [...run(all, { depth: 0, notesBlock }), ...(notesBlock ? noteNodes(notesOf(notesBlock)) : [])];
  const text = (list) => (list.length ? `${lines(list).join('\n')}\n` : '');
  if (bare) return text(tree);
  const meta = isMap(doc) && isMap(doc.meta) ? doc.meta : {};
  const root = [isMap(doc) ? esc(oneLine(str(doc.title))) : '', ...asList(meta.tags).map(tag)].filter(Boolean).join(' ');
  return `%%tana%%\n${text(nodes(root, tree))}`;
}
