// SPDX-License-Identifier: Apache-2.0
// An HTML page as PortableDoc blocks: a page saved from a browser, a CMS export or a Google
// Docs HTML export. No DOM: a small tokenizer (as inline-html.js reads tags for Markdown)
// builds a tree, and the tree reads as the blocks and inline nodes fromMarkdown gives the
// Markdown forms. Script, style and template contents and comments are left out; any other
// tag it does not know keeps only its text. Never throws.

import { merge, parser, text } from './from-markdown-inline.js';
import { renderInline } from './inline.js';
import { safeUrl, str } from './util.js';

// A character reference, as markdown-it matches one (from-markdown-inline.js).
const ENTITY = /&([a-z#][a-z0-9]{1,31});/gi;
const decode = (value) => value.replace(ENTITY, (ref) => parser.utils.unescapeAll(ref));
// HTML's own white space; a no-break space is a word.
const SPACE = /[\t\n\f\r ]+/g;
const ATTR = /([^\s"'>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
const NAME = /<(\/?)([a-z][a-z0-9-]*)/iy;
// The longest tag read: a '<' with no '>' this close is text, so a page of them stays linear.
const MAX_TAG = 4096;
// The deepest the tree goes; tags opened past it keep only their text. Each level is at most two
// value levels and a list is two tags, so every doc stays inside validate's MAX_DEPTH and MAX_VALUE_DEPTH.
const MAX_TREE = 120;
// Tags whose text is not markup: left out, except a <title> (the page's title) and a <textarea>.
const RAW = new Set(['script', 'style', 'template', 'title', 'textarea']);
const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr']);
const HEADING = /^h([1-6])$/;
const BLOCKS = new Set(['p', 'ul', 'ol', 'blockquote', 'pre', 'hr', 'figure', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6']);
// Tags that hold blocks of their own: read through, their words kept as paragraphs.
const CONTAINERS = new Set([
  '#root', 'html', 'head', 'body', 'main', 'article', 'section', 'div', 'header', 'footer', 'nav', 'aside',
  'address', 'center', 'details', 'summary', 'dialog', 'search', 'form', 'fieldset', 'legend', 'table',
  'caption', 'thead', 'tbody', 'tfoot', 'tr', 'td', 'th', 'dl', 'dt', 'dd', 'li', 'figcaption', 'hgroup', 'menu', 'noscript',
]);
const isBlock = (n) => n.name !== undefined && (BLOCKS.has(n.name) || CONTAINERS.has(n.name));
const isList = (n) => n.name === 'ul' || n.name === 'ol';
const blank = (content) => renderInline(content, true) === '';
const isSpace = (n) => n.text !== undefined && n.text.replace(SPACE, '') === '';

/** Where the tag opened at `i` ends (past its '>'), quoted values skipped; -1 when none is near. */
function tagEnd(s, i) {
  let quote = '';
  for (let j = i + 1; j < Math.min(s.length, i + MAX_TAG); j++) {
    if (quote) quote = s[j] === quote ? '' : quote;
    else if (s[j] === '"' || s[j] === "'") quote = s[j];
    else if (s[j] === '>') return j + 1;
  }
  return -1;
}

function attrsOf(raw) {
  const attrs = new Map();
  for (const a of raw.matchAll(ATTR)) {
    const key = a[1].toLowerCase();
    if (!attrs.has(key)) attrs.set(key, decode(a[2] ?? a[3] ?? a[4] ?? ''));
  }
  return attrs;
}

/** The page as tokens: { text } (entities not yet decoded), { name, close, attrs }, or { title }. */
function tokens(s) {
  const out = [];
  let at = 0;
  let i = 0;
  const words = (end) => { if (end > at) out.push({ text: s.slice(at, end) }); };
  while ((i = s.indexOf('<', i)) !== -1) {
    if (s.startsWith('<!--', i) || s[i + 1] === '!' || s[i + 1] === '?') {
      const comment = s.startsWith('<!--', i);
      const end = comment ? s.indexOf('-->', i + 4) : s.indexOf('>', i);
      words(i);
      i = at = end === -1 ? s.length : end + (comment ? 3 : 1);
      continue;
    }
    NAME.lastIndex = i;
    const m = NAME.exec(s);
    const end = m ? tagEnd(s, i) : -1;
    if (end === -1) {
      i++;
      continue;
    }
    words(i);
    const name = m[2].toLowerCase();
    const attrs = s.slice(i + m[0].length, end - 1);
    i = at = end;
    if (m[1]) out.push({ name, close: true });
    else if (!RAW.has(name)) out.push({ name, close: false, attrs: attrsOf(attrs) });
    else {
      // Its text runs to its own close tag, markup or not.
      const shut = new RegExp(`</${name}[\\s/>]`, 'ig');
      shut.lastIndex = at;
      const close = shut.exec(s);
      const inner = s.slice(at, close ? close.index : s.length);
      if (name === 'title') out.push({ title: inner });
      else if (name === 'textarea') out.push({ text: inner });
      const after = close ? tagEnd(s, close.index) : -1;
      i = at = after === -1 ? s.length : after;
    }
  }
  words(s.length);
  return out;
}

/** The tokens as a tree of { text } and { name, attrs, children }, closing tags as a browser would. */
function treeOf(toks) {
  const root = { name: '#root', attrs: new Map(), children: [] };
  const stack = [root];
  const skipped = new Map(); // each name's opens past MAX_TREE, so their closes are skipped too
  let title;
  const lastOf = (test) => stack.findLastIndex(test);
  for (const t of toks) {
    if (t.title !== undefined) title ??= t.title;
    else if (t.text !== undefined) stack.at(-1).children.push({ text: t.text });
    else if (t.close) {
      if (skipped.get(t.name)) skipped.set(t.name, skipped.get(t.name) - 1);
      else if (t.name === 'br') stack.at(-1).children.push({ name: 'br', attrs: new Map(), children: [] });
      else {
        const at = lastOf((n) => n.name === t.name);
        if (at > 0) stack.length = at;
      }
    } else {
      // A block opening closes an open <p> with only inline tags above it; an <li> closes the open item of its list.
      if (BLOCKS.has(t.name) || CONTAINERS.has(t.name)) {
        let at = stack.length - 1;
        while (at > 0 && !isBlock(stack[at])) at--;
        if (stack[at].name === 'p') stack.length = at;
      }
      if (t.name === 'li' && lastOf((n) => n.name === 'li') > lastOf(isList)) stack.length = lastOf((n) => n.name === 'li');
      const node = { name: t.name, attrs: t.attrs, children: [] };
      if (!VOID.has(t.name) && stack.length >= MAX_TREE) {
        skipped.set(t.name, (skipped.get(t.name) ?? 0) + 1);
        continue;
      }
      stack.at(-1).children.push(node);
      if (!VOID.has(t.name)) stack.push(node);
    }
  }
  return { root, title };
}

/** A node's text as written, entities decoded, a <br> a line break. */
const textOf = (n) => (n.text !== undefined ? decode(n.text) : n.name === 'br' ? '\n' : n.children.map(textOf).join(''));
const flat = (n) => textOf(n).replace(SPACE, ' ').trim();
const find = (n, test) => (test(n) ? n : n.children?.reduce((hit, c) => hit ?? find(c, test), undefined));

// ── inline ──────────────────────────────────────────────────────────────

const MARKS = { b: 'strong', strong: 'strong', i: 'em', em: 'em', s: 'strikethrough', del: 'strikethrough', strike: 'strikethrough' };
const CODE = new Set(['code', 'kbd', 'samp', 'tt']);

function link(href, children) {
  const url = href === undefined ? null : safeUrl(href);
  if (url === null) return children;
  return [{ type: 'link', href: url, children: children.length ? children : [text(url)] }];
}

// The inline nodes of `nodes`; `state.space` is whether the text so far ends in a space (or a
// break, or nothing), so white space collapses across tags as a browser shows it.
function inlineNodes(nodes, state) {
  const out = [];
  const gap = () => {
    if (!state.space) out.push(text(' '));
    state.space = true;
  };
  for (const n of nodes) {
    if (n.text !== undefined) {
      let v = decode(n.text).replace(SPACE, ' ');
      if (state.space && v.startsWith(' ')) v = v.slice(1);
      if (v) state.space = v.endsWith(' ');
      out.push(text(v));
    } else if (n.name === 'br') {
      out.push(text('\n'));
      state.space = true;
    } else if (Object.hasOwn(MARKS, n.name)) {
      const children = merge(inlineNodes(n.children, state));
      if (children.some((c) => c.type !== 'text' || c.value.trim() !== '')) out.push({ type: MARKS[n.name], children });
      else out.push(...children);
    } else if (CODE.has(n.name)) {
      const value = textOf(n).replace(SPACE, ' ');
      if (value.trim()) {
        out.push({ type: 'code', value });
        state.space = false;
      }
    } else if (n.name === 'a') out.push(...link(n.attrs.get('href'), merge(inlineNodes(n.children, state))));
    else if (n.name === 'img') {
      // An image among words is a link to it, labelled by its alt, as fromMarkdown reads one.
      const src = n.attrs.get('src') ?? '';
      const label = (n.attrs.get('alt') ?? '').replace(SPACE, ' ').trim() || (safeUrl(src) === null ? '' : src);
      out.push(...link(src, label ? [text(label)] : []));
      state.space = false;
    } else if (isBlock(n)) {
      gap();
      out.push(...inlineNodes(n.children, state));
      gap();
    } else out.push(...inlineNodes(n.children, state));
  }
  return out;
}

// Each line break with the spaces before it gone, and the run's trailing space and breaks.
function tidy(nodes, end) {
  for (const n of nodes) {
    if (n.type === 'text') n.value = n.value.replace(/ +\n/g, '\n');
    else if (n.children) tidy(n.children, false);
  }
  while (end && nodes.length) {
    const last = nodes.at(-1);
    if (last.type === 'text') last.value = last.value.replace(/[ \n]+$/, '');
    else if (last.children) tidy(last.children, true);
    if ((last.type === 'text' && last.value === '') || (last.children && !last.children.length)) nodes.pop();
    else break;
  }
  return nodes;
}

/** `nodes` as one run of inline content, white space collapsed and trimmed. */
function inline(nodes) {
  const out = tidy(merge(inlineNodes(nodes, { space: true })), true);
  if (out[0]?.type === 'text') out[0] = text(out[0].value.replace(/^\n+/, ''));
  return out[0]?.type === 'text' && out[0].value === '' ? out.slice(1) : out;
}

// ── blocks ──────────────────────────────────────────────────────────────

function image(n) {
  const src = safeUrl(n.attrs.get('src') ?? '');
  if (src === null) return null;
  const alt = (n.attrs.get('alt') ?? '').replace(SPACE, ' ').trim();
  const size = {};
  for (const key of ['width', 'height']) {
    const v = (n.attrs.get(key) ?? '').trim();
    if (v) size[key] = /^\d{1,9}$/.test(v) ? Number(v) : v;
  }
  return { type: 'image', src, ...(alt ? { alt } : {}), ...size };
}

/** Inline nodes as a paragraph, or an image block when they are one <img> alone. */
function run(nodes) {
  const solid = nodes.filter((n) => !isSpace(n));
  const lone = solid.length === 1 && solid[0].name === 'img' ? image(solid[0]) : null;
  if (lone) return [lone];
  const content = inline(nodes);
  return blank(content) ? [] : [{ type: 'paragraph', content }];
}

/** A list as [block], or [] when no item has words or a nested list; a checkbox in an item makes a bullet list a checklist. */
function list(n) {
  const ordered = n.name === 'ol';
  const items = [];
  for (const c of n.children) {
    if (isSpace(c)) continue;
    // A list straight inside a list nests under the item before it.
    if (isList(c) && items.length) {
      items.at(-1).children.push(...list(c));
      continue;
    }
    const parts = c.name === 'li' ? c.children : [c];
    const box = find({ children: parts.filter((p) => !isList(p)) }, (x) => x.name === 'input' && (x.attrs.get('type') ?? '').toLowerCase() === 'checkbox');
    items.push({
      content: inline(parts.filter((p) => !isList(p))),
      children: parts.filter(isList).flatMap(list),
      checked: box ? box.attrs.has('checked') : undefined,
    });
  }
  const kept = items.filter((it) => it.children.length || !blank(it.content));
  if (!kept.length) return [];
  const withChildren = (item, children) => (children.length ? { ...item, children } : item);
  if (!ordered && kept.some((it) => it.checked !== undefined)) {
    return [{ type: 'list', ordered: false, task: true, items: kept.map((it) => withChildren({ content: it.content, checked: it.checked ?? false }, it.children)) }];
  }
  const block = { type: 'list', ordered, items: kept.map((it) => (it.children.length ? { content: it.content, children: it.children } : it.content)) };
  const start = (n.attrs.get('start') ?? '').trim();
  if (ordered && /^-?\d{1,15}$/.test(start) && Number(start) !== 1) block.start = Number(start);
  return [block];
}

// A <pre>'s text as a code block; its language from a language-x (or lang-x) class on its <code>, else on itself.
function code(n) {
  const langIn = (x) => /(?:^|\s)lang(?:uage)?-(\S+)/.exec(x?.attrs.get('class') ?? '')?.[1];
  const inner = n.children.filter((c) => !isSpace(c));
  const lang = langIn(inner.length === 1 && inner[0].name === 'code' ? inner[0] : undefined) ?? langIn(n);
  const value = textOf(n).replace(/^\n/, '').replace(/\n+$/, '');
  return lang ? { type: 'code', value, lang } : { type: 'code', value };
}

// A <figure> with an <img>: the image, with its <figcaption>'s words as a figure's caption.
function figure(n) {
  const img = find(n, (x) => x.name === 'img');
  const child = img ? image(img) : null;
  // Words beside the picture would be lost in a figure: such a figure reads as its blocks.
  const words = n.children.filter((c) => c.name !== 'figcaption').map(flat).join('');
  if (!child || words !== '') return blocksOf(n.children);
  const label = find(n, (x) => x.name === 'figcaption');
  const caption = label ? flat(label) : '';
  return [caption ? { type: 'figure', caption, child } : child];
}

function block(n) {
  const h = HEADING.exec(n.name);
  if (h) {
    const content = inline(n.children);
    return blank(content) ? [] : [{ type: 'heading', level: Number(h[1]), content }];
  }
  switch (n.name) {
    case 'p': return run(n.children);
    case 'ul': case 'ol': return list(n);
    case 'blockquote': {
      const content = inline(n.children);
      return blank(content) ? [] : [{ type: 'blockquote', content }];
    }
    case 'pre': return [code(n)];
    case 'hr': return [{ type: 'divider' }];
    case 'figure': return figure(n);
    default: return blocksOf(n.children);
  }
}

/** A container's children as blocks: each block tag its own, the inline nodes between as one paragraph. */
function blocksOf(nodes) {
  const out = [];
  let pending = [];
  const flush = () => {
    out.push(...run(pending));
    pending = [];
  };
  for (const n of nodes) {
    if (!isBlock(n)) {
      pending.push(n);
      continue;
    }
    flush();
    out.push(...block(n));
  }
  flush();
  return out;
}

/**
 * An HTML page as { blocks, title }: `title` is its <title>'s words, left out when it has none.
 * A page the reader cannot take apart is kept whole as one code block. Never throws.
 */
export function readHtml(html) {
  const s = str(html).replace(/\r\n?/g, '\n');
  try {
    const { root, title } = treeOf(tokens(s));
    const words = title === undefined ? '' : decode(title).replace(SPACE, ' ').trim();
    return { blocks: blocksOf(root.children), ...(words ? { title: words } : {}) };
  } catch {
    return { blocks: s.trim() ? [{ type: 'code', value: s, lang: 'html' }] : [] };
  }
}

/** An HTML page as PortableDoc blocks that pass validate: readHtml's blocks. */
export const fromHtml = (html) => readHtml(html).blocks;
