// SPDX-License-Identifier: Apache-2.0
// An HTML page (a browser's saved page, a CMS or Google Docs export) as PortableDoc blocks, with no
// DOM: a small tokenizer, a tree of at most MAX_OPEN open elements, then blocks. Headings,
// paragraphs, lists (nested, start kept, a checkbox item a checklist item), quotes, pre>code, hr,
// img and figure become their blocks; b/strong, i/em, s/del, code and a href their marks and links.
// Script, style, template and noscript are left out; any other tag keeps only its words.

import { merge, parser, text } from './from-markdown-inline.js';
import { safeUrl } from './util.js';

const ENTITY = /&([a-z#][a-z0-9]{1,31});/gi;
const ATTR = /([^\s"'>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
// HTML's own whitespace; a no-break space is a word, as a browser keeps it.
const SPACE = /[ \t\n\r\f]+/g;
const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr']);
// Raw text: nothing in them is a tag. All but <title> (the doc's title) are left out.
const RAW = new Set(['script', 'style', 'template', 'noscript', 'title']);
const BLOCK = new Set([
  'address', 'article', 'aside', 'blockquote', 'body', 'caption', 'center', 'dd', 'details', 'div', 'dl', 'dt',
  'fieldset', 'figcaption', 'figure', 'footer', 'form', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'header', 'hr',
  'html', 'li', 'main', 'nav', 'ol', 'p', 'pre', 'section', 'summary', 'table', 'tbody', 'tfoot', 'thead', 'tr', 'ul',
]);
const MARKS = { b: 'strong', strong: 'strong', i: 'em', em: 'em', s: 'strikethrough', del: 'strikethrough', strike: 'strikethrough' };
// Open elements past this are read as text, so a deep page stays within validate's depth limits.
const MAX_OPEN = 64;

const decode = (s) => s.replace(ENTITY, (ref) => parser.utils.unescapeAll(ref));

/** Each tag's attributes as a Map, the first of a name winning, values decoded. */
function attrsOf(s) {
  const attrs = new Map();
  for (const a of s.matchAll(ATTR)) {
    const key = a[1].toLowerCase();
    if (!attrs.has(key)) attrs.set(key, decode(a[2] ?? a[3] ?? a[4] ?? ''));
  }
  return attrs;
}

/** The page as a tree of { name, attrs, children } and text strings, and its <title>'s text. */
function parse(html) {
  const s = html;
  const lower = s.toLowerCase();
  // A quote that opens after a '=' in a tag holds a value only when the quote comes again later.
  const lastQuote = { '"': s.lastIndexOf('"'), "'": s.lastIndexOf("'") };
  const tagEnd = (lt) => {
    for (let j = lt + 1; j < s.length; j++) {
      const c = s[j];
      if (c === '>') return j;
      if ((c === '"' || c === "'") && s[j - 1] === '=' && lastQuote[c] > j) j = s.indexOf(c, j + 1);
    }
    return -1;
  };
  const root = { name: '#root', attrs: new Map(), children: [] };
  const stack = [root];
  let title = '';
  const put = (t) => t && stack.at(-1).children.push(decode(t));
  // Pop through the nearest open `name`, looking down past only the elements `pass` allows.
  const closeOpen = (name, pass) => {
    for (let k = stack.length - 1; k > 0; k--) {
      if (stack[k].name === name) return void (stack.length = k);
      if (!pass(stack[k].name)) return;
    }
  };
  let i = 0;
  while (i < s.length) {
    const lt = s.indexOf('<', i);
    if (lt === -1) {
      put(s.slice(i));
      break;
    }
    put(s.slice(i, lt));
    if (s.startsWith('<!--', lt)) {
      const end = s.indexOf('-->', lt + 4);
      i = end === -1 ? s.length : end + 3;
      continue;
    }
    const m = /^<(\/?)([a-z][a-z0-9-]*)|^<[!?]/i.exec(s.slice(lt, lt + 40));
    if (!m) {
      put('<');
      i = lt + 1;
      continue;
    }
    const gt = tagEnd(lt);
    if (gt === -1) {
      put(s.slice(lt));
      break;
    }
    i = gt + 1;
    if (!m[2]) continue; // <!DOCTYPE>, <![CDATA[...]]> and <?...?> show nothing
    const name = m[2].toLowerCase();
    if (m[1]) {
      closeOpen(name, () => true);
      continue;
    }
    if (RAW.has(name)) {
      const close = lower.indexOf(`</${name}`, i);
      const end = close === -1 ? s.length : close;
      if (name === 'title' && !title) title = decode(s.slice(i, end)).replace(SPACE, ' ').trim();
      i = close === -1 ? s.length : Math.max(s.indexOf('>', close) + 1, close + 1);
      continue;
    }
    // A block closes an open <p>, and an <li> the open <li> of its own list, as a browser does.
    if (BLOCK.has(name)) closeOpen('p', (n) => !BLOCK.has(n));
    if (name === 'li') closeOpen('li', (n) => n !== 'ul' && n !== 'ol');
    if (stack.length > MAX_OPEN && !VOID.has(name)) continue;
    const node = { name, attrs: attrsOf(s.slice(lt + 1 + name.length, gt)), children: [] };
    stack.at(-1).children.push(node);
    if (!VOID.has(name)) stack.push(node);
  }
  return { root, title };
}

const isBlock = (n) => typeof n !== 'string' && BLOCK.has(n.name);
const isList = (n) => typeof n !== 'string' && (n.name === 'ul' || n.name === 'ol');
const blank = (nodes) => nodes.every((n) => n.type === 'text' && n.value.trim() === '');

/** The text a node shows in a <pre>: every space and line kept, a <br> a line. */
const rawText = (n) => (typeof n === 'string' ? n : n.name === 'br' ? '\n' : n.children.map(rawText).join(''));

/**
 * Nodes as inline content. Runs of whitespace are one space, none at the start, after a line
 * break or at the end; a block met inline (a <div> in a link) keeps the words on each side apart.
 */
function inline(nodes) {
  const state = { space: true };
  const walk = (list) => list.flatMap((n) => one(n));
  // A block's edge: one space, unless the words already end in one.
  const gap = () => (state.space ? [] : ((state.space = true), [text(' ')]));
  const one = (n) => {
    if (typeof n === 'string') {
      let v = n.replace(SPACE, ' ');
      if (state.space) v = v.replace(/^ /, '');
      if (v) state.space = v.endsWith(' ');
      return v ? [text(v)] : [];
    }
    if (n.name === 'br') return (state.space = true), [text('\n')];
    if (n.name === 'img') {
      const shown = image(n, true);
      if (shown.length) state.space = false;
      return shown;
    }
    if (Object.hasOwn(MARKS, n.name)) {
      const children = merge(walk(n.children));
      return children.length ? [{ type: MARKS[n.name], children }] : [];
    }
    if (n.name === 'code') {
      const value = rawText(n).replace(SPACE, ' ');
      if (value.trim() === '') return [];
      state.space = false;
      return [{ type: 'code', value }];
    }
    if (n.name === 'a') {
      const children = merge(walk(n.children));
      const href = safeUrl(n.attrs.get('href') ?? '');
      if (href === null) return children;
      return [{ type: 'link', href, children: children.length ? children : [text(href)] }];
    }
    if (BLOCK.has(n.name) || n.name === 'td' || n.name === 'th') return [...gap(), ...walk(n.children), ...gap()];
    return walk(n.children);
  };
  const out = merge(walk(nodes)).map((n) => (n.type === 'text' ? text(n.value.replace(/ +\n/g, '\n')) : n));
  trimEnd(out);
  if (out[0]?.type === 'text') out[0] = text(out[0].value.replace(/^\n+/, ''));
  return merge(out);
}

/** Drop the trailing spaces and line breaks of inline content, inside its last mark too. */
function trimEnd(nodes) {
  for (let last = nodes.at(-1); last; last = nodes.at(-1)) {
    if (last.type === 'text') {
      const v = last.value.replace(/[ \n]+$/, '');
      if (v) return void (nodes[nodes.length - 1] = text(v));
      nodes.pop();
    } else return Array.isArray(last.children) && trimEnd(last.children);
  }
}

/** An <img>: as a block, an image of its safe src, alt, width and height; inline, a link labelled by its alt. */
function image(n, inlined) {
  const src = safeUrl((n.attrs.get('src') ?? '').trim());
  const alt = (n.attrs.get('alt') ?? '').replace(SPACE, ' ').trim();
  if (inlined) return src === null ? (alt ? [text(alt)] : []) : [{ type: 'link', href: src, children: [text(alt || src)] }];
  if (src === null) return alt ? [{ type: 'paragraph', content: [text(alt)] }] : [];
  const size = {};
  for (const key of ['width', 'height']) {
    const v = (n.attrs.get(key) ?? '').trim();
    if (v) size[key] = /^\d{1,9}$/.test(v) ? Number(v) : v;
  }
  return [{ type: 'image', src, ...(alt ? { alt } : {}), ...size }];
}

const find = (n, name) => (typeof n === 'string' ? null : n.name === name ? n : n.children.reduce((hit, c) => hit ?? find(c, name), null));
// Inline content's words, marks and links left out.
const plain = (nodes) => nodes.map((x) => x.value ?? plain(x.children ?? [])).join('');

/** A list: its <li> children as items, a checkbox at an item's head making it a checklist. */
function list(n) {
  const items = [];
  for (const li of n.children) {
    // A list written straight in a list (some exports do) nests under the item before it.
    if (isList(li) && items.length) {
      items.at(-1).blocks.push(...list(li));
      continue;
    }
    const kids = li.name === 'li' ? li.children : [li]; // stray words or tags: an item of their own
    const at = kids.findIndex((k) => isList(k) || (typeof k !== 'string' && BLOCK.has(k.name) && k.name !== 'p'));
    const head = at === -1 ? kids : kids.slice(0, at);
    const box = head.reduce((hit, k) => hit ?? find(k, 'input'), null);
    const checked = box && /^checkbox$/i.test(box.attrs.get('type') ?? '') ? box.attrs.has('checked') : undefined;
    items.push({ content: inline(head), checked, blocks: at === -1 ? [] : blocks(kids.slice(at)) });
  }
  const kept = items.filter((it) => !blank(it.content) || it.blocks.length);
  if (!kept.length) return [];
  const withKids = (item, kids) => (kids.length ? { ...item, children: kids } : item);
  if (kept.some((it) => it.checked !== undefined)) {
    return [{ type: 'list', ordered: false, task: true, items: kept.map((it) => withKids({ content: it.content, checked: it.checked === true }, it.blocks)) }];
  }
  const ordered = n.name === 'ol';
  const block = { type: 'list', ordered, items: kept.map((it) => (it.blocks.length ? { content: it.content, children: it.blocks } : it.content)) };
  const start = Number((n.attrs.get('start') ?? '').trim() || 1);
  if (ordered && Number.isSafeInteger(start) && start !== 1) block.start = start;
  return [block];
}

/** A <pre> as a code block, its language from a language-x (or lang-x) class on it or its <code>. */
function pre(n) {
  const value = rawText(n).replace(/^\r?\n/, '').replace(/\n+$/, '');
  if (value.trim() === '') return [];
  const code = n.children.find((c) => typeof c !== 'string' && c.name === 'code');
  const classes = `${n.attrs.get('class') ?? ''} ${code?.attrs.get('class') ?? ''}`;
  const lang = /(?:^|\s)lang(?:uage)?-([^\s]+)/.exec(classes)?.[1];
  return [lang ? { type: 'code', value, lang } : { type: 'code', value }];
}

/** A <figure> with an image: the image, under its <figcaption>'s words when it has them. */
function figure(n) {
  const img = find(n, 'img');
  const [shown] = img ? image(img, false) : [];
  if (shown?.type !== 'image') return blocks(n.children);
  const cap = find(n, 'figcaption');
  const caption = cap ? plain(inline(cap.children)).replace(/\s+/g, ' ').trim() : '';
  return [caption ? { type: 'figure', caption, child: shown } : shown];
}

/** A block element as its blocks: any it does not name (a div, a table) as the blocks it holds. */
function block(n) {
  const { name } = n;
  if (name === 'p') return run(n.children);
  if (isList(n)) return list(n);
  if (name === 'pre') return pre(n);
  if (name === 'hr') return [{ type: 'divider' }];
  if (name === 'figure') return figure(n);
  if (!/^(?:h[1-6]|blockquote)$/.test(name)) return blocks(n.children);
  const content = inline(n.children);
  if (blank(content)) return [];
  return [name === 'blockquote' ? { type: 'blockquote', content } : { type: 'heading', level: Number(name[1]), content }];
}

/** Inline nodes as a paragraph, or one image when an <img> is all they hold. */
function run(nodes) {
  const shown = nodes.filter((k) => typeof k !== 'string' || k.trim() !== '');
  if (shown.length === 1 && typeof shown[0] !== 'string' && shown[0].name === 'img') return image(shown[0], false);
  const content = inline(nodes);
  return blank(content) ? [] : [{ type: 'paragraph', content }];
}

/** Nodes as blocks: each block element its blocks, the inline nodes between them a paragraph. */
function blocks(nodes) {
  const out = [];
  let pending = [];
  for (const n of [...nodes, null]) {
    if (n !== null && !isBlock(n)) {
      pending.push(n);
      continue;
    }
    out.push(...run(pending));
    pending = [];
    if (n !== null) out.push(...block(n));
  }
  return out;
}

/** An HTML page as { blocks, title }: `title` is its <title>'s words, '' when it has none. Never throws. */
export function readHtml(html) {
  const { root, title } = parse(typeof html === 'string' ? html : '');
  return { blocks: blocks(root.children), title };
}

/** An HTML page as PortableDoc blocks that pass validate. Never throws. */
export const fromHtml = (html) => readHtml(html).blocks;
