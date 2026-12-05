// SPDX-License-Identifier: Apache-2.0
// render --format fountain: a doc as a Fountain screenplay for Highland, Beat, Slugline or Final Draft;
// its render row, its registry writer and the writer itself. A title page from the title, meta.author
// and meta.date; # sections; INT./EXT. scene headings in capitals, deeper headings forced with .; a
// quote led by a name in capitals as a cue, dialogue and (parentheticals); paragraphs as action, a
// capitals line ending TO: as a > transition; info callouts as = synopsis, others as [[notes]]; * ** _
// marks; === page breaks. Lists, tables, images and code have no form: their plain text is action.
import { MAX_VALUE_DEPTH } from '@portable-doc/validate';
import { codeValue, inlineText, leafValue, objectText, unknownRun } from '../inline.js';
import { body } from '../blocks-prose.js';
import { calloutLabel, calloutTone } from '../callout-tone.js';
import { fieldOf } from '../read-aliases.js';
import { heldText } from '../confluence.js';
import { MAX_DEPTH, TOO_DEEP, asList, isMap, nonblank, safeUrl, str } from '../util.js';

// A line opening with what Fountain reads as syntax: . a scene, ! action, @ a cue, ~ a lyric, > a
// transition, = a synopsis or page break, # a section; a scene heading's own opening; or a line in
// capitals, which reads as a cue (or, ending TO:, a transition). A [[ note is parted wherever it is.
const START = /^[ \t]*[.!@~>=#]/;
const SCENE = /^(?:INT|EXT|EST|INT\.?\/EXT|I\/E)[. ]/i;
const caps = (s) => /\p{Lu}/u.test(s) && !/\p{Ll}/u.test(s);
/**
 * The one escape: doc text as Fountain shows it as written. `inline` puts a \ before each * and _
 * (so no emphasis and no /* boneyard opens) and parts each [[ and ]] with a zero-width space;
 * `start` puts a ! (forced action, which Fountain drops) before each line it would read as syntax.
 */
function esc(s, { inline = true, start = false } = {}) {
  const t = inline ? str(s).replace(/[*_]/g, '\\$&').replace(/\[(?=\[)|\](?=\])/g, '$&\u200b') : str(s);
  return start ? t.replace(/^.*$/gm, (l) => (START.test(l) || SCENE.test(l.trimStart()) || caps(l) ? `!${l}` : l)) : t;
}
const oneLine = (s) => str(s).replace(/\s+/g, ' ').trim();
const join = (parts, sep = '\n\n') => parts.filter((p) => p !== '').join(sep);
const linesOf = (s) => s.split('\n').map((l) => l.trim()).filter(Boolean);
// A text effect: its marks hug the words, the spaces around them stay outside.
function effect(m, s) {
  const core = s.trim();
  if (core === '') return s;
  const lead = s.length - s.trimStart().length;
  return `${s.slice(0, lead)}${m}${core}${m}${s.slice(lead + core.length)}`;
}

/* ── inline ── */

const MARK = { italic: '*', em: '*', bold: '**', strong: '**', underline: '_', u: '_' };
const markName = (m) => (typeof m === 'string' ? m : isMap(m) ? str(m.type) : '');
const markAttr = (m, k) => (isMap(m) ? str((isMap(m.attrs) ? m.attrs[k] : undefined) ?? m[k]) : '');
// Fountain has no links: the words, then a safe address in brackets when it is not the words.
function link(href, label) {
  const url = safeUrl(href);
  return url === null || url.startsWith('#') || label.trim() === esc(url) ? label : `${label} (${esc(url)})`;
}
function leaf(n, linked) {
  let text = leafValue(n);
  const wraps = [];
  let url;
  for (const m of asList(n.marks).toReversed()) {
    const name = markName(m);
    if (Object.hasOwn(MARK, name)) wraps.push(MARK[name]);
    else if (name === 'link' && !linked && url === undefined) url = markAttr(m, 'href');
    else if (name === 'wikilink') text = markAttr(m, 'alias') || text;
    else if (name === 'tag') text = `#${markAttr(m, 'name')}`;
    else if (name === 'valueref') text = markAttr(m, 'fallback');
  }
  let out = esc(text);
  for (const w of wraps) out = effect(w, out);
  return url === undefined ? out : link(url, out);
}
/** Inline content as Fountain, counting levels as the plain-text writer does, to MAX_VALUE_DEPTH. */
function inline(nodes, depth = 0, linked = false) {
  if (depth >= MAX_VALUE_DEPTH) return esc(TOO_DEEP);
  if (typeof nodes === 'string' || typeof nodes === 'number') return esc(nodes);
  if (Array.isArray(nodes)) return nodes.map((n) => inline(n, depth + 1, linked)).join('');
  if (!isMap(nodes)) return '';
  const n = nodes;
  const kids = (inLink = linked) => inline(asList(n.children), depth + 1, inLink);
  const type = str(n.type);
  if (Object.hasOwn(MARK, type)) return effect(MARK[type], kids());
  switch (type) {
    case 'text': return leaf(n, linked);
    case 'code': return esc(codeValue(n));
    case 'link': return linked ? kids() : link(str(n.href), kids(true));
    case 'hardBreak': case 'break': return '\n';
    // As the other text writers read them: a wikilink's own flat text holds its levels' count.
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

const H_TAGS = { h1: 1, h2: 2, h3: 3 };
function heading(b) {
  const n = H_TAGS[b.type] ?? Number(b.level);
  const t = oneLine(inline(body(b)));
  if (t === '') return '';
  if (SCENE.test(t)) return t.toUpperCase();
  return Number.isSafeInteger(n) && n >= 4 && n <= 6 ? `.${t}` : `${'#'.repeat(n >= 1 && n <= 3 ? n : 2)} ${t}`;
}
// Action: each line its own, a line Fountain would read as syntax forced; one line in capitals
// ending TO: is a transition.
function action(s) {
  const lines = linesOf(s);
  if (lines.length === 1 && caps(lines[0]) && /TO:$/.test(lines[0])) return `> ${lines[0]}`;
  return esc(lines.join('\n'), { inline: false, start: true });
}
// A quote whose first line is a name in capitals, with lines after it: the name as a cue (@ forces
// one Fountain would not read as a name), each line in italics a (parenthetical), the rest dialogue,
// which runs to the next blank line whatever its lines open with.
function quote(b, cite = nonblank(fieldOf(b, 'cite'))) {
  const lines = linesOf(inline(body(b)));
  const tail = cite ? `— ${esc(oneLine(cite))}` : '';
  if (lines.length < 2 || !caps(lines[0])) return join([lines.length ? action(`“${lines.join('\n')}”`) : '', tail && action(tail)]);
  const [name, ...rest] = lines;
  const cue = /^\p{Lu}[\p{Lu}\p{N} .'’-]*$/u.test(name) && !SCENE.test(name) && !/TO:$/.test(name) ? name : `@${name}`;
  const said = rest.map((l) => {
    const m = /^\*(?!\*)(.*[^*\\])\*$/.exec(l);
    return m ? `(${m[1].replace(/^\((.*)\)$/, '$1')})` : l;
  });
  return join([[cue, ...said].join('\n'), tail && action(tail)]);
}
// Info callouts as = synopsis lines; any other as a [[note]]: the label and title, the content, the body.
function callout(b, c) {
  const lines = linesOf(join([esc(calloutLabel(b)), inline(body(b)), blocks(isMap(b.slots) ? asList(b.slots.body) : [], c)], '\n'));
  return calloutTone(b.tone) === 'info' ? lines.map((l) => `= ${l}`).join('\n') : `[[${lines.join('\n')}]]`;
}
// Another block: its plain text as action, each equation in it kept as its TeX.
const fallback = (b) => heldText(b, (t) => join(t.split(/\n[ \t]*\n\s*/).map((p) => action(esc(p)))), (tex) => esc(tex));

const HANDLERS = {
  heading, h1: heading, h2: heading, h3: heading,
  paragraph: (b) => action(inline(body(b))),
  ingress: (b) => action(inline(body(b))),
  eyebrow: (b) => action(inline(body(b))),
  blockquote: (b) => quote(b),
  quote: (b) => quote(b),
  pullquote: (b) => quote(b, ''),
  callout,
  expandable: (b, c) => join([effect('**', esc(oneLine(b.summary))), blocks(asList(fieldOf(b, 'blocks')), c)]),
  divider: () => '===',
};
function block(b, c) {
  if (!isMap(b)) return '';
  if (c.depth >= MAX_DEPTH) return esc(TOO_DEEP);
  try {
    return (Object.hasOwn(HANDLERS, str(b.type)) ? HANDLERS[str(b.type)] : fallback)(b, c).trim();
  } catch {
    return '';
  }
}
const blocks = (list, c) => join(asList(list).map((b) => block(b, { depth: c.depth + 1 })));

const names = (v) => (Array.isArray(v) ? v.map((x) => (isMap(x) ? str(x.name) : str(x))).filter(Boolean).join(', ') : isMap(v) ? str(v.name) : str(v));
// A doc whose first line is a title page key, with no title page before it, would read as one.
const TITLE_KEY = /^(?:title|credit|authors?|source|notes|draft date|date|contact|copyright)[ \t]*:/i;

/** The document as Fountain: its title page and a blank line, then its blocks. */
export function toFountain(doc) {
  const all = Array.isArray(doc) ? doc : isMap(doc) && Array.isArray(doc.blocks) ? doc.blocks : [];
  const meta = isMap(doc) && isMap(doc.meta) ? doc.meta : {};
  const title = isMap(doc) && !Array.isArray(doc) ? nonblank(doc.title) || nonblank(meta.title) : '';
  const author = oneLine(names(meta.author));
  const fields = [['Title', title], ['Credit', author && 'Written by'], ['Author', author], ['Draft date', typeof meta.date === 'string' ? meta.date : '']];
  const page = fields.map(([k, v]) => [k, esc(oneLine(v))]).filter(([, v]) => v !== '').map(([k, v]) => `${k}: ${v}`).join('\n');
  const text = join(all.map((b) => block(b, { depth: 0 })));
  return join([page, page === '' && TITLE_KEY.test(text) ? `!${text}` : text]) + (page || text ? '\n' : '');
}

export const writer = {
  order: 229,
  format: {
    // Not a playground tab yet.
    name: 'fountain', writer: '@portable-doc/text toFountain', about: 'a Fountain screenplay, title page and all, for Highland, Beat or Final Draft', key: 'fountain', ending: 'fountain', mcp: true, options: [], flags: [],
    write: (doc) => toFountain(doc),
  },
  registry: [
    // Fountain: its \ escapes, ! and zero-width spaces part markup, never words.
    { order: 209, name: 'Fountain', package: '@portable-doc/text', export: 'toFountain', writes: 'fountain', write: (blocks) => ({ output: toFountain(blocks) }) },
  ],
};

// Where no writers-keep test has a Fountain reader yet, it is unread and packages/text/fountain-writer.test.mjs pins the form.
const PINNED = (what) => `no Fountain reader here yet: packages/text/fountain-writer.test.mjs pins its ${what}`;
const NO_FORM = (what) => `a screenplay has no ${what}: its plain text is written as action, so its words stay and its form is dropped`;

// What each writers-keep test reads of this file's registry writer: the losses it declares and how
// it shows what a test checks. Test-side: render, MCP and the playground read only `writer`.
export const keeps = {
  Fountain: {
    anchors: { noAnchors: 'a screenplay has no anchors: a heading gets no id, and a #link is its words alone' },
    'block-ids': { noAnchors: 'a screenplay has no anchors: no block can carry an id' },
    callouts: { shows: 'label' },
    code: { unread: NO_FORM('code') },
    'code-tabs': { unread: NO_FORM('code or tabs') },
    diagrams: { unread: NO_FORM('diagrams') },
    embeds: { unread: PINNED('links (the words, then a safe address in brackets)') },
    equations: { unread: NO_FORM('math, so the TeX is written as action words') },
    escape: { unread: PINNED('escapes (a \\ before * and _, a zero-width space inside [[ and ]], a ! before a line read as syntax)') },
    expandables: { marks: { mark: /^\*\*(.+)\*\*$/m } },
    footnotes: { unread: NO_FORM('footnotes') },
    images: { unread: NO_FORM('images') },
    'item-blocks': { unread: NO_FORM('lists') },
    'link-words': { unread: PINNED("links: a link's words, then its address in brackets, with no title") },
    lists: { unread: NO_FORM('lists') },
    marks: { unread: PINNED('marks (* italic, ** bold and _ underline; no strike, code, sup or sub)') },
    meta: { unread: PINNED('title page (Title, Credit, Author and Draft date); the registry writes the blocks alone') },
    parse: { parse: { as: null, why: 'its grammar takes any text: a line it cannot read as a scene, cue or transition is action; the keep tests read its meaning' } },
    quotes: { unread: PINNED('quotes (a cue and its dialogue, else the words in quotation marks as action)') },
    spans: { unread: NO_FORM('tables, so a table with spans is its plain text') },
    stats: { unread: NO_FORM('stats') },
    steps: { form: null },
    terminal: { unread: NO_FORM('terminal blocks') },
    title: { unread: PINNED("title (the title page's Title:); the registry writes the blocks alone, and Fountain has no place for a language") },
    words: {
      listed: [
        ['tone', "a setting, written as its label or its format's kind, which writers-keep-callouts.test.mjs checks; the schema types it as a plain string, so the test cannot tell its kind"],
        ['verdict', 'a setting, written as the colour of the digits; the schema types it as a plain string, so the test cannot tell its kind'],
        ['lang', "a setting, written only as a fence's first word; the schema types it as a plain string, so the test cannot tell its kind"],
        ['kind', "a setting, written as the chart's shape; the schema types it as a plain string, so the test cannot tell its kind"],
        ['align', 'a setting; the schema types it as a plain string, so the test cannot tell its kind'],
        ['mode', 'a setting; the schema types it as a plain string, so the test cannot tell its kind'],
        ['role', 'a setting; the schema types it as a plain string, so the test cannot tell its kind'],
        ['id', "a block's name; the schema types it as a plain string, so the test cannot tell its kind"],
        ['source', 'a reference, written as an address or a short commit; the schema types it as a plain string, so the test cannot tell its kind'],
        ['sourceDefault', 'a reference, written only when it is an address; the schema types it as a plain string, so the test cannot tell its kind'],
        ['posterAt', 'a setting, the frame a player shows before it plays; the schema does not name it'],
        ['style', 'a field the schema does not name: blocks are open, and writers read only what it names'],
      ],
    },
  },
};
