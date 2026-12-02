// SPDX-License-Identifier: Apache-2.0
// toRst: a PortableDoc document as reStructuredText, the markup Sphinx and docutils read. Each
// field is read as the plain-text writer reads it, as toMan and toConfluence do, so the word test
// (writers-keep-words.test.mjs) holds this writer to the same words. Text is escaped where rst
// would read it as markup: \ * ` | everywhere, _ at a word's edge, and a line that would open a
// list, a directive, a field, a table or a title. Inline markup cannot nest in rst: a mark inside
// another (bold in a link) is written as its words, and the `lost` option is told so.

import { MAX_VALUE_DEPTH } from '@portable-doc/validate';
import { codeValue, inlineText, leafValue, objectText } from './inline.js';
import { LIST_TYPES, body, codeSource } from './blocks-prose.js';
import { fieldOf, itemOf } from './read-aliases.js';
import { MAX_DEPTH, TOO_DEEP, asList, isMap, nonblank, safeUrl, str, width } from './util.js';
import { cellContent, heldText, itemContent, listChildren, tableParts } from './confluence.js';

/* ── escapes ── */

const WORD = /[\p{L}\p{N}]/u;
/** Text as rst shows it: \ * ` | escaped, and _ unless it sits between two letters or digits. */
function esc(s) {
  const t = str(s);
  return t.replace(/[\\`*|_]/g, (ch, i) => (ch !== '_' || !WORD.test(t[i - 1] ?? '') || !WORD.test(t[i + 1] ?? '') ? `\\${ch}` : ch));
}
// A line rst would read as other than text: a comment or directive (..), a bullet, an enumerator
// (1. a) #. (i)), a field (:name:), an option (-a --all /a), a doctest (>>>), a table border (+-),
// a box ([x]), or a run of one punctuation mark (a title's underline or a transition).
const LEAD = /^(?:\.\.(?:\s|$)|[-+*•‣⁃](?:\s|$)|(?:\d+|#|[A-Za-z]|[IVXLCDMivxlcdm]+)[.)](?:\s|$)|\((?:\d+|#|[A-Za-z]|[IVXLCDMivxlcdm]+)\)(?:\s|$)|:[^`]*:(?:\s|$)|>>>|--?[\p{L}\p{N}]|\/[\p{L}\p{N}]|\+[-=]|\[[ xX]\](?:\s|$)|([!-/:-@[-\x60{-~])\1*\s*$)/u;
const lead = (line) => (LEAD.test(line) ? `\\${line}` : line);
const oneLine = (s) => s.replace(/\s+/g, ' ').trim();
// Every line end a reader splits at: docutils splits as Python's splitlines does.
const BREAK = /(\r\n|[\n\r\v\f\x1c-\x1e\x85\u2028\u2029])/;
/** Each line that holds anything moved right by n spaces, line ends kept as written. */
const indent = (s, n) => s.split(BREAK).map((part, i) => (i % 2 === 1 || part === '' ? part : ' '.repeat(n) + part)).join('');
const join = (parts, sep = '\n\n') => parts.filter((p) => p !== '').join(sep);
// Filled text: paragraphs at blank lines, each line trimmed and guarded, and a paragraph's closing
// :: (which would open a literal block) escaped.
const para = (s) => join(s.split(/\n[ \t]*\n\s*/).map((p) => p.split('\n').map((l) => l.trim()).filter(Boolean).map(lead).join('\n').replace(/::$/, ':\\:')));
const strong = (s) => (s.trim() === '' ? '' : `**${s.trim()}**`);

/* ── inline: the plain-text writer's leaves (inline.js flatten), each run in rst ── */

const markName = (m) => (typeof m === 'string' ? m : isMap(m) ? str(m.type) : '');
const markAttr = (m, k) => (isMap(m) ? str((isMap(m.attrs) ? m.attrs[k] : undefined) ?? m[k]) : '');
const unwrap = (nodes) => nodes.flatMap((n) => (isMap(n) && Array.isArray(n.content) && n.content.length ? n.content : [n]));
const PLAIN = Object.freeze({ b: false, i: false, c: false, url: undefined });
const leafOf = (t, marks) => ({ ...marks, t });

function textLeaf(n, marks) {
  let t = leafValue(n);
  const m = { ...marks };
  const raw = asList(n.marks);
  const firstLink = raw.findIndex((x) => markName(x) === 'link');
  // Last to first, as the plain-text writer reads them: the first mark that replaces the text wins.
  for (let i = raw.length - 1; i >= 0; i--) {
    const x = raw[i];
    switch (markName(x)) {
      case 'bold': case 'strong': m.b = true; break;
      case 'italic': case 'em': case 'underline': m.i = true; break;
      case 'code': m.c = true; break;
      case 'link': if (i === firstLink && m.url === undefined) m.url = safeUrl(markAttr(x, 'href')); break;
      case 'wikilink': t = markAttr(x, 'alias') || t; break;
      case 'blockref': t = `^${markAttr(x, 'anchor')}`; break;
      case 'tag': t = `#${markAttr(x, 'name')}`; break;
      case 'valueref': t = markAttr(x, 'fallback'); break;
      default: break;
    }
  }
  return leafOf(t, m);
}

/** Inline content as leaves, counting levels as the plain-text writer does, to MAX_VALUE_DEPTH. */
function collect(nodes, out, depth, marks) {
  if (depth >= MAX_VALUE_DEPTH) return void out.push(leafOf(TOO_DEEP, marks));
  if (typeof nodes === 'string' || typeof nodes === 'number') return void out.push(leafOf(str(nodes), marks));
  if (Array.isArray(nodes)) {
    for (const n of unwrap(nodes)) collect(n, out, depth + 1, marks);
    return;
  }
  if (!isMap(nodes)) return;
  const n = nodes;
  const kids = (m = marks) => collect(asList(n.children), out, depth + 1, m);
  switch (str(n.type)) {
    case 'text': return void out.push(textLeaf(n, marks));
    case 'strong': case 'bold': return kids({ ...marks, b: true });
    case 'em': case 'italic': case 'underline': return kids({ ...marks, i: true });
    case 'code': return void out.push(leafOf(codeValue(n), { ...marks, c: true }));
    case 'link': return kids(marks.url === undefined ? { ...marks, url: safeUrl(str(n.href)) } : marks);
    case 'wikilink': return void out.push(leafOf((str(n.alias) || inlineText(n.children) || str(n.target)).trim(), marks));
    case 'blockref': return void out.push(leafOf(`^${str(n.anchor)}`, marks));
    case 'tag': return void out.push(leafOf(`#${str(n.name)}`, marks));
    case 'chip': return void out.push(leafOf([str(n.text), str(n.note)].filter(Boolean).join(' — '), marks));
    case 'valueref': return void out.push(leafOf(typeof n.resolved === 'string' && n.resolved !== '' ? n.resolved : str(n.fallback), marks));
    default: return asList(n.children).length || 'content' in n ? kids() : void out.push(leafOf(objectText(n), marks));
  }
}

// What may stand right before inline markup and right after it, so rst reads it as markup; other
// characters get an escaped space (\ ), which rst shows as nothing.
const BEFORE = /[\s\-:/'"<([{]/;
const AFTER = /[\s\-.,:;!?\\/'")\]}>]/;
const uri = (url) => url.replace(/\s/g, '%20').replace(/[<>`\\]/g, '\\$&');

/** One run of leaves with the same marks: { lead, core, trail, markup }. */
function run(r, c) {
  const core = r.t.trim();
  const pre = core === '' ? r.t : r.t.slice(0, r.t.length - r.t.trimStart().length);
  const post = core === '' ? '' : r.t.slice(r.t.trimEnd().length);
  if (r.raw !== undefined) return { lead: '', core: r.raw, trail: '', markup: true };
  const plain = { lead: '', core: esc(r.t), trail: '', markup: false };
  if (typeof r.url === 'string') {
    if (r.b || r.i || r.c) c.st.lost.push({ path: c.st.path, reason: 'reStructuredText cannot mark words inside a link; they are written plain' });
    const words = esc(oneLine(core)).replace(/[<>]/g, '\\$&');
    if (r.url.startsWith('#')) return c.st.labels.has(r.url.slice(1)) && words !== '' ? { lead: pre, core: `:ref:\`${words} <${r.url.slice(1)}>\``, trail: post, markup: true } : plain;
    return { lead: pre, core: words === '' ? `\`<${uri(r.url)}>\`__` : `\`${words} <${uri(r.url)}>\`__`, trail: post, markup: true };
  }
  if (core === '' || !(r.b || r.i || r.c)) return plain;
  if (Number(r.b) + Number(r.i) + Number(r.c) > 1) c.st.lost.push({ path: c.st.path, reason: 'reStructuredText cannot nest bold, italic and code; the outer mark is kept' });
  if (r.c) {
    const code = oneLine(core);
    // An inline literal cannot hold `` or open or close on a backtick: such code is written as words.
    if (code.includes('``') || code.startsWith('`') || code.endsWith('`')) {
      c.st.lost.push({ path: c.st.path, reason: 'inline code holding backticks is written as words' });
      return plain;
    }
    return { lead: pre, core: `\`\`${code}\`\``, trail: post, markup: true };
  }
  const mark = r.b ? '**' : '*';
  return { lead: pre, core: `${mark}${oneLine(esc(core))}${mark}`, trail: post, markup: true };
}

/** Inline content as rst: runs of one mark each, a [n] footnote marker as a reference to its note. */
function inline(nodes, c) {
  const leaves = [];
  collect(nodes, leaves, 0, PLAIN);
  const split = [];
  for (const l of leaves) {
    if (c.st.marks.size === 0 || l.c || l.url !== undefined || !/\[\d+\]/.test(l.t)) {
      split.push(l);
      continue;
    }
    l.t.split(/(\[\d+\])/).forEach((part, i) => {
      const label = i % 2 === 1 ? c.st.marks.get(Number(part.slice(1, -1))) : undefined;
      split.push(label === undefined ? { ...l, t: part } : { ...l, t: '', raw: `[#${label}]_` });
    });
  }
  const runs = [];
  for (const l of split) {
    const last = runs.at(-1);
    if (l.raw === undefined && last && last.raw === undefined && last.b === l.b && last.i === l.i && last.c === l.c && last.url === l.url) last.t += l.t;
    else runs.push({ ...l });
  }
  let out = '';
  let open = false;
  for (const r of runs) {
    const { lead: before, core, trail, markup } = run(r, c);
    if (!markup) {
      if (open && core !== '' && !AFTER.test(core[0])) out += '\\ ';
      out += core;
      if (core !== '') open = false;
      continue;
    }
    out += before;
    if (out !== '' && !BEFORE.test(out.at(-1))) out += '\\ ';
    out += core + trail;
    open = trail === '';
  }
  return out.replace(/\r\n?/g, '\n');
}

/* ── blocks ── */

const levelOf = (b, fixed) => {
  const n = fixed ?? (typeof b.level === 'string' && /^[0-9]+$/.test(b.level) ? Number(b.level) : b.level);
  return Number.isSafeInteger(n) && n >= 1 && n <= 6 ? n : 2;
};
const FIXED = { h1: 1, h2: 2, h3: 3 };
const isHeading = (b) => isMap(b) && (b.type === 'heading' || Object.hasOwn(FIXED, b.type));
// A title's underline by how many headings above it are open: = - ~ ^ " ', each section one below the last.
const ADORN = ['=', '-', '~', '^', '"', "'"];
// An id rst can name as a label, bare when it is one simple word, else in backquotes.
const SIMPLE = /^[\p{L}\p{N}]+(?:[-_.+][\p{L}\p{N}]+)*$/u;
const labelled = (id) => id !== '' && !/[`<>\\\n\r]/.test(id) && !/^_|:$/.test(id);

function label(b, c) {
  const id = nonblank(b.id);
  const key = id.toLowerCase().replace(/\s+/g, ' ');
  if (!labelled(id) || c.st.written.has(key)) return '';
  c.st.written.add(key);
  return SIMPLE.test(id) ? `.. _${id}:` : `.. _\`${id}\`:`;
}

// A heading at the top is a section title, its underline by the headings open above it, so no
// level is skipped; one inside another block is a rubric, as rst has no sections there.
function heading(b, c, fixed) {
  const text = oneLine(inline(body(b), c));
  const target = label(b, c);
  if (text === '') return target;
  if (c.depth > 0) return join([target, `.. rubric:: ${text}`]);
  const open = c.st.sections;
  const n = levelOf(b, fixed);
  while (open.length && open.at(-1) >= n) open.pop();
  open.push(n);
  const line = lead(text);
  return join([target, `${line}\n${ADORN[Math.min(open.length, ADORN.length) - 1].repeat(width(line))}`]);
}

function list(b, c, ordered) {
  const task = b.task === true;
  const start = ordered && Number.isInteger(b.start) ? b.start : 1;
  const items = asList(b.items).map((it, i) => {
    const mark = task || !ordered ? '-' : start === 1 ? '#.' : `${start + i}.`;
    const box = task ? (isMap(it) && it.checked === true ? '[x] ' : '[ ] ') : '';
    const text = para(inline(itemContent(it), c));
    const kids = blocks(listChildren(it), c);
    const col = mark.length + 1;
    const [first = '', ...rest] = text.split('\n');
    const head = `${mark} ${box}${first}`.trimEnd();
    return { out: join([join([head, indent(rest.join('\n'), col)], '\n'), kids && indent(kids, col)]), loose: kids !== '' };
  });
  // A blank line around an item holding a nested list or another block, as rst needs.
  return items.map(({ out, loose }, i) => (i === 0 ? out : `${loose || items[i - 1].loose ? '\n\n' : '\n'}${out}`)).join('');
}

const TONES = { note: 'note', info: 'note', tip: 'tip', success: 'tip', hint: 'tip', warning: 'warning', warn: 'warning', caution: 'warning', danger: 'danger', error: 'danger', important: 'important' };

// The admonition its tone names (note when none does): the title in bold, the content, then every
// block of the body. Written even when all are empty, so each part's words are in the whole once.
function callout(b, c) {
  const kind = TONES[str(b.tone).trim().toLowerCase()] ?? 'note';
  const inner = join([strong(esc(oneLine(nonblank(b.title)))), para(inline(body(b), c)), blocks(isMap(b.slots) ? asList(b.slots.body) : [], c)]);
  return `.. ${kind}::\n\n${indent(inner || '..', 3)}`;
}

const langOf = (lang) => str(lang).trim().split(/\s/)[0].replace(/[^\w+#.-]/g, '');
// Code as written, three spaces in, under a code-block directive with its language.
const codeBlock = (source, lang) => {
  const s = source.replace(/\n+$/, '');
  return s.trim() === '' ? '' : `.. code-block::${langOf(lang) ? ` ${langOf(lang)}` : ''}\n\n${indent(s, 3)}`;
};

// A quote is rst's block quote, text set in; the empty comment before it ends a list or directive above.
function quote(b, c, cite = nonblank(fieldOf(b, 'cite'))) {
  const t = join([para(inline(body(b), c)), cite && `-- ${esc(oneLine(cite))}`]);
  return t === '' ? '' : `..\n\n${indent(t, 3)}`;
}

/** An image's address, as man writes it: a safe one, or a relative path; else null. */
function imageUrl(b) {
  const src = str(b.src).trim();
  const url = safeUrl(src) ?? (/^[a-z][a-z0-9+.-]*:/i.test(src) || src.startsWith('//') ? null : src);
  return url === '' ? null : url;
}
const widthOf = (w) => (typeof w === 'number' && Number.isFinite(w) && w > 0 ? `${str(w)}px` : typeof w === 'string' && /^\d+(?:\.\d+)?(?:px|%|em|rem|pt)?$/.test(w.trim()) ? (/\d$/.test(w.trim()) ? `${w.trim()}px` : w.trim()) : '');
function imageDirective(name, b, url) {
  const alt = esc(oneLine(str(b.alt)));
  const w = widthOf(b.width);
  return join([`.. ${name}:: ${uri(url)}`, alt && `   :alt: ${alt}`, w && `   :width: ${w}`], '\n');
}
const image = (b) => {
  const url = imageUrl(b);
  return url === null ? para(esc(oneLine(str(b.alt)))) : imageDirective('image', b, url);
};

// A figure of one image is rst's figure, its caption below; any other is its block, then the caption.
function figure(b, c) {
  const caption = oneLine(str(b.caption));
  const child = b.child;
  const url = isMap(child) && child.type === 'image' ? imageUrl(child) : null;
  if (url !== null) return join([imageDirective('figure', child, url), caption && indent(lead(esc(caption)), 3)]);
  return join([isMap(child) ? blocks([child], c) : '', caption && `*${esc(caption)}*`]);
}

// A list-table, each row a bullet of its cells; the head is its header row. Widths are rst's to choose.
function table(b, c) {
  const parts = tableParts(b);
  if (parts === null) return fallback(b);
  const { head, cells, n } = parts;
  if (n === 0) return '';
  const cell = (x) => lead(oneLine(inline(cellContent(x ?? ''), c)));
  const row = (r) => Array.from({ length: n }, (_, j) => [j === 0 ? '* -' : '  -', cell(r[j])].filter(Boolean).join(' ')).join('\n');
  const rows = (head.length ? [head, ...cells] : cells).map(row).join('\n');
  return `.. list-table::${head.length ? '\n   :header-rows: 1' : ''}\n\n${indent(rows, 3)}`;
}

// Each note as an auto-numbered footnote: the first footnote block at the top answers the [n]
// markers in the text, f1 for its first note; any other gets labels after them.
function footnote(b, c) {
  const main = c.st.main === b;
  const notes = asList(b.notes).map((note, i) => [i + 1, isMap(note) ? oneLine(str(note.text)) : '']).filter(([, t]) => t !== '');
  return notes.map(([i, t]) => `.. [#f${main ? i : (c.st.next += 1)}] ${esc(t)}`).join('\n');
}

// An equation: display math as the math directive, inline as the math role in a paragraph of its own.
function equation(b) {
  const tex = str(b.tex).trim();
  if (tex === '') return '';
  if (b.display === true || /[`\n\r]/.test(tex) || /(^|[^\\])(\\\\)*\\$/.test(tex)) return `.. math::\n\n${indent(tex, 3)}`;
  return `:math:\`${tex}\``;
}
const mathRole = (tex) => (/[`\n\r]|(^|[^\\])(\\\\)*\\$/.test(tex) ? esc(tex) : `:math:\`${tex}\``);

// Another block: its plain text as paragraphs, each equation in it kept as the math role.
const fallback = (b) => heldText(b, (t) => para(esc(t)), mathRole);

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
  code: (b) => codeBlock(codeSource(b), fieldOf(b, 'lang')),
  // Each code tab its label in bold over its code; a diff its file and language over its lines.
  'code-tabs': (b) => join(asList(b.tabs).filter(isMap).map((t) => join([strong(esc(oneLine(str(t.label)))), codeBlock(codeSource({ type: 'code', value: itemOf(t, 'code-tabs.tabs[]', 'value') }), t.language)]))),
  diff: (b) => join([para(esc([str(b.file).trim(), str(b.lang).trim()].filter(Boolean).join(' · '))), codeBlock(str(b.diff), 'diff')]),
  terminal: (b, c) => join([strong(esc(oneLine(str(b.title)))), blocks(asList(fieldOf(b, 'children')), c), para(esc(str(b.footer)))]),
  equation,
  expandable: (b, c) => join([strong(esc(oneLine(str(b.summary)))), blocks(asList(fieldOf(b, 'blocks')), c)]),
  image,
  figure,
  table,
  footnote,
  divider: () => '',
};

function block(b, c) {
  if (!isMap(b)) return '';
  if (c.depth >= MAX_DEPTH) return esc(TOO_DEEP);
  const type = str(b.type);
  try {
    return (Object.hasOwn(HANDLERS, type) ? HANDLERS[type] : fallback)(b, c);
  } catch {
    return '';
  }
}

const isList = (b) => isMap(b) && LIST_TYPES.includes(b.type);
/** Written blocks apart by a blank line; two lists in a row apart by an empty comment, so rst reads two. */
function joinBlocks(written) {
  const kept = written.filter(([, s]) => s !== '');
  return kept.map(([b, s], i) => (i > 0 && isList(b) && isList(kept[i - 1][0]) ? `..\n\n${s}` : s)).join('\n\n');
}

/** Blocks one level below the context's. */
function blocks(list, c) {
  const inner = { depth: c.depth + 1, st: c.st };
  return joinBlocks(asList(list).map((b) => [b, block(b, inner)]));
}

/** The ids of the headings in `all`, at any depth, that get a label: a #id link to one is a :ref:. */
function labelsIn(all) {
  const out = new Set();
  const stack = [all];
  while (stack.length) {
    const x = stack.pop();
    if (Array.isArray(x)) for (const y of x) stack.push(y);
    else if (isMap(x)) {
      if (isHeading(x) && labelled(nonblank(x.id))) out.add(nonblank(x.id));
      for (const v of Object.values(x)) if (v && typeof v === 'object') stack.push(v);
    }
  }
  return out;
}

/**
 * The document as reStructuredText: the title over- and underlined with = (unless the first block
 * is a heading that says it), then each block. A divider is a transition (----) where rst allows
 * one: between two other blocks, never by a section title. With `lost`, an array, each place
 * written short is pushed to it as { path, reason }.
 */
export function toRst(doc, options) {
  const lost = isMap(options) ? options.lost : undefined;
  const all = Array.isArray(doc) ? doc : isMap(doc) && Array.isArray(doc.blocks) ? doc.blocks : [];
  const main = all.find((b) => isMap(b) && b.type === 'footnote');
  const st = { lost: [], path: '', labels: labelsIn(all), written: new Set(), sections: [], main, marks: new Map(), next: 0 };
  if (main) {
    asList(main.notes).forEach((note, i) => {
      if (isMap(note) && oneLine(str(note.text)) !== '') st.marks.set(i + 1, `f${i + 1}`);
    });
    st.next = asList(main.notes).length;
  }
  const title = isMap(doc) ? oneLine(nonblank(doc.title)) : '';
  const said = title !== '' && isHeading(all[0]) && oneLine(inlineText(body(all[0]))) === title;
  const top = title === '' || said ? '' : lead(esc(title));
  const written = all.map((b, i) => {
    st.path = `/blocks/${i}`;
    return [b, isMap(b) && b.type === 'divider' ? '----' : block(b, { depth: 0, st })];
  }).filter(([, s]) => s !== '');
  const kept = written.filter(([b, s], i) => {
    if (s !== '----') return true;
    const [before, after] = [written[i - 1], written[i + 1]];
    return Boolean(before && after) && ![before, after].some(([x, y]) => y === '----' || isHeading(x));
  });
  if (Array.isArray(lost)) for (const l of st.lost) if (!lost.some((x) => x.path === l.path && x.reason === l.reason)) lost.push(l);
  const out = join([top && `${'='.repeat(width(top))}\n${top}\n${'='.repeat(width(top))}`, joinBlocks(kept)]);
  return `${out}\n`;
}
