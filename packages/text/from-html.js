// SPDX-License-Identifier: Apache-2.0
// An HTML page as PortableDoc blocks: a page saved from a browser, a CMS export or a Google Docs
// export. No DOM: a small tokenizer (as image-import.js and inline-html.js read tags) builds a
// tree, closing tags as loosely as a browser does, and the tree is read as blocks. Script, style
// and comments are left out; any other tag it does not know keeps only its text. Never throws.

import { merge, parser, text } from './from-markdown-inline.js';
import { safeUrl, str } from './util.js';

const ENTITY = /&([a-z#][a-z0-9]{1,31});/gi;
const ATTR = /([^\s"'>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr']);
// Raw text: its words are not tags. Script and style are dropped; title is the page's title.
const RAW = new Set(['script', 'style', 'title', 'textarea']);
// Tags that start a block of their own: around one, an inline run is a paragraph.
const BLOCKS = new Set([
  'address', 'article', 'aside', 'blockquote', 'body', 'caption', 'center', 'dd', 'details', 'dialog', 'div', 'dl', 'dt',
  'fieldset', 'figcaption', 'figure', 'footer', 'form', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'head', 'header', 'hgroup',
  'hr', 'html', 'li', 'main', 'menu', 'nav', 'ol', 'p', 'pre', 'section', 'summary', 'table', 'tbody', 'td', 'tfoot',
  'th', 'thead', 'tr', 'ul',
]);
// In a list item, these become its children; any other block's words join the item's text.
const ITEM_CHILDREN = new Set(['ul', 'ol', 'pre', 'blockquote', 'figure', 'hr', 'table', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6']);
const MARKS = new Map(Object.entries({ b: 'strong', strong: 'strong', i: 'em', em: 'em', s: 'strikethrough', del: 'strikethrough', strike: 'strikethrough' }));
// Elements nest at most this deep; a deeper tag is dropped and its words kept, so blocks stay
// within validate's MAX_DEPTH and the reading stays shallow.
const MAX_TREE = 60;
const SEP = { sep: true }; // a block edge inside an inline run: one space

const decode = (s) => s.replace(ENTITY, (ref) => parser.utils.unescapeAll(ref));

function attrsOf(s) {
  const attrs = new Map();
  for (const a of s.matchAll(ATTR)) {
    const key = a[1].toLowerCase();
    if (!attrs.has(key)) attrs.set(key, decode(a[2] ?? a[3] ?? a[4] ?? ''));
  }
  return attrs;
}

/** The end of the tag that starts at `i` (its '>' index), quoted values skipped; -1 when it never ends. */
function tagEnd(html, i) {
  let quote = '';
  let before = ''; // the last character outside a quote that is not a space: a quote opens a value only after '='
  for (let j = i + 1; j < html.length; j++) {
    const c = html[j];
    if (quote) { if (c === quote) quote = ''; } else if ((c === '"' || c === "'") && before === '=') quote = c;
    else if (c === '>') return j;
    if (!quote && !/\s/.test(c)) before = c;
  }
  return -1;
}

/** The page as a tree, { name, attrs, children }, text as { text }; and its <title>'s words. */
function parse(html) {
  const root = { name: '#root', attrs: new Map(), children: [] };
  const stack = [root];
  let title;
  const top = () => stack.at(-1);
  const addText = (s) => { if (s) top().children.push({ text: decode(s) }); };
  // Close down to the element at `at` in the stack, it included.
  const closeTo = (at) => { stack.length = at; };
  const nearest = (name, stopAt = () => false) => {
    for (let k = stack.length - 1; k > 0; k--) {
      if (stack[k].name === name) return k;
      if (stopAt(stack[k].name)) return -1;
    }
    return -1;
  };
  const open = (name, attrs) => {
    if (BLOCKS.has(name)) {
      const p = nearest('p', (n) => BLOCKS.has(n));
      if (p > 0) closeTo(p);
    }
    if (name === 'li') { const k = nearest('li', (n) => n === 'ul' || n === 'ol'); if (k > 0) closeTo(k); }
    if (/^h[1-6]$/.test(name) && /^h[1-6]$/.test(top().name)) closeTo(stack.length - 1);
    const el = { name, attrs, children: [] };
    if (VOID.has(name)) { top().children.push(el); return; }
    if (stack.length > MAX_TREE) return;
    top().children.push(el);
    stack.push(el);
  };
  let i = 0;
  let from = 0;
  while (i < html.length) {
    const lt = html.indexOf('<', i);
    if (lt < 0) break;
    const next = html[lt + 1] ?? '';
    if (html.startsWith('<!--', lt)) {
      addText(html.slice(from, lt));
      const end = html.indexOf('-->', lt + 4);
      i = from = end < 0 ? html.length : end + 3;
      continue;
    }
    if (!/[a-z/!?]/i.test(next)) { i = lt + 1; continue; }
    const end = tagEnd(html, lt);
    addText(html.slice(from, lt));
    if (end < 0) { i = from = html.length; break; } // a tag cut off at the end is dropped, as a browser does
    i = from = end + 1;
    const m = /^<(\/?)([a-z][a-z0-9-]*)([^]*?)\/?>$/i.exec(html.slice(lt, end + 1));
    if (!m) continue; // <!doctype>, <?…>, </ > and the like
    const name = m[2].toLowerCase();
    if (m[1]) {
      if (name === 'br') open('br', new Map());
      else { const k = nearest(name); if (k > 0) closeTo(k); }
      continue;
    }
    if (RAW.has(name)) {
      const close = new RegExp(`</${name}[\\s/>]`, 'gi');
      close.lastIndex = i;
      const hit = close.exec(html);
      const inner = html.slice(i, hit ? hit.index : html.length);
      if (name === 'title' && title === undefined) title = decode(inner).replace(/\s+/g, ' ').trim();
      if (name === 'textarea') addText(inner);
      i = from = hit ? tagEnd(html, hit.index) + 1 || html.length : html.length;
      continue;
    }
    open(name, attrsOf(m[3]));
  }
  addText(html.slice(from));
  return { root, title };
}

const isEl = (n, ...names) => n.name !== undefined && names.includes(n.name);
const blankText = (n) => n.text !== undefined && /^[\t\n\f\r ]*$/.test(n.text);

// ── inline ──────────────────────────────────────────────────────────────

/** The words of `nodes` as written, <br> a new line: a <pre>'s or an inline <code>'s. */
function rawText(nodes) {
  let out = '';
  for (const n of nodes) out += n.text ?? (n.name === 'br' ? '\n' : rawText(n.children ?? []));
  return out;
}

/** An <img> among words: a link to it labelled by its alt, else by its address (fromMarkdown's rule). */
function inlineImage(el) {
  const alt = (el.attrs.get('alt') ?? '').replace(/\s+/g, ' ').trim();
  const url = safeUrl(el.attrs.get('src') ?? '');
  if (url === null) return alt ? [text(alt)] : [];
  return [{ type: 'link', href: url, children: [text(alt || url)] }];
}

/** `nodes` as inline content, whitespace collapsed as a browser shows it; `st` is the run's state. */
function inlineOf(nodes, st) {
  const out = [];
  const put = (node) => { out.push(node); st.any = true; st.space = false; st.last = null; };
  for (const n of nodes) {
    if (n === SEP || (n.name !== undefined && BLOCKS.has(n.name))) {
      if (!st.space && st.any) { const t = text(' '); out.push(t); st.last = t; st.space = true; }
      if (n !== SEP) out.push(...inlineOf(n.children, st));
      if (n !== SEP && !st.space && st.any) { const t = text(' '); out.push(t); st.last = t; st.space = true; }
    } else if (n.text !== undefined) {
      let v = n.text.replace(/[\t\n\f\r ]+/g, ' ');
      if (st.space && v.startsWith(' ')) v = v.slice(1);
      if (!v) continue;
      const t = text(v);
      out.push(t);
      st.any = true;
      st.space = v.endsWith(' ');
      st.last = t;
    } else if (n.name === 'br') {
      if (!st.any) continue;
      if (st.last) st.last.value = st.last.value.replace(/ +$/, '');
      const t = text('\n');
      out.push(t);
      st.space = true;
      st.last = null;
    } else if (MARKS.has(n.name)) {
      const children = inlineOf(n.children, st);
      if (children.length) out.push({ type: MARKS.get(n.name), children });
    } else if (n.name === 'code' || n.name === 'kbd' || n.name === 'samp') {
      const value = rawText(n.children).replace(/[\t\n\f\r ]+/g, ' ');
      if (value.trim()) put({ type: 'code', value });
    } else if (n.name === 'a') {
      const children = inlineOf(n.children, st);
      const url = n.attrs.has('href') ? safeUrl(n.attrs.get('href')) : null;
      if (url === null) out.push(...children);
      else out.push({ type: 'link', href: url, children });
    } else if (n.name === 'img') {
      for (const node of inlineImage(n)) put(node);
    } else if (n.children) out.push(...inlineOf(n.children, st));
  }
  return out;
}

/** Drop the empty text and marks a trim left; a link left with no words shows its address. */
function prune(nodes) {
  const out = [];
  for (const n of nodes) {
    if (n.type === 'text') { if (n.value) out.push(n); continue; }
    if (!n.children) { out.push(n); continue; }
    const children = prune(n.children);
    if (n.type === 'link') out.push({ ...n, children: children.length ? children : [text(n.href)] });
    else if (children.length) out.push({ ...n, children });
  }
  return merge(out);
}

/** A run of nodes as inline content, trimmed at both ends. */
function content(nodes) {
  const st = { space: true, any: false, last: null };
  const out = inlineOf(nodes, st);
  if (st.last) st.last.value = st.last.value.replace(/[ \n]+$/, '');
  for (let k = out.length - 1; k >= 0 && out[k].type === 'text' && /^[ \n]*$/.test(out[k].value); k--) out[k].value = '';
  return prune(out);
}

// ── blocks ──────────────────────────────────────────────────────────────

function imageBlock(el) {
  const src = safeUrl(el.attrs.get('src') ?? '');
  if (src === null) return null;
  const alt = (el.attrs.get('alt') ?? '').replace(/\s+/g, ' ').trim();
  const block = { type: 'image', src, ...(alt ? { alt } : {}) };
  for (const key of ['width', 'height']) {
    const v = (el.attrs.get(key) ?? '').trim();
    if (v) block[key] = /^\d{1,9}$/.test(v) ? Number(v) : v;
  }
  return block;
}

/** An inline run as a paragraph, or an image block when it is one <img> alone. */
function run(nodes) {
  const seen = nodes.filter((n) => !blankText(n) && !isEl(n, 'br'));
  if (seen.length === 1 && isEl(seen[0], 'img')) {
    const image = imageBlock(seen[0]);
    if (image) return [image];
  }
  const inline = content(nodes);
  return inline.length ? [{ type: 'paragraph', content: inline }] : [];
}

const langOf = (el) => /(?:^|\s)lang(?:uage)?-(\S+)/.exec(el?.attrs?.get('class') ?? '')?.[1];

function list(el) {
  const items = [];
  for (const c of el.children) {
    if (blankText(c)) continue;
    if (isEl(c, 'ul', 'ol') && items.length) { items.at(-1).children.push(...list(c)); continue; }
    items.push(item(isEl(c, 'li') ? c.children : [c]));
  }
  const kept = items.filter((it) => it.content.length || it.children.length);
  if (!kept.length) return [];
  const withKids = (it, base) => (it.children.length ? { ...base, children: it.children } : base);
  if (kept.some((it) => it.checked !== undefined)) {
    return [{ type: 'list', ordered: false, task: true, items: kept.map((it) => withKids(it, { content: it.content, checked: it.checked ?? false })) }];
  }
  const block = { type: 'list', ordered: el.name === 'ol', items: kept.map((it) => (it.children.length ? withKids(it, { content: it.content }) : it.content)) };
  const start = Number(el.attrs.get('start'));
  if (el.name === 'ol' && el.attrs.has('start') && Number.isSafeInteger(start) && start !== 1) block.start = start;
  return [block];
}

/** A list item's nodes: { content, children, checked }; its nested lists and other big blocks are its children. */
function item(nodes) {
  const acc = { inline: [], children: [], checked: undefined };
  const gather = (kids) => {
    for (const n of kids) {
      if (isEl(n, 'input') && (n.attrs.get('type') ?? '').toLowerCase() === 'checkbox' && acc.checked === undefined) acc.checked = n.attrs.has('checked');
      else if (n.name !== undefined && ITEM_CHILDREN.has(n.name)) acc.children.push(...blocksOf([n]));
      else if (n.name !== undefined && BLOCKS.has(n.name)) { acc.inline.push(SEP); gather(n.children); acc.inline.push(SEP); }
      else acc.inline.push(n);
    }
  };
  gather(nodes);
  return { content: content(acc.inline), children: acc.children, checked: acc.checked };
}

function figure(el) {
  const find = (nodes, name) => {
    for (const n of nodes) {
      if (isEl(n, name)) return n;
      const hit = n.children && find(n.children, name);
      if (hit) return hit;
    }
    return null;
  };
  const img = find(el.children, 'img');
  const image = img && imageBlock(img);
  if (!image) return blocksOf(el.children);
  const cap = find(el.children, 'figcaption');
  const caption = cap ? rawText(cap.children).replace(/\s+/g, ' ').trim() : '';
  return [caption ? { type: 'figure', child: image, caption } : image];
}

function blockOf(el) {
  const name = el.name;
  if (/^h[1-6]$/.test(name)) {
    const inline = content(el.children);
    return inline.length ? [{ type: 'heading', level: Number(name[1]), content: inline }] : [];
  }
  switch (name) {
    case 'p': return run(el.children);
    case 'ul': case 'ol': return list(el);
    case 'blockquote': {
      const inline = content(el.children);
      return inline.length ? [{ type: 'blockquote', content: inline }] : [];
    }
    case 'pre': {
      const code = el.children.find((c) => !blankText(c));
      const value = rawText(el.children).replace(/^\r?\n/, '').replace(/\s+$/, '');
      const lang = (code && isEl(code, 'code') ? langOf(code) : undefined) ?? langOf(el);
      return value ? [lang ? { type: 'code', value, lang } : { type: 'code', value }] : [];
    }
    case 'hr': return [{ type: 'divider' }];
    case 'img': { const image = imageBlock(el); return image ? [image] : []; }
    case 'figure': return figure(el);
    default: return blocksOf(el.children);
  }
}

/** A container's nodes as blocks: each block tag its own, the inline runs between as paragraphs. */
function blocksOf(nodes) {
  const out = [];
  let pending = [];
  const flush = () => { out.push(...run(pending)); pending = []; };
  for (const n of nodes) {
    if (n.name !== undefined && BLOCKS.has(n.name)) { flush(); out.push(...blockOf(n)); }
    else pending.push(n);
  }
  flush();
  return out;
}

/** The page as { blocks, title }: `title` is its <title>'s words, when it has one with words. */
export function readHtml(html) {
  try {
    const { root, title } = parse(str(html));
    return { blocks: blocksOf(root.children), ...(title ? { title } : {}) };
  } catch {
    return { blocks: [] };
  }
}

/** An HTML page as PortableDoc blocks that pass validate. Never throws. */
export const fromHtml = (html) => readHtml(html).blocks;
