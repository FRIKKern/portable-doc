// SPDX-License-Identifier: Apache-2.0
// toSsml: a PortableDoc document as SSML 1.1, the markup text-to-speech services (Azure, Google,
// Polly) read. One <speak> with xml:lang from meta.lang; a heading as strong emphasis with a pause
// before and after; a paragraph as a <p> of its sentences as written; a list's items each an <s>,
// numbered ones read with their number; a code block and a table summarised in words (a table's head
// row read); an image as its alt text; a link as its words; an equation as plain text's symbols; a
// callout led by its tone's label. Each field is read as the plain-text writer reads it, so the word
// test holds this writer to the same words but the summarised code and table cells. Every piece of
// the doc's text is XML text, escaped; no element or attribute comes from it. Nothing is fetched or read.

import { MAX_VALUE_DEPTH } from '@portable-doc/validate';
import { codeValue, inlineText, leafValue, objectText, unknownRun } from './inline.js';
import { LIST_TYPES, body, codeSource } from './blocks-prose.js';
import { calloutLabel } from './callout-tone.js';
import { fieldOf, itemOf } from './read-aliases.js';
import { texText } from './tex-text.js';
import { MAX_DEPTH, TOO_DEEP, asList, isMap, nonblank, str } from './util.js';
import { cellContent, heldText, itemContent, listChildren, tableParts } from './confluence.js';

const XML = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' };
// What XML 1.0 cannot hold: control characters but tab and line ends, U+FFFE, U+FFFF and a lone surrogate.
const NOT_XML = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]|[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g;
/** Text as XML text: & < > " ' as references, what XML cannot hold left out. */
const esc = (s) => str(s).replace(NOT_XML, '').replace(/[&<>"']/g, (c) => XML[c]);
const oneLine = (s) => s.replace(/\s+/g, ' ').trim();
const join = (parts) => parts.filter((p) => p !== '').join('\n');
const p = (s) => (oneLine(s) === '' ? '' : `<p>${oneLine(s)}</p>`);
const s = (t) => (oneLine(t) === '' ? '' : `<s>${oneLine(t)}</s>`);
/** Escaped plain text as paragraphs, a blank line parting them, each line a sentence. */
const paras = (t) => join(t.split(/\n[ \t]*\n\s*/).map((part) => p(part.split('\n').map(s).join(''))));
/**
 * Written SSML as the words it says, for a sentence of a list. Doc text holds no < once escaped, so each tag is ours.
 * Each <…> a space, found by one walk, as `ssml.replace(/<[^>]*>/g, ' ')` gives it: that regex scans to the end
 * again from each < of a long run that no > closes, a square.
 */
function said(ssml) {
  let out = '';
  let from = 0;
  for (let lt = ssml.indexOf('<'); lt !== -1; lt = ssml.indexOf('<', from)) {
    const gt = ssml.indexOf('>', lt + 1);
    if (gt === -1) break; // no > after this <, so none after a later one either: the rest stays as written
    out += `${ssml.slice(from, lt)} `;
    from = gt + 1;
  }
  return oneLine(out + ssml.slice(from));
}
const count = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`;
const PAUSE_BEFORE = '<break time="600ms"/>';
const PAUSE_AFTER = '<break time="300ms"/>';

/* ── inline: words only ── */

const markName = (m) => (typeof m === 'string' ? m : isMap(m) ? str(m.type) : '');
const markAttr = (m, k) => (isMap(m) ? str((isMap(m.attrs) ? m.attrs[k] : undefined) ?? m[k]) : '');
const unwrap = (nodes) => nodes.flatMap((n) => (isMap(n) && Array.isArray(n.content) && n.content.length ? n.content : [n]));

function leaf(n) {
  let text = leafValue(n);
  const raw = asList(n.marks);
  // Last to first, as the plain-text writer reads them: the first mark that replaces the text wins.
  for (let i = raw.length - 1; i >= 0; i--) {
    const m = raw[i];
    const name = markName(m);
    if (name === 'wikilink') text = markAttr(m, 'alias') || text;
    else if (name === 'blockref') text = markAttr(m, 'anchor');
    else if (name === 'tag') text = markAttr(m, 'name');
    else if (name === 'valueref') text = markAttr(m, 'fallback');
  }
  return esc(text);
}

/** Inline content as escaped words, a link as its words, counting levels as the plain-text writer does. */
function inline(nodes, depth = 0) {
  if (depth >= MAX_VALUE_DEPTH) return esc(TOO_DEEP);
  if (typeof nodes === 'string' || typeof nodes === 'number') return esc(str(nodes));
  if (Array.isArray(nodes)) return unwrap(nodes).map((n) => inline(n, depth + 1)).join('');
  if (!isMap(nodes)) return '';
  const n = nodes;
  switch (str(n.type)) {
    case 'text': return leaf(n);
    case 'code': return esc(codeValue(n));
    case 'wikilink': return esc((str(n.alias) || inlineText(n.children) || str(n.target)).trim());
    case 'blockref': return esc(str(n.anchor));
    case 'tag': return esc(str(n.name));
    case 'chip': return esc([str(n.text), str(n.note)].filter(Boolean).join(' — '));
    case 'valueref': return esc(typeof n.resolved === 'string' && n.resolved !== '' ? n.resolved : str(n.fallback));
    case 'strong': case 'bold': case 'em': case 'italic': case 'strike': case 's': case 'strikethrough': case 'underline': case 'link':
      return inline(asList(n.children), depth + 1);
    default: {
      // A node of a type no writer knows: every word it holds, read as the plain-text writer reads it.
      const run = unknownRun(n);
      return run ? inline(run, depth + 1) : esc(objectText(n));
    }
  }
}

/* ── blocks ── */

const heading = (b) => {
  const t = oneLine(inline(body(b)));
  return t === '' ? '' : `${PAUSE_BEFORE}<p><emphasis level="strong">${t}</emphasis></p>${PAUSE_AFTER}`;
};

// Each item an <s>, read with its number when numbered and its box when a checklist's; a nested
// list's items follow as sentences of their own, another block as the words it says.
function list(b, c, ordered) {
  const start = ordered && Number.isSafeInteger(b.start) ? b.start : 1;
  const out = [];
  asList(b.items).forEach((it, i) => {
    const box = b.task === true ? (isMap(it) && it.checked === true ? 'Done: ' : 'To do: ') : '';
    out.push(s(`${ordered ? `${start + i}. ` : ''}${box}${inline(itemContent(it))}`));
    for (const k of listChildren(it)) {
      const nested = block(k, { ...c, depth: c.depth + 1, inList: LIST_TYPES.includes(k.type) });
      out.push(nested.startsWith('<s>') ? nested : s(said(nested)));
    }
  });
  const inner = out.join('');
  return c.inList || inner === '' ? inner : `<p>${inner}</p>`;
}

/** "Code example in python, 3 lines." for code that is not blank, as `lead` names it. */
function code(source, lang, lead = 'Code example') {
  // Its last line ends cut by a walk back from the end, as `replace(/\n+$/, '')` gives it: that regex
  // tried each line end of a long run inside the code as a start, a square.
  const raw = str(source);
  let end = raw.length;
  while (end > 0 && raw.charCodeAt(end - 1) === 10) end--;
  const src = raw.slice(0, end);
  if (src.trim() === '') return '';
  const l = oneLine(str(lang));
  return p(esc(`${lead}${l ? ` in ${l}` : ''}, ${count(src.split('\n').length, 'line')}.`));
}

// "Table with 2 rows and 3 columns." and its head row read; merged cells and drawn columns are read as plain text reads them.
function table(b) {
  const parts = tableParts(b);
  if (parts === null) return fallback(b);
  const { head, cells, n } = parts;
  if (n === 0) return '';
  const names = head.map((cell) => oneLine(inline(cellContent(cell)))).filter(Boolean);
  return `<p>${s(`Table with ${count(cells.length, 'row')} and ${count(n, 'column')}.`)}${names.length ? s(`Columns: ${names.join(', ')}.`) : ''}</p>`;
}

function callout(b, c) {
  const lead = `<p>${s(`${esc(calloutLabel(b))}.`)}${s(inline(body(b)))}</p>`;
  return join([lead, blocks(isMap(b.slots) ? asList(b.slots.body) : [], c)]);
}

const image = (b, caption = '') => join([p(esc(str(b.alt))), p(esc(str(caption)))]);
const figure = (b, c) => (isMap(b.child) && b.child.type === 'image' ? image(b.child, str(b.caption)) : join([isMap(b.child) ? blocks([b.child], c) : '', p(esc(str(b.caption)))]));
const equation = (b) => (str(b.tex).trim() === '' ? '' : p(esc(texText(str(b.tex).trim()))));
const quote = (b, cite = nonblank(fieldOf(b, 'cite'))) => join([p(inline(body(b))), p(esc(cite))]);

// A footnote's notes, each read with its number; the doc's notes come at its end.
const noteList = (b) => p(asList(b.notes).map((note, i) => (isMap(note) && nonblank(note.text) ? s(`${i + 1}. ${esc(note.text)}`) : '')).join(''));
const footnote = (b, c) => (b === c.notesBlock ? '' : noteList(b));

// Another block: its plain text as paragraphs, each equation in it as its symbols.
const fallback = (b) => heldText(b, (t) => paras(esc(t)), (tex) => esc(texText(tex)));
const labelled = (label, rest) => join([p(esc(str(label))), rest]);

const HANDLERS = {
  heading,
  h1: heading,
  h2: heading,
  h3: heading,
  paragraph: (b) => p(inline(body(b))),
  ingress: (b) => p(inline(body(b))),
  eyebrow: (b) => p(inline(body(b))),
  blockquote: (b) => quote(b),
  quote: (b) => quote(b),
  pullquote: (b) => quote(b, ''),
  ...Object.fromEntries(LIST_TYPES.map((t) => [t, (b, c) => list(b, c, b.ordered === true || t === 'ordered-list' || t === 'numbered_list')])),
  callout,
  code: (b) => code(codeSource(b), fieldOf(b, 'lang')),
  'code-tabs': (b) => join(asList(b.tabs).filter(isMap).map((t) => labelled(t.label, code(str(itemOf(t, 'code-tabs.tabs[]', 'value')), t.language || t.lang)))),
  diff: (b) => labelled(b.file, code(str(b.diff), '', 'Changes')),
  terminal: (b, c) => join([p(esc(str(b.title))), blocks(asList(fieldOf(b, 'children')), c), p(esc(str(b.footer)))]),
  equation,
  expandable: (b, c) => labelled(b.summary, blocks(asList(fieldOf(b, 'blocks')), c)),
  tabs: (b, c) => join(asList(b.tabs).filter(isMap).map((t) => labelled(t.label, blocks(asList(t.blocks), c)))),
  image: (b) => image(b),
  figure,
  table,
  footnote,
  divider: () => '<break time="1s"/>',
};

function block(b, c) {
  if (!isMap(b)) return '';
  if (c.depth >= MAX_DEPTH) return p(esc(TOO_DEEP));
  const type = str(b.type);
  try {
    return (Object.hasOwn(HANDLERS, type) ? HANDLERS[type] : fallback)(b, c).trim();
  } catch {
    return '';
  }
}

/** Blocks one level below the context's, out of any list. */
const blocks = (list, c) => join(asList(list).map((b) => block(b, { ...c, depth: c.depth + 1, inList: false })));

// A language tag as BCP 47 spells one; another is not written, so no attribute takes doc text as it is.
const LANG = /^[A-Za-z]{2,8}(?:-[A-Za-z0-9]{1,8})*$/;

/**
 * The document as SSML 1.1 for text-to-speech: one <speak> with xml:lang from meta.lang (en-US when
 * it has none, as speech services ask for one), the title read as a heading (none when the first
 * block is a heading saying it), then the blocks, then the doc's footnotes.
 */
export function toSsml(doc) {
  const all = Array.isArray(doc) ? doc : isMap(doc) && Array.isArray(doc.blocks) ? doc.blocks : [];
  const named = isMap(doc) && !Array.isArray(doc) ? oneLine(nonblank(doc.title)) : '';
  const first = all.find(isMap);
  const saysTitle = isMap(first) && (first.type === 'heading' || /^h[1-3]$/.test(str(first.type))) && oneLine(inlineText(body(first))) === named;
  const lang = isMap(doc) && isMap(doc.meta) && typeof doc.meta.lang === 'string' && LANG.test(doc.meta.lang) ? doc.meta.lang : 'en-US';
  const notesBlock = all.find((b) => isMap(b) && b.type === 'footnote');
  const c = { depth: 0, inList: false, notesBlock };
  const out = join([named && !saysTitle ? heading({ type: 'heading', content: [{ type: 'text', value: named }] }) : '', ...all.map((b) => block(b, c)), notesBlock ? noteList(notesBlock) : '']);
  return `<speak version="1.1" xmlns="http://www.w3.org/2001/10/synthesis" xml:lang="${lang}">\n${out}${out && '\n'}</speak>\n`;
}
