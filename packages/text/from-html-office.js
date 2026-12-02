// SPDX-License-Identifier: Apache-2.0
// Word's Save as Web Page and Google Docs' HTML export keep structure in styles and classes, not
// tags. Before readHtml reads the tree (from-html.js), this pass rewrites it into the tags it reads:
// a span's bold, italic, line-through or monospace style as <b>, <i>, <s> or <code>; a Title,
// Subtitle or Heading class on a <p> as <h1>, <h2> or <hN>; Word's mso-list paragraphs and Google's
// lst-kix_ lists, flat siblings with a level each, as nested <ul> and <ol>. Empty <o:p> goes;
// comments, conditional ones too, never reach the tree (from-html.js). Other pages stay as they are.

export const OFFICE_HTML_READ = 'office_html_read';

const SPACE = /^\s*$/; // \s holds the no-break space Word fills empty runs with
const MSO_LIST = /mso-list\s*:\s*l\d+\s+level(\d+)/i;
const KIX = /^lst-kix_\w+-(\d+)$/;
const NUMBER = /^\(?(\d{1,9}|[a-z]{1,5}|[A-Z]{1,5})[.)]$/;
const HEAD_CLASS = /^(?:mso)?(?:(title)|(subtitle)|heading-?([1-6]))$/i;

const isEl = (n) => typeof n !== 'string';
const raw = (n) => (isEl(n) ? n.children.map(raw).join('') : n);
const classes = (n) => (n.attrs.get('class') ?? '').split(/\s+/).filter(Boolean);
const el = (name, children, attrs = new Map()) => ({ name, attrs, children });

/** Each one-class rule in the page's <style> blocks (Google's `.c3{font-weight:700}`), as class → declarations. */
function classRules(s) {
  const lower = s.toLowerCase();
  const rules = new Map();
  for (let at = lower.indexOf('<style'); at !== -1; at = lower.indexOf('<style', at)) {
    const open = lower.indexOf('>', at);
    const close = open === -1 ? -1 : lower.indexOf('</style', open);
    if (close === -1) break;
    for (const m of s.slice(open + 1, close).matchAll(/(?<=^|[;}])\s*\.([A-Za-z_][\w-]*)\s*\{([^}]*)\}/g)) rules.set(m[1], `${rules.get(m[1]) ?? ''};${m[2]}`);
    at = close;
  }
  return rules;
}

// A property's last value in a style, lower case; '' if none.
const prop = (style, name) => [...style.matchAll(new RegExp(`(?:^|;)\\s*${name}\\s*:\\s*([^;]*)`, 'gi'))].at(-1)?.[1].trim().toLowerCase() ?? '';
const weight = (v) => (v === 'bold' || v === 'bolder' ? 700 : v === 'normal' || v === 'lighter' ? 400 : Number.parseInt(v, 10) || 0);

/** 'word', 'google_docs' or null: the page's generator meta, Word's mso- styles and Mso classes, Google's ids and classes. */
function generatorOf(root, s) {
  let word = /urn:schemas-microsoft-com:office/i.test(s.slice(0, 2048));
  let google = false;
  const walk = (n) => {
    if (n.name === 'meta' && (n.attrs.get('name') ?? '').toLowerCase() === 'generator') {
      const said = n.attrs.get('content') ?? '';
      word ||= /microsoft word/i.test(said);
      google ||= /google/i.test(said);
    }
    google ||= (n.attrs.get('id') ?? '').startsWith('docs-internal-guid') || classes(n).some((c) => KIX.test(c) || c === 'doc-content');
    word ||= /mso-/i.test(n.attrs.get('style') ?? '') || classes(n).some((c) => c.startsWith('Mso'));
    for (const c of n.children) if (isEl(c)) walk(c);
  };
  walk(root);
  return google ? 'google_docs' : word ? 'word' : null;
}

// A list's marker and the item it opens: Word's span styled mso-list:Ignore ("1.", "a)", "·"), taken out.
function takeMarker(node) {
  for (const [i, c] of node.children.entries()) {
    if (!isEl(c)) continue;
    if (/mso-list\s*:\s*ignore/i.test(c.attrs.get('style') ?? '')) {
      node.children.splice(i, 1);
      return raw(c).trim();
    }
    const inner = takeMarker(c);
    if (inner !== null) return inner;
  }
  return null;
}

/**
 * A run of list entries, { level, ordered, start, li }, as nested <ul>/<ol>: a deeper one goes in
 * the last item above it, one list deeper however far its level jumps, so no level nests past validate.
 */
function nest(entries) {
  const out = [];
  const stack = [];
  for (const { level, ordered, start, li } of entries) {
    while (stack.length && stack.at(-1).level > level) stack.pop();
    if (!stack.length || stack.at(-1).level < level) {
      const list = el(ordered ? 'ol' : 'ul', [], new Map(start > 1 ? [['start', String(start)]] : []));
      if (stack.length) stack.at(-1).list.children.at(-1).children.push(list);
      else out.push(list);
      stack.push({ level, list });
    }
    stack.at(-1).list.children.push(li);
  }
  return out;
}

// The list entries a child gives: a Word list paragraph one, a Google lst-kix_ list one per item; else null.
function entriesOf(c) {
  if (!isEl(c)) return null;
  const mso = c.name === 'p' ? MSO_LIST.exec(c.attrs.get('style') ?? '') : null;
  if (mso) {
    const marker = takeMarker(c) ?? '';
    const n = NUMBER.exec(marker);
    const start = n && /^\d+$/.test(n[1]) ? Number(n[1]) : 1;
    return [{ level: Number(mso[1]), ordered: Boolean(n), start, li: el('li', c.children) }];
  }
  const kix = c.name === 'ul' || c.name === 'ol' ? classes(c).map((x) => KIX.exec(x)).find(Boolean) : null;
  if (!kix) return null;
  const level = Number(kix[1]) + 1;
  const start = Number(c.attrs.get('start')) || 1;
  return c.children.filter(isEl).map((li) => ({ level, ordered: c.name === 'ol', start, li }));
}

// A node's children with each run of list entries (blank text between them dropped) nested.
function lists(children) {
  const out = [];
  let run = [];
  const flush = () => {
    if (run.length) out.push(...nest(run));
    run = [];
  };
  for (const c of children) {
    const got = entriesOf(c);
    if (got) run.push(...got);
    else if (!(run.length && !isEl(c) && SPACE.test(c))) {
      flush();
      out.push(c);
    }
  }
  flush();
  return out;
}

// A span's style as the marks it means, outermost first, round its children; code innermost.
function marked(n, style, heading) {
  const tags = [];
  if (!heading && weight(prop(style, 'font-weight')) >= 600) tags.push('b');
  if (/^(italic|oblique)/.test(prop(style, 'font-style'))) tags.push('i');
  if (/line-through/.test(prop(style, 'text-decoration') + prop(style, 'text-decoration-line'))) tags.push('s');
  if (/monospace|courier|consolas|menlo|monaco|\bmono\b|source code/.test(prop(style, 'font-family'))) tags.push('code');
  n.children = tags.reduceRight((inner, tag) => [el(tag, inner)], n.children);
}

/**
 * Rewrite a page tree from Word or Google Docs in place (see the top of this file); its generator
 * ('word' or 'google_docs') and its first Title paragraph's words, or null for any other page.
 */
export function officePass(root, s) {
  const generator = generatorOf(root, s);
  if (!generator) return null;
  const rules = classRules(s);
  let title;
  const visit = (n, heading) => {
    n.children = n.children.filter((c) => !(isEl(c) && c.name === 'o' && SPACE.test(raw(c))));
    const style = [...classes(n).map((c) => rules.get(c) ?? ''), n.attrs.get('style') ?? ''].join(';');
    const head = n.name === 'p' ? classes(n).map((c) => HEAD_CLASS.exec(c)).find(Boolean) : null;
    if (head) {
      n.name = head[1] ? 'h1' : head[2] ? 'h2' : `h${head[3]}`;
      if (head[1] && title === undefined) title = raw(n).replace(/\s+/g, ' ').trim() || undefined;
    }
    const inHeading = heading || /^h[1-6]$/.test(n.name);
    // Google's docs-internal-guid wrapper is a <b> styled font-weight:normal round the whole paste:
    // it reads as a <div>, so its paragraphs stay apart; any other <b> so styled is plain text.
    if ((n.name === 'b' || n.name === 'strong') && /^(normal|[1-5]\d\d)$/.test(prop(style, 'font-weight'))) {
      n.name = (n.attrs.get('id') ?? '').startsWith('docs-internal-guid') ? 'div' : 'span';
    }
    if ((n.name === 'i' || n.name === 'em') && prop(style, 'font-style') === 'normal') n.name = 'span';
    for (const c of n.children) if (isEl(c)) visit(c, inHeading);
    if (n.name === 'span') marked(n, style, inHeading);
    n.children = lists(n.children);
  };
  visit(root, false);
  return { generator, ...(title ? { title } : {}) };
}
