// SPDX-License-Identifier: Apache-2.0
// fromMan: a roff man page (man(7) macros; mdoc's headings, paragraphs and code) as a doc, read line by line, never run:
//   .TH name section date source       the title name(section); meta.date and meta.version (mdoc .Dt, .Dd)
//   .SH .SS (mdoc .Sh .Ss)              headings, level 2 and 3
//   .PP .P .LP .HP (mdoc .Pp)           paragraphs
//   .TP, .IP tag                        a two-column table of option and meaning; a list where the tags are
//                                       bullets, numbers or [ ] [x] boxes
//   .RS … .RE                           the blocks after a list item nest in it
//   .EX … .EE, .nf … .fi, .Bd -literal  code, lines as written
//   .TS … .TE                           a tbl table; its first row the head when the format's first line is bold
//   .B .I .BR .IR …, \fB \fI \fR \f[B]  strong and em
//   \- \(em \[aq] \*(lq \[u00E9]        their characters; other escapes are dropped
//   .UR url … .UE, .MT addr … .ME       links that pass safeUrl, never fetched
//   name(N) under SEE ALSO              a link to ./name.N when `beside(name.N)` says that file sits beside the page
// Requests that read files or run anything (.so .mso .pso .sy .pi .open .nx …) are never acted on: one
// man_request_not_run notice per kind. Macros and strings (.de .am .ds …) are never defined or expanded: their words
// are kept, as any other macro's are, with one man_kept_as_text notice per kind. Every line is charged to the
// import's work meter (import-work.js) by its bytes times its nesting, and every escape as it is expanded; where
// the work passes the budget the rest is one plain paragraph with the budget's notice.

import { importMeta } from './import-meta.js';
import { CELL_WORK, budgetNotice, meterFor } from './import-work.js';
import { safeUrl } from './util.js';

const text = (value) => ({ type: 'text', value });
const UNSAFE = new Set(['so', 'mso', 'pso', 'sy', 'pi', 'open', 'opena', 'nx', 'cf', 'trf', 'rd', 'output', 'write', 'writec', 'writem', 'close']);
const DEFINE = new Set(['de', 'de1', 'dei', 'am', 'am1', 'ami', 'ds', 'ds1', 'as', 'as1', 'rn', 'als']);
const QUIET = new Set(['br', 'sp', 'ne', 'in', 'ad', 'na', 'hy', 'nh', 'll', 'ta', 'ti', 'PD', 'ft', 'ps', 'vs', 'ce', 'bp', 'fl', 'hw', 'UC', 'AT', 'DT', 'Os', 'Ed', 'EE', 'fi', 'YS', 'ME', 'UE', 'ig']);
const FONTS = { B: ['B'], SB: ['B'], I: ['I'], SM: [''], BR: ['B', ''], RB: ['', 'B'], IR: ['I', ''], RI: ['', 'I'], BI: ['B', 'I'], IB: ['I', 'B'] };
const CHARS = { em: '—', en: '–', aq: "'", dq: '"', rs: '\\', bu: '•', hy: '-', mi: '-', co: '©', rg: '®', tm: '™', lq: '“', rq: '”', oq: '‘', cq: '’', ga: '`', ti: '~', ha: '^', lB: '[', rB: ']', lC: '{', rC: '}', sl: '/', ba: '|', at: '@', sh: '#', de: '°', mu: '×', '->': '→', '<-': '←', '<=': '≤', '>=': '≥', '+-': '±', sc: '§', ps: '¶', R: '®', Tm: '™' };
const ONE = { e: '\\', '~': ' ', 0: ' ', "'": '´', '&': '', '|': '', '^': '', ',': '', '/': '', ')': '', c: '', ':': '', '%': '', '!': '', '{': '', '}': '', p: '', d: '', u: '', r: '', t: '\t' };
const BULLETS = new Set(['•', '*', '-', '·', 'o', '—', '–']);
// One escape: a font, a string or register, a named character, a size or motion (dropped), a comment, any other one.
const ESC = /\\(?:([fF*nmgkYV$])(?:\[([^\]\n]{0,64})\]|\((..)|(.))|\((..)|\[([^\]\n]{0,64})\]|s[+-]?(?:\d\d?|\[[^\]\n]{0,64}\]|\(..)|[hvwoDlLbxSXNZRA]'[^'\n]{0,64}'|(["#])|([^]))/g;
const ARG = /"((?:[^"]|"")*)"?|((?:[^ \t\\]|\\[^]?)+)/g;
const REF = /([A-Za-z_][\w.+-]*)\((\d[a-z]*|n)\)/g;
const ESC_WORK = 32;
const MAX_NEST = 8;

const args = (s) => [...s.matchAll(ARG)].map((m) => (m[1] === undefined ? m[2] : m[1].replace(/""/g, '"')));
const fontOf = (n = '') => ({ 1: '', 2: 'I', 3: 'B', 4: 'BI' })[n] ?? `${/B/.test(n) ? 'B' : ''}${/I/.test(n) ? 'I' : ''}`;
const fonted = (v, f) => (f === 'BI' ? { type: 'strong', children: [{ type: 'em', children: [text(v)] }] } : f ? { type: f === 'B' ? 'strong' : 'em', children: [text(v)] } : text(v));
// Push a node, merged into the one before when both are text, or both the same mark.
function add(out, n) {
  const last = out.at(-1);
  if (n.type === 'text' && last?.type === 'text') last.value += n.value;
  else if (n.type !== 'text' && n.type !== 'link' && last?.type === n.type) for (const c of n.children) add(last.children, c);
  else if (n.type !== 'text' || n.value !== '') out.push(n);
}
const plain = (nodes) => nodes.map((n) => (n.type === 'text' ? n.value : plain(n.children))).join('');
function tidy(nodes) {
  const out = nodes.filter((n) => n.type !== 'text' || n.value !== '');
  if (out[0]?.type === 'text') out[0] = text(out[0].value.trimStart());
  if (out.at(-1)?.type === 'text') out[out.length - 1] = text(out.at(-1).value.trimEnd());
  return out.filter((n) => n.type !== 'text' || n.value !== '');
}
const named = (n) => CHARS[n] ?? (/^u[0-9A-F]{4,6}$/.test(n) && parseInt(n.slice(1), 16) <= 0x10ffff ? String.fromCodePoint(parseInt(n.slice(1), 16)) : '');

/**
 * A man page as { doc, notices }, read by the rules above. `limits`: the import's limits or meter; `beside(file)`:
 * whether a bare file name sits in the page's folder (none: SEE ALSO links nothing). Reads and fetches nothing. Never throws.
 */
export function fromMan(man, limits, { beside } = {}) {
  const meter = meterFor(limits);
  const all = (typeof man === 'string' ? man : '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split('\n');
  if (all.at(-1) === '') all.pop();
  const top = [];
  const notices = [];
  const kinds = new Set();
  const meta = {};
  let title;
  let nest = [{ out: top, open: null }];
  let deep = 0; // .RS past MAX_NEST, only counted
  let run = null; // the inline run being filled: { into, para?, once? }
  let code = null; // { end, lines }
  let tbl = null; // { fmt, head, tab, rows }
  let link = null;
  let section = '';
  let nextFont = null;
  let k = 0;
  const here = () => nest.at(-1);
  const note = (id, kind, fix) => kinds.has(`${id} ${kind}`) || (kinds.add(`${id} ${kind}`), notices.push({ code: id, path: `/blocks/${top.length}`, line: k + 1, kind, fix }));

  // Inline nodes of roff text, `st.font` the font carried from run to run.
  function inline(s, st = { font: '' }, out = []) {
    let at = 0;
    const put = (v) => v && add(out, fonted(v, st.font));
    for (const m of s.matchAll(ESC)) {
      if (!meter.spend(ESC_WORK)) break;
      put(s.slice(at, m.index));
      at = m.index + m[0].length;
      if (m[7]) return out; // a comment: the rest of the line is dropped
      if (m[8] !== undefined) put(ONE[m[8]] ?? m[8]);
      else if (m[5] ?? m[6]) put(named(m[5] ?? m[6]));
      else if (m[1] === 'f') st.font = fontOf(m[2] ?? m[3] ?? m[4]);
      else if (m[1] === '*') put(CHARS[m[2] ?? m[3] ?? m[4]] ?? '');
    }
    put(s.slice(at));
    return out;
  }
  const words = (s) => plain(inline(s));

  const into = () => {
    if (!run) run = { into: [], para: true, st: { font: '' } };
    else if (run.into.length) add(run.into, text(' '));
    return run.into;
  };
  function flush() {
    if (link) closeLink([]);
    if (!run) return;
    const content = tidy(run.into);
    if (run.para && content.length) here().out.push({ type: 'paragraph', content: section === 'SEE ALSO' ? seeAlso(content) : content });
    else if (!run.para) {
      run.into.length = 0;
      for (const n of content) run.into.push(n);
    }
    run = null;
  }
  // SEE ALSO's name(N) as a link to ./name.N when that file sits beside the page.
  function seeAlso(content) {
    if (typeof beside !== 'function') return content;
    const s = plain(content);
    const out = [];
    let at = 0;
    for (const m of s.matchAll(REF)) {
      const file = `${m[1]}.${m[2]}`;
      let ok = false;
      try {
        ok = !file.startsWith('.') && beside(file) === true;
      } catch {
        ok = false;
      }
      const href = ok ? safeUrl(`./${file}`) : null;
      if (!href) continue;
      add(out, text(s.slice(at, m.index)));
      out.push({ type: 'link', href, children: [text(m[0])] });
      at = m.index + m[0].length;
    }
    if (!at) return content;
    add(out, text(s.slice(at)));
    return out.filter((n) => n.type !== 'text' || n.value !== '');
  }
  function closeLink(after) {
    const kids = tidy(run.into);
    run.into = link.outer;
    if (link.href && (kids.length || link.words)) add(run.into, { type: 'link', href: link.href, children: kids.length ? kids : [text(link.words)] });
    else for (const n of kids) add(run.into, n);
    link = null;
    for (const n of after) add(run.into, n);
  }
  // A tag line read: a row of the open table, or an item of the open list, its meaning the run from here.
  function tag(nodes) {
    const word = plain(nodes).trim();
    const box = /^\[([ xX])\]$/.exec(word);
    const num = /^(\d{1,9})[.)]$/.exec(word);
    const kind = box ? 'task' : num ? 'ol' : BULLETS.has(word) ? 'ul' : 'table';
    let open = here().open;
    if (open?.kind !== kind) {
      const block = kind === 'table' ? { type: 'table', rows: [] } : { type: 'list', ordered: kind === 'ol', items: [], ...(box ? { task: true } : {}), ...(num && Number(num[1]) !== 1 ? { start: Number(num[1]) } : {}) };
      here().out.push(block);
      open = here().open = { kind, block };
    }
    const cell = [];
    meter.spend(2 * CELL_WORK);
    if (kind === 'table') open.block.rows.push([tidy(nodes), cell]);
    else open.block.items.push(box ? { content: cell, checked: box[1] !== ' ' } : { content: cell });
    run = { into: cell, st: { font: '' } };
  }
  const heading = (level) => (nodes) => {
    const content = tidy(nodes);
    section = plain(content).trim().toUpperCase();
    if (content.length) top.push({ type: 'heading', level, content });
    run = null;
  };
  // A line that fills a one-line run (a tag, a heading) ends it.
  const once = () => {
    if (!run?.once) return;
    if (link) closeLink([]);
    run.once(run.into);
  };
  function endCode() {
    here().out.push({ type: 'code', value: code.lines.join('\n') });
    code = null;
  }
  function endTable() {
    const n = tbl.rows.reduce((most, r) => Math.max(most, r.length), 0);
    if (n && meter.spend(tbl.rows.length * n * CELL_WORK)) {
      const rows = tbl.rows.map((r) => Array.from({ length: n }, (_, i) => r[i] ?? []));
      here().out.push({ type: 'table', ...(tbl.head && rows.length > 1 ? { head: rows.shift() } : {}), rows });
    } else if (n) here().out.push({ type: 'paragraph', content: [text(tbl.rows.map((r) => r.map(plain).join(' ')).join(' '))] });
    tbl = null;
  }

  let cut = null;
  for (; k < all.length; k++) {
    const l = all[k];
    if (meter.over || !meter.spend((l.length + 2) * (nest.length + deep))) {
      if (code) endCode();
      if (tbl) endTable();
      flush();
      const rest = all.slice(k).join('\n').trim();
      if (rest) top.push({ type: 'paragraph', content: [text(rest)] });
      cut = budgetNotice(meter, `/blocks/${Math.max(0, top.length - 1)}`, k + 1, all.length - k);
      break;
    }
    const c = /^[.'][ \t]*([^ \t]*)[ \t]*(.*)$/.exec(l);
    const name = c?.[1] ?? '';
    if (c && name.startsWith('\\')) continue; // a comment
    if (c && UNSAFE.has(name)) {
      note('man_request_not_run', name, `.${name} is never acted on: nothing is read or run`);
      continue;
    }
    if (code) {
      if (c && name === code.end) endCode();
      else if (!c) code.lines.push(words(l));
      else if (FONTS[name]) code.lines.push(args(c[2]).map(words).join(FONTS[name].length > 1 ? '' : ' '));
      continue;
    }
    if (tbl) {
      if (c && name === 'TE') endTable();
      else if (tbl.fmt && /;\s*$/.test(l)) tbl.tab = /tab\((.)\)/.exec(l)?.[1] ?? tbl.tab;
      else if (tbl.fmt) {
        tbl.fmt.push(l);
        if (/\.\s*$/.test(l)) {
          tbl.head = tbl.fmt.length > 1 && /b/i.test(tbl.fmt[0]);
          tbl.fmt = null;
        }
      } else if (!/^[_=]\s*$/.test(l)) {
        const cells = l.split(tbl.tab);
        meter.spend(cells.length * CELL_WORK);
        tbl.rows.push(cells.map((x) => tidy(inline(x.replace(/^T\{|T\}$/g, '')))));
      }
      continue;
    }
    if (!c) {
      if (/^[ \t]*$/.test(l)) {
        flush();
        here().open = null;
        continue;
      }
      const out = into();
      inline(l, nextFont === null ? run.st : { font: nextFont }, out);
      nextFont = null;
      once();
      continue;
    }
    const a = args(c[2]);
    if (name === 'TH' || name === 'Dt') {
      if (a[0]) title = `${words(a[0])}${a[1] ? `(${words(a[1])})` : ''}`;
      if (name === 'TH' && a[2]?.trim()) meta.date = words(a[2]);
      if (name === 'TH' && a[3]?.trim()) meta.version = words(a[3]);
    } else if (name === 'Dd') {
      if (c[2].trim()) meta.date = words(c[2].trim());
    } else if (name === 'SH' || name === 'SS' || name === 'Sh' || name === 'Ss') {
      flush();
      nest = [{ out: top, open: null }];
      deep = 0;
      const done = heading(/^S[Hh]$/.test(name) ? 2 : 3);
      if (a.length) done(inline(a.join(' ')));
      else run = { into: [], once: done, st: { font: '' } };
    } else if (['PP', 'P', 'LP', 'HP', 'Pp', 'YS'].includes(name)) {
      flush();
      here().open = null;
    } else if (name === 'TP' || name === 'TQ') {
      flush();
      run = { into: [], once: tag, st: { font: '' } };
    } else if (name === 'IP') {
      flush();
      const open = here().open;
      if (a[0]?.trim()) tag(inline(a[0]));
      else if (open) run = { into: open.kind === 'table' ? open.block.rows.at(-1)[1] : open.block.items.at(-1).content, st: { font: '' } };
    } else if (name === 'RS') {
      flush();
      if (nest.length > MAX_NEST) deep++;
      else {
        const open = here().open;
        const item = open && open.kind !== 'table' ? open.block.items.at(-1) : null;
        if (open?.kind === 'table') here().open = null;
        nest.push({ out: item ? (item.children ??= []) : here().out, open: null });
      }
    } else if (name === 'RE') {
      flush();
      if (deep) deep--;
      else if (nest.length > 1) nest.pop();
    } else if (name === 'EX' || name === 'nf' || (name === 'Bd' && /-(?:literal|unfilled)/.test(c[2]))) {
      flush();
      code = { end: { EX: 'EE', nf: 'fi', Bd: 'Ed' }[name], lines: [] };
    } else if (name === 'TS') {
      flush();
      tbl = { fmt: [], head: false, tab: '\t', rows: [] };
    } else if (name === 'UR' || name === 'MT') {
      if (link) closeLink([]);
      const outer = into();
      const href = a[0] ? safeUrl(name === 'MT' ? `mailto:${a[0]}` : a[0]) : null;
      link = { href, words: a[0] ?? '', outer };
      run.into = []; // the link's words, until .UE
    } else if ((name === 'UE' || name === 'ME') && link) closeLink(inline(a.join(' ')));
    else if (FONTS[name]) {
      const fonts = FONTS[name];
      if (!a.length && fonts.length === 1) nextFont = fonts[0];
      else {
        const out = into();
        const joined = fonts.length > 1 ? a : [a.join(' ')];
        joined.forEach((x, i) => inline(x, { font: fonts[i % fonts.length] }, out));
        once();
      }
    } else if (DEFINE.has(name)) {
      note('man_kept_as_text', name, `.${name} is never defined or expanded; its words are kept`);
      const body = /^(?:ds|as)/.test(name) ? [a.slice(1).join(' ')] : [];
      if (/^(?:de|am)/.test(name)) {
        const end = a[1] ? `.${a[1]}` : '..';
        for (k++; k < all.length && all[k].trim() !== end && meter.spend((all[k].length + 2) * (nest.length + deep)); k++) body.push(all[k]);
        if (meter.over) k--; // the line it ran out on is cut with the rest
      }
      const kept = body.join(' ').trim();
      if (kept) inline(kept, { font: '' }, into());
    } else if (!QUIET.has(name) && name) {
      if (name === 'It') flush();
      note('man_kept_as_text', name, `.${name} has no doc form; its words are kept`);
      if (a.length) inline(a.join(' '), run?.st ?? { font: '' }, into());
      once();
    }
  }
  if (code) endCode();
  if (tbl) endTable();
  flush();
  if (!cut && meter.over) cut = budgetNotice(meter, `/blocks/${Math.max(0, top.length - 1)}`, all.length, 1);
  if (cut) notices.push(cut);
  const doc = importMeta({ ...(title ? { title } : {}), ...(Object.keys(meta).length ? { meta } : {}), blocks: top });
  return { doc, notices };
}
