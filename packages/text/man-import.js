// SPDX-License-Identifier: Apache-2.0
// fromMan: a roff man page (man(7), and mdoc(7) in part) as a doc; what toMan (man.js) writes reads back with its words.
//   .TH name section date        the title, name(section), and meta.date; mdoc's .Dd and .Dt the same
//   .SH .SS (.Sh .Ss)            headings, level 2 and 3; a .SH with no words takes the next line
//   .PP .P .LP .HP (.Pp) .sp     paragraphs; text lines fill them
//   .TP tag-line .IP tag .TQ     items: bullet or number tags a list, other tags a two-column table of tag and
//                                meaning; .RS/.RE nest an item's list under it, to 8 levels
//   .EX/.EE .nf/.fi (.Bd/.Ed)    code blocks, lines as written; .TS/.TE a table, its cells split at tabs
//   .B .I .BR .IR .RB .RI .BI .IB, \fB \fI \fR \fP \f[B] \f(BI, .ft   strong and em
//   \- \(em \[aq] \e \& \[u2014] and the other named escapes   their characters; \" comments left out
//   .UR url / .UE, .MT addr / .ME  links through safeUrl; in SEE ALSO, name(N) links ./name.N when `beside`
//                                says that file sits beside the page
// Nothing is run, read or defined: .so .mso .pso .sy .pi .open .opena .nx .cf .trf give an include_not_followed
// notice and are left out; .de .am .ds .as .rn .als keep their lines as code with a markup_kept_as_text notice,
// and no macro or string a page defines is ever expanded; any other macro keeps its words, one notice per kind.
// Every line is charged to the import's work meter (import-work.js) before it is read, its length times one plus
// the .RS levels around it, each table cell CELL_WORK; past the budget the rest is one plain paragraph.

import { CELL_WORK, budgetNotice, meterFor } from './import-work.js';
import { safeUrl } from './util.js';

const text = (value) => ({ type: 'text', value });
const NAMED = { rs: '\\', dq: '"', aq: "'", em: '—', en: '–', hy: '-', mi: '−', bu: '•', lq: '“', rq: '”', oq: '‘', cq: '’', Fo: '«', Fc: '»', co: '©', rg: '®', tm: '™', Tm: '™', ti: '~', ha: '^', ga: '`', at: '@', sl: '/', ba: '|', br: '|', dg: '†', sc: '§', de: '°', mu: '×', di: '÷', '<=': '≤', '>=': '≥', '!=': '≠', '->': '→', '<-': '←', R: '®', ua: '↑', da: '↓', pl: '+', eq: '=', lB: '[', rB: ']', lC: '{', rC: '}', ct: '¢', ss: 'ß', 'fm': '′' };
// One-character escapes: what each stands for; those with a delimited argument (\h'1i') are left out whole.
const ONE = { '-': '-', e: '\\', '\\': '\\', '.': '.', '`': '`', "'": "'", ' ': ' ', '~': ' ', 0: ' ', t: '\t', '&': '', ')': '', '|': '', '^': '', '%': '', ':': '', c: '', '{': '', '}': '', p: '', r: '', u: '', d: '', a: '', E: '' };
const DELIMITED = new Set('hvwXDlLbxZRNSHABCOo');
const NAMED_ARG = new Set('fnFgkmMsY*$V');
const FONTS = { 1: 'R', 2: 'I', 3: 'B', 4: 'BI', P: 'P' };
const PLAIN = new Set(['br', 'in', 'ti', 'ad', 'na', 'hy', 'nh', 'ne', 'ps', 'vs', 'll', 'ce', 'bp', 'ns', 'rs', 'fam', 'ss', 'cs', 'pc', 'lt', 'PD', 'UC', 'AT', 'DT', 'ta', 'hw', 'Os', 'ig', 'tr', 'cp', 'do', 'nr', 'rr', 'if', 'ie', 'el', 'ev', 'ec', 'eo', 'cc', 'c2', 'mk', 'rt', 'YS']);
const RUNS = new Set(['so', 'mso', 'pso', 'sy', 'pi', 'open', 'opena', 'nx', 'cf', 'trf', 'rd', 'output', 'msoquiet']);
const DEFINES = new Set(['de', 'de1', 'dei', 'am', 'am1', 'ami', 'ds', 'ds1', 'as', 'as1', 'rn', 'als', 'char']);
const ALT = { B: ['B'], I: ['I'], SB: ['B'], SM: ['R'], BR: ['B', 'R'], RB: ['R', 'B'], IR: ['I', 'R'], RI: ['R', 'I'], BI: ['B', 'I'], IB: ['I', 'B'] };
// mdoc's callable macro names inside another's arguments: left out of its words (Fl gives its - to the next word).
const CALLABLE = new Set('Ac Ao Ap Aq Ar Bc Bo Bq Brc Bro Brq Cm Dc Do Dq Dv Em Er Ev Fa Fl Fn Ic Li Nm Ns Oc Oo Op Pa Pc Pf Po Pq Qc Ql Qo Qq Sc Sq Sx Sy Tn Va Vt Xr No'.split(' '));
const BULLET = /^(?:[•*·o+-]|\[[ xX]\])?$/;
const NUMBER = /^\d{1,9}[.)]$/;
// The most item levels built; a deeper item is an item of the last one.
const MOST = 8;

/** A man page as { doc, notices }. `limits`: the import's limits or its work meter; `beside(file)`: whether a file of that name sits beside the page. Never throws. */
export function fromMan(src, limits, { beside } = {}) {
  const meter = meterFor(limits);
  const all = (typeof src === 'string' ? src : '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split('\n');
  if (all.at(-1) === '') all.pop();
  const blocks = [];
  const kinds = new Map();
  const meta = {};
  let title;
  let line = 1;
  let font = 'R';
  let prev = 'R';
  let depth = 0;
  let para = [];
  let items = [];
  let link = null;
  let code = null;
  let section = '';
  let next = null;
  let pending = null;
  let once = null;

  const note = (code, kind, fix) => {
    const key = `${code} ${kind}`;
    if (kinds.has(key)) kinds.get(key).count++;
    else kinds.set(key, { code, importer: 'man', path: `/blocks/${blocks.length}`, line, kind, count: 1, fix });
  };
  const setFont = (f) => {
    const to = f === 'P' ? prev : /B/.test(f) && /I/.test(f) ? 'BI' : /B/.test(f) ? 'B' : /I/.test(f) ? 'I' : f === 'C' || /^C/.test(f) ? 'B' : 'R';
    prev = font;
    font = to;
  };
  const target = () => link?.kids ?? items.at(-1)?.runs ?? para;

  // `s` with its escapes read, as runs { f, t } in the fonts it sets. Each closer is searched for once from where the last search for it stopped.
  function runs(s, out = [], keepFont = true) {
    const found = new Map();
    const closer = (c, from) => {
      let at = found.get(c);
      if (at === undefined || (at !== -1 && at < from)) found.set(c, (at = s.indexOf(c, from)));
      return at;
    };
    // The name after an escape at `i`: [x], (xx or x; [name, end].
    const name = (i) => {
      if (s[i] === '[') {
        const end = closer(']', i + 1);
        return end === -1 ? [s.slice(i + 1), s.length] : [s.slice(i + 1, end), end + 1];
      }
      return s[i] === '(' ? [s.slice(i + 1, i + 3), i + 3] : [s[i] ?? '', i + 1];
    };
    let words = '';
    const put = (t) => {
      words += t;
    };
    const flush = () => {
      if (words) out.push({ f: font, t: words });
      words = '';
    };
    for (let i = 0; i < s.length;) {
      const at = s.indexOf('\\', i);
      if (at === -1) {
        put(s.slice(i));
        break;
      }
      put(s.slice(i, at));
      const c = s[at + 1];
      if (c === undefined) break;
      if (c === '"' || c === '#') break;
      if (NAMED_ARG.has(c)) {
        let [n, end] = name(at + 2);
        if (c === 's' && /[-+\d]/.test(s[at + 2] ?? '')) end = at + 2 + /^[-+]?\d{0,2}/.exec(s.slice(at + 2, at + 6))[0].length;
        if (c === 'f') {
          flush();
          setFont(FONTS[n] ?? (n === '' ? 'P' : n));
        } else if (c === '*') put(n === 'R' || n === 'Tm' || n === 'lq' || n === 'rq' ? NAMED[n] : '');
        i = end;
      } else if (c === '[' || c === '(') {
        const [n, end] = name(at + 1);
        const u = /^u([0-9A-Fa-f]{4,6})$/.exec(n);
        const cp = u ? parseInt(u[1], 16) : -1;
        put(u ? (cp <= 0x10ffff && (cp < 0xd800 || cp > 0xdfff) ? String.fromCodePoint(cp) : '') : NAMED[n] ?? (/^[a-z]{2}$/i.test(n) ? '' : n));
        i = end;
      } else if (DELIMITED.has(c)) {
        // \C'em' is a glyph by name; the rest move, draw or measure, and are left out.
        const end = s[at + 2] === undefined ? -1 : closer(s[at + 2], at + 3);
        if (c === 'C' && end !== -1) put(NAMED[s.slice(at + 3, end)] ?? '');
        i = end === -1 ? at + 2 : end + 1;
      } else {
        put(ONE[c] ?? c);
        i = at + 2;
      }
    }
    flush();
    if (!keepFont) font = 'R';
    return out;
  }
  const plainOf = (s) => runs(s, [], false).map((r) => r.t).join('');

  // Inline nodes with adjacent words joined, spaces collapsed and the ends trimmed.
  function tidy(list) {
    const out = [];
    for (const n of list) {
      if (n.type === 'text' && out.at(-1)?.type === 'text') out.at(-1).value += n.value;
      else out.push(n.type === 'text' ? text(n.value) : n);
    }
    for (const n of out) if (n.type === 'text') n.value = n.value.replace(/\s+/g, ' ');
    if (out[0]?.type === 'text') out[0].value = out[0].value.trimStart();
    if (out.at(-1)?.type === 'text') out.at(-1).value = out.at(-1).value.trimEnd();
    return out.filter((n) => n.type !== 'text' || n.value !== '');
  }
  const marked = (f, t) => (t.trim() === '' || f === 'R' ? text(t) : f === 'B' ? { type: 'strong', children: [text(t)] } : f === 'I' ? { type: 'em', children: [text(t)] } : { type: 'strong', children: [{ type: 'em', children: [text(t)] }] });
  // Runs (and links) as inline nodes.
  function nodes(list) {
    const out = [];
    for (const r of list) {
      const last = out.at(-1);
      if (r.kids) {
        const kids = nodes(r.kids);
        if (r.href !== null) out.push({ type: 'link', href: r.href, children: kids.length ? kids : [text(r.words)] });
        else for (const n of kids.length ? kids : [text(r.words)]) out.push(n);
      } else if (last && !last.type && last.f === r.f) last.t += r.t;
      else out.push({ f: r.f, t: r.t });
    }
    return tidy(out.map((n) => (n.type ? n : marked(n.f, n.t))));
  }
  const plain = (list) => list.map((n) => (n.type === 'text' ? n.value : plain(n.children ?? []))).join('');

  // In SEE ALSO, name(N), or a name in bold or italic and then (N), a link to ./name.N when beside says that file is there.
  function seeAlso(content) {
    if (section !== 'SEE ALSO' || typeof beside !== 'function') return content;
    const there = (file) => {
      try {
        return /^\w[\w.+-]*$/.test(file) && !file.includes('..') && beside(file) === true;
      } catch {
        return false;
      }
    };
    const out = [];
    const list = content.slice();
    for (let i = 0; i < list.length; i++) {
      const n = list[i];
      const after = list[i + 1];
      const num = n.type !== 'text' && n.type !== 'link' && after?.type === 'text' ? /^\((\d\w{0,3})\)/.exec(after.value) : null;
      if (num && there(`${plain([n])}.${num[1]}`)) {
        out.push({ type: 'link', href: `./${plain([n])}.${num[1]}`, children: [n, text(num[0])] });
        list[i + 1] = text(after.value.slice(num[0].length));
        continue;
      }
      if (n.type !== 'text') {
        out.push(n);
        continue;
      }
      let from = 0;
      for (const x of n.value.matchAll(/(\w[\w.+-]*)\((\d\w{0,3})\)/g)) {
        if (!there(`${x[1]}.${x[2]}`)) continue;
        out.push(text(n.value.slice(from, x.index)), { type: 'link', href: `./${x[1]}.${x[2]}`, children: [text(x[0])] });
        from = x.index + x[0].length;
      }
      out.push(text(n.value.slice(from)));
    }
    return tidy(out);
  }

  function endPara() {
    if (link) closeLink('');
    const content = seeAlso(nodes(para));
    if (content.length) blocks.push({ type: 'paragraph', content });
    para = [];
  }
  // The items read so far: runs of bullet or number tags lists (an .RS deeper item a list under the one before),
  // the rest tables of tag and meaning; what nests under a table row, or a table under a list item, its words.
  function endItems() {
    if (link) closeLink('');
    let k = 0;
    let level = 0;
    for (const it of items) it.level = level = Math.max(0, Math.min(it.depth - items[0].depth, level + 1, MOST));
    const kindOf = (it) => (BULLET.test(it.tag.trim()) ? 'ul' : NUMBER.test(it.tag.trim()) ? 'ol' : 'row');
    const take = (lv) => {
      const groups = [];
      while (k < items.length && items[k].level >= lv) {
        const it = items[k++];
        const kids = k < items.length && items[k].level > lv ? take(lv + 1) : [];
        let g = groups.at(-1);
        if (g?.kind !== kindOf(it)) groups.push((g = { kind: kindOf(it), all: [] }));
        g.all.push({ tag: nodes(it.tagRuns), content: nodes(it.runs), kids });
      }
      return groups;
    };
    const words = (groups) => groups.flatMap((g) => g.all.flatMap((e) => [text(' '), ...e.tag, text(' '), ...e.content, ...words(e.kids)]));
    const build = (g) => {
      if (g.kind === 'row') return { type: 'table', rows: g.all.map((e) => [e.tag, tidy([...e.content, ...words(e.kids)])]) };
      const item = (e) => {
        const lists = e.kids.filter((x) => x.kind !== 'row').map(build);
        const content = tidy([...e.content, ...words(e.kids.filter((x) => x.kind === 'row'))]);
        return lists.length ? { content, children: lists } : content;
      };
      return { type: 'list', ordered: g.kind === 'ol', items: g.all.map(item) };
    };
    for (const g of take(0)) blocks.push(build(g));
    items = [];
  }
  const endAll = () => {
    endPara();
    if (items.length) endItems();
  };
  function closeLink(after) {
    const l = link;
    link = null;
    target().push(l);
    if (after) runs(after, target());
  }
  function endCode() {
    if (code !== null) blocks.push({ type: 'code', value: code.join('\n') });
    code = null;
  }
  // Words in fonts: alternating for .BR and its kind, one font and a space between for .B and .I.
  function inline(list, fonts) {
    const out = target();
    const was = font;
    list.forEach((a, i) => {
      setFont(fonts[i % fonts.length]);
      runs(a, out);
      if (fonts.length === 1 && i < list.length - 1) out.push({ f: font, t: ' ' });
    });
    font = was;
    out.push({ f: font, t: ' ' });
  }
  // A text line, or a request's words: the tag of a .TP item (one more for .TQ), a heading's words, or more of what is open.
  function words(fill) {
    if (next === null) return fill();
    const holder = [];
    const open = link;
    link = { kids: holder };
    fill();
    link = open;
    const it = items.at(-1);
    if (next === 'head') heading(2, holder);
    else if (it.tagRuns.length) it.tagRuns = [...it.tagRuns, { f: 'R', t: ', ' }, ...holder];
    else it.tagRuns = holder;
    if (it && next === 'tag') it.tag = it.tagRuns.map((r) => r.t ?? '').join('');
    next = null;
  }
  function heading(level, list) {
    const content = nodes(list);
    section = plain(content).trim().toUpperCase();
    if (content.length) blocks.push({ type: 'heading', level, content });
  }
  // A request's arguments: split at spaces, "quoted" ones whole ("" a quote inside).
  function args(s) {
    const out = [];
    for (const m of s.matchAll(/"((?:[^"]|"")*)"?|(\S+)/g)) out.push(m[1] !== undefined ? m[1].replace(/""/g, '"') : m[2]);
    return out;
  }
  const item = (tag, tagRuns) => {
    endPara();
    items.push({ depth, tag, tagRuns, runs: [] });
  };
  const mdocWords = (list) => {
    const out = [];
    let flag = false;
    for (const a of list) {
      if (a === 'Fl') flag = true;
      else if (CALLABLE.has(a)) continue;
      else {
        out.push(flag ? `-${a}` : a);
        flag = false;
      }
    }
    if (flag) out.push('-');
    return out;
  };

  const endPending = () => {
    if (pending) blocks.push({ type: 'code', value: pending.join('\n') });
    pending = null;
  };
  let cut = null;
  for (let k = 0; k < all.length; k++) {
    line = k + 1;
    const l = all[k];
    if (!meter.spend((depth + 1) * (l.length + 2))) {
      endPending();
      endCode();
      endAll();
      const rest = all.slice(k).join(' ').replace(/\s+/g, ' ').trim();
      if (rest) blocks.push({ type: 'paragraph', content: [text(rest)] });
      cut = budgetNotice(meter, `/blocks/${Math.max(0, blocks.length - 1)}`, k + 1, all.length - k);
      break;
    }
    if (pending) {
      // The lines of a definition (.de to ..) kept as written.
      if (/^[.']\.\s*$/.test(l)) endPending();
      else pending.push(l);
      continue;
    }
    const m = /^[.']\s*(\S*)\s*(.*)$/.exec(l);
    const req = m?.[1].startsWith('\\"') ? '\\"' : m?.[1];
    if (m && (req === '' || req === '\\"' || req.startsWith('\\#'))) continue;
    // In a code block a line is as written, a font request its words.
    if (code !== null && (!m || ALT[req] || req === 'br' || req === 'sp')) {
      if (req !== 'br') code.push(!m ? plainOf(l) : req === 'sp' ? '' : args(m[2]).map(plainOf).join(ALT[req].length > 1 ? '' : ' '));
      continue;
    }
    if (!m) {
      if (l.trim() === '') {
        if (next === null) endAll();
        continue;
      }
      words(() => {
        const was = font;
        if (once) setFont(once);
        runs(l, target());
        if (once) font = was;
        once = null;
        target().push({ f: font, t: ' ' });
      });
      continue;
    }
    const a = args(m[2]);
    if (code !== null && !['fi', 'EE', 'Ed', 'nf', 'EX'].includes(req)) endCode();
    switch (req) {
      case 'TH': case 'Dt':
        title = a[1] ? `${plainOf(a[0] ?? '')}(${plainOf(a[1])})` : plainOf(a[0] ?? '') || undefined;
        if (req === 'TH' && a[2]) meta.date = plainOf(a[2]);
        break;
      case 'Dd': if (m[2].trim()) meta.date = plainOf(m[2].replace(/^\$Mdocdate:\s*|\s*\$$/g, '')); break;
      case 'SH': case 'SS': case 'Sh': case 'Ss':
        endAll();
        depth = 0;
        if (a.length) {
          const list = [];
          for (const x of a) runs(`${x} `, list);
          heading(req === 'SH' || req === 'Sh' ? 2 : 3, list);
        } else next = 'head';
        break;
      case 'PP': case 'P': case 'LP': case 'HP': case 'Pp': case 'sp':
        if (items.length && depth > items[0].depth) target().push({ f: 'R', t: ' ' });
        else endAll();
        break;
      case 'TP': case 'TQ':
        if (req === 'TP' || !items.length) item('', []);
        next = 'tag';
        break;
      case 'IP': {
        const tagRuns = runs(a[0] ?? '', [], false);
        item(tagRuns.map((r) => r.t).join(''), tagRuns);
        break;
      }
      case 'RS': depth++; break;
      case 'RE': depth = Math.max(0, depth - 1); break;
      case 'EX': case 'nf': case 'Bd':
        endAll();
        code ??= [];
        break;
      case 'EE': case 'fi': case 'Ed': endCode(); break;
      case 'ft': setFont(a[0] ?? 'P'); break;
      case 'UR': case 'MT':
        if (link) closeLink('');
        link = { href: safeUrl(req === 'MT' ? `mailto:${plainOf(a[0] ?? '')}` : plainOf(a[0] ?? '')), kids: [], words: plainOf(a[0] ?? '') };
        break;
      case 'UE': case 'ME': if (link) closeLink(m[2].trim() ? `${m[2].trim()} ` : ''); break;
      case 'SY': endAll(); inline(a, ['B']); break;
      case 'OP': inline([`[${a.join(' ')}]`], ['R']); break;
      case 'TS': {
        endAll();
        let j = k + 1;
        let tab = '\t';
        let head = false;
        // Its options (tab(x)), then its format lines to the one ending in a stop; a first one with b a head row.
        if (/;\s*$/.test(all[j] ?? '')) tab = /tab\s*\((.)\)/.exec(all[j++])?.[1] ?? tab;
        const first = j;
        for (; j < all.length && !/^\.TE/.test(all[j]) && meter.spend(all[j].length + 2); j++) {
          if (j === first) head = /b/.test(all[j]);
          if (/\.\s*$/.test(all[j])) break;
        }
        const rows = [];
        for (j++; j < all.length && !/^\.TE/.test(all[j]) && meter.spend(all[j].length + 2); j++) {
          if (/^\s*[_=]\s*$/.test(all[j]) || /^[.']/.test(all[j])) continue;
          const cells = all[j].split(tab);
          if (!meter.spend(cells.length * CELL_WORK)) break;
          rows.push(cells.map((c) => nodes(runs(c.replace(/^T[{}]$/, ''), [], false))));
        }
        const width = rows.reduce((w, r) => Math.max(w, r.length), 0);
        const fill = (r) => r.concat(Array.from({ length: width - r.length }, () => []));
        if (rows.length) blocks.push({ type: 'table', ...(head ? { head: fill(rows[0]) } : {}), rows: rows.slice(head ? 1 : 0).map(fill) });
        // Past the budget: the line it stopped at is read again, and cut.
        k = meter.over ? j - 1 : j;
        break;
      }
      case 'Nm': case 'Nd': case 'Fl': case 'Ar':
        words(() => inline(req === 'Fl' ? mdocWords(['Fl', ...a]) : req === 'Nd' ? ['—', ...mdocWords(a)] : mdocWords(a), [req === 'Nm' ? 'B' : req === 'Ar' ? 'I' : 'R']));
        break;
      default:
        if (ALT[req]) {
          if (a.length) words(() => inline(a, ALT[req]));
          else if (ALT[req].length === 1) once = ALT[req][0];
        } else if (RUNS.has(req)) note('include_not_followed', req, `.${req} reads a file or runs a command; it is never read or run`);
        else if (DEFINES.has(req)) {
          note('markup_kept_as_text', req, `.${req} defines a macro or string; its lines are kept as code and never expanded`);
          endAll();
          if (/^(?:de|am)/.test(req)) pending = [l];
          else blocks.push({ type: 'code', value: l });
        } else if (!PLAIN.has(req)) {
          note('markup_kept_as_text', req, `.${req} has no doc form; its words are kept`);
          const kept = /^[A-Z][a-z]$/.test(req) ? mdocWords(a) : a;
          if (kept.length) words(() => inline(kept, ['R']));
        }
    }
  }
  endPending();
  endCode();
  endAll();
  const notices = [...kinds.values()];
  if (cut) notices.push(cut);
  return { doc: { ...(title ? { title } : {}), ...(Object.keys(meta).length ? { meta } : {}), blocks }, notices };
}
