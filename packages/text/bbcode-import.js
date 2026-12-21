// SPDX-License-Identifier: Apache-2.0
// fromBBCode: a forum post in BBCode (phpBB, vBulletin, XenForo, Steam) as a doc, the reader toBBCode
// (bbcode.js) lacks. One pass over the text reads its tags, whatever their case:
//   [h1] to [h3]; a line that is only [b]…[/b], in [size=N] or not   a heading, by size
//   a zero-width space, then a line all in bold    a paragraph, as toBBCode writes one; the space dropped
//   [b] [i] [u] [s] [strike] [code], [sup] [sub]   strong, em, underline, strikethrough, code; sup and sub as marks
//   [url=x]words[/url], [url]x[/url]               a link, its address kept when safeUrl keeps it
//   [list] [list=1] [olist] with [*] items         lists, nested
//   [quote], [quote="name"], [quote=name;id]       a blockquote, the name its cite (a quote in a quote is read before it)
//   a last line "— name" in a quote with no name   its cite, as toBBCode writes one
//   [code] or [code=lang] on its own               a code block
//   [table] [tr] [th] [td]                         a table, a first row of [th] its head
//   [img]x[/img]                                   an image, its address kept when safeImageUrl keeps it, never fetched
//   [spoiler], [spoiler=title]; [hr]               an expandable; a divider
// [color], [font], [size] and any other tag are left out, their words kept, with one notice per kind.
// A tag left open closes at its parent's end. Every tag and run of text is charged its length times the
// number of open tags on the import's work meter (import-work.js), each table cell CELL_WORK more; where
// the work passes the budget the rest keeps its words as one paragraph, with the budget notice.

import { MAX_DEPTH } from '@portable-doc/validate';
import { CELL_WORK, budgetNotice, meterFor } from './import-work.js';
import { safeImageUrl, safeUrl } from './util.js';

// A tag: [name], [name=value] or [/name]. Name and value are capped and the value is read once, never
// backtracked into (the lookahead), so a try that fails costs at most TRY characters. The value's cap
// holds a [url=address] as long as a browser's address bar takes (2,048), which toBBCode writes whole.
const TAG = /\[(\/?)([a-z][a-z0-9]{0,15}|\*)(?:=(?=([^[\]\n]{0,2048}))\3)?\]/iy;
const TRY = 2072;
// What a try that fails read: up to the next [, ] or line end, as the value stops there.
const SPAN = /[^[\]\n]{0,2072}/y;
const ANY_TAG = /\[\/?(?:[a-z][a-z0-9]{0,15}|\*)(?:=(?=([^[\]\n]{0,2048}))\1)?\]/gi;
const MARKS = { b: 'b', i: 'i', u: 'u', s: 's', strike: 's', sup: 'sup', sub: 'sub' };
const WRAPS = [['s', 'strikethrough'], ['u', 'underline'], ['i', 'em'], ['b', 'strong']];
const ZWSP = '\u200b'; // toBBCode writes one after a [ of the text, so no forum reads it as a tag
const isList = (b) => b.name === 'list' || b.name === 'olist';
const unquote = (v) => v.replace(/^"|"$/g, '').trim();

// A [size=N] as a heading level: phpBB's percents (200, 150, 120), vBulletin's 1 to 7; bold alone is 4.
function levelOf(size) {
  if (size === null) return 4;
  const pc = size <= 7 ? [0, 50, 85, 100, 120, 150, 200, 300][Math.max(0, Math.round(size))] : size;
  return pc >= 180 ? 1 : pc >= 140 ? 2 : pc >= 110 ? 3 : 4;
}
// A quote's name: "Ana", Ana;123 or Ana post_id=1 time=2 (phpBB 3.2) as Ana.
const nameOf = (v) => (v.startsWith('"') ? v.slice(1).split('"')[0] : v.split(';')[0].replace(/\s+\w+=.*$/, '')).trim();
const same = (a, b) => !a.code && !b.code && a.href === b.href && a.sup === b.sup && a.sub === b.sub && WRAPS.every(([k]) => a[k] === b[k]);

// A quote's last line "— name", in plain text at a line's start, which toBBCode writes for a cite: taken
// off the quote's words as its cite.
function citeLine(quote) {
  const nodes = quote.content;
  const last = nodes.at(-1);
  if (last?.type !== 'text' || last.marks) return;
  const k = last.value.lastIndexOf('\n');
  const tail = last.value.slice(k + 1);
  const before = nodes.at(-2);
  const lineStart = k >= 0 || nodes.length === 1 || (before?.type === 'text' && !before.marks && before.value.endsWith('\n'));
  if (!lineStart || !tail.startsWith('— ') || !tail.slice(2).trim()) return;
  quote.cite = tail.slice(2).trim();
  last.value = last.value.slice(0, Math.max(k, 0));
  // What the line leaves: no empty text, nor a line end at the quote's end.
  while (nodes.at(-1)?.type === 'text' && !nodes.at(-1).marks && !nodes.at(-1).value.trim()) nodes.pop();
  if (nodes.at(-1)?.type === 'text') nodes.at(-1).value = nodes.at(-1).value.trimEnd();
}

// Pieces of text as inline nodes: neighbours with the same marks joined, marks around the text, links
// around them; with `heading`, bold is left off (the heading is the bold).
function inline(pieces, heading = false) {
  const joined = [];
  for (const p of pieces) {
    if (joined.length && same(joined.at(-1), p)) joined.at(-1).text += p.text;
    else joined.push({ ...p });
  }
  if (joined.length) joined[0].text = joined[0].text.trimStart();
  if (joined.length) joined.at(-1).text = joined.at(-1).text.trimEnd();
  const out = [];
  for (const p of joined.filter((x) => x.text)) {
    let node = p.code ? { type: 'code', value: p.text } : { type: 'text', value: p.text, ...(p.sup || p.sub ? { marks: [p.sup ? 'sup' : 'sub'] } : {}) };
    for (const [k, type] of WRAPS) if (p[k] && !(heading && k === 'b')) node = { type, children: [node] };
    const last = out.at(-1);
    if (p.href && last?.type === 'link' && last.href === p.href) last.children.push(node);
    else out.push(p.href ? { type: 'link', href: p.href, children: [node] } : node);
  }
  return out;
}

/**
 * A BBCode post's text as { doc, notices }, read by the rules above. `limits` are the import's
 * (importLimits), or the meter of an import already under way. Never throws.
 */
export function fromBBCode(text, limits) {
  const meter = meterFor(limits);
  const src = (typeof text === 'string' ? text : '').replace(/\r\n?/g, '\n');
  const blocks = [];
  const notices = [];
  const root = { name: 'root', blocks };
  root.home = root;
  const stack = []; // every open tag
  const boxes = [root]; // the open tags that hold blocks, rows or cells
  const on = { b: 0, i: 0, u: 0, s: 0, sup: 0, sub: 0, href: null, size: null };
  const kinds = new Map(); // each kind of tag left out, its notice
  const ends = {}; // where each raw tag's next end is, so no search runs twice over the same text
  let para = { pieces: [], level: 0 };
  let line = 1;
  let blank = true; // the line so far holds no words
  let held = 0; // open lists and spoilers, each a block level

  const box = () => boxes.at(-1);
  const inCell = () => box().name === 'td' || box().name === 'th';
  // Where a block goes: the open item of a list, else its box's blocks (a quote's or table's are its parent's).
  const sink = () => {
    const h = box().home;
    if (!isList(h)) return h.blocks;
    if (!h.item) h.block.items.push((h.item = { content: [] }));
    return (h.item.children ??= []);
  };
  const piece = (s, extra = {}) => {
    para.pieces.push({ text: s, b: on.b > 0, i: on.i > 0, u: on.u > 0, s: on.s > 0, sup: on.sup > 0, sub: on.sub > 0, href: on.href, size: on.size, ...extra });
    if (/\S/.test(s)) {
      blank = false;
      para.worded = true; // the paragraph has words: kept as it grows, so no test reads its pieces again
      para.words = (para.words ?? 0) + 1;
    }
  };
  // A line all in bold, one size, at the top or in a spoiler: a heading. In a [size=] of a level 1 to 3
  // heading it may hold a link or code, as toBBCode writes a heading's; elsewhere it may not, so a bold
  // link alone, or in a smaller size, stays a link.
  const allBold = (words) => {
    const sized = words[0]?.size != null && levelOf(words[0].size) <= 3;
    return words.length > 0 && words.every((p) => p.b && (sized || (!p.code && !p.href)) && p.size === words[0].size);
  };
  const boldLine = () => !para.lines && ['root', 'spoiler'].includes(box().name) && allBold(para.pieces.filter((p) => /\S/.test(p.text)));
  // toBBCode's zero-width space before a paragraph whose first line is all in bold, which says it is
  // no heading: its piece, or none. Only at the top of the post, where toBBCode writes it (in no
  // [quote], [list] or [spoiler]), and only a run of them as plain text at the line's very start,
  // right before the bold words. One space is dropped, and the lines under it stay in the paragraph.
  const marked = () => {
    if (para.lines || box().name !== 'root') return null;
    const first = para.pieces[0];
    if (!first || !/^\u200b+$/.test(first.text)) return null;
    if (first.b || first.i || first.u || first.s || first.sup || first.sub || first.code || first.href || first.size != null) return null;
    return allBold(para.pieces.slice(1).filter((p) => /\S/.test(p.text))) ? first : null;
  };
  const zwLead = () => {
    const first = para.pieces[0];
    if (!first || !/^\u200b+\s*$/.test(first.text)) return null;
    if (first.b || first.i || first.u || first.s || first.sup || first.sub || first.code || first.href || first.size != null) return null;
    return first;
  };
  const unmark = () => {
    const first = marked();
    if (first) first.text = first.text.replace(ZWSP, '');
    return first !== null;
  };
  function endPara() {
    const bold = !para.level && !unmark() && boldLine();
    const level = para.level || (bold ? levelOf(para.pieces.find((p) => /\S/.test(p.text)).size) : 0);
    const content = inline(para.pieces, bold);
    para = { pieces: [], level: 0 };
    if (!content.length) return;
    const top = box();
    const h = top.home;
    if (top.name === 'quote' && !level) {
      // A quote's paragraphs: one blockquote with the name on it; a block between them starts another.
      const into = sink();
      if (top.last && into.at(-1) === top.last) {
        top.last.content.push({ type: 'text', value: '\n' });
        for (const n of content) top.last.content.push(n);
      } else into.push((top.last = { type: 'blockquote', content, ...(top.cite ? { cite: top.cite } : {}) }));
      top.cite = '';
    } else if (isList(h) && !level && (!h.item || (!h.item.content.length && !h.item.children))) {
      if (h.item) h.item.content = content;
      else h.block.items.push((h.item = { content }));
    } else sink().push(level ? { type: 'heading', level, content } : { type: 'paragraph', content });
  }
  const put = (block) => {
    endPara();
    const into = sink();
    into.push(block);
    return into;
  };
  const dropped = (kind) => {
    const seen = kinds.get(kind);
    if (seen) return void (seen.count += 1);
    const notice = { code: 'markup_kept_as_text', importer: 'bbcode', path: `/blocks/${blocks.length}`, line, kind, count: 1, fix: `[${kind}] has no doc form here; its words are kept` };
    kinds.set(kind, notice);
    notices.push(notice);
  };
  const newline = () => {
    line++;
    if (inCell()) piece('\n');
    else if (blank || (!para.level && boldLine())) endPara();
    else {
      // A first line toBBCode marked as no heading: its space dropped, the paragraph goes on.
      if (!para.level) unmark();
      piece('\n');
      para.lines = true;
    }
    blank = true;
  };
  const words = (s) => {
    if (box().name === 'table' || box().name === 'tr') {
      if (!/\S/.test(s)) return void (line += s.split('\n').length - 1);
      openCell('td');
    }
    s.split('\n').forEach((l, k) => {
      if (k) newline();
      if (l) piece(l);
    });
  };
  function open(name, entry = {}, isBox = false) {
    entry.name = name;
    stack.push(entry);
    if (!isBox) return entry;
    if (name !== 'td' && name !== 'th') endPara();
    entry.box = true;
    entry.home ??= box().home;
    boxes.push(entry);
    return entry;
  }
  function openCell(name) {
    if (box().name === 'table') open('tr', { cells: [], head: true }, true);
    open(name, {}, true);
    meter.spend(CELL_WORK);
  }
  function close(entry) {
    if (entry.mark) on[entry.mark] -= 1;
    if (entry.name === 'url') on.href = entry.prev;
    if (entry.name === 'size') on.size = entry.prev;
    if (entry.heading) endPara();
    if (!entry.box) return;
    if (entry.name === 'td' || entry.name === 'th') {
      const row = boxes.at(-2);
      row.cells.push(inline(para.pieces));
      row.head &&= entry.name === 'th';
      para = { pieces: [], level: 0 };
    } else endPara();
    boxes.pop();
    if (entry.name === 'tr' && entry.cells.length) box().rows.push(entry);
    if (entry.name === 'quote' && entry.last && !entry.last.cite && sink().at(-1) === entry.last) citeLine(entry.last);
    if (entry.name === 'quote' && entry.cite) sink().push({ type: 'blockquote', content: [], cite: entry.cite });
    if (entry.name === 'table' && entry.rows.length) {
      const width = entry.rows.reduce((n, r) => Math.max(n, r.cells.length), 0);
      const pad = (r) => [...r.cells, ...Array.from({ length: width - r.cells.length }, () => [])];
      const [first, ...rest] = entry.rows;
      sink().push(first.head ? { type: 'table', head: pad(first), rows: rest.map(pad) } : { type: 'table', rows: entry.rows.map(pad) });
    }
    if (entry.block) {
      held -= 1;
      if (!(entry.block.items ?? entry.block.blocks).length && entry.into.at(-1) === entry.block) entry.into.pop();
    }
  }
  // [/name]: the nearest open [name] closes, with every tag opened after it; an inline tag's end does not reach past a box.
  const closeTag = (name) => {
    for (let k = stack.length - 1; k >= 0; k--) {
      const n = stack[k].name;
      if (n === name || (name === 'list' && n === 'olist') || (name === 's' && n === 'strike')) {
        while (stack.length > k) close(stack.pop());
        return;
      }
      if (stack[k].box && !['quote', 'list', 'olist', 'spoiler', 'table', 'tr', 'td', 'th'].includes(name)) return;
    }
  };
  // Text up to [/name] from `from`, and the index after that end (the text's end when there is none).
  const raw = (name, from) => {
    if (ends[name] === undefined || (ends[name] >= 0 && ends[name] < from)) {
      const re = new RegExp(`\\[/${name}\\]`, 'gi');
      re.lastIndex = from;
      ends[name] = re.exec(src)?.index ?? -1;
    }
    const to = ends[name] < 0 ? src.length : ends[name];
    return [src.slice(from, to).replaceAll(`[${ZWSP}`, '['), ends[name] < 0 ? to : to + name.length + 3];
  };

  // One tag at `end` (the index after it); gives where reading goes on, or -1 when the meter ran out.
  const tag = (m, end) => {
    const name = m[2].toLowerCase();
    const value = m[3] ?? '';
    const cell = inCell();
    if (m[1]) {
      if (name !== 'img' && name !== '*') closeTag(name);
    } else if (Object.hasOwn(MARKS, name)) {
      on[MARKS[name]] += 1;
      open(name, { mark: MARKS[name] });
    } else if (name === 'url' && value) {
      open('url', { prev: on.href });
      on.href = safeUrl(unquote(value)) ?? on.href;
    } else if (name === 'url' || name === 'img' || name === 'code') {
      const [body, after] = raw(name, end);
      if (!meter.spend((after - end) * (stack.length + 1))) return -1;
      // On a line of its own, but not on an item's [*] line: there it is the item's words.
      const lineEnd = /^[ \t]*(?:\n|$)/.test(src.slice(after, after + 200));
      const placed = !cell && !para.level && !(isList(box()) && box().starLine === line) && lineEnd;
      // toBBCode's zero-width space before a paragraph whose inline code would read as a code block:
      // a run of them, in no mark, is the paragraph's only word so far, on this same line. One is
      // dropped, and the code stays inline. A paragraph is tried once, so a long run is read once.
      if (name === 'code' && !value && !body.includes('\n') && placed && para.worded && para.words === 1 && !para.lines && !para.zwTried) {
        para.zwTried = true;
        const lead = zwLead();
        if (lead) lead.text = lead.text.replace(ZWSP, '');
      }
      const alone = placed && !para.worded;
      if (name === 'url') piece(body.trim(), { href: safeUrl(body.trim()) ?? on.href });
      else if (name === 'img' && !cell) {
        const at = safeImageUrl(body.trim());
        if (at) put({ type: 'image', src: at });
      } else if (name === 'code' && !cell && (value || body.includes('\n') || alone)) {
        put({ type: 'code', value: body.replace(/^\n|\n$/g, ''), ...(unquote(value) ? { lang: unquote(value).toLowerCase() } : {}) });
      } else piece(name === 'img' ? body.trim() : body.replace(/\s+/g, ' '), name === 'code' ? { code: true } : {});
      line += body.split('\n').length - 1;
      return after;
    } else if (/^h[1-3]$/.test(name) && !cell) {
      endPara();
      para.level = Number(name[1]);
      open(name, { heading: true });
    } else if (name === 'hr' && !cell) put({ type: 'divider' });
    else if (name === 'size') {
      open('size', { prev: on.size });
      const n = Number.parseFloat(unquote(value));
      on.size = Number.isFinite(n) ? n : null;
      // A size round words in bold may read as a heading; else the size is left out.
      if (!/^\s*\[b\]/i.test(src.slice(end, end + 8))) dropped('size');
    } else if (name === 'quote' && !cell) open('quote', { cite: nameOf(value) }, true);
    else if ((name === 'spoiler' || name === 'list' || name === 'olist') && !cell && held < MAX_DEPTH - 1) {
      const block = name === 'spoiler' ? { type: 'expandable', summary: unquote(value) || 'Spoiler', blocks: [] } : { type: 'list', ordered: name === 'olist' || /^[1aAiI]$/.test(unquote(value)), items: [] };
      held += 1;
      const entry = open(name, { block, into: put(block), item: null, blocks: block.blocks }, true);
      entry.home = entry;
    } else if (name === '*' && isList(box())) {
      endPara();
      box().item = null;
      box().starLine = line;
    } else if (name === 'table' && !cell) open('table', { rows: [] }, true);
    else if (name === 'tr' && (box().name === 'table' || box().name === 'tr' || cell)) {
      if (box().name !== 'table') closeTag('tr');
      open('tr', { cells: [], head: true }, true);
    } else if ((name === 'td' || name === 'th') && (box().name === 'table' || box().name === 'tr' || cell)) {
      if (cell) closeTag(box().name);
      openCell(name);
    } else if (name !== '*') {
      // [color], [font] and any tag with no doc form, or none here: left out, its words kept, its end matched.
      dropped(name);
      open(name);
    }
    return end;
  };

  let i = 0;
  while (i < src.length) {
    const at = src.indexOf('[', i);
    if (at !== i) {
      const to = at < 0 ? src.length : at;
      if (!meter.spend((to - i) * (stack.length + 1))) break;
      words(src.slice(i, to));
      i = to;
      continue;
    }
    TAG.lastIndex = i;
    const tried = /[a-z/*]/i.test(src[i + 1] ?? '');
    const m = tried ? TAG.exec(src) : null;
    SPAN.lastIndex = i + 1;
    if (!meter.spend((m ? m[0].length : tried ? Math.min(TRY, SPAN.exec(src)[0].length + 2) : 1) * (stack.length + 1))) break;
    if (m) {
      const next = tag(m, i + m[0].length);
      if (next < 0) break;
      i = next;
    } else {
      // A [ that opens no tag is text; toBBCode's zero-width space after it is dropped.
      words('[');
      i += src[i + 1] === ZWSP ? 2 : 1;
    }
  }
  const cut = i < src.length;
  while (stack.length) close(stack.pop());
  endPara();
  if (cut) {
    // Out of budget: the rest of the text, its words only, as one paragraph.
    const rest = src.slice(i).replace(ANY_TAG, ' ').replace(/\s+/g, ' ').trim();
    if (rest) blocks.push({ type: 'paragraph', content: [{ type: 'text', value: rest }] });
    notices.push(budgetNotice(meter, `/blocks/${rest ? blocks.length - 1 : blocks.length}`, line, (src.slice(i).match(/\n/g)?.length ?? 0) + 1));
  }
  return { doc: { blocks }, notices };
}
