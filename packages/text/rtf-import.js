// SPDX-License-Identifier: Apache-2.0
// fromRtf: an RTF file (WordPad, TextEdit, old Word) as a doc. One pass over the text reads its groups,
// control words and text:
//   \par, \line                  end a paragraph, break a line
//   \b \i \strike \ul (0 off)    strong, em, strikethrough and underline marks
//   \sN, \outlinelevelN          a paragraph in a style named heading 1 to 6, or at outline level 0 to 5, is a heading
//   {\pntext …} {\listtext …}    the paragraph is a list item (ordered when the marker is a number, starting at the first one's)
//   \trowd … \cell … \row        table rows, \trhdr a head row
//   {\field{\*\fldinst HYPERLINK "url"}{\fldrslt words}}   a link (the address kept, never fetched); an \ul and a \cfN
//                                  (N > 0) set together at the start of a group in the link's words, before any text, are
//                                  the link's look (toRtf and Word write {\ul\cf1 words}): the words keep the underline
//                                  of the groups round them, and gain none; an \ul on its own there is an underline
//   \chftn {\footnote …}           a [n] marker, the note's words in a footnote block at the end
//   \'hh, \uN (\ucN), \ansicpg   8-bit text in the code page, Unicode, and the fallback skipped after it
// \fonttbl, \colortbl, headers and footers and every \* destination are skipped; \stylesheet is read for
// style names and \info for title and author; \pict and \object are skipped with a notice. Anything else
// keeps its text. Every token is charged its length times the group depth on the import's work meter
// (import-work.js); where the work passes the budget the rest keeps its words as one paragraph, its escapes
// read as a full read reads them, with the budget's notice. Nothing is run, fetched or read but the text.

import { importMeta } from './import-meta.js';
import { budgetNotice, meterFor } from './import-work.js';
import { safeUrl } from './util.js';

/** The notice for a \pict or \object group left out: `kind`, and `count` of that kind. */
export const RTF_OBJECT_SKIPPED = 'rtf_object_skipped';

const SKIP = new Set(['fonttbl', 'colortbl', 'header', 'headerl', 'headerr', 'headerf', 'footer', 'footerl', 'footerr', 'footerf', 'pn', 'listtable', 'listoverridetable', 'revtbl', 'rsidtbl', 'generator', 'filetbl', 'xe', 'tc', 'nonshppict']);
// The words that shape paragraphs and tables: read in the body only, not inside a list marker, a title or a link's instruction.
const BODY = new Set(['par', 'line', 'pard', 's', 'outlinelevel', 'intbl', 'cell', 'row', 'trhdr']);
const CHARS = { tab: '\t', emdash: '—', endash: '–', bullet: '•', lquote: '‘', rquote: '’', ldblquote: '“', rdblquote: '”', emspace: '\u2003', enspace: '\u2002' };
const SYMBOLS = { '\\': '\\', '{': '{', '}': '}', '~': '\u00a0', _: '‑', '-': '' };
const PAGES = { 932: 'shift_jis', 936: 'gbk', 949: 'euc-kr', 950: 'big5', 10000: 'macintosh', 65001: 'utf-8' };
const LINK = /^\s*HYPERLINK\s+(?:\\l\s+"([^"]*)"|"([^"]*)"|(\S+))/i;
const isLetter = (c) => (c >= 65 && c <= 90) || (c >= 97 && c <= 122);
const isDigit = (c) => c >= 48 && c <= 57;
// A list marker's number, any count of digits (toRtf writes 12345. as readily as 3.), and a letter or roman one.
const NUMBERED = /^\s*\(?([0-9]+)[.)]/;
const LETTERED = /^\s*\(?[0-9a-z]{1,4}[.)]/i;

function decoderFor(page) {
  for (const label of [PAGES[page] ?? `windows-${page}`, 'windows-1252']) {
    try {
      return new TextDecoder(label);
    } catch {
      // not a code page TextDecoder knows: the next label
    }
  }
}

const same = (a, b) => a.b === b.b && a.i === b.i && a.s === b.s && a.u === b.u && a.href === b.href;

// Text pieces as inline nodes: neighbours with the same marks joined, marks around the text, links around them.
function inline(pieces) {
  const joined = [];
  for (const p of pieces) {
    if (joined.length && same(joined.at(-1), p)) joined.at(-1).text += p.text;
    else joined.push({ ...p });
  }
  if (joined.length) joined[0].text = joined[0].text.trimStart();
  if (joined.length) joined.at(-1).text = joined.at(-1).text.trimEnd();
  const out = [];
  for (const p of joined.filter((x) => x.text)) {
    let node = { type: 'text', value: p.text };
    for (const [mark, type] of [['s', 'strikethrough'], ['u', 'underline'], ['i', 'em'], ['b', 'strong']]) if (p[mark]) node = { type, children: [node] };
    const last = out.at(-1);
    if (p.href && last?.type === 'link' && last.href === p.href) last.children.push(node);
    else out.push(p.href ? { type: 'link', href: p.href, children: [node] } : node);
  }
  return out;
}

// One fallback unit after a \uN: a \'hh byte or a character that is not \ { or }.
const FALLBACK = String.raw`(?:\\'[0-9a-f]{2}|[^\\{}])`;

/**
 * The text past the budget as its words, in one linear pass: \uN as its character with its `uc` fallback units
 * left out (and the `skip` units a \uN before the cut still had), runs of \'hh decoded in the code page, \\ \{ \}
 * \~ and \tab \emdash … as what they write; any other control word, symbol or brace a space, and runs of
 * spaces, tabs and line ends one space (a no-break space kept).
 */
function restWords(text, uc, skip, decoder) {
  const units = (n) => `${FALLBACK}{0,${Math.min(n, 16)}}`;
  const rest = new RegExp(String.raw`\\u(-?\d{1,10}) ?${units(uc)}|((?:\\'[0-9a-f]{2})+)|\\([a-z]{1,32})(?:-?\d{1,10})? ?|\\([^a-z])|[{}]`, 'gi');
  return text
    .replace(new RegExp(`^${units(skip)}`, 'i'), '')
    .replace(rest, (_, u, hex, name, sym) => {
      if (u !== undefined) return String.fromCharCode(Number(u) < 0 ? Number(u) + 65536 : Number(u) & 0xffff);
      if (hex !== undefined) return decoder.decode(Uint8Array.from(hex.match(/[0-9a-f]{2}/gi), (h) => parseInt(h, 16)));
      if (name !== undefined) return Object.hasOwn(CHARS, name) ? CHARS[name] : ' ';
      if (sym !== undefined) return Object.hasOwn(SYMBOLS, sym) ? SYMBOLS[sym] : ' ';
      return ' ';
    })
    .replace(/[ \t\n\r\f\v]+/g, ' ')
    .trimEnd();
}

/**
 * An RTF file's text as { doc, notices }, read by the rules above. `limits` are the import's
 * (importLimits), or the meter of an import already under way. Never throws.
 */
export function fromRtf(text, limits) {
  const meter = meterFor(limits);
  const src = typeof text === 'string' ? text : '';
  const blocks = [];
  const notices = [];
  const info = {};
  const notes = []; // each {\footnote}'s words, in the order they come
  const styles = new Map(); // \sN → { name, outline }
  const stack = [];
  // Per group, never inherited: ulHere, cfHere, an \ul or a \cfN (N > 0) set in this group before its first text;
  // texted, text read in this group; uOuter, the underline the group opened with, what a link's look leaves.
  let st = { b: false, i: false, s: false, u: false, href: null, dest: 'body', uc: 1, field: null, fresh: false, star: false, entry: null, ulHere: false, cfHere: false, texted: false, uOuter: false };
  let para = { pieces: [], style: 0, outline: null, intbl: false, marker: null };
  let decoder = decoderFor(1252);
  let bytes = [];
  let skip = 0; // fallback characters still to skip after a \uN
  let list = null;
  let table = null; // { rows, row: the cells so far, head: \trhdr seen }
  let line = 1;

  const closeList = () => {
    if (list) blocks.push(list);
    list = null;
  };
  const closeTable = () => {
    if (!table) return;
    const rows = table.rows.filter((r) => r.cells.length);
    const width = rows.reduce((n, r) => Math.max(n, r.cells.length), 0);
    const pad = (r) => [...r.cells, ...Array.from({ length: width - r.cells.length }, () => [])];
    if (width) blocks.push(rows[0].head ? { type: 'table', head: pad(rows[0]), rows: rows.slice(1).map(pad) } : { type: 'table', rows: rows.map(pad) });
    table = null;
  };
  const put = (value) => {
    if (skip > 0) return void (skip -= 1);
    const last = para.pieces.at(-1);
    if (st.dest === 'body') st.texted = true;
    if (st.dest === 'body' && last && same(last, st)) last.text += value;
    else if (st.dest === 'body') para.pieces.push({ text: value, b: st.b, i: st.i, s: st.s, u: st.u, href: st.href });
    else if (st.dest === 'listtext') para.marker = (para.marker ?? '') + value;
    else if (st.dest === 'fldinst' && st.field) st.field.inst += value;
    else if (st.dest === 'footnote') notes[st.note] += value;
    else if (st.dest === 'entry') st.entry.name += value;
    else if (st.dest === 'title' || st.dest === 'author') info[st.dest] = (info[st.dest] ?? '') + value;
  };
  const flushBytes = () => {
    if (!bytes.length) return;
    const got = decoder.decode(Uint8Array.from(bytes));
    bytes = [];
    for (const ch of got) put(ch);
  };
  const endPara = () => {
    if (para.intbl) return void para.pieces.push({ text: '\n', b: false, i: false, s: false, u: false, href: null });
    closeTable();
    const content = inline(para.pieces);
    const marker = para.marker;
    para = { ...para, pieces: [], marker: null };
    if (!content.length) return;
    const named = /^\s*heading\s*([1-6])\s*$/i.exec(styles.get(para.style)?.name ?? '');
    const outline = para.outline ?? styles.get(para.style)?.outline;
    const level = Number.isInteger(outline) && outline >= 0 && outline <= 5 ? outline + 1 : named ? Number(named[1]) : 0;
    if (level) {
      closeList();
      blocks.push({ type: 'heading', level, content });
    } else if (marker !== null) {
      const number = NUMBERED.exec(marker);
      const ordered = number !== null || LETTERED.test(marker);
      if (list?.ordered !== ordered) closeList();
      // A list starts at its first item's number, so the start toRtf writes reads back; 1 is the default and left out.
      const start = number === null ? 1 : Number(number[1]);
      (list ??= { type: 'list', ordered, ...(Number.isSafeInteger(start) && start !== 1 ? { start } : {}), items: [] }).items.push(content);
    } else {
      closeList();
      blocks.push({ type: 'paragraph', content });
    }
  };
  const tableNow = () => (table ??= (closeList(), { rows: [], row: [], head: false }));
  const endCell = () => {
    tableNow().row.push(inline(para.pieces));
    para.pieces = [];
  };
  const endRow = () => {
    tableNow().rows.push({ cells: table.row, head: table.head });
    table.row = [];
    table.head = false;
  };
  const object = (kind) => {
    const seen = notices.find((n) => n.code === RTF_OBJECT_SKIPPED && n.kind === kind);
    if (seen) seen.count += 1;
    else notices.push({ code: RTF_OBJECT_SKIPPED, path: `/blocks/${blocks.length}`, line, kind, count: 1 });
  };

  // A group's first control word may name a destination: what its text is, or that it is skipped.
  const destination = (name) => {
    if (st.dest === 'skip') return;
    if (name === 'field') return void (st.field = { inst: '' });
    if (name === 'pict' || name === 'object') object(name);
    if (st.dest === 'info') st.dest = name === 'title' || name === 'author' ? name : 'skip';
    else if (name === 'stylesheet' || name === 'info' || name === 'fldinst') st.dest = name;
    else if (name === 'fldrslt') st = { ...st, href: safeUrl([LINK.exec(st.field?.inst ?? '')].map((m) => m && (m[1] ? `#${m[1]}` : m[2] ?? m[3]))[0]) };
    else if (name === 'pntext' || name === 'listtext') st.dest = 'listtext';
    else if (name === 'footnote') st = { ...st, dest: 'footnote', note: notes.push('') - 1 };
    else if (st.star || SKIP.has(name) || name === 'pict' || name === 'object') st.dest = 'skip';
  };
  const word = (name, param) => {
    const on = param !== 0;
    if (st.fresh) destination(name);
    st.fresh = false;
    if (st.dest === 'skip') return;
    if (st.dest === 'entry') {
      if (name === 's') st.entry.num = param ?? 0;
      else if (name === 'cs' || name === 'ds' || name === 'ts') st.entry.num = null;
      else if (name === 'outlinelevel') st.entry.outline = param;
      return;
    }
    if (st.dest === 'footnote' && (name === 'par' || name === 'line')) return void put(' ');
    if (st.dest !== 'body' && BODY.has(name)) return;
    if (name === 'par') endPara();
    else if (name === 'line') put('\n');
    else if (name === 'pard') para = { ...para, style: 0, outline: null, intbl: false };
    else if (name === 's') para.style = param ?? 0;
    else if (name === 'outlinelevel') para.outline = param;
    else if (name === 'intbl') para.intbl = true;
    else if (name === 'plain') st = { ...st, b: false, i: false, s: false, u: false, ulHere: false, cfHere: false, uOuter: false };
    else if (name === 'b' || name === 'i') st[name] = on;
    else if (name === 'strike') st.s = on;
    else if (name === 'ul' || (name === 'cf' && st.href)) {
      if (name === 'ul') st.u = on;
      // \ul0 ends the look as \ulnone does: a colour before it makes no look with a later \ul.
      if (name === 'ul' && !on) st.ulHere = st.cfHere = false;
      else if (!st.texted) st[name === 'ul' ? 'ulHere' : 'cfHere'] = name === 'ul' || (param ?? 0) > 0;
      // A link's look, an underline and a colour set together before its words, is no mark of the words;
      // an \ul after the words begin is theirs, and a \cf0 before them leaves the \ul an underline.
      if (st.href && !st.texted && st.ulHere) st.u = st.cfHere ? st.uOuter : true;
    } else if (name === 'ulnone') st.u = st.ulHere = st.cfHere = false;
    else if (name === 'u' && param !== undefined) {
      put(String.fromCharCode(param < 0 ? param + 65536 : param & 0xffff));
      skip = st.uc;
    } else if (name === 'uc') st.uc = Math.max(0, param ?? 1);
    else if (name === 'ansicpg') decoder = decoderFor(param);
    else if (name === 'cell') endCell();
    else if (name === 'row') endRow();
    else if (name === 'trhdr') tableNow().head = true;
    // The number of the footnote that follows; inside the note it is the note's own number, left out.
    else if (name === 'chftn' && st.dest === 'body') put(`[${notes.length + 1}]`);
    else if (Object.hasOwn(CHARS, name)) put(CHARS[name]);
  };

  let i = 0;
  while (i < src.length) {
    const c = src.charCodeAt(i);
    let end = i + 1;
    let run = null;
    let flat = 0; // a \bin payload, charged once per byte whatever the depth
    if (c === 92 && isLetter(src.charCodeAt(i + 1))) {
      // \word, an optional signed number, an optional space
      let j = i + 1;
      while (j < src.length && j - i <= 32 && isLetter(src.charCodeAt(j))) j++;
      const name = src.slice(i + 1, j);
      let k = j + (src[j] === '-' ? 1 : 0);
      while (k < src.length && k - j <= 10 && isDigit(src.charCodeAt(k))) k++;
      const param = k > j && isDigit(src.charCodeAt(k - 1)) ? Number(src.slice(j, k)) : undefined;
      end = param === undefined ? j : k;
      if (src[end] === ' ') end++;
      // \binN: N raw bytes follow, skipped whole
      if (name === 'bin' && param > 0) {
        flat = Math.min(src.length - end, param);
        end += flat;
      }
      run = () => (name === 'bin' ? undefined : word(name, param));
    } else if (c === 92 && src[i + 1] === "'") {
      end = i + 4;
      const hex = parseInt(src.slice(i + 2, i + 4), 16);
      run = () => {
        st.fresh = false;
        if (skip > 0) skip -= 1;
        else if (!Number.isNaN(hex) && st.dest !== 'skip') bytes.push(hex);
      };
    } else if (c === 92) {
      end = i + 2;
      const ch = src[i + 1];
      run = () => {
        if (ch === '*') return void (st.star = true);
        st.fresh = false;
        if (ch === '\n' || ch === '\r') word('par');
        else if (Object.hasOwn(SYMBOLS, ch) && SYMBOLS[ch] && st.dest !== 'skip') put(SYMBOLS[ch]);
      };
    }
    if (!meter.spend((end - i - flat) * (stack.length + 1) + flat)) break;
    if (c !== 92 || src[i + 1] !== "'") flushBytes();
    if (run) run();
    else if (c === 123) {
      stack.push(st);
      st = { ...st, fresh: true, star: false, ulHere: false, cfHere: false, texted: false, uOuter: st.u };
      if (st.dest === 'stylesheet') st = { ...st, dest: 'entry', entry: { num: 0, name: '', outline: undefined } };
    } else if (c === 125) {
      if (st.dest === 'entry' && st.entry.num !== null && stack.at(-1)?.dest === 'stylesheet') styles.set(st.entry.num, { name: st.entry.name.replace(/;\s*$/, ''), outline: st.entry.outline });
      // Text in a group is text in the group round it too: a look set there is past its words.
      if (stack.length) st = st.texted ? Object.assign(stack.pop(), { texted: true }) : stack.pop();
      skip = 0;
    } else if (c === 10) line++;
    else if (c !== 13) {
      st.fresh = false;
      if (st.dest !== 'skip') put(src[i]);
    }
    i = end;
  }
  flushBytes();
  if (i < src.length) {
    // Out of budget: the paragraph under way and the rest of the text, its words only, as one paragraph.
    para = { ...para, style: 0, outline: null, intbl: false, marker: null };
    const rest = restWords(src.slice(i), st.uc, skip, decoder);
    // A space only where the text has one: a cut inside a word (on|e, caf|\'e9) keeps the word whole.
    const text = /[^ \t\n\r]$/.test(para.pieces.at(-1)?.text ?? '') ? rest : rest.replace(/^ /, '');
    para.pieces.push({ text, b: false, i: false, s: false, u: false, href: null });
    const before = blocks.length;
    endPara();
    const made = blocks.length > before && blocks.at(-1).type === 'paragraph';
    notices.push(budgetNotice(meter, `/blocks/${made ? blocks.length - 1 : blocks.length}`, line, (src.slice(i).match(/\n/g)?.length ?? 0) + 1));
  } else endPara();
  closeTable();
  closeList();
  if (notes.length) blocks.push({ type: 'footnote', notes: notes.map((n) => ({ text: n.replace(/\s+/g, ' ').trim() })) });
  const meta = info.author?.trim() ? { author: info.author.trim() } : null;
  return { doc: importMeta({ ...(info.title?.trim() ? { title: info.title.trim() } : {}), ...(meta ? { meta } : {}), blocks }), notices };
}
