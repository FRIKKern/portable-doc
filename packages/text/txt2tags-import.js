// SPDX-License-Identifier: Apache-2.0
// fromTxt2tags: a txt2tags source (.t2t) as a doc. Read line by line:
//   the first three lines                 the header: title, author and date into meta, unless line 1 is empty
//   %!settings, % comments, %%% areas     dropped
//   = h = to ===== h =====, + h +         headings, + ones numbered in txt2tags; a [label] after is the id
//   **b** //i// __u__ --s-- ``m``         strong, em, underline, strike and code; ""raw"" and ''tagged'' words as text
//   [label url] [image.png] addresses     links through safeUrl, images through safeImageUrl, never read or
//                                         fetched; a path out of the file's folder is kept as its words
//   - + : items, nested by indent         bullet, numbered and definition lists; an empty item closes a level
//   | cell and || head rows               a table
//   ``` areas and ``` line                code; """ and ''' areas kept as text with one notice per kind
//   a tab-indented line                   a quote; 20 or more - = or _ alone a divider
// Every line is charged to the import's work meter (import-work.js) before it is read, every inline run and
// table cell as it is read; past the budget the rest is one plain paragraph with the budget's notice. Each
// closer is searched for once from where the last search for it stopped.

import { CELL_WORK, budgetNotice, meterFor } from './import-work.js';
import { importMeta } from './import-meta.js';
import { safeImageUrl, safeUrl } from './util.js';

const text = (value) => ({ type: 'text', value });
const BLANK = /^[ \t]*$/;
const HEADING = /^[ \t]*(={1,5}|\+{1,5})(?![=+])(.*?[^=+ \t].*?)\1(?:\[([\w.:-]*)\])?[ \t]*$/;
const ITEM = /^( *)([-+:])(?:[ \t]+(.*?)[ \t]*)?$/;
const ROW = /^[ \t]*\|/;
const RULE = /^[ \t]*([-=_])\1{19,}[ \t]*$/;
const AREA = /^(```|"""|''')[ \t]*$/;
const ONE_LINE = /^(```|"""|''') (.*)$/;
const WEB = /https?:\/\/[^\s<>"'[\]{}|\\]+/y;
const WORD = /[\p{L}\p{N}]/u;
const MARKS = { '**': 'strong', '//': 'em', __: 'underline', '--': 'strike', '``': 'code', '""': 'raw', "''": 'raw' };
const IMAGE = /^[^\s[\]]+\.(?:png|jpe?g|gif|svg|webp|bmp)$/i;
// A path that leaves the file's folder: a .. step, or led by / or \.
const OUTSIDE = /^[/\\]|(?:^|[/\\])\.\.(?:[/\\]|$)/;
const MOST_MARKS = 32;
const MOST_LISTS = 8;

function merge(nodes) {
  const out = [];
  for (const n of nodes) {
    if (n.type === 'text' && out.at(-1)?.type === 'text') out.at(-1).value += n.value;
    else if (n.type !== 'text' || n.value !== '') out.push(n);
  }
  return out;
}
const plain = (nodes) => nodes.map((n) => (n.type === 'text' || n.type === 'code' ? n.value : n.type === 'file' ? n.image.alt ?? n.image.src : plain(n.children ?? []))).join('');
const unfile = (nodes) => merge(nodes.map((n) => (n.type === 'file' ? text(n.image.src) : n)));
function flat(nodes) {
  const out = unfile(nodes);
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
// A link's address: a scheme or in-doc address through safeUrl, an e-mail address as mailto:, a path beside the file.
function address(target) {
  if (/^[a-z][a-z0-9+.-]*:/i.test(target)) return safeUrl(target);
  if (/^[^\s@/]+@[^\s@/]+\.[a-z]+$/i.test(target)) return safeUrl(`mailto:${target}`);
  if (OUTSIDE.test(target) || /[\x00-\x1f\x7f\\]/.test(target)) return null;
  return safeUrl(/^[#?.]/.test(target) ? target : `./${target}`);
}

/** A txt2tags source as { doc, notices }. `limits`: the import's limits or its work meter. Never throws. */
export function fromTxt2tags(source, limits) {
  const meter = meterFor(limits);
  const all = (typeof source === 'string' ? source : '').replace(/^﻿/, '').replace(/\r\n?/g, '\n').split('\n');
  if (all.at(-1) === '') all.pop();
  const blocks = [];
  const kept = new Map();
  const own = (b) => blocks.push(b);
  let line = 1;

  function inline(s, linked = false, depth = 0) {
    if (!meter.spend(s.length + 1) || depth >= MOST_MARKS) return [text(s)];
    const found = new Map();
    // The first closer `m` from `from` on with no space before it; `from` only grows, so each place is looked at once.
    const closer = (m, from) => {
      let at = found.get(m);
      if (at === undefined || (at !== -1 && at < from)) {
        at = s.indexOf(m, from);
        while (at !== -1 && (/\s/.test(s[at - 1]) || (m === '//' && s[at - 1] === ':'))) at = s.indexOf(m, at + 1);
        found.set(m, at);
      }
      return at;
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
      const two = s.slice(i, i + 2);
      if (MARKS[two] && s[i + 2] && !/\s/.test(s[i + 2]) && s[i + 2] !== two[0] && !(two === '//' && s[i - 1] === ':')) {
        const end = closer(two, i + 3);
        if (end === -1) continue;
        const inner = s.slice(i + 2, end);
        const mark = MARKS[two];
        const nodes = mark === 'code' ? [{ type: 'code', value: inner }] : mark === 'raw' ? [text(inner)] : [{ type: mark, children: unfile(flat(inline(inner, linked, depth + 1))) }];
        i = put(i, end + 2, nodes);
      } else if (s[i] === '[') {
        const end = closer(']', i + 1);
        if (end === -1) continue;
        const inner = s.slice(i + 1, end).trim();
        if (inner.includes('[')) continue;
        const cut = inner.search(/\s\S+$/);
        if (IMAGE.test(inner)) {
          const src = !linked && !OUTSIDE.test(inner) ? safeImageUrl(inner) : null;
          i = put(i, end + 1, [src === null ? text(inner) : { type: 'file', image: { type: 'image', src } }]);
        } else if (cut > 0) {
          const kids = flat(inline(inner.slice(0, cut), true, depth + 1));
          const href = linked ? null : address(inner.slice(cut + 1));
          i = put(i, end + 1, href === null ? kids : [{ type: 'link', href, children: kids }]);
        }
      } else if (s[i] === 'h' && !linked && !WORD.test(s[i - 1] ?? '')) {
        WEB.lastIndex = i;
        const m = WEB.exec(s);
        const url = m ? urlEnd(m[0]) : '';
        const href = url.length > url.indexOf('://') + 3 ? safeUrl(url) : null;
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
  const keep = (kind) => {
    const seen = kept.get(kind);
    if (seen) seen.count++;
    else kept.set(kind, { line, path: `/blocks/${blocks.length}`, count: 1 });
  };

  let charged = 0;
  const pay = (j) => {
    for (; charged <= j && charged < all.length; charged++) meter.spend(all[charged].length + 2);
    return !meter.over;
  };
  const opens = (l) => l[0] === '%' || l[0] === '\t' || AREA.test(l) || ONE_LINE.test(l) || HEADING.test(l) || RULE.test(l) || ROW.test(l) || ITEM.test(l);

  // The header: title, author, date.
  const meta = {};
  let k = 0;
  if (all.length && !BLANK.test(all[0]) && pay(2)) {
    const [title, author, date] = all.slice(0, 3).map((h) => (h ?? '').trim());
    if (title) meta.title = title;
    if (author || date) meta.meta = { ...(author ? { author } : {}), ...(date ? { date } : {}) };
    k = Math.min(3, all.length);
  }

  let cut = null;
  let cutAt = null;
  const unclosed = new Set();
  while (k < all.length) {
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
    else if (/^%%%[ \t]*$/.test(l)) {
      let c = k + 1;
      if (!unclosed.has('%%%')) while (c < all.length && pay(c) && !/^%%%[ \t]*$/.test(all[c])) c++;
      if (c >= all.length) unclosed.add('%%%');
      k = c >= all.length ? k + 1 : c + 1;
    } else if (l[0] === '%') k++;
    else if ((m = AREA.exec(l))) {
      // An area runs to its closing line, or to the end of the text.
      let c = k + 1;
      while (c < all.length && pay(c) && all[c].trimEnd() !== m[1]) c++;
      if (meter.over) continue;
      const body = all.slice(k + 1, c).join('\n');
      if (m[1] === '```') own({ type: 'code', value: body });
      else if (body.trim()) {
        keep(m[1] === '"""' ? 'raw' : 'tagged');
        own({ type: 'paragraph', content: [text(body)] });
      }
      k = c + 1;
    } else if ((m = ONE_LINE.exec(l))) {
      if (m[1] === '```') own({ type: 'code', value: m[2] });
      else if (m[2].trim()) {
        keep(m[1] === '"""' ? 'raw' : 'tagged');
        own({ type: 'paragraph', content: [text(m[2].trim())] });
      }
      k++;
    } else if ((m = HEADING.exec(l))) {
      const content = flat(inline(m[2].trim()));
      if (content.length) own({ type: 'heading', level: m[1].length, ...(m[3] ? { id: m[3] } : {}), content });
      k++;
    } else if (RULE.test(l)) {
      own({ type: 'divider' });
      k++;
    } else if (l[0] === '\t') {
      const words = [];
      for (; k < all.length && pay(k) && all[k][0] === '\t' && !BLANK.test(all[k]); k++) words.push(all[k].trim());
      const content = flat(unfile(inline(words.join(' '))));
      if (content.length) own({ type: 'blockquote', content });
    } else if (ROW.test(l)) {
      const rows = [];
      const first = k;
      for (; k < all.length && pay(k) && ROW.test(all[k]); k++) {
        const r = all[k].trim();
        const parts = r.replace(/^\|\|?/, '').replace(/[ \t]\|+$/, '').split(/[ \t]\|+(?=[ \t]|$)/);
        if (!meter.spend(parts.length * CELL_WORK)) break;
        rows.push({ head: r.startsWith('||'), cells: parts.map((p) => flat(unfile(inline(p)))) });
      }
      let width = 0;
      for (const r of rows) width = Math.max(width, r.cells.length);
      if (!meter.spend(width * rows.length * CELL_WORK)) k = first;
      else if (rows.length) {
        const fill = (r) => r.cells.concat(Array.from({ length: width - r.cells.length }, () => []));
        const head = rows[0].head;
        own({ type: 'table', ...(head ? { head: fill(rows[0]) } : {}), rows: rows.slice(head ? 1 : 0).map(fill) });
      }
    } else if (ITEM.test(l)) {
      const lists = [];
      const stack = [];
      const items = [];
      for (; k < all.length && pay(k); k++) {
        const t = all[k];
        if (BLANK.test(t)) {
          // One blank line inside a list; a second, or a line that is no item after it, ends it.
          if (k + 1 < all.length && ITEM.exec(all[k + 1])?.[3]) continue;
          break;
        }
        m = HEADING.test(t) ? null : ITEM.exec(t);
        if (!m) {
          if (opens(t)) break;
          items.at(-1).more.push(t.trim());
          continue;
        }
        const indent = m[1].length;
        if (!m[3]) {
          // An empty item closes the innermost list open at its indent; the last one closes the whole list.
          while (stack.length > 1 && stack.at(-1).indent > indent) stack.pop();
          stack.pop();
          if (!stack.length) {
            k++;
            break;
          }
          continue;
        }
        while (stack.length && stack.at(-1).indent > indent) stack.pop();
        let top = stack.at(-1);
        if (!top || (top.indent < indent && stack.length < MOST_LISTS) || top.kind !== m[2]) {
          const list = { type: 'list', ordered: m[2] === '+', items: [] };
          if (top && (top.indent >= indent || stack.length >= MOST_LISTS)) stack.pop();
          const parent = stack.at(-1)?.list.items;
          if (!parent) lists.push(list);
          else {
            if (Array.isArray(parent.at(-1))) parent[parent.length - 1] = { content: parent.at(-1), children: [] };
            parent.at(-1).children.push(list);
          }
          stack.push((top = { indent, kind: m[2], list }));
        }
        const item = [];
        top.list.items.push(item);
        items.push({ item, kind: m[2], words: m[3], more: [] });
      }
      // Each item read once its lines are all in; a term strong, the lines under it its definition.
      for (const { item, kind, words, more } of items) {
        if (kind !== ':') for (const n of flat(unfile(inline([words, ...more].join(' '))))) item.push(n);
        else {
          const said = flat(unfile(inline(more.join(' '))));
          item.push({ type: 'strong', children: flat(unfile(inline(words))) });
          if (said.length) for (const n of merge([text(': '), ...said])) item.push(n);
        }
      }
      for (const list of lists) own(list);
    } else {
      const words = [l];
      for (k++; k < all.length && pay(k) && !BLANK.test(all[k]) && !opens(all[k]); k++) words.push(all[k]);
      paragraph(words.join(' '));
    }
  }

  const notices = [...kept].map(([kind, { line: at, path, count }]) => ({ code: 'markup_kept_as_text', importer: 'txt2tags', path, line: at, kind, count, fix: `a ${kind} area is markup for one target only; its text is kept as written` }));
  if (cut) {
    cut.path = `/blocks/${Math.max(0, blocks.indexOf(cutAt))}`;
    notices.push(cut);
  }
  return { doc: importMeta({ ...meta, blocks }), notices };
}
