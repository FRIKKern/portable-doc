// SPDX-License-Identifier: Apache-2.0
// The office pass of readHtml: a page saved by Word (Save as Web Page) or Google Docs (Download as
// HTML, or its copied HTML) keeps its structure in styles and classes, not tags. Once the page shows
// either generator, the tree (from-html.js) is rewritten before it becomes blocks: bold, italic,
// line-through and monospace styles (inline or by a class's rule) as <strong>, <em>, <s> and <code>;
// Title, Subtitle and Heading 1-6 paragraph classes as headings; Google's lst-kix_<id>-<n> lists and
// Word's mso-list paragraphs as nested lists; empty <o:p> filler dropped. Comments and Word's
// conditional comments are already left out by the tokenizer.

/** The code of the notice that the page was read as a Word or Google Docs export. */
export const OFFICE_HTML_READ = 'office_html_read';

// An Outlook mail's mso-table-* styles alone are no Word page: Word's own classes, lists or <o:p> are.
const WORD = /<meta\b[^>]*\bcontent\s*=\s*["']?Microsoft Word|\bclass\s*=\s*["']?Mso[a-z]|\bmso-list\s*:|<o:p\b/i;
const GOOGLE = /\bid\s*=\s*["']?docs-internal-guid|\blst-kix_|<meta\b[^>]*\bcontent\s*=\s*["']?Google Docs|\bclass\s*=\s*"[^"]*\bdoc-content\b/i;
const WS = /[ \t\n\r\f]+/g;
const FILLER = /^[\s ]*$/;
const MONO = /monospace|courier|consolas|menlo|monaco|roboto mono|source code pro/i;
const HEADING_CLASS = /^(?:mso)?(?:(title)|(subtitle)|heading-?([1-6]))$/i;
const GOOGLE_LIST = /^lst-kix_([\w-]+)-(\d{1,2})$/;
const ORDERED_MARKER = /^\(?(?:\d{1,9}|[a-z]|[ivxlcdm]{1,8})[.)]$/i;
// Elements a style's marks wrap: the runs office pages keep their words in.
const RUNS = new Set(['span', 'a', 'font']);
const BOLD_TAGS = new Set(['b', 'strong']);
const ITALIC_TAGS = new Set(['i', 'em']);

const el = (name, children) => ({ name, attrs: new Map(), children });
const classes = (node) => (node.attrs.get('class') ?? '').split(WS).filter(Boolean);
const raw = (node) => (typeof node === 'string' ? node : node.children.map(raw).join(''));

/** A style attribute or rule body as a Map of lower-case property to lower-case value. */
function declarations(text, into = new Map()) {
  for (const part of text.split(';')) {
    const colon = part.indexOf(':');
    if (colon > 0) into.set(part.slice(0, colon).trim().toLowerCase(), part.slice(colon + 1).trim().toLowerCase());
  }
  return into;
}

/** The page's <style> rules for a plain class (`.c3`, `span.c3`) as a Map of class to its rule body. */
function classRules(s) {
  const rules = new Map();
  for (const m of s.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style\s*>/gi)) {
    const css = m[1].replace(/\/\*[\s\S]*?\*\//g, '').replace(/<!--|-->/g, '');
    for (const r of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      for (const sel of r[1].split(',')) {
        const c = /^[a-z]*\.([\w-]+)$/i.exec(sel.trim())?.[1];
        if (c) rules.set(c, `${rules.get(c) ?? ''};${r[2]}`);
      }
    }
  }
  return rules;
}

const weight = (v) => (v === undefined ? undefined : /^(?:bold|bolder)$/.test(v) || Number(v) >= 600);

/** An element's own list item: a Word mso-list paragraph or a Google lst-kix list, as { level, key, el }; else null. */
function listItem(node) {
  if (node.name === 'p') {
    const m = /(?:^|\s)(l\d+)\s+level(\d{1,2})\b/.exec(node.style?.get('mso-list') ?? '');
    if (!m) return null;
    const marker = findMarker(node);
    const name = marker && ORDERED_MARKER.test(marker) ? 'ol' : 'ul';
    return { level: Number(m[2]), key: `${name} ${m[1]}`, el: el(name, [el('li', node.children)]) };
  }
  if (node.name !== 'ul' && node.name !== 'ol') return null;
  for (const c of classes(node)) {
    const m = GOOGLE_LIST.exec(c);
    if (m) return { level: Number(m[2]) + 1, key: `${node.name} ${m[1]}`, el: node };
  }
  return null;
}

// The words of the first Word list marker (a mso-list:Ignore span) under a node.
function findMarker(node) {
  for (const c of node.children) {
    if (typeof c === 'string') continue;
    if (c.name === '#marker') return c.marker;
    const m = findMarker(c);
    if (m !== undefined) return m;
  }
  return undefined;
}

/** A run of list items as lists: a deeper level nests in the last item above it, the same list's items join. */
function nest(items) {
  const roots = [];
  const stack = [];
  for (const it of items) {
    while (stack.length && stack.at(-1).level > it.level) stack.pop();
    const top = stack.at(-1);
    if (top && top.level === it.level && top.key === it.key) {
      top.el.children.push(...it.el.children);
      continue;
    }
    if (top && top.level === it.level) stack.pop();
    const li = stack.at(-1)?.el.children.findLast((c) => typeof c !== 'string' && c.name === 'li');
    if (li) li.children.push(it.el);
    else {
      roots.push(it.el);
      stack.length = 0;
    }
    stack.push(it);
  }
  return roots;
}

// Runs of list items among a node's children as nested lists; white space between items is dropped.
function regroup(node) {
  const out = [];
  let run = [];
  let gap = [];
  const flush = () => {
    if (run.length) out.push(...nest(run));
    out.push(...gap);
    run = [];
    gap = [];
  };
  for (const c of node.children) {
    if (typeof c === 'string') {
      if (run.length && FILLER.test(c)) gap.push(c);
      else {
        flush();
        out.push(c);
      }
      continue;
    }
    const it = listItem(c);
    if (it) {
      gap = [];
      run.push(it);
    } else {
      flush();
      out.push(c);
    }
  }
  flush();
  node.children = out;
}

// A list straight in a list (Google's copied HTML nests so) moves into the item before it.
function adopt(node) {
  const out = [];
  for (const c of node.children) {
    const li = typeof c !== 'string' && (c.name === 'ul' || c.name === 'ol') ? out.findLast((x) => typeof x !== 'string' && x.name === 'li') : null;
    if (li) li.children.push(c);
    else out.push(c);
  }
  node.children = out;
}

function visit(node, ctx) {
  if (node.name === 'o' && FILLER.test(raw(node))) return null;
  const style = new Map();
  for (const c of classes(node)) if (ctx.rules.has(c)) declarations(ctx.rules.get(c), style);
  declarations(node.attrs.get('style') ?? '', style);
  if (style.get('mso-list') === 'ignore') return { name: '#marker', attrs: new Map(), children: [], marker: raw(node).replace(/[\s ]+/g, '') };
  node.style = style;
  if (node.name === 'p') {
    for (const c of classes(node)) {
      const m = HEADING_CLASS.exec(c);
      if (!m) continue;
      node.name = m[1] ? 'h1' : m[2] ? 'h2' : `h${m[3]}`;
      if (m[1] && ctx.title === undefined) ctx.title = raw(node).replace(/[\s ]+/g, ' ').trim() || undefined;
      break;
    }
  }
  const bold = weight(style.get('font-weight'));
  const italic = style.has('font-style') ? /italic|oblique/.test(style.get('font-style')) : undefined;
  // Google's copied HTML wraps the page in <b style="font-weight:normal" id="docs-internal-guid-…">:
  // such a tag marks nothing, and that one holds the page's blocks.
  if ((BOLD_TAGS.has(node.name) && bold === false) || (ITALIC_TAGS.has(node.name) && italic === false)) {
    node.name = /^docs-internal-guid/.test(node.attrs.get('id') ?? '') ? 'div' : 'span';
  }
  node.children = node.children.map((c) => (typeof c === 'string' ? c : visit(c, ctx))).filter((c) => c !== null);
  regroup(node);
  if (node.name === 'ul' || node.name === 'ol') adopt(node);
  if (!RUNS.has(node.name)) return node;
  let out = node;
  if (MONO.test(style.get('font-family') ?? '')) out = el('code', [out]);
  if (/line-through/.test(`${style.get('text-decoration') ?? ''} ${style.get('text-decoration-line') ?? ''}`)) out = el('s', [out]);
  if (italic) out = el('em', [out]);
  if (bold) out = el('strong', [out]);
  return out;
}

/**
 * When the page `s` was saved by Word or Google Docs, rewrites the tree under `root` in place and
 * returns { generator: 'word' | 'google_docs', at, title? }: `at` is where the page first shows its
 * generator and `title` the words of its Title paragraph. Else null and the tree is untouched.
 */
export function officePass(root, s) {
  const found = [['word', WORD.exec(s)], ['google_docs', GOOGLE.exec(s)]].filter(([, m]) => m).sort((a, b) => a[1].index - b[1].index)[0];
  if (!found) return null;
  const ctx = { rules: classRules(s), title: undefined };
  visit(root, ctx);
  return { generator: found[0], at: found[1].index, ...(ctx.title ? { title: ctx.title } : {}) };
}
