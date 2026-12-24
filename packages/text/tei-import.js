// SPDX-License-Identifier: Apache-2.0
// fromTei: a TEI P5 file, as digital editions and text archives ship them, as a doc.
//   teiHeader: titleStmt title, author       the doc's title and meta.author; publicationStmt date meta.date;
//   language ident, keywords term            meta.lang (or the root's xml:lang) and meta.tags
//   div, div1-div7 (head)                    a heading by its depth (h2 first), its xml:id the anchor, then its blocks
//   ab type="code" (subtype)                 a code block, its lines as written and the subtype its lang
//   p, ab; hi rend, emph, code               a paragraph; hi by its rend (bold, italic, underline, strike, sup,
//                                            sub, code), emph em, code code
//   ref, ptr target; lb                      a link through safeUrl (#id refs too), inside a link its words alone;
//                                            lb a line break in the text;
//                                            a ptr to a footnote read already its [n] marker again
//   figure (graphic url, head, figDesc)      a figure: the graphic an image (safeImageUrl, inside the folder,
//                                            never read), head its caption, figDesc its alt
//   table (row role="label", cell)           a table, label rows its head; a head its figure's caption
//   list (type ordered, gloss), item, label  a list; a gloss list's label: item pairs a list of terms; an
//                                            ordered list's first item n its start
//   quote, cit (bibl)                        a quote, the bibl its attribution
//   note place="foot"; any other note        a [n] marker and its words in the one footnote block; a note callout
//   formula notation="TeX"                   alone in its paragraph a display equation; inline, the TeX as code
//   listBibl (head, bibl, biblStruct)        a heading and a list of each entry in plain words
// Any other element keeps its words, one markup_kept_as_text notice per name. docbook-import.js's xmlTree
// reads the file on the import's meter: a DOCTYPE is never read, an entity it declares never expanded (one
// notice), and the words past the budget are one paragraph with the budget notice. A table is charged its
// whole grid before it is built. Every word is a text node's value, never markup. Nothing is fetched or read.

import { rootSaid, xmlTree } from './docbook-import.js';
import { importMeta } from './import-meta.js';
import { CELL_WORK, budgetNotice, meterFor } from './import-work.js';
import { barePath, safeImageUrl, safeUrl } from './util.js';

const ROOTS = new Set(['tei']);
const DIV = /^div[1-7]?$/;
const PASS = new Set(['text', 'front', 'body', 'back', 'group', 'p', 'ab', 'item']);
const BLOCKS = new Set([...PASS, 'div', 'div1', 'div2', 'div3', 'div4', 'div5', 'div6', 'div7', 'head', 'figure', 'table', 'list', 'quote', 'cit', 'listbibl']);
const RENDS = { bold: 'strong', b: 'strong', italic: 'em', i: 'em', italics: 'em', underline: 'underline', u: 'underline', strikethrough: 'strikethrough', strike: 'strikethrough', 'line-through': 'strikethrough' };
const WORDS = new Set(['hi', 'emph', 'name', 'persname', 'placename', 'orgname', 'date', 'term', 'foreign', 'q', 'said', 'title', 'num', 'abbr', 'expan', 'choice', 'seg', 'w', 'pc', 'rs', 'mentioned', 'socalled', 'anchor', 'pb', 'cb', 'milestone']);
const OUTSIDE = /^[/\\]|(?:^|[/\\])\.\.(?:[/\\]|$)/;
const ANCHOR = /^[^\s#{}<>]+$/;

const text = (value) => ({ type: 'text', value });
const squash = (s) => s.replace(/\s+/g, ' ').trim();
const SPACE = /\s/;
// Words read as one node, white space squashed, with a space at either edge of them kept beside the node,
// as a space at the edge of inline code or a sup toTei writes inside the element is a space in the line.
// Such a space is marked EDGE, so a mark or link around the node gives it back to the words outside.
const EDGE = Symbol('edge');
const edge = () => ({ ...text(' '), [EDGE]: true });
const edged = (s, node) => {
  const value = squash(s);
  if (!value) return SPACE.test(s) ? [edge()] : [];
  return [...(SPACE.test(s[0]) ? [edge()] : []), node(value), ...(SPACE.test(s.at(-1)) ? [edge()] : [])];
};
const isEdge = (n) => n?.[EDGE] && n.value === ' ';
const unmark = (n) => (n[EDGE] ? text(n.value) : n);
const codeNode = (value) => ({ type: 'code', value });
const isEl = (n) => typeof n !== 'string';
const textOf = (n) => (typeof n === 'string' ? n : n.kids.map(textOf).join(''));
const spaced = (n) => (typeof n === 'string' ? n : n.kids.map(spaced).join(' '));
// Its words, a space around each block, line break or cell in it.
const said = (n) => (typeof n === 'string' ? n : n.kids.map((k) => (!isEl(k) ? k : k.name === 'lb' || k.name === 'cell' || BLOCKS.has(k.name) ? ` ${said(k)} ` : said(k))).join(''));
const kid = (n, name) => n?.kids.find((k) => isEl(k) && k.name === name);
const kids = (n, name) => (n ? n.kids.filter((k) => isEl(k) && k.name === name) : []);
const plain = (nodes) => nodes.map((n) => (n.type === 'text' || n.type === 'code' ? n.value : plain(n.children ?? []))).join('');
const BREAK = Symbol('lb');

// Inline nodes with runs of white space as one space, a line break kept with no space beside it, and
// touching plain words joined; trimmed at the ends when `ends`.
// A run of plain words is kept as its pieces and joined once, so a long run is never copied again per piece.
function tidy(nodes, ends = true) {
  const out = [];
  // The pieces of the plain words out ends with, none empty; null when out ends with something else.
  let run = null;
  const add = (s) => s && run.push(s);
  const close = () => {
    if (run) out[out.length - 1].value = run.join('');
    run = null;
  };
  const put = (n) => {
    const m = n[BREAK] ? text('\n') : n.type === 'text' ? { ...n, value: n.value.replace(/\s+/g, ' ') } : n;
    const plainText = m.type === 'text' && !m.marks;
    if (plainText && run) {
      if (run.at(-1)?.endsWith('\n')) add(m.value.trimStart());
      else {
        // A line break has no space before it: the run's white space at its end goes, piece by piece.
        while (n[BREAK] && run.length) {
          const cut = run.at(-1).trimEnd();
          if (cut) {
            run[run.length - 1] = cut;
            break;
          }
          run.pop();
        }
        // White space beside white space is one space, so a space kept beside inline code is never doubled.
        add(run.at(-1)?.endsWith(' ') ? m.value.trimStart() : m.value);
      }
    } else if (m.children ? m.children.length : m.type !== 'text' && m.type !== 'code' ? true : m.value) {
      close();
      out.push(m);
      if (plainText) run = [m.value];
    }
  };
  for (const n of nodes) {
    if (n.type === 'text' || !n.children) {
      put(n);
      continue;
    }
    // An EDGE space at either end of a mark's or link's words goes outside it, beside the words there.
    const children = tidy(n.children, false);
    const lead = isEdge(children[0]) ? children.shift() : null;
    const trail = isEdge(children.at(-1)) ? children.pop() : null;
    if (lead) put(lead);
    put({ ...n, children: children.map(unmark) });
    if (trail) put(trail);
  }
  close();
  if (ends && out[0]?.type === 'text') out[0] = { ...out[0], value: out[0].value.trimStart() };
  if (ends && out.at(-1)?.type === 'text') out[out.length - 1] = { ...out.at(-1), value: out.at(-1).value.trimEnd() };
  const kept = out.filter((n) => n.type !== 'text' || n.value);
  return ends ? kept.map(unmark) : kept;
}

// An image's address: a web one safeImageUrl keeps, or a relative path inside the folder; never read.
function picture(src) {
  const url = safeImageUrl(src.replace(/^(?:\.\/)+/, ''));
  if (!url) return null;
  if (/^https?:\/\//i.test(url)) return url;
  return barePath(url) && !OUTSIDE.test(url) ? `./${url}` : null;
}

/**
 * The TEI file's text as { doc, notices }: the doc { title?, meta?, blocks } as read by the rules above, or
 * { doc: null, notices: [], failure: { kind, message } } when its root is not TEI. `limits` are the import's
 * limits or its work meter. Never throws.
 */
export function fromTei(xml, limits) {
  const s = typeof xml === 'string' ? xml : '';
  const meter = meterFor(limits);
  let file;
  try {
    file = xmlTree(s, meter, ROOTS);
  } catch {
    file = { root: null };
  }
  if (!ROOTS.has(file.root)) {
    const message = file.root ? `not a TEI file: its root element is ${rootSaid(file.root)}, not TEI` : 'not a TEI file: it has no root element';
    return { doc: null, notices: [], failure: { kind: 'tei', message } };
  }
  const root = file.top.kids.find(isEl);
  const notices = [];
  const kept = new Set();
  const keep = (n) => {
    if (kept.has(n.name)) return;
    kept.add(n.name);
    notices.push({ code: 'markup_kept_as_text', importer: 'tei', path: '/blocks', line: n.line, element: n.name, fix: `<${n.name}> has no block of its own; its words are kept` });
  };
  const notes = [];
  // Each footnote's xml:id, the number its marker has.
  const footIds = new Map();
  const maths = new WeakSet();
  const isFoot = (n) => n.name === 'note' && /^(?:foot|bottom|end)/.test(n.attrs.get('place') ?? '');
  const target = (n) => (n.attrs.get('target') ?? '').trim().split(/\s+/)[0];
  let tableCut = null;

  // Whether the words read now are a link's: a <ref> or <ptr> in them is its words, never a link in a link.
  let linked = false;
  const inline = (n) => n.kids.flatMap((k) => (typeof k === 'string' ? [text(k)] : mark(k)));
  function mark(n) {
    if (n.name === 'head' || n.name === 'figdesc') return [];
    if (n.name === 'lb') return [{ ...text('\n'), [BREAK]: true }];
    if (n.name === 'emph') return [{ type: 'em', children: inline(n) }];
    if (n.name === 'code') return edged(textOf(n), codeNode);
    if (n.name === 'hi') {
      const rend = `${n.attrs.get('rend') ?? ''} ${n.attrs.get('rendition') ?? ''}`.toLowerCase().split(/[\s,;#]+/).filter(Boolean);
      if (rend.some((r) => r === 'code' || r === 'monospace' || r === 'tt')) return edged(textOf(n), codeNode);
      const sup = rend.find((r) => /^(?:sup|superscript|sub|subscript)$/.test(r));
      if (sup) return edged(textOf(n), (value) => ({ ...text(value), marks: [sup.slice(0, 3)] }));
      return [...new Set(rend.map((r) => Object.hasOwn(RENDS, r) && RENDS[r]).filter(Boolean))].reduceRight((children, type) => [{ type, children }], inline(n));
    }
    if (n.name === 'ref' || n.name === 'ptr') {
      // A <ptr> to a footnote read already is its [n] marker again, as toTei writes a note's marker that comes twice.
      const again = n.name === 'ptr' && target(n).startsWith('#') ? footIds.get(target(n).slice(1)) : undefined;
      if (again) return [text(`[${again}]`)];
      // Inside a link's words, a link is its words (its address when it has none): never a link in a link.
      const url = /^[^\s{}<>]+$/.test(target(n)) ? safeUrl(target(n)) : null;
      const outer = linked;
      if (url) linked = true;
      const words = n.name === 'ref' ? inline(n) : [];
      linked = outer;
      const children = url && !plain(words).trim() ? [text(target(n))] : words;
      return url && !outer ? [{ type: 'link', href: url, children }] : children;
    }
    if (n.name === 'note') {
      if (isFoot(n)) {
        const at = notes.push({ text: squash(said(n)) });
        const id = n.attrs.get('xml:id');
        if (id && !footIds.has(id)) footIds.set(id, at);
        return [text(`[${at}]`)];
      }
      return [text(' '), ...inline(n), text(' ')];
    }
    if (n.name === 'formula') {
      if (!/^(?:la)?tex$/i.test(n.attrs.get('notation') ?? '')) {
        keep(n);
        return inline(n);
      }
      const value = squash(textOf(n));
      const code = { type: 'code', value };
      maths.add(code);
      return value ? [code] : [];
    }
    if (!WORDS.has(n.name) && !BLOCKS.has(n.name)) keep(n);
    return BLOCKS.has(n.name) ? [text(' '), ...inline(n), text(' ')] : inline(n);
  }

  const idOf = (n) => (ANCHOR.test(n.attrs.get('xml:id') ?? '') ? { id: n.attrs.get('xml:id') } : {});
  const para = (content) => (content.length ? [{ type: 'paragraph', content }] : []);
  // A block's words as one run of inline nodes, a space between its blocks.
  const flat = (list, level) => tidy(blocks(list, level).flatMap((b, k) => [...(k ? [text(' ')] : []), ...(b.content ?? [text(plain(b.items?.flat() ?? []) || b.tex || b.value || '')])]));

  function blocks(list, level) {
    const out = [];
    let run = [];
    const flush = () => {
      const content = tidy(run);
      if (content.length === 1 && maths.has(content[0])) out.push({ type: 'equation', tex: content[0].value, display: true });
      else for (const b of para(content)) out.push(b);
      run = [];
    };
    for (const n of list) {
      if (typeof n === 'string') run.push(text(n));
      else if (BLOCKS.has(n.name) || (n.name === 'note' && !isFoot(n))) {
        flush();
        for (const b of block(n, level)) out.push(b);
      } else for (const x of mark(n)) run.push(x);
    }
    flush();
    return out;
  }

  function block(n, level) {
    if (DIV.test(n.name) || n.name === 'listbibl') {
      const head = kid(n, 'head');
      const words = head ? tidy(inline(head)) : n.name === 'listbibl' ? [text('References')] : [];
      const heading = words.length ? [{ type: 'heading', level: Math.min(level, 6), content: words, ...idOf(n) }] : [];
      const rest = n.kids.filter((k) => k !== head);
      if (n.name !== 'listbibl') return [...heading, ...blocks(rest, level + 1)];
      const items = rest.filter((k) => isEl(k) && /^bibl/.test(k.name)).map((b) => [text(squash(b.name === 'bibl' ? textOf(b) : spaced(b)))]).filter(([t]) => t.value);
      return [...heading, ...(items.length ? [{ type: 'list', items }] : [])];
    }
    if (n.name === 'head') return para(tidy(inline(n))).map((p) => ({ type: 'heading', level: Math.min(level, 6), content: p.content }));
    // <ab type="code" subtype>, as toTei writes a code block: its lines as written, the subtype its language.
    if (n.name === 'ab' && n.attrs.get('type') === 'code') {
      const value = textOf(n).replace(/\r\n?/g, '\n').replace(/^[ \t]*\n/, '').trimEnd();
      const lang = /^[\w+#.-]{1,32}$/.exec(n.attrs.get('subtype') ?? '')?.[0];
      return value ? [{ type: 'code', value, ...(lang ? { lang } : {}) }] : [];
    }
    if (PASS.has(n.name)) return blocks(n.kids, level);
    if (n.name === 'note') {
      const content = flat(n.kids, level);
      return content.length ? [{ type: 'callout', tone: 'info', content }] : [];
    }
    if (n.name === 'list') {
      const head = kid(n, 'head');
      const gloss = n.attrs.get('type') === 'gloss';
      let label = null;
      let firstN;
      const items = [];
      for (const k of n.kids) {
        if (!isEl(k)) continue;
        if (k.name === 'label') label = tidy(inline(k));
        if (k.name !== 'item') continue;
        if (!items.length) firstN = k.attrs.get('n')?.trim();
        const own = blocks(k.kids, level);
        let first = own[0]?.type === 'paragraph' ? own.shift().content : [];
        if (gloss && label?.length) first = tidy([{ type: 'strong', children: label }, ...(first.length ? [text(': '), ...first] : [])]);
        label = null;
        items.push(own.length ? { content: first, children: own } : first);
      }
      const ordered = /^(?:ordered|numbered)$/.test(n.attrs.get('type') ?? n.attrs.get('rend') ?? '');
      // The first item's n, as toTei numbers an ordered list's items from its start: the list starts there.
      const n0 = ordered && /^-?\d+$/.test(firstN ?? '') ? Number(firstN) : 1;
      const start = Number.isSafeInteger(n0) ? n0 : 1;
      return [...para(head ? tidy(inline(head)) : []), ...(items.length ? [{ type: 'list', ...(ordered ? { ordered: true } : {}), ...(start !== 1 ? { start } : {}), items }] : [])];
    }
    if (n.name === 'quote' || n.name === 'cit') {
      const bibl = kid(n, 'bibl');
      const inner = n.name === 'cit' ? kids(n, 'quote').flatMap((q) => q.kids) : n.kids.filter((k) => k !== bibl);
      const content = flat(inner, level);
      const by = squash(textOf(bibl ?? { kids: [] }));
      return content.length ? [{ type: 'blockquote', content, ...(by ? { attribution: by } : {}) }] : [];
    }
    if (n.name === 'figure') {
      const caption = squash(textOf(kid(n, 'head') ?? { kids: [] }));
      const alt = squash(textOf(kid(n, 'figdesc') ?? { kids: [] }));
      const graphic = kid(n, 'graphic');
      const url = graphic?.attrs.get('url') ?? '';
      const src = picture(url);
      if (!src && url) notices.push({ code: 'tei_image_dropped', importer: 'tei', path: '/blocks', line: graphic.line, fix: 'an image is kept only as a web address or a relative one inside the folder, never fetched or read' });
      const image = src ? { type: 'image', src, ...(alt ? { alt } : {}) } : null;
      if (!image) return para(tidy([text(`${caption} ${alt}`)]));
      return [caption ? { type: 'figure', caption, child: image, ...idOf(n) } : { ...image, ...idOf(n) }];
    }
    if (n.name === 'table') {
      const caption = squash(textOf(kid(n, 'head') ?? { kids: [] }));
      const all = kids(n, 'row').map((r) => kids(r, 'cell'));
      const heads = kids(n, 'row').findIndex((r) => r.attrs.get('role') !== 'label');
      const width = all.reduce((m, r) => Math.max(m, r.length), 1);
      // The grid is charged whole, every cell a short row pads to: past the budget the table is its words.
      const before = meter.mark();
      if (!meter.spend(width * all.length * CELL_WORK)) {
        meter.undo(before);
        const left = { type: 'paragraph', content: [text(squash(spaced(n)) || '-')] };
        tableCut ??= { block: left, line: n.line };
        return [left];
      }
      const cells = (r) => Array.from({ length: width }, (_, k) => (r[k] ? tidy(inline(r[k])) : []));
      const head = heads > 0 ? { head: cells(all[0]) } : {};
      const table = { type: 'table', ...head, rows: all.slice(heads > 0 ? 1 : 0).map(cells) };
      return [caption ? { type: 'figure', caption, child: table, ...idOf(n) } : table];
    }
    keep(n);
    return blocks(n.kids, level);
  }

  const out = blocks(kids(root, 'text'), 2);
  if (file.deep) notices.push({ code: 'nesting_flattened', importer: 'tei', path: '/blocks', line: file.deep, fix: "elements nested past the limit are read as their parent's; every word is kept" });
  if (file.entities) notices.push({ code: 'tei_entity_kept', importer: 'tei', path: '/blocks', line: file.entities, fix: 'an entity other than the five XML ones is kept as written, never expanded; the DOCTYPE is never read' });
  if (file.cut) {
    if (file.cut.words) out.push({ type: 'paragraph', content: [text(file.cut.words)] });
    notices.push(budgetNotice(meter, `/blocks/${Math.max(0, out.length - 1)}`, file.cut.line, s.split('\n').length - file.cut.line + 1));
  } else if (tableCut) {
    const at = out.indexOf(tableCut.block);
    notices.push(budgetNotice(meter, at === -1 ? '/blocks' : `/blocks/${at}`, tableCut.line, 1));
  }
  if (notes.length) out.push({ type: 'footnote', notes });

  const header = kid(root, 'teiheader');
  const fileDesc = kid(header, 'filedesc');
  const stmt = kid(fileDesc, 'titlestmt');
  const titles = kids(stmt, 'title');
  const title = squash(textOf(titles.find((t) => (t.attrs.get('type') ?? 'main') === 'main') ?? titles[0] ?? { kids: [] }));
  const names = kids(stmt, 'author').map((a) => squash(spaced(a))).filter(Boolean);
  const when = kid(kid(fileDesc, 'publicationstmt'), 'date');
  const date = when ? squash(when.attrs.get('when') || textOf(when)) : '';
  const profile = kid(header, 'profiledesc');
  const lang = squash(root.attrs.get('xml:lang') || kid(root, 'text')?.attrs.get('xml:lang') || kid(kid(profile, 'langusage'), 'language')?.attrs.get('ident') || '');
  const tags = [];
  (function terms(n) {
    for (const k of n.kids) if (isEl(k)) k.name === 'term' ? tags.push(squash(textOf(k))) : terms(k);
  })({ kids: kids(kid(profile, 'textclass'), 'keywords') });
  const tagged = tags.filter(Boolean);
  const meta = { ...(lang ? { lang } : {}), ...(names.length ? { author: names.length === 1 ? names[0] : names } : {}), ...(date ? { date } : {}), ...(tagged.length ? { tags: tagged } : {}) };
  const doc = importMeta({ ...(title ? { title } : {}), ...(Object.keys(meta).length ? { meta } : {}), blocks: out });
  return { doc, notices };
}
