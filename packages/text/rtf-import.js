// SPDX-License-Identifier: Apache-2.0
// fromRtf: an RTF file (WordPad, TextEdit, old Word, many business tools) as a doc.
//   \par, \sect                a paragraph's end; \line a line break in it
//   \b \i \strike \ul          marks: strong, em, strikethrough, underline; \b0, \ulnone, \plain end them
//   \sN, \outlinelevelN        a paragraph in a style named "heading 1" to "heading 6" (from \stylesheet),
//                              or at outline level 0 to 5, a heading of that level
//   \listtext, \pntext, \lsN   a list item, ordered when its number text holds a digit
//   \trowd … \cell … \row      a table row; a first row marked \trhdr the head
//   \field HYPERLINK "url"     its \fldrslt words a link (\l "name" a #link); the address is kept, never fetched
//   \info                      its \title and \author the doc's title and meta.author
//   \'hh, \uN, \ucN            8-bit text in the \ansicpg code page; Unicode, its \ucN fallback skipped
// \fonttbl, \colortbl, the rest of \stylesheet and \info, headers, footers and every \* group not known
// are skipped; \pict and \object are skipped with one notice each kind, never run; \bin's bytes are passed
// over. Anything else keeps its text. One loop reads every token, the group stack with them: each costs its
// bytes plus its depth on the import's meter (import-work.js), so deep nesting or a huge file is cut where
// the work passes the budget, the rest's words one plain paragraph with the meter's notice. Nothing is fetched.

import { CELL_WORK, budgetNotice, meterFor } from './import-work.js';
import { importMeta } from './import-meta.js';
import { safeUrl } from './util.js';

/** The code of the notice that pictures or embedded objects were left out. */
export const RTF_EMBED_SKIPPED = 'rtf_embed_skipped';

const TOKEN = /\\([a-zA-Z]{1,32})(-?\d{1,10})? ?|\\'([0-9a-fA-F]{2})|\\([^a-zA-Z'])|([{}])|([^\\{}\r\n]+)|(\r\n?|\n)|\\/y;
const SKIP = new Set(['fonttbl', 'colortbl', 'filetbl', 'header', 'headerl', 'headerr', 'headerf', 'footer', 'footerl', 'footerr', 'footerf', 'pn', 'xe', 'tc', 'txe', 'listtable', 'listoverridetable', 'revtbl', 'rsidtbl', 'generator', 'themedata', 'datastore', 'latentstyles']);
const CHARS = { tab: '\t', line: '\n', emdash: '\u2014', endash: '\u2013', bullet: '\u2022', lquote: '\u2018', rquote: '\u2019', ldblquote: '\u201C', rdblquote: '\u201D', emspace: '\u2003', enspace: '\u2002', nestcell: ' ' };
const SYMBOLS = { '~': '\u00A0', '-': '', _: '\u2011', '\\': '\\', '{': '{', '}': '}' };
const MARKS = [['u', 'underline'], ['s', 'strikethrough'], ['i', 'em'], ['b', 'strong']];
const TOGGLES = { b: 'b', i: 'i', strike: 's', striked: 's', ul: 'u', uld: 'u', uldb: 'u', ulw: 'u', ulth: 'u', ulwave: 'u', uldash: 'u' };
const PAGES = { 65001: 'utf-8', 10000: 'macintosh', 874: 'windows-874', 932: 'shift_jis', 936: 'gbk', 949: 'euc-kr', 950: 'big5', 20866: 'koi8-r' };
const decoderFor = (cp) => {
  try {
    return new TextDecoder(PAGES[cp] ?? (cp >= 1250 && cp <= 1258 ? `windows-${cp}` : 'windows-1252'));
  } catch {
    return new TextDecoder('latin1');
  }
};

// A field's address: HYPERLINK "url", with \l "name" a place in it (alone, a #link). Null when none is safe.
function fieldHref(inst) {
  const m = /^\s*HYPERLINK\s+(?:"([^"]*)"|([^\s"\\]+))?/i.exec(inst);
  if (!m) return null;
  const place = /\\l\s+"([^"]*)"/.exec(inst)?.[1];
  const url = (m[1] ?? m[2] ?? '').trim();
  return safeUrl(place ? `${url}#${place}` : url);
}

// A paragraph's runs ({ text, b, i, s, u, href }) as inline nodes: marks nested, a link around its runs.
function inline(runs) {
  const out = [];
  let last = null;
  runs.forEach((r, k) => {
    let value = r.text;
    if (k === 0) value = value.trimStart();
    if (k === runs.length - 1) value = value.trimEnd();
    if (!value) return;
    let node = { type: 'text', value };
    for (const [key, type] of MARKS) if (r[key]) node = { type, children: [node] };
    if (r.href && last?.href === r.href) last.node.children.push(node);
    else if (r.href) out.push((last = { href: r.href, node: { type: 'link', href: r.href, children: [node] } }).node);
    else (out.push(node), (last = null));
  });
  return out;
}

/**
 * An RTF file's text as { doc, notices }: the doc { title?, meta?, blocks } as read by the rules above, or
 * { doc: null, notices: [], failure: { kind: 'rtf', message } } when it does not open with {\rtf. `limits`
 * are the import's (importLimits), or the meter of an import already under way. Never throws.
 */
export function fromRtf(text, limits) {
  const s = typeof text === 'string' ? text : '';
  if (!/^\s*\{\\rtf/.test(s)) return { doc: null, notices: [], failure: { kind: 'rtf', message: 'not an RTF file: it does not open with {\\rtf' } };
  const meter = meterFor(limits);
  const blocks = [];
  const notices = [];
  const styles = new Map();
  const file = { title: '', author: '' };
  const embeds = new Map();
  const stack = [];
  let g = { b: false, i: false, s: false, u: false, uc: 1, dest: null, href: null, text: '', star: false, style: undefined };
  let para = { style: 0, outline: null, intbl: false, ls: 0, marker: null, runs: [] };
  let list = null;
  let table = null; // { rows, cells, head }
  let decoder = decoderFor(1252);
  let bytes = [];
  let skip = 0;
  let line = 1;
  let i = 0;

  const emit = (str) => {
    if (g.dest === null) {
      const last = para.runs.at(-1);
      if (last && last.b === g.b && last.i === g.i && last.s === g.s && last.u === g.u && last.href === g.href) last.text += str;
      else para.runs.push({ text: str, b: g.b, i: g.i, s: g.s, u: g.u, href: g.href });
    } else if (['fldinst', 'listtext', 'stylesheet', 'title', 'author'].includes(g.dest)) g.text += str;
  };
  const flush = () => {
    if (bytes.length) emit(decoder.decode(Uint8Array.from(bytes)));
    bytes = [];
  };
  const closeTable = () => {
    if (!table) return;
    // Short rows are padded with empty cells, each charged on the meter as a cell; past the budget they stay short.
    const width = table.rows.reduce((w, r) => Math.max(w, r.length), 0);
    const pad = meter.spend(table.rows.reduce((n, r) => n + width - r.length, 0) * CELL_WORK);
    const rows = pad ? table.rows.map((r) => r.concat(Array.from({ length: width - r.length }, () => []))) : table.rows;
    if (rows.length) blocks.push(table.head && rows.length > 1 ? { type: 'table', head: rows[0], rows: rows.slice(1) } : { type: 'table', rows });
    table = null;
  };
  const closeList = () => {
    if (list) blocks.push(list);
    list = null;
  };
  const endPara = () => {
    const content = inline(para.runs);
    const marker = para.marker;
    para.runs = [];
    para.marker = null;
    if (!content.length) return;
    closeTable();
    const level = Number(/^heading\s*([1-6])$/i.exec(styles.get(para.style) ?? '')?.[1] ?? (para.outline !== null && para.outline < 6 ? para.outline + 1 : 0));
    if (!level && (marker !== null || para.ls > 0)) {
      const ordered = /\d/.test(marker ?? '');
      if (list && list.ordered !== ordered) closeList();
      (list ??= { type: 'list', ordered, items: [] }).items.push(content);
      return;
    }
    closeList();
    blocks.push(level ? { type: 'heading', level, content } : { type: 'paragraph', content });
  };

  while (i < s.length) {
    if (meter.over) {
      flush();
      endPara();
      closeList();
      closeTable();
      const rest = s.slice(i);
      const words = rest.replace(/\\'[0-9a-f]{2}|\\[a-z]{1,32}-?\d* ?|\\[^a-z]|[{}]/gi, ' ').replace(/\s+/g, ' ').trim();
      if (words) blocks.push({ type: 'paragraph', content: [{ type: 'text', value: words }] });
      notices.push(budgetNotice(meter, `/blocks/${words ? blocks.length - 1 : blocks.length}`, line, (rest.match(/\n/g)?.length ?? 0) + 1));
      break;
    }
    TOKEN.lastIndex = i;
    const m = TOKEN.exec(s);
    i = TOKEN.lastIndex;
    meter.spend(m[0].length + stack.length);
    if (m[3] !== undefined) {
      if (skip > 0) skip--;
      else bytes.push(parseInt(m[3], 16));
      continue;
    }
    flush();
    if (m[6] !== undefined) {
      const drop = Math.min(skip, m[6].length);
      skip -= drop;
      emit(m[6].slice(drop));
      continue;
    }
    if (m[7] !== undefined) {
      line++;
      continue;
    }
    skip = 0;
    if (m[5] === '{') {
      stack.push(g);
      g = { ...g, text: '', star: false, style: undefined };
      continue;
    }
    if (m[5] === '}') {
      const closed = g;
      g = stack.pop() ?? g;
      if (closed.dest === 'stylesheet' && closed.style !== undefined) styles.set(closed.style, closed.text.replace(/;\s*$/, '').trim());
      else if (closed.dest !== null && closed.dest === g.dest) g.text += closed.text; // a group inside a field instruction, a title or a list number
      else if (closed.dest === 'fldinst') g.href = fieldHref(closed.text);
      else if (closed.dest === 'listtext' && g.dest === null) para.marker = closed.text.trim();
      else if (closed.dest === 'title' || closed.dest === 'author') file[closed.dest] ||= closed.text.trim();
      continue;
    }
    if (m[4] !== undefined) {
      if (m[4] === '*') g.star = true;
      else if (m[4] === '\n' || m[4] === '\r') (g.dest === null && (para.intbl ? emit('\n') : endPara()), line++);
      else if (m[4] in SYMBOLS) emit(SYMBOLS[m[4]]);
      continue;
    }
    if (m[1] === undefined) continue; // a lone backslash
    const word = m[1];
    const n = m[2] === undefined ? null : Number(m[2]);
    const star = g.star;
    g.star = false;
    if (word === 'bin') {
      const end = Math.min(s.length, i + Math.max(0, n ?? 0));
      meter.spend(end - i);
      i = end;
      continue;
    }
    if (word === 'ansicpg' || word === 'mac' || word === 'pc' || word === 'pca') {
      decoder = decoderFor(word === 'ansicpg' ? n : word === 'mac' ? 10000 : 437);
      continue;
    }
    if (word === 'pict' || word === 'object') {
      if (g.dest !== 'embed' && g.dest !== 'alt') {
        const kind = word === 'pict' ? 'picture' : 'object';
        const seen = embeds.get(kind) ?? { kind, count: 0, line };
        seen.count++;
        embeds.set(kind, seen);
      }
      g.dest = 'embed';
      continue;
    }
    if (word === 'nonshppict') g.dest = 'alt';
    else if (word === 'fldinst') g.dest = 'fldinst';
    else if (star) g.dest = 'skip';
    else if (SKIP.has(word)) g.dest = 'skip';
    else if (word === 'stylesheet' || word === 'info') g.dest = word;
    else if ((word === 'title' || word === 'author') && g.dest === 'info') g.dest = word;
    else if (word === 'listtext' || word === 'pntext') g.dest = g.dest === null ? 'listtext' : 'skip';
    else if (word === 's' && g.dest === 'stylesheet') g.style = n;
    else if (word === 'u' && n !== null) {
      emit(String.fromCharCode(n < 0 ? n + 65536 : n));
      skip = g.uc;
    } else if (word === 'uc' && n !== null) g.uc = Math.max(0, n);
    else if (word in TOGGLES) g[TOGGLES[word]] = n !== 0;
    else if (word === 'ulnone') g.u = false;
    else if (word === 'plain') g.b = g.i = g.s = g.u = false;
    else if (word in CHARS) emit(CHARS[word]);
    else if (g.dest !== null) continue;
    else if (word === 'par' || word === 'sect') para.intbl ? emit('\n') : endPara();
    else if (word === 'pard') Object.assign(para, { style: 0, outline: null, intbl: false, ls: 0 });
    else if (word === 's') para.style = n;
    else if (word === 'outlinelevel') para.outline = n;
    else if (word === 'ls') para.ls = n ?? 0;
    else if (word === 'intbl') para.intbl = true;
    else if (word === 'trhdr' && !table?.rows.length) (table ??= { rows: [], cells: [], head: false }).head = true;
    else if (word === 'cell') {
      closeList();
      (table ??= { rows: [], cells: [], head: false }).cells.push(inline(para.runs));
      para.runs = [];
      para.marker = null;
    } else if (word === 'row' && table) {
      if (table.cells.length) table.rows.push(table.cells);
      table.cells = [];
      para.runs = [];
    }
  }
  flush();
  endPara();
  closeList();
  closeTable();
  for (const e of embeds.values()) {
    const what = e.kind === 'picture' ? 'picture' : 'embedded object';
    notices.push({ code: RTF_EMBED_SKIPPED, path: '/blocks', line: e.line, kind: e.kind, count: e.count, fix: `${e.count} ${what}${e.count === 1 ? '' : 's'} left out: never read or run; save it as its own file to keep it` });
  }
  const meta = file.author ? { meta: { author: file.author } } : {};
  return { doc: importMeta({ ...(file.title ? { title: file.title } : {}), ...meta, blocks }), notices };
}
