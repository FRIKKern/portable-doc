// SPDX-License-Identifier: Apache-2.0
// fromTextile: Textile, as Redmine's issues and wikis and older wikis keep it, as a doc; what toTextile
// (textile.js) writes reads back with its words. Read line by line:
//   h1. to h6., (#id) the heading's id         headings; another (class), {style} or [lang] is dropped
//   *b* **b** _i_ __i__ -s- +u+ @code@         strong, em, strike, underline, code; ^sup^ ~sub~ text marks
//   [*b*], a mark in [ ] where it touches words the same mark
//   "words":url, "words(title)":url            links when safeUrl keeps them, else their words
//   * and # items, nested by repeat            lists, eight levels at most
//   |_. head| and |cell| rows                  a table, a first row of head cells its head
//   bc. bc.. pre. <pre><code class="lang">     code, as written; bc.. runs to the next block signature
//   bq. bq..                                   blockquotes; a last line "— name" their cite
//   !src(alt)! !src!:url                       images, kept as their address and never fetched
//   fnN. paragraphs                            the doc's footnote block, each [N] in the text its note's
//   &#n; &#xn; &amp; …                         the character
// Every line is charged to the import's work meter (import-work.js) before it is read, every inline run,
// table cell and closer search too; where the work passes the budget the rest is one plain paragraph
// with the budget's notice. Nothing is fetched and nothing outside the text is read.

import { CELL_WORK, budgetNotice, meterFor } from './import-work.js';
import { safeImageUrl, safeUrl } from './util.js';

const text = (value) => ({ type: 'text', value });
const BLANK = /^[ \t]*$/;
const ITEM = /^([*#]+)[ \t]+(.*)$/;
// A block signature: its name, its attributes ((class#id) {style} [lang] < > =), one or two dots.
const SIG = /^(h[1-6]|pre|p|bq|bc|notextile|fn\d{1,9})((?:\([^()\n]*\)|\{[^{}\n]*\}|\[[^[\]\n]*\]|[<>=])*)(\.\.?)(?:[ \t]|$)/;
const PRE = /^<pre\b[^>\n]*>/i;
const TOKEN = /&(?:#\d{1,7}|#x[0-9a-f]{1,6}|[a-z]{2,8});|\*\*|__|[*_\-+^~@[\]"!]|<code>|(?:https?|ftp):\/\/[^\s<>()[\]{}|!"'\\*]+/gi;
const SPECIAL = /[*_\-+^~@[\]"!&<:]/;
const MARK = { '*': 'strong', '**': 'strong', _: 'em', __: 'em', '-': 'strike', '+': 'underline', '^': 'sup', '~': 'sub' };
const ENTITY = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0', mdash: '\u2014', ndash: '\u2013', hellip: '\u2026' };
const WORD = /[\p{L}\p{N}]/u;
const MOST_MARKERS = 8;

function entity(e) {
  if (e[1] !== '#') return ENTITY[e.slice(1, -1).toLowerCase()] ?? e;
  const code = e[2] === 'x' || e[2] === 'X' ? parseInt(e.slice(3), 16) : parseInt(e.slice(2), 10);
  return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '\uFFFD';
}
// An address ends before the punctuation after it, and before a ) it does not open.
const trail = (href) => {
  const cut = href.replace(/[.,;:!?]+$/, '');
  return cut.endsWith(')') && !cut.includes('(') ? trail(cut.slice(0, -1)) : cut;
};
const decode = (s) => s.replace(/&(?:#\d{1,7}|#x[0-9a-f]{1,6}|[a-z]{2,8});/gi, entity);
function merge(nodes) {
  const out = [];
  for (const n of nodes) {
    if (n.type === 'text' && !n.marks && out.at(-1)?.type === 'text' && !out.at(-1).marks) out.at(-1).value += n.value;
    else if (n.type !== 'text' || n.value !== '') out.push(n);
  }
  return out;
}
const alt = (image) => image.alt || image.src;
const plain = (nodes) => nodes.map((n) => (n.type === 'text' || n.type === 'code' ? n.value : n.type === 'file' ? alt(n.image) : plain(n.children ?? []))).join('');
// Inline nodes on one line: images as their alt or address, whitespace runs one space, the ends trimmed.
function flat(nodes) {
  const out = merge(nodes.map((n) => (n.type === 'file' ? text(alt(n.image)) : n.type === 'text' && !n.marks ? text(n.value.replace(/\s+/g, ' ')) : n)));
  if (out[0]?.type === 'text' && !out[0].marks) out[0].value = out[0].value.trimStart();
  if (out.at(-1)?.type === 'text' && !out.at(-1).marks) out.at(-1).value = out.at(-1).value.trimEnd();
  return out.filter((n) => n.type !== 'text' || n.value !== '');
}

/** Textile as { doc, notices }. `limits`: the import's limits or meter. Never throws. */
export function fromTextile(textile, limits) {
  const meter = meterFor(limits);
  let src = typeof textile === 'string' ? textile.replace(/^\uFEFF/, '') : '';
  if (src.includes('\r')) src = src.replace(/\r\n?/g, '\n');
  const all = src.split('\n');
  if (all.at(-1) === '') all.pop();
  let cut = null;
  const notices = [];

  // The footnotes' numbers as written, each to its place in the doc's footnote block: one look at each line.
  const numbers = new Map();
  for (let j = 0; j < all.length && meter.spend(2); j++) {
    const n = all[j].startsWith('fn') && SIG.exec(all[j])?.[1].slice(2);
    if (n) numbers.set(Number(n), 0);
  }
  [...numbers.keys()].sort((a, b) => a - b).forEach((n, i) => numbers.set(n, i + 1));

  function inline(s, linked = false) {
    if (!meter.spend(s.length + 1)) return [text(s)];
    if (!SPECIAL.test(s)) return [text(s)];
    const toks = [...s.matchAll(TOKEN)].map((m) => ({ at: m.index, end: m.index + m[0].length, v: m[0] }));
    const space = (i) => i < 0 || i >= s.length || /\s/.test(s[i]);
    // A mark hugs its words and stands apart from the words around it; ^ and ~ may sit inside a word.
    const inWord = (t) => toks[t].v === '^' || toks[t].v === '~';
    const opens = (t) => !space(toks[t].end) && (inWord(t) || !WORD.test(s[toks[t].at - 1] ?? ''));
    const closes = (t) => !space(toks[t].at - 1) && (inWord(t) || !WORD.test(s[toks[t].end] ?? ''));
    // Each closer's token indexes, ascending; the first after `t` and before `b` by binary search.
    const at = {};
    toks.forEach((k, t) => {
      if (MARK[k.v] || k.v === '@' ? closes(t) : k.v === ']' || k.v === '"' || k.v === '!') (at[k.v] ??= []).push(t);
    });
    // Where the next </code> is, found once per stretch: -1 for none left.
    let codeEnd = -2;
    const closeCode = (from) => (codeEnd === -1 || codeEnd >= from ? codeEnd : (codeEnd = s.indexOf('</code>', from)));
    const after = (v, t, b) => {
      const list = at[v] ?? [];
      let lo = 0;
      let hi = list.length;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (list[mid] > t) hi = mid;
        else lo = mid + 1;
      }
      return lo < list.length && list[lo] < b ? list[lo] : -1;
    };
    // The first token at or after position `p`, from token `t` on.
    const past = (t, p) => {
      while (t < toks.length && toks[t].at < p) t++;
      return t - 1;
    };
    const build = (a, b, from, to, inLink) => {
      const out = [];
      let pos = from;
      for (let t = a; t < b; t++) {
        const k = toks[t];
        if (k.at < pos) continue;
        if (k.at > pos) out.push(text(s.slice(pos, k.at)));
        pos = k.end;
        const v = k.v;
        let c;
        let m;
        if (v[0] === '&') out.push(text(entity(v)));
        else if (/^[a-z]+:/i.test(v)) out.push(text(v));
        else if (v === '[' && (m = /^(\d{1,9})\]/.exec(s.slice(k.end, k.end + 11))) && numbers.has(Number(m[1]))) {
          // A footnote marker: its note's place in the footnote block.
          out.push(text(`[${numbers.get(Number(m[1]))}]`));
          pos = k.end + m[0].length;
        } else if (v === '[' && /[*_\-+^~@"]/.test(s[k.end] ?? '') && (c = after(']', t, b)) > t + 1 && toks[c].at > k.end + 1) {
          // A mark or link in [ ], as Textile writes one that touches a word: the same, the brackets dropped.
          for (const n of build(t + 1, c, k.end, toks[c].at, inLink)) out.push(n);
          [t, pos] = [c, toks[c].end];
        } else if (v === '@' && opens(t) && (c = after('@', t, b)) > t) {
          out.push({ type: 'code', value: s.slice(k.end, toks[c].at) });
          [t, pos] = [c, toks[c].end];
        } else if (v.toLowerCase() === '<code>' && (c = closeCode(k.end)) >= 0 && c + 7 <= to) {
          out.push({ type: 'code', value: decode(s.slice(k.end, c)) });
          [t, pos] = [past(t, c + 7), c + 7];
        } else if (MARK[v] && opens(t) && (c = after(v, t, b)) > t && toks[c].at > k.end) {
          const kids = build(t + 1, c, k.end, toks[c].at, inLink);
          out.push(v === '^' || v === '~' ? { type: 'text', value: plain(kids), marks: [MARK[v]] } : { type: MARK[v], children: kids });
          [t, pos] = [c, toks[c].end];
        } else if (v === '"' && (c = after('"', t, b)) > t && s[toks[c].end] === ':' && (m = /^[^\s\]]+/.exec(s.slice(toks[c].end + 1, to)))) {
          // "words":url or "words(title)":url; the address ends before trailing punctuation.
          const href = trail(m[0]);
          const end = toks[c].end + 1 + href.length;
          const raw = s.slice(k.end, toks[c].at);
          const titled = /\(([^()]*)\)$/.exec(raw);
          const words = build(t + 1, c, k.end, titled ? toks[c].at - titled[0].length : toks[c].at, true);
          const safe = !inLink && href ? safeUrl(decode(href)) : null;
          if (safe) out.push({ type: 'link', href: safe, ...(titled && titled[1].trim() ? { title: decode(titled[1].trim()) } : {}), children: flat(words) });
          else for (const n of words) out.push(n);
          [t, pos] = [past(c, end), end];
        } else if (v === '!' && (c = after('!', t, b)) > t && (m = /^((?:[<>=]|\{[^{}]*\}|\([^()]*\))*)([^\s()<>={][^\s()]*)(?:\(([^()]*)\))?$/.exec(s.slice(k.end, toks[c].at)))) {
          // !src(alt)!, with !src!:url the image's link, which a doc's image has no place for.
          const url = decode(m[2]);
          const safe = /(?:^|[/\\])\.\.(?:[/\\]|$)/.test(url) ? null : safeImageUrl(url);
          const words = m[3] ? decode(m[3]) : '';
          out.push(safe && !inLink ? { type: 'file', image: { type: 'image', src: safe, ...(words ? { alt: words } : {}) } } : text(words || url));
          pos = toks[c].end;
          const link = s[pos] === ':' ? /^:[^\s\]]+/.exec(s.slice(pos, to)) : null;
          if (link) pos += trail(link[0]).length;
          t = past(c, pos);
        } else out.push(text(v));
      }
      if (to > pos) out.push(text(s.slice(pos, to)));
      return merge(out);
    };
    return build(0, toks.length, 0, s.length, linked);
  }

  // Lines up to j charged once each, a list line once per level it sits in. False once the meter is over.
  let charged = 0;
  const pay = (j) => {
    for (; charged <= j && charged < all.length; charged++) {
      const item = ITEM.exec(all[charged]);
      meter.spend((Math.min(MOST_MARKERS, item?.[1].length ?? 1) + 1) * (all[charged].length + 2));
    }
    return !meter.over;
  };
  const starter = (l) => BLANK.test(l) || SIG.test(l) || PRE.test(l) || ITEM.test(l) || /^\||^-{3,}[ \t]*$/.test(l);
  // The first line from j that `ends` takes (all.length for none), each line paid for; -1 once the meter is over.
  const until = (j, ends) => {
    for (; j < all.length; j++) {
      if (!pay(j)) return -1;
      if (ends(j)) return j;
    }
    return all.length;
  };
  // An extended block runs to the next block signature that opens a paragraph.
  const extEnd = (j) => until(j, (i) => SIG.test(all[i]) && BLANK.test(all[i - 1]));
  // The first line from j holding </pre>, each line looked at once: queries only move forward.
  let preHit = -1;
  const preEnd = (j) => {
    if (preHit >= j) return preHit;
    preHit = until(Math.max(j, preHit + 1), (i) => all[i].includes('</pre>'));
    return preHit;
  };

  const notes = [];
  const noted = new Set();
  function paragraph(words, out) {
    let run = [];
    const flush = () => {
      const content = flat(run);
      if (content.length) out.push({ type: 'paragraph', content });
      run = [];
    };
    for (const n of inline(words)) {
      if (n.type !== 'file') run.push(n);
      else (flush(), out.push(n.image));
    }
    flush();
  }
  // Lines in groups parted by blank lines.
  const groups = (body) => body.join('\n').split(/\n[ \t]*\n\s*/).filter((g) => !BLANK.test(g));
  const code = (out, value, lang = '') => value.trim() && out.push({ type: 'code', value, ...(lang ? { lang } : {}) });

  function signed(m, body, out) {
    const [, name, attrs, dots] = m;
    if (name[0] === 'h') {
      const content = flat(inline(body.join('\n')));
      const id = /\([^()#]*#([A-Za-z][\w-]*)\)/.exec(attrs)?.[1];
      if (content.length) out.push({ type: 'heading', level: Number(name[1]), content, ...(id ? { id } : {}) });
    } else if (name === 'bc' || name === 'pre') code(out, (BLANK.test(body[0]) ? body.slice(1) : body).join('\n').replace(/\n[ \t\n]*$/, ''));
    else if (name === 'bq') {
      const said = body.filter((l) => !BLANK.test(l));
      const cite = said.length > 1 && said.at(-1).startsWith('\u2014 ') ? plain(inline(said.pop().slice(2))).trim() : '';
      const content = merge(groups(said).flatMap((g, i) => (i ? [text('\n'), ...flat(inline(g))] : flat(inline(g)))));
      if (content.length || cite) out.push({ type: 'blockquote', content, ...(cite ? { cite } : {}) });
    } else if (name.startsWith('fn')) {
      // A note: its place from its number; a number written twice keeps its first note.
      const n = numbers.get(Number(name.slice(2)));
      if (n && !noted.has(n)) (noted.add(n), notes.push({ n, text: plain(flat(inline(body.join('\n')))) }));
    }
    else for (const g of dots === '..' ? groups(body) : [body.join('\n')]) paragraph(g, out);
  }

  function parse() {
    const out = [];
    for (let k = 0, c, m; k < all.length && cut === null; ) {
      if (!pay(k)) {
        cut = k;
        break;
      }
      const l = all[k];
      if (BLANK.test(l)) k++;
      else if ((m = SIG.exec(l))) {
        const code = m[1] === 'bc' || m[1] === 'pre';
        const end = m[3] === '..' ? extEnd(k + 1) : until(k + 1, (i) => (code ? BLANK.test(all[i]) : starter(all[i])));
        if (end < 0) cut = k;
        else (signed(m, [l.slice(m[0].length), ...all.slice(k + 1, end)], out), (k = end));
      } else if (PRE.test(l) && (c = preEnd(k)) >= 0 && c < all.length) {
        // <pre>, <pre><code class="lang">: the source as written, up to </pre>.
        const body = all.slice(k, c + 1).join('\n');
        const inner = body.slice(PRE.exec(l)[0].length, body.indexOf('</pre>', body.length - all[c].length));
        const lang = /^<code\b[^>]*\bclass="(?:language-)?([\w+#.-]+)"[^>]*>/i.exec(inner)?.[1].toLowerCase() ?? '';
        code(out, inner.replace(/^<code\b[^>]*>/i, '').replace(/<\/code>\s*$/i, '').replace(/^\n|\n$/g, ''), lang);
        k = c + 1;
      } else if (preHit < 0 && PRE.test(l)) cut = k;
      else if (/^-{3,}[ \t]*$/.test(l)) (out.push({ type: 'divider' }), k++);
      else if (l.startsWith('|')) {
        const rows = [];
        for (; k < all.length && all[k].startsWith('|'); k++) {
          const row = pay(k) && cells(all[k].trim());
          if (!row) {
            cut = k;
            break;
          }
          if (row.length) rows.push(row);
        }
        const width = rows.reduce((w, r) => Math.max(w, r.length), 0);
        const head = rows.length > 1 && rows[0].every((x) => x.head);
        const fill = (r) => r.map((x) => x.content).concat(Array.from({ length: width - r.length }, () => []));
        if (rows.length) out.push({ type: 'table', ...(head ? { head: fill(rows[0]) } : {}), rows: rows.slice(head ? 1 : 0).map(fill) });
      } else if (ITEM.test(l)) {
        const stack = [];
        for (; k < all.length && pay(k) && (m = ITEM.exec(all[k])); k++) {
          const marks = m[1].slice(0, MOST_MARKERS);
          while (stack.length > marks.length || (stack.length && stack.some((s, i) => s.ordered !== (marks[i] === '#')))) stack.pop();
          while (stack.length < marks.length) {
            const list = { type: 'list', ordered: marks[stack.length] === '#', items: [] };
            const parent = stack.at(-1)?.items;
            if (!parent) out.push(list);
            else {
              if (!parent.length) parent.push({ content: [] });
              (parent.at(-1).children ??= []).push(list);
            }
            stack.push(list);
          }
          stack.at(-1).items.push({ content: flat(inline(m[2])) });
        }
        if (meter.over) cut = k;
      } else {
        const end = until(k + 1, (i) => starter(all[i]));
        if (end < 0) cut = k;
        else (paragraph(all.slice(k, end).join('\n'), out), (k = end));
      }
    }
    return out;
  }

  /** A row's cells, split at each |; a cell led by _. a head cell, other cell attributes dropped. Null past the budget. */
  function cells(row) {
    const parts = row.replace(/^\|/, '').replace(/\|$/, '').split('|');
    if (!meter.spend(parts.length * CELL_WORK)) return null;
    return parts.map((p) => {
      const a = /^((?:_|[<>=^~]|[\\/]\d+|\{[^{}]*\}|\([^()]*\))+)\.[ \t]/.exec(p);
      return { head: Boolean(a?.[1].includes('_')), content: flat(inline((a ? p.slice(a[0].length) : p).trim())) };
    });
  }

  const blocks = parse();
  if (cut !== null) {
    let at = 0;
    for (let i = 0; i < cut; i++) at += all[i].length + 1;
    const rest = src.slice(at).trim();
    if (rest) blocks.push({ type: 'paragraph', content: [text(rest)] });
    notices.push(budgetNotice(meter, `/blocks/${Math.max(0, blocks.length - 1)}`, cut + 1, all.length - cut));
  }
  if (notes.length) blocks.push({ type: 'footnote', notes: notes.sort((a, b) => a.n - b.n).map((n) => ({ text: n.text })) });
  return { doc: { blocks }, notices };
}
