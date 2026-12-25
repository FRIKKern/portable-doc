// SPDX-License-Identifier: Apache-2.0
// `import report.odt -o report.json`: an OpenDocument Text file (LibreOffice, Google Docs) as a doc. styles.xml and
// content.xml's automatic styles give the marks, the Title style and the lists' numbering; content.xml's office:text
// gives the blocks; meta.xml the title, creator and dates. A separate reader from the .docx one: OpenDocument is not
// WordprocessingML. zip.js unzips it with its caps; every byte of its XML is tokenized here, each token drawn from the
// import's work meter (meterFor), and reading stops when the meter is spent. A DOCTYPE is refused, so no entity is
// ever expanded and nothing outside the file is read; an address is only kept, never fetched. A numbered list that
// goes on from an earlier one (text:continue-numbering, text:continue-list) goes on with its next number.

import fs from 'node:fs';
import path from 'node:path';
import { importMeta, meterFor } from '@portable-doc/text';
import { MAX_DEPTH } from '@portable-doc/validate';
import { writeDataImages } from './data-images.js';
import { withIds } from './import-ids.js';
import { boxBullet, boxed, makeChecklists, plainWords, QUOTE_STYLE } from './office-words.js';
import { UsageError, jsonText, readWords, sameFile, writeWords } from './shared.js';
import { shown } from './words.js';
import { unzip } from './zip.js';

export const isOdt = (file) => typeof file === 'string' && /\.odt$/i.test(file);

const TAG_WORK = 16;
// What a table cell costs the meter before a table is built (import-work.js CELL_WORK).
const CELL_WORK = 64;
const IMAGE = /^Pictures\/[^/]+\.(?:png|jpe?g|gif|webp)$/i;
const MONO = /consolas|courier|menlo|monaco|lucida console|mono|source code|fira code|cascadia/i;
// Paragraph styles that hold code: LibreOffice's Preformatted Text, and the Code our own export writes.
const CODE_STYLE = /^(?:(?:html[ _]?)?preformatted(?:[ _]text)?|(?:source[ _])?code|verbatim)$/i;
const PX = { in: 96, cm: 96 / 2.54, mm: 96 / 25.4, pt: 96 / 72, pc: 16, px: 1 };
const ENTITY = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const point = (n) => (Number.isInteger(n) && n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : '\ufffd');
// The five entities and character references; any other &name; stays as written, never expanded.
const decode = (s) => s.replace(/&(?:#[xX]([0-9a-fA-F]{1,8})|#(\d{1,8})|(amp|lt|gt|quot|apos));/g, (_, hex, dec, name) => (hex ? point(parseInt(hex, 16)) : dec ? point(Number(dec)) : ENTITY[name]));
// A tag's attributes by local name (text:style-name as style-name, xlink:href as href). A name starts where no name
// character comes before it: a start inside a run of them, scanned to its end each time, made the read a square in its length.
const attrsOf = (s) => Object.fromEntries([...s.matchAll(/(?<![\w.-])([\w.-]+:)?([\w.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)].map(([, , k, d, q]) => [k, decode(d ?? q)]));
const safeHref = (href) => (/^(?:https?:|mailto:)/i.test(href ?? '') ? href.trim() : null);
const px = (v) => {
  const m = /^([\d.]+)(in|cm|mm|pt|pc|px)$/.exec(v ?? '');
  return m ? Math.round(Number(m[1]) * PX[m[2]]) : 0;
};

/** Each token of `xml`, { text } or { close, name, a, self }, its bytes and TAG_WORK spent on `meter` first; none once it is over. Linear: each step looks ahead with indexOf. */
function* tokens(xml, meter) {
  for (let i = 0; i < xml.length; ) {
    const lt = xml.indexOf('<', i);
    const end = lt < 0 ? xml.length : lt;
    if (!meter.spend(end - i + TAG_WORK)) return;
    if (end > i) yield { text: decode(xml.slice(i, end)) };
    if (lt < 0) return;
    if (/^<!(?:DOCTYPE|ENTITY)/.test(xml.slice(lt, lt + 9))) throw new Error('it has a DOCTYPE; OpenDocument has none, and its entities are never read');
    const close = xml.startsWith('<!--', lt) ? '-->' : xml.startsWith('<![CDATA[', lt) ? ']]>' : xml.startsWith('<?', lt) ? '?>' : '>';
    const stop = xml.indexOf(close, lt + 1);
    if (stop < 0) throw new Error('a tag is not closed');
    i = stop + close.length;
    if (!meter.spend(i - lt)) return;
    if (close === ']]>') yield { text: xml.slice(lt + 9, stop) };
    if (close !== '>') continue;
    const m = /^<(\/?)([\w.-]+(?::[\w.-]+)?)([^]*?)(\/?)$/.exec(xml.slice(lt, stop));
    if (!m) throw new Error('a tag is not well-formed');
    yield { close: m[1] === '/', name: m[2], a: m[3], self: m[4] === '/' };
  }
}

// Text pieces as inline nodes: neighbours with the same marks joined; raised and lowered text marked sup and sub, or code, innermost, then strike, underline, italic, bold; links around them.
function inline(pieces) {
  const keys = ['bold', 'italic', 'underline', 'strike', 'code', 'href', 'raised'];
  const joined = [];
  for (const piece of pieces) {
    const p = piece.raised && !piece.text.trim() ? { ...piece, raised: undefined } : piece;
    if (joined.length && keys.every((k) => (joined.at(-1)[k] || false) === (p[k] || false))) joined.at(-1).text += p.text;
    else if (p.text) joined.push({ ...p });
  }
  if (joined.length) joined[0].text = joined[0].text.trimStart();
  if (joined.length) joined.at(-1).text = joined.at(-1).text.trimEnd();
  const out = [];
  for (const p of joined.filter((x) => x.text)) {
    let node = p.raised ? { type: 'text', value: p.text, marks: p.code ? ['code', p.raised] : [p.raised] } : p.code ? { type: 'code', value: p.text } : { type: 'text', value: p.text };
    for (const [mark, type] of [['strike', 'strikethrough'], ['underline', 'underline'], ['italic', 'em'], ['bold', 'strong']]) if (p[mark]) node = { type, children: [node] };
    if (p.href && out.at(-1)?.type === 'link' && out.at(-1).href === p.href) out.at(-1).children.push(node);
    else out.push(p.href ? { type: 'link', href: p.href, children: [node] } : node);
  }
  return out;
}

// A style's marks, and whether it is (or comes from) Title, a quote's or a code style, following its parents.
function styleOf(ctx, name) {
  const marks = {};
  let title = false;
  let quote = false;
  let code = null;
  const chain = [];
  // A style the file names and does not define still says what it is by its name.
  for (let id = name; id !== undefined && chain.length < 10; id = chain[0].parent) chain.unshift(ctx.styles.get(id) ?? { name: id, marks: {} });
  for (const s of chain) {
    Object.assign(marks, s.marks);
    const said = (s.display ?? s.name ?? '').replaceAll('_20_', ' ');
    title ||= /^title$/i.test(said);
    quote ||= QUOTE_STYLE.test(said);
    if (CODE_STYLE.test(said)) code = said.toLowerCase();
    if (/^(?:source[ _]text|code|verbatim|teletype)/i.test(s.display ?? s.name)) marks.code = true;
  }
  return { marks, title, quote, code };
}

// What a style:text-properties sets: only the marks it names.
function textMarks(a, fonts) {
  const marks = {};
  if (a['font-weight']) marks.bold = /^(?:bold|[6-9]00)$/.test(a['font-weight']);
  if (a['font-style']) marks.italic = /^(?:italic|oblique)$/.test(a['font-style']);
  if (a['text-underline-style']) marks.underline = a['text-underline-style'] !== 'none';
  if (a['text-line-through-style']) marks.strike = a['text-line-through-style'] !== 'none';
  // "super 58%", "sub 58%", or how far it is moved: "33% 58%", "-33% 58%"; "0% 100%" is neither.
  const moved = /^\s*(?:(super)|(sub)|(-?)([\d.]+)%)/.exec(a['text-position'] ?? '');
  if (moved) marks.raised = moved[1] ? 'sup' : moved[2] ? 'sub' : !Number(moved[4]) ? undefined : moved[3] ? 'sub' : 'sup';
  const font = a['font-name'] ?? a['font-family'];
  if (font) marks.code = fonts.get(font) ?? MONO.test(font);
  return marks;
}

// Kinds read without a notice: wrappers, markers and declarations that hold no words of their own.
const QUIET = new Set(['office:document-content', 'office:document-styles', 'office:font-face-decls', 'office:styles', 'office:automatic-styles', 'office:master-styles', 'office:body', 'office:text', 'text:section', 'text:bookmark', 'text:bookmark-start', 'text:bookmark-end', 'text:soft-page-break', 'text:list-header', 'text:note-body', 'table:table-column', 'table:table-columns', 'table:table-header-columns', 'table:table-rows', 'text:reference-mark', 'text:reference-mark-start', 'text:reference-mark-end', 'draw:text-box', 'office:scripts']);
// Kinds whose words are not the document's: left out whole.
const SKIP = { 'office:annotation': 'a comment', 'office:annotation-end': null, 'text:tracked-changes': 'tracked changes (deleted words)', 'text:note-citation': null, 'text:sequence-decls': null, 'text:variable-decls': null, 'text:user-field-decls': null, 'office:forms': null, 'office:event-listeners': null };

/** Read one part's tokens into `ctx`: styles anywhere, blocks only under office:text. */
function readPart(xml, ctx) {
  const stack = [];
  for (const t of tokens(xml, ctx.meter)) {
    const top = stack.at(-1);
    if (t.text !== undefined) {
      if (ctx.skip) continue;
      if (ctx.alt) ctx.alt.alt += t.text;
      else if (ctx.para) ctx.para.pieces.push({ ...(top?.around ?? {}), text: t.text.replace(/[ \t\r\n]+/g, ' ') });
      continue;
    }
    if (t.close) {
      const f = stack.pop();
      if (f?.name !== t.name) throw new Error(`a closing tag closes ${f ? 'another tag than the open one' : 'no open tag'}`);
      f.done?.();
      continue;
    }
    const a = attrsOf(t.a);
    const f = { name: t.name, around: top?.around ?? {} };
    stack.push(f);
    open(t.name, a, f, ctx);
    if (t.self) stack.pop().done?.();
  }
  if (!ctx.meter.over && stack.length) throw new Error('a tag is not closed');
}

// What opening element `name` with attributes `a` does; `f.done` what its close does. ctx.* each restored on close.
function open(name, a, f, ctx) {
  const after = (fn) => {
    const then = f.done;
    f.done = () => {
      then?.();
      fn();
    };
  };
  const keep = (key, value) => {
    const was = ctx[key];
    ctx[key] = value;
    after(() => (ctx[key] = was));
  };
  if (ctx.skip || name in SKIP) {
    if (!ctx.skip && SKIP[name]) ctx.drop(SKIP[name]);
    return keep('skip', true);
  }
  if (name === 'style:font-face') return void ctx.fonts.set(a.name, a['font-pitch'] === 'fixed' || MONO.test(a['font-family'] ?? a.name ?? ''));
  if (name === 'style:style') return keep('style', ctx.styles.set(a.name, { name: a.name, display: a['display-name'], parent: a['parent-style-name'], marks: {} }).get(a.name));
  if (name === 'style:text-properties') return void (ctx.style && Object.assign(ctx.style.marks, textMarks(a, ctx.fonts)));
  if (name === 'text:list-style') return keep('listStyle', ctx.listStyles.set(a.name, new Map()).get(a.name));
  if (name === 'text:list-level-style-number' || name === 'text:list-level-style-bullet') return void ctx.listStyle?.set(a.level, { ordered: name.endsWith('number'), start: Number(a['start-value'] ?? 1), box: boxBullet(a['bullet-char']) });
  if (name === 'office:text') return keep('body', true);
  if (!ctx.body) return;
  const place = (block) => (ctx.item ? (ctx.item.children ??= []) : ctx.blocks).push(block);
  const flush = () => {
    if (!ctx.item && !ctx.cell && !ctx.note) for (const image of ctx.pending.splice(0)) ctx.blocks.push(image);
  };
  if (name === 'text:p' || name === 'text:h') {
    const para = { pieces: [], style: a['style-name'] };
    keep('para', para);
    countItem(ctx);
    after(() => {
      finish(name === 'text:h' ? Math.min(Math.max(Number(a['outline-level']) || 1, 1), 6) : 0, para, ctx, place);
      flush();
    });
  } else if (name === 'text:span') f.around = { ...f.around, ...styleOf(ctx, a['style-name']).marks };
  else if (name === 'text:a') {
    const href = safeHref(a.href);
    if (!href) ctx.drop('a link that is not http, https or mailto (its words kept)');
    if (href) f.around = { ...f.around, href };
  } else if (name === 'text:s') ctx.para?.pieces.push({ ...f.around, kept: true, text: ' '.repeat(Math.min(Number(a.c) || 1, 64)) });
  else if (name === 'text:tab') ctx.para?.pieces.push({ ...f.around, kept: true, text: '\t' });
  else if (name === 'text:line-break') ctx.para?.pieces.push({ ...f.around, kept: true, text: '\n' });
  else if (name === 'text:note') {
    const note = { text: '' };
    ctx.notes.push(note);
    ctx.para?.pieces.push({ text: `[${ctx.notes.length}]` });
    keep('note', note);
    keep('para', null);
  } else if (name === 'text:list') {
    if (ctx.note) return;
    // Lists nest one less deep than blocks may, so an item's table or image still fits; deeper ones keep their items in the list above.
    if (ctx.lists.length >= MAX_DEPTH - 1) return void (ctx.cell || ctx.drop(`a list nested more than ${MAX_DEPTH - 1} deep (its items kept in the list above)`));
    const style = a['style-name'] ?? ctx.lists.at(-1)?.style;
    const { ordered, start, box } = ctx.listStyles.get(style)?.get(String(Math.min(ctx.lists.length + 1, 10))) ?? {};
    const list = { type: 'list', ...(ordered ? { ordered: true } : {}), items: [] };
    // A cell keeps the words of its lists; they are counted, for a list after the table that goes on from one of them.
    if (!ctx.cell) place(list);
    const level = ctx.lists.length;
    const goesOn = a['continue-numbering'] === 'true';
    let numbers = ctx.lists.at(-1)?.numbers;
    if (level) {
      if (goesOn) numbers.now[level] = numbers.last[level];
    } else {
      numbers = ctx.listIds.get(a['continue-list']) ?? (goesOn && ctx.lastList && ctx.lastList.style === style ? ctx.lastList.numbers : { now: [], last: [] });
      ctx.lastList = { style, numbers };
    }
    if (a.id) ctx.listIds.set(a.id, numbers);
    keep('lists', [...ctx.lists, { list, style, numbers, start: Number.isInteger(start) ? start : 1, box }]);
    keep('item', null);
    after(flush);
  } else if (name === 'text:list-item' && ctx.lists.length && !ctx.note) {
    const item = { content: [] };
    if (/^\d{1,9}$/.test(a['start-value'] ?? '')) ctx.starts.set(item, Number(a['start-value']));
    ctx.lists.at(-1).list.items.push(item);
    keep('item', item);
  } else if (name === 'table:table' && !ctx.cell) {
    const table = { rows: [], head: false };
    keep('table', table);
    after(() => {
      const width = table.rows.reduce((n, r) => Math.max(n, r.cells.length), 0);
      if (width && ctx.meter.spend(width * table.rows.length * CELL_WORK)) {
        const pad = (r) => [...r.cells, ...Array.from({ length: width - r.cells.length }, () => [])];
        const heads = table.rows.filter((r) => r.head);
        const rows = [...heads.slice(1), ...table.rows.filter((r) => !r.head)].map(pad);
        place(heads.length ? { type: 'table', head: pad(heads[0]), rows } : { type: 'table', rows });
      }
      flush();
    });
  } else if (name === 'table:table-header-rows' && ctx.table && !ctx.cell) keep('head', true);
  else if (name === 'table:table-row' && ctx.table && !ctx.cell) ctx.table.rows.push({ head: !!ctx.head, cells: [] });
  else if ((name === 'table:table-cell' || name === 'table:covered-table-cell') && ctx.table && !ctx.cell) {
    const cells = ctx.table.rows.at(-1)?.cells;
    const content = [];
    cells?.push(content);
    // A repeated cell's copies (empty ones, as an editor writes them), each charged as a cell first.
    const more = Math.min(Number(a['number-columns-repeated']) || 1, 64) - 1;
    if (cells && more > 0 && ctx.meter.spend(more * CELL_WORK)) for (let n = 0; n < more; n++) cells.push([]);
    keep('cell', content);
    keep('lists', []);
    keep('item', null);
  } else if (name === 'draw:frame') {
    const frame = { alt: '', image: undefined, width: px(a.width), height: px(a.height) };
    keep('frame', frame);
    after(() => picture(frame, ctx));
  } else if (name === 'draw:image' && ctx.frame) ctx.frame.image = a.href ?? '';
  else if (name === 'svg:desc' || name === 'svg:title') {
    // A frame's description is its alt, else its title; elsewhere, or a title after a description, no words of the doc.
    if (!ctx.frame || (name === 'svg:title' && ctx.frame.alt)) return keep('skip', true);
    ctx.frame.alt = '';
    keep('alt', ctx.frame);
  } else if (!QUIET.has(name) && !name.startsWith('table:') && !name.startsWith('text:list')) ctx.drop(`a ${name} element (its words kept)`);
}

// Count the open item at its first paragraph, an empty one too, as LibreOffice numbers them: its own start-value, else
// the number after the last one at its level, else its list's start. The levels under it start again.
function countItem(ctx) {
  const { item } = ctx;
  const open = ctx.lists.at(-1);
  if (!item || !open || ctx.note || ctx.numbers.has(item)) return;
  const { now, last } = open.numbers;
  const level = ctx.lists.length - 1;
  const n = ctx.starts.get(item) ?? (now[level] === undefined ? open.start : now[level] + 1);
  now.length = level;
  now[level] = last[level] = n;
  ctx.numbers.set(item, n);
  if (ctx.cell && open.list.ordered) ctx.drop('a list number in a table cell');
}

// A line of a list that starts with a checkbox, or whose bullet is one: kept with and without the box until all the list's items are known.
function noteCheck(list, item, check, ctx) {
  if (!ctx.checks.has(list)) ctx.checks.set(list, []);
  ctx.checks.get(list).push({ item, ...check });
}

// A paragraph of a code style as a code block. Preformatted Text has a paragraph for each line, so its lines
// next to each other are one block, the empty ones between them too; a Code paragraph is a whole block.
function code(style, para, words, ctx) {
  const first = para.pieces.find((p) => p.text);
  const raw = para.pieces.map((p) => (p === first && !p.kept ? plainWords(p).trimStart() : plainWords(p))).join('');
  const open = ctx.code && ctx.blocks.at(-1) === ctx.code.block && !ctx.pending.length ? ctx.code : null;
  if (!words) return void open?.gap.push(raw);
  if (open && style !== 'code') {
    open.block.value += `${open.gap.map((line) => `\n${line}`).join('')}\n${raw}`;
    open.gap = [];
    return;
  }
  const block = { type: 'code', value: raw };
  ctx.blocks.push(block);
  ctx.code = style === 'code' ? null : { block, gap: [] };
}

// A closed paragraph (level 0) or heading: a note's words, a cell's line, an item's content, the title, or a block.
function finish(level, para, ctx, place) {
  const words = para.pieces.map(plainWords).join('').replace(/\s+/g, ' ').trim();
  const own = !level && !ctx.note && !ctx.cell && !ctx.item;
  const style = own ? styleOf(ctx, para.style) : {};
  if (own && style.code && !para.pieces.some((p) => p.href)) return code(style.code, para, words, ctx);
  if (!ctx.note && !ctx.cell) ctx.code = null;
  if (!words) return;
  const content = inline(para.pieces);
  const check = level || ctx.note || ctx.cell || ctx.item?.content.length ? null : boxed(para.pieces);
  if (ctx.note) ctx.note.text += (ctx.note.text ? ' ' : '') + words;
  else if (ctx.cell || ctx.item) {
    // A cell's or an item's later paragraphs go on a line of their own.
    const into = ctx.cell ?? ctx.item.content;
    const open = ctx.lists.at(-1);
    if (check) check.content = inline(check.pieces);
    const box = check ?? (!ctx.cell && !into.length && open.box ? { checked: open.box.checked, content } : null);
    if (box) noteCheck(open.list, ctx.item, { checked: box.checked, whole: content.length, bare: box.content }, ctx);
    for (const node of into.length ? [{ type: 'text', value: '\n' }].concat(content) : content) into.push(node);
  }
  else if (!level && ctx.title === undefined && style.title) ctx.title = words;
  else if (check) {
    // Lines that start with a checkbox, in no list of their own, are one.
    const last = ctx.blocks.at(-1);
    const list = last && last === ctx.boxes && !ctx.pending.length ? last : (ctx.boxes = { type: 'list', items: [] });
    if (list !== last) ctx.blocks.push(list);
    const item = { content };
    list.items.push(item);
    noteCheck(list, item, { checked: check.checked, whole: content.length, bare: inline(check.pieces) }, ctx);
  }
  else place(level ? { type: 'heading', level, content } : { type: style.quote ? 'blockquote' : 'paragraph', content });
}

// The blocks with lists of no items and items of no words taken out, as empty or cut list markup leaves them. A numbered
// list is cut where its numbers jump, and an item of a numbered list that is only the list in it (how a sub-list goes on
// after other words) has no number: its list goes into the item before it, or stands alone. Lists nest less than MAX_DEPTH deep.
function prune(blocks, numbers) {
  const out = [];
  for (const b of blocks) {
    if (b.type !== 'list') {
      out.push(b);
      continue;
    }
    const { items } = b;
    let list = null;
    let last;
    for (const item of items) {
      if (item.children) item.children = prune(item.children, numbers);
      if (!item.children?.length) delete item.children;
      if (!item.content.length && !item.children) continue;
      const n = numbers.get(item);
      if (b.ordered && n === undefined && !item.content.length) {
        const into = list ? (list.items.at(-1).children ??= []) : out;
        for (const child of item.children) into.push(child);
        continue;
      }
      if (!list || (b.ordered && n !== undefined && n !== last + 1)) {
        list = b.ordered ? { type: 'list', ordered: true, ...(n !== undefined && n !== 1 ? { start: n } : {}) } : b;
        list.items = [];
        out.push(list);
      }
      list.items.push(item);
      last = n ?? last + 1;
    }
  }
  return out;
}

// A frame's picture from the zip's Pictures/ as an image block, after the block it sits in; else a notice.
function picture(frame, ctx) {
  if (frame.image === undefined) return ctx.drop('a drawing or embedded object (its words kept)');
  const file = frame.image.replace(/^\.\//, '');
  const data = IMAGE.test(file) ? ctx.files.get(file) : undefined;
  if (!data) return ctx.drop('an image that is not a png, jpeg, gif or webp in the file');
  if (!ctx.images.has(file)) {
    const taken = new Set([...ctx.images.values()].map((i) => i.name));
    let name = `${ctx.stem}-images/${path.posix.basename(file)}`;
    for (let n = 2; taken.has(name); n++) name = `${ctx.stem}-images/${n}-${path.posix.basename(file)}`;
    ctx.images.set(file, { name, data });
  }
  const alt = frame.alt.replace(/\s+/g, ' ').trim();
  ctx.pending.push({ type: 'image', src: `./${ctx.images.get(file).name}`, ...(alt ? { alt } : {}), ...(frame.width && frame.height ? { width: frame.width, height: frame.height } : {}) });
}

// meta.xml's title, creator, language, dates and keywords.
function readMeta(xml, meter) {
  const got = {};
  let at = null;
  for (const t of tokens(xml ?? '', meter)) {
    if (t.text !== undefined) {
      if (at) got[at].push(`${got[at].pop()}${t.text}`);
    } else if (t.close || t.self) at = null;
    else (got[(at = t.name)] ??= []).push('');
  }
  const said = (k) => got[k]?.map((v) => v.trim()).filter(Boolean).join(', ') || undefined;
  const meta = { author: said('dc:creator') ?? said('meta:initial-creator'), lang: said('dc:language'), date: said('meta:creation-date') ?? said('dc:date'), updated: said('meta:creation-date') && said('dc:date'), tags: said('meta:keyword') };
  return { title: said('dc:title'), meta: Object.fromEntries(Object.entries(meta).filter(([, v]) => v)) };
}

/**
 * OpenDocument Text `bytes` as { doc, notices, pictures } or { error }: pictures [{ name, data }] its images from
 * Pictures/, each named `<stem>-images/<file>`. Notices name, by kind and count, what was left out; past the work
 * budget (`limits`, or a meter) the rest of the file is left out with one notice.
 */
export function readOdt(bytes, { stem = 'doc', limits } = {}) {
  let files;
  try {
    files = new Map(unzip(bytes).map((e) => [e.name, e.data]));
  } catch (error) {
    return { error: error.message };
  }
  const text = (name) => files.get(name)?.toString('utf8').replace(/^\ufeff/, '');
  if (text('content.xml') === undefined) return { error: 'not an OpenDocument file: it has no content.xml' };
  const dropped = new Map();
  const meter = meterFor(limits);
  const ctx = { files, stem, meter, blocks: [], pending: [], notes: [], lists: [], listIds: new Map(), numbers: new Map(), starts: new Map(), checks: new Map(), styles: new Map(), fonts: new Map(), listStyles: new Map(), images: new Map(), title: undefined, drop: (what) => dropped.set(what, (dropped.get(what) ?? 0) + 1) };
  let part;
  let meta;
  try {
    for (part of ['styles.xml', 'content.xml']) readPart(text(part) ?? '', ctx);
    part = 'meta.xml';
    meta = readMeta(text(part), meter);
  } catch (error) {
    return { error: `${part}: ${error.message}` };
  }
  for (const got of ctx.checks.values()) for (const check of got) check.content = [].concat(check.bare, check.item.content.slice(check.whole));
  const blocks = prune(ctx.blocks.concat(ctx.pending), ctx.numbers);
  makeChecklists(ctx.checks);
  if (ctx.notes.length) blocks.push({ type: 'footnote', notes: ctx.notes });
  const notices = [...dropped].map(([what, count]) => ({ code: 'odt_left_out', path: '/blocks', count, fix: `${count} × ${what} left out` }));
  if (meter.over) notices.push({ code: meter.limits.notice, rule: 'budget', path: `/blocks/${blocks.length}`, fix: "the file passed the import's work budget: the rest of it was left out; split it" });
  const title = ctx.title ?? meta.title;
  const doc = importMeta({ ...(title ? { title } : {}), ...(Object.keys(meta.meta).length ? { meta: meta.meta } : {}), blocks });
  return { doc, notices, pictures: [...ctx.images.values()] };
}

/** `import file.odt -o doc.json`: write the doc and its images beside it; 0, or 2 when the file cannot be read or written. */
export function runOdt(file, output, opts, io) {
  if (output === undefined) throw new UsageError('importing an OpenDocument file needs -o naming the doc to write');
  if (opts.check || opts.report) throw new UsageError(`${opts.check ? '--check' : '--report'} does not read an OpenDocument file`);
  if (sameFile(file, output)) throw new UsageError('-o would overwrite the input file');
  const fail = (said, error, extra = {}) => {
    if (opts.json) io.stdout(jsonText({ ok: false, file: shown(file), ...extra, error }));
    else io.stderr(`${said}: ${error.message}\n`);
    return 2;
  };
  let got;
  try {
    got = readOdt(fs.readFileSync(file), { stem: path.basename(output, path.extname(output)) });
  } catch (error) {
    return fail(shown(file), { kind: 'read', message: readWords(error) });
  }
  if (got.error) return fail(shown(file), { kind: 'read', message: got.error });
  const { doc, notices } = opts.ids ? withIds(got.doc, got.notices) : got;
  try {
    fs.writeFileSync(output, jsonText(doc));
  } catch (error) {
    return fail(shown(output), { kind: 'write', message: `cannot write: ${writeWords(error)}` }, { output: shown(output) });
  }
  const error = writeDataImages(got.pictures, path.dirname(output));
  if (error) return fail(shown(output), error, { output: shown(output) });
  if (opts.json) io.stdout(jsonText({ ok: true, file: shown(file), output: shown(output), notices }));
  else if (notices.length) io.stderr(notices.map((n) => `${shown(file)}: ${n.code} at ${n.path}${n.fix ? `: ${n.fix}` : ''}\n`).join(''));
  return 0;
}
