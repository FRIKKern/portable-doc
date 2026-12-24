// SPDX-License-Identifier: Apache-2.0
// fromJats: a JATS journal article (.nxml), as open-access archives ship them, as a doc.
//   article-meta: article-title, contrib   the doc's title and meta.author; pub-date meta.date, abstract
//   name, pub-date, abstract, kwd          meta.description, kwd meta.tags; the article's xml:lang meta.lang
//   sec, ack, app (title)                  a heading by its depth (h2 first), its id kept, then its blocks
//   p; bold, italic, monospace, sup, sub   a paragraph; strong, em, code, and text marked sup or sub
//   ext-link, uri; xref rid                a link through safeUrl; an xref a #rid link, or its note's [n]
//   fig (caption, graphic), table-wrap     a figure: the graphic an image (safeImageUrl, inside the folder,
//                                          never read), the XHTML table a table, the caption its caption
//   list, disp-quote, code, preformat      a list (list-type order, alpha-* or roman-* numbered), a quote, code
//   disp-formula, inline-formula tex-math  a display equation; inline, the TeX as code
//   fn                                     a [n] marker, and its words in the one footnote block
//   ref-list                               a heading and a numbered list of each citation in plain words
//   title, caption, attrib, label          where no block takes it (a box's, a list's, a verse's title; the source
//                                          under a figure or table), a paragraph where it stands
// Any other element keeps its words, one markup_kept_as_text notice per name. docbook-import.js's xmlTree
// reads the file on the import's meter: a DOCTYPE is never read, an entity it declares never expanded (one
// notice), and the words past the budget are one paragraph with the budget notice. A table is charged its
// whole grid before it is built. Every word is a text node's value, never markup. Nothing is fetched or read.

import { rootSaid, xmlTree } from './docbook-import.js';
import { importMeta } from './import-meta.js';
import { CELL_WORK, budgetNotice, meterFor } from './import-work.js';
import { barePath, safeImageUrl, safeUrl } from './util.js';

const ROOTS = new Set(['article']);
const SECS = new Set(['sec', 'ack', 'app', 'glossary']);
const PASS = new Set(['body', 'back', 'p', 'fig-group', 'app-group', 'boxed-text', 'list-item', 'def']);
const BLOCKS = new Set([...SECS, ...PASS, 'list', 'disp-quote', 'code', 'preformat', 'disp-formula', 'fig', 'table-wrap', 'ref-list', 'graphic', 'fn-group', 'front', 'floats-group', 'def-list']);
const MARKS = { bold: 'strong', b: 'strong', italic: 'em', i: 'em', underline: 'underline', strike: 'strikethrough' };
const WORDS = new Set(['sc', 'roman', 'sans-serif', 'overline', 'named-content', 'styled-content', 'abbrev', 'email', 'inline-graphic', 'break', 'term']);
const SKIP = new Set(['title', 'label', 'caption', 'alt-text', 'long-desc', 'object-id', 'permissions', 'attrib']);
// What names or credits a block. A block that has a place for one takes it; any other is a paragraph of its own.
const ASIDE = new Set(['title', 'caption', 'attrib', 'label', 'term-head', 'def-head']);
// Read as inline words by mark(), whatever stands in them.
const INLINE = new Set(['monospace', 'sup', 'sub', 'ext-link', 'uri', 'xref', 'fn', 'inline-formula', 'tex-math']);
// A figure's or a table's parts that are read on their own, or are not its words.
const OF_FIGURE = new Set(['label', 'caption', 'alternatives', 'table-wrap-foot', 'alt-text', 'long-desc', 'object-id', 'permissions']);
const CELL = /^(?:tr|td|th)$/;
// The list-types JATS marks with a number or a letter; bullet and simple are not.
const NUMBERED = new Set(['order', 'alpha-lower', 'alpha-upper', 'roman-lower', 'roman-upper']);
const OUTSIDE = /^[/\\]|(?:^|[/\\])\.\.(?:[/\\]|$)/;
// Mark types that read back as one run when adjacent: Markdown writes them side by side (**ab****cd**)
// and the reader joins them, so a `<bold>ab</bold><bold>cd</bold>` that stays two kids reads back
// as one bold anyway; code's run (`ab``cd`) even breaks, so they are joined before writing.
const JOIN = new Set(['strong', 'em', 'underline', 'strikethrough']);

const text = (value) => ({ type: 'text', value });
const squash = (s) => s.replace(/\s+/g, ' ').trim();
const isEl = (n) => typeof n !== 'string';
const textOf = (n) => (typeof n === 'string' ? n : n.kids.map(textOf).join(''));
// Its words with a space between elements, so an element-citation's parts or a table's cells do not run together.
const spaced = (n) => (typeof n === 'string' ? n : n.kids.map(spaced).join(' '));
// Its words, a space around each block or cell in it; a label or title in it left out.
const said = (n) => (typeof n === 'string' ? n : n.kids.map((k) => (!isEl(k) ? k : k.name === 'label' || k.name === 'title' ? '' : BLOCKS.has(k.name) || CELL.test(k.name) ? ` ${said(k)} ` : said(k))).join(''));
const kid = (n, name) => n?.kids.find((k) => isEl(k) && k.name === name);
const kids = (n, name) => (n ? n.kids.filter((k) => isEl(k) && k.name === name) : []);
const href = (n) => (n.attrs.get('xlink:href') ?? n.attrs.get('href') ?? '').trim();
const plain = (nodes) => nodes.map((n) => (n.type === 'text' || n.type === 'code' ? n.value : plain(n.children ?? []))).join('');
// Every word a block holds, as inline runs in order: a quote has room for words only, so a table, a list, code
// or an equation in it is its words.
function runsOf(b) {
  if (b.type === 'list') return b.items.flatMap((it) => (Array.isArray(it) ? [it] : [it.content, ...it.children.flatMap(runsOf)]));
  if (b.type === 'table') return [...(b.head ?? []), ...b.rows.flat()];
  if (b.type === 'figure') return [[text(b.caption)], ...runsOf(b.child)];
  if (b.type === 'code' || b.type === 'equation') return [[{ type: 'code', value: squash(b.value ?? b.tex) }]];
  if (b.type === 'image') return b.alt ? [[text(b.alt)]] : [];
  return [b.content, ...(b.attribution ? [[text(b.attribution)]] : [])];
}

// Inline nodes with runs of white space as one space and touching plain words joined; trimmed at the ends
// when `ends`. Marked kids of the one kind side by side, as <bold>a</bold><bold>b</bold>, or with an empty
// kid at any depth between them (<italic/>, <italic><bold/></italic>), read as one kid of that kind: kids
// are cleaned bottom up first, so a kid whose own kids all drop is empty and goes too, then neighbours of
// the one kind are joined at this level. Each node is visited once in the clean pass and at most once more
// in a join at its parent's level, so a tree of n nodes costs O(n). No input node is ever mutated.
const sameMarks = (a, b) => (!a && !b) || (Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((x, k) => x === b[k]));
function joinAtLevel(nodes) {
  const out = [];
  let i = 0;
  while (i < nodes.length) {
    const m = nodes[i];
    const prev = out.at(-1);
    if (m.type === 'text' && prev?.type === 'text' && sameMarks(prev.marks, m.marks)) {
      prev.value += m.value;
      i++;
      continue;
    }
    if (m.type === 'code' && prev?.type === 'code') {
      prev.value += m.value;
      i++;
      continue;
    }
    if (JOIN.has(m.type)) {
      let j = i + 1;
      while (j < nodes.length && nodes[j].type === m.type) j++;
      if (j > i + 1) {
        const all = [];
        for (let k = i; k < j; k++) for (const c of nodes[k].children) all.push(c);
        const children = joinAtLevel(all);
        if (children.length) out.push({ ...m, children });
        i = j;
        continue;
      }
    }
    out.push(m);
    i++;
  }
  return out;
}
function tidy(nodes, ends = true) {
  const pre = [];
  for (const n of nodes) {
    let m;
    if (n.type === 'text') {
      const value = n.value.replace(/\s+/g, ' ');
      if (!value) continue;
      m = { ...n, value };
    } else if (n.children) {
      const children = tidy(n.children, false);
      if (!children.length) continue;
      m = { ...n, children };
    } else if (n.type === 'code') {
      if (!n.value) continue;
      m = { ...n };
    } else {
      m = { ...n };
    }
    pre.push(m);
  }
  const out = joinAtLevel(pre);
  if (ends && out[0]?.type === 'text') out[0] = { ...out[0], value: out[0].value.trimStart() };
  if (ends && out.at(-1)?.type === 'text') out[out.length - 1] = { ...out.at(-1), value: out.at(-1).value.trimEnd() };
  return out.filter((n) => n.type !== 'text' || n.value);
}

// An image's address: a web one safeImageUrl keeps, or a relative path inside the folder; never read.
function picture(src) {
  const url = safeImageUrl(src.replace(/^(?:\.\/)+/, ''));
  if (!url) return null;
  if (/^https?:\/\//i.test(url)) return url;
  return barePath(url) && !OUTSIDE.test(url) ? `./${url}` : null;
}

/**
 * The JATS file's text as { doc, notices }: the doc { title?, meta?, blocks } as read by the rules above, or
 * { doc: null, notices: [], failure: { kind, message } } when its root is not article. `limits` are the
 * import's limits or its work meter. Never throws.
 */
export function fromJats(xml, limits) {
  const s = typeof xml === 'string' ? xml : '';
  const meter = meterFor(limits);
  let file;
  try {
    file = xmlTree(s, meter, ROOTS);
  } catch {
    file = { root: null };
  }
  if (!ROOTS.has(file.root)) {
    const message = file.root ? `not a JATS article: its root element is ${rootSaid(file.root)}, not article` : 'not a JATS article: it has no root element';
    return { doc: null, notices: [], failure: { kind: 'jats', message } };
  }
  const root = file.top.kids.find(isEl);
  const notices = [];
  const kept = new Set();
  const keep = (n) => {
    if (kept.has(n.name)) return;
    kept.add(n.name);
    notices.push({ code: 'markup_kept_as_text', importer: 'jats', path: '/blocks', line: n.line, element: n.name, fix: `<${n.name}> has no block of its own; its words are kept` });
  };
  // Each fn is numbered where it is first marked (an xref to it, or the fn in the text); one never marked
  // after the rest, so its words are kept.
  const fns = [];
  const fnById = new Map();
  (function find(n) {
    for (const k of n.kids) {
      if (!isEl(k)) continue;
      if (k.name === 'fn') {
        fns.push(k);
        if (k.attrs.get('id') && !fnById.has(k.attrs.get('id'))) fnById.set(k.attrs.get('id'), k);
      } else find(k);
    }
  })(root);
  const notes = [];
  const noteOf = new Map();
  const noteNumber = (fn) => {
    if (!noteOf.has(fn)) noteOf.set(fn, notes.push({ text: squash(said(fn)) }));
    return noteOf.get(fn);
  };
  let tableCut = null;

  function inline(n) {
    return n.kids.flatMap((k) => (typeof k === 'string' ? [text(k)] : mark(k)));
  }
  function mark(n) {
    if (ASIDE.has(n.name) && n.name !== 'label') return [text(' '), ...inline(n), text(' ')];
    if (SKIP.has(n.name)) return [];
    if (Object.hasOwn(MARKS, n.name)) return [{ type: MARKS[n.name], children: inline(n) }];
    if (n.name === 'monospace') return [{ type: 'code', value: squash(textOf(n)) }];
    if (n.name === 'sup' || n.name === 'sub') return [{ ...text(squash(textOf(n))), marks: [n.name] }];
    if (n.name === 'ext-link' || n.name === 'uri') {
      const url = safeUrl(href(n));
      const words = inline(n);
      return url ? [{ type: 'link', href: url, children: plain(words).trim() ? words : [text(href(n))] }] : words;
    }
    if (n.name === 'xref') {
      const rid = (n.attrs.get('rid') ?? '').split(/\s+/)[0];
      if (n.attrs.get('ref-type') === 'fn' && fnById.has(rid)) return [text(`[${noteNumber(fnById.get(rid))}]`)];
      return /^[^\s#{}<>]+$/.test(rid) ? [{ type: 'link', href: `#${rid}`, children: inline(n) }] : inline(n);
    }
    if (n.name === 'fn') return [text(`[${noteNumber(n)}]`)];
    if (n.name === 'inline-formula' || n.name === 'tex-math') {
      const tex = squash(textOf(kid(n, 'tex-math') ?? n));
      return tex ? [{ type: 'code', value: tex }] : [];
    }
    if (!WORDS.has(n.name) && !BLOCKS.has(n.name)) keep(n);
    return BLOCKS.has(n.name) ? [text(' '), ...inline(n), text(' ')] : inline(n);
  }

  const idOf = (n) => (/^[^\s#{}<>]+$/.test(n.attrs.get('id') ?? '') ? { id: n.attrs.get('id') } : {});
  const captionOf = (n) => {
    const c = kid(n, 'caption');
    return squash([kid(n, 'label'), kid(c, 'title'), c].filter(Boolean).map((k) => (k.name === 'caption' ? said(k) : textOf(k))).join(' '));
  };
  const words = (n) => {
    const content = tidy(inline(n));
    return content.length ? [{ type: 'paragraph', content }] : [];
  };

  function blocks(list, level) {
    const out = [];
    let run = [];
    const flush = () => {
      const content = tidy(run);
      if (content.length) out.push({ type: 'paragraph', content });
      run = [];
    };
    const add = (n) => {
      if (typeof n === 'string') run.push(text(n));
      else for (const x of mark(n)) run.push(x);
    };
    // A caption's title and paragraphs stand where it does.
    const opened = (nodes) => nodes.flatMap((k) => (isEl(k) && k.name === 'caption' ? k.kids : [k]));
    const isAside = (n) => isEl(n) && ASIDE.has(n.name);
    // A paragraph of its own; a label and the title after it are one.
    const aside = (n) => {
      if (n.name !== 'title') flush();
      for (const x of inline(n)) run.push(x);
      if (n.name === 'label') run.push(text(' '));
      else flush();
    };
    // An element with no block of its own that has a title, a label or a source.
    const named = (n) => !INLINE.has(n.name) && !WORDS.has(n.name) && !Object.hasOwn(MARKS, n.name) && n.kids.some(isAside);
    for (const n of opened(list)) {
      if (isAside(n)) {
        aside(n);
        continue;
      }
      if (typeof n === 'string' || !BLOCKS.has(n.name)) {
        if (typeof n === 'string' || !named(n)) add(n);
        else {
          flush();
          keep(n);
          for (const k of opened(n.kids)) (isAside(k) ? aside : add)(k);
          flush();
        }
        continue;
      }
      flush();
      for (const b of block(n, level)) out.push(b);
    }
    flush();
    return out;
  }

  function block(n, level) {
    if (SECS.has(n.name) || n.name === 'ref-list') {
      const title = kid(n, 'title');
      const head = title ? tidy(inline(title)) : n.name === 'ref-list' ? [text('References')] : [];
      const heading = head.length ? [{ type: 'heading', level: Math.min(level, 6), content: head, ...idOf(n) }] : [];
      if (n.name !== 'ref-list') return [...heading, ...blocks(n.kids.filter((k) => k !== title && k.name !== 'label'), level + 1)];
      const items = kids(n, 'ref').map((r) => {
        const cite = r.kids.find((k) => isEl(k) && /citation$/.test(k.name)) ?? r;
        return [text(squash(cite.name === 'mixed-citation' ? textOf(cite) : spaced(cite)))];
      }).filter(([t]) => t.value);
      return [...heading, ...(items.length ? [{ type: 'list', ordered: true, items }] : [])];
    }
    if (n.name === 'front' || n.name === 'floats-group') return n.name === 'front' ? [] : blocks(n.kids, level);
    if (PASS.has(n.name)) return blocks(n.kids, level);
    // A note's words are in the footnote block; the group's title is a paragraph.
    if (n.name === 'fn-group') return blocks(n.kids.filter((k) => k.name !== 'fn'), level);
    if (n.name === 'list' || n.name === 'def-list') {
      const isItem = (k) => k.name === 'list-item' || k.name === 'def-item';
      const first = n.kids.findIndex(isItem);
      const lead = blocks(first === -1 ? n.kids : n.kids.slice(0, first), level);
      const items = n.kids.filter(isItem).map((item) => {
        const own = blocks(item.kids.filter((k) => !isEl(k) || k.name !== 'label'), level);
        const first = own[0]?.type === 'paragraph' ? own.shift().content : [];
        return own.length ? { content: first, children: own } : first;
      });
      const more = first === -1 ? [] : blocks(n.kids.slice(first).filter((k) => !isItem(k)), level);
      return [...lead, ...(items.length ? [{ type: 'list', ...(NUMBERED.has(n.attrs.get('list-type')) ? { ordered: true } : {}), items }] : []), ...more];
    }
    if (n.name === 'disp-quote') {
      const content = tidy(blocks(n.kids.filter((k) => !isEl(k) || k.name !== 'attrib'), level).flatMap(runsOf).flatMap((run, k) => [...(k ? [text(' ')] : []), ...run]));
      const by = squash(kids(n, 'attrib').map(textOf).join(' '));
      if (!content.length) return by ? [{ type: 'paragraph', content: [text(by)] }] : [];
      return [{ type: 'blockquote', content, ...(by ? { attribution: by } : {}) }];
    }
    if (n.name === 'code' || n.name === 'preformat') {
      // trimEnd, not /\s+$/: that regex tries again from every space of a run inside the code, a square.
      const value = textOf(n).replace(/\r\n?/g, '\n').replace(/^[ \t]*\n/, '').trimEnd();
      const lang = /^[\w+#.-]{1,32}$/.exec(n.attrs.get('language') ?? '')?.[0];
      return value ? [{ type: 'code', value, ...(lang ? { lang } : {}) }] : [];
    }
    if (n.name === 'disp-formula') {
      const tex = squash(textOf(kid(n, 'tex-math') ?? kid(kid(n, 'alternatives'), 'tex-math') ?? { kids: [] }));
      return tex ? [{ type: 'equation', tex, display: true, ...idOf(n) }] : words(n);
    }
    if (n.name === 'graphic') {
      const src = picture(href(n));
      const alt = squash(textOf(kid(n, 'alt-text') ?? { kids: [] }));
      if (!src && href(n)) notices.push({ code: 'jats_image_dropped', importer: 'jats', path: '/blocks', line: n.line, fix: 'an image is kept only as a web address or a relative one inside the folder, never fetched or read' });
      return src ? [{ type: 'image', src, ...(alt ? { alt } : {}) }] : alt ? [{ type: 'paragraph', content: [text(alt)] }] : [];
    }
    if (n.name === 'fig' || n.name === 'table-wrap') {
      const caption = captionOf(n);
      let child;
      const table = kid(n, 'table') ?? kid(kid(n, 'alternatives'), 'table');
      if (n.name === 'fig') child = kid(n, 'graphic') ?? kid(kid(n, 'alternatives'), 'graphic');
      const shown = table ?? child;
      // What stands under it: a table's other words (its notes are numbered with the rest), then the source and
      // anything else the figure holds.
      const after = () => [
        ...blocks((kid(n, 'table-wrap-foot')?.kids ?? []).filter((k) => k.name !== 'fn'), level),
        ...n.kids.filter((k) => isEl(k) && k !== shown && !OF_FIGURE.has(k.name) && (k.name === 'graphic' || textOf(k).trim()))
          .flatMap((k) => (k.name === 'table' ? block({ ...n, attrs: new Map(), kids: [k] }, level) : blocks([k], level))),
      ];
      if (table) {
        const rows = [];
        const head = [];
        (function walk(e, into) {
          for (const k of e.kids) {
            if (!isEl(k)) continue;
            if (k.name === 'tr') into.push(k.kids.filter((c) => isEl(c) && (c.name === 'td' || c.name === 'th')));
            else if (k.name === 'thead') walk(k, head);
            else if (k.name === 'tbody' || k.name === 'tfoot') walk(k, rows);
          }
        })(table, rows);
        const all = head.length ? [head[0], ...head.slice(1), ...rows] : rows;
        const width = all.reduce((m, r) => Math.max(m, r.length), 1);
        // The grid is charged whole, every cell a short row pads to: past the budget the table is its words.
        const before = meter.mark();
        if (!meter.spend(width * all.length * CELL_WORK)) {
          meter.undo(before);
          const left = { type: 'paragraph', content: [text(squash(`${caption} ${said(table)}`) || '-')] };
          tableCut ??= { block: left, line: n.line };
          return [left, ...after()];
        }
        const cells = (r) => Array.from({ length: width }, (_, k) => (r[k] ? tidy(inline(r[k])) : []));
        child = { type: 'table', ...(head.length ? { head: cells(head[0]) } : {}), rows: (head.length ? all.slice(1) : all).map(cells) };
      } else if (child) [child] = block(child, level);
      if (!child) return [...(caption ? [{ type: 'paragraph', content: [text(caption)] }] : []), ...after()];
      return [caption ? { type: 'figure', caption, child, ...idOf(n) } : child, ...after()];
    }
    keep(n);
    return blocks(n.kids, level);
  }

  const out = blocks(root.kids, 2);
  for (const fn of fns) noteNumber(fn);
  if (file.deep) notices.push({ code: 'nesting_flattened', importer: 'jats', path: '/blocks', line: file.deep, fix: "elements nested past the limit are read as their parent's; every word is kept" });
  if (file.entities) notices.push({ code: 'jats_entity_kept', importer: 'jats', path: '/blocks', line: file.entities, fix: 'an entity other than the five XML ones is kept as written, never expanded; the DOCTYPE is never read' });
  if (file.cut) {
    if (file.cut.words) out.push({ type: 'paragraph', content: [text(file.cut.words)] });
    notices.push(budgetNotice(meter, `/blocks/${Math.max(0, out.length - 1)}`, file.cut.line, s.split('\n').length - file.cut.line + 1));
  } else if (tableCut) {
    const at = out.indexOf(tableCut.block);
    notices.push(budgetNotice(meter, at === -1 ? '/blocks' : `/blocks/${at}`, tableCut.line, 1));
  }
  if (notes.length) out.push({ type: 'footnote', notes });

  const am = kid(kid(root, 'front'), 'article-meta');
  const title = squash(textOf(kid(kid(am, 'title-group'), 'article-title') ?? { kids: [] }));
  const names = kids(am, 'contrib-group').flatMap((g) => kids(g, 'contrib')).filter((c) => (c.attrs.get('contrib-type') ?? 'author') === 'author').map((c) => {
    const name = kid(c, 'name');
    return squash(name ? [kid(name, 'given-names'), kid(name, 'surname')].filter(Boolean).map(textOf).join(' ') : textOf(kid(c, 'string-name') ?? kid(c, 'collab') ?? { kids: [] }));
  }).filter(Boolean);
  const dates = kids(am, 'pub-date');
  const when = dates.find((d) => /^e?pub/.test(d.attrs.get('pub-type') ?? d.attrs.get('date-type') ?? '')) ?? dates[0];
  const part = (name, pad) => squash(textOf(kid(when, name) ?? { kids: [] })).padStart(pad, '0');
  const date = when ? when.attrs.get('iso-8601-date') || [part('year', 4), part('month', 2), part('day', 2)].filter((p) => /^\d+$/.test(p) && !/^0+$/.test(p)).join('-') : '';
  const abstract = squash(said(kid(am, 'abstract') ?? { kids: [] }));
  const tags = kids(am, 'kwd-group').flatMap((g) => kids(g, 'kwd')).map((k) => squash(textOf(k))).filter(Boolean);
  const lang = squash(root.attrs.get('xml:lang') ?? '');
  const meta = { ...(lang ? { lang } : {}), ...(names.length ? { author: names.length === 1 ? names[0] : names } : {}), ...(date ? { date } : {}), ...(abstract ? { description: abstract } : {}), ...(tags.length ? { tags } : {}) };
  const doc = importMeta({ ...(title ? { title } : {}), ...(Object.keys(meta).length ? { meta } : {}), blocks: out });
  return { doc, notices };
}
