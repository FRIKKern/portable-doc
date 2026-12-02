// SPDX-License-Identifier: Apache-2.0
// An HTML page (saved from a browser, a CMS export, a Google Docs export) read as PortableDoc blocks.
// No DOM: a small tokenizer builds a tree, closing a <p> or <li> where a browser would, then each
// element maps to the block or mark its Markdown form gives. Script, style, comments and the head
// are dropped; any other tag keeps only its text. Elements open past MAX_DEPTH levels are not
// opened (their words go to the level above), which keeps every list, mark and the reading itself
// within validate's limits.

import { MAX_DEPTH } from '@portable-doc/validate';
import { parser } from './from-markdown-inline.js';
import { htmlImage } from './image-import.js';
import { safeUrl, str } from './util.js';

const ENTITY = /&([a-z#][a-z0-9]{1,31});/gi;
const ATTR = /([^\s"'>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
const NAME = /<(\/?)([a-z][a-z0-9:-]*)/iy;
const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr']);
const RAW = new Set(['script', 'style', 'title', 'textarea']);
const SKIP = new Set(['script', 'style', 'head', 'title', 'template']);
const HEADINGS = new Set(['h1', 'h2', 'h3', 'h4', 'h5', 'h6']);
// Elements whose children are read as blocks of their own; an element not named here is inline.
const CONTAINERS = new Set(['html', 'body', 'main', 'article', 'section', 'header', 'footer', 'nav', 'aside', 'div', 'table', 'thead', 'tbody', 'tfoot', 'tr', 'form', 'fieldset', 'details', 'summary', 'dl', 'dt', 'dd', 'address', 'center', 'hgroup', 'figcaption']);
const BLOCKS = new Set([...HEADINGS, ...CONTAINERS, 'p', 'ul', 'ol', 'li', 'blockquote', 'pre', 'hr', 'figure']);
const MARKS = { b: 'strong', strong: 'strong', i: 'em', em: 'em', s: 'strikethrough', del: 'strikethrough', strike: 'strikethrough' };

const decode = (s) => s.replace(ENTITY, (ref) => parser.utils.unescapeAll(ref));
const collapse = (s) => s.replace(/[ \t\n\r\f]+/g, ' ');
const text = (value) => ({ type: 'text', value });
const el = (node, ...names) => typeof node !== 'string' && names.includes(node.name);

function attrs(raw) {
  const out = new Map();
  for (const a of raw.matchAll(ATTR)) {
    const key = a[1].toLowerCase();
    if (!out.has(key)) out.set(key, decode(a[2] ?? a[3] ?? a[4] ?? ''));
  }
  return out;
}

// Where the tag opened at `from` ends (its '>'), a quote after '=' read as a value; -1 if never.
function tagEnd(s, from) {
  let quote = '';
  let eq = false;
  for (let j = from; j < s.length; j++) {
    const c = s[j];
    if (quote) { if (c === quote) quote = ''; continue; }
    if (c === '>') return j;
    if (c === '=') eq = true;
    else if ((c === '"' || c === "'") && eq) quote = c;
    else if (!/\s/.test(c)) eq = false;
  }
  return -1;
}

/** The page as a tree of { name, attrs, raw, children } and strings, and its first <title>'s text. */
function parse(html) {
  const s = str(html).replace(/\r\n?/g, '\n');
  const root = { name: '', attrs: new Map(), raw: '', children: [] };
  const stack = [root];
  let title;
  const add = (node) => stack.at(-1).children.push(node);
  // Pop back to (and past) the nearest open `name`, looking down no further than an element in `stop`.
  const closeTo = (name, stop) => {
    for (let k = stack.length - 1; k > 0; k--) {
      if (stack[k].name === name) return void (stack.length = k);
      if (stop(stack[k].name)) return;
    }
  };
  let i = 0;
  while (i < s.length) {
    const lt = s.indexOf('<', i);
    if (lt < 0) { add(decode(s.slice(i))); break; }
    if (lt > i) add(decode(s.slice(i, lt)));
    i = lt;
    if (s.startsWith('<!--', i)) {
      const end = s.indexOf('-->', i + 4);
      i = end < 0 ? s.length : end + 3;
      continue;
    }
    if (s[i + 1] === '!' || s[i + 1] === '?') {
      const end = s.indexOf('>', i);
      i = end < 0 ? s.length : end + 1;
      continue;
    }
    NAME.lastIndex = i;
    const m = NAME.exec(s);
    const end = m ? tagEnd(s, i + m[0].length) : -1;
    if (!m || end < 0) {
      // Not a tag, or one never closed: its '<' is text (all the rest, when never closed).
      add(decode(m ? s.slice(i) : '<'));
      i = m ? s.length : i + 1;
      continue;
    }
    const name = m[2].toLowerCase();
    const raw = s.slice(i + m[0].length, end);
    i = end + 1;
    if (m[1] && name !== 'br') {
      for (let k = stack.length - 1; k > 0; k--) if (stack[k].name === name) { stack.length = k; break; }
      continue;
    }
    if (name === 'li') closeTo('li', (n) => n === 'ul' || n === 'ol');
    if (BLOCKS.has(name)) closeTo('p', (n) => BLOCKS.has(n));
    const node = { name, attrs: attrs(raw), raw, children: [] };
    add(node);
    if (RAW.has(name)) {
      const closer = new RegExp(`</${name}`, 'gi');
      closer.lastIndex = i;
      const close = closer.exec(s)?.index ?? -1;
      const body = s.slice(i, close < 0 ? s.length : close);
      node.children.push(name === 'script' || name === 'style' ? body : decode(body));
      if (name === 'title' && title === undefined) title = collapse(decode(body)).trim();
      const after = close < 0 ? -1 : s.indexOf('>', close);
      i = after < 0 ? s.length : after + 1;
    } else if (!VOID.has(name) && stack.length <= MAX_DEPTH) stack.push(node);
  }
  return { root, title };
}

// An element's text as written: <br> a line break; script and style none.
const textOf = (node) => (typeof node === 'string' ? node : el(node, 'br') ? '\n' : SKIP.has(node.name) ? '' : node.children.map(textOf).join(''));
const image = (node) => htmlImage(`<img${node.raw}>`)?.[0] ?? null;

function inline(nodes) {
  const out = [];
  for (const node of nodes) {
    if (typeof node === 'string') { out.push(text(collapse(node))); continue; }
    const { name } = node;
    if (name === 'br') out.push(text('\n'));
    else if (Object.hasOwn(MARKS, name)) {
      const children = inline(node.children);
      if (children.length) out.push({ type: MARKS[name], children });
    } else if (name === 'code' || name === 'pre') {
      const value = collapse(textOf(node));
      if (value.trim()) out.push({ type: 'code', value });
    } else if (name === 'a' || name === 'img') {
      // A link keeps its href when safe, else its words; an image among words is a link to it, labelled by its alt.
      const href = safeUrl(node.attrs.get(name === 'a' ? 'href' : 'src') ?? '');
      const words = name === 'a' ? inline(node.children) : node.attrs.get('alt') ? [text(collapse(node.attrs.get('alt')))] : [];
      if (href === null) out.push(...words);
      else out.push({ type: 'link', href, children: words.length ? words : [text(href)] });
    } else if (name === 'input' || SKIP.has(name)) continue;
    else if (BLOCKS.has(name) || name === 'td' || name === 'th') out.push(text(' '), ...inline(node.children), text(' '));
    else out.push(...inline(node.children));
  }
  return out;
}

/** Inline nodes as a browser shows their spaces: runs of one, none at either end or around a break; empty nodes dropped. */
function tidy(nodes) {
  let space = true;
  let last = null;
  const walk = (list) => {
    for (const n of list) {
      if (n.type !== 'text') {
        if (n.children) walk(n.children);
        else { space = false; last = null; }
      } else if (n.value === '\n') {
        if (last) last.value = last.value.replace(/ +$/, '');
        space = true;
        last = n;
      } else {
        n.value = space ? n.value.replace(/^ +/, '') : n.value;
        if (n.value) { space = n.value.endsWith(' '); last = n; }
      }
    }
  };
  walk(nodes);
  if (last) last.value = last.value.replace(/[ \n]+$/, '');
  const prune = (list) => {
    const out = [];
    for (const n of list) {
      if (n.children) n.children = prune(n.children);
      if (n.type === 'text' ? n.value === '' : n.children?.length === 0) continue;
      if (n.type === 'text' && out.at(-1)?.type === 'text') out.at(-1).value += n.value;
      else out.push(n);
    }
    return out;
  };
  return prune(nodes);
}

// A run of inline nodes as a paragraph, or as an image block when it is one <img> and nothing else.
function paragraph(nodes) {
  const shown = nodes.filter((n) => !(typeof n === 'string' && n.trim() === ''));
  const img = shown.length === 1 && el(shown[0], 'img') ? image(shown[0]) : null;
  if (img) return [img];
  const content = tidy(inline(nodes));
  return content.length ? [{ type: 'paragraph', content }] : [];
}

// The first checkbox among an item's own nodes, nested lists aside: null, or whether it is checked.
function checkbox(nodes) {
  for (const n of nodes) {
    if (typeof n === 'string' || el(n, 'ul', 'ol')) continue;
    if (n.name === 'input' && n.attrs.get('type')?.toLowerCase() === 'checkbox') return n.attrs.has('checked');
    const inner = checkbox(n.children);
    if (inner !== null) return inner;
  }
  return null;
}

function list(node) {
  const ordered = node.name === 'ol';
  const items = [];
  let task = false;
  for (const li of node.children) {
    if (!el(li, 'li')) continue;
    const box = ordered ? null : checkbox(li.children);
    if (box !== null) task = true;
    const content = tidy(inline(li.children.filter((c) => !el(c, 'ul', 'ol'))));
    const children = li.children.filter((c) => el(c, 'ul', 'ol')).flatMap(list);
    if (content.length || children.length) items.push({ content, checked: box ?? false, ...(children.length ? { children } : {}) });
  }
  if (!items.length) return [];
  if (task) return [{ type: 'list', ordered: false, task: true, items }];
  const block = { type: 'list', ordered, items: items.map(({ checked, ...it }) => (it.children ? it : it.content)) };
  const start = /^\s*-?\d{1,15}\s*$/.test(node.attrs.get('start') ?? '') ? Number(node.attrs.get('start')) : 1;
  if (ordered && start !== 1) block.start = start;
  return [block];
}

function find(nodes, name) {
  for (const n of nodes) {
    if (typeof n === 'string' || n.name === 'figcaption') continue;
    if (n.name === name) return n;
    const inner = find(n.children, name);
    if (inner) return inner;
  }
  return null;
}

function block(node) {
  const { name, children } = node;
  if (HEADINGS.has(name)) {
    const content = tidy(inline(children));
    return content.length ? [{ type: 'heading', level: Number(name[1]), content }] : [];
  }
  switch (name) {
    case 'p': return paragraph(children);
    case 'ul': case 'ol': return list(node);
    case 'hr': return [{ type: 'divider' }];
    case 'blockquote': {
      const content = tidy(inline(children));
      return content.length ? [{ type: 'blockquote', content }] : [];
    }
    case 'pre': {
      const value = textOf(node).replace(/^\n/, '').replace(/\n$/, '');
      const code = children.find((c) => el(c, 'code'));
      const lang = /(?:^|\s)lang(?:uage)?-(\S+)/.exec(`${code?.attrs.get('class') ?? ''} ${node.attrs.get('class') ?? ''}`)?.[1];
      return value.trim() ? [{ type: 'code', value, ...(lang ? { lang } : {}) }] : [];
    }
    case 'figure': {
      const img = find(children, 'img');
      const pic = img && image(img);
      if (!pic) return blocks(children);
      const caption = collapse(textOf(children.find((c) => el(c, 'figcaption')) ?? '')).trim();
      return [caption ? { type: 'figure', caption, child: pic } : pic];
    }
    case 'li': return paragraph(children);
    default: return blocks(children);
  }
}

function blocks(nodes) {
  const out = [];
  let run = [];
  for (const node of nodes) {
    if (typeof node !== 'string' && SKIP.has(node.name)) continue;
    if (typeof node === 'string' || !BLOCKS.has(node.name)) { run.push(node); continue; }
    out.push(...paragraph(run), ...block(node));
    run = [];
  }
  out.push(...paragraph(run));
  return out;
}

/** The page's blocks, and its <title>'s text when it has one. Never throws. */
export function readHtml(html) {
  const { root, title } = parse(html);
  return { blocks: blocks(root.children), ...(title ? { title } : {}) };
}

/** An HTML page as PortableDoc blocks that pass validate. Never throws. */
export const fromHtml = (html) => readHtml(html).blocks;
