// SPDX-License-Identifier: Apache-2.0
// fromMan: a roff man page (the man(7) macros; mdoc(7) in part) as a doc; what toMan (man.js) writes
// reads back with its words. Read a line at a time:
//   .TH name sec date               the title and meta.date (mdoc: .Dt and .Dd)
//   .SH .SS (.Sh .Ss)               headings, levels 2 and 3
//   .PP .P .LP .HP (.Pp .Lp), blank  paragraph breaks
//   .TP tag / .IP tag / .TQ         a run of tagged paragraphs is a two-column table of tag and meaning;
//                                   an .IP tag that is a bullet or a number is a list item instead
//   .RS .RE                         nesting: words inside an item stay the item's, else they are a quote;
//                                   a bullet or number inside an item's .RS is a list in that item; a
//                                   quote's next paragraph that is one plain run "\(em name" is its cite
//   .EX .EE .nf .fi (.Bd -literal .Ed .Dl)  code, its lines as written
//   .B .I .BR .IR ... \fB \fI \fR .ft  strong and em
//   \- \(em \[aq] \[u00E9] ...        named escapes as characters; strings and registers (\*x \nx) dropped
//   .UR .UE .MT .ME                 links, kept when safeUrl keeps the address
//   .TS .TE                         a tbl table, its cells split at the tab
//   SEE ALSO name(N)                a link to ./name.N when `beside` says that file sits beside the input
// Any other macro keeps its words, one markup_kept_as_text notice per kind. .de .am .ds .as and .ig are
// never expanded; .so .mso .sy .pi .open .nx and the other requests that read or run are never acted on,
// one notice per kind. Nothing is fetched, nothing read. Every line is charged its length to the import's
// work meter (import-work.js), every item and tbl cell CELL_WORK; where the work passes the budget the
// rest is one plain paragraph with the budget's notice. Every scan is linear: no loop outside the meter.

import { MAX_DEPTH } from '@portable-doc/validate';
import { importMeta } from './import-meta.js';
import { CELL_WORK, budgetNotice, meterFor } from './import-work.js';
import { safeUrl } from './util.js';

const text = (value) => ({ type: 'text', value });
// Blank in roff's eyes: only its own white space. A no-break space is a character, not blank.
const blank = (s) => !/[^ \t\n\r\f\v]/.test(s);
// Fonts inside a decoded string: one private-use mark each, roman, bold, italic, bold italic.
const MARK = ['\uE000', '\uE001', '\uE002', '\uE003'];
const MARKS = /[\uE000-\uE003]/g;
const fontOf = (f) => (/B/.test(f) ? 1 : 0) + (/I/.test(f) ? 2 : 0);
const GLYPHS = {
  em: '\u2014', en: '\u2013', aq: "'", dq: '"', bu: '\u2022', lq: '\u201C', rq: '\u201D', oq: '\u2018', cq: '\u2019', co: '\u00A9', rg: '\u00AE', tm: '\u2122',
  hy: '-', mi: '-', ga: '`', ti: '~', ha: '^', rs: '\\', sl: '/', ba: '|', bv: '|', de: '\u00B0', mu: '\u00D7', di: '\u00F7', '->': '\u2192', '<-': '\u2190',
  '<=': '\u2264', '>=': '\u2265', '!=': '\u2260', Fo: '\u00AB', Fc: '\u00BB', at: '@', sh: '#', Do: '$', lB: '[', rB: ']', lC: '{', rC: '}', ss: '\u00DF',
};
// Own names only: an escape named like an Object.prototype member (\[constructor]) is unknown, not a function.
const own = (table, key) => (Object.hasOwn(table, key) ? table[key] : undefined);
const ONE = { e: '\\', '-': '-', ' ': '\u00A0', '~': '\u00A0', 0: ' ', t: '\t', '&': '', '|': '', '^': '', ')': '', '%': '', ':': '', c: '', '/': '', ',': '', '{': '', '}': '' };
// One escape at a backslash (sticky); each part bounded, so a line of them reads in one pass.
const ESC = /\\(?:f(?:\[([^\]\n]{0,8})\]|\((..)|(.))|(["#])|\((..)|\[([^\]\n]{1,40})\]|[*n](?:\(..|\[[^\]\n]{0,40}\]|[^([])|s(?:[+-]?\d{1,2}|\[[^\]\n]{0,10}\])|[hvwlLXDobxNSRZ]'[^'\n]{0,200}'|(.))/y;

function escape(m) {
  const f = m[1] ?? m[2] ?? m[3];
  if (f !== undefined) return MARK[fontOf(f)];
  if (m[5] !== undefined) return own(GLYPHS, m[5]) ?? '';
  if (m[6] !== undefined) {
    const u = /^u([0-9A-Fa-f]{4,6})$/.exec(m[6]);
    const n = u ? parseInt(u[1], 16) : -1;
    return n > 0 && n <= 0x10ffff && (n < 0xd800 || n > 0xdfff) ? String.fromCodePoint(n) : (own(GLYPHS, m[6]) ?? '');
  }
  return m[7] === undefined ? '' : (own(ONE, m[7]) ?? m[7]);
}

/** A line's text with its escapes read: characters, and a mark where the font changes. */
export function decode(s) {
  s = s.replace(MARKS, '');
  let out = '';
  let from = 0;
  for (let at = s.indexOf('\\'); at !== -1; at = s.indexOf('\\', from)) {
    out += s.slice(from, at);
    ESC.lastIndex = at;
    const m = ESC.exec(s);
    if (!m || m[4]) return m ? out : out + s.slice(at + 1);
    out += escape(m);
    from = ESC.lastIndex;
  }
  return out + s.slice(from);
}

// The line before its comment (\" or \#), an escaped backslash passed over.
function uncomment(s) {
  for (let i = s.indexOf('\\'); i !== -1; i = s.indexOf('\\', i + 2)) if (s[i + 1] === '"' || s[i + 1] === '#') return s.slice(0, i);
  return s;
}

// A request's arguments: split at blanks, "quoted" ones whole ("" a quote inside).
function argsOf(s) {
  const out = [];
  let i = 0;
  for (;;) {
    while (s[i] === ' ' || s[i] === '\t') i++;
    if (i >= s.length) return out;
    let v = '';
    if (s[i] === '"') {
      for (i++; i < s.length && (s[i] !== '"' || s[i + 1] === '"'); i++) v += s[i] === '"' ? s[i++] : s[i];
      i++;
    } else for (; i < s.length && s[i] !== ' ' && s[i] !== '\t'; i++) v += s[i];
    out.push(v);
  }
}

const plain = (nodes) => nodes.map((n) => (n.type === 'text' ? n.value : plain(n.children ?? []))).join('');
const fontNode = (f, v) => (f === 1 ? { type: 'strong', children: [text(v)] } : f === 2 ? { type: 'em', children: [text(v)] } : { type: 'strong', children: [{ type: 'em', children: [text(v)] }] });

/** A decoded string as inline nodes, each run in its font. */
function runs(s) {
  const out = [];
  let font = 0;
  let from = 0;
  const put = (to) => {
    const v = s.slice(from, to);
    if (v) out.push(font === 0 || blank(v) ? text(v) : fontNode(font, v));
  };
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i) - 0xe000;
    if (c >= 0 && c <= 3) {
      put(i);
      font = c;
      from = i + 1;
    }
  }
  put(s.length);
  return out;
}

// White space collapsed, plain runs merged, the ends trimmed and empty nodes dropped.
function tidy(nodes, top = true) {
  const out = [];
  for (const n of nodes) {
    if (n.type === 'text') {
      // roff's white space only: a no-break space (\~, \ ) is a character, kept.
      const value = n.value.replace(/[ \t\n\r\f\v]+/g, ' ');
      if (out.at(-1)?.type === 'text') out.at(-1).value += value;
      else if (value) out.push(text(value));
    } else if (n.children) {
      const children = tidy(n.children, false);
      if (children.length) out.push({ ...n, children });
    } else out.push(n);
  }
  // Every plain space at the ends, by a walk in from each edge: runs glued above can leave more than one there.
  if (top && out[0]?.type === 'text') {
    const v = out[0].value;
    let i = 0;
    while (v[i] === ' ') i++;
    out[0].value = v.slice(i);
  }
  if (top && out.at(-1)?.type === 'text') {
    const v = out.at(-1).value;
    let end = v.length;
    while (end > 0 && v[end - 1] === ' ') end--;
    out.at(-1).value = v.slice(0, end);
  }
  return out.filter((n) => n.type !== 'text' || n.value !== '');
}

// Pieces of a paragraph (decoded strings, { open, words } where a link opens, { after } where it closes) as nodes.
function nodesOf(pieces) {
  const top = [];
  let link = null;
  // An unsafe address's words go to the paragraph itself.
  const end = () => {
    if (link && !link.said && link.words) link.into.push(text(link.words));
    if (link?.node) top.push(link.node);
    link = null;
  };
  for (const p of pieces) {
    if (typeof p === 'string') {
      const into = link ? link.into : top;
      for (const n of runs(into.length ? ` ${p}` : p)) into.push(n);
      if (link) link.said = true;
    } else if ('open' in p) {
      end();
      if (top.length) top.push(text(' '));
      const node = p.open === null ? null : { type: 'link', href: p.open, children: [] };
      link = { node, words: p.words, into: node ? node.children : top, said: false };
    } else {
      end();
      if (p.after) top.push(text(p.after));
    }
  }
  end();
  return tidy(top);
}

const FONTS = new Set(['B', 'I', 'SB', 'SM', 'BR', 'IR', 'RB', 'RI', 'BI', 'IB']);
const BREAKS = new Set(['PP', 'P', 'LP', 'HP', 'Pp', 'Lp']);
// Requests that would read a file, run a command or write one: never acted on.
const READS = new Set(['so', 'mso', 'nx', 'open', 'opena', 'cf', 'trf', 'rd', 'pso', 'sy', 'pi', 'write', 'writec', 'writem', 'close']);
const DEFINES = new Set(['de', 'de1', 'am', 'am1', 'ami', 'dei', 'ig']);
const STRINGS = new Set(['ds', 'ds1', 'as', 'as1', 'if', 'ie', 'el', 'while']);
const QUIET = new Set('ad na hy nh ne in ti ll pl ps vs ta fam ss cs ce PD DT UC AT IX hw lf nr rr rm rn tm ab ex ec eo bp cu ul fl rj mk rt ns rs os cc c2 Os Bf Ef Ek Bk EE fi Ed YS'.split(' '));
// mdoc macros called inside a line: their names are not words.
const CALLED = new Set('Ad An Ar Cd Cm Dv Er Ev Fa Fd Fn Ft Ic Li Lk Ms Mt Nm No Ns Oc Oo Op Pa Pc Po Pq Ql Qc Qo Qq Sc So Sq Dc Do Dq Bc Bo Bq Ec Eo Em Sx Sy Tn Va Vt Xc Xo'.split(' '));
const PAGE = /([\w][\w.+-]{0,80})\((\d)([a-z]{0,8})\)/g;
const FILE = /^[\w+-][\w.+-]*$/;

/**
 * A man page as { doc, notices }. `limits`: the import's limits or its work meter. `beside(name)`, when
 * given, says whether a file of that plain name sits in the input's folder; it is asked only of a SEE
 * ALSO name(N) as name.N. Never throws.
 */
export function fromMan(src, limits, { beside } = {}) {
  const meter = meterFor(limits);
  const lines = (typeof src === 'string' ? src : '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split('\n');
  if (lines.at(-1) === '') lines.pop();
  const blocks = [];
  const notices = [];
  const kinds = new Map();
  const meta = {};
  let title;
  let mdoc = false;
  let section = '';
  let depth = 0;
  let pend = []; // the open paragraph's pieces
  let headNext = 0; // a heading's level, its words on the next line
  let tagNext = false; // .TP: the next line is a tag; 'more' after .TQ
  let fontNext = 0;
  let group = null; // the open table or list: { kind, block, depth, up, lists }; up: the list it sits in
  let into = null; // the cell or item words go to
  let code = null; // { end, lines }
  let tbl = null;
  let skip = null; // the name of the line that ends a definition
  let quote = null; // the quote this .RS run last added, while its cite may still follow
  let line = 0;

  const note = (kind, code = 'markup_kept_as_text', fix = 'a macro with no doc form keeps its words') => {
    const had = kinds.get(kind);
    if (had) had.count++;
    else {
      const n = { code, importer: 'man', path: `/blocks/${blocks.length}`, line, kind, count: 1, fix };
      kinds.set(kind, n);
      notices.push(n);
    }
  };
  const isBeside = (name) => {
    try {
      return FILE.test(name) && beside(name) === true;
    } catch {
      return false;
    }
  };
  // SEE ALSO's text, each name(N) a link to ./name.N when that file is beside the input.
  function linkify(s) {
    if (typeof beside !== 'function' || !meter.spend(s.length)) return [text(s)];
    const out = [];
    let from = 0;
    for (const m of s.matchAll(PAGE)) {
      const href = isBeside(`${m[1]}.${m[2]}`) ? safeUrl(`./${m[1]}.${m[2]}`) : null;
      if (href === null) continue;
      out.push(text(s.slice(from, m.index)), { type: 'link', href, children: [text(m[0])] });
      from = m.index + m[0].length;
    }
    out.push(text(s.slice(from)));
    return tidy(out);
  }
  function flush() {
    let nodes = nodesOf(pend);
    pend = [];
    if (!nodes.length) return;
    if (section === 'SEE ALSO') nodes = linkify(plain(nodes));
    if (into?.at(-1)?.type === 'text' && nodes[0].type === 'text') into[into.length - 1] = text(`${into.at(-1).value} ${nodes.shift().value}`);
    else if (into?.length) into.push(text(' '));
    if (into) for (const n of nodes) into.push(n);
    else if (depth === 0) blocks.push({ type: 'paragraph', content: nodes });
    // toMan writes a quote's cite as the paragraph after its words: "\[em] name", plain.
    else if (quote !== null && quote === blocks.at(-1) && nodes.length === 1 && nodes[0].type === 'text' && /^\u2014 \S/.test(nodes[0].value)) {
      quote.cite = nodes[0].value.slice(2);
      quote = null;
    } else blocks.push((quote = { type: 'blockquote', content: nodes }));
  }
  function endGroup() {
    flush();
    group = null;
    into = null;
  }
  function heading(level, nodes) {
    endGroup();
    tagNext = false;
    section = plain(nodes).trim().toUpperCase();
    if (nodes.length) blocks.push({ type: 'heading', level, content: nodes });
  }
  // Back out of a nested list to the item it sits in: words go to that item again.
  function rise() {
    flush();
    group = group.up;
    const last = group.block.items.at(-1);
    into = Array.isArray(last) ? last : last.content;
  }
  // A tagged paragraph: a row of the open table, or an item of the open list. A bullet or number
  // inside an item's .RS opens a list in that item, as many lists deep as validate's MAX_DEPTH;
  // deeper, it is one more item of the deepest list, of whichever kind.
  function item(tag) {
    flush();
    const t = plain(tag).trim();
    const kind = /^[\u2022*o\u00B7-]$/.test(t) ? 'ul' : /^\d{1,9}[.)]$/.test(t) ? 'ol' : 'table';
    while (group?.up && (depth < group.depth || (depth === group.depth && group.kind !== kind))) rise();
    const inside = kind !== 'table' && group !== null && group.kind !== 'table' && depth > group.depth;
    const nest = inside && group.lists < MAX_DEPTH;
    if (nest || (!inside && group?.kind !== kind)) {
      const up = nest ? group : null;
      if (!nest) endGroup();
      const start = kind === 'ol' ? parseInt(t, 10) : 1;
      const block = kind === 'table' ? { type: 'table', rows: [] } : { type: 'list', ordered: kind === 'ol', ...(start !== 1 ? { start } : {}), items: [] };
      if (up) {
        const items = up.block.items;
        if (Array.isArray(items.at(-1))) items[items.length - 1] = { content: items.at(-1), children: [] };
        items.at(-1).children.push(block);
      } else blocks.push(block);
      group = { kind, block, depth, up, lists: up ? up.lists + 1 : 1 };
    }
    meter.spend(2 * CELL_WORK);
    into = [];
    if (kind === 'table') group.block.rows.push([tag, into]);
    else group.block.items.push(into);
  }
  // A line of words: a heading's, a tag's, or the open paragraph's.
  function say(s) {
    if (fontNext) s = `${MARK[fontNext]}${s}${MARK[0]}`;
    fontNext = 0;
    if (headNext) {
      heading(headNext, nodesOf([s]));
      headNext = 0;
    } else if (tagNext === 'more' && group?.kind === 'table' && into) {
      const tag = group.block.rows.at(-1)[0];
      if (tag.length) tag.push(text(', '));
      for (const n of nodesOf([s])) tag.push(n);
      tagNext = false;
    } else if (tagNext) {
      tagNext = false;
      item(nodesOf([s]));
    } else if (typeof pend.at(-1) === 'string') pend[pend.length - 1] += ` ${s}`;
    else pend.push(s);
  }
  function endCode() {
    if (code.lines.some((l) => !blank(l))) blocks.push({ type: 'code', value: code.lines.join('\n') });
    code = null;
  }
  function startCode(end) {
    endGroup();
    code = { end, lines: [] };
  }
  function endTable() {
    let width = 0;
    for (const r of tbl.rows) width = Math.max(width, r.length);
    const rows = tbl.rows.map((r) => r.concat(Array.from({ length: width - r.length }, () => [])));
    const head = tbl.bold && rows.length > 1 ? rows.shift() : null;
    if (rows.length) blocks.push({ type: 'table', ...(head ? { head } : {}), rows });
    tbl = null;
  }
  // mdoc words: a called macro's name left out, Fl's flag led by -, Xr's page as name(N).
  function mdocWords(args) {
    const out = [];
    for (let k = 0; k < args.length; k++) {
      const a = args[k];
      if (a === 'Fl') out.push(`-${k + 1 < args.length && !CALLED.has(args[k + 1]) && !/^(?:Fl|Xr)$/.test(args[k + 1]) ? decode(args[++k]) : ''}`);
      else if (a === 'Xr' && k + 2 < args.length) {
        out.push(`${decode(args[k + 1])}(${decode(args[k + 2])})`);
        k += 2;
      } else if (!CALLED.has(a)) out.push(decode(a));
    }
    return out.join(' ');
  }
  const words = (args) => (mdoc ? mdocWords(args) : args.map(decode).join(' '));
  const wrap = (f, s) => (f && s ? `${MARK[f]}${s}${MARK[0]}` : s);
  const unmarked = (s) => decode(s).replace(MARKS, '').trim();

  function request(name, args) {
    if (READS.has(name)) return note(name, name === 'so' || name === 'mso' ? 'include_not_followed' : 'markup_kept_as_text', 'never read or run: nothing it names is opened');
    if (DEFINES.has(name)) {
      if (name !== 'ig') note(name, 'markup_kept_as_text', 'a definition is never expanded');
      skip = (name === 'ig' ? args[0] : args[1]) || '.';
      return;
    }
    if (STRINGS.has(name)) return note(name, 'markup_kept_as_text', 'never expanded or evaluated');
    if (code) {
      if (name === code.end || (code.end === 'fi' && name === 'EE')) endCode();
      else if (FONTS.has(name)) code.lines.push(args.map(unmarked).join(name.length === 2 && name !== 'SB' && name !== 'SM' ? '' : ' '));
      return;
    }
    switch (name) {
      case 'TH': case 'Dt':
        title ??= unmarked(args[0] ?? '') || undefined;
        if (name === 'TH' && args[2]) meta.date = unmarked(args[2]);
        return;
      case 'Dd':
        mdoc = true;
        meta.date = args.map(unmarked).join(' ').replace(/^\$Mdocdate:\s*|\s*\$$/g, '') || undefined;
        return;
      case 'SH': case 'SS': case 'Sh': case 'Ss': {
        const level = name[1] === 'S' || name[1] === 's' ? 3 : 2;
        if (args.length) heading(level, nodesOf([words(args)]));
        else {
          endGroup();
          headNext = level;
        }
        return;
      }
      case 'TP': flush(); tagNext = true; return;
      case 'TQ': flush(); tagNext = 'more'; return;
      case 'IP': {
        const tag = decode(args[0] ?? '');
        return !blank(tag.replace(MARKS, '')) ? item(nodesOf([tag])) : flush();
      }
      case 'RS': flush(); depth++; quote = null; return;
      case 'RE':
        flush();
        quote = null;
        depth = Math.max(0, depth - 1);
        while (group?.up && depth < group.depth) rise();
        if (group && depth < group.depth) endGroup();
        return;
      case 'EX': return startCode('EE');
      case 'nf': return startCode('fi');
      case 'Bd': return args.some((a) => a === '-literal' || a === '-unfilled') ? startCode('Ed') : undefined;
      case 'Dl':
        endGroup();
        blocks.push({ type: 'code', value: words(args).replace(MARKS, '') });
        return;
      case 'sp': case 'br': return flush();
      case 'ft': {
        const f = MARK[fontOf(args[0] ?? 'R')];
        if (typeof pend.at(-1) === 'string') pend[pend.length - 1] += f;
        else pend.push(f);
        return;
      }
      case 'MR': return say(`${wrap(2, decode(args[0] ?? ''))}(${decode(args[1] ?? '')})${decode(args[2] ?? '')}`);
      case 'OP': return say(`[${wrap(1, decode(args[0] ?? ''))}${args[1] ? ` ${wrap(2, decode(args[1]))}` : ''}]`);
      case 'SY': flush(); return say(wrap(1, words(args)));
      case 'UR': case 'MT': {
        const addr = unmarked(args[0] ?? '');
        return void pend.push({ open: addr ? safeUrl(name === 'MT' ? `mailto:${addr}` : addr) : null, words: addr });
      }
      case 'UE': case 'ME': return void pend.push({ after: words(args) });
      case 'TS':
        endGroup();
        tbl = { tab: '\t', format: true, first: true, bold: null, width: 0, rows: [] };
        return;
      default:
        break;
    }
    if (BREAKS.has(name)) {
      flush();
      while (group?.up && depth <= group.depth) rise();
      if (group && depth <= group.depth) endGroup();
    } else if (FONTS.has(name)) {
      const f = name === 'I' ? 2 : name === 'SM' ? 0 : 1;
      if (name.length === 1 || name === 'SB' || name === 'SM') {
        if (args.length) say(wrap(f, args.map(decode).join(' ')));
        else fontNext = f;
      } else say(args.map((a, k) => wrap(fontOf(name[k % 2]), decode(a))).join(''));
    } else if (name !== '' && !QUIET.has(name)) {
      note(name);
      const w = mdoc ? mdocWords(name === 'Fl' || name === 'Xr' ? [name, ...args] : args) : words(args);
      if (!blank(w.replace(MARKS, ''))) say(w);
    }
  }

  function tableLine(raw) {
    const name = /^[.'][ \t]*(\S*)/.exec(raw)?.[1];
    if (name === 'TE') endTable();
    else if (name === 'T&') tbl.format = true;
    if (name === 'TE' || name === 'T&') return true;
    if (tbl.format) {
      if (tbl.first && /;[ \t]*$/.test(raw)) tbl.tab = /tab[ \t]*\((.)\)/.exec(raw)?.[1] ?? '\t';
      else {
        tbl.bold ??= /b/i.test(raw);
        if (/\.[ \t]*$/.test(raw)) tbl.format = false;
      }
      tbl.first = false;
      return true;
    }
    if (name !== undefined || /^[ \t]*[_=][ \t]*$/.test(raw)) return true;
    const cells = raw.split(tbl.tab);
    // endTable makes every row as wide as the widest, so each row is charged that width: a row wider
    // than the ones before pays for their padding too. Past the budget the line is cut, not read.
    const wider = Math.max(0, cells.length - tbl.width);
    if (!meter.spend((tbl.width + wider * (tbl.rows.length + 1)) * CELL_WORK)) return false;
    tbl.width += wider;
    tbl.rows.push(cells.map((c) => tidy(runs(decode(uncomment(c).replace(/^T[{}]/, ''))))));
    return true;
  }

  let cut = null;
  for (let i = 0; i < lines.length; i++) {
    line = i + 1;
    const raw = lines[i];
    if (!meter.spend(raw.length + 2)) {
      cut = i;
      break;
    }
    const req = /^[.'][ \t]*([^ \t]*)(.*)$/.exec(raw);
    const name = req?.[1] ?? null;
    if (skip !== null) {
      if (name === skip || (skip === '.' && name?.startsWith('.'))) skip = null;
    } else if (tbl) {
      if (!tableLine(raw)) {
        cut = i;
        break;
      }
    } else if (name !== null) {
      if (!name.startsWith('\\')) request(name, argsOf(uncomment(req[2])));
    } else if (code) code.lines.push(decode(uncomment(raw)).replace(MARKS, ''));
    else if (blank(raw)) flush();
    else {
      const s = decode(uncomment(raw));
      if (!blank(s.replace(MARKS, ''))) say(s);
    }
  }
  if (tbl) endTable();
  if (code) endCode();
  endGroup();
  if (cut !== null) {
    const rest = lines.slice(cut).join(' ').replace(/\s+/g, ' ').trim();
    if (rest) blocks.push({ type: 'paragraph', content: [text(rest)] });
    notices.push(budgetNotice(meter, `/blocks/${Math.max(0, blocks.length - 1)}`, cut + 1, lines.length - cut));
  }
  return { doc: importMeta({ ...(title ? { title } : {}), ...(Object.keys(meta).length ? { meta } : {}), blocks }), notices };
}
