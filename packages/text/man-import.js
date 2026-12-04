// SPDX-License-Identifier: Apache-2.0
// fromMan: a roff man page (the man(7) macros, mdoc(7) in part) as a doc. The page is read, never run:
//   .TH name section date        the doc's title name(section) and meta.date; mdoc's .Dt and .Dd the same
//   .SH .SS (.Sh .Ss)            headings, level 1 and 2; one with no words takes the next line
//   .PP .P .LP .HP (.Pp .Lp)     paragraphs
//   .TP tag, .IP tag             items: all bullets a list, all 1. 2. an ordered list, all [x] [ ] a checklist,
//                                else a two-column table of tag and meaning; an .RS/.RE right after one nests in it
//   .EX/.EE .nf/.fi (.Bd -literal/.Ed)   code, its lines as written
//   .TS/.TE                      a tbl table, its first row the head when the first format row is bold
//   .B .I .BR .IR .RB …, \fB \fI \fR \f[B]   marks
//   \- \(em \[aq] \[u2014] \*(lq …           their characters
//   .UR/.UE, .MT/.ME             links (safeUrl); under SEE ALSO, name(N) links to ./name.N when `beside` says it is there
// .de and .am bodies are never defined or run: each is kept as code. .ig bodies are left out. .ds strings, conditions,
// mdoc's other macros and any macro not named here keep their words, with one man_macro_kept notice per kind; \n
// registers and \* strings a page defines read as nothing. .so, .mso, .pso, .sy, .pi, .open, .nx and the other
// requests that read or write a file or run a command are never acted on: one man_request_not_run notice per kind.
// Every line ((the .RS open + 1) × its bytes), escape, run of words and table cell is charged to the import's work
// meter (import-work.js); where it runs out, the rest keeps its words as one paragraph, with the budget's notice.

import { importMeta } from './import-meta.js';
import { CELL_WORK, budgetNotice, meterFor } from './import-work.js';
import { MAX_DEPTH, safeUrl } from './util.js';

const CUT = Symbol('work spent');
// What one more run of words costs, on top of its characters: a node of the doc.
const PIECE_WORK = 16;
const CHARS = {
  em: '—', en: '–', hy: '-', aq: "'", dq: '"', lq: '“', rq: '”', oq: '‘', cq: '’', bu: '•', rs: '\\', ga: '`', ha: '^', ti: '~',
  co: '©', rg: '®', tm: '™', de: '°', mu: '×', di: '÷', '+-': '±', '<=': '≤', '>=': '≥', '!=': '≠', '->': '→', '<-': '←',
  sc: '§', ps: '¶', dg: '†', dd: '‡', at: '@', sh: '#', sl: '/', ba: '|', ul: '_', ru: '_', lB: '[', rB: ']', lC: '{', rC: '}',
  la: '⟨', ra: '⟩', Eu: '€', eu: '€', Po: '£', ct: '¢', Ye: '¥', fm: '′', sd: '″', ss: 'ß', aa: '´', 'en-dash': '–',
};
// The strings man pages may use without defining them; any other \* string reads as nothing.
const STRINGS = { lq: '“', rq: '”', R: '®', Tm: '™' };
const SIMPLE = { '-': '-', e: '\\', E: '\\', '\\': '\\', '.': '.', ' ': ' ', '~': '\u00a0', 0: ' ', t: '\t', "'": '´', '`': '`', _: '_', '&': '', '|': '', '^': '', '%': '', ':': '', '/': '', ',': '', ')': '', c: '', a: '', '{': '', '}': '', p: '', r: '', u: '', d: '', z: '', '!': '', '?': '', '\n': '' };
// Escapes followed by a name (one character, (xx or [name]), and escapes whose argument sits between two delimiters.
const NAMED = 'nFgkmMVY$O';
const DELIMITED = 'XhvwoDlLbZRABNCSHx';
const SIZE = /[+-]?(?:\(\d\d|\[[^\]\n]{0,64}\]|'[^'\n]{0,64}'|[1-3]\d|\d)/y;
const RUN = /[^\\\uE000\uE002]+/y;
const ARG = /[ \t]*(?:"((?:[^"]|"")*)"?|([^ \t]+))/y;
const REQUEST = /^[.'][ \t]*(\\["#]|[^ \t\\]*)/;
const XREF = /(\\f(?:\[[A-Z]*\]|[BIRP1-4]))?([\w+-][\w.+-]{0,63})(\\f(?:\[[A-Z]*\]|[BIRP1-4]))?\((\d)[a-z]{0,4}\)/g;
const FONTS = { B: ['B'], I: ['I'], SB: ['B'], SM: ['R'], BI: ['B', 'I'], IB: ['I', 'B'], BR: ['B', 'R'], RB: ['R', 'B'], IR: ['I', 'R'], RI: ['R', 'I'] };
const RUNS = new Set(['so', 'mso', 'pso', 'sy', 'pi', 'open', 'opena', 'nx', 'cf', 'trf', 'rd', 'write', 'writem', 'close', 'output', 'soquiet', 'msoquiet']);
const BODIES = new Set(['de', 'de1', 'dei', 'am', 'am1', 'ami', 'ig']);
const PARA = new Set(['PP', 'P', 'LP', 'HP', 'Pp', 'Lp']);
const QUIET = new Set(['br', 'ne', 'in', 'ti', 'ad', 'na', 'nh', 'hy', 'hw', 'll', 'PD', 'DT', 'UC', 'bp', 'ns', 'rs', 'ce', 'ft', 'ps', 'vs', 'ss', 'cs', 'ta', 'lf', 'nr', 'cc', 'ec', 'eo', 'tr', 'pl', 'po', 'fam', 'Os', 'Bl', 'El', 'Bd', 'Ed', 'EE', 'fi', 'TE', 'T&', 'UE', 'ME']);
// Requests that end an example before they act.
const STRUCT = new Set(['SH', 'SS', 'Sh', 'Ss', 'TP', 'TQ', 'IP', 'PP', 'P', 'LP', 'HP', 'Pp', 'Lp', 'TS', 'RS', 'RE', 'TH', 'Dd', 'Dt', 'UR', 'MT']);

const at = (re, s, i) => ((re.lastIndex = i), re.exec(s));
const spend = (c, n) => {
  if (!c.free && !c.meter.spend(n)) throw CUT;
};
function notice(c, code, kind, fix) {
  if (c.seen.has(`${code} ${kind}`)) return;
  c.seen.add(`${code} ${kind}`);
  c.notices.push({ code, path: c.path, line: c.line, kind, fix });
}
const codePoint = (n) => (n >= 32 && n <= 0x10ffff && (n < 0xd800 || n > 0xdfff) ? String.fromCodePoint(n) : '');
function glyph(name) {
  if (Object.hasOwn(CHARS, name)) return CHARS[name];
  const u = /^u([0-9A-Fa-f]{4,6})(?:_|$)/.exec(name);
  if (u) return codePoint(parseInt(u[1], 16));
  return /^char\d{1,7}$/.test(name) ? codePoint(Number(name.slice(4))) : '';
}
// The name at s[i]: (xx, [name] (at most 64 characters) or one character, and the index after it.
function nameAt(s, i) {
  if (s[i] === '(') return { name: s.slice(i + 1, i + 3), end: Math.min(s.length, i + 3) };
  if (s[i] !== '[') return { name: s[i] ?? '', end: Math.min(s.length, i + 1) };
  const j = s.slice(i + 1, i + 66).indexOf(']');
  return j === -1 ? { name: '', end: i + 1 } : { name: s.slice(i + 1, i + 1 + j), end: i + 2 + j };
}

// The escape after a backslash at s[i - 1]: what it adds (by `add`) or the font it sets; the index after it.
function escape(s, i, c, add, font) {
  const e = s[i];
  if (e === undefined) return i;
  if (e === '"' || e === '#') {
    const nl = s.indexOf('\n', i);
    return nl === -1 ? s.length : e === '#' ? nl + 1 : nl;
  }
  if (e === '(' || e === '[') {
    const n = nameAt(s, i);
    add(glyph(n.name));
    return n.end;
  }
  if (e === 'f' || e === '*') {
    const n = nameAt(s, i + 1);
    if (e === 'f') font(n.name);
    else add(Object.hasOwn(STRINGS, n.name) ? STRINGS[n.name] : '');
    return n.end;
  }
  if (NAMED.includes(e)) return nameAt(s, i + 1).end;
  if (e === 's') return i + 1 + (at(SIZE, s, i + 1)?.[0].length ?? 0);
  if (DELIMITED.includes(e)) {
    const j = s[i + 1] === undefined ? -1 : s.indexOf(s[i + 1], i + 2);
    const arg = s.slice(i + 2, j === -1 ? s.length : j);
    spend(c, arg.length);
    if (e === 'C') add(glyph(arg));
    else if (e === 'N' && /^\d{1,7}$/.test(arg)) add(codePoint(Number(arg)));
    return j === -1 ? s.length : j + 1;
  }
  add(Object.hasOwn(SIMPLE, e) ? SIMPLE[e] : e);
  return i + 1;
}

// Roff text as runs { text, b, i, href }: escapes read, fonts as marks, a link's markers as its href.
function inline(s, c) {
  const out = [];
  let m = { b: false, i: false, href: undefined };
  let was = m;
  const add = (text) => {
    const last = out.at(-1);
    if (text === '') return;
    if (last && last.b === m.b && last.i === m.i && last.href === m.href) last.text += text;
    else spend(c, PIECE_WORK), out.push({ ...m, text });
  };
  const font = (f) => {
    const next = f === 'P' || f === '' ? was : { b: /B/.test(f) || f === '3' || f === '4', i: /I/.test(f) || f === '2' || f === '4' };
    was = m;
    m = { b: next.b, i: next.i, href: m.href };
  };
  for (let i = 0; i < s.length; i++) {
    const run = at(RUN, s, i);
    spend(c, 1 + (run ? run[0].length : 0));
    if (run) {
      add(run[0]);
      i += run[0].length - 1;
    } else if (s[i] === '\uE000') {
      const j = s.indexOf('\uE001', i);
      m = { ...m, href: c.links[Number(s.slice(i + 1, j))] };
      i = j;
    } else if (s[i] === '\uE002') m = { ...m, href: undefined };
    else i = escape(s, i + 1, c, add, font) - 1;
  }
  return out;
}

// Runs as inline nodes: spaces folded, marks around the words, links around them.
function nodes(runs) {
  const out = [];
  let last = null; // the last text node, and the list it sits in: the nodes, or a link's children
  let holder = out;
  for (const r of runs) {
    let value = r.text.replace(/[ \t\n]+/g, ' ');
    if (!last || last.value.endsWith(' ')) value = value.replace(/^ /, '');
    if (value === '') continue;
    last = { type: 'text', value };
    let node = last;
    if (r.i) node = { type: 'em', children: [node] };
    if (r.b) node = { type: 'strong', children: [node] };
    const prev = out.at(-1);
    holder = !r.href ? out : prev?.type === 'link' && prev.href === r.href ? prev.children : null;
    if (holder) holder.push(node);
    else out.push({ type: 'link', href: r.href, children: [node] }), (holder = out.at(-1).children);
  }
  if (last && (last.value = last.value.replace(/ $/, '')) === '') {
    holder.pop();
    if (holder !== out && !holder.length) out.pop();
  }
  return out;
}
const words = (raw, c) => nodes(inline(raw, c));
const plain = (raw, c) => inline(raw, c).map((r) => r.text).join('');
// The words of inline nodes or blocks: values, and the children, content, items and rows they hold.
const textOf = (x) => (typeof x === 'string' ? x : Array.isArray(x) ? x.map(textOf).join(' ') : !x || typeof x !== 'object' ? '' : typeof x.value === 'string' ? x.value : textOf([x.children, x.content, x.items, x.head, x.rows].filter(Boolean)));
const fontLine = (name, args) => (FONTS[name].length === 1 ? `\\f[${FONTS[name][0]}]${args.join(' ')}` : args.map((a, k) => `\\f[${FONTS[name][k % 2]}]${a}`).join('')) + '\\f[R]';

// A run of items as one block: bullets a list, numbers an ordered one, [x] and [ ] a checklist, else a table.
function runBlock(items, c) {
  spend(c, items.length * 2 * CELL_WORK);
  const tags = items.map((it) => textOf(it.tag).trim());
  const item = (it, extra = {}) => ({ content: it.body, ...(it.children?.length ? { children: it.children } : {}), ...extra });
  if (tags.every((t) => /^\[[ xX]\]$/.test(t))) return { type: 'list', ordered: false, task: true, items: items.map((it, k) => item(it, { checked: tags[k] !== '[ ]' })) };
  if (tags.every((t) => /^[•·*o+-]$/.test(t))) return { type: 'list', ordered: false, items: items.map((it) => item(it)) };
  if (tags.every((t) => /^\d{1,9}[.)]$/.test(t))) {
    const start = parseInt(tags[0], 10);
    return { type: 'list', ordered: true, ...(start === 1 ? {} : { start }), items: items.map((it) => item(it)) };
  }
  const meaning = (it) => (it.children?.length ? [...it.body, { type: 'text', value: ` ${textOf(it.children)}`.replace(/\s+/g, ' ').trimEnd() }] : it.body);
  return { type: 'table', rows: items.map((it) => [it.tag, meaning(it)]) };
}

/**
 * A roff man page's text as { doc, notices }: the doc { title?, meta?, blocks } read by the rules at the top,
 * with { code, path, line, kind, fix } notices for requests not run and macros only their words are kept of.
 * `limits` are the import's (importLimits), or the meter of an import already under way. `beside(name)`, when
 * given, says whether a file of that plain name sits beside the page, for SEE ALSO's links. Never runs a request,
 * reads a file or fetches an address.
 */
export function fromMan(text, limits, { beside } = {}) {
  const src = (typeof text === 'string' ? text : '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').replace(/[\uE000-\uE002]/g, '');
  const c = { meter: meterFor(limits), notices: [], seen: new Set(), links: [], free: false, line: 1, path: '/blocks/0', meta: {}, title: undefined };
  const root = { blocks: [], run: null, owner: null };
  const frames = [root];
  const top = () => frames.at(-1);
  const all = src.split('\n');
  let n = 0;
  let para = null; // { at, lines }: the open paragraph's raw lines
  let cur = null; // { at, want, tag, lines }: the open item; `want` while its tag line is still to come
  let code = null; // { at, lines }
  let tbl = null; // { at, formats, body, tab, rows }
  let body = null; // { end, keep, lines }: a .de, .am or .ig body
  let link = null; // { url, empty, open }
  let prefix = ''; // markers for the next text line
  let font1 = ''; // .B with no words: the font of the next line
  let headingNext = 0;
  let skip = 0; // .RS past the depth cap, read as no nesting
  let opened = 0; // .RS open, capped or not: each line costs (opened + 1) × its bytes
  let section = '';
  let mdoc = false;

  const push = (block) => (endRun(), top().blocks.push(block));
  function flushPara() {
    if (!para) return;
    const raw = para.lines.join('\n');
    const content = words(section === 'SEE ALSO' ? seeAlso(raw) : raw, c);
    para = null;
    if (content.length) push({ type: 'paragraph', content });
  }
  function endItem() {
    if (!cur) return null;
    const item = { tag: words(cur.tag ?? '', c), body: words(cur.lines.join('\n'), c) };
    cur = null;
    (top().run ??= []).push(item);
    return item;
  }
  function endRun() {
    endItem();
    // Built before the run is let go, so a cut leaves the run for the close after it.
    const block = top().run && runBlock(top().run, c);
    top().run = null;
    if (block) top().blocks.push(block);
  }
  function endCode() {
    if (!code) return;
    const lines = code.lines;
    while (lines.length && lines[0].trim() === '') spend(c, 1), lines.shift();
    while (lines.length && lines.at(-1).trim() === '') spend(c, 1), lines.pop();
    code = null;
    if (lines.length) push({ type: 'code', value: lines.join('\n') });
  }
  function endTbl() {
    if (!tbl) return;
    const { rows, formats } = tbl;
    const width = rows.reduce((w, r) => Math.max(w, r.length), 0);
    spend(c, width * (rows.length + 1) * CELL_WORK);
    tbl = null;
    const fmt = formats.filter((f) => !f.trimEnd().endsWith(';'));
    const head = fmt.length > 1 && /b/i.test(fmt[0]) && !/b/i.test(fmt.at(-1)) && rows.length > 1 ? rows.shift() : null;
    const fill = (r) => Array.from({ length: width }, (_, k) => r[k] ?? []);
    if (rows.length) push({ type: 'table', ...(head ? { head: fill(head) } : {}), rows: rows.map(fill) });
  }
  function tblLine(raw) {
    if (!tbl.body) {
      tbl.formats.push(raw);
      if (raw.trimEnd().endsWith(';')) tbl.tab = /tab\s*\((.)\)/.exec(raw)?.[1];
      else if (raw.trimEnd().endsWith('.')) tbl.body = true;
      return;
    }
    if (/^\s*[_=]\s*$/.test(raw)) return;
    const cells = raw.split(tbl.tab ?? '\t');
    spend(c, cells.length * CELL_WORK);
    tbl.rows.push(cells.map((x) => words(x === 'T{' || x === 'T}' ? '' : x, c)));
  }
  function openRs() {
    flushPara();
    const owner = endItem();
    opened += 1;
    if (frames.length > MAX_DEPTH / 4) skip += 1;
    else frames.push({ blocks: [], run: null, owner });
  }
  function closeRs() {
    if (opened > 0) opened -= 1;
    flushPara();
    if (skip) return void (skip -= 1);
    if (frames.length === 1) return;
    endRun();
    const f = frames.pop();
    if (f.owner) f.owner.children = [...(f.owner.children ?? []), ...f.blocks];
    else for (const b of f.blocks) push(b);
  }
  function closeAll() {
    endCode();
    endTbl();
    flushPara();
    skip = 0;
    while (frames.length > 1) closeRs();
    endRun();
    opened = 0;
  }
  function heading(level, raw) {
    closeAll();
    const content = words(raw, c);
    section = textOf(content).replace(/\s+/g, ' ').trim().toUpperCase();
    if (content.length) root.blocks.push({ type: 'heading', level, content });
  }
  // Under SEE ALSO, each name(N) whose file name.N sits beside the page (beside) as a link to it.
  function seeAlso(raw) {
    if (typeof beside !== 'function') return raw;
    spend(c, raw.length);
    return raw.replace(XREF, (whole, _f1, name, _f2, sec) => {
      spend(c, 256);
      const href = beside(`${name}.${sec}`) === true ? safeUrl(`./${name}.${sec}`) : null;
      return href ? `\uE000${c.links.push(href) - 1}\uE001${whole}\uE002` : whole;
    });
  }
  // A line of words: into the example, table, pending heading, item or paragraph open.
  function textLine(line) {
    if (link) link.empty = false;
    let raw = prefix + line;
    prefix = '';
    if (font1) raw = `\\f[${font1}]${raw}\\f[R]`;
    font1 = '';
    if (code) code.lines.push(plain(raw, c));
    else if (tbl) tblLine(raw);
    else if (headingNext) {
      const level = headingNext;
      headingNext = 0;
      heading(level, raw);
    } else if (cur?.want) (cur.tag = raw), (cur.want = false);
    else if (cur) cur.lines.push(raw);
    else (para ??= { at: n, lines: [] }).lines.push(raw);
  }
  // Raw text on the end of the last line, or before the next when there is none (a link's end marker).
  function glue(s) {
    const lines = cur ? (cur.want ? null : cur.lines) : para?.lines;
    if (lines?.length) lines[lines.length - 1] += s;
    else prefix += s;
  }

  function request(name, rest) {
    if (name === '\\"' || name === '\\#' || name === '') return;
    if (RUNS.has(name)) return notice(c, 'man_request_not_run', name, `.${name} is never acted on: no file is read or written and nothing is run`);
    if (tbl && name !== 'TE' && name !== 'T&') return;
    const args = [];
    const said = rest.replace(/\\".*$/, '');
    for (ARG.lastIndex = 0; ARG.lastIndex < said.length; ) {
      const m = ARG.exec(said);
      spend(c, 1 + (m ? m[0].length : 0));
      if (!m || m[0] === '') break;
      args.push(m[1] === undefined ? m[2] : m[1].replace(/""/g, '"'));
    }
    if (code) {
      if (name === 'EE' || name === 'fi' || name === 'Ed') return endCode();
      if (name === 'EX' || name === 'nf') return;
      if (!STRUCT.has(name)) return void code.lines.push(name === 'br' || name === 'sp' ? '' : plain(Object.hasOwn(FONTS, name) ? fontLine(name, args) : args.join(' '), c));
      endCode();
    }
    const arg = (k) => plain(args[k] ?? '', c).trim();
    if (name === 'TE') endTbl();
    else if (name === 'T&') {
      if (tbl) tbl.body = false;
    }
    else if (name === 'TH' || name === 'Dt') {
      if (arg(0)) c.title = arg(1) ? `${arg(0)}(${arg(1)})` : arg(0);
      if (name === 'TH' && arg(2)) c.meta.date = arg(2);
    } else if (name === 'Dd') {
      mdoc = true;
      const date = plain(args.join(' '), c).replace(/^\$Mdocdate: ?|\$$/g, '').trim();
      if (date) c.meta.date = date;
    } else if (/^(?:SH|Sh|SS|Ss)$/.test(name)) {
      const level = /h/i.test(name[1]) ? 1 : 2;
      if (args.length) heading(level, args.join(' '));
      else closeAll(), (headingNext = level);
    } else if (PARA.has(name)) flushPara(), endRun();
    else if (name === 'sp') flushPara();
    else if (name === 'TP' || name === 'TQ') flushPara(), endItem(), (cur = { at: n, want: true, tag: '', lines: [] });
    else if (name === 'IP') {
      if (args[0] === undefined || args[0] === '') return void (cur || (flushPara(), endRun()));
      flushPara(), endItem(), (cur = { at: n, want: false, tag: args[0], lines: [] });
    } else if (name === 'RS') openRs();
    else if (name === 'RE') closeRs();
    else if (name === 'EX' || name === 'nf' || (name === 'Bd' && args.some((a) => /^-(?:literal|unfilled|code)$/.test(a)))) flushPara(), endItem(), (code = { at: n, lines: [] });
    else if (name === 'TS') flushPara(), endItem(), (tbl = { at: n, formats: [], body: false, tab: undefined, rows: [] });
    else if (name === 'UR' || name === 'MT') {
      const url = arg(0);
      const href = url ? safeUrl(name === 'MT' ? `mailto:${url}` : url) : null;
      link = { url, empty: true, open: Boolean(href) };
      if (href) prefix += `\uE000${c.links.push(href) - 1}\uE001`;
    } else if ((name === 'UE' || name === 'ME') && link) {
      if (link.empty && link.url) textLine(link.url.replace(/\\/g, '\\e'));
      if (link.open) glue('\uE002');
      link = null;
      if (args.length) glue(args.join(' '));
    } else if (Object.hasOwn(FONTS, name)) {
      if (args.length) textLine(fontLine(name, args));
      else font1 = FONTS[name][0];
    } else if (BODIES.has(name)) {
      flushPara(), endItem();
      body = { end: name === 'ig' ? args[0] || '.' : args[1] || '.', keep: name !== 'ig', lines: [] };
      if (body.keep) notice(c, 'man_macro_kept', name, `.${name} ${args[0] ?? ''} is never defined or run; its body is kept as code`);
    } else if (!QUIET.has(name)) {
      notice(c, 'man_macro_kept', name, `.${name} is not read as a man macro; its words are kept`);
      const kept = mdoc ? args.filter((a) => !/^[A-Z][a-z]{1,2}$/.test(a)) : args;
      if (kept.length) textLine(kept.join(' '));
    }
  }

  try {
    for (; n < all.length; n++) {
      const line = all[n];
      spend(c, (opened + 1) * (2 + line.length));
      [c.line, c.path] = [n + 1, `/blocks/${root.blocks.length}`];
      const req = REQUEST.exec(line);
      if (body) {
        if (req?.[1] !== body.end && !(body.end === '.' && /^\.\.[ \t]*$/.test(line))) body.lines.push(line);
        else {
          if (body.keep && body.lines.some((l) => l.trim())) push({ type: 'code', value: body.lines.join('\n') });
          body = null;
        }
      } else if (/^\\["#]/.test(line)) continue;
      else if (req) request(req[1], line.slice(req[0].length));
      else if (line.trim() === '' && !code) {
        if (!cur && !tbl) flushPara();
      } else textLine(line);
    }
    closeAll();
  } catch (e) {
    if (e !== CUT) throw e;
    const from = Math.min(para?.at ?? n, cur?.at ?? n, code?.at ?? n, tbl?.at ?? n, n);
    c.free = true;
    [para, cur, code, tbl, body, prefix, headingNext] = [null, null, null, null, null, '', 0];
    closeAll();
    const rest = all.slice(from).join(' ').replace(/\s+/g, ' ').trim();
    c.notices.push(budgetNotice(c.meter, rest ? `/blocks/${root.blocks.length}` : '/blocks', from + 1, all.length - from));
    if (rest) root.blocks.push({ type: 'paragraph', content: [{ type: 'text', value: rest }] });
  }
  const meta = Object.keys(c.meta).length ? { meta: c.meta } : {};
  return { doc: importMeta({ ...(c.title ? { title: c.title } : {}), ...meta, blocks: root.blocks }), notices: c.notices };
}
