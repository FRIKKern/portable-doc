// SPDX-License-Identifier: Apache-2.0
// An HTML page (saved from a browser, a CMS or a Google Docs export) as PortableDoc blocks, with no
// DOM: a small tokenizer gives tags and text, a tree closes tags as a browser does in the common
// cases (a <p> before the next block, an <li> before the next item), and the tree becomes blocks.
// Script, style, template and title text and comments are left out; any tag not read here keeps
// its words. Linear in the page; nesting past LIMIT elements keeps its words, with one notice.

import { NESTING_KEPT_AS_TEXT } from './from-markdown.js';
import { merge, parser, text } from './from-markdown-inline.js';
import { safeUrl, str } from './util.js';

// The deepest element kept: past it a tag is dropped and its words stay in the element above,
// so a doc stays within validate's block and value depths.
const LIMIT = 64;
const ENTITY = /&([a-z#][a-z0-9]{1,31});/gi;
const NAME = /^<(\/?)([a-z][a-z0-9-]*)/i;
const ATTR = /([^\s"'>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
// HTML white space; a no-break space is a word.
const WS = /[ \t\n\r\f]+/g;
const HEADING = /^h([1-6])$/;
const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr']);
const HIDDEN = new Set(['script', 'style', 'template', 'title']);
const LISTS = new Set(['ul', 'ol']);
// Tags that open a block of their own: each closes an open <p>, and its words never glue to the next.
const BLOCK = new Set([
  'address', 'article', 'aside', 'blockquote', 'body', 'caption', 'center', 'dd', 'details', 'dialog', 'div', 'dl', 'dt',
  'fieldset', 'figcaption', 'figure', 'footer', 'form', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'head', 'header', 'hgroup',
  'hr', 'html', 'li', 'main', 'menu', 'nav', 'ol', 'p', 'pre', 'search', 'section', 'summary', 'table', 'tbody', 'td',
  'tfoot', 'th', 'thead', 'tr', 'ul',
]);
const MARKS = { b: 'strong', strong: 'strong', i: 'em', em: 'em', s: 'strikethrough', del: 'strikethrough', strike: 'strikethrough' };

const decode = (s) => s.replace(ENTITY, (ref) => parser.utils.unescapeAll(ref));
const blank = (s) => s.replace(WS, '') === '';
const add = (out, list) => {
  for (const x of list) out.push(x);
  return out;
};

/** Where the tag opened at lt ends, a quoted attribute value skipped; -1 if none (as visibleText's). */
function tagEnd(s, lt, lastQuote) {
  let j = lt + 1;
  while (j < s.length) {
    const c = s[j];
    if (c === '>') return j;
    j += 1;
    if (c !== '=') continue;
    while (j < s.length && /\s/.test(s[j])) j += 1;
    const q = s[j];
    if (q !== '"' && q !== "'") continue;
    const close = j < lastQuote[q] ? s.indexOf(q, j + 1) : -1;
    if (close === -1) return s.indexOf('>', j + 1);
    j = close + 1;
  }
  return -1;
}

/** The page as tokens, { kind: 'text' | 'open' | 'close' }, and its first <title>'s words. */
function tokens(s) {
  const lower = s.toLowerCase();
  const lastQuote = { '"': s.lastIndexOf('"'), "'": s.lastIndexOf("'") };
  const out = [];
  let title;
  let i = 0;
  while (i < s.length) {
    const lt = s.indexOf('<', i);
    if (lt === -1) {
      out.push({ kind: 'text', value: decode(s.slice(i)) });
      break;
    }
    if (lt > i) out.push({ kind: 'text', value: decode(s.slice(i, lt)) });
    if (s.startsWith('<!--', lt)) {
      const end = s.indexOf('-->', lt + 4);
      i = end === -1 ? s.length : end + 3;
      continue;
    }
    const m = NAME.exec(s.slice(lt, lt + 64));
    if (!m && s[lt + 1] !== '!' && s[lt + 1] !== '?') {
      out.push({ kind: 'text', value: '<' }); // 1 < 2: a '<' that opens no tag is text
      i = lt + 1;
      continue;
    }
    const end = tagEnd(s, lt, lastQuote);
    if (end === -1) {
      out.push({ kind: 'text', value: decode(s.slice(lt)) });
      break;
    }
    i = end + 1;
    if (!m) continue; // <!DOCTYPE html>, <?xml ?>
    const name = m[2].toLowerCase();
    if (m[1]) {
      out.push({ kind: 'close', name });
      continue;
    }
    const attrs = new Map();
    for (const a of s.slice(lt + m[0].length, end).matchAll(ATTR)) {
      const key = a[1].toLowerCase();
      if (!attrs.has(key)) attrs.set(key, decode(a[2] ?? a[3] ?? a[4] ?? ''));
    }
    if (HIDDEN.has(name)) {
      const stop = lower.indexOf(`</${name}`, i);
      if (name === 'title' && title === undefined) title = decode(s.slice(i, stop === -1 ? s.length : stop)).replace(WS, ' ').trim();
      const gt = stop === -1 ? -1 : s.indexOf('>', stop);
      i = gt === -1 ? s.length : gt + 1;
      continue;
    }
    out.push({ kind: 'open', name, attrs, at: lt });
  }
  return { list: out, title };
}

/** The tokens as a tree of { name, attrs, children }, a child a string of text or an element. */
function tree(list, notices, s) {
  const root = { name: '#root', attrs: new Map(), children: [] };
  const stack = [root];
  const dropped = new Map(); // each name's opens past LIMIT, whose closes are dropped too
  // Close the nearest open `name`, unless an element of `stop` is nearer.
  const popTo = (name, stop) => {
    for (let k = stack.length - 1; k > 0; k--) {
      if (stack[k].name === name) {
        stack.length = k;
        return;
      }
      if (stop.has(stack[k].name)) return;
    }
  };
  for (const tok of list) {
    if (tok.kind === 'text') {
      stack.at(-1).children.push(tok.value);
      continue;
    }
    if (tok.kind === 'close') {
      if (dropped.get(tok.name)) dropped.set(tok.name, dropped.get(tok.name) - 1);
      else {
        const k = stack.findLastIndex((n) => n.name === tok.name);
        if (k > 0) stack.length = k;
      }
      continue;
    }
    if (BLOCK.has(tok.name)) popTo('p', BLOCK);
    if (tok.name === 'li') popTo('li', LISTS);
    const el = { name: tok.name, attrs: tok.attrs, children: [] };
    if (VOID.has(tok.name)) {
      stack.at(-1).children.push(el);
      continue;
    }
    if (stack.length > LIMIT) {
      dropped.set(tok.name, (dropped.get(tok.name) ?? 0) + 1);
      if (!notices.length) notices.push({ code: NESTING_KEPT_AS_TEXT, path: '/blocks', line: s.slice(0, tok.at).split('\n').length, lines: 1 });
      continue;
    }
    stack.at(-1).children.push(el);
    stack.push(el);
  }
  return root;
}

/** The words under a node, tags dropped and white space as written; a <br> is a line break. */
const raw = (node) => (typeof node === 'string' ? node : node.name === 'br' ? '\n' : node.children.map(raw).join(''));
const words = (node) => raw(node).replace(WS, ' ').trim();
const findAll = (node, name, out = []) => {
  for (const c of node.children) {
    if (typeof c === 'string') continue;
    if (c.name === name) out.push(c);
    else findAll(c, name, out);
  }
  return out;
};

function image(el) {
  const src = safeUrl(el.attrs.get('src'));
  if (src === null) return [];
  const alt = (el.attrs.get('alt') ?? '').replace(WS, ' ').trim();
  const size = {};
  for (const key of ['width', 'height']) if (/^\d{1,6}$/.test(el.attrs.get(key) ?? '')) size[key] = Number(el.attrs.get(key));
  return [{ type: 'image', src, ...(alt ? { alt } : {}), ...size }];
}

// ── inline ──────────────────────────────────────────────────────────────

// Text with its white space run together as a browser shows it; `state.space` is whether the words
// so far end in a space, so a run never starts with one or doubles one.
function put(value, state) {
  let v = value.replace(WS, ' ');
  if (state.space && v.startsWith(' ')) v = v.slice(1);
  if (v === '') return [];
  state.space = v.endsWith(' ');
  return [text(v)];
}

function inline(nodes, state) {
  const out = [];
  for (const node of nodes) add(out, inlineNode(node, state));
  return merge(out);
}

function inlineNode(node, state) {
  if (typeof node === 'string') return put(node, state);
  const { name } = node;
  if (name === 'br') {
    state.space = true;
    return [text('\n')];
  }
  if (name === 'img') {
    // An image among words is a link to it labelled by its alt (as fromMarkdown's), else its address.
    const src = safeUrl(node.attrs.get('src'));
    const label = (node.attrs.get('alt') ?? '').replace(WS, ' ').trim() || (src ?? '');
    if (!label) return [];
    state.space = false;
    return src === null || state.link ? [text(label)] : [{ type: 'link', href: src, children: [text(label)] }];
  }
  if (name === 'code' || name === 'kbd' || name === 'samp') {
    const value = raw(node).replace(WS, ' ').trim();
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
  if (!BLOCK.has(name)) return inline(node.children, state);
  // A block among words (a <p> in a <blockquote>, a list in a link) is apart from its neighbours.
  return [...put(' ', state), ...inline(node.children, state), ...put(' ', state)];
}

/** Nodes as one run of inline content, trimmed, with no space before a line break. */
function content(nodes) {
  const out = inline(nodes, { space: true, link: false }).map((n) => (n.type === 'text' ? text(n.value.replace(/ \n/g, '\n')) : n));
  const last = out.at(-1);
  if (last?.type === 'text') out[out.length - 1] = text(last.value.replace(/[ \t\n\r\f]+$/, ''));
  return merge(out);
}

// ── blocks ──────────────────────────────────────────────────────────────

// Words and inline tags between blocks as a paragraph; a run of pictures alone as image blocks.
function paragraph(nodes) {
  const solid = nodes.filter((n) => typeof n !== 'string' || !blank(n));
  if (solid.length && solid.every((n) => typeof n !== 'string' && n.name === 'img')) {
    const images = solid.flatMap(image);
    if (images.length === solid.length) return images;
  }
  const inner = content(nodes);
  return inner.length ? [{ type: 'paragraph', content: inner }] : [];
}

// A leading <input type="checkbox"> (inside a <p>, <label> or <span> too) makes an item a task.
function taskBox(nodes) {
  for (const n of nodes) {
    if (typeof n === 'string') {
      if (blank(n)) continue;
      return null;
    }
    if (n.name === 'input') return (n.attrs.get('type') ?? '').toLowerCase() === 'checkbox' ? { checked: n.attrs.has('checked') } : null;
    return ['p', 'label', 'span'].includes(n.name) ? taskBox(n.children) : null;
  }
  return null;
}

function list(node) {
  const items = [];
  for (const child of node.children) {
    if (typeof child === 'string' && blank(child)) continue;
    // Words or a tag straight in the list read as an item of their own.
    const li = typeof child !== 'string' && child.name === 'li' ? child : { name: 'li', attrs: new Map(), children: [child] };
    const box = taskBox(li.children);
    const blocks = flow(li.children);
    const head = blocks[0]?.type === 'paragraph' ? blocks.shift().content : [];
    if (head.length || blocks.length || box) items.push({ content: head, children: blocks, box });
  }
  if (!items.length) return [];
  const withChildren = (item, it) => (it.children.length ? { ...item, children: it.children } : item);
  if (items.some((it) => it.box)) {
    return [{ type: 'list', ordered: false, task: true, items: items.map((it) => withChildren({ content: it.content, checked: it.box?.checked ?? false }, it)) }];
  }
  const ordered = node.name === 'ol';
  const block = { type: 'list', ordered, items: items.map((it) => (it.children.length ? withChildren({ content: it.content }, it) : it.content)) };
  const start = node.attrs.get('start') ?? '';
  if (ordered && /^\s*-?\d{1,15}\s*$/.test(start) && Number(start) !== 1) block.start = Number(start);
  return [block];
}

// <pre>, or <pre><code class="language-js">, as a code block; one newline after <pre> is not code.
function code(pre) {
  const inner = pre.children.filter((n) => typeof n !== 'string' || !blank(n));
  const el = inner.length === 1 && typeof inner[0] !== 'string' && inner[0].name === 'code' ? inner[0] : null;
  const langOf = (e) => /(?:^|\s)lang(?:uage)?-(\S+)/.exec(e?.attrs.get('class') ?? '')?.[1];
  const lang = langOf(el) ?? langOf(pre);
  const value = raw(el ?? pre).replace(/^\r?\n/, '').replace(/\r?\n$/, '');
  if (blank(value)) return [];
  return [lang ? { type: 'code', value, lang } : { type: 'code', value }];
}

// A <figure> of one picture and its <figcaption> as a figure block; any other figure reads as its parts.
function figure(node) {
  const imgs = findAll(node, 'img');
  const caption = findAll(node, 'figcaption')[0];
  const rest = { name: '#rest', children: node.children.filter((c) => c !== caption) };
  const child = imgs.length === 1 && !words(rest) ? image(imgs[0])[0] : undefined;
  if (!child) return flow(node.children);
  const said = caption ? words(caption) : '';
  return [{ type: 'figure', child, ...(said ? { caption: said } : {}) }];
}

function flow(nodes) {
  const out = [];
  let run = [];
  const flush = () => {
    if (run.length) add(out, paragraph(run));
    run = [];
  };
  for (const node of nodes) {
    if (typeof node === 'string' || !BLOCK.has(node.name)) {
      run.push(node);
      continue;
    }
    flush();
    const { name } = node;
    const level = HEADING.exec(name);
    if (level) {
      const inner = content(node.children);
      if (inner.length) out.push({ type: 'heading', level: Number(level[1]), content: inner });
    } else if (name === 'p') add(out, paragraph(node.children));
    else if (LISTS.has(name)) add(out, list(node));
    else if (name === 'blockquote') {
      const inner = content(node.children);
      if (inner.length) out.push({ type: 'blockquote', content: inner });
    } else if (name === 'pre') add(out, code(node));
    else if (name === 'hr') out.push({ type: 'divider' });
    else if (name === 'figure') add(out, figure(node));
    else add(out, flow(node.children));
  }
  flush();
  return out;
}

/**
 * An HTML page as { blocks, notices, title? }: headings, paragraphs, lists (a leading checkbox makes
 * a checklist), quotes, code, dividers, images and figures, with bold, italic, strikethrough, code
 * and links inline. `title` is the page's <title>. A NESTING_KEPT_AS_TEXT notice says nesting past
 * the limit kept its words only. Never throws.
 */
export function readHtml(html) {
  const s = str(html);
  const notices = [];
  const { list: toks, title } = tokens(s);
  const blocks = flow(tree(toks, notices, s).children);
  return { blocks, notices, ...(title ? { title } : {}) };
}

/** An HTML page as PortableDoc blocks that pass validate (readHtml's blocks). Never throws. */
export const fromHtml = (html) => readHtml(html).blocks;
