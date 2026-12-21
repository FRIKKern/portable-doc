// SPDX-License-Identifier: Apache-2.0
// toConfluence: a PortableDoc document as Confluence storage format, the XHTML a Confluence page
// is saved as. Headings, paragraphs, lists, task lists, tables, code, equations, quotes, callouts,
// expandables, tabs, images, figures and footnotes have a storage form; any other block is its plain
// text (toPlainText), escaped, with an equation inside it kept as its TeX. Each field is read as
// the plain-text writer reads it, as toLatex does, so the word test (writers-keep-words.test.mjs)
// holds this writer to the same words.

import { MAX_VALUE_DEPTH } from '@portable-doc/validate';
import { codeValue, inlineText, leafValue, objectText, unknownRun } from './inline.js';
import { LIST_TYPES, body, bodyOf, codeSource } from './blocks-prose.js';
import { calloutTone } from './callout-tone.js';
import { fieldOf, itemOf, readField } from './read-aliases.js';
import { MAX_DEPTH, TOO_DEEP, asList, isMap, nonblank, safeImageUrl, safeUrl, str } from './util.js';
import { toPlainText } from './index.js';

// What XML 1.0 cannot hold (control characters, a lone surrogate) is the replacement character.
const NOT_XML = /[\x00-\x08\x0b\x0c\x0e-\x1f￾￿]|[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g;
const xmlChars = (s) => str(s).replace(NOT_XML, '�');
const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' };
/** Text escaped for XML, in an element or an attribute. */
const esc = (s) => xmlChars(s).replace(/[&<>"]/g, (c) => ESC[c]);
// A CDATA section holding the source as written: each ]]> in it parts the section, between ]] and >.
const cdata = (s) => `<![CDATA[${xmlChars(s).replaceAll(']]>', ']]]]><![CDATA[>')}]]>`;
const oneLine = (s) => s.replace(/\s*\n\s*/g, ' ').trim();
// Lines inside one element: a break is <br />.
const brs = (s) => s.split('\n').map((l) => l.trim()).filter(Boolean).join('<br />');
// Inline content as one paragraph: a blank line inside it may sit within a mark, so it is a break too.
const para = (s) => (brs(s) === '' ? '' : `<p>${brs(s)}</p>`);
// Escaped plain text as paragraphs: a blank line parts them.
const lines = (s) => s.split(/\n[ \t]*\n\s*/).map(para).join('');
const join = (parts) => parts.filter((p) => p !== '').join('\n');

const param = (name, value) => (value === '' ? '' : `<ac:parameter ac:name="${name}">${value}</ac:parameter>`);
const macro = (name, params, inner) => `<ac:structured-macro ac:name="${name}">${params}${inner}</ac:structured-macro>`;
const richBody = (inner) => `<ac:rich-text-body>${inner}</ac:rich-text-body>`;

// The code macro's language names, by what a code block calls its language. Any other is none.
const LANGUAGES = {
  actionscript: 'actionscript3', actionscript3: 'actionscript3', applescript: 'applescript', bash: 'bash', sh: 'bash', shell: 'bash', zsh: 'bash',
  'c#': 'c#', cs: 'c#', csharp: 'c#', c: 'cpp', 'c++': 'cpp', cpp: 'cpp', css: 'css', coldfusion: 'coldfusion', delphi: 'delphi', pascal: 'delphi',
  diff: 'diff', patch: 'diff', erl: 'erl', erlang: 'erl', groovy: 'groovy', html: 'xml', xml: 'xml', java: 'java', javafx: 'javafx',
  javascript: 'javascript', js: 'javascript', jsx: 'javascript', perl: 'perl', pl: 'perl', php: 'php', powershell: 'powershell', ps1: 'powershell',
  py: 'python', python: 'python', rb: 'ruby', ruby: 'ruby', sass: 'sass', scss: 'sass', scala: 'scala', sql: 'sql', text: 'text', txt: 'text',
  vb: 'vb', yaml: 'yaml', yml: 'yaml',
};
// A callout's tone as a panel macro: Confluence's note is its yellow caution, its warning the red one.
const TONES = { info: 'info', neutral: 'info', peace: 'info', success: 'tip', warning: 'note', danger: 'warning', loss: 'warning' };

/* ── inline: the plain-text writer's leaves (inline.js flatten), each in its storage form ── */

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

/** Inline content as storage XHTML, counting levels as the plain-text writer does, to MAX_VALUE_DEPTH. */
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

function heading(b, fixed) {
  const t = oneLine(inline(body(b)));
  const n = fixed ?? (typeof b.level === 'string' && /^[0-9]+$/.test(b.level) ? Number(b.level) : b.level);
  const level = Number.isSafeInteger(n) && n >= 1 && n <= 6 ? n : 2;
  return t === '' ? '' : `<h${level}>${t}</h${level}>`;
}

// A list item stored as a JSON-encoded inline array decodes to that array.
export function itemContent(item) {
  if (typeof item === 'string' && item.trim().startsWith('[')) {
    try {
      const parsed = JSON.parse(item.trim());
      if (Array.isArray(parsed) && parsed.length && isMap(parsed[0])) return parsed;
    } catch {
      /* plain text */
    }
  }
  return isMap(item) ? bodyOf(item, 'list.items[]') : item;
}
export const listChildren = (item) => (isMap(item) ? asList(item.children).filter((k) => isMap(k) && typeof k.type === 'string' && (Array.isArray(k.items) || !LIST_TYPES.includes(k.type))) : []);

function list(b, c, ordered = b.ordered === true) {
  const items = asList(b.items);
  if (!items.length) return '';
  const inner = (item) => brs(inline(itemContent(item))) + blocks(listChildren(item), c);
  if (b.task === true) {
    const task = (item) => `<ac:task><ac:task-status>${isMap(item) && item.checked === true ? 'complete' : 'incomplete'}</ac:task-status><ac:task-body>${inner(item)}</ac:task-body></ac:task>`;
    return `<ac:task-list>${items.map(task).join('')}</ac:task-list>`;
  }
  const start = ordered && Number.isInteger(b.start) && b.start !== 1 ? ` start="${b.start}"` : '';
  const tag = ordered ? 'ol' : 'ul';
  return `<${tag}${start}>${items.map((item) => `<li>${inner(item)}</li>`).join('')}</${tag}>`;
}

// The callout's title, then its content and every block of its body, inside the panel; the panel
// is written even when both are empty, so each part's words are in the whole once.
function callout(b, c) {
  const name = TONES[calloutTone(b.tone)];
  return macro(name, param('title', oneLine(esc(nonblank(b.title)))), richBody(para(inline(body(b))) + blocks(isMap(b.slots) ? asList(b.slots.body) : [], c)));
}

const codeMacro = (language, source) => macro('code', param('language', language), `<ac:plain-text-body>${cdata(source)}</ac:plain-text-body>`);

function code(b) {
  const source = codeSource(b);
  if (source.trim() === '') return '';
  const lang = str(fieldOf(b, 'lang')).trim().toLowerCase();
  return codeMacro(Object.hasOwn(LANGUAGES, lang) ? LANGUAGES[lang] : 'none', source.replace(/\n+$/, ''));
}

function equation(b) {
  const tex = str(b.tex).trim();
  return tex === '' ? '' : codeMacro('latex', tex);
}

function expandable(b, c) {
  return macro('expand', param('title', oneLine(esc(nonblank(b.summary)))), richBody(blocks(asList(fieldOf(b, 'blocks')), c)));
}

function quote(b, cite = nonblank(fieldOf(b, 'cite'))) {
  const t = para(inline(body(b))) + (cite && `<p>— ${esc(cite)}</p>`);
  return t === '' ? '' : `<blockquote>${t}</blockquote>`;
}

function image(b) {
  const src = str(b.src).trim();
  if (src === '') return '';
  // A path with no scheme is kept as written; a scheme only as a link would allow it.
  const url = safeImageUrl(src);
  const alt = oneLine(str(b.alt));
  if (url === null) return lines(esc(alt));
  // A size in pixels the image keeps, as ac:width and ac:height.
  const size = ['width', 'height'].map((k) => (/^\d+$/.test(str(b[k]).trim()) && Number(str(b[k])) > 0 ? ` ac:${k}="${str(b[k]).trim()}"` : '')).join('');
  return `<ac:image${alt ? ` ac:alt="${esc(alt)}"` : ''}${size}><ri:url ri:value="${esc(url)}" /></ac:image>`;
}

function figure(b, c) {
  const caption = oneLine(esc(str(b.caption)));
  return join([isMap(b.child) ? blocks([b.child], c) : '', caption && `<p><em>${caption}</em></p>`]);
}

// A table cell's inline nodes, as the plain-text writer reads them.
export function cellContent(cell) {
  if (isMap(cell) && typeof cell.text === 'string') return cell.text;
  if (Array.isArray(cell)) return cell;
  if (isMap(cell) && Array.isArray(cell.content)) return cell.content.flatMap((n) => (isMap(n) && Array.isArray(n.content) ? n.content : [n]));
  return cell;
}
const rowCells = (row) => (isMap(row) && Array.isArray(row.cells) ? row.cells : Array.isArray(row) ? row : []);

// The cells a keyed table may hold before it is written as a note, as the plain-text writer counts them.
const TABLE_CELL_CAP = 10_000;

/**
 * A table's head and rows of cells, n columns wide, and each column's type, or null where the
 * plain-text writer's form is kept: merged cells, drawn columns (delta, spark) and keyed rows past
 * the cell cap. With no head, each keyed column takes its cell from a row object by its key.
 */
export function tableParts(b) {
  let head = asList(fieldOf(b, 'head'));
  let rows = asList(b.rows);
  const columns = readField(b, 'columns').name === 'columns' ? asList(b.columns) : [];
  const types = Array.from({ length: Math.max(columns.length, asList(b.cols).length) }, (_, j) => [columns[j], asList(b.cols)[j]].map((x) => (isMap(x) ? str(x.type) : '')).find(Boolean) ?? '');
  const keys = columns.length && columns.every((x) => isMap(x) && typeof x.key === 'string' && x.key !== '');
  const keyed = keys && !columns.every((x) => typeof x.text === 'string');
  const rowTotal = Array.isArray(b.rows) ? b.rows.length : b.rows == null ? 0 : 1;
  const spans = asList(b.spans).some((s) => isMap(s) && (Number(s.colspan) > 1 || Number(s.rowspan) > 1));
  if ((keyed && rowTotal * columns.length > TABLE_CELL_CAP) || spans || types.some((t) => t === 'delta' || t === 'spark')) return null;
  if (!head.length && columns.length && columns.every(isMap)) {
    head = columns.map((x) => itemOf(x, 'table.columns[]', 'text') ?? str(x.key));
    if (keys) rows = rows.map((r) => (isMap(r) ? columns.map((x) => r[x.key] ?? '') : r));
  } else if (!head.length && rows.length && isMap(rows[0]) && (rows[0].header || rowCells(rows[0]).every((x) => isMap(x) && !!x.header))) [head, rows] = [rowCells(rows[0]), rows.slice(1)];
  const cells = rows.map(rowCells);
  return { head, cells, n: cells.reduce((m, r) => Math.max(m, r.length), head.length), types };
}

function table(b, c) {
  const parts = tableParts(b);
  if (parts === null) return fallback(b, c);
  const { head, cells, n } = parts;
  if (n === 0) return '';
  const row = (r, tag) => `<tr>${Array.from({ length: n }, (_, j) => `<${tag}>${oneLine(inline(cellContent(r[j] ?? '')))}</${tag}>`).join('')}</tr>`;
  return `<table><tbody>${head.length ? row(head, 'th') : ''}${cells.map((r) => row(r, 'td')).join('')}</tbody></table>`;
}

function footnote(b) {
  const notes = asList(b.notes).map((note, i) => [i + 1, isMap(note) ? oneLine(str(note.text)) : '']).filter(([, t]) => t !== '');
  return notes.length ? `<ol>${notes.map(([i, t]) => `<li>[${i}] ${esc(t)}</li>`).join('')}</ol>` : '';
}

// Another block: its plain text, escaped, each equation in it kept as its TeX in a code span.
const HELD = /(\d+)/g;
function hold(x, found, depth = 0) {
  if (depth >= MAX_VALUE_DEPTH || !x || typeof x !== 'object') return x;
  if (Array.isArray(x)) return x.map((y) => hold(y, found, depth + 1));
  if (x.type === 'equation' && str(x.tex).trim() !== '') return { type: 'paragraph', text: `${found.push(x) - 1}` };
  return Object.fromEntries(Object.entries(x).map(([k, v]) => [k, hold(v, found, depth + 1)]));
}
/** A block's plain text, put through `escape`, with each equation in it as `math(tex)`. */
export function heldText(b, escape, math, depth = 0) {
  if (depth >= MAX_DEPTH) return escape(TOO_DEEP);
  const found = [];
  let cur = hold(b, found);
  for (let i = 0; i < depth; i++) cur = { type: 'section', blocks: [cur] };
  const text = toPlainText([cur]);
  return escape(text).replace(HELD, (held, i) => (!found[i] ? held : math(str(found[i].tex).trim())));
}
const fallback = (b) => heldText(b, (text) => lines(esc(text)), (tex) => `<code>${esc(tex)}</code>`);

const HANDLERS = {
  heading: (b) => heading(b),
  h1: (b) => heading(b, 1),
  h2: (b) => heading(b, 2),
  h3: (b) => heading(b, 3),
  paragraph: (b) => para(inline(body(b))),
  ingress: (b) => para(inline(body(b))),
  eyebrow: (b) => para(inline(body(b))),
  blockquote: (b) => quote(b),
  quote: (b) => quote(b),
  pullquote: (b) => quote(b, ''),
  ...Object.fromEntries(LIST_TYPES.map((t) => [t, (b, c) => list(b, c, b.ordered === true || t === 'ordered-list' || t === 'numbered_list')])),
  callout,
  code,
  // Each code tab its label in bold over its code macro; a diff its file and language over its own.
  'code-tabs': (b) => join(asList(b.tabs).filter(isMap).map((t) => join([nonblank(t.label) && `<p><strong>${oneLine(esc(str(t.label)))}</strong></p>`, code({ type: 'code', value: itemOf(t, 'code-tabs.tabs[]', 'value'), lang: str(t.language) })]))),
  diff: (b) => join([lines(esc([str(b.file).trim(), str(b.lang).trim()].filter(Boolean).join(' · '))), code({ type: 'code', value: str(b.diff), lang: 'diff' })]),
  terminal: (b, c) => join([nonblank(b.title) && `<p><strong>${oneLine(esc(str(b.title)))}</strong></p>`, blocks(asList(fieldOf(b, 'children')), c), lines(esc(str(b.footer)))]),
  equation,
  // Each tab its label in bold over its blocks, so a heading in a tab stays a heading.
  tabs: (b, c) => join(asList(b.tabs).filter(isMap).map((t) => join([nonblank(t.label) && `<p><strong>${oneLine(esc(str(t.label)))}</strong></p>`, blocks(asList(t.blocks), c)]))),
  expandable,
  image,
  figure,
  table,
  footnote,
  divider: () => '<hr />',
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
function blocks(list, c) {
  const inner = { depth: c.depth + 1 };
  return join(asList(list).map((b) => block(b, inner)));
}

/**
 * The document's blocks as Confluence storage format: the XHTML of a page body, with ac: macros
 * and ri: resources, to paste into Confluence's storage editor or send as a page's body through
 * its REST API. The doc's title is the page's own, so it is not written.
 */
export function toConfluence(doc) {
  const all = Array.isArray(doc) ? doc : isMap(doc) && Array.isArray(doc.blocks) ? doc.blocks : [];
  const out = join(all.map((b) => block(b, { depth: 0 })));
  return out === '' ? '' : `${out}\n`;
}
