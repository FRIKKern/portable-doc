// SPDX-License-Identifier: Apache-2.0
// fromPandocJson: Pandoc's JSON AST (the output of pandoc -t json, api 1.22 or 1.23) as a doc, so anything
// Pandoc reads reaches a doc through one tree. No program is run; the file is only read as JSON.
//   meta title, author, date, lang, keywords   the title and meta, as plain text
//   Header, Para, Plain, LineBlock              headings (the id their anchor) and paragraphs
//   Str Emph Strong Underline Strikeout ...       text and marks; Span, SmallCaps, Cite and Quoted their words
//   Link, Image                                 through safeUrl and safeImageUrl, never fetched or read;
//                                               a path out of the file's folder keeps its words
//   Math, Code, RawInline, RawBlock, CodeBlock  maths alone in a paragraph an equation, else code; raw as code, never run
//   Note                                        a [n] marker, the notes in one footnote block at the end
//   BulletList, OrderedList, DefinitionList     lists, nested lists as children; a list whose every item leads
//                                               with ☐ or ☒ and a space (toPandocJson's checklist, pandoc's
//                                               task list) a checklist, each item checked by its ☒, the box left out
//   BlockQuote                                  a quote of its words, a callout's title before the callout's
//   Table, Figure                               a table (spans as plain cells, one notice), captioned a figure
//   Div .note .tip .warning ...                   a callout of that tone, a title Div or attribute its title;
//                                               any other div its blocks
//   HorizontalRule                              a divider
//   anything else                               its words, one markup_kept_as_text notice a node type
// The file's text is charged to the import's work meter (import-work.js) before it is parsed, each node and its
// string as it is read and a table's cells before it is built; past the budget the rest is one plain paragraph
// with the budget's notice. Nesting past the limits keeps its words, read without recursion.

import { TONE_ALIASES, TONE_LABELS, calloutTone, toneLabel } from './callout-tone.js';
import { importMeta } from './import-meta.js';
import { CELL_WORK, budgetNotice, meterFor } from './import-work.js';
import { safeImageUrl, safeUrl } from './util.js';

const text = (value) => ({ type: 'text', value });
// Each of `nodes` onto `out`, in a loop: a spread into push overflows the stack on a long enough list.
const add = (out, nodes) => {
  for (const n of nodes) out.push(n);
};
const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const arr = (v) => (Array.isArray(v) ? v : []);
const str = (v) => (typeof v === 'string' ? v : '');
const CUT = "The rest of this file was not read: the import's work budget ran out.";
const OUTSIDE = /^[/\\]|(?:^|[/\\])\.\.(?:[/\\]|$)/;
const SCHEME = /^[a-z][a-z0-9+.-]*:/i;
const MARKS = { Emph: 'em', Strong: 'strong', Underline: 'underline', Strikeout: 'strikethrough' };
const WRAPS = new Set(['Span', 'SmallCaps']);
// The strings a node holds as text: Str's c, and the second of Code, Math, RawInline, CodeBlock and RawBlock.
const AT_ONE = new Set(['Code', 'Math', 'RawInline', 'CodeBlock', 'RawBlock']);
const BLOCKS = new Set(['Para', 'Plain', 'Header', 'CodeBlock', 'RawBlock', 'BlockQuote', 'LineBlock', 'Div', 'Figure', 'Table']);
// The most marks, lists and divs read one in another; deeper ones keep their words.
const MOST_INLINE = 40;
const MOST_BLOCKS = 8;
// The box ☐ or ☒ toPandocJson and pandoc put first in a checklist item's line, a Space or the line's end after it.
const BOXES = new Set(['☐', '☒']);
const isTone = (cls) => Object.hasOwn(TONE_LABELS, cls) || Object.hasOwn(TONE_ALIASES, cls);
const fail = (message) => ({ doc: null, notices: [], failure: { kind: 'usage', message: `not Pandoc JSON: ${message}` } });

/** True when the first 4 kB of `text` are a JSON object with a pandoc-api-version key at its top. */
export function pandocRoot(text) {
  const s = str(text).slice(0, 4096);
  if (!/^\uFEFF?\s*\{/.test(s)) return false;
  let depth = 0;
  for (const m of s.matchAll(/"((?:[^"\\]|\\.)*)"|[{}[\]]/g)) {
    if (m[0] === '{' || m[0] === '[') depth++;
    else if (m[0] === '}' || m[0] === ']') depth--;
    else if (depth === 1 && m[1] === 'pandoc-api-version') return true;
  }
  return false;
}

/** Pandoc's JSON AST as { doc, notices }. `limits`: the import's limits or its work meter. Never throws, reads no file. */
export function fromPandocJson(json, limits) {
  const meter = meterFor(limits);
  const src = str(json).replace(/^\uFEFF/, '');
  if (!meter.spend(src.length)) return { doc: { blocks: [{ type: 'paragraph', content: [text(CUT)] }] }, notices: [budgetNotice(meter, '/blocks/0', 1, 1)] };
  let ast;
  try {
    ast = JSON.parse(src);
  } catch {
    return fail('its text is not JSON');
  }
  if (!isObject(ast) || !Array.isArray(ast['pandoc-api-version']) || !Array.isArray(ast.blocks)) return fail('it needs pandoc-api-version and blocks');

  const root = [];
  const notices = [];
  const kept = new Map();
  const ids = new Set();
  const notes = [];
  let cut = null;
  let nested = null;
  let spans = null;
  const maths = new WeakMap();
  const at = () => `/blocks/${root.length}`;
  const pay = (n) => meter.spend(n) || ((cut ??= { path: at() }), false);
  const keep = (kind) => {
    const seen = kept.get(kind);
    if (seen) seen.count++;
    else kept.set(kind, { path: at(), count: 1 });
  };
  // A Div's tone, the first of its classes that names one.
  const toneOf = (c) => arr(c?.[0]?.[1]).find((cls) => isTone(str(cls).toLowerCase()));
  // Pandoc 3 leads a callout with a Div of class title, and ::: {.note title="…"} (and toPandocJson) give a title
  // attribute: the callout's title, unless it only says the tone.
  const titleDiv = (c) => arr(c?.[1])[0]?.t === 'Div' && arr(c[1][0].c?.[0]?.[1]).includes('title');
  const titleAttr = (c) => str(arr(c?.[0]?.[2]).find((pair) => Array.isArray(pair) && pair[0] === 'title')?.[1]).replace(/\s+/g, ' ').trim();
  const saysTone = (tone, title) => [str(tone).toLowerCase(), toneLabel(tone).toLowerCase()].includes(title.toLowerCase());
  const deep = () => (nested ??= { path: at(), count: 0 }).count++;

  // Every word a node holds, in order, with no recursion (bare strings are attributes and addresses, never words): a nest of any depth costs its size.
  function words(node) {
    let out = '';
    const stack = [node];
    while (stack.length) {
      const v = stack.pop();
      pay(1);
      if (Array.isArray(v)) for (let i = v.length - 1; i >= 0; i--) stack.push(v[i]);
      else if (isObject(v)) {
        if (v.t === 'Str') out += str(v.c);
        else if (v.t === 'Space' || v.t === 'SoftBreak' || v.t === 'LineBreak') out += ' ';
        else if (AT_ONE.has(v.t)) out += ` ${str(v.c?.[1])} `;
        else if (v.t === 'Link' || v.t === 'Image') stack.push(v.c?.[1]);
        else {
          if (BLOCKS.has(v.t) || v.t === 'Note') out += ' ';
          // Attributes, formats and addresses are never words; only the parts that hold nodes go on.
          for (const part of arr(v.c).slice().reverse()) if (Array.isArray(part) || isObject(part)) stack.push(part);
          if (isObject(v.c)) stack.push(v.c);
          // A callout's title attribute is its words too.
          const tone = v.t === 'Div' && !titleDiv(v.c) ? toneOf(v.c) : undefined;
          const title = tone ? titleAttr(v.c) : '';
          if (title && !saysTone(tone, title)) stack.push({ t: 'Space' }, { t: 'Str', c: title });
        }
      }
    }
    pay(out.length);
    return out.replace(/\s+/g, ' ').trim();
  }

  function address(target, image) {
    const t = str(target).trim();
    if (!SCHEME.test(t) && OUTSIDE.test(t)) return null;
    if (image) return safeImageUrl(t);
    return safeUrl(t) ?? (/^[\w%-]/.test(t) && !SCHEME.test(t) ? safeUrl(`./${t}`) : null);
  }

  function merge(nodes) {
    const out = [];
    for (const n of nodes) {
      if (n.type === 'text' && !n.marks && out.at(-1)?.type === 'text' && !out.at(-1).marks) out.at(-1).value += n.value;
      else if (n.type !== 'text' || n.value !== '') out.push(n);
    }
    return out;
  }
  // An image where only words can stand: its alt, else its address.
  const unfile = (nodes) => merge(nodes.map((n) => (n.type === 'file' ? text(n.image.alt ?? n.image.src) : n)));
  function trim(nodes) {
    const out = merge(nodes);
    if (out[0]?.type === 'text' && !out[0].marks) out[0] = text(out[0].value.trimStart());
    if (out.at(-1)?.type === 'text' && !out.at(-1).marks) out[out.length - 1] = text(out.at(-1).value.trimEnd());
    return out.filter((n) => n.type !== 'text' || n.value !== '');
  }
  // A mark's or a link's words, and the white space at their edges, which goes beside it: pandoc and
  // toPandocJson write a Space inside a Strong at the edge of its words (a<b> b </b>c), and dropping it
  // glued the words around, a, then bold b, then c reading back as abc.
  function edges(nodes) {
    const kids = merge(nodes);
    const first = kids[0];
    const last = kids.at(-1);
    const lead = first?.type === 'text' && !first.marks ? first.value.slice(0, first.value.length - first.value.trimStart().length) : '';
    const inner = trim(kids);
    if (!inner.length) return { lead, inner, trail: '' };
    const trail = last?.type === 'text' && !last.marks ? last.value.slice(last.value.trimEnd().length) : '';
    return { lead, inner, trail };
  }
  // `node` round a mark's or a link's words, the white space at their edges beside it.
  function edged(out, { lead, inner, trail }, node) {
    if (lead) out.push(text(lead));
    if (node) out.push(node);
    else add(out, inner);
    if (trail) out.push(text(trail));
  }

  function inline(list, depth = 0, linked = false) {
    const out = [];
    for (const n of arr(list)) {
      const c = n?.c;
      if (cut || !pay(1 + str(c).length + str(c?.[1]).length)) out.push(text(words(n)));
      else if (depth >= MOST_INLINE && !['Str', 'Space', 'SoftBreak'].includes(n?.t)) deep(), out.push(text(words(n)));
      else if (n?.t === 'Str') out.push(text(str(c)));
      else if (n?.t === 'Space' || n?.t === 'SoftBreak') out.push(text(' '));
      else if (n?.t === 'LineBreak') out.push(text('\n'));
      // Own keys only: a node named constructor or __proto__ is no mark, but its words (keep, below).
      else if (Object.hasOwn(MARKS, n?.t)) {
        const run = edges(unfile(inline(c, depth + 1, linked)));
        edged(out, run, run.inner.length ? { type: MARKS[n.t], children: run.inner } : null);
      } else if (n?.t === 'Superscript' || n?.t === 'Subscript') out.push({ type: 'text', value: words(c), marks: [n.t === 'Superscript' ? 'sup' : 'sub'] });
      else if (WRAPS.has(n?.t)) add(out, inline(n.t === 'Span' ? c?.[1] : c, depth + 1, linked));
      else if (n?.t === 'Cite') add(out, inline(c?.[1], depth + 1, linked));
      else if (n?.t === 'Quoted') {
        const [open, close] = c?.[0]?.t === 'SingleQuote' ? ['\u2018', '\u2019'] : ['\u201c', '\u201d'];
        out.push(text(open));
        add(out, inline(c?.[1], depth + 1, linked));
        out.push(text(close));
      } else if (n?.t === 'Code' || n?.t === 'RawInline') out.push({ type: 'code', value: str(c?.[1]) });
      else if (n?.t === 'Math') {
        const node = { type: 'code', value: str(c?.[1]) };
        maths.set(node, c?.[0]?.t === 'DisplayMath');
        out.push(node);
      } else if (n?.t === 'Link') {
        const run = edges(unfile(inline(c?.[1], depth + 1, true)));
        const href = linked ? null : address(c?.[2]?.[0]);
        edged(out, run, href === null ? null : { type: 'link', href, children: run.inner.length ? run.inner : [text(href)] });
      } else if (n?.t === 'Image') {
        const alt = words(c?.[1]);
        const src = linked ? null : address(c?.[2]?.[0], true);
        out.push(src === null ? text(alt) : { type: 'file', image: { type: 'image', src, ...(alt ? { alt } : {}) } });
      } else if (n?.t === 'Note') {
        notes.push({ text: words(c) });
        out.push(text(`[${notes.length}]`));
      } else {
        keep(str(n?.t) || 'node');
        out.push(text(words(n)));
      }
    }
    return out;
  }

  // A paragraph: maths alone an equation; each image a block of its own, where it stands.
  function paragraph(list, own) {
    const nodes = trim(inline(list));
    if (nodes.length === 1 && maths.has(nodes[0])) return own({ type: 'equation', tex: nodes[0].value, ...(maths.get(nodes[0]) ? { display: true } : {}) });
    let run = [];
    const flush = () => {
      const content = trim(run);
      if (content.length) own({ type: 'paragraph', content });
      run = [];
    };
    for (const n of nodes) {
      if (n.type !== 'file') run.push(n);
      else flush(), own(n.image);
    }
    flush();
  }
  const said = (words, own) => words && own({ type: 'paragraph', content: [text(words)] });

  // The box an item's blocks lead with: ☐ or ☒ first in its first Plain or Para, then a Space or nothing; else null.
  function boxOf(blocks) {
    const first = arr(blocks)[0];
    if (first?.t !== 'Plain' && first?.t !== 'Para') return null;
    const [box, gap] = arr(first.c);
    return box?.t === 'Str' && BOXES.has(box.c) && (gap === undefined || gap?.t === 'Space') ? box.c : null;
  }

  // A list item's blocks as { content, children }: its first paragraph, its lists, the words of the rest.
  // With `boxed`, the first block's box and the Space after it are left out of its words.
  function item(blocks, depth, boxed = false) {
    const content = [];
    const children = [];
    for (const [k, b] of arr(blocks).entries()) {
      if (boxed && k === 0) add(content, trim(unfile(inline(arr(b.c).slice(2)))));
      else if ((b?.t === 'Para' || b?.t === 'Plain') && !content.length) add(content, trim(unfile(inline(b.c))));
      else if ((b?.t === 'BulletList' || b?.t === 'OrderedList') && depth < MOST_BLOCKS) block(b, (x) => children.push(x), depth + 1);
      else {
        if (b?.t === 'BulletList' || b?.t === 'OrderedList') deep();
        const w = words(b);
        if (w) content.push(text(`${content.length ? ' ' : ''}${w}`));
      }
    }
    const merged = merge(content);
    return children.length ? { content: merged, children } : merged;
  }

  function cells(rows, width) {
    return rows.map((row) => {
      const out = arr(row?.[1]).map((cell) => {
        if ((cell?.[2] ?? 1) > 1 || (cell?.[3] ?? 1) > 1) (spans ??= { path: at(), count: 0 }).count++;
        const body = arr(cell?.[4]);
        return body.length === 1 && (body[0]?.t === 'Plain' || body[0]?.t === 'Para') ? trim(unfile(inline(body[0].c))) : (words(body) ? [text(words(body))] : []);
      });
      return out.concat(Array.from({ length: width - out.length }, () => []));
    });
  }

  function table(c, own) {
    const headRows = arr(c?.[3]?.[1]);
    const bodies = arr(c?.[4]).flatMap((body) => [...arr(body?.[2]), ...arr(body?.[3])]);
    const rows = [...bodies, ...arr(c?.[5]?.[1])];
    let width = 0;
    let count = 0;
    for (const r of [...headRows, ...rows]) (width = Math.max(width, arr(r?.[1]).length)), (count += 1);
    if (!pay(width * count * CELL_WORK)) return said(words(c), own);
    const [head, ...more] = cells(headRows, width);
    if (!head && !more.length && !rows.length) return said(words(c?.[1]?.[1]), own);
    const made = { type: 'table', ...(head ? { head } : {}), rows: [...more, ...cells(rows, width)] };
    const caption = words(c?.[1]?.[1]);
    own(caption ? { type: 'figure', caption, child: made } : made);
  }

  function block(b, own, depth) {
    const c = b?.c;
    if (cut || !pay(1 + (typeof c?.[1] === 'string' ? c[1].length : 0))) return said(words(b), own);
    if (depth > MOST_BLOCKS) return deep(), said(words(b), own);
    switch (b?.t) {
      case 'Para':
      case 'Plain':
        return paragraph(c, own);
      case 'LineBlock':
        return paragraph(arr(c).flatMap((line, i) => [...(i ? [{ t: 'LineBreak' }] : []), ...arr(line)]), own);
      case 'Header': {
        const content = trim(unfile(inline(c?.[2])));
        const id = str(c?.[1]?.[0]);
        const anchor = id && !ids.has(id) ? (ids.add(id), { id }) : {};
        if (content.length) own({ type: 'heading', level: Math.min(6, Math.max(1, Number(c?.[0]) || 1)), content, ...anchor });
        return;
      }
      case 'CodeBlock':
      case 'RawBlock': {
        const lang = b.t === 'CodeBlock' ? str(c?.[0]?.[1]?.[0]) : str(c?.[0]);
        return own({ type: 'code', value: str(c?.[1]), ...(lang ? { lang } : {}) });
      }
      case 'BlockQuote': {
        const content = merge(arr(c).flatMap((x, i) => [...(i ? [text('\n')] : []), ...(x?.t === 'Para' || x?.t === 'Plain' ? trim(unfile(inline(x.c))) : [text(words(x))])]));
        return content.length && own({ type: 'blockquote', content });
      }
      case 'BulletList':
      case 'OrderedList': {
        const ordered = b.t === 'OrderedList';
        const start = ordered ? Number(c?.[0]?.[0]) : 1;
        const list = arr(ordered ? c?.[1] : c);
        // One look at each item's first inlines, before any is read: a box on every item makes the list a checklist.
        const boxes = list.map(boxOf);
        const task = boxes.length > 0 && boxes.every(Boolean);
        const items = list.map((x, k) => {
          if (!task) return item(x, depth);
          const read = item(x, depth, true);
          return { ...(Array.isArray(read) ? { content: read } : read), checked: boxes[k] === '☒' };
        });
        if (!items.length) return;
        return own({ type: 'list', ordered, ...(task ? { task: true } : {}), items, ...(ordered && Number.isInteger(start) && start !== 1 ? { start } : {}) });
      }
      case 'DefinitionList':
        if (!arr(c).length) return;
        return own({ type: 'list', ordered: false, items: arr(c).map((d) => merge([{ type: 'strong', children: trim(unfile(inline(d?.[0]))) }, text(': '), text(words(d?.[1]))])) });
      case 'HorizontalRule':
        return own({ type: 'divider' });
      case 'Table':
        return table(c, own);
      case 'Figure': {
        const caption = words(c?.[1]?.[1]);
        const inner = [];
        for (const x of arr(c?.[2])) block(x, (y) => inner.push(y), depth + 1);
        if (inner.length === 1 && (inner[0].type === 'image' || inner[0].type === 'table') && caption) return own({ type: 'figure', caption, child: inner[0] });
        for (const y of inner) own(y);
        return said(caption, own);
      }
      case 'Div': {
        const tone = toneOf(c);
        let kids = arr(c?.[1]);
        const lead = tone && titleDiv(c);
        const head = lead ? words(kids[0].c?.[1]) : tone ? titleAttr(c) : '';
        if (lead) kids = kids.slice(1);
        const inner = [];
        for (const x of kids) block(x, (y) => inner.push(y), depth + 1);
        if (!tone) return inner.forEach((y) => own(y));
        const title = head && !saysTone(tone, head) ? { title: head } : {};
        const first = inner[0]?.type === 'paragraph' ? inner.shift().content : [];
        return own({ type: 'callout', tone: calloutTone(tone), ...title, content: first, ...(inner.length ? { slots: { body: inner } } : {}) });
      }
      case 'Null':
        return;
      default:
        keep(str(b?.t) || 'node');
        return said(words(b), own);
    }
  }

  const meta = {};
  for (const key of ['title', 'author', 'date', 'lang', 'keywords']) {
    const v = ast.meta?.[key];
    if (!isObject(v)) continue;
    const list = v.t === 'MetaList' ? arr(v.c).map(words).filter(Boolean) : null;
    const one = list ? list.join(', ') : v.t === 'MetaString' ? str(v.c).trim() : words(v.c);
    if (one) meta[key] = list && list.length > 1 && (key === 'author' || key === 'keywords') ? list : one;
  }
  const version = arr(ast['pandoc-api-version']);
  if (version[0] !== 1 || (version[1] !== 22 && version[1] !== 23)) notices.push({ code: 'pandoc_api_unknown', importer: 'pandoc-json', path: '/blocks/0', version: version.join('.'), fix: 'read as Pandoc JSON api 1.23; pandoc 3 writes 1.23 (pandoc -t json)' });

  for (let k = 0; k < ast.blocks.length; k++) {
    if (cut) {
      const at = root.length;
      said(words(ast.blocks.slice(k)), (b) => root.push(b));
      cut.path = `/blocks/${Math.min(at, Math.max(0, root.length - 1))}`;
      break;
    }
    block(ast.blocks[k], (b) => root.push(b), 0);
  }
  if (notes.length) root.push({ type: 'footnote', notes });
  for (const [kind, { path, count }] of kept) notices.push({ code: 'markup_kept_as_text', importer: 'pandoc-json', path, kind, count, fix: `a Pandoc ${kind} has no doc form; its words are kept` });
  if (nested) notices.push({ code: 'nesting_flattened', importer: 'pandoc-json', ...nested, fix: 'marks, lists and divs nested past the limit keep their words' });
  if (spans) notices.push({ code: 'table_spans_dropped', importer: 'pandoc-json', ...spans, fix: 'a cell spanning rows or columns is read as one plain cell' });
  if (cut) notices.push(budgetNotice(meter, cut.path, 1, 1));
  // importMeta names keywords tags and lang a BCP 47 tag.
  const { title, ...rest } = meta;
  return { doc: importMeta({ ...(title ? { title } : {}), ...(Object.keys(rest).length ? { meta: rest } : {}), blocks: root }), notices };
}
