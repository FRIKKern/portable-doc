// SPDX-License-Identifier: Apache-2.0
// fromMan: a roff man page (man(7), mdoc(7) in part) as a doc, the way back from toMan.
//   .TH name section date source   the title, name(section); meta.date and meta.version
//   .SH, .SS                       headings, level 2 and 3 (the next line's words when none follow)
//   .PP .P .LP, a blank line       a new paragraph
//   .TP (tag on the next line), .IP tag   a run of them one table of Option and Meaning, or a list when
//                                  the tags are bullets (\(bu, -, *), numbers (1.) or boxes ([x])
//   .RS / .RE                      nesting: what follows sits in the open item, MAX_NEST deep at most
//   .EX/.EE, .nf/.fi               a code block; .TS/.TE a tbl table
//   .B .I .BR .IR ..., \fB \fI \fR \f[B]   strong and em; \- \(em \[aq] \*(lq ... their characters
//   .UR/.UE, .MT/.ME               links, through safeUrl; in SEE ALSO, name(N) links ./name.N when
//                                  options.beside says that file sits beside the input
// mdoc: .Dd, .Dt, .Sh, .Ss, .Pp, .Bd -literal/.Ed, .Nm, .Fl, .Ar, .Xr; any other mdoc macro keeps its
// words, one notice per kind. Requests that read files or run anything (.so, .sy, .pi, .open, .nx, ...)
// are never acted on, one notice per kind; user macros and strings (.de, .am, .ds, ...) are never
// defined or expanded, their words kept as text. Work: each line is charged WORK_PER_BYTE a byte before
// it is read (its escapes and arguments are read once, left to right) and each tbl cell CELL_WORK, on the
// import's meter (import-work.js); past the budget the rest is one plain paragraph with the notice.

import { importMeta } from './import-meta.js';
import { CELL_WORK, budgetNotice, meterFor } from './import-work.js';
import { safeUrl } from './util.js';

const WORK_PER_BYTE = 4;
const MAX_NEST = 8;
const text = (value) => ({ type: 'text', value });
const NAMED = { em: '—', en: '–', aq: "'", dq: '"', lq: '“', rq: '”', oq: '‘', cq: '’', bu: '•', co: '©', rg: '®', tm: '™', rs: '\\', ha: '^', ti: '~', hy: '-', mi: '−', pl: '+', mu: '×', di: '÷', de: '°', '>=': '≥', '<=': '≤', '!=': '≠', '->': '→', '<-': '←', ua: '↑', da: '↓', sc: '§', ps: '¶', dg: '†', ga: '`', aa: '´', at: '@', sh: '#', Do: '$', sl: '/', ba: '|', lB: '[', rB: ']', lC: '{', rC: '}', Eu: '€', Po: '£', '+-': '±', ss: 'ß' };
const STRINGS = { lq: '“', rq: '”', R: '®', Tm: '™' };
const SIMPLE = { e: '\\', E: '\\', '\\': '\\', '-': '-', '.': '.', ' ': ' ', '~': ' ', 0: ' ', '`': '`', "'": '´', t: ' ', a: ' ' };
const DROPPED = new Set([...'&)|^%:,/{}cprudz']);
const DELIMITED = new Set([...'ABbCDhHlLNoRSvwxXZ']);
const NAMED_ARG = new Set([...'gkmMFYVn$']);
const FONTS = { B: 'B', 3: 'B', CB: 'B', I: 'I', 2: 'I', CI: 'I', BI: 'BI', 4: 'BI' };
const RUNS = new Set(['so', 'mso', 'pso', 'sy', 'pi', 'open', 'opena', 'nx', 'cf', 'trf', 'rd', 'close', 'write', 'writec', 'writem']);
const DEFINES = new Set(['de', 'de1', 'dei', 'am', 'am1', 'ami', 'ds', 'ds1', 'as', 'as1', 'rn', 'als', 'rm', 'ig']);
const ALT = { B: ['B'], I: ['I'], SB: ['B'], SM: [''], BR: ['B', ''], RB: ['', 'B'], BI: ['B', 'I'], IB: ['I', 'B'], IR: ['I', ''], RI: ['', 'I'] };
const MDOC = new Set('Ad An Ar Cd Cm Dv Er Ev Fa Fl Fn Ft Ic Li Lk Ms Mt Nm Ns Op Oo Oc Pa Pf Pq Ql Qq Sq Dq Sx Sy Em Tn Ux Va Vt Xr Bq Aq Ao Ac Bo Bc Do Dc Eo Ec Po Pc Qo Qc So Sc Xo Xc'.split(' '));
const QUIET = new Set(['Os', 'Bl', 'El', 'Ed', 'Bd', 'EE', 'fi', 'TE', 'YS', 'PD', 'IX', 'DT', 'UC', 'AT', 'SY', 'OP']);
const ARGS = /"((?:[^"]|"")*)"?|((?:\\.?|[^\s\\])+)/g;
const SEE = /\(([1-9][a-z]{0,3})\)/g;
const add = (out, list) => (list.forEach((x) => out.push(x)), out);

/** `\(xx`, `\[name]` or one character at s[i]: [name, the index after it]. */
function nameAt(s, i) {
  if (s[i] === '(') return [s.slice(i + 1, i + 3), i + 3];
  const end = s[i] === '[' ? s.indexOf(']', i) : i;
  return s[i] !== '[' ? [s[i] ?? '', i + 1] : end === -1 ? [s.slice(i + 1), s.length] : [s.slice(i + 1, end), end + 1];
}

/** A named character: its table entry, \[uXXXX] or \[charN]; '' for one it does not know. */
function named(name) {
  if (Object.hasOwn(NAMED, name)) return NAMED[name];
  const hex = /^u([0-9A-F]{4,6})$/.exec(name)?.[1];
  const n = hex ? parseInt(hex, 16) : Number(/^char(\d{1,7})$/.exec(name)?.[1]);
  return n > 31 && n <= 0x10ffff && !(n >= 0xd800 && n < 0xe000) ? String.fromCodePoint(n) : '';
}

/** `s` with its escapes read, as runs { f, s } pushed on `out`, `st.font` the font carried on. One pass, left to right. */
function expand(s, st, out = []) {
  let run = '';
  const put = () => (run && out.push({ f: st.font, s: run }), (run = ''));
  for (let i = 0; i < s.length; ) {
    const k = s.indexOf('\\', i);
    run += s.slice(i, k === -1 ? s.length : k);
    if (k === -1) break;
    const c = s[k + 1];
    i = k + 2;
    if (c === undefined || c === '"' || c === '#' || c === '!') break;
    if (Object.hasOwn(SIMPLE, c)) run += SIMPLE[c];
    else if (DROPPED.has(c)) continue;
    else if (c === '(' || c === '[' || c === '*' || c === 'f') {
      const [name, next] = nameAt(s, c === '(' || c === '[' ? k + 1 : i);
      i = next;
      if (c !== 'f') run += c === '*' ? (Object.hasOwn(STRINGS, name) ? STRINGS[name] : '') : named(name);
      else {
        put();
        [st.prev, st.font] = name === 'P' || name === '' ? [st.font, st.prev ?? ''] : [st.font, FONTS[name] ?? ''];
      }
    } else if (c === 's') {
      i += s[i] === '+' || s[i] === '-' ? 1 : 0;
      i = s[i] === '(' || s[i] === '[' ? nameAt(s, i)[1] : i + (/^[123]\d/.test(s.slice(i, i + 2)) ? 2 : /\d/.test(s[i] ?? '') ? 1 : 0);
    } else if (NAMED_ARG.has(c)) i = nameAt(s, s[i] === '+' || s[i] === '-' ? i + 1 : i)[1];
    else if (DELIMITED.has(c)) {
      const end = i < s.length ? s.indexOf(s[i], i + 1) : -1;
      if (c === 'C') run += named(s.slice(i + 1, end === -1 ? s.length : end));
      i = end === -1 ? s.length : end + 1;
    } else run += c;
  }
  put();
  return out;
}

const plainOf = (s) => expand(s, { font: '' }).map((r) => r.s).join('');
const push = (out, node) => (node.type === 'text' && out.at(-1)?.type === 'text' ? (out.at(-1).value += node.value) : out.push(node));
const mark = (f, s) => (f === 'B' ? { type: 'strong', children: [text(s)] } : f === 'I' ? { type: 'em', children: [text(s)] } : { type: 'strong', children: [{ type: 'em', children: [text(s)] }] });
const wordsOf = (n) => (Array.isArray(n) ? n.map(wordsOf).join('') : n.type === 'text' ? n.value : wordsOf(n.children ?? []));
const trimEnd = (out) => (out.at(-1)?.type === 'text' && !(out.at(-1).value = out.at(-1).value.trimEnd()) && out.pop(), out);

/** Runs as inline nodes: each font's words in its mark, white space collapsed, a space between two runs of one font in it. */
function nodesOf(items) {
  const runs = [];
  for (const it of items) {
    const [a, b] = [runs.at(-2), runs.at(-1)];
    if (!it.link && b?.f === it.f) b.s += it.s;
    else if (!it.link && a?.f === it.f && !b.link && b.s.trim() === '') (a.s += b.s + it.s), runs.pop();
    else runs.push(it.link ? it : { ...it });
  }
  const out = [];
  let space = true;
  for (const r of runs) {
    if (r.link) {
      const kids = nodesOf(r.link.segs);
      const href = safeUrl(r.link.href);
      if (!space) push(out, text(' '));
      if (href) out.push({ type: 'link', href, children: kids.length ? kids : [text(r.link.href)] });
      else kids.forEach((n) => push(out, n));
      space = false;
      continue;
    }
    const s = r.s.replace(/\s+/g, ' ').replace(space ? /^ / : /^$/, '');
    if (!s) continue;
    space = s.endsWith(' ');
    const [, lead, core, tail] = r.f ? /^( ?)(.*?)( ?)$/.exec(s) : [, '', '', s];
    for (const n of [lead && text(lead), core && mark(r.f, core), tail && text(tail)]) if (n) push(out, n);
  }
  return trimEnd(out);
}

/** A block's words as inline nodes, for a table cell (the groups inside it are final by then). */
function inlineOf(b) {
  if (b.type === 'code') return [text(b.value)];
  if (b.type === 'table') return [...(b.head ? [b.head] : []), ...b.rows].flat().flatMap((c) => [...c, text(' ')]);
  if (b.type === 'list') return b.items.flatMap((it) => [...it.content, text(' '), ...(it.children ?? []).flatMap(inlineOf)]);
  return [...(b.content ?? []), text(' ')];
}
const cell = (body) => trimEnd(body.flatMap(inlineOf).reduce((out, n) => (push(out, n.type === 'text' ? text(n.value) : n), out), []));

/** In SEE ALSO: each name(N), plain or its name in a font, a link to ./name.N when that file is beside the input. */
function seeAlso(nodes, beside) {
  const to = (name, sec) => (/^\w[\w.+-]*$/.test(name) && beside(`${name}.${sec}`) ? safeUrl(`./${name}.${sec}`) : null);
  const out = [];
  for (let i = 0; i < nodes.length; i++) {
    const n = nodes[i];
    const sec = nodes[i + 1]?.type === 'text' && /^\(([1-9][a-z]{0,3})\)/.exec(nodes[i + 1].value);
    const href = n.type !== 'text' && n.type !== 'link' && sec && to(wordsOf(n), sec[1]);
    if (href) out.push({ type: 'link', href, children: [n, text(sec[0])] }), (nodes[i + 1] = text(nodes[i + 1].value.slice(sec[0].length)));
    else if (n.type !== 'text') out.push(n);
    else {
      let at = 0;
      for (const m of n.value.matchAll(SEE)) {
        // The name before (N): up to 64 name characters back, so a long run of them is read once.
        let from = m.index;
        while (from > at && m.index - from < 64 && /[\w.+-]/.test(n.value[from - 1])) from--;
        const href = from < m.index && to(n.value.slice(from, m.index), m[1]);
        if (!href) continue;
        if (from > at) push(out, text(n.value.slice(at, from)));
        out.push({ type: 'link', href, children: [text(n.value.slice(from, m.index + m[0].length))] });
        at = m.index + m[0].length;
      }
      if (at < n.value.length) push(out, text(n.value.slice(at)));
    }
  }
  return out;
}

/**
 * A man page's text as { doc, notices }, read by the rules above. `limits` are the import's (or the meter
 * of an import under way); `options.title` the title when .TH gives none; `options.beside(name)` whether a
 * file of that name sits beside the input (without it no SEE ALSO entry links). Never throws.
 */
export function fromMan(source, limits, { title, beside = () => false } = {}) {
  const meter = meterFor(limits);
  const lines = (typeof source === 'string' ? source : '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split('\n');
  if (lines.at(-1) === '') lines.pop();
  const [blocks, notices, groups, seen, head, st] = [[], [], [], new Set(), {}, { font: '' }];
  let [levels, segs, link, wanted, code, tbl, define, section, line] = [[{ target: blocks }], [], null, null, null, null, null, '', 0];
  const top = () => levels.at(-1);
  const here = () => top().item?.body ?? top().target;
  const notice = (code, name, fix) => {
    if (!seen.has(`${code} ${name}`)) seen.add(`${code} ${name}`), notices.push({ code, name, path: `/blocks/${Math.max(0, blocks.length - 1)}`, line: line + 1, fix });
  };
  const closeLink = () => (link && segs.push({ link }), (link = null));
  const flush = () => {
    closeLink();
    const nodes = section === 'SEE ALSO' ? seeAlso(nodesOf(segs), beside) : nodesOf(segs);
    [segs, st.font] = [[], ''];
    if (nodes.length) here().push({ type: 'paragraph', content: nodes });
  };
  const endCode = () => (code?.some((l) => l.trim()) && here().push({ type: 'code', value: code.join('\n').trimEnd() }), (code = null));
  const openItem = (tag) => {
    flush();
    const words = wordsOf(tag).trim();
    const kind = /^[•·*\-+o–—]$/.test(words) ? 'bullet' : /^\d+[.)]$/.test(words) ? 'ordered' : /^\[[ xX]\]$/.test(words) ? 'task' : 'table';
    const level = top();
    if (level.group?.kind !== kind) {
      const block = kind === 'table' ? { type: 'table', head: [[text('Option')], [text('Meaning')]], rows: [] } : { type: 'list', ordered: kind === 'ordered', ...(kind === 'task' ? { task: true } : {}), items: [] };
      level.target.push(block);
      groups.push((level.group = { kind, block, items: [] }));
    }
    level.group.items.push((level.item = { tag, words, body: [] }));
  };
  /** A line's words, as what was wanted of them: a font for them, a tag, a heading, or the paragraph's next words. */
  const take = (runs) => {
    const to = wanted;
    wanted = null;
    if (to?.font !== undefined) return (wanted = to.then), take(runs.map((r) => ({ ...r, f: to.font || r.f })));
    if (to === 'tag') return openItem(nodesOf(runs));
    if (typeof to === 'number') {
      const content = nodesOf(runs);
      section = wordsOf(content).trim().toUpperCase();
      return content.length && blocks.push({ type: 'heading', level: to, content });
    }
    const into = link ? link.segs : segs;
    add(into, into.length ? [{ f: '', s: ' ' }, ...runs] : runs);
  };
  // .B and .I set their words in one font, a space between; .BR and the others alternate two fonts, no space between.
  const words = (args, fonts) => args.flatMap((a, k) => [...(k && fonts.length === 1 ? [{ f: fonts[0], s: ' ' }] : []), ...expand(a, { font: fonts[k % fonts.length] })]);
  const heading = (level, args) => {
    flush(), endCode();
    [levels, wanted] = [[{ target: blocks }], level];
    if (args.length) take(expand(args.join(' '), { font: '' }));
  };
  const keep = (words) => words.trim() && (flush(), here().push({ type: 'paragraph', content: [text(words.trim())] }));
  // mdoc's callable macros on a line: .Fl, .Ar, .Nm and .Xr read, any other dropped with its notice, the words kept.
  const mdoc = (args) => {
    const out = [];
    for (let k = 0; k < args.length; k++) {
      const [a, next] = [args[k], args[k + 1] !== undefined && !MDOC.has(args[k + 1]) ? args[k + 1] : null];
      if (out.length && a !== 'Ns' && args[k - 1] !== 'Ns') out.push({ f: '', s: ' ' });
      if (a === 'Fl' || a === 'Ar' || a === 'Nm') {
        if (a === 'Nm' && next !== null) head.nm ??= next;
        add(out, expand(a === 'Fl' ? `-${next ?? ''}` : (next ?? (a === 'Ar' ? 'file ...' : (head.nm ?? head.name ?? ''))), { font: a === 'Ar' ? 'I' : 'B' }));
        if (next !== null) k++;
      } else if (a === 'Xr') out.push({ f: '', s: `${plainOf(args[k + 1] ?? '')}(${plainOf(args[k + 2] ?? '')})` }), (k += 2);
      else if (MDOC.has(a)) a === 'Ns' || notice('man_mdoc_kept_as_text', a, `.${a} is an mdoc macro import does not read; its words are kept`);
      else add(out, expand(a, { font: '' }));
    }
    return out;
  };

  for (; line < lines.length; line++) {
    const raw = lines[line];
    if (!meter.spend(WORK_PER_BYTE * (raw.length + 1))) break;
    const control = raw[0] === '.' || raw[0] === "'";
    const body = control ? raw.slice(1).replace(/^[ \t]+/, '') : raw;
    if (control && body.startsWith('\\"')) continue;
    const name = control ? /^[^\s\\]*/.exec(body)[0] : '';
    const args = control ? [...body.slice(name.length).matchAll(ARGS)].map((m) => (m[1] ?? m[2]).replace(/""/g, '"')) : [];
    if (define) {
      if (control && name === define.end) (define.keep && keep(define.words.join(' '))), (define = null);
      else define.words.push(plainOf(raw).trim());
    } else if (tbl) {
      if (control && name === 'TE') {
        if (tbl.head && tbl.rows.length) tbl.block.head = tbl.rows.shift();
        if (tbl.rows?.length || tbl.block.head) here().push({ ...tbl.block, rows: tbl.rows });
        tbl = null;
      } else if (!tbl.rows) {
        // Options (a first line ending in ;), then format lines to one ending in a dot: a bold first of two or more is a head row.
        if (tbl.formats.length || tbl.options || !/;\s*$/.test(raw)) tbl.formats.push(raw);
        tbl.options = true;
        if (/\.\s*$/.test(raw)) [tbl.rows, tbl.head] = [[], tbl.formats.length > 1 && /b/i.test(tbl.formats[0])];
      } else if (!control && !/^\s*[_=]\s*$/.test(raw)) {
        const cells = raw.split('\t');
        if (!meter.spend(CELL_WORK * cells.length)) break;
        tbl.rows.push(cells.map((c) => nodesOf(expand(c, { font: '' }))));
      }
    } else if (code) {
      if (control && ['EE', 'fi', 'Ed'].includes(name)) endCode();
      else if (!control || Object.hasOwn(ALT, name)) code.push(control ? args.map(plainOf).join('') : plainOf(raw));
    } else if (!control) raw.trim() ? take(expand(raw, st)) : flush();
    else if (RUNS.has(name)) notice('man_request_ignored', name, `.${name} reads or writes a file or runs a command; import never does, so the line is left out`);
    else if (DEFINES.has(name)) {
      if (name !== 'ig') notice('man_macro_not_defined', name, `.${name} defines a macro or string; import never defines or expands one, and keeps its words as text`);
      if (/^(?:de|am|ig)/.test(name)) define = { end: (name === 'ig' ? args[0] : args[1]) ?? '.', words: [], keep: name !== 'ig' };
      else if (/^(?:ds|as)/.test(name)) keep(args.slice(1).map(plainOf).join(' '));
    } else if (name === 'TH' || name === 'Dt') {
      head.name = plainOf(args[0] ?? '');
      head.title = `${head.name}${args[1] ? `(${plainOf(args[1])})` : ''}`;
      if (name === 'TH') [head.date, head.version] = [args[2] && plainOf(args[2]), args[3] && plainOf(args[3])];
    } else if (name === 'Dd') [head.date, head.mdoc] = [plainOf(args.join(' ')).replace(/^\$Mdocdate:/, '').replace(/\$$/, '').trim(), true];
    else if (name === 'SH' || name === 'Sh' || name === 'SS' || name === 'Ss') heading(name[1] === 'H' || name[1] === 'h' ? 2 : 3, args);
    else if (['PP', 'P', 'LP', 'Pp', 'Lp', 'HP'].includes(name)) flush(), Object.assign(top(), { group: null, item: null });
    else if (name === 'sp' || name === 'br') flush();
    else if (name === 'TP') flush(), (wanted = 'tag');
    else if (name === 'IP') args[0] ? openItem(nodesOf(expand(args[0], { font: '' }))) : flush();
    else if (name === 'RS') flush(), levels.push({ target: levels.length <= MAX_NEST && top().item ? top().item.body : top().target });
    else if (name === 'RE') flush(), levels.length > 1 && levels.pop();
    else if (name === 'EX' || name === 'nf' || (name === 'Bd' && args.some((a) => a === '-literal' || a === '-unfilled'))) flush(), (code = []);
    else if (name === 'TS') flush(), (tbl = { block: { type: 'table' }, formats: [], rows: null });
    else if (name === 'UR' || name === 'MT') closeLink(), (link = { href: `${name === 'MT' ? 'mailto:' : ''}${plainOf(args[0] ?? '')}`, segs: [] });
    else if (name === 'UE' || name === 'ME') closeLink(), add(segs, expand(args[0] ?? '', { font: '' }));
    else if (name === 'ft') st.font = FONTS[args[0]] ?? '';
    else if (Object.hasOwn(ALT, name)) args.length ? take(words(args, ALT[name])) : (wanted = { font: ALT[name][0], then: wanted });
    else if (name === 'It') flush(), take(mdoc(args));
    else if (name === 'Nd') take([{ f: '', s: '- ' }, ...mdoc(args)]);
    else if (MDOC.has(name)) take(mdoc([name, ...args]));
    else if (/^[A-Z]/.test(name)) {
      if (!QUIET.has(name)) notice(head.mdoc ? 'man_mdoc_kept_as_text' : 'man_macro_kept_as_text', name, `.${name} is a macro import does not read; its words are kept`);
      if (args.length && (!QUIET.has(name) || name === 'SY' || name === 'OP')) take(name === 'OP' ? [{ f: '', s: '[' }, ...words(args, ['B', 'I']), { f: '', s: ']' }] : expand(args.join(' '), { font: name === 'SY' ? 'B' : '' }));
    }
  }
  const cut = line < lines.length ? line : null;
  if (define?.keep) keep(define.words.join(' '));
  flush(), endCode();
  for (const g of groups.reverse()) {
    if (g.kind === 'table') g.block.rows = g.items.map((it) => [it.tag, cell(it.body)]);
    else {
      const start = Number.parseInt(g.items[0].words, 10);
      if (g.kind === 'ordered' && start !== 1) g.block.start = start;
      g.block.items = g.items.map(({ words, body }) => {
        const [first, ...rest] = body[0]?.type === 'paragraph' ? body : [{ content: [] }, ...body];
        return { content: first.content, ...(rest.length ? { children: rest } : {}), ...(g.kind === 'task' ? { checked: /x/i.test(words) } : {}) };
      });
    }
  }
  if (cut !== null) {
    const rest = lines.slice(cut).join('\n').trim();
    if (rest) blocks.push({ type: 'paragraph', content: [text(rest)] });
    notices.push(budgetNotice(meter, `/blocks/${Math.max(0, blocks.length - 1)}`, cut + 1, lines.length - cut));
  }
  const named = head.title || (typeof title === 'string' && title.trim() ? title : undefined);
  const info = Object.fromEntries(['date', 'version'].filter((k) => head[k]).map((k) => [k, head[k]]));
  return { doc: importMeta({ ...(named ? { title: named } : {}), ...(Object.keys(info).length ? { meta: info } : {}), blocks }), notices };
}
