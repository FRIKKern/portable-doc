// SPDX-License-Identifier: Apache-2.0
// fromTextile: Textile, as Redmine's issues and wikis and older wikis keep it, as a doc; what toTextile
// writes reads back with its words. Read block by block:
//   h1. to h6., h2(#id).                headings, (#id) the id; other (class), {style}, [lang] and < > = dropped
//   *b* **b** _i_ __i__ -s- +u+ @c@      strong, em, strikethrough, underline and code; [*b*] where a word
//                                        touches it; <code>c</code> code; ^sup^ and ~sub~ keep their words
//   "words":url "words(title)":url       links, kept when safeUrl keeps the address, never fetched
//   !src(alt)! !src!:url                 images (safeImageUrl), never read; in a paragraph a block of its own
//   * # ** #*                            lists, nested by the length of the marker run
//   |_. head|_. head| |cell|cell|        table rows, a first row of _. cells the head
//   bc. pre. <pre><code class="lang">    code; bc.. and bq.. are extended, to the next block signature
//   bq. bq..                             blockquotes
//   fnN. words                           the notes of one footnote block at the end; [N] markers stay as written
//   p. notextile. ---                    paragraphs, a divider
// Character references (&#42; &amp;) are decoded outside code. Every line is charged to the import's work
// meter (import-work.js) before it is read, times its list depth plus one, and every inline run and table
// cell as it is read, each table's whole size before it is built; where the work passes the budget the rest
// is one plain paragraph with the budget's notice. Each closer is searched for once. Nothing is fetched.

import { MAX_VALUE_DEPTH } from '@portable-doc/validate';
import { CELL_WORK, budgetNotice, meterFor } from './import-work.js';
import { safeImageUrl, safeUrl } from './util.js';

const text = (value) => ({ type: 'text', value });
const BLANK = /^[ \t]*$/;
// A block signature: its name, its attributes ((class#id) {style} [lang] < > =), one or two dots, a bq's :cite.
const SIG = /^(h[1-6]|p|bq|bc|pre|notextile|table|fn\d+\^?)((?:\([^()\n]*\)|\{[^{}\n]*\}|\[[^[\]\n]*\]|[<>=])*)(\.\.?)(?::\S*)?(?:[ \t]+|$)/;
const LIST = /^([*#]+)[ \t]+/;
const ROW = /^[ \t]*\|/;
const PRE = /^[ \t]*<pre\b[^>]*>(?:<code\b(?:[^>]*?\bclass="([^"]*)")?[^>]*>)?/i;
const CELL = /^(_?)((?:[<>=^~]|\\\d+|\/\d+|\([^()]*\)|\{[^{}]*\})*)\.[ \t]/;
const IMAGE = /!([<>=]*)([^\s!()]+)(?:\(([^()]*)\))?!(?::([^\s"<>\]]+))?/y;
const WORD = /[\p{L}\p{N}]/u;
const SPACE = /\s/;
const MARKS = { '*': 'strong', '**': 'strong', _: 'em', __: 'em', '-': 'strikethrough', '+': 'underline' };
const OPENERS = '*_-+^~@"![<';
// The most list levels built; a deeper item is an item of the last one.
const MOST_MARKS = 8;
const NAMED = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0' };
const point = (n) => (n > 0 && n <= 0x10ffff && (n < 0xd800 || n > 0xdfff) ? String.fromCodePoint(n) : '\uFFFD');
/** Text with its character references read. */
const decode = (s) => s.replace(/&(?:#(\d{1,7})|#[xX]([0-9a-fA-F]{1,6})|(amp|lt|gt|quot|apos|nbsp));/g, (_, d, h, name) => (name ? NAMED[name] : point(d ? Number(d) : parseInt(h, 16))));

function merge(nodes) {
  const out = [];
  for (const n of nodes) {
    if (n.type === 'text' && out.at(-1)?.type === 'text') out.at(-1).value += n.value;
    else if (n.type !== 'text' || n.value !== '') out.push(n);
  }
  return out;
}
// An image where only words can stand: its alt text, else its address.
const unfile = (nodes) => merge(nodes.map((n) => (n.type === 'file' ? text(n.image.alt ?? n.image.src) : n)));
function flat(nodes) {
  const out = unfile(nodes);
  if (out[0]?.type === 'text') out[0].value = out[0].value.trimStart();
  if (out.at(-1)?.type === 'text') out.at(-1).value = out.at(-1).value.trimEnd();
  return out.filter((n) => n.type !== 'text' || n.value !== '');
}
const plain = (nodes) => nodes.map((n) => (n.type === 'text' || n.type === 'code' ? n.value : plain(n.children ?? []))).join('');

/** A Textile page as { doc, notices }. `limits`: the import's limits or its work meter. Never throws. */
export function fromTextile(textile, limits) {
  const meter = meterFor(limits);
  const all = (typeof textile === 'string' ? textile : '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split('\n');
  if (all.at(-1) === '') all.pop();
  const blocks = [];
  const notes = new Map();
  const own = (b) => blocks.push(b);

  // Inline nodes of `s`; `linked` inside a link's words, where links and images are their words.
  function inline(s, linked = false, depth = 0) {
    if (!meter.spend(s.length + 1) || depth >= MAX_VALUE_DEPTH) return [text(decode(s))];
    const found = new Map();
    // The first place from `from` on where `m` closes a run (a mark's: no space before it, no word after it).
    // `from` only grows, so each place is looked at once, and a closer missing from one place is missing after it.
    const closer = (m, from, mark = true) => {
      let at = found.get(m);
      if (at === undefined || (at !== -1 && at < from)) {
        at = s.indexOf(m, from);
        while (mark && at !== -1 && (SPACE.test(s[at - 1]) || WORD.test(s[at + m.length] ?? ''))) at = s.indexOf(m, at + 1);
        found.set(m, at);
      }
      return at;
    };
    // The run that opens at i, as { nodes, end }, or null; `held` when it sits in [ ].
    const run = (i, held) => {
      const c = s[i];
      if (!held && c !== '[' && c !== '<' && i > 0 && WORD.test(s[i - 1])) return null;
      if (c === '[') {
        const r = OPENERS.includes(s[i + 1]) && s[i + 1] !== '[' ? run(i + 1, true) : null;
        return r && s[r.end] === ']' ? { nodes: r.nodes, end: r.end + 1 } : null;
      }
      if (c === '<') {
        if (!s.startsWith('<code>', i)) return null;
        const end = closer('</code>', i + 6, false);
        return end === -1 ? null : { nodes: [{ type: 'code', value: decode(s.slice(i + 6, end)) }], end: end + 7 };
      }
      if (c === '"') {
        const end = closer('":', i + 2, false);
        if (end === -1 || SPACE.test(s[i + 1]) || s.slice(i + 1, end).includes('"')) return null;
        const url = /[^\s"<>\]]*/y;
        url.lastIndex = end + 2;
        let href = url.exec(s)[0];
        // Trailing punctuation is the sentence's: anchored and greedy, so a long run of it is read once.
        if (!held) href = /^(?:.*[^.,;:!?])?/.exec(href)[0].replace(/\)$/, (p) => (href.includes('(') ? p : ''));
        if (href === '') return null;
        const words = s[end - 1] === ')' ? /^([^]*?\S)\s?\(([^()]*)\)$/.exec(s.slice(i + 1, end)) : null;
        const label = words ? words[1] : s.slice(i + 1, end);
        const kids = unfile(inline(label, true, depth + 1));
        const safe = linked ? null : safeUrl(href);
        const nodes = safe === null ? kids : [{ type: 'link', href: safe, ...(words?.[2].trim() ? { title: decode(words[2].trim()) } : {}), children: kids }];
        return { nodes, end: end + 2 + href.length };
      }
      if (c === '!') {
        IMAGE.lastIndex = i;
        const m = IMAGE.exec(s);
        if (!m) return null;
        const src = safeImageUrl(m[2]);
        const alt = decode(m[3] ?? '').trim();
        const image = { type: 'image', src, ...(alt ? { alt } : {}) };
        return { nodes: [src === null || linked ? text(alt || decode(m[2])) : { type: 'file', image }], end: IMAGE.lastIndex };
      }
      const m = (c === '*' || c === '_') && s[i + 1] === c ? c + c : c;
      const at = i + m.length;
      if (at >= s.length || SPACE.test(s[at])) return null;
      const end = closer(m, at + 1);
      if (end === -1) return null;
      const inner = s.slice(at, end);
      const nodes = m === '@' ? [{ type: 'code', value: inner }] : MARKS[m] ? [{ type: MARKS[m], children: unfile(inline(inner, linked, depth + 1)) }] : inline(inner, linked, depth + 1);
      return { nodes, end: end + m.length };
    };
    const out = [];
    let from = 0;
    for (let i = 0; i < s.length; i++) {
      if (!OPENERS.includes(s[i])) continue;
      const r = run(i, false);
      if (!r) continue;
      out.push(text(decode(s.slice(from, i))));
      for (const n of r.nodes) out.push(n);
      from = r.end;
      i = r.end - 1;
    }
    out.push(text(decode(s.slice(from))));
    return merge(out);
  }

  // A paragraph of `words`; each image in it a block of its own, where it stands.
  function paragraph(words) {
    let run = [];
    const flush = () => {
      const content = flat(run);
      if (content.length) own({ type: 'paragraph', content });
      run = [];
    };
    for (const n of inline(words)) {
      if (n.type !== 'file') run.push(n);
      else {
        flush();
        own(n.image);
      }
    }
    flush();
  }

  // Lines 0 to j charged to the meter, each its list depth plus one times its length; false once the meter is over.
  let charged = 0;
  const pay = (j) => {
    for (; charged <= j && charged < all.length; charged++) meter.spend(((LIST.exec(all[charged])?.[1].length ?? 0) + 1) * (all[charged].length + 2));
    return !meter.over;
  };
  const opens = (l) => SIG.test(l) || LIST.test(l) || ROW.test(l);
  let cut = null;
  let cutAt = null;
  let noPre = false;
  for (let k = 0; k < all.length;) {
    if (!pay(k)) {
      const words = decode(all.slice(k).join(' ')).replace(/\s+/g, ' ').trim();
      if (words) own({ type: 'paragraph', content: [text(words)] });
      cutAt = blocks.at(-1);
      cut = budgetNotice(meter, '', k + 1, all.length - k);
      break;
    }
    const l = all[k];
    let m;
    if (BLANK.test(l)) k++;
    else if ((m = SIG.exec(l))) {
      const [sig, name, attrs, dots] = m;
      if (name === 'table') {
        k++;
        continue;
      }
      const body = [l.slice(sig.length)];
      // An extended block runs to the next line that opens a block after a blank one; another to a blank line.
      for (k++; k < all.length && pay(k) && (dots === '..' ? !(SIG.test(all[k]) && BLANK.test(all[k - 1])) : !BLANK.test(all[k])); k++) body.push(all[k]);
      while (body.length > 1 && BLANK.test(body.at(-1))) body.pop();
      const cls = /\(([^()#]*)(?:#([^()]*))?\)/.exec(attrs);
      if (name[0] === 'h' && name.length === 2) {
        const content = flat(inline(body.join(' ')));
        const id = /^\S+$/.exec(cls?.[2]?.trim() ?? '')?.[0];
        if (content.length) own({ type: 'heading', level: Number(name[1]), ...(id ? { id } : {}), content });
      } else if (name === 'bc' || name === 'pre') {
        const lang = cls?.[1].trim().toLowerCase().replace(/^language-/, '');
        own({ type: 'code', value: body.join('\n'), ...(lang && /^[\w+#.-]+$/.test(lang) ? { lang } : {}) });
      } else if (name === 'bq') {
        const content = flat(inline(body.filter((b) => !BLANK.test(b)).join('\n')));
        if (content.length) own({ type: 'blockquote', content });
      } else if (name.startsWith('fn')) {
        const n = Number(name.slice(2).replace('^', ''));
        const note = plain(flat(inline(body.join(' '))));
        if (!notes.has(n)) notes.set(n, note);
      } else if (name === 'notextile') {
        if (body.join('').trim()) own({ type: 'paragraph', content: [text(body.join('\n').trim())] });
      } else if (name === 'p') paragraph(body.join('\n'));
    } else if (/^-{3,}[ \t]*$/.test(l)) {
      own({ type: 'divider' });
      k++;
    } else if (LIST.test(l)) {
      const lists = [];
      const stack = [];
      for (; k < all.length && pay(k) && (m = LIST.exec(all[k])); k++) {
        const depth = Math.min(MOST_MARKS, m[1].length);
        const ordered = m[1].at(-1) === '#';
        while (stack.length && stack.at(-1).depth > depth) stack.pop();
        let top = stack.at(-1);
        if (!top || top.depth < depth || top.list.ordered !== ordered) {
          const list = { type: 'list', ordered, items: [] };
          if (top && top.depth === depth) stack.pop();
          const parent = stack.at(-1)?.list.items;
          if (!parent) lists.push(list);
          else {
            if (Array.isArray(parent.at(-1))) parent[parent.length - 1] = { content: parent.at(-1), children: [] };
            parent.at(-1).children.push(list);
          }
          stack.push((top = { depth, list }));
        }
        top.list.items.push(flat(inline(all[k].slice(m[0].length))));
      }
      for (const list of lists) own(list);
    } else if (ROW.test(l)) {
      const rows = [];
      const first = k;
      for (; k < all.length && pay(k) && ROW.test(all[k]); k++) {
        const parts = all[k].trim().slice(1).replace(/\|$/, '').split('|');
        if (!meter.spend(parts.length * CELL_WORK)) break;
        rows.push(
          parts.map((p) => {
            const a = CELL.exec(p.trimStart());
            const head = a?.[1] === '_';
            return { head, content: flat(inline((a && (a[1] || a[2]) ? p.trimStart().slice(a[0].length) : p).trim())) };
          }),
        );
      }
      const width = rows.reduce((w, r) => Math.max(w, r.length), 0);
      // The table as built, every row as wide as the widest, charged before it is: else it is cut where it starts.
      if (!meter.spend(width * rows.length * CELL_WORK)) k = first;
      else if (rows.length) {
        const head = rows[0].every((c) => c.head);
        const fill = (r) => r.map((c) => c.content).concat(Array.from({ length: width - r.length }, () => []));
        own({ type: 'table', ...(head ? { head: fill(rows[0]) } : {}), rows: rows.slice(head ? 1 : 0).map(fill) });
      }
    } else if (!noPre && (m = PRE.exec(l))) {
      const body = [l.slice(m[0].length)];
      let c = k;
      while (c < all.length && pay(c) && !body.at(-1).includes('</pre>')) if (++c < all.length) body.push(all[c]);
      // No </pre> to the end: no <pre> after this one has one either. Past the budget: cut where it opens.
      if (c >= all.length || meter.over) {
        noPre = c >= all.length;
        continue;
      }
      const last = body.at(-1);
      body[body.length - 1] = last.slice(0, last.indexOf('</pre>')).replace(/<\/code>[ \t]*$/i, '');
      const lang = m[1]?.trim().toLowerCase().replace(/^language-/, '');
      own({ type: 'code', value: body.join('\n'), ...(lang && /^[\w+#.-]+$/.test(lang) ? { lang } : {}) });
      k = c + 1;
    } else {
      const words = [l];
      for (k++; k < all.length && pay(k) && !BLANK.test(all[k]) && !opens(all[k]); k++) words.push(all[k]);
      paragraph(words.join('\n'));
    }
  }

  if (notes.size) {
    const numbers = [...notes.keys()].sort((a, b) => a - b);
    // A missing number is an empty note, so each [N] keeps pointing at its note; past twice the notes, none is.
    const list = [];
    for (const n of numbers) {
      while (list.length < n - 1 && n <= 2 * numbers.length) list.push({ text: '' });
      list.push({ text: notes.get(n) });
    }
    own({ type: 'footnote', notes: list });
  }
  let title;
  const h1s = blocks.filter((b) => b.type === 'heading' && b.level === 1);
  // A lone first h1 of plain words, with no id, is the page's title.
  if (blocks[0]?.type === 'heading' && blocks[0].level === 1 && !blocks[0].id && h1s.length === 1 && blocks[0].content.every((n) => n.type === 'text')) {
    title = plain(blocks.shift().content);
  }
  if (cut) cut.path = `/blocks/${Math.max(0, blocks.indexOf(cutAt))}`;
  return { doc: { ...(title ? { title } : {}), blocks }, notices: cut ? [cut] : [] };
}
