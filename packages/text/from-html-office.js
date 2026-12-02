// SPDX-License-Identifier: Apache-2.0
// A Word (Save as Web Page) or Google Docs (Download as HTML) page, made plain HTML in readHtml's
// tree before its blocks are read. Both say structure by style and class, not by tag: bold, italic,
// line-through and a monospace font set by a span's style (or by a class the page's <style> gives
// those rules) become marks; Word's p.MsoListParagraph with mso-list:lN levelM, and Google's
// ul.lst-kix_…-N lists one per level, become nested lists, ordered or bullet by the marker; the
// Title, Subtitle and Heading 1 to 6 classes become an h1 (the doc's title too), an h2 and h1 to h6.
// Word's <o:p> filler and list marker spans are dropped (comments and <![if]> never reach the tree).

export const OFFICE_HTML_READ = 'office_html_read';

const WS = /[ \t\n\r\f]+/g;
const WORD = /<meta\b[^>]*\bcontent\s*=\s*["']?Microsoft Word|\bmso-[a-z-]+\s*:|\bclass\s*=\s*["']?Mso[A-Z]/i;
const DOCS = /\bdocs-internal-guid-|\blst-kix_|\bclass\s*=\s*["'][^"']*\bdoc-content\b|<meta\b[^>]*\bcontent\s*=\s*["']?Google Docs/i;
const RULE = /([^{}]+)\{([^{}]*)\}/g;
const MSO_LIST = /mso-list\s*:\s*l(\d+)\s+level(\d+)/i;
const KIX = /^lst-kix_(.+)-(\d+)$/;
const HEADING = /^(?:mso)?heading-?([1-6])$/i;
const MONO = /monospace|courier|consolas|menlo|monaco|source code|roboto mono/i;

const classes = (el) => (el.attrs.get('class') ?? '').split(WS).filter(Boolean);
const words = (node) => (typeof node === 'string' ? node : node.children.map(words).join(''));
const decl = (style, prop) => {
  let last = null;
  for (const m of style.matchAll(new RegExp(`(?:^|;)\\s*${prop}\\s*:\\s*([^;]*)`, 'gi'))) last = m[1].replace(/!important/i, '').trim().toLowerCase();
  return last;
};
const el = (name, children, attrs = new Map()) => ({ name, attrs, children });

/** Which office program wrote the page, 'word' or 'google-docs', else null. */
export function officeOf(html) {
  return DOCS.test(html) ? 'google-docs' : WORD.test(html) ? 'word' : null;
}

/** The page's <style> rules on a bare class (`.c4{font-weight:700}`), by class name. */
function classRules(html) {
  const rules = new Map();
  for (const m of html.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi)) {
    for (const [, selectors, body] of m[1].replace(/\/\*[\s\S]*?\*\//g, '').matchAll(RULE)) {
      for (const sel of selectors.split(',')) {
        const name = /^\s*\.([\w-]+)\s*$/.exec(sel)?.[1];
        if (name) rules.set(name, `${rules.get(name) ?? ''};${body}`);
      }
    }
  }
  return rules;
}

// An element's style: its classes' rules, then its own style attribute.
const styleOf = (node, rules) => `${classes(node).map((c) => rules.get(c) ?? '').join(';')};${node.attrs.get('style') ?? ''}`;

/** The marks a style says, outermost first: strong, em, s, code. */
function marksOf(style) {
  const out = [];
  const weight = decl(style, 'font-weight');
  if (weight === 'bold' || weight === 'bolder' || Number(weight) >= 600) out.push('strong');
  if (/^(?:italic|oblique)/.test(decl(style, 'font-style') ?? '')) out.push('em');
  if (/line-through/.test(decl(style, 'text-decoration(?:-line)?') ?? '')) out.push('s');
  if (MONO.test(decl(style, 'font-family') ?? '')) out.push('code');
  return out;
}

// A list item, as { level, ordered, list, li } (`list` tells one list from the next), else null.
function wordItem(node) {
  if (node.name !== 'p') return null;
  const m = MSO_LIST.exec(node.attrs.get('style') ?? '');
  if (!m) return null;
  let marker = '';
  const strip = (n) => {
    n.children = n.children.filter((c) => {
      if (typeof c === 'string' || !/mso-list\s*:\s*ignore/i.test(c.attrs.get('style') ?? '')) return true;
      marker ||= words(c).replace(/\s+/g, '');
      return false;
    });
    for (const c of n.children) if (typeof c !== 'string') strip(c);
  };
  strip(node);
  return { level: Number(m[2]), ordered: /^\(?[0-9a-z]{1,6}[.)]$/i.test(marker), list: `l${m[1]}`, li: el('li', node.children) };
}

function docsItems(node) {
  if (node.name !== 'ul' && node.name !== 'ol') return null;
  const kix = classes(node).map((c) => KIX.exec(c)).find(Boolean);
  if (!kix) return null;
  const lis = node.children.filter((c) => typeof c !== 'string' && c.name === 'li');
  return lis.map((li) => ({ level: Number(kix[2]) + 1, ordered: node.name === 'ol', list: kix[1], li }));
}

/** Children with each run of list paragraphs (Word) or flat level lists (Google) as nested lists. */
function nest(children) {
  const out = [];
  let stack = []; // the open lists, { level, el }
  let id = null;
  for (const child of children) {
    if (typeof child === 'string') {
      if (child.replace(WS, '') !== '' || !stack.length) out.push(child);
      continue;
    }
    const item = wordItem(child);
    const items = item ? [item] : docsItems(child);
    if (!items) {
      stack = [];
      out.push(child);
      continue;
    }
    for (const it of items) {
      if (it.list !== id && it.level === 1) stack = [];
      id = it.list;
      while (stack.length && stack.at(-1).level > it.level) stack.pop();
      if (!stack.length || stack.at(-1).level < it.level) {
        const list = { level: it.level, el: el(it.ordered ? 'ol' : 'ul', []) };
        const parent = stack.at(-1)?.el.children.findLast((c) => c.name === 'li');
        (parent ? parent.children : out).push(list.el);
        stack.push(list);
      }
      stack.at(-1).el.children.push(it.li);
    }
  }
  return out;
}

/**
 * The tree rewritten in place as plain HTML, and the office title's words (a Title class), if any.
 * `meter` is the import's (import-work.js): the <style> text and each span's style are charged on it,
 * and past the budget a span keeps its words and no marks.
 */
export function officeTree(root, html, meter = null) {
  const rules = classRules(html);
  let title;
  const walk = (node) => {
    node.children = node.children.filter((c) => typeof c === 'string' || c.name !== 'o');
    for (const c of node.children) if (typeof c !== 'string') walk(c);
    node.children = nest(node.children);
    node.children = node.children.map((c) => {
      if (typeof c === 'string') return c;
      // Google's clipboard wraps a whole copy in <b style="font-weight:normal" id="docs-internal-guid-…">.
      if (/^docs-internal-guid-/.test(c.attrs.get('id') ?? '')) return { ...c, name: 'div' };
      const names = classes(c).map((x) => x.toLowerCase());
      if (c.name === 'p' || /^h[1-6]$/.test(c.name)) {
        if (names.includes('title') || names.includes('msotitle')) {
          title ??= words(c).replace(/\s+/g, ' ').trim() || undefined;
          return { ...c, name: 'h1' };
        }
        if (names.includes('subtitle') || names.includes('msosubtitle')) return { ...c, name: 'h2' };
        const level = names.map((x) => HEADING.exec(x)).find(Boolean);
        return level ? { ...c, name: `h${level[1]}` } : c;
      }
      if (c.name !== 'span' && c.name !== 'font') return c;
      const style = styleOf(c, rules);
      if (meter && !meter.spend(style.length + 1)) return c;
      const marks = marksOf(style);
      return marks.reduceRight((inner, mark) => el(mark, [inner]), c);
    });
  };
  walk(root);
  return { title };
}

/** The notice that says which program wrote the page. */
export const officeNotice = (generator) => ({ code: OFFICE_HTML_READ, path: '/blocks', line: 1, generator });
