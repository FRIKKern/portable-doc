// SPDX-License-Identifier: Apache-2.0
// fromTextile: Textile, the markup of Redmine's issues and wikis and several older wikis, as a doc; what
// toTextile (textile.js) writes reads back with its words. Read block by block, a blank line parting them:
//   h1. to h6., (#id) or (class#id) its id    headings; other (class), {style} and [lang] dropped
//   *b* **b** _i_ __i__ -s- +u+ @c@ ^sup^ ~sub~  strong, em, strike, underline, code, text marked sup or sub;
//                                             %span% keeps its words; [ ] around a mark or link drops
//   "words":url and "words(title)":url        links when safeUrl keeps them, else their words
//   * and # items, nested by repeat           lists, 8 levels at most
//   |_. head| and |cell| rows                 a table, a first row of head cells its head
//   bc. pre. and <pre><code class="lang">     code, as written; bc.. and pre.. to the next block signature
//   bq. and bq..                              blockquotes, a last line "— name" the cite
//   !src(alt)! and !src!:url                  images kept as their address, never fetched; the :url left out;
//                                             a path out of the folder (..) is its words
//   fnN. paragraphs                           the doc's footnotes, each [N] in the text renumbered [n]
//   &#n; &#xh; &amp; …                        the character
// Every line is charged to the import's work meter (import-work.js) before it is read, a list line once per
// level, each inline run, table cell and extended block's line too; where the work passes the budget the rest
// is one plain paragraph with the budget's notice.

import { CELL_WORK, budgetNotice, meterFor } from './import-work.js';
import { safeImageUrl, safeUrl } from './util.js';

const text = (value) => ({ type: 'text', value });
const BLANK = /^[ \t]*$/;
// A block's attributes: (class#id), {style}, [lang] and alignment marks, one character a turn.
const ATTRS = String.raw`(?:\([^()\n]*\)|\{[^{}\n]*\}|\[[^[\]\n]*\]|[<>=~^])*`;
const SIGNATURE = new RegExp(String.raw`^(h[1-6]|p|bq|bc|pre|notextile|fn(\d{1,6}))(${ATTRS})(\.\.?)(?:[ \t]+(.*)|$)`);
const ITEM = /^([*#]+)(?:\([^()\n]*\)|\{[^{}\n]*\})*[ \t]+(.*)$/;
const ROW = /^[ \t]*\|/;
const PRE = /^[ \t]*<pre\b[^>]*>/i;
const CELL = /^((?:_|[\\/]\d+|[<>=^~]|\([^()\n]*\)|\{[^{}\n]*\}|\[[^[\]\n]*\])+)\.[ \t]/;
const MARK = { '*': 'strong', '**': 'strong', _: 'em', __: 'em', '-': 'strike', '+': 'underline', '^': 'sup', '~': 'sub', '%': '' };
const TOKEN = /\[(\d{1,6})\]|&(?:#\d{1,7}|#x[0-9a-f]{1,6}|[a-z]{2,8});|\*\*|__|[*_\-+^~%@"!\u0003]|<code>/gi;
const ENTITY = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0' };
const WORD = /[\p{L}\p{N}]/u;
// An address ends at a space, a quote, a bracket or a character reference (&#…;).
const URL = String.raw`(?:(?!&#)[^\s<>"[\]\u0003])+`;
const LINK = new RegExp(String.raw`"([^"\n]*)":(${URL})`, 'y');
const IMAGE = new RegExp(String.raw`!(?:[<>=]|\{[^{}\n]*\})*([^\s!()]+)(?:\(([^()\n]*)\))?!(?::${URL})?`, 'y');
const MOST_MARKERS = 8;

const entity = (e) => {
  const code = e[1] !== '#' ? null : e[2] === 'x' || e[2] === 'X' ? parseInt(e.slice(3), 16) : parseInt(e.slice(2), 10);
  if (code === null) return ENTITY[e.slice(1, -1).toLowerCase()] ?? e;
  return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '\uFFFD';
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
const idOf = (attrs) => /\([^()#\s]*#([A-Za-z][\w-]*)\)/.exec(attrs ?? '')?.[1];

/** Textile as { doc, notices }. `limits`: the import's limits or meter. Never throws. */
export function fromTextile(textile, limits) {
  const meter = meterFor(limits);
  let src = typeof textile === 'string' ? textile.replace(/^\uFEFF/, '') : '';
  if (src.includes('\r')) src = src.replace(/\r\n?/g, '\n');
  const lines = src.split('\n');
  if (lines.at(-1) === '') lines.pop();
  // Each fnN. paragraph's number to its note's place, in the order they stand, so a [N] before its note is
  // numbered: a look at each line's start, its attributes 256 characters at most, one unit of work a line.
  const numbers = new Map();
  if (meter.spend(lines.length)) {
    for (const l of lines) {
      const m = l.startsWith('fn') && /^fn(\d{1,6})[^\s.]{0,256}\.\.?(?:[ \t]|$)/.exec(l);
      if (m && !numbers.has(m[1])) numbers.set(m[1], numbers.size + 1);
    }
  }
  const notes = [];
  const notices = [];
  let cut = null;

  // A [ right before a mark, a link or an image, and the ] that closes it, become \u0003: a boundary with no text.
  function unbracket(s) {
    let open = 0;
    let out = '';
    for (let i = 0; i < s.length; i++) {
      if (s[i] === '[' && /[*_\-+^~%@"!]/.test(s[i + 1] ?? '')) (open++, (out += '\u0003'));
      else if (s[i] === ']' && open > 0) (open--, (out += '\u0003'));
      else out += s[i];
    }
    return out;
  }

  function inline(raw, linked = false) {
    if (!meter.spend(raw.length + 1)) return [text(decode(raw))];
    const s = linked ? raw : unbracket(raw);
    const space = (i) => i < 0 || i >= s.length || /\s/.test(s[i]);
    const word = (i) => i >= 0 && i < s.length && WORD.test(s[i]);
    // The open marks, innermost last, each with what it holds so far; the root first.
    const stack = [{ mark: null, kids: [] }];
    const put = (n) => stack.at(-1).kids.push(n);
    const putAll = (nodes) => {
      for (const n of nodes) put(n);
    };
    // An open mark never closed: its mark as text, then what it holds.
    const unwind = () => {
      const f = stack.pop();
      put(text(f.mark));
      putAll(f.kids);
    };
    // The first </code> from `from`: a search only moves forward.
    let lower = null;
    let codeHit = -1;
    const codeClose = (from) => {
      if (codeHit < from && codeHit !== Infinity) codeHit = (lower ??= s.toLowerCase()).indexOf('</code>', from);
      if (codeHit < 0) codeHit = Infinity;
      return codeHit === Infinity ? -1 : codeHit;
    };
    let pos = 0;
    TOKEN.lastIndex = 0;
    for (let m; (m = TOKEN.exec(s)); ) {
      const at = m.index;
      if (at < pos) continue;
      if (at > pos) put(text(s.slice(pos, at)));
      const v = m[0];
      pos = at + v.length;
      let r;
      if (m[1] !== undefined) put(text(numbers.has(m[1]) ? `[${numbers.get(m[1])}]` : v));
      else if (v[0] === '&') put(text(entity(v)));
      else if (v === '\u0003') continue;
      else if (v === '@' || v[0] === '<') {
        const end = v === '@' ? s.indexOf('@', pos) : codeClose(pos);
        if (end > pos) {
          const value = s.slice(pos, end).replace(/\u0003/g, '');
          put({ type: 'code', value: v === '@' ? value : decode(value) });
          pos = end + (v === '@' ? 1 : 7);
        } else put(text(v));
      } else if (v === '"' && ((LINK.lastIndex = at), (r = LINK.exec(s)))) {
        let url = r[2].replace(/[.,;:!?]+$/, '');
        if (url.endsWith(')') && !url.includes('(')) url = url.slice(0, -1);
        const words = r[1].replace(/\s*\([^()]*\)$/, '');
        const href = linked ? null : safeUrl(decode(url));
        const kids = inline(words, true);
        if (href) put({ type: 'link', href, children: flat(kids) });
        else putAll(kids);
        pos = at + 1 + r[1].length + 2 + url.length;
      } else if (v === '!' && ((IMAGE.lastIndex = at), (r = IMAGE.exec(s)))) {
        const addr = decode(r[1]);
        const words = decode(r[2] ?? '');
        const safe = /(?:^|[/\\])\.\.(?:[/\\]|$)/.test(addr) ? null : safeImageUrl(addr);
        put(safe && !linked ? { type: 'file', image: { type: 'image', src: safe, ...(words ? { alt: words } : {}) } } : text(words || addr));
        pos = IMAGE.lastIndex;
      } else if (Object.hasOwn(MARK, v)) {
        const free = v === '^' || v === '~';
        const closes = !space(at - 1) && (free || !word(pos));
        const j = closes ? stack.findLastIndex((f) => f.mark === v) : -1;
        if (j > 0 && at > stack[j].end) {
          while (stack.length - 1 > j) unwind();
          const kids = merge(stack.pop().kids);
          // A %span% keeps its words, its (class) and {style} left out.
          if (MARK[v] === '') putAll([text(plain(kids.slice(0, 1)).replace(/^(?:\([^()\n]*\)|\{[^{}\n]*\})+/, '')), ...kids.slice(1)]);
          else put(free ? { type: 'text', value: plain(kids), marks: [MARK[v]] } : { type: MARK[v], children: kids });
        } else if (!space(pos) && (free || !word(at - 1)) && stack.length <= MOST_MARKERS) stack.push({ mark: v, end: pos, kids: [] });
        else put(text(v));
      } else put(text(v));
    }
    if (pos < s.length) put(text(s.slice(pos)));
    while (stack.length > 1) unwind();
    return merge(stack[0].kids);
  }

  // Lines up to j charged once each, a list line once per level it sits in. False once the meter is over.
  let charged = 0;
  const pay = (j) => {
    for (; charged <= j && charged < lines.length; charged++) {
      const item = ITEM.exec(lines[charged]);
      meter.spend((Math.min(MOST_MARKERS, item?.[1].length ?? 1) + 1) * (lines[charged].length + 2));
    }
    return !meter.over;
  };
  // The first line from `from` that closes a <pre>, read once: a search only moves forward.
  let preHit = -1;
  const preClose = (from) => {
    if (preHit >= from && /<\/pre>/i.test(lines[preHit])) return preHit;
    for (let j = Math.max(from, preHit + 1); j < lines.length; j++) {
      if (!pay(j)) return -1;
      if (/<\/pre>/i.test(lines[j])) return (preHit = j);
    }
    preHit = Infinity;
    return -1;
  };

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

  const out = [];
  for (let k = 0, m; k < lines.length && cut === null; ) {
    if (!pay(k)) {
      cut = k;
      break;
    }
    const l = lines[k];
    if (BLANK.test(l)) k++;
    else if (/^[ \t]*(?:-{3,}|\*{3,})[ \t]*$/.test(l)) (out.push({ type: 'divider' }), k++);
    else if (/^table[^\s.]*\.[ \t]*$/.test(l)) k++;
    else if (PRE.test(l) && (m = preClose(k)) >= 0) {
      const body = lines.slice(k, m + 1).join('\n');
      const inner = body.slice(PRE.exec(body)[0].length, body.search(/<\/pre>/i));
      const code = /^<code\b([^>]*)>([^]*?)(?:<\/code>)?$/i.exec(inner);
      const lang = /class\s*=\s*"(?:language-)?([\w+#.-]+)/i.exec(code?.[1] ?? '')?.[1].toLowerCase();
      const value = (code ? code[2] : inner).replace(/^\n|\n[ \t]*$/g, '');
      if (value.trim()) out.push({ type: 'code', value, ...(lang ? { lang } : {}) });
      k = m + 1;
    } else if (ITEM.test(l)) {
      const stack = [];
      for (; k < lines.length && pay(k) && (m = ITEM.exec(lines[k])); k++) {
        const marks = m[1].slice(0, MOST_MARKERS);
        while (stack.length > marks.length || (stack.length && stack.some((s, i) => s.ordered !== (marks[i] === '#')))) stack.pop();
        while (stack.length < marks.length) {
          const list = { type: 'list', ordered: marks[stack.length] === '#', items: [] };
          const parent = stack.at(-1)?.items;
          if (!parent) out.push(list);
          else {
            if (!parent.length) parent.push([]);
            if (Array.isArray(parent.at(-1))) parent[parent.length - 1] = { content: parent.at(-1), children: [] };
            parent.at(-1).children.push(list);
          }
          stack.push(list);
        }
        stack.at(-1).items.push(flat(inline(m[2])));
      }
    } else if (ROW.test(l)) {
      const rows = [];
      for (; k < lines.length && ROW.test(lines[k]); k++) {
        const row = pay(k) && cells(lines[k].trim());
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
    } else {
      // A block: its first line's signature, if any, then its lines to a blank one; an extended block's
      // to the next line with a signature after a blank one.
      const sig = SIGNATURE.exec(l);
      const kind = !sig ? 'p' : sig[2] !== undefined ? 'fn' : sig[1];
      const extended = sig?.[4] === '..' && /^(?:bq|bc|pre|notextile)$/.test(kind);
      const body = [sig ? sig[5] ?? '' : l];
      for (k++; k < lines.length; k++) {
        if (!pay(k)) {
          cut = k;
          break;
        }
        if (extended ? BLANK.test(lines[k - 1]) && SIGNATURE.test(lines[k]) : BLANK.test(lines[k]) || SIGNATURE.test(lines[k]) || PRE.test(lines[k])) break;
        body.push(lines[k]);
      }
      if (cut !== null) {
        cut = k - body.length;
        break;
      }
      const words = body.join('\n').replace(/\n[ \t]*$/, '');
      if (kind === 'bc' || kind === 'pre') {
        const value = words.replace(/^\n+|\s+$/g, '');
        if (value) out.push({ type: 'code', value });
      } else if (kind === 'fn') {
        const place = numbers.get(sig[2]);
        if (place) notes[place - 1] ??= plain(flat(inline(words)));
      } else if (/^h[1-6]$/.test(kind)) {
        const content = flat(inline(words));
        const id = idOf(sig[3]);
        if (content.length) out.push({ type: 'heading', level: Number(kind[1]), ...(id ? { id } : {}), content });
      } else if (kind === 'bq') {
        const said = /\n\u2014 ([^\n]+)$/.exec(words);
        const content = flat(inline(said ? words.slice(0, said.index) : words));
        const cite = said ? plain(flat(inline(said[1]))) : '';
        if (content.length || cite) out.push({ type: 'blockquote', content, ...(cite ? { cite } : {}) });
      } else if (kind === 'notextile') {
        if (words.trim()) out.push({ type: 'paragraph', content: [text(words.trim())] });
      } else paragraph(words, out);
    }
  }

  /** A row's cells, split at each | outside @code@ and <code>; a cell whose modifiers hold _ a head cell. Null past the budget. */
  function cells(row) {
    const body = row.replace(/^\|/, '').replace(/\|[ \t]*$/, '');
    let bars = 0;
    for (let i = body.indexOf('|'); i >= 0; i = body.indexOf('|', i + 1)) bars++;
    if (!meter.spend((bars + 1) * CELL_WORK)) return null;
    const parts = [];
    let from = 0;
    let shut = -1; // the first </code> at or after the last search, Infinity once there is none
    let lower = null;
    for (let i = 0, at; i <= body.length; i++) {
      if (body[i] === '@' && (at = body.indexOf('@', i + 1)) > i + 1) i = at;
      else if (body[i] === '<' && /^<code>/i.test(body.slice(i, i + 6)) && shut !== Infinity) {
        if (shut < i) shut = (lower ??= body.toLowerCase()).indexOf('</code>', i);
        if (shut < 0) shut = Infinity;
        else i = shut + 6;
      } else if (i === body.length || body[i] === '|') (parts.push(body.slice(from, i)), (from = i + 1));
    }
    return parts.map((cell) => {
      const mod = CELL.exec(cell);
      return { head: !!mod?.[1].includes('_'), content: flat(inline((mod ? cell.slice(mod[0].length) : cell).trim())) };
    });
  }

  const blocks = out.filter((b) => b.type !== 'paragraph' || b.content.length);
  if (cut !== null) {
    let at = 0;
    for (let i = 0; i < cut; i++) at += lines[i].length + 1;
    const rest = src.slice(at).trim();
    if (rest) blocks.push({ type: 'paragraph', content: [text(rest)] });
    notices.push(budgetNotice(meter, `/blocks/${Math.max(0, blocks.length - 1)}`, cut + 1, lines.length - cut));
  } else if (notes.length) blocks.push({ type: 'footnote', notes: Array.from(notes, (t) => ({ text: t ?? '' })) });
  return { doc: { blocks }, notices };
}
