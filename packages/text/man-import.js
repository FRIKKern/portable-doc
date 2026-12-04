// SPDX-License-Identifier: Apache-2.0
// fromMan: a roff man page as a doc, a line at a time. man(7): .TH name section date as the title and
// meta.date; .SH and .SS as h2 and h3; .PP .P .LP .sp and a blank line end a paragraph (a quote inside
// .RS/.RE); .TP and its tag line, or .IP tag, a row of a two-column table, option and meaning; .EX/.EE
// and .nf/.fi code; .B .I .BR .IR … and \fB \fI \fR \fP \f[…] bold and italic; \- \(em \[aq] \[u00E9]
// the characters they name; .UR/.UE and .MT/.ME links through safeUrl; under SEE ALSO a name(N) links
// to ./name.N when `beside('name.N')` says that file sits beside the page. mdoc(7): .Dd, .Dt, .Sh, .Ss,
// .Pp, .Bd -literal/.Ed and .Dl. Any other macro keeps its words, one notice per kind. .de .am .ig .ds
// and the like are never run or expanded (a .de body is left out); .so .mso .nx .sy .pi .pso .open
// .opena are kept as written, never read or run. Every line is charged twice its length to the work
// meter before it is read (an escape costs more than a byte of Markdown), every table row its cells;
// past the budget the rest is one plain paragraph, with the budget's notice.

import { importMeta } from './import-meta.js';
import { CELL_WORK, budgetNotice, meterFor } from './import-work.js';
import { safeUrl } from './util.js';

const NAMED = { em: '—', en: '–', aq: "'", dq: '"', bu: '•', rs: '\\', lq: '“', rq: '”', oq: '‘', cq: '’', co: '©', rg: '®', tm: '™', Tm: '™', R: '®', hy: '-', mi: '-', ga: '`', ha: '^', ti: '~', de: '°', mu: '×', '->': '→', '<-': '←' };
const ONE = { e: '\\', '~': ' ', 0: ' ', '&': '', '|': '', '^': '', '%': '', ':': '', ')': '', c: '', '\\': '\\' };
const FONTS = { R: '', 1: '', I: 'I', 2: 'I', B: 'B', 3: 'B', BI: 'BI', IB: 'BI', 4: 'BI' };
// An escape: a comment, \[name], \(xx, a font, a string (never expanded), a register or colour, one with a quoted argument, a size, one character.
const ESC = /\\(?:["#].*|\[([^\]\s]{1,40})\]|\((..)|f(?:\[([^\]\s]{0,8})\]|\((..)|(.))|\*(?:\[([^\]\s]{0,40})\]|\((..)|(.))|[nmMgVYF$](?:\[[^\]\s]{0,40}\]|\(..|.)|[hvwlLbDNoSxXZBRA]'[^']{0,200}'|s(?:[+-]?\d{1,2}|\[[^\]\s]{0,20}\]|\(\d\d)|(.)|$)/g;
const ALT = { B: ['B'], I: ['I'], SB: ['B'], SM: [''], BR: ['B', ''], RB: ['', 'B'], IR: ['I', ''], RI: ['', 'I'], BI: ['B', 'I'], IB: ['I', 'B'] };
const READS = new Set(['so', 'mso', 'nx', 'sy', 'pi', 'pso', 'open', 'opena']);
const SKIPS = new Set(['de', 'de1', 'am', 'am1', 'ig']);
const DROPS = new Set(['ds', 'ds1', 'as', 'nr', 'rm', 'rn', 'tr', 'if', 'ie', 'el', 'als', 'while']);
const STRUCT = new Set(['SH', 'SS', 'Sh', 'Ss', 'PP', 'P', 'LP', 'Pp', 'TP', 'IP', ...READS, ...SKIPS, ...DROPS]);
const SILENT = new Set(['br', 'ad', 'na', 'hy', 'nh', 'ne', 'in', 'ti', 'ft', 'ps', 'vs', 'll', 'PD', 'ce', 'fam', 'ss', 'cs', 'ta', 'bp', 'ns', 'rs', 'mk', 'rt', 'hw', 'hc', 'pl', 'po', 'lt', 'pc', 'cc', 'c2', 'ec', 'eo', 'nf', 'fi', 'EE', 'Ed', 'Bd', 'Os', 'HP']);

const get = (o, k) => (Object.hasOwn(o, k) ? o[k] : undefined);
const named = (n) => get(NAMED, n) ?? (/^u[0-9A-F]{4,6}$/.test(n) && parseInt(n.slice(1), 16) <= 0x10ffff ? String.fromCodePoint(parseInt(n.slice(1), 16)) : n);
const fresh = (font = '') => ({ font, prev: font });
const put = (out, s, f) => {
  const last = out.at(-1);
  if (s !== '' && Array.isArray(last) && last[1] === f) last[0] += s;
  else if (s !== '') out.push([s, f]);
};

/** Text with its escapes read, as runs [text, font] on `out`; `st` is the font state ({ font, prev }) it starts in and leaves. */
function scan(s, st, out = []) {
  let at = 0;
  ESC.lastIndex = 0;
  for (let m; (m = ESC.exec(s)); at = ESC.lastIndex) {
    put(out, s.slice(at, m.index), st.font);
    const f = m[3] ?? m[4] ?? m[5];
    if (f !== undefined) [st.prev, st.font] = [st.font, get(FONTS, f) ?? (f === 'P' || f === '' ? st.prev : '')];
    else put(out, m[1] ?? m[2] ? named(m[1] ?? m[2]) : m[6] ?? m[7] ?? m[8] ? (get(NAMED, m[6] ?? m[7] ?? m[8]) ?? '') : m[9] === undefined ? '' : (get(ONE, m[9]) ?? m[9]), st.font);
  }
  put(out, s.slice(at), st.font);
  return out;
}

const plain = (runs) => runs.map((r) => (Array.isArray(r) ? r[0] : plain(r.runs))).join('');
const text = (value) => ({ type: 'text', value });
const FONT_NODE = { B: (t) => ({ type: 'strong', children: [t] }), I: (t) => ({ type: 'em', children: [t] }), BI: (t) => ({ type: 'strong', children: [{ type: 'em', children: [t] }] }) };
const toNodes = (runs) => runs.flatMap((r) => (Array.isArray(r) ? [(get(FONT_NODE, r[1]) ?? ((t) => t))(text(r[0]))] : r.href === null ? toNodes(r.runs) : [{ type: 'link', href: r.href, children: r.runs.length ? toNodes(r.runs) : [text(r.href.replace(/^mailto:/, ''))] }]));
/** Runs as inline content, the outer spaces trimmed; [] when there are no words. */
function nodes(runs) {
  const out = [...runs];
  if (Array.isArray(out[0])) out[0] = [out[0][0].trimStart(), out[0][1]];
  if (Array.isArray(out.at(-1))) out[out.length - 1] = [out.at(-1)[0].trimEnd(), out.at(-1)[1]];
  return plain(out).trim() === '' ? [] : toNodes(out.filter((r) => !Array.isArray(r) || r[0] !== ''));
}
// A macro's arguments: quoted ones with "" for a quote, else split at spaces and tabs.
const argsOf = (s) => [...s.matchAll(/"((?:[^"]|"")*)"?|[^ \t]+/g)].map((m) => (m[1] === undefined ? m[0] : m[1].replace(/""/g, '"')));

/** A man page (man or mdoc) as { doc, notices }. `limits`: the import's (importLimits) or its meter; `beside(file)`: whether a file of that plain name sits beside the page. Never throws. */
export function fromMan(roff, { limits, beside } = {}) {
  const meter = meterFor(limits);
  const lines = (typeof roff === 'string' ? roff : '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split('\n');
  const count = lines.at(-1) === '' ? lines.length - 1 : lines.length;
  const [blocks, kinds] = [[], new Map()];
  let title, date, para, link, want, rows, row, code, skip, cut, seeAlso = false, rs = 0, looks = 0, st = fresh();
  const own = (block) => blocks.push(block);
  const notice = (code, kind, line, fix) => {
    const key = kinds.size < 100 || kinds.has(kind) ? kind : 'other';
    if (kinds.has(key)) kinds.get(key).count += 1;
    else kinds.set(key, { code, importer: 'man', kind: key, line, path: `/blocks/${blocks.length}`, count: 1, fix });
  };
  // A paragraph's words; under SEE ALSO each name(N) whose file sits beside the page links to it.
  const linked = (runs) => {
    const s = plain(runs);
    if (!seeAlso || typeof beside !== 'function' || !meter.spend(s.length)) return nodes(runs);
    const out = [];
    let at = 0;
    for (const m of s.matchAll(/(?<![\w.+-])(\w[\w.+-]{0,80})\((\d\w{0,8})\)/g)) {
      if (++looks > 1000 || !beside(`${m[1]}.${m[2]}`)) continue;
      out.push([s.slice(at, m.index), ''], { href: `./${m[1]}.${m[2]}`, runs: [[m[0], '']] });
      at = m.index + m[0].length;
    }
    return nodes(out.length ? [...out, [s.slice(at), '']] : runs);
  };
  const endPara = () => {
    const content = para ? linked(para) : [];
    if (content.length) own({ type: rs > 0 ? 'blockquote' : 'paragraph', content });
    para = undefined;
  };
  const endCode = () => {
    if (code) own({ type: 'code', value: code.lines.join('\n').replace(/\n+$/, '') });
    code = undefined;
  };
  const endLink = () => {
    const done = link;
    link = undefined;
    if (done) take([done]);
  };
  const endAll = () => {
    endLink();
    endPara();
    if (rows) own({ type: 'table', rows: rows.map((r) => r.map(nodes)) });
    endCode();
    [rows, row, want, st] = [undefined, undefined, undefined, fresh()];
  };
  // A line's words go to the heading or tag the last macro asked for, else an open link, a row's meaning or the paragraph.
  function take(runs) {
    if (want === 'tag') [want, row[0]] = [undefined, runs];
    else if (want) {
      if (nodes(runs).length) own({ type: 'heading', level: want, content: nodes(runs) });
      [seeAlso, want] = [plain(runs).trim().toUpperCase() === 'SEE ALSO', undefined];
    } else {
      const to = link ? link.runs : row ? row[1] : (para ??= []);
      if (to.length) put(to, ' ', '');
      for (const r of runs) (Array.isArray(r) ? put(to, r[0], r[1]) : to.push(r));
    }
  }

  for (let i = 0; i < count; i++) {
    const line = lines[i];
    const m = /^[.'][ \t]*(\\["#]|[^ \t]*)[ \t]*(.*)$/.exec(line);
    const [name, rest] = m ? [m[1], m[2]] : [];
    if (!meter.spend(2 * line.length + 2) || ((name === 'TP' || name === 'IP') && !skip && !meter.spend(2 * CELL_WORK))) {
      cut = i;
      break;
    }
    if (skip || name === '' || name?.startsWith('\\')) {
      skip &&= name !== '.';
      continue;
    }
    // In code a text line is a line of it, and so are another macro's words; a heading, paragraph or row ends it.
    if (code && !STRUCT.has(name)) {
      if (!m) code.lines.push(plain(scan(line, fresh())));
      else if (name === code.end) endCode();
      else if (name === 'sp') code.lines.push('');
      else if (!SILENT.has(name) && name !== 'EX') code.lines.push(plain(scan(argsOf(rest).join(' '), fresh())));
      continue;
    }
    if (!m) {
      if (line.trim() !== '') take(scan(line, st));
      else if (!row && !link) endPara();
      continue;
    }
    const a = argsOf(rest);
    const words = (f = '') => scan(a.join(' '), fresh(f));
    if (name === 'TH' || name === 'Dt') [title, date] = [plain(scan(a[0] ?? '', fresh())).trim(), name === 'TH' ? plain(scan(a[2] ?? '', fresh())) : date];
    else if (name === 'Dd') date = a.join(' ').replace(/^\$Mdocdate:\s*|\s*\$$/g, '');
    else if (['SH', 'SS', 'Sh', 'Ss'].includes(name)) {
      endAll();
      want = name === 'SH' || name === 'Sh' ? 2 : 3;
      if (a.length) take(words());
    } else if (['PP', 'P', 'LP', 'Pp', 'sp'].includes(name)) {
      if (name !== 'sp' || !row) endAll();
    } else if (name === 'TP' || (name === 'IP' && a[0])) {
      endPara();
      endCode();
      (rows ??= []).push((row = [name === 'IP' ? scan(a[0], fresh()) : [], []]));
      want = name === 'TP' ? 'tag' : undefined;
    } else if (name === 'IP' || name === 'RS' || name === 'RE') {
      if (!row) endPara();
      rs = name === 'RS' ? rs + 1 : name === 'RE' ? Math.max(0, rs - 1) : rs;
    } else if (name === 'EX' || name === 'nf' || (name === 'Bd' && a.some((x) => x === '-literal' || x === '-unfilled'))) {
      endAll();
      code = { lines: [], end: { EX: 'EE', nf: 'fi', Bd: 'Ed' }[name] };
    } else if (name === 'Dl') {
      endAll();
      own({ type: 'code', value: plain(words()) });
    } else if (name === 'UR' || name === 'MT') {
      endLink();
      const to = (a[0] ?? '').trim();
      link = { href: to === '' ? null : safeUrl(name === 'MT' ? `mailto:${to}` : to), runs: [] };
    } else if ((name === 'UE' || name === 'ME') && link) {
      endLink();
      for (const r of words()) put(row ? row[1] : (para ??= []), r[0], r[1]);
    } else if (get(ALT, name)) take(ALT[name].length === 1 ? words(ALT[name][0]) : a.flatMap((x, k) => scan(x, fresh(ALT[name][k % 2]))));
    else if (READS.has(name)) {
      endAll();
      notice('include_not_followed', name, i + 1, `.${name} is kept as written; nothing it names is read or run`);
      own({ type: 'paragraph', content: [text(line)] });
    } else if (SKIPS.has(name) || DROPS.has(name)) {
      skip = SKIPS.has(name);
      notice('markup_kept_as_text', name, i + 1, `.${name} is never run or expanded; it is left out`);
    } else if (!SILENT.has(name)) {
      notice('markup_kept_as_text', name, i + 1, `.${name} has no doc form; its words are kept`);
      if (a.length) take(words());
    }
  }
  endAll();
  const notices = [...kinds.values()];
  if (cut !== undefined) {
    const kept = lines.slice(cut, count).join('\n').trim();
    if (kept) own({ type: 'paragraph', content: [text(kept)] });
    notices.push(budgetNotice(meter, `/blocks/${Math.max(0, blocks.length - 1)}`, cut + 1, count - cut));
  }
  return { doc: importMeta({ ...(title ? { title } : {}), ...(date ? { meta: { date } } : {}), blocks }), notices };
}
