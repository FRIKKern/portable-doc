// SPDX-License-Identifier: Apache-2.0
// fromTxt2tags: txt2tags source (a .t2t file) as a doc. Read block by block:
//   the first three lines                    the header: title, author and date (none when line 1 is empty)
//   %!settings, % comments, %%% areas        left out
//   = Title =  + Title +  =Title=[anchor]    headings, levels 1 to 5; [anchor] is the heading's id
//   **b** //i// __u__ --s-- ``mono``         strong, em, underline, strikethrough, code
//   [label url] and bare http(s) addresses   links through safeUrl; out of the folder: the label's words
//   [image.png]                              an image through safeImageUrl, never read
//   - + : items, nested by indent            bullet, numbered and definition lists; an empty item closes one
//   | cells |, a first || row the head       a table
//   ``` lines, ``` words                     a code area (to the end when unclosed), one-line code
//   """ lines, ''' lines                     raw and tagged areas: their lines kept as text, one notice per kind
//   lines indented by a tab                  a quote
//   20 or more - = or _                      a divider
// Every line is charged to the import's work meter (import-work.js) before it is read, every inline run as
// it is read; where the work passes the budget the rest is one plain paragraph with the budget's notice.
// Each closer is searched for once from where the last search for it stopped.

import { MAX_VALUE_DEPTH } from '@portable-doc/validate';
import { slug } from './heading-anchors.js';
import { importMeta } from './import-meta.js';
import { budgetNotice, CELL_WORK, meterFor } from './import-work.js';
import { safeImageUrl, safeUrl } from './util.js';

const text = (value) => ({ type: 'text', value });
const BLANK = /^[ \t]*$/;
const COMMENT = /^%/;
const ITEM = /^( *)([-+:])(?:[ \t]+|$)/;
const ROW = /^[ \t]*\|\|?(?:[ \t]|$)/;
const QUOTE = /^\t/;
const RULE = /^[ \t]*(?:-{20,}|={20,}|_{20,})[ \t]*$/;
const AREA = /^(```|"""|''')[ \t]*$/;
const LINE_AREA = /^(```|"""|''')[ \t]+(.*)$/;
const WEB = /https?:\/\/[^\s<>"'[\]{}|]+/y;
const IMAGE = /^[^\s[\]]+\.(?:png|jpe?g|gif|svg|webp|bmp|avif)$/i;
const LABEL = /\[([\w-]+)\]$/;
const MARKS = { '**': 'strong', '//': 'em', __: 'underline', '--': 'strikethrough', '``': 'code' };
const OUTSIDE = /^[/\\]|(?:^|[/\\])\.\.(?:[/\\]|$)/;
const MOST_LISTS = 8;
const KINDS = { raw: 'a raw area (""")', tagged: "a tagged area (''')" };

function merge(nodes) {
  const out = [];
  for (const n of nodes) {
    if (n.type === 'text' && out.at(-1)?.type === 'text') out.at(-1).value += n.value;
    else if (n.type !== 'text' || n.value !== '') out.push(n);
  }
  return out;
}
const unblock = (nodes) => merge(nodes.map((n) => (n.type === 'file' ? text(n.block.alt ?? n.block.src) : n)));
function flat(nodes) {
  const out = unblock(nodes);
  if (out[0]?.type === 'text') out[0] = text(out[0].value.trimStart());
  if (out.at(-1)?.type === 'text') out[out.length - 1] = text(out.at(-1).value.trimEnd());
  return out.filter((n) => n.type !== 'text' || n.value !== '');
}
const plain = (nodes) => nodes.map((n) => (n.type === 'text' || n.type === 'code' ? n.value : plain(n.children ?? []))).join('');
function urlEnd(url) {
  let end = url.length;
  while (end > 0 && '.,;:!?'.includes(url[end - 1])) end--;
  if (url[end - 1] === ')' && !url.slice(0, end).includes('(')) end--;
  return url.slice(0, end);
}
const web = (s, i) => {
  WEB.lastIndex = i;
  return WEB.exec(s);
};
const address = (t) => (OUTSIDE.test(t) ? null : safeUrl(t));
function image(target) {
  const src = OUTSIDE.test(target) ? null : safeImageUrl(target);
  return src === null || src.startsWith('#') ? null : { type: 'image', src };
}
// A heading line as { level, words, id }, or null: as many = (or +) closing it as open it, at most five.
function heading(l) {
  const t = l.trim();
  const c = t[0];
  if (c !== '=' && c !== '+') return null;
  let n = 0;
  while (t[n] === c) n++;
  if (n > 5) return null;
  const label = LABEL.exec(t);
  const body = label ? t.slice(0, label.index) : t;
  const close = c.repeat(n);
  if (body.length < 2 * n + 1 || !body.endsWith(close) || body[body.length - n - 1] === c) return null;
  const words = body.slice(n, body.length - n);
  return words.trim() ? { level: n, words, id: label ? slug(label[1]) || null : null } : null;
}

/** txt2tags source as { doc, notices }. `limits`: the import's limits or its work meter. Never throws. */
export function fromTxt2tags(source, limits) {
  const meter = meterFor(limits);
  const all = (typeof source === 'string' ? source : '').replace(/^﻿/, '').replace(/\r\n?/g, '\n').split('\n');
  if (all.at(-1) === '') all.pop();
  const blocks = [];
  const own = (b) => blocks.push(b);
  const kept = new Map();
  const keep = (kind, line) => {
    const k = kept.get(kind);
    if (k) k.count++;
    else kept.set(kind, { line, at: blocks.length, count: 1 });
  };

  // Inline nodes of `s`; `linked` inside a link's label, where links and images are their words.
  function inline(s, linked = false, depth = 0) {
    if (!meter.spend(s.length + 1) || depth >= MAX_VALUE_DEPTH) return [text(s)];
    const found = new Map();
    // The first place from `from` on where `m` closes; a mark never closes after a space.
    const closer = (m, from) => {
      let at = found.get(m);
      if (at === undefined || (at !== -1 && at < from)) {
        at = s.indexOf(m, from);
        while (at !== -1 && MARKS[m] && /\s/.test(s[at - 1])) at = s.indexOf(m, at + 1);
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
      const c = s[i];
      const two = s.slice(i, i + 2);
      let m;
      if (MARKS[two] && !/\s/.test(s[i + 2] ?? ' ')) {
        const end = closer(two, i + 3);
        if (end === -1) continue;
        const inner = s.slice(i + 2, end);
        const type = MARKS[two];
        i = put(i, end + 2, [type === 'code' ? { type, value: inner } : { type, children: flat(inline(inner, linked, depth + 1)) }]);
      } else if (c === '[') {
        const end = closer(']', i + 1);
        if (end === -1) continue;
        const inside = s.slice(i + 1, end).trim();
        const cut = inside.search(/\s\S*$/);
        if (cut === -1) {
          const img = IMAGE.test(inside) && !linked ? image(inside) : null;
          if (img) i = put(i, end + 1, [{ type: 'file', block: img }]);
          continue;
        }
        const target = inside.slice(cut).trim();
        const kids = flat(inline(inside.slice(0, cut), true, depth + 1));
        const href = linked ? null : address(target);
        i = put(i, end + 1, href === null ? kids : [{ type: 'link', href, children: kids.length ? kids : [text(target)] }]);
      } else if (c === 'h' && !linked && !/\w/.test(s[i - 1] ?? '') && (m = web(s, i))) {
        const url = urlEnd(m[0]);
        const href = url.length > url.indexOf('://') + 3 ? safeUrl(url) : null;
        if (href !== null) i = put(i, i + url.length, [{ type: 'link', href, children: [text(url)] }]);
      }
    }
    out.push(text(s.slice(from)));
    return merge(out);
  }

  // A paragraph of `words`, each image a block of its own where it stands.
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
  const opens = (l) => COMMENT.test(l) || heading(l) || ITEM.test(l) || ROW.test(l) || QUOTE.test(l) || RULE.test(l) || AREA.test(l) || LINE_AREA.test(l);
  const run = (k, more) => {
    const lines = [];
    for (; k < all.length && pay(k) && more(all[k]); k++) lines.push(all[k]);
    return { lines, k };
  };

  // The header: three lines unless the first is empty, each charged as read.
  const meta = {};
  let title;
  let k = 0;
  if (all.length && !BLANK.test(all[0]) && pay(Math.min(2, all.length - 1))) {
    const [t, author, date] = all.slice(0, 3).map((x) => (x ?? '').trim());
    title = t || undefined;
    if (author) meta.author = author;
    if (date && !date.includes('%%')) meta.date = date;
    k = Math.min(3, all.length);
  }

  let cut = null;
  let cutAt = null;
  while (k < all.length) {
    if (!pay(k)) {
      const words = all.slice(k).join(' ').replace(/\s+/g, ' ').trim();
      if (words) own({ type: 'paragraph', content: [text(words)] });
      cutAt = blocks.at(-1);
      cut = budgetNotice(meter, '', k + 1, all.length - k);
      break;
    }
    const l = all[k];
    let m;
    let h;
    if (BLANK.test(l)) k++;
    else if (l.trimEnd() === '%%%') {
      const r = run(k + 1, (x) => x.trimEnd() !== '%%%');
      if (!meter.over) k = r.k + 1;
    }
    else if (COMMENT.test(l)) k++;
    else if ((m = AREA.exec(l))) {
      // ``` code runs to its closing line, or to the end; """ and ''' lines are kept as written.
      const r = run(k + 1, (x) => x.trimEnd() !== m[1]);
      if (meter.over) continue;
      if (m[1] === '```') own({ type: 'code', value: r.lines.join('\n') });
      else if (r.lines.some((x) => !BLANK.test(x))) {
        keep(m[1] === '"""' ? 'raw' : 'tagged', k + 1);
        own({ type: 'paragraph', content: [text(r.lines.join('\n'))] });
      }
      k = r.k + 1;
    } else if ((m = LINE_AREA.exec(l))) {
      if (m[1] === '```') own({ type: 'code', value: m[2] });
      else {
        keep(m[1] === '"""' ? 'raw' : 'tagged', k + 1);
        own({ type: 'paragraph', content: [text(m[2])] });
      }
      k++;
    } else if (RULE.test(l)) {
      own({ type: 'divider' });
      k++;
    } else if ((h = heading(l))) {
      const content = flat(inline(h.words));
      if (content.length) own({ type: 'heading', level: h.level, content, ...(h.id ? { id: h.id } : {}) });
      k++;
    } else if (ITEM.test(l)) {
      const lists = [];
      const stack = [];
      const items = [];
      for (; k < all.length && pay(k); k++) {
        const x = all[k];
        const it = ITEM.exec(x);
        if (!it) {
          if (BLANK.test(x)) {
            // One empty line inside a list keeps it open when an item follows; two close it.
            if (k + 1 < all.length && ITEM.test(all[k + 1]) && stack.length) continue;
            break;
          }
          if (opens(x) || !items.length) break;
          items.at(-1).words.push(x.trim());
          continue;
        }
        let indent = it[1].length;
        const rest = x.slice(it[0].length);
        if (!rest.trim()) {
          // An empty item closes the list it stands in.
          while (stack.length && stack.at(-1).indent >= indent) stack.pop();
          if (!stack.length) {
            k++;
            break;
          }
          continue;
        }
        const kind = it[2];
        while (stack.length && stack.at(-1).indent > indent) stack.pop();
        if (stack.length >= MOST_LISTS && stack.at(-1).indent < indent) indent = stack.at(-1).indent;
        let last = stack.at(-1);
        if (!last || last.indent < indent || last.kind !== kind) {
          const list = { type: 'list', ordered: kind === '+', items: [] };
          if (last && last.indent === indent) stack.pop();
          const parent = stack.at(-1)?.list.items;
          if (!parent) lists.push(list);
          else (parent.at(-1).children ??= []).push(list);
          stack.push((last = { indent, kind, list }));
        }
        const item = { content: [] };
        last.list.items.push(item);
        items.push({ item, kind, words: [rest] });
      }
      for (const { item, kind, words } of items) {
        if (kind !== ':') item.content = flat(inline(words.join(' ')));
        else {
          const def = flat(inline(words.slice(1).join(' ')));
          item.content = merge([{ type: 'strong', children: flat(inline(words[0])) }, ...(def.length ? [text(': '), ...def] : [])]);
        }
      }
      const shape = (list) => {
        list.items = list.items.map(({ content, children }) => {
          if (!children) return content;
          for (const c of children) shape(c);
          return { content, children };
        });
        return list;
      };
      for (const list of lists) own(shape(list));
    } else if (ROW.test(l)) {
      const rows = [];
      let head = null;
      const first = k;
      for (; k < all.length && pay(k) && ROW.test(all[k]); k++) {
        const x = all[k].trim();
        const parts = x.slice(x.startsWith('||') ? 2 : 1).replace(/\|+$/, '').split('|');
        if (!meter.spend(parts.length * CELL_WORK)) break;
        const cells = parts.map((p) => flat(inline(p)));
        if (x.startsWith('||') && first === k) head = cells;
        else rows.push(cells);
      }
      let width = head?.length ?? 0;
      for (const r of rows) width = Math.max(width, r.length);
      const fill = (r) => r.concat(Array.from({ length: width - r.length }, () => []));
      if (!meter.spend(width * (rows.length + 1) * CELL_WORK)) k = first;
      else own({ type: 'table', ...(head ? { head: fill(head) } : {}), rows: rows.map(fill) });
    } else if (QUOTE.test(l)) {
      const r = run(k, (x) => QUOTE.test(x));
      k = r.k;
      const content = flat(inline(r.lines.map((x) => x.trim()).join(' ')));
      if (content.length) own({ type: 'blockquote', content });
    } else {
      const r = run(k + 1, (x) => !BLANK.test(x) && !opens(x));
      k = r.k;
      paragraph([l, ...r.lines].join(' '));
    }
  }

  const notices = [...kept].map(([kind, { line, at, count }]) => ({
    code: 'markup_kept_as_text',
    importer: 'txt2tags',
    path: `/blocks/${at}`,
    line,
    kind,
    count,
    fix: `${KINDS[kind]} has no doc form; its lines are kept as text, unread`,
  }));
  if (cut) {
    cut.path = `/blocks/${Math.max(0, blocks.indexOf(cutAt))}`;
    notices.push(cut);
  }
  const doc = importMeta({ ...(title ? { title } : {}), ...(Object.keys(meta).length ? { meta } : {}), blocks });
  return { doc, notices };
}
