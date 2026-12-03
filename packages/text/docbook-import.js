// SPDX-License-Identifier: Apache-2.0
// fromDocBook: a DocBook 5 article, book, chapter or section as a doc (README, "From DocBook"): <info> as
// title and meta, sections as headings by depth, paras, marks, links, lists, tables, code, callouts,
// figures (fileref kept relative, never read) and footnotes ([n] and one footnote block). Any other
// element keeps its words, one notice per name. A small XML reader gives the tree: a DOCTYPE with its
// internal subset is skipped whole, so no entity is expanded or resolved; only XML and HTML named and
// numeric references are decoded. Nothing is fetched or read. Past LIMIT nested elements a tag's words
// stay in the one above, with one notice. Each step is charged on the import's meter (import-work.js):
// from where it passes the budget, the rest is one paragraph of its words.

import { calloutTone } from './callout-tone.js';
import { merge, parser, text } from './from-markdown-inline.js';
import { importMeta } from './import-meta.js';
import { budgetNotice, meterFor } from './import-work.js';
import { barePath, safeUrl } from './util.js';

const LIMIT = 32;
const ROOTS = new Set(['article', 'book', 'chapter', 'section']);
const ENTITY = /&([a-z#][a-z0-9]{1,31});/gi;
const NAME = /<(\/?)([A-Za-z_][\w.:-]*)/y;
const ATTR = /([^\s"'>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'))?/g;
const WS = /[ \t\n\r\f]+/g;
const SECTIONS = new Set(['section', 'chapter', 'appendix', 'preface', 'simplesect', 'sect1', 'sect2', 'sect3', 'sect4', 'sect5', 'refsect1', 'refsect2']);
const CALLOUTS = new Set(['note', 'tip', 'warning', 'caution', 'important']);
const CODE = new Set(['literal', 'code', 'command', 'filename', 'option', 'varname', 'function', 'classname', 'envar', 'userinput', 'computeroutput', 'systemitem', 'tag', 'uri']);
// Inline elements read as their words, and the parts of the blocks above (set apart by spaces when met in text), with no notice.
const PARTS = new Set(['listitem', 'tgroup', 'thead', 'tbody', 'tfoot', 'row', 'tr', 'entry', 'td', 'th', 'imageobject', 'imagedata', 'textobject', 'caption', 'alt']);
const PLAIN = new Set(['phrase', 'citetitle', 'firstterm', 'quote', 'acronym', 'abbrev', 'application', 'productname', 'replaceable', 'subscript', 'superscript', 'term', 'personname']);
const SKIP = new Set(['info', 'title', 'subtitle', 'titleabbrev', 'indexterm', 'remark']);
const BLOCK = new Set([...SECTIONS, ...CALLOUTS, 'para', 'simpara', 'formalpara', 'itemizedlist', 'orderedlist', 'table', 'informaltable', 'programlisting', 'screen', 'figure', 'informalfigure', 'mediaobject', 'blockquote']);

const decode = (s) => s.replace(ENTITY, (ref) => parser.utils.unescapeAll(ref));
const local = (name) => name.toLowerCase().replace(/^db:/, '');
const lines = (s, from, to) => s.slice(from, to).split('\n').length - 1;
/** Where the markup at `lt` ends: a comment, a CDATA section, a processing instruction or a DOCTYPE with its [internal subset]; -1 for a tag. */
function special(s, lt) {
  const past = (close, from) => (s.indexOf(close, from) === -1 ? s.length : s.indexOf(close, from) + close.length);
  if (s.startsWith('<!--', lt)) return past('-->', lt + 4);
  if (s.startsWith('<![CDATA[', lt)) return past(']]>', lt + 9);
  if (s.startsWith('<?', lt)) return past('?>', lt + 2);
  if (!s.startsWith('<!', lt)) return -1;
  const gt = s.indexOf('>', lt);
  const open = s.slice(lt, gt === -1 ? s.length : gt).indexOf('[');
  return open !== -1 ? past('>', past(']', lt + open)) : gt === -1 ? s.length : gt + 1;
}

/** The root element's name with no db: prefix, past the prolog; '' when none. */
const GAP = /\s*/y;
const gap = (s, i) => ((GAP.lastIndex = i), GAP.exec(s), GAP.lastIndex);
function docBookRoot(s) {
  for (let i = gap(s, 0); s[i] === '<'; i = gap(s, special(s, i))) {
    NAME.lastIndex = i;
    if (special(s, i) === -1) return local(NAME.exec(s)?.[2] ?? '');
  }
  return '';
}

// The text as elements { name, attrs, children, line }; strings decoded, CDATA as written. Each step
// (a tag and the text before it) is charged its bytes once for each element it sits in, on c.meter.
function parse(s, c) {
  const top = { name: '#doc', attrs: new Map(), children: [] };
  const stack = [top];
  const dropped = new Map();
  let i = 0;
  let line = 1;
  while (i < s.length) {
    const lt = s.indexOf('<', i);
    const stop = lt === -1 ? s.length : lt;
    let end = lt === -1 ? s.length : special(s, lt);
    NAME.lastIndex = lt;
    const m = end === -1 && NAME.exec(s);
    if (m) {
      // A tag ends at its first > outside quotes; one never closed runs to the end.
      let j = NAME.lastIndex;
      for (let q = ''; j < s.length && (q || s[j] !== '>'); j++) if (q ? s[j] === q : s[j] === '"' || s[j] === "'") q = q ? '' : s[j];
      end = Math.min(j + 1, s.length);
    } else if (end === -1) end = lt + 1;
    if (!c.meter.spend(stack.length * (end - i + 2))) {
      const rest = s.slice(i).replace(/<!\[CDATA\[|\]\]>/g, ' ').replace(/<[^<>]*>?/g, ' ');
      c.cut = { line: line + lines(s, i, i + Math.max(0, s.slice(i).search(/\S/))), words: decode(rest).replace(WS, ' ').trim() };
      break;
    }
    const here = stack.at(-1);
    if (stop > i) here.children.push(decode(s.slice(i, stop)));
    line += lines(s, i, stop);
    const at = line;
    line += lines(s, stop, end);
    i = end;
    if (lt === -1) break;
    if (s.startsWith('<![CDATA[', lt)) here.children.push(s.slice(lt + 9, s.endsWith(']]>', end) ? end - 3 : end));
    if (!m) {
      if (end === lt + 1) here.children.push('<'); // a stray <
      continue;
    }
    const name = local(m[2]);
    if (m[1]) {
      const k = stack.findLastIndex((n) => n.name === name);
      if (dropped.get(name) > 0) dropped.set(name, dropped.get(name) - 1);
      else if (k > 0) stack.length = k;
      continue;
    }
    const tag = s.slice(NAME.lastIndex, s[end - 1] === '>' ? end - 1 : end);
    const closed = tag.trimEnd().endsWith('/');
    if (stack.length > LIMIT) {
      if (!closed) dropped.set(name, (dropped.get(name) ?? 0) + 1);
      if (!c.seen.has('#deep')) notice(c, 'docbook_nesting_kept_as_text', '#deep', at, `elements nested past ${LIMIT} levels keep their words in the one above`);
      continue;
    }
    const node = { name, attrs: new Map([...tag.matchAll(ATTR)].map((a) => [a[1].toLowerCase(), decode(a[2] ?? a[3] ?? '')])), children: [], line: at };
    here.children.push(node);
    if (!closed) stack.push(node);
  }
  return top.children.find((n) => typeof n !== 'string') ?? null;
}

const notice = (c, code, key, line, fix) => c.seen.add(key) && c.notices.push({ code, path: `/blocks/${c.top}`, line, fix });
const unknown = (n, c) => c.seen.has(n.name) || notice(c, 'docbook_element_kept_as_text', n.name, n.line, `<${n.name}> has no doc form; its words are kept`);
const kids = (n, ...names) => (n?.children ?? []).filter((k) => typeof k !== 'string' && names.includes(k.name));
const raw = (n) => (typeof n === 'string' ? n : n.children.map(raw).join(''));
const words = (n) => (n ? (typeof n === 'string' ? n : n.children.map((k) => ` ${words(k)} `).join('')).replace(WS, ' ').trim() : '');
const titleOf = (n) => kids(n, 'title')[0] ?? kids(kids(n, 'info')[0], 'title')[0];
const add = (out, list) => (list.forEach((x) => out.push(x)), out);
const withId = (block, n) => (n.attrs.get('xml:id') ? { ...block, id: n.attrs.get('xml:id') } : block);

// ── inline ──
function inline(nodes, c) {
  const out = [];
  for (const n of nodes) {
    if (typeof n === 'string') out.push(text(n.replace(WS, ' ')));
    else if (SKIP.has(n.name)) continue;
    else if (CODE.has(n.name)) {
      if (words(n)) out.push({ type: 'code', value: words(n) });
    } else if (n.name === 'emphasis') {
      const children = inline(n.children, c);
      if (children.length) out.push({ type: /^(?:strong|bold)$/i.test(n.attrs.get('role') ?? '') ? 'strong' : 'em', children });
    } else if (n.name === 'footnote') out.push(text(`[${c.notes.push(words(n))}]`));
    else if (n.name === 'link' || n.name === 'xref' || n.name === 'ulink') {
      const target = n.attrs.get('linkend') ? `#${n.attrs.get('linkend')}` : n.attrs.get('xlink:href') ?? n.attrs.get('url');
      const href = safeUrl(target);
      const children = inline(n.children, c);
      add(out, href === null ? children : [{ type: 'link', href, children: children.length ? children : [text(target.replace(/^#/, ''))] }]);
    } else if (PLAIN.has(n.name)) add(out, inline(n.children, c));
    else {
      // A block or an unknown element inside inline text: its words, set apart.
      if (!BLOCK.has(n.name) && !PARTS.has(n.name)) unknown(n, c);
      out.push(text(' '));
      add(out, inline(n.children, c)).push(text(' '));
    }
  }
  return merge(out);
}
function content(nodes, c) {
  const out = merge(inline(nodes, c).map((x) => (x.type === 'text' ? text(x.value.replace(/ {2,}/g, ' ')) : x)));
  if (out[0]?.type === 'text') out[0] = text(out[0].value.trimStart());
  if (out.at(-1)?.type === 'text') out[out.length - 1] = text(out.at(-1).value.trimEnd());
  return out.filter((x) => x.type !== 'text' || x.value);
}

// ── blocks ──
// Blocks from nodes, onto `out`; a section's heading and blocks go onto the same list, so at the top c.top is the block each notice belongs to.
function flow(nodes, c, depth, top = false, out = []) {
  let run = [];
  const flush = () => {
    const inner = content(run, c);
    if (inner.length) out.push({ type: 'paragraph', content: inner });
    run = [];
  };
  for (const n of nodes) {
    if (top) c.top = out.length;
    if (typeof n === 'string' || !BLOCK.has(n.name)) run.push(n);
    else if (SECTIONS.has(n.name)) {
      flush();
      const head = content(titleOf(n)?.children ?? [], c);
      if (head.length) out.push(withId({ type: 'heading', level: Math.min(6, depth + 1), content: head }, n));
      flow(n.children, c, depth + 1, top, out);
    } else {
      flush();
      if (top) c.top = out.length;
      add(out, block(n, c, depth));
    }
  }
  flush();
  return out;
}
const split = (blocks) => ({ lead: blocks[0]?.type === 'paragraph' ? blocks.shift().content : [], rest: blocks });

function image(n) {
  const data = n.name === 'imagedata' ? n : kids(kids(n, 'imageobject')[0], 'imagedata')[0];
  const f = (data?.attrs.get('fileref') ?? '').trim();
  if (!(barePath(f) || /^\.\.?\//.test(f))) return null;
  const alt = words(kids(n, 'alt')[0]) || words(kids(kids(n, 'textobject')[0], 'phrase')[0]);
  return { type: 'image', src: f, ...(alt ? { alt } : {}) };
}

function table(n, c) {
  const rows = [];
  const walk = (x, head) => kids(x, 'tgroup', 'thead', 'tbody', 'tfoot', 'row', 'tr').forEach((k) => (k.name === 'row' || k.name === 'tr' ? rows.push({ head: head || k.name === 'thead', k }) : walk(k, head || k.name === 'thead')));
  walk(n, false);
  const read = (r) => kids(r.k, 'entry', 'td', 'th').map((cell) => content(cell.children, c));
  const head = rows.filter((r) => r.head).map(read)[0];
  const body = rows.filter((r) => !r.head).map(read);
  const caption = words(titleOf(n));
  if (!head && !body.length) return [];
  return [withId({ type: 'table', ...(head ? { head } : {}), rows: body }, n), ...(caption ? [{ type: 'paragraph', content: [{ type: 'em', children: [text(caption)] }] }] : [])];
}

function block(n, c, depth) {
  const name = n.name;
  if (CALLOUTS.has(name)) {
    const { lead, rest } = split(flow(n.children, c, depth));
    const title = words(titleOf(n));
    return [withId({ type: 'callout', tone: calloutTone(name), ...(title ? { title } : {}), content: lead, ...(rest.length ? { slots: { body: rest } } : {}) }, n)];
  }
  if (name === 'itemizedlist' || name === 'orderedlist') {
    const items = kids(n, 'listitem').map((li) => split(flow(li.children, c, depth))).map(({ lead, rest }) => (rest.length ? { content: lead, children: rest } : lead));
    const start = Number(n.attrs.get('startingnumber'));
    const ordered = name === 'orderedlist';
    return items.length ? [withId({ type: 'list', ordered, ...(ordered && Number.isSafeInteger(start) && start !== 1 ? { start } : {}), items }, n)] : [];
  }
  if (name === 'programlisting' || name === 'screen') {
    const value = raw(n).replace(/^\n|\n[ \t]*$/g, '');
    const lang = (n.attrs.get('language') ?? '').trim().toLowerCase();
    return value.trim() ? [withId({ type: 'code', value, ...(lang ? { lang } : {}) }, n)] : [];
  }
  if (name === 'table' || name === 'informaltable') return table(n, c);
  if (name === 'figure' || name === 'informalfigure' || name === 'mediaobject') {
    const img = image(kids(n, 'mediaobject')[0] ?? n);
    const caption = words(titleOf(n)) || words(kids(n, 'caption')[0] ?? kids(kids(n, 'mediaobject')[0], 'caption')[0]);
    if (!img) return flow(n.children.filter((k) => k.name !== 'title'), c, depth);
    return [withId(name === 'mediaobject' && !caption ? img : { type: 'figure', child: img, ...(caption ? { caption } : {}) }, n)];
  }
  if (name === 'para' || name === 'simpara' || name === 'formalpara') {
    const blocks = flow(n.children, c, depth);
    return blocks.length === 1 ? [withId(blocks[0], n)] : blocks;
  }
  unknown(n, c);
  return flow(n.children, c, depth);
}

/**
 * A DocBook 5 file's text as { doc, notices }: the doc { title?, meta?, blocks } as the rules above read
 * it, notices { code, path, line, fix } for each element name kept as words and for nesting past the
 * limit, and the meter's budget notice where the work ran out. A root other than article, book,
 * chapter or section gives { doc: null, notices: [], failure: { kind: 'docbook', message } }. Never throws.
 */
export function fromDocBook(xml, limits) {
  const src = (typeof xml === 'string' ? xml : '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const c = { notices: [], seen: new Set(), top: 0, notes: [], meter: meterFor(limits), cut: null };
  const name = docBookRoot(src);
  if (!ROOTS.has(name)) {
    const message = name ? `not a DocBook file: its root element is <${name}>, not article, book, chapter or section` : 'not a DocBook file: it has no root element';
    return { doc: null, notices: [], failure: { kind: 'docbook', message } };
  }
  const root = parse(src, c) ?? { name, attrs: new Map(), children: [] };
  const info = kids(root, 'info')[0];
  const title = words(titleOf(root));
  const authors = kids(info, 'author', 'editor').map(words).filter(Boolean);
  const date = words(kids(info, 'pubdate', 'date')[0]);
  const meta = { ...(authors.length ? { author: authors.length > 1 ? authors : authors[0] } : {}), ...(date ? { date } : {}) };
  const blocks = name === 'article' || name === 'book' ? flow(root.children, c, 0, true) : flow([root], c, 0, true);
  const counted = src.split('\n').length - (src.endsWith('\n') ? 1 : 0);
  if (c.cut && c.cut.line <= counted) {
    c.notices.push(budgetNotice(c.meter, c.cut.words ? `/blocks/${blocks.length}` : '/blocks', c.cut.line, counted - c.cut.line + 1));
    if (c.cut.words) blocks.push({ type: 'paragraph', content: [text(c.cut.words)] });
  }
  if (c.notes.length) blocks.push({ type: 'footnote', notes: c.notes.map((t) => ({ text: t })) });
  const doc = importMeta({ ...(title && name !== 'chapter' && name !== 'section' ? { title } : {}), ...(Object.keys(meta).length ? { meta } : {}), blocks });
  return { doc, notices: c.notices };
}
