// SPDX-License-Identifier: Apache-2.0
// An HTML page (saved from a browser, a CMS or a Google Docs export) as PortableDoc blocks, with no
// DOM: a small tokenizer gives tags and text, a tree closes tags as a browser does in the common
// cases (a <p> before the next block, an <li> before the next item), and the tree becomes blocks.
// Script, style, template and title text and comments are left out; any tag not read here keeps
// its words. Linear in the page; nesting past LIMIT elements keeps its words, with one notice.
// A <table> is read by the Markdown import's own reader (table-import.js), a <details> as its
// expandable and a rendered alert box (GitHub, Docusaurus, MkDocs) as its callout. Only the
// page's article is read unless `wholePage` (from-html-content.js).

import { toneOf } from './admonition-import.js';
import { keepContent, leftOutNotice } from './from-html-content.js';
import { officeNotice, officeOf, officeTree } from './from-html-office.js';
import { NESTING_KEPT_AS_TEXT } from './from-markdown.js';
import { merge, parser, text } from './from-markdown-inline.js';
import { levelHeadings, numberAnchors } from './import-tidy.js';
import { budgetNotice, meterFor } from './import-work.js';
import { htmlMedia, IFRAME_NOT_EMBEDDED } from './media-import.js';
import { HTML_TABLE_KEPT_AS_TEXT, HTML_TABLE_SPANS_SPREAD, htmlTable } from './table-import.js';
import { linkTitle, safeUrl, str } from './util.js';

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
const TERMS = new Set(['dt', 'dd']);
const DL = new Set(['dl']);
// Tags that open a block of their own: each closes an open <p>, and its words never glue to the next.
const BLOCK = new Set([
  'address', 'article', 'aside', 'blockquote', 'body', 'caption', 'center', 'dd', 'details', 'dialog', 'div', 'dl', 'dt',
  'fieldset', 'figcaption', 'figure', 'footer', 'form', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'head', 'header', 'hgroup',
  'hr', 'html', 'li', 'main', 'menu', 'nav', 'ol', 'p', 'pre', 'search', 'section', 'summary', 'table', 'tbody', 'td',
  'tfoot', 'th', 'thead', 'tr', 'ul',
]);
// Each element's parent, so a <pre> can read a language its wrappers name (codeLang).
const UP = new WeakMap();
const MARKS = { b: 'strong', strong: 'strong', i: 'em', em: 'em', s: 'strikethrough', del: 'strikethrough', strike: 'strikethrough' };

const decode = (s) => s.replace(ENTITY, (ref) => parser.utils.unescapeAll(ref));
const blank = (s) => s.replace(WS, '') === '';
/** s with its trailing HTML white space cut, read back from the end: /[ \t\n\r\f]+$/ tries every start in a long run (a square). */
const trimEndWs = (s) => {
  let end = s.length;
  for (let c = s.charCodeAt(end - 1); c === 32 || c === 9 || c === 10 || c === 13 || c === 12; c = s.charCodeAt(end - 1)) end -= 1;
  return s.slice(0, end);
};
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
      out.push({ kind: 'close', name, at: lt, end: i });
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
    out.push({ kind: 'open', name, attrs, at: lt, end: i });
  }
  return { list: out, title };
}

/**
 * The page's tags and text as this import reads them, in order: { kind: 'open', name, attrs, at, end },
 * { kind: 'close', name, at, end } and { kind: 'text', value }; `at` and `end` bound the tag in `html`.
 * Script, style, template and title content and comments are left out (scripts/docs-site-html.test.mjs).
 */
export const htmlTokens = (html) => tokens(html).list;

/**
 * The tokens as a tree of { name, attrs, children, at, end? }, a child a string of text or an
 * element; `at` is where its tag opens in the page and `end` where its own close tag ends.
 */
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
        if (k > 0) {
          stack[k].end = tok.end;
          stack.length = k;
        }
      }
      continue;
    }
    if (BLOCK.has(tok.name)) popTo('p', BLOCK);
    if (tok.name === 'li') popTo('li', LISTS);
    // A <dt> or <dd> closes the open one of its own <dl>, as a browser does.
    if (TERMS.has(tok.name)) for (const t of TERMS) popTo(t, DL);
    const el = { name: tok.name, attrs: tok.attrs, children: [], at: tok.at };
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
    UP.set(el, stack.at(-1));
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
    const title = linkTitle(node.attrs.get('title'));
    state.link = true;
    const children = inline(node.children, state);
    state.link = false;
    return [{ type: 'link', href, ...(title ? { title } : {}), children: children.length ? children : [text(href)] }];
  }
  if (!BLOCK.has(name)) return inline(node.children, state);
  // A block among words (a <p> in a <blockquote>, a list in a link) is apart from its neighbours.
  return [...put(' ', state), ...inline(node.children, state), ...put(' ', state)];
}

/** Nodes as one run of inline content, trimmed, with no space before a line break. */
function content(nodes) {
  const out = inline(nodes, { space: true, link: false }).map((n) => (n.type === 'text' ? text(n.value.replace(/ \n/g, '\n')) : n));
  const last = out.at(-1);
  if (last?.type === 'text') out[out.length - 1] = text(trimEndWs(last.value));
  return merge(out);
}

// ── blocks ──────────────────────────────────────────────────────────────

// Inline content with no words and no link (white space, <br>s, &nbsp;, an empty mark): what lint
// calls an empty paragraph.
const hollow = (nodes) => nodes.every((n) => (n.type === 'text' ? n.value.trim() === '' : n.type !== 'link' && Array.isArray(n.children) && hollow(n.children)));

// A closed <video> or <iframe> as the Markdown import reads it raw (media-import.js), from its
// source: [video], [embed] or a captioned figure of one. An iframe that is no YouTube or Vimeo
// player is left out, [] and one IFRAME_NOT_EMBEDDED notice naming its host; nothing is fetched.
// Anything else (a refused address, an unclosed tag) gives null and reads as before.
function media(node, ctx) {
  if (typeof node === 'string' || (node.name !== 'video' && node.name !== 'iframe') || node.end === undefined) return null;
  const read = htmlMedia(ctx.s.slice(node.at, node.end));
  if (read?.block) return [read.block];
  if (!read?.host) return null;
  const line = ctx.lineAt(node.at);
  ctx.extra.push({ code: IFRAME_NOT_EMBEDDED, path: '/blocks', line, lines: ctx.lineAt(node.end - 1) - line + 1, host: read.host });
  return [];
}

// Words and inline tags between blocks as a paragraph; a run of pictures alone as image blocks.
// One with no words (<p>&nbsp;</p>, <p><b><br></b></p>) is left out, its offset kept in ctx.emptied.
// A <video> or player <iframe> among them is a block of its own between the words before and after.
function paragraph(nodes, ctx, at) {
  const out = [];
  let from = 0;
  for (let k = 0; k < nodes.length; k++) {
    const read = media(nodes[k], ctx);
    if (!read) continue;
    if (k > from) add(out, prose(nodes.slice(from, k), ctx, from ? undefined : at));
    add(out, read);
    from = k + 1;
  }
  return from ? add(out, from < nodes.length ? prose(nodes.slice(from), ctx) : []) : prose(nodes, ctx, at);
}

// Words and inline tags with no media among them, as paragraph reads them.
function prose(nodes, ctx, at) {
  const solid = nodes.filter((n) => typeof n !== 'string' || !blank(n));
  if (solid.length && solid.every((n) => typeof n !== 'string' && n.name === 'img')) {
    const images = solid.flatMap(image);
    if (images.length === solid.length) return images;
  }
  const inner = content(nodes);
  if (!inner.length) return [];
  if (!hollow(inner)) return [{ type: 'paragraph', content: inner }];
  ctx.emptied.push(at ?? nodes.find((n) => typeof n !== 'string')?.at ?? 0);
  return [];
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

function list(node, ctx) {
  const items = [];
  for (const child of node.children) {
    if (typeof child === 'string' && blank(child)) continue;
    // Words or a tag straight in the list read as an item of their own.
    const li = typeof child !== 'string' && child.name === 'li' ? child : { name: 'li', attrs: new Map(), children: [child] };
    const box = taskBox(li.children);
    const blocks = flow(li.children, ctx);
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
  const lang = langOf(el) ?? langOf(pre) ?? codeLang(el, pre);
  const value = raw(el ?? pre).replace(/^\r?\n/, '').replace(/\r?\n$/, '');
  if (blank(value)) return [];
  return [lang ? { type: 'code', value, lang } : { type: 'code', value }];
}

// A language a highlighter put on the pre's wrappers, its own class words first: data-lang="go" on
// the code, pre or a wrapper (Hugo), and on the two wrappers above the pre highlight-source-js or
// highlight-text-js (GitHub), highlight-python (Sphinx) or language-ruby with highlighter-rouge
// (Jekyll). Lowercased; a word of anything but letters, digits, + and - is refused.
const LANG_WORD = /^[a-z0-9+-]{1,40}$/;
const HIGHLIGHT = /^highlight-(?:(?:source|text)-)?(.+)$/;
function codeLang(el, pre) {
  const ok = (w) => (w && LANG_WORD.test(w.toLowerCase()) ? w.toLowerCase() : undefined);
  const up = [UP.get(pre), UP.get(UP.get(pre))].filter((e) => e && e.name !== '#root');
  for (const e of [el, pre, ...up]) {
    const said = ok(e?.attrs.get('data-lang')?.trim());
    if (said) return said;
    if (!up.includes(e)) continue;
    const names = classes(e).map((c) => c.toLowerCase());
    for (const c of names) {
      const word = c === 'highlight-highlight' ? undefined : HIGHLIGHT.exec(c)?.[1];
      const rouge = names.includes('highlighter-rouge') ? /^language-(.+)$/.exec(c)?.[1] : undefined;
      if (ok(word ?? rouge)) return ok(word ?? rouge);
    }
  }
  return undefined;
}

// A <figure> of one picture and its <figcaption> as a figure block; any other figure reads as its parts.
function figure(node, ctx) {
  const solid = node.children.filter((c) => typeof c !== 'string' || !blank(c));
  if (solid.length === 2 && solid[0].name === 'blockquote' && solid[1].name === 'figcaption') {
    const said = quote(solid[0], solid[1]);
    if (said.length) return said;
  }
  const imgs = findAll(node, 'img');
  const caption = findAll(node, 'figcaption')[0];
  const rest = { name: '#rest', children: node.children.filter((c) => c !== caption) };
  const child = imgs.length === 1 && !words(rest) ? image(imgs[0])[0] : undefined;
  if (!child) return flow(node.children, ctx);
  const said = caption ? words(caption) : '';
  return [{ type: 'figure', child, ...(said ? { caption: said } : {}) }];
}

// A <blockquote> with its source: its cite="" address (safeUrl) as cite, and the words of a last
// <footer> or <figcaption> in it, or of the <figure>'s caption, as attribution, the leading dash gone.
function quote(node, caption) {
  const solid = node.children.filter((c) => typeof c !== 'string' || !blank(c));
  const last = solid.at(-1);
  const foot = caption ?? (typeof last === 'object' && (last.name === 'footer' || last.name === 'figcaption') ? last : null);
  const inner = content(node.children.filter((c) => c !== foot));
  const cite = safeUrl(node.attrs.get('cite'));
  const attribution = foot ? words(foot).replace(/^[\s\-\u2010-\u2015]+/, '') : '';
  if (!inner.length) return [];
  return [{ type: 'blockquote', content: inner, ...(cite === null ? {} : { cite }), ...(attribution ? { attribution } : {}) }];
}

// A <table> as the Markdown import reads a raw one (table-import.js), from its source: head row,
// cell marks and links, align and spans. One it cannot read keeps its words, as before. Either
// way a notice names the first block it gave (named once the doc is built, readHtml). Its value
// level is taken as the deepest a block can sit: an element adds at most 4 (a callout, its slots,
// its body, a block), and elements nest at most LIMIT deep, so its marks stay within validate's.
function table(node, ctx) {
  const read = node.end === undefined ? null : htmlTable(ctx.s.slice(node.at, node.end), 4 * (LIMIT + 1), {});
  const blocks = read && !read.why ? [read.table] : flow(node.children, ctx);
  if (blocks.length && (read?.why || read?.spread)) {
    const line = ctx.lineAt(node.at);
    const lines = ctx.lineAt(node.end - 1) - line + 1;
    const code = read.why ? HTML_TABLE_KEPT_AS_TEXT : HTML_TABLE_SPANS_SPREAD;
    ctx.named.push({ block: blocks[0], notice: { code, path: '/blocks', line, lines, ...(read.why ? { why: read.why } : {}) } });
  }
  return blocks;
}

// A <details> with a <summary> as an expandable, as a README's (details-import.js): the summary's
// words, `open`, and the rest read as blocks. One with no <summary> reads as its parts.
function details(node, ctx) {
  const summary = node.children.find((c) => typeof c !== 'string' && c.name === 'summary');
  if (!summary) return flow(node.children, ctx);
  const blocks = flow(node.children.filter((c) => c !== summary), ctx);
  return [{ type: 'expandable', summary: words(summary), ...(node.attrs.has('open') ? { open: true } : {}), blocks }];
}

// A <dl> as the Markdown import reads a definition list (pandoc-import.js): one list, each item the
// term in bold (several <dt> before one <dd> joined with " / "), then the definition's blocks; a
// second <dd> adds to the same item. A <div> grouping a term and its definitions is read through.
// A <dd> with no term before it keeps its blocks in place, with one notice for the doc.
function definitions(node, ctx) {
  const out = [];
  let items = [];
  let terms = [];
  let item = null;
  const bold = () => ({ content: [{ type: 'strong', children: terms }], children: [] });
  const close = () => {
    if (terms.length) items.push(bold());
    terms = [];
    if (items.length) out.push({ type: 'list', ordered: false, items: items.map((it) => (it.children.length ? it : it.content)) });
    items = [];
    item = null;
  };
  const read = (children) => {
    for (const child of children) {
      if (typeof child === 'string' && blank(child)) continue;
      if (typeof child !== 'string' && child.name === 'div') {
        read(child.children);
        continue;
      }
      if (typeof child !== 'string' && child.name === 'dt') {
        const term = content(child.children);
        if (term.length) terms = terms.length ? merge([...terms, text(' / '), ...term]) : term;
        continue;
      }
      // A <dd>, or words or a tag straight in the list: the definition of the terms before it.
      const blocks = flow(child.name === 'dd' ? child.children : [child], ctx);
      if (terms.length) {
        item = bold();
        items.push(item);
        terms = [];
      }
      if (item) add(item.children, blocks);
      else if (blocks.length) {
        close();
        add(out, blocks);
        if (!ctx.loneDefinition) {
          const line = ctx.lineAt(child.at ?? node.at);
          ctx.loneDefinition = { code: 'markup_kept_as_text', importer: 'html', path: '/blocks', line, lines: 1, kind: 'dd', fix: 'a <dd> with no <dt> before it keeps its blocks; give it a term to read it as a definition' };
          ctx.named.push({ block: blocks[0], notice: ctx.loneDefinition });
        }
      }
    }
  };
  read(node.children);
  close();
  return out;
}

// The tags a rendered alert box comes in, and the class of its title (GitHub's p.markdown-alert-title,
// MkDocs' p.admonition-title, Docusaurus' div.admonition-heading or div.admonitionHeading_xyz).
const ALERT_HOSTS = new Set(['aside', 'blockquote', 'div', 'section']);
const ALERT_TITLE = /^(?:markdown-alert-title|admonition-title|admonition-?heading)/i;
const ALERT_CLASS = /^(?:markdown-alert|theme-admonition|admonition)-([a-z]+)$/i;
const ALERT_PARTS = new Set(['content', 'heading', 'icon', 'title']);
const classes = (node) => (node.attrs.get('class') ?? '').split(WS).filter(Boolean);

/**
 * A rendered alert box's type word, else null: GitHub's markdown-alert-<type>, Docusaurus'
 * theme-admonition-<type> or admonition-<type>, MkDocs Material's `admonition <type>`, or the
 * role of a role="note" or role="alert" element.
 */
function alertType(node) {
  const names = classes(node);
  for (const c of names) {
    const m = ALERT_CLASS.exec(c);
    if (m && !ALERT_PARTS.has(m[1].toLowerCase())) return m[1];
  }
  if (names.includes('admonition')) return names.find((c) => c !== 'admonition') ?? 'note';
  const role = (node.attrs.get('role') ?? '').trim().toLowerCase();
  return role === 'note' || role === 'alert' ? role : null;
}

// An alert box as a callout, as the Markdown import reads `> [!type]` and admonitions: its tone
// from the type word (toneOf), its title element's words its title unless they only name the type
// (as `> [!NOTE]` has none), its first paragraph its content and the rest its body.
function callout(node, type, ctx) {
  const head = node.children.find((c) => typeof c !== 'string' && !blank(raw(c)));
  const titled = typeof head === 'object' && classes(head).some((c) => ALERT_TITLE.test(c)) ? head : null;
  const said = titled ? words(titled) : '';
  const title = said.toLowerCase() === type.toLowerCase() ? '' : said;
  const body = flow(node.children.filter((c) => c !== titled), ctx);
  const content = body[0]?.type === 'paragraph' ? body.shift().content : [];
  const block = { type: 'callout', tone: toneOf(type), ...(title && { title }), content };
  return [body.length ? { ...block, slots: { body } } : block];
}

// A custom element (GitHub's <markdown-accessiblity-table>) that holds a block reads as a <div>.
const wrapper = (node) => node.name.includes('-') && node.children.some((c) => typeof c !== 'string' && BLOCK.has(c.name));

// Past the budget: `nodes` as one paragraph of their words, and the one notice, at the first cut,
// through the page's last line. A cut that keeps no words is the doc's.
function spent(nodes, ctx, out) {
  const said = nodes.map((n) => (typeof n === 'string' ? n : raw(n))).join(' ').replace(WS, ' ').trim();
  const block = said ? { type: 'paragraph', content: [text(said)] } : null;
  if (!ctx.cut) {
    const line = ctx.lineAt(nodes.find((n) => typeof n !== 'string')?.at ?? ctx.s.length);
    ctx.cut = budgetNotice(ctx.meter, '/blocks', line, ctx.lineAt(ctx.s.length) - line + 1);
    if (block) ctx.named.push({ block, notice: ctx.cut });
    else ctx.extra.push(ctx.cut);
  }
  if (block) out.push(block);
}

function anchorId(node) {
  if (node?.name !== 'a') return '';
  return node.attrs.get('id')?.trim() || node.attrs.get('name')?.trim() || '';
}

// A heading's own id wins. Older pages put the target in a child <a> or in an empty
// <a> immediately before the heading, separated at most by HTML white space.
function headingId(node, run) {
  const id = node.attrs.get('id')?.trim();
  if (id) return id;
  for (const child of node.children) {
    const inside = anchorId(child);
    if (inside) return inside;
  }
  const before = run.findLast((n) => typeof n !== 'string' || !blank(n));
  const nearby = anchorId(before);
  if (nearby && !before.attrs.has('href') && before.children.every((n) => typeof n === 'string' && blank(n))) return nearby;
  return '';
}

function flow(nodes, ctx) {
  const out = [];
  let run = [];
  const flush = () => {
    if (run.length) add(out, paragraph(run, ctx));
    run = [];
  };
  for (let k = 0; k < nodes.length; k++) {
    const node = nodes[k];
    // Each node is charged one, and its text its length; past the budget the rest is plain text.
    if (!ctx.meter.spend(typeof node === 'string' ? node.length + 1 : 1)) {
      flush();
      spent(nodes.slice(k), ctx, out);
      return out;
    }
    if (typeof node === 'string' || (!BLOCK.has(node.name) && !wrapper(node))) {
      run.push(node);
      continue;
    }
    const { name } = node;
    const level = HEADING.exec(name);
    const id = level ? headingId(node, run) : '';
    flush();
    const type = ALERT_HOSTS.has(name) ? alertType(node) : null;
    if (type) add(out, callout(node, type, ctx));
    else if (level) {
      const inner = content(node.children);
      if (inner.length) {
        const heading = { type: 'heading', level: Number(level[1]), content: inner, ...(id ? { id } : {}) };
        ctx.at.set(heading, node.at);
        out.push(heading);
      }
    } else if (name === 'p') add(out, paragraph(node.children, ctx, node.at));
    else if (LISTS.has(name)) add(out, list(node, ctx));
    else if (name === 'blockquote') add(out, quote(node));
    else if (name === 'pre') add(out, code(node));
    else if (name === 'hr') out.push({ type: 'divider' });
    else if (name === 'figure') add(out, figure(node, ctx));
    else if (name === 'table') add(out, table(node, ctx));
    else if (name === 'details') add(out, details(node, ctx));
    else if (name === 'dl') add(out, definitions(node, ctx));
    else add(out, flow(node.children, ctx));
  }
  flush();
  return out;
}

// The line (from 1) of an offset in the page: the page's newlines found once, then a binary search.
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

/** readHtml's notice that it left out paragraphs with no words: `count` of them, `line` the first's. */
export const EMPTY_PARAGRAPHS_DROPPED = 'empty_paragraphs_dropped';
/** readHtml's notice that it moved headings up so levels start at 1 or 2 and never jump. */
export const HEADING_LEVELS_MOVED = 'heading_levels_moved';
/** readHtml's notice that it gave repeated headings ids of their own, numbered as `ids --dedupe` numbers them. */
export const HEADING_ANCHORS_NUMBERED = 'heading_anchors_numbered';

// What readHtml tidied so lint finds no problem the import made, one notice each: the empty
// paragraphs it left out, then the headings it moved up and the repeats it numbered (import-tidy.js).
function tidied(blocks, ctx) {
  const out = [];
  if (ctx.emptied.length) out.push({ code: EMPTY_PARAGRAPHS_DROPPED, path: '/blocks', line: ctx.lineAt(ctx.emptied.reduce((x, y) => (y < x ? y : x))), count: ctx.emptied.length });
  const each = (code, list, fix) => {
    if (list.length) out.push({ code, path: list[0].path, line: ctx.lineAt(ctx.at.get(list[0].block) ?? 0), count: list.length, fix });
  };
  each(HEADING_LEVELS_MOVED, levelHeadings(blocks), 'check the outline reads as the page meant; set a heading\'s level to change it');
  each(HEADING_ANCHORS_NUMBERED, numberAnchors(blocks, ctx.meter), 'use the numbered id to link to a heading whose anchor changed');
  return out;
}

// Each notice's path: where its block, or the content a list item or callout took from it, sits.
function withPaths(blocks, named) {
  const wanted = new Set(named.flatMap((n) => [n.block, n.block.content]).filter(Boolean));
  const found = new Map();
  const walk = (v, at) => {
    if (wanted.has(v) && !found.has(v)) found.set(v, at);
    if (v && typeof v === 'object') for (const [k, c] of Object.entries(v)) walk(c, `${at}/${k}`);
  };
  walk(blocks, '/blocks');
  return named.map(({ block, notice }) => ({ ...notice, path: found.get(block) ?? found.get(block.content) ?? notice.path }));
}

/**
 * An HTML page as { blocks, notices, title? }: headings, paragraphs, lists (a leading checkbox makes
 * a checklist), quotes, code, dividers, images, figures, tables, <details> as expandables and alert
 * boxes as callouts, a <video> or YouTube or Vimeo <iframe> as a video or embed block (media-import.js),
 * with bold, italic, strikethrough, code and links inline. Headings keep their HTML ids or associated
 * legacy anchors. Only the page's article is read (from-html-content.js), and one PAGE_PARTS_LEFT_OUT
 * notice counts what was left out. `{ wholePage: true }` reads all of it. `title` is the page's <title>, or the article's
 * first h1 when the <title> holds it and more ("Post | Site"). A NESTING_KEPT_AS_TEXT notice says
 * nesting past the limit kept its words only; a table kept as its words or with its spans spread
 * adds the Markdown import's notice, and an <iframe> of another host is left out with one
 * { code: IFRAME_NOT_EMBEDDED, path, line, lines, host } notice. A page Word or Google Docs wrote is read by its styles and
 * classes too (from-html-office.js), with one OFFICE_HTML_READ notice naming the generator. So lint
 * finds no problem the page's markup made, a paragraph with no words is left out (one
 * EMPTY_PARAGRAPHS_DROPPED notice), headings move up to start at h1 or h2 with no jump (one
 * HEADING_LEVELS_MOVED) and a repeated heading gets a numbered id (one HEADING_ANCHORS_NUMBERED),
 * each notice with its `count`. `options.limits` are readMarkdown's (merged over IMPORT_WORK): the
 * import's work is counted on one meter (import-work.js), and from the element where it passes the
 * budget the rest of the page is one paragraph of its words, with one { code: 'import_work_spent',
 * rule: 'budget', path, line, lines } notice. Never throws.
 */
export function readHtml(html, options) {
  const s = str(html);
  const notices = [];
  // One meter for the import (import-work.js): the page is charged its length, the office pass its
  // styles, each node read and each anchor tried.
  // The options are read once, where a throw is caught: a getter that throws counts as left out.
  let limits;
  let wholePage = false;
  try {
    limits = options?.limits;
    wholePage = options?.wholePage === true;
  } catch {
    // read with the defaults
  }
  const meter = meterFor(limits);
  meter.spend(s.length);
  const { list: toks, title: pageTitle } = tokens(s);
  const ctx = { s, lineAt: lineCounter(s), named: [], emptied: [], at: new Map(), meter, cut: null, extra: [] };
  const root = tree(toks, notices, s);
  const generator = officeOf(s);
  let office = {};
  if (generator) {
    // The office pass never throws the import: should it, the page reads as plain HTML.
    try {
      office = officeTree(root, s, meter);
    } catch {
      office = {};
    }
    notices.push(officeNotice(generator));
  }
  let nodes = root.children;
  let title = pageTitle;
  if (!wholePage) {
    const kept = keepContent(root);
    nodes = kept.lead ? [kept.lead, ...kept.content.children] : kept.content.children;
    const h1 = kept.lead ?? findAll(kept.content, 'h1')[0];
    const said = h1 ? words(h1) : '';
    if (title && said && title !== said && title.includes(said)) title = said;
    add(notices, leftOutNotice(kept, ctx.lineAt));
  }
  if (office.title) title = office.title;
  const blocks = flow(nodes, ctx);
  add(notices, tidied(blocks, ctx));
  if (ctx.named.length) add(notices, withPaths(blocks, ctx.named));
  add(notices, ctx.extra);
  // The office pass ran out first: its spans from there kept their words and lost their marks.
  if (office.cut !== undefined && !ctx.cut) notices.push(budgetNotice(meter, '/blocks', ctx.lineAt(office.cut), ctx.lineAt(s.length) - ctx.lineAt(office.cut) + 1));
  notices.sort((a, b) => a.line - b.line);
  return { blocks, notices, ...(title ? { title } : {}) };
}

/** An HTML page as PortableDoc blocks that pass validate (readHtml's blocks). Never throws. */
export const fromHtml = (html, options) => readHtml(html, options).blocks;
