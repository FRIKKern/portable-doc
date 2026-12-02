// SPDX-License-Identifier: Apache-2.0
// fromConfluence: Confluence storage format, the XHTML a Confluence page is saved as (what
// toConfluence writes and a space export holds), as PortableDoc blocks, with no DOM. A small
// tokenizer reads tags (ac: and ri: names kept whole), CDATA and text; the tree's root stands for
// the element that declares the ac and ri namespaces, so a fragment of many elements reads as a
// whole page does. Panels are callouts, the code, expand and toc macros their blocks, task lists
// checklists and ac:link to a page a wikilink; any other macro keeps its body's words, with one
// notice per macro name. Linear in the text; nesting past LIMIT elements keeps its words.

import { NESTING_KEPT_AS_TEXT } from './from-markdown.js';
import { merge, parser, text } from './from-markdown-inline.js';
import { safeUrl, str } from './util.js';

export const CONFLUENCE_MACRO_KEPT_AS_TEXT = 'confluence_macro_kept_as_text';
export const CONFLUENCE_ATTACHMENT_KEPT_AS_PATH = 'confluence_attachment_kept_as_path';

// The deepest element kept: an element adds a few JSON levels at most, so a doc stays within validate's.
const LIMIT = 32;
// A table past this many cells keeps its words, so a ragged one cannot pad to millions.
const MAX_CELLS = 100000;
const ENTITY = /&([a-z#][a-z0-9]{1,31});/gi;
const NAME = /^<(\/?)([a-z_][\w.-]*(?::[\w.-]+)?)/i;
const ATTR = /([^\s"'>/=]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
const WS = /[ \t\n\r\f]+/g;
const VOID = new Set(['br', 'col', 'hr', 'img', 'input', 'wbr']);
const BLOCK = new Set([
  'p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'ul', 'ol', 'li', 'table', 'thead', 'tbody', 'tfoot', 'tr', 'td', 'th', 'blockquote',
  'pre', 'hr', 'div', 'section', 'ac:task-list', 'ac:task', 'ac:task-body', 'ac:structured-macro', 'ac:macro', 'ac:rich-text-body',
  'ac:plain-text-body', 'ac:layout', 'ac:layout-section', 'ac:layout-cell',
]);
const MARKS = { b: 'strong', strong: 'strong', i: 'em', em: 'em', s: 'strikethrough', del: 'strikethrough', strike: 'strikethrough' };
// A panel macro's tone, as toConfluence names them: note is Confluence's yellow caution, warning its red one.
const PANELS = { info: 'info', panel: 'info', tip: 'success', note: 'warning', warning: 'danger' };
const KNOWN = new Set(['code', 'noformat', 'expand', 'toc', ...Object.keys(PANELS)]);

const decode = (s) => s.replace(ENTITY, (ref) => parser.utils.unescapeAll(ref));
const blank = (s) => s.replace(WS, '') === '';
const add = (out, list) => {
  for (const x of list) out.push(x);
  return out;
};

/** Where the tag opened at lt ends, a quoted value skipped; -1 if none. */
function tagEnd(s, lt) {
  for (let j = lt + 1; j < s.length; j++) {
    const c = s[j];
    if (c === '>') return j;
    if (c === '"' || c === "'") {
      j = s.indexOf(c, j + 1);
      if (j === -1) return -1;
    }
  }
  return -1;
}

/** The text as a tree of { name, attrs, children, at }, a child a string or an element. */
function parse(s, ctx) {
  const root = { name: '#root', attrs: new Map(), children: [], at: 0 };
  const stack = [root];
  const dropped = new Map(); // each name's opens past LIMIT, whose closes are dropped too
  const keep = (v) => v && stack.at(-1).children.push(v);
  let i = 0;
  while (i < s.length) {
    const lt = s.indexOf('<', i);
    if (lt === -1) {
      keep(decode(s.slice(i)));
      break;
    }
    if (lt > i) keep(decode(s.slice(i, lt)));
    const marker = s.startsWith('<![CDATA[', lt) ? [9, ']]>'] : s.startsWith('<!--', lt) ? [4, '-->'] : null;
    if (marker) {
      const end = s.indexOf(marker[1], lt + marker[0]);
      if (marker[0] === 9) keep(s.slice(lt + 9, end === -1 ? s.length : end));
      i = end === -1 ? s.length : end + 3;
      continue;
    }
    const m = NAME.exec(s.slice(lt, lt + 80));
    if (!m && s[lt + 1] !== '!' && s[lt + 1] !== '?') {
      keep('<');
      i = lt + 1;
      continue;
    }
    const end = tagEnd(s, lt);
    if (end === -1) {
      keep(decode(s.slice(lt)));
      break;
    }
    i = end + 1;
    if (!m) continue; // <?xml ?>, <!DOCTYPE>
    const name = m[2].toLowerCase();
    if (m[1]) {
      if (dropped.get(name)) dropped.set(name, dropped.get(name) - 1);
      else {
        const k = stack.findLastIndex((n) => n.name === name);
        if (k > 0) stack.length = k;
      }
      continue;
    }
    const attrs = new Map();
    for (const a of s.slice(lt + m[0].length, end).matchAll(ATTR)) if (!attrs.has(a[1].toLowerCase())) attrs.set(a[1].toLowerCase(), decode(a[2] ?? a[3]));
    const leaf = s[end - 1] === '/' || VOID.has(name);
    if (!leaf && stack.length > LIMIT) {
      dropped.set(name, (dropped.get(name) ?? 0) + 1);
      if (!ctx.deep) ctx.deep = lt;
      continue;
    }
    const el = { name, attrs, children: [], at: lt };
    stack.at(-1).children.push(el);
    if (!leaf) stack.push(el);
  }
  return root;
}

const kids = (node) => node.children.filter((c) => typeof c !== 'string');
const child = (node, name) => kids(node).find((c) => c.name === name);
const raw = (node) => (typeof node === 'string' ? node : node.name === 'br' ? '\n' : node.children.map(raw).join(''));
const words = (node) => (node ? raw(node).replace(WS, ' ').trim() : '');
const holdsBlocks = (node) => node.children.some((c) => typeof c !== 'string' && BLOCK.has(c.name));
function params(macro) {
  const out = new Map();
  for (const p of kids(macro)) if (p.name === 'ac:parameter' && !out.has(p.attrs.get('ac:name') ?? '')) out.set(p.attrs.get('ac:name') ?? '', words(p));
  return out;
}
const macroName = (node) => (node.attrs.get('ac:name') ?? '').trim().toLowerCase();
// A macro with no PortableDoc form: noted once per name, by where it first stands.
const unknown = (name, node, ctx) => KNOWN.has(name) || ctx.macros.has(name) || ctx.macros.set(name, node.at);

// ── inline ──────────────────────────────────────────────────────────────

// Text with its white space run together; `state.space` is whether the words so far end in a space.
function put(value, state) {
  let v = value.replace(WS, ' ');
  if (state.space && v.startsWith(' ')) v = v.slice(1);
  if (v === '') return [];
  state.space = v.endsWith(' ');
  return [text(v)];
}

const inline = (nodes, state) => merge(nodes.flatMap((n) => inlineNode(n, state)));

// ac:link to a page as a wikilink to its title, labelled by its link body; any other ac:link its words.
function pageLink(node, state) {
  const label = words(child(node, 'ac:plain-text-link-body') ?? child(node, 'ac:link-body'));
  const title = (child(node, 'ri:page')?.attrs.get('ri:content-title') ?? '').replace(WS, ' ').trim();
  if (!title || state.link) return put(label || title || (child(node, 'ri:attachment')?.attrs.get('ri:filename') ?? ''), state);
  state.space = false;
  return [{ type: 'wikilink', target: title, children: [text(label || title)] }];
}

function inlineNode(node, state) {
  if (typeof node === 'string') return put(node, state);
  const { name } = node;
  if (name === 'br') {
    state.space = true;
    return [text('\n')];
  }
  if (name === 'code') {
    const value = words(node);
    if (!value) return [];
    state.space = false;
    return [{ type: 'code', value }];
  }
  if (Object.hasOwn(MARKS, name)) {
    const children = inline(node.children, state);
    return children.length ? [{ type: MARKS[name], children }] : [];
  }
  if (name === 'a') {
    const href = state.link ? null : safeUrl(node.attrs.get('href'));
    if (href === null) return inline(node.children, state);
    state.link = true;
    const children = inline(node.children, state);
    state.link = false;
    return [{ type: 'link', href, children: children.length ? children : [text(href)] }];
  }
  if (name === 'ac:link') return pageLink(node, state);
  if (name === 'time') return put(node.attrs.get('datetime') ?? '', state);
  if (name === 'ac:image') return put(node.attrs.get('ac:alt') ?? '', state);
  if (name === 'ac:parameter' || name === 'ac:emoticon' || name === 'ac:placeholder') return [];
  if (name === 'ac:structured-macro' || name === 'ac:macro') unknown(macroName(node), node, state.ctx);
  if (!BLOCK.has(name)) return inline(node.children, state);
  // A block among words (a <p> in a table cell, a macro in a paragraph) is apart from its neighbours.
  return [...put(' ', state), ...inline(node.children, state), ...put(' ', state)];
}

/** Nodes as one run of inline content, trimmed, with no space before a line break. */
function content(nodes, ctx) {
  const out = inline(nodes, { space: true, link: false, ctx }).map((n) => (n.type === 'text' ? text(n.value.replace(/ \n/g, '\n')) : n));
  const last = out.at(-1);
  if (last?.type === 'text') out[out.length - 1] = text(last.value.replace(/[ \t\n\r\f]+$/, ''));
  return merge(out);
}

// ── blocks ──────────────────────────────────────────────────────────────

/** An ac:image as { block, file }: ri:url as its address, ri:attachment as a relative path; else null. */
function image(node) {
  const url = child(node, 'ri:url');
  const file = (child(node, 'ri:attachment')?.attrs.get('ri:filename') ?? '').split(/[\\/]/).pop().trim();
  const attached = !url && file !== '' && file !== '.' && file !== '..';
  const src = url ? safeUrl(url.attrs.get('ri:value')) : attached ? `./${encodeURI(file)}` : null;
  if (src === null) return null;
  const alt = (node.attrs.get('ac:alt') ?? '').replace(WS, ' ').trim();
  const size = {};
  for (const key of ['width', 'height']) if (/^\d{1,6}$/.test(node.attrs.get(`ac:${key}`) ?? '')) size[key] = Number(node.attrs.get(`ac:${key}`));
  return { block: { type: 'image', src, ...(alt ? { alt } : {}), ...size }, file: attached };
}

// Words and inline tags between blocks as a paragraph; a run of ac:image alone as image blocks.
function paragraph(nodes, ctx) {
  const solid = nodes.filter((n) => typeof n !== 'string' || !blank(n));
  const images = solid.length && solid.every((n) => typeof n !== 'string' && n.name === 'ac:image') ? solid.map(image) : [];
  if (images.length && images.every(Boolean)) {
    for (const [k, im] of images.entries()) if (im.file) ctx.attachments.push(solid[k].at);
    return images.map((im) => im.block);
  }
  const inner = content(nodes, ctx);
  return inner.length ? [{ type: 'paragraph', content: inner }] : [];
}

// An item's blocks: its first paragraph is its content, the rest its children.
function item(nodes, ctx) {
  const blocks = flow(nodes, ctx);
  const head = blocks[0]?.type === 'paragraph' ? blocks.shift().content : [];
  return { content: head, children: blocks };
}

function list(node, ctx) {
  const items = [];
  for (const c of node.children) {
    if (typeof c === 'string' && blank(c)) continue;
    const it = item(typeof c !== 'string' && c.name === 'li' ? c.children : [c], ctx);
    if (it.content.length || it.children.length) items.push(it.children.length ? it : it.content);
  }
  if (!items.length) return [];
  const ordered = node.name === 'ol';
  const start = node.attrs.get('start') ?? '';
  const keep = ordered && /^\s*-?\d{1,15}\s*$/.test(start) && Number(start) !== 1;
  return [{ type: 'list', ordered, ...(keep ? { start: Number(start) } : {}), items }];
}

// ac:task-list as a checklist: each ac:task's status complete is checked.
function tasks(node, ctx) {
  const items = kids(node).filter((c) => c.name === 'ac:task').map((task) => {
    const { content: head, children } = item(child(task, 'ac:task-body')?.children ?? [], ctx);
    return { content: head, checked: words(child(task, 'ac:task-status')) === 'complete', ...(children.length ? { children } : {}) };
  });
  return items.length ? [{ type: 'list', ordered: false, task: true, items }] : [];
}

// A table's rows, a first row all <th> its head; each cell its words and marks.
function table(node, ctx) {
  const rows = [];
  const walk = (n) => kids(n).forEach((c) => (c.name === 'tr' ? rows.push(c) : ['thead', 'tbody', 'tfoot'].includes(c.name) && walk(c)));
  walk(node);
  const cells = rows.map((r) => kids(r).filter((c) => c.name === 'td' || c.name === 'th')).filter((r) => r.length);
  const width = cells.reduce((m, r) => Math.max(m, r.length), 0);
  if (!width) return [];
  if (width * cells.length > MAX_CELLS) return flow(node.children, ctx);
  const row = (r) => Array.from({ length: width }, (_, j) => (r[j] ? content(r[j].children, ctx) : []));
  const head = cells[0].every((c) => c.name === 'th');
  const body = (head ? cells.slice(1) : cells).map(row);
  return [head ? { type: 'table', head: row(cells[0]), rows: body } : { type: 'table', rows: body }];
}

// A blockquote's words; a last paragraph "— Name" (as toConfluence writes a cite) is its cite.
function quote(node, ctx) {
  const parts = kids(node);
  const last = parts.at(-1);
  const cite = parts.length > 1 && last.name === 'p' ? /^— (.+)$/.exec(words(last))?.[1] : undefined;
  const inner = content(cite === undefined ? node.children : node.children.filter((c) => c !== last), ctx);
  return inner.length ? [{ type: 'blockquote', content: inner, ...(cite ? { cite } : {}) }] : [];
}

function macro(node, ctx) {
  const name = macroName(node);
  const p = params(node);
  const rich = child(node, 'ac:rich-text-body');
  const plain = child(node, 'ac:plain-text-body');
  if (name === 'code' || name === 'noformat') {
    const value = raw(plain ?? rich ?? '');
    const lang = name === 'code' ? (p.get('language') ?? '').trim().toLowerCase() : '';
    return blank(value) ? [] : [{ type: 'code', value, ...(lang && lang !== 'none' ? { lang } : {}) }];
  }
  if (Object.hasOwn(PANELS, name)) {
    const { content: head, children } = item(rich?.children ?? [], ctx);
    const title = p.get('title') ?? '';
    return [{ type: 'callout', tone: PANELS[name], ...(title ? { title } : {}), content: head, ...(children.length ? { slots: { body: children } } : {}) }];
  }
  if (name === 'expand') return [{ type: 'expandable', summary: p.get('title') || 'Click here to expand...', blocks: flow(rich?.children ?? [], ctx) }];
  if (name === 'toc') {
    const depth = Number(p.get('maxLevel'));
    return [{ type: 'toc', ...(Number.isInteger(depth) && depth >= 1 && depth <= 6 ? { depth } : {}) }];
  }
  unknown(name, node, ctx);
  if (rich) return flow(rich.children, ctx);
  const value = raw(plain ?? '').trim();
  return value ? [{ type: 'paragraph', content: [text(value)] }] : [];
}

function block(node, ctx) {
  const level = /^h([1-6])$/.exec(node.name);
  if (level) {
    const inner = content(node.children, ctx);
    return inner.length ? [{ type: 'heading', level: Number(level[1]), content: inner }] : [];
  }
  switch (node.name) {
    case 'p': return paragraph(node.children, ctx);
    case 'ul': case 'ol': return list(node, ctx);
    case 'ac:task-list': return tasks(node, ctx);
    case 'table': return table(node, ctx);
    case 'blockquote': return quote(node, ctx);
    case 'hr': return [{ type: 'divider' }];
    case 'ac:structured-macro': case 'ac:macro': return macro(node, ctx);
    case 'pre': {
      const value = raw(node).replace(/^\r?\n/, '').replace(/\r?\n$/, '');
      return blank(value) ? [] : [{ type: 'code', value }];
    }
    default: return flow(node.children, ctx);
  }
}

function flow(nodes, ctx) {
  const out = [];
  let run = [];
  for (const node of nodes) {
    if (typeof node === 'string' || (!BLOCK.has(node.name) && !holdsBlocks(node))) {
      run.push(node);
      continue;
    }
    if (run.length) add(out, paragraph(run, ctx));
    run = [];
    add(out, block(node, ctx));
  }
  if (run.length) add(out, paragraph(run, ctx));
  return out;
}

// The line (from 1) of an offset: the text's newlines found once, then a binary search.
function lineCounter(s) {
  let breaks;
  return (at) => {
    breaks ??= Array.from(s.matchAll(/\n/g), (m) => m.index);
    let [lo, hi] = [0, breaks.length];
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (breaks[mid] < at) lo = mid + 1;
      else hi = mid;
    }
    return lo + 1;
  };
}

/**
 * Confluence storage format as { blocks, notices }: h1 to h6, paragraphs with strong, em, s, code,
 * <a href> and ac:link to a page (a wikilink to its title), ul and ol, ac:task-list as a checklist,
 * tables with a <th> head row, the code macro (its language, its CDATA body), info, tip, note,
 * warning and panel macros as callouts with their title, expand as an expandable, toc as a toc
 * block, ac:image with ri:url or ri:attachment as an image. Notices, in line order: one
 * confluence_macro_kept_as_text per other macro name, one confluence_attachment_kept_as_path for
 * attached images, one nesting_kept_as_text past the nesting limit. Never throws.
 */
export function readConfluence(xml) {
  const s = str(xml);
  const lineAt = lineCounter(s);
  const ctx = { macros: new Map(), attachments: [], deep: 0 };
  const blocks = flow(parse(s, ctx).children, ctx);
  const notices = [];
  for (const [name, at] of ctx.macros) {
    notices.push({ code: CONFLUENCE_MACRO_KEPT_AS_TEXT, path: '/blocks', line: lineAt(at), macro: name, fix: `the ${name || 'unnamed'} macro has no PortableDoc form; only its body's words were kept` });
  }
  if (ctx.attachments.length) {
    const n = ctx.attachments.length;
    notices.push({ code: CONFLUENCE_ATTACHMENT_KEPT_AS_PATH, path: '/blocks', line: lineAt(ctx.attachments[0]), count: n, fix: `put the ${n === 1 ? 'attached file' : `${n} attached files`} beside the doc, or point each image at its address` });
  }
  if (ctx.deep) notices.push({ code: NESTING_KEPT_AS_TEXT, path: '/blocks', line: lineAt(ctx.deep), lines: 1 });
  notices.sort((a, b) => a.line - b.line);
  return { blocks, notices };
}

/** Confluence storage format as PortableDoc blocks that pass validate (readConfluence's blocks). Never throws. */
export const fromConfluence = (xml) => readConfluence(xml).blocks;
