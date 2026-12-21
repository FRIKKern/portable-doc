// SPDX-License-Identifier: Apache-2.0
// fromConfluence: Confluence storage format (the XHTML a page is saved as, and what toConfluence
// writes) as a doc. A small XML reader, in a root that declares the ac and ri namespaces, gives a
// tree, and the tree becomes blocks (README, "From Confluence"). Any other macro keeps its body's
// words, one notice per name. Linear in the text; past LIMIT nested elements a tag is dropped and
// its words stay in the one above, with one notice. Its work is charged on the import's meter
// (import-work.js): from where it passes the budget, the rest of the page is one paragraph of its words.

import { merge, parser, text } from './from-markdown-inline.js';
import { budgetNotice, meterFor } from './import-work.js';
import { barePath, safeImageUrl, safeUrl } from './util.js';

const LIMIT = 32;
const NS = 'xmlns:ac="http://atlassian.com/content" xmlns:ri="http://atlassian.com/resource/identifier"';
const ENTITY = /&([a-z#][a-z0-9]{1,31});/gi;
const NAME = /<(\/?)([A-Za-z_][\w.:-]*)/y;
const ATTR = /([^\s"'>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'))?/g;
const WS = /[ \t\n\r\f]+/g;
const HEAD = /^h([1-6])$/;
const VOID = new Set(['br', 'hr', 'img', 'col', 'wbr']);
const BLOCK = new Set(['p', 'div', 'section', 'ul', 'ol', 'table', 'blockquote', 'pre', 'hr', 'ac:task-list', 'ac:layout', 'ac:layout-section', 'ac:layout-cell']);
const DROP = new Set(['ac:parameter', 'ac:placeholder', 'ac:task-id', 'ac:task-uuid', 'ac:task-status', 'ri:page', 'ri:attachment', 'ri:url', 'ri:user']);
const MARKS = { strong: 'strong', b: 'strong', em: 'em', i: 'em', s: 'strikethrough', del: 'strikethrough', strike: 'strikethrough', u: 'underline' };
// A panel macro's tone, as toConfluence writes each tone: its note is the yellow caution, its warning the red one.
const TONES = { info: 'info', panel: 'info', tip: 'success', note: 'warning', warning: 'danger' };
const MACROS = new Set(['code', 'noformat', 'expand', 'toc', ...Object.keys(TONES)]);

const decode = (s) => s.replace(ENTITY, (ref) => parser.utils.unescapeAll(ref));
const blank = (s) => s.replace(WS, '') === '';
// The text without its trailing spaces, tabs and line ends, read back once from the end: /[ \t\n\r\f]+$/
// starts again at each character of a run that stops before the text does, so a long run took its square.
const trimSpaceEnd = (s) => {
  let e = s.length;
  while (e > 0 && ' \t\n\r\f'.includes(s[e - 1])) e--;
  return s.slice(0, e);
};
const add = (out, list) => {
  for (const x of list) out.push(x);
  return out;
};
const lines = (s, from, to) => {
  let n = 0;
  for (let k = from; k < to; k++) if (s.charCodeAt(k) === 10) n += 1;
  return n;
};

/** The storage XHTML, wrapped in a root with the ac and ri namespaces, as the root's children: each
 * element { name, attrs, children, line }, text decoded, CDATA as written. Each step (a tag and the
 * text before it) is charged its bytes on c.meter; once the work passes the budget the read stops
 * and c.cut is { line, words }: the source line it stopped at (from 1) and the rest's words. */
function parse(xml, c) {
  const s = `<root ${NS}>${xml}</root>`;
  const root = { name: '#root', attrs: new Map(), children: [], line: 1 };
  const stack = [root];
  const dropped = new Map();
  let i = 0;
  let line = 1;
  const to = (k) => {
    line += lines(s, i, k);
    i = k;
  };
  let charged = 0;
  while (i < s.length) {
    if (!c.meter.spend(i - charged)) {
      let k = i;
      while (k < s.length && ' \t\n\r\f'.includes(s[k])) k++;
      to(k);
      // The rest, without the wrapper's close: its tags and CDATA marks out, every word kept.
      const rest = s.slice(i, Math.max(i, s.length - '</root>'.length));
      if (rest) c.cut = { line, words: decode(rest.replace(/<!\[CDATA\[|\]\]>/g, ' ').replace(/<[^<>]*>/g, ' ')).replace(WS, ' ').trim() };
      break;
    }
    charged = i;
    const top = stack.at(-1);
    const lt = s.indexOf('<', i);
    const stop = lt === -1 ? s.length : lt;
    if (stop > i) top.children.push(decode(s.slice(i, stop)));
    to(stop);
    if (lt === -1) break;
    const skip = (open, close, keep) => {
      if (!s.startsWith(open, lt)) return false;
      const end = s.indexOf(close, lt + open.length);
      if (keep) top.children.push(s.slice(lt + open.length, end === -1 ? s.length : end));
      to(end === -1 ? s.length : end + close.length);
      return true;
    };
    if (skip('<![CDATA[', ']]>', true) || skip('<!--', '-->') || skip('<?', '>') || skip('<!', '>')) continue;
    NAME.lastIndex = lt;
    const m = NAME.exec(s);
    if (!m) {
      top.children.push('<');
      to(lt + 1);
      continue;
    }
    // The tag's end: the first > outside a quoted value.
    let j = NAME.lastIndex;
    for (let q = ''; j < s.length && (q || s[j] !== '>'); j++) if (q ? s[j] === q : s[j] === '"' || s[j] === "'") q = q ? '' : s[j];
    const name = m[2].toLowerCase();
    const at = line;
    const inner = s.slice(NAME.lastIndex, j);
    to(Math.min(j + 1, s.length));
    if (m[1]) {
      if (dropped.get(name) > 0) dropped.set(name, dropped.get(name) - 1);
      else {
        const k = stack.findLastIndex((n) => n.name === name);
        if (k > 0) stack.length = k;
      }
      continue;
    }
    const attrs = new Map([...inner.matchAll(ATTR)].map((a) => [a[1].toLowerCase(), decode(a[2] ?? a[3] ?? '')]));
    const node = { name, attrs, children: [], line: at };
    const closed = inner.trimEnd().endsWith('/') || VOID.has(name);
    if (stack.length > LIMIT) {
      if (!closed) dropped.set(name, (dropped.get(name) ?? 0) + 1);
      if (!c.seen.has('#deep')) notice(c, 'nesting_kept_as_text', '#deep', at, `elements nested past ${LIMIT} levels keep their words in the one above`);
      continue;
    }
    top.children.push(node);
    if (!closed) stack.push(node);
  }
  // The wrapper is the first element; anything after a stray </root> follows its children.
  const [wrapper, ...after] = root.children;
  return [...wrapper.children, ...after];
}

function notice(c, code, key, line, fix) {
  c.seen.add(key);
  c.notices.push({ code, path: `/blocks/${c.top}`, line, fix, ...(code === 'confluence_attachment_relative' ? {} : { importer: 'confluence' }) });
}

const kids = (n, name) => n.children.filter((k) => typeof k !== 'string' && k.name === name);
const child = (n, name) => kids(n, name)[0];
const raw = (n) => (typeof n === 'string' ? n : n.name === 'br' ? '\n' : n.children.map(raw).join(''));
const words = (n) => (n ? raw(n).replace(WS, ' ').trim() : '');
const macroName = (n) => (n.attrs.get('ac:name') ?? '').toLowerCase();
const param = (n, name) => words(kids(n, 'ac:parameter').find((p) => (p.attrs.get('ac:name') ?? '').toLowerCase() === name));
const isBlock = (n) => BLOCK.has(n.name) || HEAD.test(n.name) || (n.name === 'ac:structured-macro' && (MACROS.has(macroName(n)) || !!child(n, 'ac:rich-text-body') || !!child(n, 'ac:plain-text-body')));

// ── inline ──────────────────────────────────────────────────────────────

function put(value, st) {
  let v = value.replace(WS, ' ');
  if (st.space && v.startsWith(' ')) v = v.slice(1);
  if (v === '') return [];
  st.space = v.endsWith(' ');
  return [text(v)];
}

function inline(nodes, c, st) {
  const out = [];
  for (const n of nodes) add(out, inlineNode(n, c, st));
  return merge(out);
}

function unknown(n, c) {
  const name = macroName(n);
  if (!c.seen.has(`macro ${name}`)) notice(c, 'markup_kept_as_text', `macro ${name}`, n.line, `the ${name || 'unnamed'} macro has no doc block; its body's words are kept`);
}

function inlineNode(n, c, st) {
  if (typeof n === 'string') return put(n, st);
  if (DROP.has(n.name)) return [];
  if (n.name === 'br') {
    st.space = true;
    return [text('\n')];
  }
  if (n.name === 'code' || n.name === 'tt' || n.name === 'kbd') {
    // A space at the code's edge is a space beside it, as toConfluence writes `a ` then b as
    // <code>a </code>b, so the words round the code stay apart.
    const all = raw(n).replace(WS, ' ');
    const value = all.trim();
    if (value === '') return put(all, st);
    const out = [...(all.startsWith(' ') ? put(' ', st) : []), { type: 'code', value }];
    st.space = false;
    return all.endsWith(' ') ? [...out, ...put(' ', st)] : out;
  }
  if (Object.hasOwn(MARKS, n.name)) {
    const children = inline(n.children, c, st);
    return children.length ? [{ type: MARKS[n.name], children }] : [];
  }
  if (n.name === 'a') {
    const href = st.link ? null : safeUrl(n.attrs.get('href'));
    if (href === null) return inline(n.children, c, st);
    st.link = true;
    const children = inline(n.children, c, st);
    st.link = false;
    return [{ type: 'link', href, children: children.length ? children : [text(href)] }];
  }
  if (n.name === 'ac:link') return pageLink(n, c, st);
  if (n.name === 'ac:image') {
    const img = image(n, c);
    const label = (n.attrs.get('ac:alt') ?? '').replace(WS, ' ').trim() || (img?.src ?? '');
    if (!label) return [];
    st.space = false;
    // Its link: the address as safeUrl keeps it, a path with no scheme as ./path.
    const href = img === null ? null : safeUrl(img.src) ?? (barePath(img.src) ? safeUrl(`./${img.src}`) : null);
    return href === null || st.link ? [text(label)] : [{ type: 'link', href, children: [text(label)] }];
  }
  if (n.name === 'ac:emoticon') return put(n.attrs.get('ac:emoji-fallback') ?? '', st);
  if (n.name === 'ac:structured-macro') {
    const name = macroName(n);
    if (name === 'code' || name === 'noformat') {
      const value = words(child(n, 'ac:plain-text-body'));
      st.space = false;
      return value ? [{ type: 'code', value }] : [];
    }
    if (!MACROS.has(name)) unknown(n, c);
    const body = child(n, 'ac:rich-text-body');
    return body ? [...put(' ', st), ...inline(body.children, c, st), ...put(' ', st)] : [];
  }
  if (isBlock(n)) return [...put(' ', st), ...inline(n.children, c, st), ...put(' ', st)];
  return inline(n.children, c, st);
}

// An ac:link to a page is a wikilink to its title; to an anchor on this page, a #link; else its words.
function pageLink(n, c, st) {
  const body = child(n, 'ac:plain-text-link-body') ?? child(n, 'ac:link-body');
  const label = body ? inline(body.children, c, st) : [];
  const page = child(n, 'ri:page');
  const title = (page?.attrs.get('ri:content-title') ?? '').trim();
  const anchor = (n.attrs.get('ac:anchor') ?? '').trim();
  if (title) return [{ type: 'wikilink', target: anchor ? `${title}#${anchor}` : title, children: label.length ? label : [text(title)] }];
  if (anchor && !page && !st.link) return [{ type: 'link', href: `#${anchor}`, children: label.length ? label : [text(anchor)] }];
  if (label.length) return label;
  const res = n.children.find((k) => typeof k !== 'string' && k.name.startsWith('ri:'));
  return put(res?.attrs.get('ri:filename') ?? res?.attrs.get('ri:value') ?? '', st);
}

/** Nodes as one run of inline content, trimmed. */
function content(nodes, c) {
  const out = inline(nodes, c, { space: true, link: false }).map((n) => (n.type === 'text' ? text(n.value.replace(/ \n/g, '\n')) : n));
  const last = out.at(-1);
  if (last?.type === 'text') out[out.length - 1] = text(trimSpaceEnd(last.value));
  return merge(out);
}

// ── blocks ──────────────────────────────────────────────────────────────

function image(n, c) {
  const url = child(n, 'ri:url');
  const file = (child(n, 'ri:attachment')?.attrs.get('ri:filename') ?? '').trim();
  let src = null;
  if (url) {
    const v = (url.attrs.get('ri:value') ?? '').trim();
    // A safe address, or a path with no scheme kept as written, as toConfluence writes one: never
    // one safeUrl refuses (a tab or control character inside javascript: included).
    src = safeImageUrl(v);
  } else if (file && !/^[a-z][a-z0-9+.-]*:|^[/\\]/i.test(file)) {
    src = `./${file.replace(/ /g, '%20')}`;
    if (!c.seen.has(`file ${file}`)) notice(c, 'confluence_attachment_relative', `file ${file}`, n.line, `copy the attachment ${file} beside the doc`);
  }
  if (src === null) return null;
  const alt = (n.attrs.get('ac:alt') ?? n.attrs.get('ac:title') ?? '').replace(WS, ' ').trim();
  const size = {};
  for (const key of ['width', 'height']) if (/^\d{1,6}$/.test(n.attrs.get(`ac:${key}`) ?? '')) size[key] = Number(n.attrs.get(`ac:${key}`));
  return { type: 'image', src, ...(alt ? { alt } : {}), ...size };
}

// Words and inline tags between blocks as a paragraph; a run of images alone as image blocks.
function paragraph(run, c) {
  const solid = run.filter((n) => typeof n !== 'string' || !blank(n));
  if (solid.length && solid.every((n) => typeof n !== 'string' && n.name === 'ac:image')) {
    const images = solid.map((n) => image(n, c)).filter(Boolean);
    if (images.length === solid.length) return images;
  }
  const inner = content(run, c);
  return inner.length ? [{ type: 'paragraph', content: inner }] : [];
}

/** Blocks from nodes; at the top, c.top follows the block each notice belongs to. */
function flow(nodes, c, top = false) {
  const out = [];
  let run = [];
  const flush = () => {
    if (top) c.top = out.length;
    add(out, paragraph(run, c));
    run = [];
  };
  for (const n of nodes) {
    if (typeof n === 'string' || !isBlock(n)) {
      run.push(n);
      continue;
    }
    flush();
    if (top) c.top = out.length;
    add(out, block(n, c));
  }
  flush();
  return out;
}

// The first block, when a paragraph, as the item's or callout's own words; the rest below it.
function split(blocks) {
  return { lead: blocks[0]?.type === 'paragraph' ? blocks.shift().content : [], rest: blocks };
}

function list(n, c) {
  const items = [];
  for (const li of n.children) {
    if (typeof li === 'string' && blank(li)) continue;
    const { lead, rest } = split(flow(typeof li !== 'string' && li.name === 'li' ? li.children : [li], c));
    if (lead.length || rest.length) items.push(rest.length ? { content: lead, children: rest } : lead);
  }
  const ordered = n.name === 'ol';
  const start = Number(n.attrs.get('start'));
  return items.length ? [{ type: 'list', ordered, ...(ordered && Number.isSafeInteger(start) && start !== 1 ? { start } : {}), items }] : [];
}

function tasks(n, c) {
  const items = kids(n, 'ac:task').map((t) => {
    const { lead, rest } = split(flow(child(t, 'ac:task-body')?.children ?? [], c));
    return { content: lead, checked: words(child(t, 'ac:task-status')) === 'complete', ...(rest.length ? { children: rest } : {}) };
  });
  return items.length ? [{ type: 'list', ordered: false, task: true, items }] : [];
}

function table(n, c) {
  const rows = [];
  const walk = (x) => {
    for (const k of x.children) {
      if (typeof k === 'string') continue;
      if (k.name === 'tr') rows.push(k);
      else if (k.name === 'tbody' || k.name === 'thead' || k.name === 'tfoot') walk(k);
    }
  };
  walk(n);
  const cells = rows.map((r) => r.children.filter((k) => typeof k !== 'string' && (k.name === 'th' || k.name === 'td'))).filter((r) => r.length);
  if (!cells.length) return [];
  const read = (r) => r.map((cell) => content(cell.children, c));
  const head = cells[0].every((cell) => cell.name === 'th');
  return [{ type: 'table', ...(head ? { head: read(cells[0]) } : {}), rows: (head ? cells.slice(1) : cells).map(read) }];
}

function quote(n, c) {
  const blocks = flow(n.children, c);
  const paras = blocks.filter((b) => b.type === 'paragraph').map((b) => b.content);
  const last = paras.at(-1);
  const cite = paras.length > 1 && last.length === 1 && last[0].type === 'text' && last[0].value.startsWith('— ') ? paras.pop()[0].value.slice(2).trim() : '';
  const said = merge(paras.flatMap((p, k) => (k ? [text('\n'), ...p] : p)));
  const quoted = said.length || cite ? [{ type: 'blockquote', content: said, ...(cite ? { cite } : {}) }] : [];
  return [...quoted, ...blocks.filter((b) => b.type !== 'paragraph')];
}

function macro(n, c) {
  const name = macroName(n);
  const rich = child(n, 'ac:rich-text-body');
  const plain = child(n, 'ac:plain-text-body');
  const body = () => (rich ? flow(rich.children, c) : []);
  const title = param(n, 'title');
  if (name === 'code' || name === 'noformat') {
    const source = plain ? raw(plain) : '';
    const lang = param(n, 'language').toLowerCase();
    if (source.trim() === '') return [];
    if (name === 'code' && lang === 'latex') return [{ type: 'equation', tex: source.trim(), display: true }];
    return [{ type: 'code', value: source, ...(lang && lang !== 'none' ? { lang } : {}) }];
  }
  if (Object.hasOwn(TONES, name)) {
    const { lead, rest } = split(body());
    return [{ type: 'callout', tone: TONES[name], ...(title ? { title } : {}), content: lead, ...(rest.length ? { slots: { body: rest } } : {}) }];
  }
  if (name === 'expand') return [{ type: 'expandable', ...(title ? { summary: title } : {}), blocks: body() }];
  if (name === 'toc') {
    const depth = Number(param(n, 'maxlevel'));
    return [{ type: 'toc', ...(Number.isInteger(depth) && depth >= 1 && depth <= 6 ? { depth } : {}) }];
  }
  unknown(n, c);
  return plain && !rich ? (raw(plain).trim() ? [{ type: 'code', value: raw(plain) }] : []) : body();
}

function block(n, c) {
  const h = HEAD.exec(n.name);
  if (h) {
    const inner = content(n.children, c);
    return inner.length ? [{ type: 'heading', level: Number(h[1]), content: inner }] : [];
  }
  switch (n.name) {
    case 'ul': case 'ol': return list(n, c);
    case 'ac:task-list': return tasks(n, c);
    case 'table': return table(n, c);
    case 'blockquote': return quote(n, c);
    case 'pre': return raw(n).trim() === '' ? [] : [{ type: 'code', value: raw(n).replace(/\n$/, '') }];
    case 'hr': return [{ type: 'divider' }];
    case 'ac:structured-macro': return macro(n, c);
    default: return flow(n.children, c);
  }
}

/**
 * Confluence storage format as { doc, notices }: the doc { blocks } and one notice
 * { code, path, line, fix } for each macro name kept as its words, each attachment image kept as
 * a relative path, and nesting past the limit. `limits` are readMarkdown's (merged over
 * IMPORT_WORK), or the import's meter: the read is charged its bytes, and from where it passes the
 * budget the rest of the page is one paragraph of its words with one
 * { code: 'import_work_spent', rule: 'budget', path, line, lines } notice. Never throws.
 */
export function fromConfluence(xml, limits) {
  const c = { notices: [], seen: new Set(), top: 0, meter: meterFor(limits), cut: null };
  const src = (typeof xml === 'string' ? xml : '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const blocks = flow(parse(src, c), c, true);
  // A final newline adds no line; a cut that keeps no words is the doc's.
  const counted = src.split('\n').length - (src.endsWith('\n') ? 1 : 0);
  if (c.cut && c.cut.line <= counted) {
    c.notices.push(budgetNotice(c.meter, c.cut.words ? `/blocks/${blocks.length}` : '/blocks', c.cut.line, counted - c.cut.line + 1));
    if (c.cut.words) blocks.push({ type: 'paragraph', content: [text(c.cut.words)] });
  }
  return { doc: { blocks }, notices: c.notices };
}
