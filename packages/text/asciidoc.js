// SPDX-License-Identifier: Apache-2.0
// toAsciiDoc: a PortableDoc document as AsciiDoc, for Asciidoctor and Antora. Each field is read
// as the plain-text writer reads it, as toMan does, so the word test (writers-keep-words.test.mjs)
// holds this writer to the same words. A character AsciiDoc reads as markup in text is written
// as its character reference (&#42; for *), which Asciidoctor shows as the character; a line
// that would open a block (. - = / : ' 1. NOTE:) gets its first character so too. No passthrough
// is needed. Delimited blocks nest by length: each level is one = longer.

import { MAX_VALUE_DEPTH } from '@portable-doc/validate';
import { codeValue, inlineText, leafValue, objectText } from './inline.js';
import { LIST_TYPES, body, codeSource } from './blocks-prose.js';
import { fieldOf, itemOf } from './read-aliases.js';
import { MAX_DEPTH, TOO_DEEP, asList, isMap, nonblank, safeUrl, str } from './util.js';
import { cellContent, heldText, itemContent, listChildren, tableParts } from './confluence.js';

const ref = (c) => `&#${c.codePointAt(0)};`;
// Markup characters, and the replacements Asciidoctor makes of -- ... (C) (R) (TM) :: ;; and ((.
const esc = (s) => str(s).replace(/[\\`*_#^~+[\]{}<>&|]/g, ref).replace(/--|\.\.\.|::|;;|\(\(|\((?=(?:C|R|TM)\))/g, (m) => m.slice(0, -1) + ref(m.at(-1)));
// A line that would open a block, a list item or an admonition: its first character as a reference.
const lineStart = (l) =>
  l
    .replace(/^[.\-=/:']/, ref)
    .replace(/^(\d+|[A-Za-z]|[ivxIVX]+)([.)])(?=\s|$)/, (_, n, m) => n + ref(m))
    .replace(/^(NOTE|TIP|IMPORTANT|WARNING|CAUTION):/, (_, label) => label + ref(':'));
const oneLine = (s) => s.replace(/\s+/g, ' ').trim();
// Lines of text: trimmed (a leading space makes a literal block), blank ones dropped, each start made safe.
const text = (s) => s.split('\n').map((l) => l.trim()).filter(Boolean).map(lineStart).join('\n');
const join = (parts) => parts.filter((p) => p !== '').join('\n\n');
const paras = (s) => join(s.split(/\n[ \t]*\n\s*/).map(text));
// Marks around the words, the spaces outside them, so ** never opens a line as a list item would.
const wrap = (m, s) => (s.trim() === '' ? s : s.replace(/^(\s*)([\s\S]*?)(\s*)$/, (_, a, w, z) => `${a}${m}${w}${m}${z}`));
const strike = (s) => wrap('##', s).replace('##', '[.line-through]##');
const ID = /^[A-Za-z_:][\w:.-]*$/;
// An address as a macro target: no space or bracket in it.
const target = (url) => url.replace(/[\s[\]"<>]/g, (c) => encodeURIComponent(c));

/* ── inline: the plain-text writer's leaves (inline.js flatten), each in AsciiDoc ── */

let notes = null; // the doc's footnotes while it is written: number → [text, placed]

const markName = (m) => (typeof m === 'string' ? m : isMap(m) ? str(m.type) : '');
const markAttr = (m, k) => (isMap(m) ? str((isMap(m.attrs) ? m.attrs[k] : undefined) ?? m[k]) : '');
const unwrap = (nodes) => nodes.flatMap((n) => (isMap(n) && Array.isArray(n.content) && n.content.length ? n.content : [n]));
// An anchor in the doc as <<id,words>>; another address as link:url[words], = in the words too.
function href(url, label) {
  if (url === null) return label;
  if (/^#./.test(url) && ID.test(url.slice(1))) return `<<${url.slice(1)}${label.trim() ? `,${label}` : ''}>>`;
  return `link:${target(url)}[${label.replace(/=/g, ref)}]`;
}
// Text, each [n] the doc has a footnote for written as footnote:[its text].
function noted(t) {
  if (!notes?.size) return esc(t);
  return t.split(/(\[\d+\])/).map((part, i) => {
    const note = i % 2 ? notes.get(part) : undefined;
    if (!note) return esc(part);
    note[1] = true;
    return `footnote:[${esc(note[0])}]`;
  }).join('');
}

function leaf(n, linked) {
  let t = leafValue(n);
  let url;
  const marks = [];
  const raw = asList(n.marks);
  const firstLink = raw.findIndex((m) => markName(m) === 'link');
  for (let i = raw.length - 1; i >= 0; i--) {
    const m = raw[i];
    switch (markName(m)) {
      case 'bold': case 'strong': marks.push('**'); break;
      case 'italic': case 'em': case 'underline': marks.push('__'); break;
      case 'strike': case 's': case 'strikethrough': marks.push('strike'); break;
      case 'code': marks.push('``'); break;
      case 'link': if (i === firstLink && !linked) url = safeUrl(markAttr(m, 'href')); break;
      case 'wikilink': t = markAttr(m, 'alias') || t; break;
      case 'blockref': t = `^${markAttr(m, 'anchor')}`; break;
      case 'tag': t = `#${markAttr(m, 'name')}`; break;
      case 'valueref': t = markAttr(m, 'fallback'); break;
      default: break;
    }
  }
  let out = marks.includes('``') || linked || url !== undefined ? esc(t) : noted(t);
  for (const m of new Set(marks)) out = m === 'strike' ? strike(out) : wrap(m, out);
  return url === undefined ? out : href(url, out);
}

/** Inline content as AsciiDoc, counting levels as the plain-text writer does, to MAX_VALUE_DEPTH. */
function inline(nodes, depth = 0, linked = false) {
  if (depth >= MAX_VALUE_DEPTH) return esc(TOO_DEEP);
  if (typeof nodes === 'string' || typeof nodes === 'number') return noted(str(nodes));
  if (Array.isArray(nodes)) return unwrap(nodes).map((n) => inline(n, depth + 1, linked)).join('');
  if (!isMap(nodes)) return '';
  const n = nodes;
  const kids = (inLink = linked) => inline(asList(n.children), depth + 1, inLink);
  switch (str(n.type)) {
    case 'text': return leaf(n, linked);
    case 'strong': case 'bold': return wrap('**', kids());
    case 'em': case 'italic': case 'underline': return wrap('__', kids());
    case 'strike': case 's': case 'strikethrough': return strike(kids());
    case 'code': return wrap('``', esc(codeValue(n)));
    case 'link': return linked ? kids() : href(safeUrl(str(n.href)), kids(true));
    case 'wikilink': return esc((str(n.alias) || inlineText(n.children) || str(n.target)).trim());
    case 'blockref': return esc(`^${str(n.anchor)}`);
    case 'tag': return esc(`#${str(n.name)}`);
    case 'chip': return esc([str(n.text), str(n.note)].filter(Boolean).join(' — '));
    case 'valueref': return esc(typeof n.resolved === 'string' && n.resolved !== '' ? n.resolved : str(n.fallback));
    default: return asList(n.children).length || 'content' in n ? kids() : esc(objectText(n));
  }
}

/* ── blocks ── */

const FIXED = { h1: 1, h2: 2, h3: 3 };
function heading(b, fixed) {
  const n = fixed ?? (typeof b.level === 'string' && /^[0-9]+$/.test(b.level) ? Number(b.level) : b.level);
  const level = Number.isSafeInteger(n) && n >= 1 && n <= 6 ? n : 2;
  const t = oneLine(inline(body(b)));
  if (t === '') return '';
  const id = typeof b.id === 'string' && ID.test(b.id) ? `[[${b.id}]]\n` : '';
  // A run of = closing the line would be read as the heading's closing marks.
  return `${id}${'='.repeat(Math.min(level + 1, 6))} ${t.replace(/(\s)(=+)$/, (_, sp, run) => sp + run.replace(/=/g, ref))}`;
}

// A block title (.Title) or nothing: its first character safe, as a line's is.
const title = (s) => (oneLine(s) === '' ? '' : `.${oneLine(s).replace(/^[.\s]/, ref)}`);
// A delimited block: its title, its attribute line, and its content between delimiters one longer at each level.
const delimited = (c, mark, attrs, inner, head = '') => [head, attrs, mark.repeat(4 + c.depth), inner, mark.repeat(4 + c.depth)].filter(Boolean).join('\n');

// Items marked by count (* ** ***, . .. ...), a checklist's as * [x]; nested lists under their item,
// other blocks an item holds attached with +.
function list(b, c, ordered = b.ordered === true) {
  const level = (c.level ?? 0) + 1;
  const task = b.task === true;
  const mark = (task || !ordered ? '*' : '.').repeat(level);
  const start = ordered && !task && Number.isInteger(b.start) && b.start !== 1 ? `[start=${b.start}]\n` : '';
  const item = (it) => {
    const box = task ? (isMap(it) && it.checked === true ? '[x] ' : '[ ] ') : '';
    const words = oneLine(inline(itemContent(it)));
    const kids = listChildren(it).map((k) => {
      const out = block(k, { depth: c.depth + 1, level });
      return out === '' || /^(\[start=-?\d+\]\n)?[*.]+ /.test(out) ? out : `+\n${out}`;
    });
    return [`${mark} ${box}${words || '{empty}'}`, ...kids.filter(Boolean)].join('\n');
  };
  const items = asList(b.items);
  return items.length ? start + items.map(item).join('\n') : '';
}

// An admonition: NOTE: and its content when that is all, else a delimited ==== block with its title and body.
const LABELS = { info: 'NOTE', neutral: 'NOTE', peace: 'NOTE', note: 'NOTE', success: 'TIP', tip: 'TIP', warning: 'WARNING', danger: 'CAUTION', loss: 'CAUTION', caution: 'CAUTION', important: 'IMPORTANT' };
function callout(b, c) {
  const label = LABELS[str(b.tone).trim().toLowerCase()] ?? 'NOTE';
  const content = paras(inline(body(b)));
  const rest = blocks(isMap(b.slots) ? asList(b.slots.body) : [], c);
  const head = title(esc(nonblank(b.title)));
  if (!head && !rest && content !== '' && !content.includes('\n\n')) return `${label}: ${content}`;
  return delimited(c, '=', `[${label}]`, join([content, rest]), head);
}

// A source block: its delimiter longer than any line of dashes in the code; callouts (<1>) off where it holds one.
function source(src, lang = '') {
  const s = src.replace(/\n+$/, '');
  if (s.trim() === '') return '';
  const longest = Math.max(3, ...(s.match(/^-{4,}[ \t\r]*$/gm) ?? []).map((l) => l.trim().length));
  const name = str(lang).trim().split(/\s/)[0].replace(/[^\w+#.-]/g, '');
  const subs = /<(?:!--)?\d+(?:--)?>/.test(s) ? ',subs="-callouts"' : '';
  return `[source${name ? `,${name}` : ''}${subs}]\n${'-'.repeat(longest + 1)}\n${s}\n${'-'.repeat(longest + 1)}`;
}

const stem = (tex) => `stem:[${tex.replace(/\]/g, '\\]')}]`;
function equation(b) {
  const tex = str(b.tex).trim();
  if (tex === '') return '';
  return b.display === true ? `[stem]\n++++\n${tex}\n++++` : stem(tex);
}

function quote(b, cite = nonblank(fieldOf(b, 'cite'))) {
  const t = paras(inline(body(b)));
  if (t === '') return cite ? text(esc(`— ${cite}`)) : '';
  return `[quote${cite ? `,"${esc(oneLine(cite)).replace(/"/g, ref)}"` : ''}]\n____\n${t}\n____`;
}

function image(b) {
  const src = str(b.src).trim();
  const url = safeUrl(src) ?? (/^[a-z][a-z0-9+.-]*:/i.test(src) || src.startsWith('//') ? null : src);
  const alt = oneLine(str(b.alt));
  if (url === null || url === '') return text(esc(alt));
  const size = ['width', 'height'].map((k) => (Number.isFinite(Number(b[k])) && Number(b[k]) > 0 ? String(Number(b[k])) : ''));
  const attrs = [`"${esc(alt).replace(/"/g, ref)}"`, ...size].join(',').replace(/,+$/, '');
  return `image::${target(url)}[${attrs === '""' ? '' : attrs}]`;
}

// |=== with [cols] (a num column right-aligned) and a header row when the table has one.
function table(b, c) {
  const parts = tableParts(b);
  if (parts === null) return fallback(b, c);
  const { head, cells, n } = parts;
  if (n === 0) return '';
  const align = (j) => {
    const k = [asList(b.cols)[j], asList(b.columns)[j]].find(isMap) ?? {};
    return k.type === 'num' || k.align === 'right' ? '>' : k.align === 'center' ? '^' : '';
  };
  const row = (r) => Array.from({ length: n }, (_, j) => `|${oneLine(inline(cellContent(r[j] ?? '')))}`).join(' ');
  const opts = `[cols="${Array.from({ length: n }, (_, j) => `${align(j)}1`).join(',')}"${head.length ? ',options="header"' : ''}]`;
  return [opts, '|===', ...(head.length ? [row(head), ''] : []), ...cells.map(row), '|==='].join('\n');
}

// The notes no marker in the text took, each with its number.
const footnote = (b) => join(asList(b.notes).map((note, i) => [`[${i + 1}]`, isMap(note) ? oneLine(str(note.text)) : '']).filter(([k, t]) => t !== '' && !notes?.get(k)?.[1]).map(([k, t]) => text(esc(`${k} ${t}`))));

// Another block: its plain text as paragraphs, each equation in it as stem:[TeX].
const fallback = (b) => heldText(b, (t) => paras(esc(t)), (tex) => stem(tex));

const HANDLERS = {
  heading: (b) => heading(b),
  h1: (b) => heading(b, 1),
  h2: (b) => heading(b, 2),
  h3: (b) => heading(b, 3),
  paragraph: (b) => paras(inline(body(b))),
  ingress: (b) => paras(inline(body(b))),
  eyebrow: (b) => paras(inline(body(b))),
  blockquote: (b) => quote(b),
  quote: (b) => quote(b),
  pullquote: (b) => quote(b, ''),
  ...Object.fromEntries(LIST_TYPES.map((t) => [t, (b, c) => list(b, c, b.ordered === true || t === 'ordered-list' || t === 'numbered_list')])),
  callout,
  code: (b) => source(codeSource(b), fieldOf(b, 'lang')),
  // Each code tab its label as the block's title; a diff its file and language over its lines.
  'code-tabs': (b) => join(asList(b.tabs).filter(isMap).map((t) => {
    const code = source(codeSource({ type: 'code', value: itemOf(t, 'code-tabs.tabs[]', 'value') }), t.language);
    const head = title(esc(str(t.label)));
    return code && head ? `${head}\n${code}` : code;
  })),
  diff: (b) => join([text(esc([str(b.file).trim(), str(b.lang).trim()].filter(Boolean).join(' · '))), source(str(b.diff), 'diff')]),
  terminal: (b, c) => join([nonblank(b.title) && text(`**${esc(oneLine(str(b.title)))}**`), blocks(asList(fieldOf(b, 'children')), c), paras(esc(str(b.footer)))]),
  equation,
  // Collapsible, as Asciidoctor writes <details>.
  expandable: (b, c) => delimited(c, '=', '[%collapsible]', blocks(asList(fieldOf(b, 'blocks')), c), title(esc(str(b.summary)))),
  image,
  // An image's caption as its .Title; another block's in italics under it.
  figure: (b, c) => {
    const child = isMap(b.child) ? blocks([b.child], c) : '';
    const caption = oneLine(esc(str(b.caption)));
    return child.startsWith('image::') && caption ? `${title(caption)}\n${child}` : join([child, caption && text(wrap('__', caption))]);
  },
  table,
  footnote,
  divider: () => "'''",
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

/** Blocks one level below the context's; two lists in a row parted by //-, so AsciiDoc does not join them. */
function blocks(list, c) {
  const inner = { depth: c.depth + 1, level: 0 };
  const isList = (b) => isMap(b) && LIST_TYPES.includes(b.type);
  const all = asList(list);
  return join(all.map((b, i) => ((out) => (out && i && isList(b) && isList(all[i - 1]) ? `//-\n${out}` : out))(block(b, inner))));
}

/**
 * The document as AsciiDoc: `= title` and `:lang:` from the doc when it has them, then its blocks.
 * Headings are == to ======, with [[id]]; lists nest by marker count; code is [source,lang];
 * tables |===; callouts NOTE:, TIP:, WARNING:, CAUTION: or IMPORTANT:; equations stem.
 */
export function toAsciiDoc(doc) {
  const all = Array.isArray(doc) ? doc : isMap(doc) && Array.isArray(doc.blocks) ? doc.blocks : [];
  const meta = isMap(doc) && isMap(doc.meta) ? doc.meta : {};
  const name = isMap(doc) ? oneLine(nonblank(doc.title)) : '';
  const lang = [meta.lang, isMap(doc) ? doc.lang : ''].map(str).find((l) => /^[A-Za-z]{2,3}(?:-[A-Za-z0-9]+)*$/.test(l)) ?? '';
  notes = new Map(all.filter((b) => isMap(b) && b.type === 'footnote').flatMap((b) => asList(b.notes).map((note, i) => [`[${i + 1}]`, [isMap(note) ? oneLine(str(note.text)) : '', false]])).filter(([, [t]]) => t !== ''));
  try {
    const header = [name && `= ${esc(name)}`, lang && `:lang: ${lang}`].filter(Boolean).join('\n');
    const out = join([header, blocks(all, { depth: -1 })]);
    return out === '' ? '' : `${out}\n`;
  } finally {
    notes = null;
  }
}
