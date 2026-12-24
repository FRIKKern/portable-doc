// SPDX-License-Identifier: Apache-2.0
// fromTWiki: a TWiki or Foswiki topic's text (TML) as a doc. Read block by block:
//   ---+ to ---++++++ (---+!! too)        headings
//   *b* _i_ __bi__ =fixed= ==bold fixed==  strong, em, both, code and strong code, each between spaces or stops
//   [[Web.Topic][words]] [[Topic]]         links: a topic its doc beside this one (./web-topic.json), an address
//   [[https://…][words]] https://…         through safeUrl; never fetched. WikiWords are plain words
//   !WikiWord                              the word as written, the ! left out
//   three spaces then * or 1.              lists, nested by each three spaces more
//   three spaces then $ term: words        a list of strong terms, each with its definition
//   | *head* | cell |                      table rows, a first row of *head* cells the head; a row's last cell
//                                          may lack its closing |
//   <verbatim> <pre>                       a code block to its closing tag (or the end); the rest of that line
//                                          is read as a line of its own
//   --- alone   %TOC%                      a divider; a contents block
//   %META:…% lines                         left out
//   any other %MACRO% or %MACRO{…}%        its name as words, never expanded, one notice per name
// Every line is charged to the import's work meter (import-work.js) before it is read, every inline run and
// table cell as it is read; where the work passes the budget the rest is one plain paragraph with the
// budget's notice. Each closer is searched for once from where the last search for it stopped.

import { MAX_VALUE_DEPTH } from '@portable-doc/validate';
import { slug } from './heading-anchors.js';
import { CELL_WORK, budgetNotice, meterFor } from './import-work.js';
import { safeUrl } from './util.js';

const text = (value) => ({ type: 'text', value });
const BLANK = /^[ \t]*$/;
const HEADING = /^---(\+{1,6})(?!\+)(?:!!)?/;
const RULE = /^-{3,}[ \t]*$/;
const ITEM = /^((?: {3}|\t)+)(\*|\d+\.?)[ \t]+/;
const TERM = /^((?: {3}|\t)+)\$[ \t]+([^:]*):[ \t]*/;
const ROW = /^[ \t]*\|/;
const VERBATIM = /^[ \t]*<(verbatim|pre)\b[^>]*>/i;
const META = /^%META:\w+\{.*\}%[ \t]*$/;
const MACRO = /%([A-Z][A-Z0-9_]*)(%|\{)/y;
const WEB = /https?:\/\/[^\s<>"'[\]{}|]+/y;
const WORD = /[\p{L}\p{N}]/u;
const MARKS = { '==': 'strong code', __: 'strong em', '*': 'strong', _: 'em', '=': 'code' };
// What may stand before a mark's opener and after its closer.
const EDGE = /[\s(,.;:!?)'"-]/;
// The most lists built one in another; a deeper item is an item of the last one.
const MOST_LISTS = 8;

function merge(nodes) {
  const out = [];
  for (const n of nodes) {
    if (n.type === 'text' && out.at(-1)?.type === 'text') out.at(-1).value += n.value;
    else if (n.type !== 'text' || n.value !== '') out.push(n);
  }
  return out;
}
const unblock = (nodes) => merge(nodes.filter((n) => n.type !== 'file'));
function flat(nodes) {
  const out = unblock(nodes);
  if (out[0]?.type === 'text') out[0] = text(out[0].value.trimStart());
  if (out.at(-1)?.type === 'text') out[out.length - 1] = text(out.at(-1).value.trimEnd());
  return out.filter((n) => n.type !== 'text' || n.value !== '');
}
function urlEnd(url) {
  let end = url.length;
  while (end > 0 && '.,;:!?'.includes(url[end - 1])) end--;
  if (url[end - 1] === ')' && !url.slice(0, end).includes('(')) end--;
  return url.slice(0, end);
}
// A link's address: a scheme through safeUrl, a topic (Web.Topic#Anchor) its doc beside this one.
function address(target) {
  const t = target.trim();
  if (/^[a-z][a-z0-9+.-]*:/i.test(t)) return safeUrl(t);
  const hash = t.indexOf('#');
  const name = slug(hash < 0 ? t : t.slice(0, hash));
  const part = hash < 0 ? '' : slug(t.slice(hash + 1));
  if (name === '') return part ? safeUrl(`#${part}`) : null;
  return safeUrl(`./${name}.json${part ? `#${part}` : ''}`);
}

/** A TWiki or Foswiki topic as { doc, notices }. `limits`: the import's limits or its work meter. Never throws. */
export function fromTWiki(source, limits) {
  const meter = meterFor(limits);
  const all = (typeof source === 'string' ? source : '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split('\n');
  if (all.at(-1) === '') all.pop();
  const blocks = [];
  const kept = new Map();
  const own = (b) => blocks.push(b);
  let line = 1;
  const note = (name) => {
    const seen = kept.get(name);
    if (seen) seen.count++;
    else kept.set(name, { line, path: `/blocks/${blocks.length}`, count: 1 });
  };

  // Inline nodes of `s`; `linked` inside a link's words, where links and contents are their words. `before` and
  // `after` stand next to `s` where it was cut from: a mark's words are read beside the mark itself, as TWiki
  // reads them, so ____ or *_*_ opens no mark at its words' edge, and a long run of them is no deeper each level.
  function inline(s, linked = false, depth = 0, before, after) {
    if (!meter.spend(s.length + 1) || depth >= MAX_VALUE_DEPTH) return [text(s)];
    const found = new Map();
    const charAt = (j) => (j === s.length ? after : s[j]);
    // The first place from `from` on where `m` closes; a mark with no space before it and an edge after it.
    const closer = (m, from) => {
      let at = found.get(m);
      if (at === undefined || (at !== -1 && at < from)) {
        at = s.indexOf(m, from);
        const bad = (j) => m !== ']]' && (/\s/.test(s[j - 1]) || (charAt(j + m.length) !== undefined && !EDGE.test(charAt(j + m.length))) || (m.length === 1 && (charAt(j + 1) === m || s[j - 1] === m)));
        while (at !== -1 && bad(at)) at = s.indexOf(m, at + 1);
        found.set(m, at);
      }
      return at;
    };
    // Each { matched with its } in one pass, made the first time a %MACRO{ needs it.
    let pairs = null;
    const pair = (open) => {
      if (!pairs) {
        pairs = new Map();
        const stack = [];
        for (let j = 0; j < s.length; j++) {
          if (s[j] === '{') stack.push(j);
          else if (s[j] === '}' && stack.length) pairs.set(stack.pop(), j);
        }
      }
      return pairs.get(open) ?? -1;
    };
    const out = [];
    let from = 0;
    const put = (i, end, nodes) => {
      out.push(text(s.slice(from, i)));
      for (const n of nodes) out.push(n);
      from = end;
      return end - 1;
    };
    for (let i = 0; i < s.length; i++) {
      const c = s[i];
      const m = s.startsWith('==', i) ? '==' : s.startsWith('__', i) ? '__' : MARKS[c] ? c : null;
      if (m && (i === 0 ? before === undefined || EDGE.test(before) : EDGE.test(s[i - 1])) && s[i + m.length] && !/\s/.test(s[i + m.length])) {
        const end = closer(m, i + m.length + 1);
        if (end === -1) continue;
        const inner = s.slice(i + m.length, end);
        const [outer, kind] = MARKS[m].split(' ');
        const kids = kind === 'code' || outer === 'code' ? [{ type: 'code', value: inner }] : flat(inline(inner, linked, depth + 1, m.at(-1), m[0]));
        const node = kind ? { type: outer, children: kind === 'code' ? kids : [{ type: kind, children: kids }] } : outer === 'code' ? kids[0] : { type: outer, children: kids };
        i = put(i, end + m.length, [node]);
      } else if (c === '!' && (i === 0 || !WORD.test(s[i - 1])) && WORD.test(s[i + 1] ?? '')) {
        let j = i + 1;
        while (j < s.length && WORD.test(s[j])) j++;
        out.push(text(s.slice(from, i)), text(s.slice(i + 1, j)));
        from = j;
        i = j - 1;
      } else if (c === '[' && s[i + 1] === '[') {
        const end = closer(']]', i + 2);
        if (end === -1) continue;
        const inner = s.slice(i + 2, end);
        const split = inner.indexOf('][');
        const [target, words] = split >= 0 ? [inner.slice(0, split), inner.slice(split + 2)] : [inner, ''];
        const kids = words.trim() ? flat(inline(words, true, depth + 1)) : [text(target.trim())];
        const href = linked ? null : address(target);
        i = put(i, end + 2, href === null ? kids : [{ type: 'link', href, children: kids }]);
      } else if (c === '%') {
        MACRO.lastIndex = i;
        const mac = MACRO.exec(s);
        if (!mac) continue;
        let end = MACRO.lastIndex;
        if (mac[2] === '{') {
          const shut = pair(end - 1);
          if (shut === -1 || s[shut + 1] !== '%') continue;
          end = shut + 2;
        }
        const toc = mac[1] === 'TOC' && !linked;
        if (!toc) note(mac[1]);
        i = put(i, end, [toc ? { type: 'file', block: { type: 'toc' } } : text(mac[1])]);
      } else if (c === 'h' && !linked && !WORD.test(s[i - 1] ?? '')) {
        WEB.lastIndex = i;
        const url = urlEnd(WEB.exec(s)?.[0] ?? '');
        const href = url.length > url.indexOf('://') + 3 ? safeUrl(url) : null;
        if (href !== null) i = put(i, i + url.length, [{ type: 'link', href, children: [text(url)] }]);
      }
    }
    out.push(text(s.slice(from)));
    return merge(out);
  }

  // A paragraph of `words`; a %TOC% in it a block of its own, where it stands.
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
        own(n.block);
      }
    }
    flush();
  }

  // Lines 0 to j charged to the meter, each twice its length; false once the meter is over.
  let charged = 0;
  const pay = (j) => {
    for (; charged <= j && charged < all.length; charged++) meter.spend(2 * (all[charged].length + 2));
    return !meter.over;
  };
  const opens = (l) => HEADING.test(l) || RULE.test(l) || ITEM.test(l) || TERM.test(l) || ROW.test(l) || VERBATIM.test(l) || META.test(l);
  // A table row's cells, split at the | outside [[ ]]; `open` when the last one has no | after it.
  function cells(row) {
    const s = row.trim().slice(1);
    const parts = [];
    let start = 0;
    let shut = -2;
    for (let i = 0; i < s.length; i++) {
      if (s[i] === '[' && s[i + 1] === '[') {
        if (shut !== -1 && shut < i) shut = s.indexOf(']]', i + 2);
        if (shut !== -1) i = shut + 1;
      } else if (s[i] === '|') {
        parts.push(s.slice(start, i).trim());
        start = i + 1;
      }
    }
    const last = s.slice(start).trim();
    if (last !== '') parts.push(last);
    return { parts, open: last !== '' };
  }

  let cut = null;
  for (let k = 0; k < all.length;) {
    line = k + 1;
    if (!pay(k)) {
      const words = all.slice(k).join(' ').replace(/\s+/g, ' ').trim();
      if (words) own({ type: 'paragraph', content: [text(words)] });
      cut = budgetNotice(meter, `/blocks/${Math.max(0, blocks.length - 1)}`, k + 1, all.length - k);
      break;
    }
    const l = all[k];
    let m;
    if (BLANK.test(l) || META.test(l)) k++;
    else if ((m = VERBATIM.exec(l))) {
      const close = new RegExp(`</${m[1]}\\s*>`, 'i');
      const body = [l.slice(m[0].length)];
      let c = k;
      let shut = close.exec(body[0]);
      while (!shut && ++c < all.length && pay(c)) shut = close.exec((body[body.length] = all[c]));
      if (meter.over) continue;
      const rest = shut ? body.at(-1).slice(shut.index + shut[0].length) : '';
      if (shut) body[body.length - 1] = body.at(-1).slice(0, shut.index);
      if (body[0].trim() === '') body.shift();
      if (body.length && body.at(-1).trim() === '') body.pop();
      own({ type: 'code', value: body.join('\n') });
      if (BLANK.test(rest)) k = c + 1;
      else all[(k = c)] = rest;
    } else if ((m = HEADING.exec(l))) {
      const content = flat(unblock(inline(l.slice(m[0].length))));
      if (content.length) own({ type: 'heading', level: m[1].length, content });
      k++;
    } else if (RULE.test(l)) {
      own({ type: 'divider' });
      k++;
    } else if (ITEM.test(l)) {
      const lists = [];
      const stack = [];
      const items = [];
      for (; k < all.length && pay(k) && (m = ITEM.exec(all[k])); k++) {
        let indent = m[1].replace(/\t/g, '   ').length / 3;
        const ordered = m[2] !== '*';
        while (stack.length && stack.at(-1).indent > indent) stack.pop();
        if (stack.length >= MOST_LISTS && stack.at(-1).indent < indent) indent = stack.at(-1).indent;
        let last = stack.at(-1);
        if (!last || last.indent < indent || last.list.ordered !== ordered) {
          const list = { type: 'list', ordered, items: [] };
          if (last && last.indent === indent) stack.pop();
          const parent = stack.at(-1)?.list.items;
          if (!parent) lists.push(list);
          else {
            if (Array.isArray(parent.at(-1))) parent[parent.length - 1] = { content: parent.at(-1), children: [] };
            parent.at(-1).children.push(list);
          }
          stack.push((last = { indent, list }));
        }
        const item = [];
        last.list.items.push(item);
        items.push({ item, words: all[k].slice(m[0].length) });
      }
      for (const { item, words } of items) for (const n of flat(inline(words))) item.push(n);
      for (const list of lists) own(list);
    } else if (TERM.test(l)) {
      const items = [];
      for (; k < all.length && pay(k) && (m = TERM.exec(all[k])); k++) {
        const head = flat(inline(m[2]));
        const said = flat(inline(all[k].slice(m[0].length)));
        const item = merge([...(head.length ? [{ type: 'strong', children: head }] : []), ...(head.length && said.length ? [text(': ')] : []), ...said]);
        if (item.length) items.push(item);
      }
      if (items.length) own({ type: 'list', ordered: false, items });
    } else if (ROW.test(l)) {
      const rows = [];
      const first = k;
      for (; k < all.length && pay(k) && ROW.test(all[k]); k++) {
        const { parts, open } = cells(all[k]);
        if (!parts.length) continue;
        if (!meter.spend(parts.length * CELL_WORK)) break;
        // A *head* cell is one strong mark from its first * to its last: in a head row its words, elsewhere
        // kept strong. Cells such as *a* and *b* read as words with marks, never as one cell's head. Words after
        // a head row's last | leave it a head row.
        rows.push(parts.map((p, i) => {
          const cell = flat(inline(p));
          const head = p.startsWith('*') && p.endsWith('*') && cell.length === 1 && cell[0].type === 'strong';
          return { head: head || (open && i > 0 && i === parts.length - 1), cell, words: head ? cell[0].children : cell };
        }));
      }
      let width = 0;
      for (const r of rows) width = Math.max(width, r.length);
      const pad = (cells) => cells.concat(Array.from({ length: width - cells.length }, () => []));
      const head = rows.length > 1 && rows[0].every((c) => c.head) ? rows.shift() : null;
      if (!meter.spend(width * (rows.length + 1) * CELL_WORK)) k = first;
      else if (rows.length || head) own({ type: 'table', ...(head ? { head: pad(head.map((c) => c.words)) } : {}), rows: rows.map((r) => pad(r.map((c) => c.cell))) });
    } else {
      const words = [l];
      for (k++; k < all.length && pay(k) && !BLANK.test(all[k]) && !opens(all[k]); k++) words.push(all[k]);
      paragraph(words.join(' '));
    }
  }

  const notices = [...kept].map(([name, { line: at, path, count }]) => ({
    code: 'twiki_macro_kept',
    importer: 'twiki',
    path,
    line: at,
    name,
    count,
    fix: `%${name}% is a TWiki macro with no doc form; its name is kept as words and never expanded`,
  }));
  if (!cut && meter.over) cut = budgetNotice(meter, `/blocks/${Math.max(0, blocks.length - 1)}`, all.length, 1);
  if (cut) notices.push(cut);
  return { doc: { blocks }, notices };
}
