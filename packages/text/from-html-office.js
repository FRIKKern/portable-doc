// SPDX-License-Identifier: Apache-2.0
// Word's Save as Web Page and Google Docs' HTML export, read for the structure they keep in styles
// and classes: readHtml's tree is rewritten in place before its blocks are read. A span's bold,
// italic, line-through or monospace style (inline, or from a .class rule in the page's <style>)
// becomes a mark or code; a <b> or <i> styled back to normal is unwrapped (Google's
// docs-internal-guid wrapper); Title, Subtitle and Heading 1 to 6 classes become h1, h2 and
// h1 to h6; Google's flat ul.lst-kix_<id>-<level> lists and Word's p[style*=mso-list] paragraphs
// become nested lists, ordered or bullet by their tag or marker; a list straight inside a list
// joins the item before it; empty <o:p> filler and Word's list markers are dropped (comments and
// conditional comments are already left out by the tokenizer).

export const OFFICE_HTML_READ = 'office_html_read';

const WS = /[ \t\n\r\f]+/g;
const SPACE = /[\s ]+/g;
const HEADING = /^h[1-6]$/;
const LISTS = new Set(['ul', 'ol']);
const CLASS_HEADING = /^(?:Mso)?(title|subtitle|heading([1-6]))$/i;
const GOOGLE_LIST = /^lst-kix_.+-(\d+)$/;
const WORD_LIST = /^l\d+\s+level(\d+)/;
const ORDERED = /^\(?(?:\d{1,9}|[a-z]{1,3}|[ivxlcdm]{1,8})[.)]$/i;
const MONO = /monospace|courier|consolas|menlo|monaco|\bmono\b|source code/i;

const raw = (node) => (typeof node === 'string' ? node : node.name === 'br' ? '\n' : node.children.map(raw).join(''));
const blank = (s) => s.replace(SPACE, '') === '';
const classes = (node) => (node.attrs.get('class') ?? '').split(WS).filter(Boolean);
const el = (name, children, at, attrs = new Map()) => ({ name, attrs, children, at });

/** 'word', 'google-docs' or null: the page's generator meta, else the marks each leaves. */
function generator(s) {
  const meta = (s.match(/<meta\b[^>]*>/gi) ?? []).find((m) => /\bname\s*=\s*["']?generator\b/i.test(m));
  const said = meta ? /\bcontent\s*=\s*["']?([^"'>]*)/i.exec(meta)?.[1] ?? '' : '';
  if (/microsoft word/i.test(said) || /urn:schemas-microsoft-com:office|mso-[a-z-]+\s*:|class\s*=\s*["']?Mso[A-Z]/.test(s)) return 'word';
  if (/google docs/i.test(said) || /id\s*=\s*["']?docs-internal-guid-|class\s*=\s*["'][^"']*\b(?:lst-kix_|doc-content\b)/.test(s)) return 'google-docs';
  return null;
}

// A style's declarations into a map, each property and value lower case, !important dropped.
function decls(text, into) {
  for (const d of text.split(';')) {
    const k = d.indexOf(':');
    if (k > 0) into.set(d.slice(0, k).trim().toLowerCase(), d.slice(k + 1).replace(/!important/i, '').trim().toLowerCase());
  }
  return into;
}

/** The page's <style> rules of one class selector (`.c1{font-weight:700}`), by class. */
function classRules(s) {
  const rules = new Map();
  for (const [, css] of s.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style/gi)) {
    for (const [, sel, body] of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      for (const one of sel.slice(sel.lastIndexOf(';') + 1).split(',')) {
        const m = /^\s*\.([\w-]+)\s*$/.exec(one);
        if (m) rules.set(m[1], `${rules.get(m[1]) ?? ''};${body}`);
      }
    }
  }
  return rules;
}

const styleOf = (node, rules) => {
  const st = new Map();
  for (const c of classes(node)) if (rules.has(c)) decls(rules.get(c), st);
  return decls(node.attrs.get('style') ?? '', st);
};
const isBold = (w) => w === 'bold' || w === 'bolder' || (/^\d{3}$/.test(w ?? '') && Number(w) >= 600);

// Word's list marker (span style="mso-list:Ignore") taken out of a paragraph, as its words.
function takeMarker(node) {
  for (let k = 0; k < node.children.length; k++) {
    const c = node.children[k];
    if (typeof c === 'string') continue;
    if (/mso-list\s*:\s*ignore/i.test(c.attrs.get('style') ?? '')) {
      node.children.splice(k, 1);
      return raw(c);
    }
    const got = takeMarker(c);
    if (got !== null) return got;
  }
  return null;
}

// The marks a span's or font's style gives it (code first, innermost), outside a heading's bold.
function marksOf(node, st, inHeading) {
  if (node.name !== 'span' && node.name !== 'font') return [];
  const decoration = `${st.get('text-decoration') ?? ''} ${st.get('text-decoration-line') ?? ''}`;
  return [
    MONO.test(st.get('font-family') ?? '') && 'code',
    decoration.includes('line-through') && 's',
    /^(?:italic|oblique)/.test(st.get('font-style') ?? '') && 'em',
    !inHeading && isBold(st.get('font-weight')) && 'strong',
  ].filter(Boolean);
}

// A node with its marks around it; a <b>, <strong>, <i> or <em> styled normal as its children.
function styled(node, st, marks) {
  const { name } = node;
  if ((name === 'b' || name === 'strong') && st.has('font-weight') && !isBold(st.get('font-weight'))) return node.children;
  if ((name === 'i' || name === 'em') && st.get('font-style') === 'normal') return node.children;
  let out = node;
  for (const mark of marks) out = mark === 'code' ? { ...out, name: 'code' } : el(mark, [out], node.at);
  return [out];
}

/** An element's list items, { level, ordered, li, start? }, if it is a Word list paragraph or a Google list; else null. */
function itemsOf(node) {
  if (node.item) return [{ ...node.item, li: el('li', [node], node.at) }];
  const level = LISTS.has(node.name) ? classes(node).map((c) => GOOGLE_LIST.exec(c)?.[1]).find(Boolean) : undefined;
  if (level === undefined) return null;
  const lis = node.children.filter((c) => typeof c !== 'string' || !blank(c)).map((c) => (typeof c !== 'string' && c.name === 'li' ? c : el('li', [c], node.at)));
  return lis.map((li, k) => ({ level: Math.min(Number(level), 9), ordered: node.name === 'ol', li, ...(k === 0 && node.attrs.has('start') ? { start: node.attrs.get('start') } : {}) }));
}

// Items with levels as nested <ul>/<ol> elements: a deeper item opens a list in the item before it.
function nest(items) {
  const out = [];
  const stack = [];
  for (const it of items) {
    while (stack.length && stack.at(-1).level > it.level) stack.pop();
    if (stack.at(-1)?.level === it.level && stack.at(-1).ordered !== it.ordered) stack.pop();
    let top = stack.at(-1);
    if (!top || top.level < it.level) {
      const list = el(it.ordered ? 'ol' : 'ul', [], it.li.at, new Map(it.start ? [['start', it.start]] : []));
      if (top) top.list.children.at(-1).children.push(list);
      else out.push(list);
      top = { level: it.level, ordered: it.ordered, list };
      stack.push(top);
    }
    top.list.children.push(it.li);
  }
  return out;
}

// A parent's children with each run of list paragraphs or Google lists nested, white space between them dropped.
function regroup(nodes, parent) {
  const out = [];
  for (let k = 0; k < nodes.length; k++) {
    const c = nodes[k];
    const first = typeof c === 'string' ? null : itemsOf(c);
    if (!first) {
      const li = LISTS.has(parent.name) && typeof c !== 'string' && LISTS.has(c.name) ? out.findLast((n) => typeof n !== 'string' && n.name === 'li') : undefined;
      if (li) li.children.push(c);
      else out.push(c);
      continue;
    }
    const items = [...first];
    let j = k + 1;
    for (; j < nodes.length; j++) {
      const n = nodes[j];
      if (typeof n === 'string' && blank(n)) continue;
      const more = typeof n === 'string' ? null : itemsOf(n);
      if (!more) break;
      items.push(...more);
    }
    while (j > k + 1 && typeof nodes[j - 1] === 'string') j -= 1; // white space after the run stays
    out.push(...nest(items));
    k = j - 1;
  }
  return out;
}

// Styled spans nest at most MARKED deep and list levels run 0 to 9, so the doc stays within validate's depths.
const MARKED = 3;

function walk(node, ctx, inHeading, marked) {
  const out = [];
  for (const c of node.children) {
    if (typeof c === 'string') {
      out.push(c);
      continue;
    }
    const st = styleOf(c, ctx.rules);
    if ((c.name === 'o' && blank(raw(c))) || st.get('mso-list') === 'ignore') continue;
    const h = c.name === 'p' || c.name === 'div' ? classes(c).map((x) => CLASS_HEADING.exec(x)).find(Boolean) : null;
    if (h) c.name = h[2] ? `h${h[2]}` : h[1].toLowerCase() === 'title' ? 'h1' : 'h2';
    const level = c.name === 'p' ? WORD_LIST.exec(st.get('mso-list') ?? '') : null;
    if (level) c.item = { level: Math.min(Number(level[1]), 9), ordered: ORDERED.test((takeMarker(c) ?? '').replace(SPACE, '')) };
    const heading = inHeading || HEADING.test(c.name);
    const marks = marked < MARKED ? marksOf(c, st, heading) : [];
    walk(c, ctx, heading, marked + (marks.length ? 1 : 0));
    if (h && h[1].toLowerCase() === 'title' && ctx.title === undefined) ctx.title = raw(c).replace(SPACE, ' ').trim() || undefined;
    out.push(...styled(c, st, marks));
  }
  node.children = regroup(out, node);
}

/**
 * A Word or Google Docs page's tree rewritten in place (above), and { notice, title? }: one
 * office_html_read notice naming the generator, and the words of its Title paragraph. Null, the
 * tree untouched, for any other page.
 */
export function readOffice(s, root) {
  const found = generator(s);
  if (!found) return null;
  const ctx = { rules: classRules(s), title: undefined };
  walk(root, ctx, false, 0);
  return { notice: { code: OFFICE_HTML_READ, path: '/blocks', line: 1, generator: found }, ...(ctx.title ? { title: ctx.title } : {}) };
}
