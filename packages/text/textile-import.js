// SPDX-License-Identifier: Apache-2.0
// fromTextile: a Textile page (Redmine issues and wikis, older Textile wikis) as a doc; what toTextile
// (textile.js) writes reads back with its words. Read block by block:
//   h1. to h6.                    headings; (#id) the heading's id, other (class), {style}, [lang] and
//                                 alignment dropped; a lone first h1. of plain words is the title
//   p. bq. bq.. bc. bc.. pre.     paragraphs, quotes and code; an extended block (..) runs to the next line
//                                 that opens a block after a blank line
//   <pre><code class="x"> <pre>   code as written, its language from the class
//   *b* **b** _i_ __i__ -s- +u+   strong, em, strikethrough, underline; @code@ and <code> code; ^sup^ and
//   ^sup^ ~sub~ [*b*]             ~sub~ text marked sup or sub; [ ] lets a mark touch a word
//   "words":url "words(title)":url links, kept when safeUrl keeps the address; never fetched
//   !src(alt)! !src!:url          images, never read; a path out of the page's folder is its words
//   * # ** #*                     lists, nested by the length of the marker run
//   |_. head | cell |             table rows, a first row of |_. cells the head; a cell's attributes dropped
//   fnN. words                    the doc's notes, the [N] markers in the text numbered to match
//   --- &amp; &#42; &#x2A;        a divider; character references decoded outside code
// Every line is charged to the import's work meter (import-work.js) before it is read, times its marker
// run plus one, every inline run and table cell as it is read; where the work passes the budget the rest
// is one plain paragraph with the budget's notice. Each closer is searched for once from where the last
// search for it stopped.

import { MAX_VALUE_DEPTH } from '@portable-doc/validate';
import { CELL_WORK, budgetNotice, meterFor } from './import-work.js';
import { renumberMarkers } from './footnote-import.js';
import { safeImageUrl, safeUrl } from './util.js';

const text = (value) => ({ type: 'text', value });
const BLANK = /^[ \t]*$/;
// A block signature: its name, attributes led by ( { [ < > or =, and one dot or two.
// A heading's or a note's line breaks, tabs and spaces, each run read as one space. Not \s: a no-break
// space (U+00A0, U+202F) or another Unicode space is a character of the words and is kept as written.
const LINE_SPACE = /[ \t\n\v\f\r\u2028\u2029]+/g;
// trim, trimStart and trimEnd for those characters, walked by hand: a no-break space at an edge, or alone,
// is the words too. /[…]+$/ would try again from each space of a long run inside: a square.
const SPACE = new Set([' ', '\t', '\n', '\v', '\f', '\r', '\u2028', '\u2029']);
const lineStart = (s) => { let i = 0; while (i < s.length && SPACE.has(s[i])) i++; return s.slice(i); };
const lineEnd = (s) => { let j = s.length; while (j > 0 && SPACE.has(s[j - 1])) j--; return s.slice(0, j); };
const lineTrim = (s) => lineEnd(lineStart(s));
const SIG = /^(h[1-6]|p|bq|bc|pre|notextile|fn\d{1,4}\^?)((?:[({[<>=][^\s.]*)?)(\.\.?)(?:[ \t]+|$)/;
const LIST = /^[ \t]*([*#]+)[ \t]+/;
const ROW = /^[ \t]*\|/;
const RULE = /^[ \t]*(?:-{3,}|\*{3,})[ \t]*$/;
const PRE = /^[ \t]*<pre[\s>]/i;
// A table cell's attributes before its dot: _ for a head, then alignment, spans, class and style.
const CELL_ATTRS = /^[ \t]*(_?)((?:[<>=^~]|\\\d+|\/\d+|\{[^}]*\}|\([^)]*\)|\[[^\]]*\])*)\.[ \t]/;
const MARKS = { '**': 'strong', __: 'em', '*': 'strong', _: 'em', '-': 'strikethrough', '+': 'underline', '@': 'code', '^': 'sup', '~': 'sub' };
// What may stand before an opening mark, and after a closing one.
const BEFORE = /[\s([{"'>|]/;
const AFTER = /[\s.,;:!?)\]}"'<|*_\-+@^~]/;
const NAMED = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0' };
const REFS = /&(?:#(\d{1,7})|#[xX]([0-9a-fA-F]{1,6})|(amp|lt|gt|quot|apos|nbsp));/g;
const point = (n) => (n > 0 && n <= 0x10ffff && (n < 0xd800 || n > 0xdfff) ? String.fromCodePoint(n) : '\uFFFD');
/** Textile's character references as the characters they stand for. */
const decode = (s) => (s.includes('&') ? s.replace(REFS, (_, d, x, name) => (name ? NAMED[name] : point(d ? Number(d) : parseInt(x, 16)))) : s);
// A path that leaves the page's folder: a .. step, or led by / or \.
const OUTSIDE = /^[/\\]|(?:^|[/\\])\.\.(?:[/\\]|$)/;
// The most list levels built; a deeper item is an item of the last one.
const MOST_MARKS = 8;
// A link's words without the (title) that ends them, and the white space before it. Cut at the last (
// rather than by a /\s*\(…\)$/ search, which tries again from each space of a long run: one pass.
function untitled(words) {
  if (!words.endsWith(')')) return words;
  const paren = words.lastIndexOf('(');
  return paren === -1 || words.indexOf(')', paren) !== words.length - 1 ? words : words.slice(0, paren).trimEnd();
}

function merge(nodes) {
  const out = [];
  for (const n of nodes) {
    if (n.type === 'text' && !n.marks && out.at(-1)?.type === 'text' && !out.at(-1).marks) out.at(-1).value += n.value;
    else if (n.type !== 'text' || n.value !== '') out.push(n);
  }
  return out;
}
// An image where only words can stand: its alt text, else its address.
const unfile = (nodes) => merge(nodes.map((n) => (n.type === 'file' ? text(n.image.alt ?? n.image.src) : n)));
function flat(nodes) {
  const out = unfile(nodes);
  if (out[0]?.type === 'text' && !out[0].marks) out[0] = text(lineStart(out[0].value));
  if (out.at(-1)?.type === 'text' && !out.at(-1).marks) out[out.length - 1] = text(lineEnd(out.at(-1).value));
  return out.filter((n) => n.type !== 'text' || n.value !== '');
}
const plain = (nodes) => nodes.map((n) => (n.type === 'text' || n.type === 'code' ? n.value : plain(n.children ?? []))).join('');

/** A Textile page as { doc, notices }. `limits`: the import's limits or its work meter. Never throws. */
export function fromTextile(textile, limits) {
  const meter = meterFor(limits);
  const all = (typeof textile === 'string' ? textile : '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split('\n');
  if (all.at(-1) === '') all.pop();
  const blocks = [];
  const notes = [];
  const numbers = new Map();
  const own = (b) => blocks.push(b);

  // Inline nodes of `s`; `linked` inside a link's words, where links and images are their words.
  function inline(s, linked = false, depth = 0) {
    if (!meter.spend(s.length + 1) || depth >= MAX_VALUE_DEPTH) return [text(decode(s))];
    const found = new Map();
    // The first place from `from` on where `key` closes and `ok` takes it; with `past`, not inside a
    // code span. `from` only grows, so each place is looked at once.
    const closer = (key, from, ok = () => true, past = false) => {
      let at = found.get(key);
      if (at === undefined || (at !== -1 && at < from)) {
        at = s.indexOf(key, from);
        for (let end; at !== -1; ) {
          if (past && (end = codeEnd(at)) !== -1) at = s.indexOf(key, end);
          else if (!ok(at)) at = s.indexOf(key, at + 1);
          else break;
        }
        found.set(key, at);
      }
      return at;
    };
    // "words":url at `i`, the url to `stop` (a ]) or to white space: [where the words end, the url] or null.
    // What follows the words depends on where they end alone, so it is read once for each end.
    const links = new Map();
    const linkAt = (i, bracketed) => {
      const end = closer('":', i + 1);
      if (end === -1 || end === i + 1) return null;
      const key = bracketed ? -1 - end : end;
      if (!links.has(key)) links.set(key, linkTail(end, bracketed));
      return links.get(key);
    };
    const linkTail = (end, bracketed) => {
      let to = end + 2;
      while (to < s.length && !/[\s<>"\]]/.test(s[to])) to++;
      // Out of brackets, a stop at the end is no part of the address, nor a ) when it holds no (: cut in one slice.
      if (!bracketed) {
        const paired = s.slice(end + 2, to).includes('(');
        while (to > end + 2 && '.,;:!?)\''.includes(s[to - 1]) && !(s[to - 1] === ')' && paired)) to--;
      }
      const url = s.slice(end + 2, to);
      return url === '' || (bracketed && s[to] !== ']') ? null : [end, url];
    };
    // !src(alt)! or !src!:url at `i`: [its closing !, its src, its alt, where it ends] or null.
    const imageAt = (i) => {
      const end = closer('!', i + 1);
      if (end === -1) return null;
      let inner = s.slice(i + 1, end);
      inner = inner.slice(/^(?:[<>=]|\{[^}]*\})*/.exec(inner)[0].length);
      let alt = '';
      const paren = inner.endsWith(')') ? inner.lastIndexOf('(') : -1;
      if (paren > 0) {
        alt = lineTrim(decode(inner.slice(paren + 1, -1)));
        inner = inner.slice(0, paren);
      }
      if (inner === '' || /\s/.test(inner)) return null;
      // !src!:url: the url to the next white space, when it holds anything.
      let after = end + 1;
      if (s[after] === ':' && spaceAt(end + 2) > end + 2) after = spaceAt(end + 2);
      return [end, inner, alt, after];
    };
    // The first white space from `p` on, else the end. Asked from places that only grow, each scan
    // starts where the last stopped, so each place is looked at once.
    let spaceFrom = Infinity;
    let space = -1;
    const spaceAt = (p) => {
      if (p < spaceFrom || space < p) {
        spaceFrom = p;
        for (space = p; space < s.length && !/\s/.test(s[space]); ) space++;
      }
      return space;
    };
    // A code closer: it hugs the code and stands before a stop, a space or the end, and is no @@.
    const codeCloses = (at) => /\S/.test(s[at - 1]) && s[at - 1] !== '@' && (at + 1 >= s.length || (AFTER.test(s[at + 1]) && s[at + 1] !== '@'));
    // Where a link, an image or @code@ may open: after what may stand before an opener, or after mark
    // openers that stand there, as a mark's own words begin with them. Each looks back over its own
    // run of mark characters only, so the runs looked at never overlap.
    const mayOpen = (i) => {
      let r = i;
      while (r > 0 && '*_-+^~'.includes(s[r - 1])) r--;
      return BEFORE.test(s[r - 1] ?? ' ');
    };
    // The code spans [@code@] and <code>…</code>, start and end in turn: Textile reads code first, so a
    // mark's closer inside one is the code's, not the mark's. Neither asks what stands before it, so one
    // is read as code wherever the loop, or a mark's words, come to it. A span counts only where nothing
    // before it may hold its start: a link, an image, @code@ or code that may open there, as loosely as
    // anything may. Where in doubt, a closer reads as before.
    const spans = [];
    if (s.includes('[@') || s.includes('<code>')) {
      let reach = 0;
      for (let i = 0; i < s.length; i++) {
        let end = -1;
        let to = -1;
        if (s[i] === '[' && s[i + 1] === '@') {
          const at = closer('@]', i + 2);
          if (at > i + 2) end = at + 2;
        } else if (s.startsWith('<code>', i)) {
          const at = closer('</code>', i + 6);
          if (at !== -1) end = at + 7;
        } else if (s[i] === '[' && s[i + 1] === '"') {
          const got = linkAt(i + 1, true);
          if (got) to = got[0] + 3 + got[1].length;
        } else if (s[i] === '"' && mayOpen(i)) {
          const got = linkAt(i, false);
          if (got) to = got[0] + 2 + got[1].length;
        } else if (s[i] === '!' && /\S/.test(s[i + 1] ?? ' ') && mayOpen(i)) {
          to = imageAt(i)?.[3] ?? -1;
        } else if (s[i] === '@' && /\S/.test(s[i + 1] ?? ' ') && s[i + 1] !== '@' && mayOpen(i)) {
          const at = closer('@', i + 1, codeCloses);
          if (at !== -1) to = at + 1;
        }
        if (end !== -1 && i >= reach) {
          spans.push(i, end);
          reach = end;
          i = end - 1;
        } else reach = Math.max(reach, end, to);
      }
      // The loop below searches from the start again.
      found.clear();
    }
    // The end of the code span `at` stands inside, past its first character; else -1.
    const codeEnd = (at) => {
      let lo = 0;
      let hi = spans.length / 2;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (spans[2 * mid] < at) lo = mid + 1;
        else hi = mid;
      }
      return lo > 0 && at < spans[2 * lo - 1] ? spans[2 * lo - 1] : -1;
    };
    const out = [];
    let from = 0;
    const put = (i, end, nodes) => {
      out.push(text(decode(s.slice(from, i))));
      for (const n of nodes) out.push(n);
      from = end;
      return end - 1;
    };
    const marked = (m, inner) => {
      const mark = MARKS[m];
      if (mark === 'code') return { type: 'code', value: inner };
      const kids = flat(inline(inner, linked, depth + 1));
      return mark === 'sup' || mark === 'sub' ? { type: 'text', value: plain(kids), marks: [mark] } : { type: mark, children: unfile(kids) };
    };
    // A link at `i` as [end, nodes], or null.
    const link = (i, bracketed) => {
      const got = linkAt(i, bracketed);
      if (got === null) return null;
      const [end, url] = got;
      const words = untitled(s.slice(i + 1, end));
      const kids = flat(inline(words, true, depth + 1));
      const href = linked ? null : safeUrl(url);
      return [end + 2 + url.length + (bracketed ? 1 : 0), href === null ? kids : [{ type: 'link', href, children: kids }]];
    };
    for (let i = 0; i < s.length; i++) {
      const c = s[i];
      const two = s.slice(i, i + 2);
      const open = BEFORE.test(s[i - 1] ?? ' ');
      if (c === '[' && (MARKS[s[i + 1]] || s[i + 1] === '"')) {
        // [*b*]: a mark or a link that may touch a word.
        if (s[i + 1] === '"') {
          const got = link(i + 1, true);
          if (got) i = put(i, got[0], got[1]);
          continue;
        }
        const m = MARKS[s.slice(i + 1, i + 3)] ? s.slice(i + 1, i + 3) : s[i + 1];
        const end = closer(`${m}]`, i + 1 + m.length, undefined, m !== '@');
        if (end > i + 1 + m.length) i = put(i, end + m.length + 1, [marked(m, s.slice(i + 1 + m.length, end))]);
      } else if (c === '"' && open) {
        const got = link(i, false);
        if (got) i = put(i, got[0], got[1]);
      } else if (c === '!' && open && /\S/.test(s[i + 1] ?? ' ')) {
        const got = imageAt(i);
        if (got === null) continue;
        const [, inner, alt, after] = got;
        const src = /^https?:/i.test(inner) || !OUTSIDE.test(inner) ? safeImageUrl(inner) : null;
        i = put(i, after, [src === null || linked ? text(alt || inner) : { type: 'file', image: { type: 'image', src, ...(alt ? { alt } : {}) } }]);
      } else if (s.startsWith('<code>', i)) {
        const end = closer('</code>', i + 6);
        if (end !== -1) i = put(i, end + 7, [{ type: 'code', value: decode(s.slice(i + 6, end)) }]);
      } else if (MARKS[c] && open && /\S/.test(s[i + 1] ?? ' ')) {
        const m = MARKS[two] && /\S/.test(s[i + 2] ?? ' ') ? two : c;
        if (s[i + m.length] === c) continue;
        // A closer hugs the words and stands before a stop, a space or the end, and is not part of a longer run.
        const end = closer(m, i + m.length, (at) => /\S/.test(s[at - 1]) && s[at - 1] !== c && (at + m.length >= s.length || (AFTER.test(s[at + m.length]) && s[at + m.length] !== c)), m !== '@');
        if (end === -1 || end === i + m.length) continue;
        i = put(i, end + m.length, [marked(m, s.slice(i + m.length, end))]);
      }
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

  // Lines 0 to j charged to the meter, each its marker run plus one times its length; false once the meter is over.
  let charged = 0;
  const pay = (j) => {
    for (; charged <= j && charged < all.length; charged++) meter.spend(((LIST.exec(all[charged])?.[1].length ?? 0) + 1) * (all[charged].length + 2));
    return !meter.over;
  };
  const opens = (l) => SIG.test(l) || ROW.test(l) || RULE.test(l) || PRE.test(l) || LIST.test(l);
  // The lines of a block from k: to a blank line (code), or one that opens a block (else), or for an extended one
  // to a line that opens a block after a blank one; blank lines at either end left out.
  function lines(k, first, extended, code) {
    const got = [first];
    let j = k + 1;
    for (; j < all.length && pay(j); j++) {
      if (extended ? BLANK.test(all[j - 1]) && SIG.test(all[j]) : BLANK.test(all[j]) || (!code && opens(all[j]))) break;
      got.push(all[j]);
    }
    while (got.length && BLANK.test(got.at(-1))) got.pop();
    while (got.length && BLANK.test(got[0])) got.shift();
    return { got, next: j };
  }
  // A table row's cells, each without its attributes; a first row of |_. cells is the head.
  const cells = (row) => {
    const parts = row.trim().replace(/^\|/, '').replace(/\|$/, '').split('|');
    return parts.map((p) => {
      const a = CELL_ATTRS.exec(p);
      return { head: Boolean(a?.[1]), words: a ? p.slice(a[0].length) : p };
    });
  };

  let cut = null;
  let cutAt = null;
  let noPre = false;
  for (let k = 0; k < all.length;) {
    if (!pay(k)) {
      const words = all.slice(k).join(' ').replace(/\s+/g, ' ').trim();
      if (words) own({ type: 'paragraph', content: [text(words)] });
      cutAt = blocks.at(-1);
      cut = budgetNotice(meter, '', k + 1, all.length - k);
      break;
    }
    const l = all[k];
    let m;
    if (BLANK.test(l)) k++;
    else if (!noPre && PRE.test(l)) {
      let c = k;
      while (c < all.length && pay(c) && !all[c].includes('</pre>', c === k ? l.indexOf('<pre') + 4 : 0)) c++;
      // No </pre> to the end: no <pre> after this one has one either. Past the budget: cut where it opens.
      if (c >= all.length || meter.over) {
        noPre = c >= all.length;
        continue;
      }
      const src = all.slice(k, c + 1).join('\n');
      const head = /^[ \t]*<pre[^>]*>(?:<code(?:[^>]*?\sclass="(?:language-)?([\w+#.-]*)")?[^>]*>)?/i.exec(src);
      const value = src.slice(head[0].length, src.lastIndexOf('</pre>')).replace(/<\/code>$/i, '').replace(/^\n|\n$/g, '');
      if (value.trim()) own({ type: 'code', value, ...(head[1] ? { lang: head[1].toLowerCase() } : {}) });
      k = c + 1;
    } else if ((m = SIG.exec(l))) {
      const [sig, name, attrs, dots] = m;
      const { got, next } = lines(k, l.slice(sig.length), dots === '..' && !/^(?:h|fn)/.test(name), name === 'bc' || name === 'pre');
      k = next;
      const words = got.join('\n');
      if (name === 'bc' || name === 'pre') {
        if (words.trim()) own({ type: 'code', value: words });
      } else if (name === 'notextile') {
        if (words.trim()) own({ type: 'paragraph', content: [text(words)] });
      } else if (name === 'bq') {
        const content = flat(unfile(inline(words.replace(/\n[ \t]*\n\s*/g, '\n'))));
        if (content.length) own({ type: 'blockquote', content });
      } else if (name[0] === 'h') {
        const id = /\([^()#]*#([A-Za-z][\w-]*)\)/.exec(attrs)?.[1];
        const content = flat(unfile(inline(words.replace(LINE_SPACE, ' '))));
        if (content.length) own({ type: 'heading', level: Number(name[1]), ...(id ? { id } : {}), content });
      } else if (name.startsWith('fn')) {
        const n = name.replace(/\D/g, '');
        notes.push({ text: lineTrim(plain(unfile(inline(words.replace(LINE_SPACE, ' '))))) });
        if (!numbers.has(n)) numbers.set(n, notes.length);
      } else paragraph(words);
    } else if (RULE.test(l)) {
      own({ type: 'divider' });
      k++;
    } else if (LIST.test(l)) {
      const lists = [];
      const stack = [];
      const items = [];
      for (; k < all.length && pay(k); k++) {
        m = LIST.exec(all[k]);
        if (!m) {
          if (BLANK.test(all[k]) || opens(all[k])) break;
          items.at(-1).words += ` ${all[k].trim()}`;
          continue;
        }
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
        const item = [];
        top.list.items.push(item);
        items.push({ item, words: all[k].slice(m[0].length) });
      }
      // Each item read once its lines are all in: an item holding a list keeps its words in `content`.
      for (const { item, words } of items) for (const n of flat(inline(words))) item.push(n);
      for (const list of lists) own(list);
    } else if (ROW.test(l)) {
      const rows = [];
      const first = k;
      for (; k < all.length && pay(k) && ROW.test(all[k]); k++) {
        const parts = cells(all[k]);
        if (!meter.spend(parts.length * CELL_WORK)) break;
        rows.push(parts.map((p) => ({ head: p.head, content: flat(unfile(inline(p.words))) })));
      }
      let width = 0;
      for (const r of rows) width = Math.max(width, r.length);
      // The table as built, every row as wide as the widest, charged before it is: else it is cut where it starts.
      if (!meter.spend(width * rows.length * CELL_WORK)) k = first;
      else if (rows.length) {
        const head = rows[0].every((c) => c.head);
        const fill = (r) => r.map((c) => c.content).concat(Array.from({ length: width - r.length }, () => []));
        own({ type: 'table', ...(head ? { head: fill(rows[0]) } : {}), rows: rows.slice(head ? 1 : 0).map(fill) });
      }
    } else {
      const words = [l];
      for (k++; k < all.length && pay(k) && !BLANK.test(all[k]) && !opens(all[k]); k++) words.push(all[k]);
      paragraph(words.join('\n'));
    }
  }

  let title;
  const h1s = blocks.filter((b) => b.type === 'heading' && b.level === 1);
  // A lone first h1. of plain words, with no id, is the page's title.
  if (blocks[0]?.type === 'heading' && blocks[0].level === 1 && !blocks[0].id && h1s.length === 1 && blocks[0].content.every((n) => n.type === 'text' && !n.marks)) {
    title = plain(blocks.shift().content);
  }
  // Notes numbered in the order they stand; a [N] marker in the text follows its note's number.
  const renumber = new Map([...numbers].filter(([n, at]) => Number(n) !== at).map(([n, at]) => [Number(n), at]));
  if (renumber.size) renumberMarkers(blocks, renumber);
  if (notes.length) own({ type: 'footnote', notes });
  const notices = [];
  if (cut) {
    cut.path = `/blocks/${Math.max(0, blocks.indexOf(cutAt))}`;
    notices.push(cut);
  }
  return { doc: { ...(title ? { title } : {}), blocks }, notices };
}
