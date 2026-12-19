// SPDX-License-Identifier: Apache-2.0
// toJira: a PortableDoc document as Jira wiki markup, the text a Jira issue or comment takes.
// h1. to h6. headings, *bold*, _italic_, {{monospace}}, ^sup^ and ~sub~, [words|url] links, * and # lists,
// || head || cells, {code} and {noformat}, {info} {tip} {note} {warning} panels, !url! images,
// ---- and the doc's notes as a numbered list at the end. Each field is read as the plain-text
// writer reads it, as toWikitext and toConfluence do, so the word test (writers-keep-words.test.mjs)
// holds this writer to the same words. Text Jira would read as markup ({ } [ ] | * _ - + ^ ~ ! and
// a line opening with #) gets a backslash before it; a backslash, an & and an icon get a character
// reference; a line opening with h1. or bq. gets a zero-width space. Nothing is fetched or read.

import { MAX_VALUE_DEPTH } from '@portable-doc/validate';
import { codeValue, inlineText, leafValue, objectText, unknownRun } from './inline.js';
import { LIST_TYPES, body, codeSource } from './blocks-prose.js';
import { calloutTone } from './callout-tone.js';
import { fieldOf, itemOf } from './read-aliases.js';
import { MAX_DEPTH, TOO_DEEP, asList, isMap, nonblank, safeImageUrl, safeUrl, str } from './util.js';
import { cellContent, heldText, itemContent, listChildren, tableParts } from './confluence.js';

const ref = (ch) => `&#${ch.codePointAt(0)};`;
// Markup in text, in one pass: & of a character reference, \, the effect, link, table and macro
// characters, ?? and an icon Jira would draw ((i), (/), (x), (on), :), ;P and the like).
const MARKUP = /&(?=#?\w+;)|\\|[{}[\]|*_\-+^~!]|\?(?=\?)|\((?=(?:[ixyn/?]|on|off|flag|flagoff)\))|[:;](?=[()PD](?![\p{L}\p{N}]))/giu;
const escRun = (s) => s.replace(MARKUP, (m) => (m === '&' ? '&amp;' : /^[{}[\]|*_\-+^~!]$/.test(m) ? `\\${m}` : ref(m)));
// A web address in text stays as written, so Jira links it; it ends before what would part it.
const URL_RUN = /https?:\/\/[^\s<>()[\]{}|!"'\\*]+/g;
/** Text as Jira shows it as written: a backslash before each markup character, a reference for \, & and icons. */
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
/** A macro parameter or an image option: each character that could end it as a reference. */
const param = (s) => oneLine(str(s)).replace(/[{}[\]|*_\-+^~!,=&#\\:]/g, ref);
// A line that would open a list shows its # as written; one that would open a heading or a quote
// starts with a zero-width space, which keeps its words whole.
const atStart = (l) => l.replace(/^#/, '\\#').replace(/^(?=h[1-6]\.|bq\.)/, '\u200b');
const oneLine = (s) => s.replace(/\s+/g, ' ').trim();
const join = (parts, sep = '\n\n') => parts.filter((p) => p !== '').join(sep);
// Inline content as one paragraph: its lines kept, each guarded, a blank one dropped.
const para = (s) => s.split('\n').map((l) => atStart(l.trim())).filter(Boolean).join('\n');
// Escaped plain text as paragraphs: a blank line parts them.
const lines = (s) => join(s.split(/\n[ \t]*\n\s*/).map(para));
const bold = (s) => (nonblank(s) ? `*${esc(oneLine(str(s)))}*` : '');
// A text effect: its marks hug the words, the spaces around them stay outside.
function effect(m, s, end = m) {
  const core = s.trim();
  if (core === '') return s;
  const lead = s.length - s.trimStart().length;
  return `${s.slice(0, lead)}${m}${core}${end}${s.slice(lead + core.length)}`;
}

/* ── inline ── */

const ABSOLUTE = /^[a-z][a-z0-9+.-]*:/i;
const urlEsc = (u) => u.replace(/[\s[\]{}|!]/g, (c) => encodeURIComponent(c));
// A web or mail address is [words|url]; a section of this doc (#anchor) its words, as Jira has no
// anchors in an issue; another address its words and the address.
function link(url, label) {
  if (url === null || url.startsWith('#')) return label;
  if (ABSOLUTE.test(url)) return `[${label.trim() === '' ? '' : `${label}|`}${urlEsc(url)}]`;
  return `${label} (${esc(url)})`.trim();
}

const markName = (m) => (typeof m === 'string' ? m : isMap(m) ? str(m.type) : '');
const markAttr = (m, k) => (isMap(m) ? str((isMap(m.attrs) ? m.attrs[k] : undefined) ?? m[k]) : '');
const unwrap = (nodes) => nodes.flatMap((n) => (isMap(n) && Array.isArray(n.content) && n.content.length ? n.content : [n]));
const MARKS = { strong: '*', em: '_', s: '-', u: '+' };
// The character of the outermost effect a node is wrapped in, or ''. A text run's first effect mark
// is its outermost, as leaf applies them last to first.
const RIM = { strong: '*', bold: '*', em: '_', italic: '_', strike: '-', s: '-', strikethrough: '-', underline: '+' };
const WORD = /[\p{L}\p{N}]/u;
// Only a name RIM holds itself, so a mark named constructor or toString is no effect.
const rimOf = (name) => (Object.hasOwn(RIM, name) ? RIM[name] : '');
function rim(n) {
  if (!isMap(n)) return '';
  if (str(n.type) !== 'text') return rimOf(str(n.type));
  for (const m of asList(n.marks)) if (rimOf(markName(m))) return rimOf(markName(m));
  return '';
}
// Jira opens a mark only after a character that is not a letter or digit and closes it only before
// one, so a bold run against a word (a*b*c) shows its stars. Such a marker is written {*}, which
// Jira reads anywhere: a forward pass braces each opener after a word, a backward pass each closer
// before one. Each part is touched at most twice, so the run stays linear.
function braceRims(list, parts) {
  let prev = '';
  for (let i = 0; i < parts.length; i++) {
    const m = rim(list[i]);
    if (m && parts[i][0] === m && WORD.test(prev)) parts[i] = `{${m}}${parts[i].slice(1)}`;
    if (parts[i] !== '') prev = parts[i].at(-1);
  }
  let next = '';
  for (let i = parts.length - 1; i >= 0; i--) {
    const m = rim(list[i]);
    if (m && parts[i].length > 1 && parts[i].at(-1) === m && WORD.test(next)) parts[i] = `${parts[i].slice(0, -1)}{${m}}`;
    if (parts[i] !== '') next = parts[i][0];
  }
  return parts;
}
// Inline code on one line in {{ }}; code of only spaces is a space, so the words beside it stay apart.
const mono = (v) => effect('{{', esc(oneLine(v)), '}}') || (v === '' ? '' : ' ');

function leaf(n, linked) {
  let text = leafValue(n);
  let code = false;
  // ^ or ~ for text marked sup or sub, innermost, as fromJira reads a raised run as its plain words.
  let raised = '';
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
      case 'sup': case 'superscript': raised = '^'; break;
      case 'sub': case 'subscript': raised = '~'; break;
      case 'link': if (i === firstLink && !linked) url = safeUrl(markAttr(m, 'href')); break;
      case 'wikilink': text = markAttr(m, 'alias') || text; break;
      case 'blockref': text = `^${markAttr(m, 'anchor')}`; break;
      case 'tag': text = `#${markAttr(m, 'name')}`; break;
      case 'valueref': text = markAttr(m, 'fallback'); break;
      default: break;
    }
  }
  let out = code ? mono(text) : esc(text);
  if (raised && !code) out = effect(raised, out);
  for (const w of wraps) out = effect(MARKS[w], out);
  return url === undefined ? out : link(url, out);
}

/** Inline content as Jira markup, counting levels as the plain-text writer does, to MAX_VALUE_DEPTH. */
function inline(nodes, depth = 0, linked = false) {
  if (depth >= MAX_VALUE_DEPTH) return esc(TOO_DEEP);
  if (typeof nodes === 'string' || typeof nodes === 'number') return esc(str(nodes));
  if (Array.isArray(nodes)) {
    const list = unwrap(nodes);
    return braceRims(list, list.map((n) => inline(n, depth + 1, linked))).join('');
  }
  if (!isMap(nodes)) return '';
  const n = nodes;
  const kids = (inLink = linked) => inline(asList(n.children), depth + 1, inLink);
  switch (str(n.type)) {
    case 'text': return leaf(n, linked);
    case 'strong': case 'bold': return effect('*', kids());
    case 'em': case 'italic': return effect('_', kids());
    case 'strike': case 's': case 'strikethrough': return effect('-', kids());
    case 'underline': return effect('+', kids());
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

/* ── blocks ── */

const LEVELS = { h1: 1, h2: 2, h3: 3 };
function levelOf(b) {
  const n = LEVELS[b.type] ?? (typeof b.level === 'string' && /^[0-9]+$/.test(b.level) ? Number(b.level) : b.level);
  return Number.isSafeInteger(n) && n >= 1 && n <= 6 ? n : 2;
}
const isHeading = (b) => isMap(b) && (b.type === 'heading' || Object.hasOwn(LEVELS, b.type));

function heading(b) {
  const t = oneLine(inline(body(b)));
  return t === '' ? '' : `h${levelOf(b)}. ${t}`;
}

// What cannot sit on a list item's line: more than one line, or a line that opens a block.
const BLOCKISH = /\n|^(?:h[1-6]\. |bq\. |\{(?!\{)|\||----|[*#-]+ )/;
// One line an item, * or # for each level; a checklist's box (/) or (x). An item's other blocks
// continue its line after a \\ break when they are one line, else follow the list on their own.
function list(b, c, ordered = b.ordered === true) {
  const prefix = `${c.prefix}${ordered ? '#' : '*'}`;
  const out = [];
  for (const it of asList(b.items)) {
    const box = b.task === true ? (isMap(it) && it.checked === true ? '(/) ' : '(x) ') : '';
    // A (x) or (/) the item's words open with, made of two text runs, shows its ( as written, so it reads as words, not a box.
    const words = oneLine(inline(itemContent(it))).replace(/^\((?=[x/]\))/i, ref);
    let line = `${prefix} ${box}${words}`.trimEnd();
    for (const k of listChildren(it)) {
      const nested = LIST_TYPES.includes(k.type);
      const s = block(k, { ...c, depth: c.depth + 1, prefix: nested ? prefix : '' });
      if (s === '') continue;
      if (nested && /^[*#]/.test(s)) {
        if (line !== '') out.push(line);
        line = s;
      } else if (!BLOCKISH.test(s)) line += ` \\\\ ${s}`;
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

// Jira's panels by tone, as Confluence's: {note} is the yellow caution, {warning} the red one.
const PANELS = { info: 'info', neutral: 'info', peace: 'info', success: 'tip', warning: 'note', danger: 'warning', loss: 'warning' };
// The panel with the callout's title as title=, its content, then every block of its body.
function callout(b, c) {
  const name = PANELS[calloutTone(b.tone)];
  const title = param(nonblank(b.title));
  const inner = join([para(inline(body(b))), blocks(isMap(b.slots) ? asList(b.slots.body) : [], c)]);
  return join([`{${name}${title && `:title=${title}`}}`, inner, `{${name}}`], '\n');
}

// The {code} macro's languages, by what a code block calls its language; another is {noformat}.
const LANGUAGES = {
  actionscript: 'actionscript', ada: 'ada', applescript: 'applescript', bash: 'bash', sh: 'bash', shell: 'bash', zsh: 'bash', c: 'c', 'c#': 'c#', cs: 'c#', csharp: 'c#',
  'c++': 'cpp', cpp: 'cpp', css: 'css', erlang: 'erlang', go: 'go', groovy: 'groovy', haskell: 'haskell', html: 'html', java: 'java', javascript: 'javascript', js: 'javascript',
  jsx: 'javascript', json: 'json', kotlin: 'kotlin', lua: 'lua', objc: 'objc', perl: 'perl', php: 'php', py: 'python', python: 'python', r: 'r', rb: 'ruby', ruby: 'ruby',
  rust: 'rust', scala: 'scala', sql: 'sql', swift: 'swift', ts: 'typescript', tsx: 'typescript', typescript: 'typescript', vb: 'visualbasic', xml: 'xml', yaml: 'yaml', yml: 'yaml',
};
// The source as written in the one macro that cannot end early: {code:lang}, else {noformat}, else {code}.
// Its line ends at its end are dropped by one walk back from the end: /\n+$/ started again at each
// line end of a run that stops before the code does, so a long one took its square.
function code(source, lang) {
  const all = str(source);
  let end = all.length;
  while (end > 0 && all.charCodeAt(end - 1) === 10) end--;
  const src = all.slice(0, end);
  if (src.trim() === '') return '';
  const l = str(lang).trim().toLowerCase();
  const fits = (m) => !new RegExp(`\\{${m}`, 'i').test(src);
  if (Object.hasOwn(LANGUAGES, l) && fits('code')) return `{code:${LANGUAGES[l]}}\n${src}\n{code}`;
  if (fits('noformat')) return `{noformat}\n${src}\n{noformat}`;
  if (fits('code')) return `{code}\n${src}\n{code}`;
  return lines(esc(src));
}

// Jira has no math: a displayed equation is its TeX in {noformat}, an inline one in {{ }}.
const inlineMath = (tex) => `{{${esc(oneLine(tex))}}}`;
function equation(b) {
  const tex = str(b.tex).trim();
  if (tex === '') return '';
  return b.display === true && !/\{noformat/i.test(tex) ? `{noformat}\n${tex}\n{noformat}` : inlineMath(tex);
}

function quote(b, cite = nonblank(fieldOf(b, 'cite'))) {
  const t = para(inline(body(b)));
  if (t === '' && !cite) return '';
  // The cite its own paragraph after a blank line, as fromJira reads a cite: else it joins the words.
  return join(['{quote}', join([t, cite && `— ${esc(oneLine(cite))}`]), '{quote}'], '\n');
}

// !url|alt=…! with its size; with a caption, the caption in italics under it. An unsafe address is its words only.
function image(b, caption = '') {
  const src = str(b.src).trim();
  const url = src === '' ? null : safeImageUrl(src);
  const alt = oneLine(str(b.alt));
  const cap = oneLine(str(caption));
  if (url === null) return lines(esc([alt, cap].filter(Boolean).join('\n\n')));
  const size = ['width', 'height'].filter((k) => /^\d+$/.test(str(b[k]).trim()) && Number(str(b[k])) > 0).map((k) => `${k}=${str(b[k]).trim()}`);
  const opts = [alt && `alt=${param(alt)}`, ...size].filter(Boolean).join(', ');
  // encodeURIComponent leaves a ! as it is, which would end the !url! early: it is %21.
  return join([`!${urlEsc(url).replace(/!/g, '%21')}${opts && `|${opts}`}!`, cap && effect('_', esc(cap))], '\n');
}

function figure(b, c) {
  if (isMap(b.child) && b.child.type === 'image') return image(b.child, str(b.caption));
  const caption = esc(oneLine(str(b.caption)));
  return join([isMap(b.child) ? blocks([b.child], c) : '', caption && effect('_', caption)]);
}

// ||head||cells|| then |cells|, one row a line; an empty cell holds a space, as || would make a head.
function table(b) {
  const parts = tableParts(b);
  if (parts === null) return fallback(b);
  const { head, cells, n } = parts;
  if (n === 0) return '';
  const row = (r, bar) => `${bar}${Array.from({ length: n }, (_, j) => oneLine(inline(cellContent(r[j] ?? ''))) || ' ').join(bar)}${bar}`;
  return [...(head.length ? [row(head, '||')] : []), ...cells.map((r) => row(r, '|'))].join('\n');
}

// The notes as a # list, which Jira numbers itself: an empty note keeps its place with a dash.
const noteList = (notes) => (notes.some(Boolean) ? notes.map((t) => `# ${t ? esc(t) : '—'}`).join('\n') : '');
const notesOf = (b) => asList(b.notes).map((note) => (isMap(note) ? oneLine(str(note.text)) : ''));
// The doc's notes are written at its end; another footnote block's notes are written in place.
const footnote = (b, c) => (b === c.notesBlock ? '' : noteList(notesOf(b)));

// Another block: its plain text as paragraphs, each equation in it kept as its TeX in {{ }}.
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
  // Each code tab its label in bold over its code; a diff its file and language over its own.
  'code-tabs': (b) => join(asList(b.tabs).filter(isMap).map((t) => join([bold(t.label), code(str(itemOf(t, 'code-tabs.tabs[]', 'value')), t.language || t.lang)]))),
  diff: (b) => join([lines(esc([str(b.file).trim(), str(b.lang).trim()].filter(Boolean).join(' · '))), code(str(b.diff), 'diff')]),
  terminal: (b, c) => join([bold(b.title), blocks(asList(fieldOf(b, 'children')), c), lines(esc(str(b.footer)))]),
  equation,
  expandable: (b, c) => join([bold(b.summary), blocks(asList(fieldOf(b, 'blocks')), c)]),
  // Each tab its label in bold over its blocks, so a heading in a tab stays a heading.
  tabs: (b, c) => join(asList(b.tabs).filter(isMap).map((t) => join([bold(t.label), blocks(asList(t.blocks), c)]))),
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

/** Blocks one level below the context's, out of any list. */
const blocks = (list, c) => join(asList(list).map((b) => block(b, { ...c, depth: c.depth + 1, prefix: '' })));

/**
 * The document as Jira wiki markup: the title as a bold lead line (a doc whose first block is a
 * heading saying it has none), then the blocks, then the doc's footnotes as a numbered list.
 */
export function toJira(doc) {
  const all = Array.isArray(doc) ? doc : isMap(doc) && Array.isArray(doc.blocks) ? doc.blocks : [];
  const named = isMap(doc) && !Array.isArray(doc) ? oneLine(nonblank(doc.title)) : '';
  const first = all.find(isMap);
  const said = isHeading(first) && oneLine(inlineText(body(first))) === named;
  const notesBlock = all.find((b) => isMap(b) && b.type === 'footnote');
  const c = { depth: 0, prefix: '', notesBlock };
  const out = join([named && !said ? bold(named) : '', ...all.map((b) => block(b, c)), notesBlock ? noteList(notesOf(notesBlock)) : '']);
  return out === '' ? '' : `${out}\n`;
}
