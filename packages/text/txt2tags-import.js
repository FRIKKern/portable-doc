// SPDX-License-Identifier: Apache-2.0
// fromTxt2tags: a txt2tags source (.t2t) as a doc. Read line by line:
//   the first three lines                  the header: title, author and date, unless the first line is empty
//   %!settings and % comments              left out
//   = to =====, + to +++++ [label]         headings (numbered ones too), the label their anchor
//   ** // __ -- ``                         strong, em, underline, strikethrough and code marks
//   [words url] and bare addresses         links through safeUrl; never fetched
//   [image.png]                            an image through safeImageUrl, never read; out of the folder: words
//   - + : items nested by indent           bullet, numbered and definition lists; an empty item closes one
//   | and || rows                          a table, a || first row its head
//   ``` areas and ``` lines                code; """ areas and lines kept as words with a notice
//   a tab first, 20 or more - = or _       a quote; a divider
// Every line is charged to the import's work meter (import-work.js) before it is read, every inline run and
// table cell as it is read; where the work passes the budget the rest is one plain paragraph with the
// budget's notice. Each closer is searched for once from where the last search for it stopped.

import { MAX_VALUE_DEPTH } from '@portable-doc/validate';
import { CELL_WORK, budgetNotice, meterFor } from './import-work.js';
import { importMeta } from './import-meta.js';
import { safeImageUrl, safeUrl } from './util.js';

const text = (value) => ({ type: 'text', value });
const BLANK = /^[ \t]*$/;
const COMMENT = /^%/;
const OPEN = /^[ \t]*(={1,5}|\+{1,5})(?![=+])/;
const LABEL = /\[([\w-]+)\]$/;
const ITEM = /^( *)([-+:])(?:[ \t]+(?=\S)|[ \t]*$)/;
const ROW = /^ *\|\|?(?:[ \t]|$)/;
const RULE = /^[ \t]*(?:-{20,}|={20,}|_{20,})[ \t]*$/;
const QUOTE = /^\t/;
const AREA = /^(```|""")[ \t]*$/;
const LINE = /^(```|""")[ \t]+/;
const WEB = /(?:https?:\/\/|www\.)[^\s<>"'[\]{}|]+/y;
const IMAGE = /\.(?:png|jpe?g|gif|bmp|webp|svg|avif)$/i;
const WORD = /[\p{L}\p{N}]/u;
const MARKS = { '**': 'strong', '//': 'em', __: 'underline', '--': 'strikethrough', '``': 'code' };
// A path that leaves the source's folder: a .. step, or led by / or \.
const OUTSIDE = /^[/\\]|(?:^|[/\\])\.\.(?:[/\\]|$)/;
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
const unblock = (nodes) => merge(nodes.map((n) => (n.type === 'file' ? text(n.block.alt ?? n.block.src) : n)));
function flat(nodes) {
  const out = unblock(nodes);
  if (out[0]?.type === 'text') out[0] = text(out[0].value.trimStart());
  if (out.at(-1)?.type === 'text') out[out.length - 1] = text(out.at(-1).value.trimEnd());
  return out.filter((n) => n.type !== 'text' || n.value !== '');
}
function urlEnd(url) {
  let end = url.length;
  while (end > 0 && '.,;:!?)'.includes(url[end - 1])) end--;
  return url.slice(0, end);
}
// A heading line's [marker, words, label], or null: = words = or + words +, the same marks each side.
function heading(l) {
  const m = OPEN.exec(l);
  if (!m) return null;
  let rest = l.slice(m[0].length).trimEnd();
  const label = LABEL.exec(rest);
  if (label) rest = rest.slice(0, label.index);
  const at = rest.length - m[1].length;
  if (at < 0 || !rest.endsWith(m[1]) || rest[at - 1] === m[1][0]) return null;
  return [m[1], rest.slice(0, at).trim(), label?.[1]];
}
const href = (url) => (/^www\./i.test(url) ? safeUrl(`http://${url}`) : OUTSIDE.test(url) ? null : safeUrl(url));

/** A txt2tags source as { doc, notices }. `limits`: the import's limits or its work meter. Never throws. */
export function fromTxt2tags(source, limits) {
  const meter = meterFor(limits);
  const all = (typeof source === 'string' ? source : '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split('\n');
  if (all.at(-1) === '') all.pop();
  const blocks = [];
  const notices = [];
  const own = (b) => blocks.push(b);
  const meta = {};
  let title;

  // Inline nodes of `s`; `linked` inside a link's words, where links and images are their words.
  function inline(s, linked = false, depth = 0) {
    if (!meter.spend(s.length + 1) || depth >= MAX_VALUE_DEPTH) return [text(s)];
    const found = new Map();
    const closer = (m, from) => {
      let at = found.get(m);
      if (at === undefined || (at !== -1 && at < from)) found.set(m, (at = s.indexOf(m, from)));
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
      if ((s[i] === 'h' || s[i] === 'w') && !linked && !WORD.test(s[i - 1] ?? '')) {
        WEB.lastIndex = i;
        const m = WEB.exec(s);
        const url = m ? urlEnd(m[0]) : '';
        const to = url.length > 6 ? href(url) : null;
        if (to !== null) i = put(i, i + url.length, [{ type: 'link', href: to, children: [text(url)] }]);
        else if (url) i += url.length - 1;
      } else if (MARKS[two] && /\S/.test(s[i + 2] ?? '')) {
        const end = closer(two, i + 3);
        if (end === -1) continue;
        const inner = s.slice(i + 2, end);
        const type = MARKS[two];
        i = put(i, end + 2, [type === 'code' ? { type, value: inner } : { type, children: unblock(flat(inline(inner, linked, depth + 1))) }]);
      } else if (s[i] === '[') {
        const end = closer(']', i + 1);
        const next = closer('[', i + 1);
        if (end === -1 || (next !== -1 && next < end)) continue;
        const inner = s.slice(i + 1, end).trim();
        const cut = inner.lastIndexOf(' ');
        if (cut < 0 && IMAGE.test(inner) && !linked) {
          const src = OUTSIDE.test(inner) ? null : safeImageUrl(inner);
          i = put(i, end + 1, [src === null ? text(inner) : { type: 'file', block: { type: 'image', src } }]);
        } else if (cut > 0) {
          const words = flat(inline(inner.slice(0, cut), true, depth + 1));
          const to = linked ? null : href(inner.slice(cut + 1));
          i = put(i, end + 1, to === null ? words : [{ type: 'link', href: to, children: words }]);
        }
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
        own(n.block);
      }
    }
    flush();
  }

  let charged = 0;
  const pay = (j) => {
    for (; charged <= j && charged < all.length; charged++) meter.spend(2 * (all[charged].length + 2));
    return !meter.over;
  };
  const opens = (l) => COMMENT.test(l) || heading(l) !== null || RULE.test(l) || ITEM.test(l) || ROW.test(l) || QUOTE.test(l) || AREA.test(l) || LINE.test(l);
  let raw = 0;
  const keepRaw = (words, line) => {
    if (!raw++) notices.push({ code: 'txt2tags_raw_kept', importer: 'txt2tags', path: `/blocks/${blocks.length}`, line, count: 0, fix: '""" raw areas pass markup to one output only; their words are kept as plain text' });
    if (words.trim()) own({ type: 'paragraph', content: [text(words.trim())] });
  };

  let k = 0;
  if (all.length && !BLANK.test(all[0]) && pay(2)) {
    const [t, author, date] = all.slice(0, 3).map((l) => (l ?? '').trim());
    title = t;
    if (author) meta.author = author;
    if (date) meta.date = date;
    k = 3;
  }
  let cut = null;
  while (k < all.length) {
    if (!pay(k)) {
      const words = all.slice(k).join(' ').replace(/\s+/g, ' ').trim();
      if (words) own({ type: 'paragraph', content: [text(words)] });
      cut = budgetNotice(meter, `/blocks/${Math.max(0, blocks.length - 1)}`, k + 1, all.length - k);
      break;
    }
    const l = all[k];
    let m;
    if (BLANK.test(l) || COMMENT.test(l)) k++;
    else if ((m = AREA.exec(l))) {
      let c = k + 1;
      while (c < all.length && pay(c) && all[c].trimEnd() !== m[1]) c++;
      if (meter.over) continue;
      const body = all.slice(k + 1, c).join('\n');
      if (m[1] === '```') own({ type: 'code', value: body });
      else keepRaw(body.replace(/\s+/g, ' '), k + 1);
      k = c + 1;
    } else if ((m = LINE.exec(l))) {
      if (m[1] === '```') own({ type: 'code', value: l.slice(m[0].length) });
      else keepRaw(l.slice(m[0].length), k + 1);
      k++;
    } else if ((m = heading(l))) {
      const content = flat(unblock(inline(m[1])));
      if (content.length) own({ type: 'heading', level: m[0].length, content, ...(m[2] ? { id: m[2] } : {}) });
      k++;
    } else if (RULE.test(l)) {
      own({ type: 'divider' });
      k++;
    } else if (QUOTE.test(l)) {
      const words = [];
      for (; k < all.length && pay(k) && QUOTE.test(all[k]); k++) words.push(all[k].trim());
      const content = flat(unblock(inline(words.join(' '))));
      if (content.length) own({ type: 'blockquote', content });
    } else if (ITEM.test(l)) {
      const lists = [];
      const stack = [];
      const items = [];
      for (; k < all.length && pay(k); k++) {
        const line = all[k];
        if (BLANK.test(line)) {
          if (k + 1 < all.length && ITEM.test(all[k + 1])) continue;
          break;
        }
        m = ITEM.exec(line);
        if (!m) {
          if (opens(line) || !items.length) break;
          const last = items.at(-1);
          last[last.term ? 'said' : 'words'].push(line.trim());
          continue;
        }
        let indent = m[1].length;
        const kind = m[2];
        while (stack.length && stack.at(-1).indent > indent) stack.pop();
        if (line.trim() === kind) {
          // An empty item closes the list at its indent; with none left open the lists end.
          if (stack.at(-1)?.indent === indent) stack.pop();
          if (!stack.length) {
            k++;
            break;
          }
          continue;
        }
        if (stack.length >= MOST_LISTS && stack.at(-1).indent < indent) indent = stack.at(-1).indent;
        let last = stack.at(-1);
        if (!last || last.indent < indent || last.kind !== kind) {
          const list = { type: 'list', ordered: kind === '+', items: [] };
          if (last && last.indent === indent) stack.pop();
          const parent = stack.at(-1)?.list.items;
          if (!parent) lists.push(list);
          else {
            if (Array.isArray(parent.at(-1))) parent[parent.length - 1] = { content: parent.at(-1), children: [] };
            parent.at(-1).children.push(list);
          }
          stack.push((last = { indent, kind, list }));
        }
        const item = [];
        last.list.items.push(item);
        items.push({ item, term: kind === ':', words: [line.slice(m[0].length)], said: [] });
      }
      for (const { item, term, words, said } of items) {
        const head = flat(inline(words.join(' ')));
        const rest = term ? flat(inline(said.join(' '))) : [];
        const nodes = term ? [...(head.length ? [{ type: 'strong', children: head }] : []), ...(head.length && rest.length ? [text(': ')] : []), ...rest] : head;
        for (const n of unblock(nodes)) item.push(n);
      }
      for (const list of lists) own(list);
    } else if (ROW.test(l)) {
      const rows = [];
      const first = k;
      for (; k < all.length && pay(k) && ROW.test(all[k]); k++) {
        const line = all[k].trim();
        const parts = line.replace(/^\|\|?/, '').replace(/[ \t]\|+[ \t]*$/, '').split(/[ \t]\|(?=[ \t]|$)/);
        if (!meter.spend(parts.length * CELL_WORK)) break;
        rows.push({ head: line.startsWith('||'), cells: parts.map((p) => flat(unblock(inline(p)))) });
      }
      let width = 0;
      for (const r of rows) width = Math.max(width, r.cells.length);
      const fill = (r) => r.cells.concat(Array.from({ length: width - r.cells.length }, () => []));
      const head = rows[0]?.head ? rows.shift() : null;
      if (!meter.spend(width * (rows.length + 1) * CELL_WORK)) k = first;
      else if (rows.length || head) own({ type: 'table', ...(head ? { head: fill(head) } : {}), rows: rows.map(fill) });
    } else {
      const words = [l];
      for (k++; k < all.length && pay(k) && !BLANK.test(all[k]) && !opens(all[k]); k++) words.push(all[k]);
      paragraph(words.join(' '));
    }
  }

  const raws = notices.find((n) => n.code === 'txt2tags_raw_kept');
  if (raws) raws.count = raw;
  if (cut) notices.push(cut);
  const doc = importMeta({ ...(title ? { title } : {}), ...(Object.keys(meta).length ? { meta } : {}), blocks });
  return { doc, notices };
}
