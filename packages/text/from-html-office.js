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
// What says a page is Google's: a class of Docs' own, or a <meta> naming Google Docs. Word's own,
// a <meta> naming Microsoft Word, an mso- property or an Mso class, officeOf finds in one pass.
const DOCS = /\bdocs-internal-guid-|\blst-kix_|\bclass\s*=\s*["'][^"']*\bdoc-content\b/i;
const META_SIGNS = /<meta\b|>|\bcontent\s*=\s*["']?(?:Microsoft Word|Google Docs)/gi;
const MSO_CLASS = /\bclass\s*=\s*["']?Mso[A-Z]/i;
const MSO_LIST = /mso-list\s*:\s*l(\d+)\s+level(\d+)/i;
const KIX = /^lst-kix_(.+)-(\d+)$/;
const HEADING = /^(?:mso)?heading-?([1-6])$/i;
const MONO = /monospace|courier|consolas|menlo|monaco|source code|roboto mono/i;
// The properties marks are read from, as decl reads them: font-weight, font-style, text-decoration(-line), font-family.
const PROPS = { weight: 'font-weight', italic: 'font-style', line: 'text-decoration(?:-line)?', family: 'font-family' };

const classes = (el) => (el.attrs.get('class') ?? '').split(WS).filter(Boolean);
const words = (node) => (typeof node === 'string' ? node : node.children.map(words).join(''));
const decl = (style, prop) => {
  let last = null;
  for (const m of style.matchAll(new RegExp(`(?:^|;)\\s*${prop}\\s*:\\s*([^;]*)`, 'gi'))) last = m[1].replace(/!important/i, '').trim().toLowerCase();
  return last;
};
// A style text's last value of each property marks are read from (null where it sets none).
const declsOf = (style) => Object.fromEntries(Object.entries(PROPS).map(([key, prop]) => [key, decl(style, prop)]));
// `over` laid on `under`: what `over` sets wins, as a later declaration does.
const lay = (under, over) => Object.fromEntries(Object.keys(PROPS).map((key) => [key, over[key] ?? under[key]]));
const el = (name, children, attrs = new Map()) => ({ name, attrs, children });

// Whether `s` holds an mso- property (`mso-x:`, as /\bmso-[a-z-]+\s*:/i finds it), in one pass: each
// run of letters and dashes is read once, and a run followed by a colon is looked into for mso-.
function msoProperty(s) {
  const run = (k) => {
    const c = s.charCodeAt(k) | 32;
    return (c >= 97 && c <= 122) || s.charCodeAt(k) === 45;
  };
  for (let i = 0; i < s.length; ) {
    if (!run(i)) {
      i++;
      continue;
    }
    let e = i;
    while (e < s.length && run(e)) e++;
    let k = e;
    while (k < s.length && /\s/.test(s[k])) k++;
    if (s[k] === ':') {
      const r = s.slice(i, e).toLowerCase();
      for (let p = r.indexOf('mso-'); p !== -1 && p + 4 < r.length; p = r.indexOf('mso-', p + 1)) if (!/\w/.test(s[i + p - 1] ?? '')) return true;
    }
    i = e;
  }
  return false;
}

/** Which office program wrote the page, 'word' or 'google-docs', else null. */
export function officeOf(html) {
  let inMeta = false;
  let word = false;
  let docs = DOCS.test(html);
  // A <meta> naming the program: the words in its tag, before any >.
  for (const m of html.matchAll(META_SIGNS)) {
    if (m[0] === '>') inMeta = false;
    else if (m[0][0] === '<') inMeta = true;
    else if (inMeta && /Google Docs$/i.test(m[0])) docs = true;
    else if (inMeta) word = true;
  }
  if (docs) return 'google-docs';
  return word || MSO_CLASS.test(html) || msoProperty(html) ? 'word' : null;
}

// The text of each <style> … </style>, in one pass: an open tag with no > or no close after it ends the search.
function styleTexts(html) {
  const out = [];
  const open = /<style\b/gi;
  const close = /<\/style>/gi;
  for (let m = open.exec(html); m; m = open.exec(html)) {
    const gt = html.indexOf('>', m.index);
    if (gt === -1) break;
    close.lastIndex = gt + 1;
    const c = close.exec(html);
    if (!c) break;
    out.push(html.slice(gt + 1, c.index));
    open.lastIndex = c.index + c[0].length;
  }
  return out;
}

// CSS text with its /* */ comments taken out, in one pass: a comment never closed keeps the rest as it is.
function uncomment(css) {
  let out = '';
  let at = 0;
  for (let k = css.indexOf('/*'); k !== -1; k = css.indexOf('/*', at)) {
    const end = css.indexOf('*/', k + 2);
    if (end === -1) break;
    out += css.slice(at, k);
    at = end + 2;
  }
  return out + css.slice(at);
}

// Each `selectors { body }` rule with no brace in either, as /([^{}]+)\{([^{}]*)\}/g finds them, in one pass.
function rulesOf(css) {
  const out = [];
  const brace = (from) => {
    let k = from;
    while (k < css.length && css[k] !== '{' && css[k] !== '}') k++;
    return k;
  };
  for (let i = 0; i < css.length; ) {
    const q = brace(i);
    if (q >= css.length) break;
    if (css[q] === '{' && q > i) {
      const r = brace(q + 1);
      if (r >= css.length) break;
      if (css[r] === '}') {
        out.push([css.slice(i, q), css.slice(q + 1, r)]);
        i = r + 1;
        continue;
      }
    }
    i = q + 1;
  }
  return out;
}

/** The page's <style> rules on a bare class (`.c4{font-weight:700}`), by class name: each rule's mark properties, read once, later rules over earlier. */
function classRules(html) {
  const rules = new Map();
  for (const css of styleTexts(html)) {
    for (const [selectors, body] of rulesOf(uncomment(css))) {
      let decls = null;
      for (const sel of selectors.split(',')) {
        const name = /^\s*\.([\w-]+)\s*$/.exec(sel)?.[1];
        if (!name) continue;
        decls ??= declsOf(body);
        rules.set(name, rules.has(name) ? lay(rules.get(name), decls) : decls);
      }
    }
  }
  return rules;
}

// An element's mark properties: its classes' rules, each class once, in the order named, then its own style attribute.
function styleOf(node, rules) {
  const decls = { weight: null, italic: null, line: null, family: null };
  const over = (d) => {
    for (const key of Object.keys(decls)) if (d[key] !== null) decls[key] = d[key];
  };
  for (const c of new Set(classes(node))) if (rules.has(c)) over(rules.get(c));
  over(declsOf(node.attrs.get('style') ?? ''));
  return decls;
}

/** The marks a style's properties say, outermost first: strong, em, s, code. */
function marksOf(decls) {
  const out = [];
  const weight = decls.weight;
  if (weight === 'bold' || weight === 'bolder' || Number(weight) >= 600) out.push('strong');
  if (/^(?:italic|oblique)/.test(decls.italic ?? '')) out.push('em');
  if (/line-through/.test(decls.line ?? '')) out.push('s');
  if (MONO.test(decls.family ?? '')) out.push('code');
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
 * `meter` is the import's (import-work.js): each span's classes and style are charged on it (the
 * page, its <style> text read once, readHtml charges), and past the budget a span keeps its words and no marks;
 * `cut` is then where the first such span opens in the page.
 */
export function officeTree(root, html, meter = null) {
  const rules = classRules(html);
  let title;
  let cut;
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
      // Each span is charged its classes and its own style.
      if (meter && !meter.spend((c.attrs.get('class') ?? '').length + (c.attrs.get('style') ?? '').length + 1)) {
        cut ??= c.at;
        return c;
      }
      const marks = marksOf(styleOf(c, rules));
      return marks.reduceRight((inner, mark) => el(mark, [inner]), c);
    });
  };
  walk(root);
  return { title, cut };
}

/** The notice that says which program wrote the page. */
export const officeNotice = (generator) => ({ code: OFFICE_HTML_READ, path: '/blocks', line: 1, generator });
