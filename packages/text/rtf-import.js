// SPDX-License-Identifier: Apache-2.0
// fromRtf: a Rich Text Format file (WordPad, TextEdit, old Word) as a doc.
//   \par, \sect, \page        end a paragraph; \line a line break in it
//   \b \i \strike \ul         marks (strong, em, strikethrough, underline); \b0 \ulnone \plain end them
//   \sN in a style named "heading 1" to "heading 6", or \outlinelevelN    a heading
//   {\pntext …} {\listtext …}  the paragraph is a list item (numbered when its marker has a digit)
//   \trowd … \cell … \row     table rows (a \trhdr first row is the head)
//   {\field{\*\fldinst HYPERLINK "url"}{\fldrslt words}}  a link, the address kept, never fetched
//   \'hh in the \ansicpg code page; \uN with its \ucN skip; \~ \emdash \bullet and the quotes
//   {\info{\title …}{\author …}}  the doc's title and meta.author
// \fonttbl, \colortbl, headers, footers and {\* …} groups are skipped; \stylesheet is read only for
// style names; \pict and \object are skipped with a notice (never run). Anything else keeps its text.
// Each token is charged on the import's meter (import-work.js) by its bytes, and each group opened by
// its depth, so a deep or huge file is cut where the work passes the budget: the rest of its words are
// one paragraph, with the meter's notice. Nothing is fetched and no other file is read.

import { importMeta } from './import-meta.js';
import { budgetNotice, meterFor } from './import-work.js';

export const RTF_PICTURE_SKIPPED = 'rtf_picture_skipped';
export const RTF_OBJECT_SKIPPED = 'rtf_object_skipped';

const WORD = /\\([a-zA-Z]{1,32})(-?\d{1,10})? ?/y;
const HEX = /\\'([0-9a-fA-F]{2})/y;
const TEXT = /[^\\{}]+/y;
const SYMBOL = { emdash: '\u2014', endash: '\u2013', bullet: '\u2022', lquote: '\u2018', rquote: '\u2019', ldblquote: '\u201C', rdblquote: '\u201D', tab: ' ', emspace: '\u2003', enspace: '\u2002' };
const ESCAPE = { '~': '\u00A0', _: '\u2011', '\\': '\\', '{': '{', '}': '}' };
const SKIP = new Set(['fonttbl', 'colortbl', 'header', 'headerl', 'headerr', 'headerf', 'footer', 'footerl', 'footerr', 'footerf', 'nonshppict', 'filetbl', 'revtbl', 'listtable', 'listoverridetable']);
const KNOWN_STARRED = new Set(['fldinst', 'shppict']);
const PAGES = { 10000: 'macintosh', 932: 'shift_jis', 936: 'gbk', 949: 'euc-kr', 950: 'big5', 20866: 'koi8-r', 28591: 'iso-8859-1', 65001: 'utf-8' };

const squash = (s) => s.replace(/\s+/g, ' ').trim();
const safeHref = (href) => (/^(?:https?:|mailto:)/i.test(href) || /^#\S/.test(href) ? href : '');

function decoder(page) {
  for (const label of [PAGES[page] ?? `windows-${page}`, 'windows-1252']) {
    try {
      const d = new TextDecoder(label);
      return (bytes) => d.decode(Uint8Array.from(bytes));
    } catch {
      // an unknown code page: the next one
    }
  }
  return (bytes) => bytes.map((b) => String.fromCharCode(b)).join('');
}

// A paragraph's runs as inline nodes: runs with the same marks and link joined, marks nested
// strong > em > strikethrough > underline, a link around its runs.
function inline(runs) {
  const joined = [];
  for (const r of runs) {
    const last = joined.at(-1);
    if (last && last.key === r.key) last.text += r.text;
    else joined.push({ ...r });
  }
  if (joined.length) {
    joined[0].text = joined[0].text.replace(/^\s+/, '');
    joined.at(-1).text = joined.at(-1).text.replace(/\s+$/, '');
  }
  const out = [];
  for (const r of joined.filter((x) => x.text)) {
    let node = { type: 'text', value: r.text };
    for (const [on, type] of [['u', 'underline'], ['s', 'strikethrough'], ['i', 'em'], ['b', 'strong']]) if (r[on]) node = { type, children: [node] };
    const last = out.at(-1);
    if (r.href && last?.type === 'link' && last.href === r.href) last.children.push(node);
    else out.push(r.href ? { type: 'link', href: r.href, children: [node] } : node);
  }
  return out;
}

// The file as { blocks, title, author, notices, cut }, each token charged on `meter`.
function parse(s, meter) {
  const out = { blocks: [], title: '', author: '', notices: [], cut: null };
  const styles = new Map();
  let decode = decoder(1252);
  let st = { dest: 'body', b: 0, i: 0, s: 0, u: 0, uc: 1, style: 0, level: 0, intbl: false, href: '', field: null, entry: null };
  const stack = [];
  let runs = [];
  let list = null; // the paragraph's list marker text, when it has one
  let cells = [];
  let row = [];
  let table = null;
  let bytes = [];
  let skipChars = 0;
  let star = false;
  let line = 1;
  let i = 0;
  const notice = (code, what) => out.notices.some((n) => n.code === code) || out.notices.push({ code, path: '/blocks', line, fix: `${what} skipped; it was never run` });
  const sink = (text) => {
    if (!text) return;
    if (st.dest === 'body') runs.push({ text, b: st.b, i: st.i, s: st.s, u: st.u, href: st.href, key: `${st.b}${st.i}${st.s}${st.u}\0${st.href}` });
    else if (st.dest === 'style') st.entry.name += text;
    else if (st.dest === 'title') out.title += text;
    else if (st.dest === 'author') out.author += text;
    else if (st.dest === 'fldinst') st.field.inst += text;
    else if (st.dest === 'listtext') list += text;
  };
  const flushBytes = () => {
    if (bytes.length) sink(decode(bytes));
    bytes = [];
  };
  const closeTable = () => {
    if (!table) return;
    if (!table.rows.length) [table.rows, table.head] = [[table.head], null];
    const width = table.rows.reduce((most, r) => Math.max(most, r.length), table.head?.length ?? 0);
    const pad = (r) => [...r, ...Array(width - r.length).fill([])];
    out.blocks.push({ type: 'table', ...(table.head ? { head: pad(table.head) } : {}), rows: table.rows.map(pad) });
    table = null;
  };
  const endRow = () => {
    if (cells.length) row.push(inline(cells));
    cells = [];
    if (row.length) {
      table ??= { rows: [], head: null };
      if (row.head && !table.rows.length && !table.head) table.head = [...row];
      else table.rows.push([...row]);
    }
    row = [];
  };
  const endParagraph = (inTable) => {
    flushBytes();
    if (inTable) {
      cells = cells.concat(cells.length ? [{ text: '\n', key: '\n' }] : [], runs);
      runs = [];
      return;
    }
    closeTable();
    const content = inline(runs);
    const name = styles.get(st.style) ?? '';
    const level = Number(/^heading ([1-6])$/i.exec(name.trim())?.[1] ?? (st.level > 0 && st.level <= 6 ? st.level : 0));
    if (content.length && list !== null) {
      const ordered = /\d/.test(list);
      const last = out.blocks.at(-1);
      if (last?.type === 'list' && last.ordered === ordered) last.items.push(content);
      else out.blocks.push({ type: 'list', ordered, items: [content] });
    } else if (content.length) out.blocks.push(level ? { type: 'heading', level, content } : { type: 'paragraph', content });
    runs = [];
    list = null;
  };
  const word = (name, arg) => {
    const n = arg === undefined ? null : Number(arg);
    const on = n === null || n !== 0 ? 1 : 0;
    if (star && !KNOWN_STARRED.has(name)) st.dest = 'skip';
    star = false;
    if (name === 'bin') {
      flushBytes();
      const skip = Math.min(Math.max(n ?? 0, 0), s.length - i);
      meter.spend(skip);
      i += skip;
      return;
    }
    if (skipChars > 0) return void skipChars--;
    if (name !== 'u') flushBytes();
    if (st.dest === 'skip') return;
    if (name === 'u' && n !== null) {
      flushBytes();
      sink(String.fromCharCode(n < 0 ? n + 65536 : n & 0xffff));
      skipChars = st.uc;
    } else if (name === 'uc') st.uc = Math.max(0, n ?? 1);
    else if (name === 'ansicpg') decode = decoder(n);
    else if (name === 'mac') decode = decoder(10000);
    else if (name === 'par' || name === 'sect' || name === 'page') endParagraph(st.intbl);
    else if (name === 'line') sink('\n');
    else if (Object.hasOwn(SYMBOL, name)) sink(SYMBOL[name]);
    else if (name === 'b' || name === 'i' || name === 'strike') st[name[0]] = on;
    else if (name === 'ul' || name === 'uld' || name === 'uldb' || name === 'ulw' || name === 'uldash') st.u = on;
    else if (name === 'ulnone') st.u = 0;
    else if (name === 'plain') Object.assign(st, { b: 0, i: 0, s: 0, u: 0 });
    else if (name === 'pard') Object.assign(st, { style: 0, level: 0, intbl: false });
    else if (name === 's' && st.dest === 'style') st.entry.num = n ?? 0;
    else if (name === 's') st.style = n ?? 0;
    else if (name === 'outlinelevel') st.level = (n ?? -1) + 1;
    else if (name === 'intbl') st.intbl = true;
    else if (name === 'trowd') row.head ??= false;
    else if (name === 'trhdr') row.head = true;
    else if (name === 'cell' || name === 'nestcell') {
      endParagraph(true);
      row.push(inline(cells));
      cells = [];
    } else if (name === 'row' || name === 'nestrow') endRow();
    else if (SKIP.has(name)) st.dest = 'skip';
    else if (name === 'pict' || name === 'object') {
      notice(name === 'pict' ? RTF_PICTURE_SKIPPED : RTF_OBJECT_SKIPPED, name === 'pict' ? 'a picture' : 'an embedded object');
      st.dest = 'skip';
    } else if (name === 'stylesheet') st.dest = 'stylesheet';
    else if (name === 'info') st.dest = 'info';
    else if ((name === 'title' || name === 'author') && st.dest === 'info') st.dest = name;
    else if (name === 'pntext' || name === 'listtext') {
      st.dest = 'listtext';
      list = '';
    } else if (name === 'field') st.field = { inst: '' };
    else if (name === 'fldinst' && st.field) st.dest = 'fldinst';
    else if (name === 'fldrslt' && st.field) {
      const at = /^\s*HYPERLINK\s+(?:\\l\s+"([^"]*)"|"([^"]*)")/i.exec(st.field.inst);
      st.href = at ? safeHref(at[1] !== undefined ? `#${at[1]}` : at[2].trim()) : st.href;
    }
  };
  while (i < s.length) {
    const c = s[i];
    let len = 1;
    let text = null;
    if (c === '{' || c === '}') {
      flushBytes();
      skipChars = 0;
      if (!meter.spend(stack.length + 2)) break;
      if (c === '{') {
        stack.push(st);
        st = { ...st, ...(st.dest === 'stylesheet' ? { dest: 'style', entry: { num: 0, name: '' } } : {}) };
      } else if (stack.length) {
        const inner = st;
        st = stack.pop();
        if (inner.dest === 'style' && inner.entry !== st.entry) styles.set(inner.entry.num, inner.entry.name.replace(/;\s*$/, ''));
      }
      star = false;
      i++;
      continue;
    }
    if (c === '\\') {
      HEX.lastIndex = WORD.lastIndex = i;
      const hex = HEX.exec(s);
      const w = !hex && WORD.exec(s);
      len = hex ? 4 : w ? w[0].length : 2;
      if (!meter.spend(len + 2)) break;
      if (hex) {
        if (skipChars > 0) skipChars--;
        else if (st.dest !== 'skip') bytes.push(parseInt(hex[1], 16));
      } else if (w) {
        i += len;
        word(w[1], w[2]);
        continue;
      } else if (s[i + 1] === '*') star = true;
      else if (s[i + 1] === '\n' || s[i + 1] === '\r') {
        if (s[i + 1] === '\n') line++;
        if (st.dest !== 'skip') endParagraph(st.intbl);
      } else if (Object.hasOwn(ESCAPE, s[i + 1] ?? '')) text = ESCAPE[s[i + 1]];
      i += len;
    } else {
      TEXT.lastIndex = i;
      const chunk = TEXT.exec(s)[0];
      len = chunk.length;
      if (!meter.spend(len + 2)) break;
      for (let k = 0; k < len; k++) if (chunk.charCodeAt(k) === 10) line++;
      const kept = chunk.replace(/[\r\n]/g, '');
      const drop = Math.min(skipChars, kept.length);
      skipChars -= drop;
      text = kept.slice(drop).replace(/\t/g, ' ');
      i += len;
    }
    if (text !== null && st.dest !== 'skip') {
      flushBytes();
      sink(text);
    }
  }
  if (i < s.length) {
    const words = squash(s.slice(i).replace(/\\'[0-9a-fA-F]{2}|\\[a-zA-Z]+-?\d* ?|\\.|[{}]/g, ' '));
    out.cut = { line, words };
  }
  endParagraph(cells.length > 0 || row.length > 0);
  endRow();
  endParagraph(false);
  closeTable();
  return out;
}

/**
 * An RTF file's text as { doc, notices }: the doc { title?, meta?, blocks } as read by the rules above,
 * or { doc: null, notices: [], failure: { kind: 'rtf', message } } when it does not start with {\rtf.
 * `limits` are the import's (import-work.js). Never throws.
 */
export function fromRtf(text, limits) {
  const s = (typeof text === 'string' ? text : '').replace(/^\uFEFF/, '');
  if (!/^\s*\{\\rtf/.test(s)) return { doc: null, notices: [], failure: { kind: 'rtf', message: 'not an RTF file: it does not start with {\\rtf' } };
  const meter = meterFor(limits);
  let file;
  try {
    file = parse(s, meter);
  } catch {
    file = { blocks: [], title: '', author: '', notices: [], cut: { line: 1, words: squash(s.replace(/\\[a-zA-Z]+-?\d* ?|\\.|[{}]/g, ' ')) } };
  }
  const blocks = file.blocks;
  const notices = [...file.notices];
  if (file.cut) {
    const counted = s.split('\n').length - (s.endsWith('\n') ? 1 : 0);
    notices.push(budgetNotice(meter, file.cut.words ? `/blocks/${blocks.length}` : '/blocks', file.cut.line, counted - file.cut.line + 1));
    if (file.cut.words) blocks.push({ type: 'paragraph', content: [{ type: 'text', value: file.cut.words }] });
  }
  const author = squash(file.author);
  const doc = importMeta({ ...(squash(file.title) ? { title: squash(file.title) } : {}), ...(author ? { meta: { author } } : {}), blocks });
  return { doc, notices };
}
