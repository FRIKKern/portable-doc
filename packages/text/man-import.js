// SPDX-License-Identifier: Apache-2.0
// fromMan: a roff man page (man(7); mdoc(7) in part) as a doc, a line at a time. .TH (mdoc .Dt, .Dd) gives the
// title, meta date and version; .SH and .SS (.Sh .Ss) headings 2 and 3; .PP .P .LP .sp (.Pp) end a paragraph;
// .TP then its tag line, or .IP with a tag, a row of a table of option and meaning (a bullet or number tag a list
// item); .RS .RE nest blocks in the last list item; .EX .EE, .nf .fi (.Bd -literal) code; .B .I .BR .IR … and
// \fB \fI \fR marks; \- \(em \[rs] and kin their characters; .UR .UE and .MT .ME links (safeUrl); in SEE ALSO a
// name(N) links ./name.N when beside('name.N') says that file is there. Any other macro keeps its words with one
// man_macro_kept notice per kind; .so .sy and other requests that run or read are never acted on
// (man_request_not_run), and .de .ds and kin never expanded (man_macro_not_expanded). Nothing is fetched or read.
// Every line is charged its length to the import's work meter; past the budget the rest is one paragraph.

import { importMeta } from './import-meta.js';
import { budgetNotice, meterFor } from './import-work.js';
import { MAX_DEPTH, safeUrl } from './util.js';

const NAMED = { em: '—', en: '–', aq: "'", dq: '"', rs: '\\', bu: '•', lq: '“', rq: '”', oq: '‘', cq: '’', co: '©', rg: '®', ga: '`', ti: '~', ha: '^', mi: '-', hy: '-', ul: '_', pl: '+', eq: '=', tm: '™', de: '°', mu: '×' };
// \f font, \[name] or \(xx character, \* string or \n register (dropped), \" or \# comment, any other \x.
const ESCAPE = /\\(?:f(?:\[([^\]\s]{0,8})\]|\((..)|(.))|\[([^\]\s]{0,32})\]|\((..)|[*n](?:\[[^\]\s]{0,32}\]|\(..|.)|(["#])|(.)|$)/g;
const FONT = { B: 'B', 3: 'B', I: 'I', 2: 'I', BI: 'BI', 4: 'BI', CB: 'B', CW: '', R: '', 1: '', '': '', P: null };
const FONTED = { B: 'B', I: 'I', SB: 'B', BI: 'BI', BR: 'BR', RB: 'RB', IR: 'IR', RI: 'RI', IB: 'IB' };
const RUN = new Set(['so', 'mso', 'sy', 'pi', 'open', 'opena', 'nx', 'cf', 'trf', 'pso', 'rd', 'ex', 'lf', 'output']);
const DEFINE = new Set(['de', 'de1', 'am', 'am1', 'ig', 'ds', 'ds1', 'as', 'as1', 'rn', 'als', 'char']);
const QUIET = new Set(['br', 'PD', 'ad', 'na', 'ne', 'in', 'ti', 'ft', 'ps', 'vs', 'll', 'hy', 'nh', 'ta', 'bp', 'ce', 'fl', 'ns', 'rs', 'nr', 'if', 'ie', 'el', 'tr', 'hw', 'UC', 'AT', 'DT', 'SM', 'Os', 'TS', 'TE', 'EE', 'fi', 'Ed', '']);
const SEE = /([A-Za-z0-9_][\w+.-]{0,63})\((\d[a-z]{0,4})\)/g;
const text = (value) => ({ type: 'text', value });
const plain = (pieces) => pieces.map((p) => p.text).join('');
const add = (list, more) => more.forEach((x) => list.push(x));
const args = (s) => [...s.matchAll(/"((?:[^"]|"")*)"?|(\S+)/g)].map((m) => (m[1] !== undefined ? m[1].replace(/""/g, '"') : m[2]));

/** A run of roff text as pieces { text, font }, from font `font` on; a font change lasts to the line's end. */
function decode(s, font = '') {
  const pieces = [];
  let [at, prev] = [0, ''];
  const put = (t) => t && pieces.push({ text: t, font });
  for (const m of s.matchAll(ESCAPE)) {
    put(s.slice(at, m.index));
    at = m.index + m[0].length;
    const name = m[1] ?? m[2] ?? m[3];
    if (m[6]) return pieces;
    if (name !== undefined) [prev, font] = [font, Object.hasOwn(FONT, name) ? (FONT[name] ?? prev) : ''];
    else if (m[4] !== undefined || m[5] !== undefined) put(NAMED[m[4] ?? m[5]] ?? '');
    else if (m[7] !== undefined) put(m[7] === 'e' ? '\\' : '~0 '.includes(m[7]) ? ' ' : /[&|^c%:)/,{}!]/.test(m[7]) ? '' : m[7]);
  }
  put(s.slice(at));
  return pieces;
}

const wrap = (font, node) => {
  const em = font.includes('I') ? { type: 'em', children: [node] } : node;
  return font.includes('B') ? { type: 'strong', children: [em] } : em;
};

/** Pieces as inline nodes: runs of one font and address merged, marks around them, links around those. */
function inline(pieces) {
  const runs = [];
  for (const p of pieces) {
    const last = runs.at(-1);
    if (last && last.font === p.font && last.href === p.href) last.text += p.text;
    else runs.push({ ...p });
  }
  if (runs.length) runs[0].text = runs[0].text.trimStart();
  if (runs.length) runs.at(-1).text = runs.at(-1).text.trimEnd();
  const out = [];
  for (const r of runs.filter((x) => x.text)) {
    const node = wrap(r.font, text(r.text));
    const last = out.at(-1);
    if (r.href && last?.type === 'link' && last.href === r.href) last.children.push(node);
    else out.push(r.href ? { type: 'link', href: r.href, children: [node] } : node);
  }
  return out;
}

/** A man page as { doc, notices }. `limits`: the import's (importLimits) or its meter; `beside(name)`: whether a file of that name sits beside the page. */
export function fromMan(man, limits, { beside } = {}) {
  const meter = meterFor(limits);
  const lines = (typeof man === 'string' ? man : '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split('\n');
  const count = lines.at(-1) === '' ? lines.length - 1 : lines.length;
  const [root, notices, seen, meta, ours] = [[], [], new Set(), {}, new WeakSet()];
  const frames = [{ blocks: root }];
  let [title, line, cut, para, code, skip, wait, font, link, section, over] = [undefined, 0, null, null, null, false, null, '', null, '', 0];
  // para: { pieces, into } the filled text open and the cell or item it goes in; code: its lines; wait: 'tag' or a
  // heading level for the next text line; font: .B or .I alone, the next line's; link: the .UR or .MT open.
  const top = () => frames.at(-1).blocks;
  const notice = (id, kind, fix) => seen.has(`${id} ${kind}`) || (seen.add(`${id} ${kind}`), notices.push({ code: id, kind, path: `/blocks/${root.length}`, line: line + 1, fix }));
  const seeAlso = (pieces) => {
    const said = plain(pieces);
    const found = [...said.matchAll(SEE)].filter((m) => beside(`${m[1]}.${m[2]}`));
    if (!found.length) return pieces;
    const out = [];
    let from = 0;
    for (const m of found) {
      out.push({ text: said.slice(from, m.index), font: '' }, { text: m[0], font: '', href: `./${m[1]}.${m[2]}` });
      from = m.index + m[0].length;
    }
    return [...out, { text: said.slice(from), font: '' }];
  };
  const flush = () => {
    const nodes = para && inline(beside && section === 'SEE ALSO' ? seeAlso(para.pieces) : para.pieces);
    if (para?.into) add(para.into, para.into.length && nodes.length ? [text(' '), ...nodes] : nodes);
    else if (nodes?.length) top().push({ type: 'paragraph', content: nodes });
    if (code?.some((l) => l.trim())) top().push({ type: 'code', value: code.join('\n').replace(/\n+$/, '') });
    para = code = null;
  };
  // A table row, in the table the rows before it are in; the text after it its meaning.
  const row = (tag) => {
    let table = top().at(-1);
    if (!ours.has(table)) (flush(), ours.add((table = { type: 'table', rows: [] })), top().push(table));
    table.rows.push([inline(tag), (para = { pieces: [], into: [] }).into]);
  };
  const textLine = (pieces) => {
    if (code) return void code.push(plain(pieces));
    if (link) for (const p of pieces) (p.href = link.href), (link.used = true);
    if (wait === 'tag') return void (row(pieces), (wait = null));
    if (wait) {
      flush();
      const words = inline(pieces);
      if (words.length) top().push({ type: 'heading', level: wait, content: words });
      return void ([section, wait] = [plain(pieces).trim().toUpperCase(), null]);
    }
    const prev = (para ??= { pieces: [] }).pieces.at(-1);
    if (prev) para.pieces.push({ text: ' ', font: '', href: prev.href && prev.href === link?.href ? prev.href : undefined });
    add(para.pieces, pieces);
  };
  // Out of one .RS; a list item's children left empty are dropped.
  const pop = () => frames.length > 1 && (!top().length && delete frames.at(-1).item?.children, frames.pop());
  const fonts = (name, words) => {
    if (!words.length) return void (font = FONT[name] ?? 'B');
    const pair = FONTED[name].length === 2 ? [...FONTED[name]] : null;
    textLine(pair ? words.flatMap((w, i) => decode(w, pair[i % 2].replace('R', ''))) : decode(words.join(' '), FONTED[name]));
  };

  for (; line < count; line++) {
    const raw = lines[line];
    if (!meter.spend(raw.length + 2)) {
      cut = line;
      break;
    }
    if (skip) {
      skip = !/^[.'][ \t]*\.\s*$/.test(raw);
      continue;
    }
    const m = /^[.'][ \t]*([^\s\\]*)[ \t]*(.*)$/.exec(raw);
    if (!m) {
      if (raw.trim() === '' && !code) flush();
      else textLine(decode(raw, font));
      if (raw.trim()) font = '';
      continue;
    }
    const [, name, rest] = m;
    if (/^[.'][ \t]*\\["#]/.test(raw) || (name === '' && !rest)) continue;
    const words = args(rest);
    if (code && !['EE', 'fi', 'Ed', 'sp'].includes(name)) {
      if (Object.hasOwn(FONTED, name)) fonts(name, words);
    } else if (name === 'TH' || name === 'Dt') {
      title = plain(decode(words[0] ?? '')) || undefined;
      if (name === 'TH' && words[2]) meta.date = words[2];
      if (name === 'TH' && words[3]) meta.version = words[3];
    } else if (name === 'Dd') meta.date = rest.replace(/^\$Mdocdate:\s*|\s*\$$/g, '').trim() || undefined;
    else if (/^S[HhSs]$/.test(name)) {
      flush();
      while (pop());
      [over, wait] = [0, /^S[Hh]$/.test(name) ? 2 : 3];
      if (words.length) textLine(decode(words.join(' ')));
    } else if (['PP', 'P', 'LP', 'HP', 'Pp', 'Lp', 'sp'].includes(name)) (code ? code.push('') : flush(), (wait = null));
    else if (name === 'TP') (flush(), (wait = 'tag'));
    else if (name === 'IP') {
      flush();
      wait = null;
      const tag = plain(decode(words[0] ?? '')).trim();
      const ordered = /^\d+[.)]$/.test(tag);
      if (ordered || /^[•*o-]$/.test(tag)) {
        const start = ordered ? Number.parseInt(tag, 10) : 1;
        let list = top().at(-1);
        if (list?.type !== 'list' || list.ordered !== ordered) top().push((list = { type: 'list', ordered, ...(start !== 1 ? { start } : {}), items: [] }));
        list.items.push({ content: (para = { pieces: [], into: [] }).into });
      } else if (tag) row(decode(words[0]));
    } else if (name === 'RS') {
      flush();
      const item = top().at(-1)?.items?.at(-1);
      if (frames.length >= MAX_DEPTH - 2) over++;
      else frames.push(item ? { blocks: (item.children ??= []), item } : { blocks: top() });
    } else if (name === 'RE') (flush(), over ? over-- : pop());
    else if (name === 'EX' || name === 'nf' || (name === 'Bd' && /-(?:literal|unfilled)/.test(rest))) code ??= (flush(), []);
    else if (name === 'Bd') flush();
    else if ((name === 'EE' || name === 'fi' || name === 'Ed') && code) flush();
    else if (name === 'UR' || name === 'MT') link = { href: safeUrl(name === 'MT' ? `mailto:${words[0] ?? ''}` : (words[0] ?? '')) ?? undefined, url: words[0] ?? '' };
    else if ((name === 'UE' || name === 'ME') && link) {
      if (!link.used && link.url) textLine([{ text: link.url, font: '' }]);
      link = null;
      if (words.length) (para ??= { pieces: [] }).pieces.push({ text: words.join(' '), font: '' });
    } else if (Object.hasOwn(FONTED, name)) fonts(name, words);
    else if (RUN.has(name)) notice('man_request_not_run', name, `.${name} is never run and reads nothing; import the page it names on its own`);
    else if (DEFINE.has(name)) {
      notice('man_macro_not_expanded', name, `.${name} is not expanded; the page's own macros keep their words`);
      skip = ['de', 'de1', 'am', 'am1', 'ig'].includes(name);
    } else if (!QUIET.has(name)) {
      notice('man_macro_kept', name, `.${name} is not read as a macro; its words are kept`);
      // mdoc's macro names among the words (.It Fl v) are left out.
      const kept = words.filter((w) => !/^[A-Z][a-z]{1,2}$/.test(w)).join(' ');
      if (kept) textLine(decode(kept));
    }
  }
  flush();
  if (cut !== null) {
    const rest = lines.slice(cut, count).join('\n').trim();
    if (rest) root.push({ type: 'paragraph', content: [text(rest)] });
    notices.push(budgetNotice(meter, `/blocks/${Math.max(0, root.length - 1)}`, cut + 1, count - cut));
  }
  return { doc: importMeta({ ...(title ? { title } : {}), ...(Object.keys(meta).length ? { meta } : {}), blocks: root }), notices };
}
