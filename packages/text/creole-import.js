// SPDX-License-Identifier: Apache-2.0
// fromCreole: a WikiCreole 1.0 page as a doc; what toCreole (creole.js) writes reads back with its words.
// Read block by block:
//   = to ======, the closing = optional   headings; a lone first level 1 of plain words is the title
//   **b** //i// __u__ ##mono## {{{c}}}    strong, em, underline, code; ^^sup^^ and ,,sub,, text marked sup or
//                                         sub; the // after an address's : (http://) is never italic, after ~: it is
//                                         a mark closes past a {{{ }}}, [[ ]], {{ }} or << >> in it (**{{{a**b}}}**)
//   [[target|words]] [[target]]           links: an address when safeUrl keeps it; a page name a link to its
//                                         doc beside this one, ./name.json; never fetched
//   http:// and https:// addresses        links, the sentence's stop left out; an address ends before a mark
//                                         run that inline reads as a mark (http://x.io//em//), and keeps one
//                                         that closes nowhere (http://x.io/a//b)
//   {{src|alt}}                           images, never read; a path out of the page's folder is its words
//   * # ** #*                             lists, nested by the length of the marker run; a list each of whose
//                                         items opens with ☐ or ☒, as toCreole writes a checklist, is that
//                                         checklist, ☒ checked (~☐ is the words ☐)
//   |= head | cell                        table rows, a first row of |= cells the head
//   {{{ and }}} on lines of their own     a code block, as written
//   \\ ---- ~                             a line break, a divider, the escape of the next character
// <<plugin>> calls keep their words, one markup_kept_as_text notice per plugin name. Every line is charged to
// the import's work meter (import-work.js) before it is read, times its marker run plus one, every inline run
// and table cell as it is read; where the work passes the budget the rest is one plain paragraph with the
// budget's notice. Each closer is searched for once from where the last search for it stopped.

import { MAX_VALUE_DEPTH } from '@portable-doc/validate';
import { CELL_WORK, budgetNotice, meterFor } from './import-work.js';
import { safeImageUrl, safeUrl } from './util.js';

const text = (value) => ({ type: 'text', value });
const BLANK = /^[ \t]*$/;
const HEADING = /^[ \t]*(={1,6})(?!=)[ \t]*/;
const LIST = /^[ \t]*([*#]+)[ \t]*/;
const ROW = /^[ \t]*\|/;
const RULE = /^[ \t]*-{4,}[ \t]*$/;
const OPEN = /^\{\{\{[ \t]*$/;
const CLOSE = /^\}\}\}[ \t]*$/;
const WEB = /https?:\/\/[^\s<>"'[\]{}|~\\*]+/y;
// An address's scheme, and a character an address holds: any but a space, < > " ' [ ] { } | ~ \ and *.
const SCHEME = /https?:\/\//y;
const URL_CHAR = /[^\s<>"'[\]{}|~\\*]/;
const WORD = /[\p{L}\p{N}]/u;
const MARKS = { '**': 'strong', '//': 'em', __: 'underline', '^^': 'sup', ',,': 'sub', '##': 'code' };
const PAIRS = { '[[': ']]', '{{': '}}', '<<': '>>' };
// For each mark run: it, or what opens a {{{ }}} or a pair, whichever comes first.
const MARK_SCAN = Object.fromEntries(Object.keys(MARKS).map((m) => [m, new RegExp(`${m.replace(/./g, '\\$&')}|\\{\\{\\{|\\[\\[|\\{\\{|<<`, 'g')]));
// A path that leaves the page's folder: a .. step, or led by / or \.
const OUTSIDE = /^[/\\]|(?:^|[/\\])\.\.(?:[/\\]|$)/;
// The most list levels built; a deeper item is an item of the last one.
const MOST_MARKS = 8;
// A checklist item's box, as toCreole writes it: ☐ or ☒ and a space, or the box alone for an empty item.
const BOX = /^([☐☒])(?:[ \t]+|$)/;
// Whether the ~ run that ends at `at` (from `from` on) escapes it: an odd run does, an even one is only
// escaped ~ (so //a~~// is a~ in italics). Each run is looked back over once for the place it ends at.
function escaped(s, at, from = 0) {
  let k = at;
  while (k > from && s[k - 1] === '~') k--;
  return (at - k) % 2 === 1;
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
  if (out[0]?.type === 'text' && !out[0].marks) out[0] = text(out[0].value.trimStart());
  if (out.at(-1)?.type === 'text' && !out.at(-1).marks) out[out.length - 1] = text(out.at(-1).value.trimEnd());
  return out.filter((n) => n.type !== 'text' || n.value !== '');
}
const plain = (nodes) => nodes.map((n) => (n.type === 'text' || n.type === 'code' ? n.value : plain(n.children ?? []))).join('');
// A web address's end: a stop, comma or other sentence mark after it is the sentence's, as is a ) it never opened.
function urlEnd(url) {
  let end = url.length;
  while (end > 0 && '.,;:!?"\''.includes(url[end - 1])) end--;
  if (url[end - 1] === ')' && !url.slice(0, end).includes('(')) end--;
  return url.slice(0, end);
}

/** A WikiCreole page as { doc, notices }. `limits`: the import's limits or its work meter. Never throws. */
export function fromCreole(creole, limits) {
  const meter = meterFor(limits);
  const all = (typeof creole === 'string' ? creole : '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split('\n');
  if (all.at(-1) === '') all.pop();
  const blocks = [];
  const plugins = new Map();
  const own = (b) => blocks.push(b);
  let line = 1;

  // A link's address: a web or in-doc address through safeUrl, a page name its doc beside this one.
  function address(target) {
    const t = target.trim();
    if (/^[a-z][a-z0-9+.-]*:/i.test(t)) return safeUrl(t);
    if (/^[/#?.]/.test(t)) return OUTSIDE.test(t) ? null : safeUrl(t);
    const hash = t.indexOf('#');
    const name = (hash < 0 ? t : t.slice(0, hash)).trim();
    const part = hash < 0 ? '' : t.slice(hash);
    if (name === '') return part.length > 1 ? safeUrl(part) : null;
    if (OUTSIDE.test(name) || /[\x00-\x1f\x7f\\]/.test(name)) return null;
    return safeUrl(`./${name.replace(/\s+/g, '%20')}.json${part}`);
  }

  // Inline nodes of `s`; `linked` inside a link's words, where links and images are their words.
  function inline(s, linked = false, depth = 0) {
    if (!meter.spend(s.length + 1) || depth >= MAX_VALUE_DEPTH) return [text(s)];
    const found = new Map();
    // A // after a : is an address's (http://), unless a ~ escapes the :.
    const addressed = (at, from) => s[at - 1] === ':' && !escaped(s, at - 1, from);
    // The first place from `from` on where `m` closes, kept under `key`; an escaping ~ before it keeps it
    // open (but never for the }}} of {{{ }}}, whose words are as written), and so does an address's //.
    // Each key is asked with a growing `from`, so each place is looked at once.
    const search = (key, m, from) => {
      let at = found.get(key);
      if (at === undefined || (at !== -1 && at < from)) {
        at = s.indexOf(m, from);
        while (at !== -1 && ((m !== '}}}' && escaped(s, at, from)) || (m === '//' && addressed(at, from)))) at = s.indexOf(m, at + 1);
        found.set(key, at);
      }
      return at;
    };
    // Where a mark run closes: as search does, but past each {{{ }}}, [[ ]], {{ }} and << >> opened before
    // it, which inline reads whole before any mark in them (**{{{a**b}}}** is a**b as code in bold). Each
    // mark asks with a growing `from` and keeps its own pair closers, so each place is looked at once a mark.
    const closer = (m, from) => {
      if (!MARKS[m]) return search(m, m, from);
      let at = found.get(m);
      if (at === undefined || (at !== -1 && at < from)) {
        const re = MARK_SCAN[m];
        re.lastIndex = from;
        at = -1;
        for (let hit = re.exec(s); hit; hit = re.exec(s)) {
          const p = hit.index;
          const h = hit[0];
          if (escaped(s, p, from) || (h === '//' && addressed(p, from))) re.lastIndex = p + 1;
          else if (h === m) {
            at = p;
            break;
          } else {
            const close = h === '{{{' ? '}}}' : PAIRS[h];
            let end = search(`${m}${close}`, close, p + h.length);
            // No closer after it: inline reads the {{{ as written, all three { at once, a pair's first character alone.
            if (end === -1) re.lastIndex = p + (h === '{{{' ? 3 : 1);
            else {
              if (h === '{{{' || h === '<<') while (s[end + close.length] === close[0]) end++;
              re.lastIndex = end + close.length;
            }
          }
        }
        found.set(m, at);
      }
      return at;
    };
    const out = [];
    let from = 0;
    // Whether the two characters at `i` open a mark inline reads: a mark run, not an address's //, with
    // its closer after it and words between.
    const opensMark = (i, two = s.slice(i, i + 2)) => {
      if (!MARKS[two] || (two === '//' && addressed(i, 0))) return false;
      const end = closer(two, i + 2);
      return end !== -1 && end !== i + 2;
    };
    const put = (i, end, nodes) => {
      out.push(text(s.slice(from, i)));
      for (const n of nodes) out.push(n);
      from = end;
      return end - 1;
    };
    for (let i = 0; i < s.length; i++) {
      const c = s[i];
      const two = s.slice(i, i + 2);
      if (c === '~') {
        WEB.lastIndex = i + 1;
        const url = WEB.exec(s);
        // An escaped address stays as written; a ~ at the very end, or before a space, tab or line break,
        // escapes nothing and is itself (costs ~ 5 keeps its ~).
        if (url) i = put(i, i + 1 + url[0].length, [text(url[0])]);
        else if (i + 1 < s.length && !/\s/.test(s[i + 1])) {
          const kept = String.fromCodePoint(s.codePointAt(i + 1));
          i = put(i, i + 1 + kept.length, [text(kept)]);
        }
      } else if (two === '\\\\') {
        let end = i + 2;
        while (s[end] === ' ' || s[end] === '\t') end++;
        i = put(i, end, [text('\n')]);
      } else if (s.startsWith('{{{', i)) {
        let end = closer('}}}', i + 3);
        // No }}} after it: the {{{ is as written.
        if (end === -1) {
          i += 2;
          continue;
        }
        while (s[end + 3] === '}') end++;
        i = put(i, end + 3, [{ type: 'code', value: s.slice(i + 3, end) }]);
      } else if (PAIRS[two]) {
        let end = closer(PAIRS[two], i + 2);
        if (end === -1) continue;
        if (two === '<<') while (s[end + 2] === '>') end++;
        const inner = s.slice(i + 2, end);
        let nodes;
        if (two === '<<') {
          const words = inner.replace(/^<+|>+$/g, '').trim();
          const kind = /^[^\s|]*/.exec(words)[0] || 'plugin';
          const seen = plugins.get(kind);
          if (seen) seen.count++;
          else plugins.set(kind, { line, path: `/blocks/${blocks.length}`, count: 1 });
          nodes = [text(words)];
        } else {
          const bar = inner.indexOf('|');
          const target = (bar < 0 ? inner : inner.slice(0, bar)).trim();
          const words = bar < 0 ? '' : inner.slice(bar + 1);
          if (two === '{{') {
            const alt = plain(unfile(inline(words, true, depth + 1))).trim();
            const src = /^https?:/i.test(target) || !OUTSIDE.test(target) ? safeImageUrl(target) : null;
            nodes = [src === null || linked ? text(alt || target) : { type: 'file', image: { type: 'image', src, ...(alt ? { alt } : {}) } }];
          } else {
            const kids = words.trim() ? flat(inline(words, true, depth + 1)) : [text(target)];
            const href = linked ? null : address(target);
            nodes = href === null ? kids : [{ type: 'link', href, children: kids }];
          }
        }
        i = put(i, end + 2, nodes);
      } else if (opensMark(i, two)) {
        const end = closer(two, i + 2);
        const kids = flat(inline(s.slice(i + 2, end), linked, depth + 1));
        const mark = MARKS[two];
        const nodes = mark === 'code' ? [{ type: 'code', value: plain(kids) }] : mark === 'sup' || mark === 'sub' ? [{ type: 'text', value: plain(kids), marks: [mark] }] : [{ type: mark, children: unfile(kids) }];
        i = put(i, end + 2, nodes);
      } else if (c === 'h' && !linked && !WORD.test(s[i - 1] ?? '')) {
        SCHEME.lastIndex = i;
        // The address runs to the first character it never holds or the first mark it is followed by; each
        // character is looked at once, and each mark's closer is the one inline searches for.
        let end = SCHEME.test(s) ? SCHEME.lastIndex : i;
        if (end > i) while (end < s.length && URL_CHAR.test(s[end]) && !opensMark(end)) end++;
        const url = urlEnd(s.slice(i, end));
        const href = url.includes('://') && url.length > url.indexOf('://') + 3 ? safeUrl(url) : null;
        if (href !== null) i = put(i, i + url.length, [{ type: 'link', href, children: [text(url)] }]);
      }
    }
    out.push(text(s.slice(from)));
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
  // A line that opens a block; in a list, any marker run is an item, else a lone * or # opens a list.
  const opens = (l, inList = false) => HEADING.test(l) || ROW.test(l) || RULE.test(l) || OPEN.test(l) || (LIST.test(l) && (inList || LIST.exec(l)[1].length === 1));
  // A table row's cells, split at the | outside [[ ]], {{ }} and {{{ }}}; a ~| stays in its cell. Each
  // pair ends where inline ends it: an escaping ~ keeps ]] }} and >> open, never the }}} of {{{ }}}.
  function cells(row) {
    const s = row.trim().slice(1);
    const parts = [];
    const pairs = new Map();
    const end = (m, from) => {
      let at = pairs.get(m);
      if (at === undefined || (at !== -1 && at < from)) {
        at = s.indexOf(m, from);
        while (at !== -1 && m !== '}}}' && escaped(s, at, from)) at = s.indexOf(m, at + 1);
        pairs.set(m, at);
      }
      return at;
    };
    let start = 0;
    for (let i = 0; i < s.length; i++) {
      const two = s.slice(i, i + 2);
      const open = s.startsWith('{{{', i) ? ['{{{', '}}}'] : PAIRS[two] ? [two, PAIRS[two]] : null;
      if (s[i] === '~') i++;
      else if (open) {
        const at = end(open[1], i + open[0].length);
        if (at !== -1) i = at + open[1].length - 1;
        // A {{{ with no }}} after it is as written, all three of its { at once, as inline reads it.
        else if (open[0] === '{{{') i += 2;
      } else if (s[i] === '|') {
        parts.push(s.slice(start, i));
        start = i + 1;
      }
    }
    if (s.slice(start).trim() !== '' || parts.length === 0) parts.push(s.slice(start));
    return parts;
  }

  let cut = null;
  let cutAt = null;
  let noCode = false;
  for (let k = 0; k < all.length;) {
    line = k + 1;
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
    else if (!noCode && OPEN.test(l)) {
      let c = k + 1;
      while (c < all.length && pay(c) && !CLOSE.test(all[c])) c++;
      // No }}} line to the end: no {{{ line after this one has one either. Past the budget: cut where it opens.
      if (c >= all.length || meter.over) {
        noCode = c >= all.length;
        continue;
      }
      own({ type: 'code', value: all.slice(k + 1, c).map((x) => x.replace(/^ (?=[ \t]*\}\}\})/, '')).join('\n') });
      k = c + 1;
    } else if ((m = HEADING.exec(l))) {
      let body = l.slice(m[0].length).trimEnd();
      let j = body.length;
      while (j > 0 && body[j - 1] === '=') j--;
      // The closing = run goes; an odd ~ run before it escapes its first =, which stays (a~= is a=, a~~= is a~).
      if (j < body.length) body = body.slice(0, escaped(body, j) ? j + 1 : j);
      const content = flat(inline(body)).map((n) => (n.type === 'text' && !n.marks ? text(n.value.replace(/\n/g, ' ')) : n));
      if (content.length) own({ type: 'heading', level: m[1].length, content });
      k++;
    } else if (RULE.test(l)) {
      own({ type: 'divider' });
      k++;
    } else if ((m = LIST.exec(l)) && m[1].length === 1) {
      const lists = [];
      const stack = [];
      const items = [];
      for (; k < all.length && pay(k); k++) {
        m = LIST.exec(all[k]);
        if (!m) {
          if (BLANK.test(all[k]) || opens(all[k], true)) break;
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
        items.push({ item, words: all[k].slice(m[0].length), list: top.list, at: top.list.items.length - 1 });
      }
      // A list with an item that opens with no box is no checklist: its items keep their words as written.
      const unboxed = new Set();
      for (const e of items) if (!BOX.test(e.words)) unboxed.add(e.list);
      // Each item read once its lines are all in: an item holding a list keeps its words in `content`. A
      // checklist's item loses its box and is checked when it is ☒.
      for (const { item, words, list, at } of items) {
        const box = unboxed.has(list) ? null : BOX.exec(words);
        for (const n of flat(inline(box ? words.slice(box[0].length) : words))) item.push(n);
        if (box) {
          list.task = true;
          const it = list.items[at];
          list.items[at] = { ...(Array.isArray(it) ? { content: it } : it), checked: box[1] === '☒' };
        }
      }
      for (const list of lists) own(list);
    } else if (ROW.test(l)) {
      const rows = [];
      const first = k;
      for (; k < all.length && pay(k) && ROW.test(all[k]); k++) {
        const parts = cells(all[k]);
        if (!meter.spend(parts.length * CELL_WORK)) break;
        rows.push(parts.map((p) => ({ head: p.trimStart().startsWith('='), content: flat(inline(p.trimStart().startsWith('=') ? p.trimStart().slice(1) : p)) })));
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
      paragraph(words.join(' '));
    }
  }

  let title;
  const h1s = blocks.filter((b) => b.type === 'heading' && b.level === 1);
  // A lone first level 1 heading of plain words is the page's title.
  if (blocks[0]?.type === 'heading' && blocks[0].level === 1 && h1s.length === 1 && blocks[0].content.every((n) => n.type === 'text' && !n.marks)) {
    title = plain(blocks.shift().content);
  }
  const notices = [...plugins].map(([kind, { line: at, path, count }]) => ({ code: 'markup_kept_as_text', importer: 'creole', path, line: at, kind, count, fix: `<<${kind}>> is a wiki plugin with no doc form; its words are kept` }));
  if (cut) {
    cut.path = `/blocks/${Math.max(0, blocks.indexOf(cutAt))}`;
    notices.push(cut);
  }
  return { doc: { ...(title ? { title } : {}), blocks }, notices };
}
