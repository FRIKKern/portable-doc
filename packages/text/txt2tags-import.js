// SPDX-License-Identifier: Apache-2.0
// fromTxt2tags: txt2tags source (.t2t) as a doc. Read line by line:
//   the first three lines                  the header: title, meta.author and meta.date; none when line 1 is empty
//   %!settings and % comment lines         left out
//   = Title = to ===== Title =====         headings; + Title + numbered ones; [label] after the close its id
//   ** // __ -- ``                         strong, em, underline, strikethrough and code marks
//   [label url]  http:// https://          links through safeUrl, never fetched; out of the folder: words
//   [image.png]                            an image through safeImageUrl, never read
//   - + :                                  bullet, numbered and definition lists, nested by indent, closed by an empty item
//   | cells |   || head cells |            a table; a || first row its head
//   ``` lines around an area, ``` text     code
//   """ lines around an area, """ text     raw words, kept as plain text with a notice
//   lines led by a tab                     a quote
//   20 or more - or =                      a divider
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
const RULE = /^[ \t]*(?:-{20,}|={20,})[ \t]*$/;
const ITEM = /^( *)([-+:])(?:[ \t]+(.*))?$/;
const ROW = /^[ \t]*\|/;
const QUOTE = /^\t/;
const AREA = /^(```|""")[ \t]*$/;
const ONE = /^(```|""")[ \t](.*)$/;
const LABEL = /\[([\w-]+)\][ \t]*$/;
const WEB = /https?:\/\/[^\s<>"'[\]{}|]+/y;
const IMAGE = /\.(?:png|jpe?g|gif|webp|svg|avif|bmp)$/i;
const WORD = /[\p{L}\p{N}]/u;
const MARKS = { '**': 'strong', '//': 'em', __: 'underline', '--': 'strikethrough', '``': 'code' };
// A path that leaves the file's folder: a .. step, or led by / or \.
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
// Where only words can stand: an image's words.
const unblock = (nodes) => merge(nodes.map((n) => (n.type === 'file' ? text(n.block.src) : n)));
function flat(nodes) {
  const out = merge(nodes);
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
// A link's address: a scheme or #anchor through safeUrl, a path beside the file as ./path; out of the folder null.
function address(target) {
  if (/^[a-z][a-z0-9+.-]*:|^#/i.test(target)) return safeUrl(target);
  return OUTSIDE.test(target) ? null : safeUrl(`./${target.replace(/^\.\//, '')}`);
}
const image = (src) => {
  const s = OUTSIDE.test(src) ? null : safeImageUrl(src);
  return s === null ? null : { type: 'file', block: { type: 'image', src: s } };
};
/** A heading line's level, words and label, or null: = or + runs of the same length on both ends. */
function heading(l) {
  const c = l[0];
  if (c !== '=' && c !== '+') return null;
  let n = 0;
  while (l[n] === c) n++;
  if (n > 5) return null;
  const label = LABEL.exec(l);
  const body = (label ? l.slice(0, label.index) : l).trimEnd();
  let e = 0;
  while (body[body.length - 1 - e] === c) e++;
  const words = body.slice(n, body.length - e);
  if (e !== n || !/^\s/.test(words) || !/\s$/.test(words) || words.trim() === '') return null;
  return { level: n, words, id: label?.[1] };
}

/** txt2tags source as { doc, notices }. `limits`: the import's limits or its work meter. Never throws. */
export function fromTxt2tags(source, limits) {
  const meter = meterFor(limits);
  const all = (typeof source === 'string' ? source : '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split('\n');
  if (all.at(-1) === '') all.pop();
  const blocks = [];
  const own = (b) => blocks.push(b);
  const kept = new Map();
  let line = 1;
  const note = (kind) => {
    const seen = kept.get(kind);
    if (seen) seen.count++;
    else kept.set(kind, { line, path: `/blocks/${blocks.length}`, count: 1 });
  };

  // Inline nodes of `s`; `linked` inside a link's words, where links and images are their words.
  function inline(s, linked = false, depth = 0) {
    if (!meter.spend(s.length + 1) || depth >= MAX_VALUE_DEPTH) return [text(s)];
    const found = new Map();
    // The first place from `from` on where `m` closes after a non-space; `from` only grows.
    const closer = (m, from) => {
      let at = found.get(m);
      if (at === undefined || (at !== -1 && at < from)) {
        at = s.indexOf(m, from);
        if (m !== ']') while (at !== -1 && /\s/.test(s[at - 1])) at = s.indexOf(m, at + 1);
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
      if (MARKS[two] && s[i + 2] !== undefined && !/\s/.test(s[i + 2]) && s[i + 2] !== c) {
        const end = closer(two, i + 3);
        if (end === -1) continue;
        const inner = s.slice(i + 2, end);
        const type = MARKS[two];
        i = put(i, end + 2, [type === 'code' ? { type, value: inner } : { type, children: unblock(flat(inline(inner, linked, depth + 1))) }]);
      } else if (c === '[') {
        const end = closer(']', i + 1);
        if (end === -1) continue;
        const inner = s.slice(i + 1, end).trim();
        const cut = inner.search(/\s\S+$/);
        if (cut === -1) {
          // [image.png]: an image; anything else stays as written.
          const img = !linked && IMAGE.test(inner) ? image(inner) : null;
          if (img) i = put(i, end + 1, [img]);
          continue;
        }
        const target = inner.slice(cut).trim();
        const words = inner.slice(0, cut);
        const kids = flat(unblock(inline(words, true, depth + 1)));
        const href = linked ? null : address(target);
        i = put(i, end + 1, href === null ? kids : [{ type: 'link', href, children: kids.length ? kids : [text(target)] }]);
      } else if (c === 'h' && !linked && !WORD.test(s[i - 1] ?? '')) {
        WEB.lastIndex = i;
        const m = WEB.exec(s);
        const url = m ? urlEnd(m[0]) : '';
        if (url.length <= url.indexOf('://') + 3) continue;
        const img = IMAGE.test(url) ? image(url) : null;
        const href = img ? null : safeUrl(url);
        if (img) i = put(i, i + url.length, [img]);
        else if (href !== null) i = put(i, i + url.length, [{ type: 'link', href, children: [text(url)] }]);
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

  // Lines 0 to j charged to the meter, each twice its length; false once the meter is over.
  let charged = 0;
  const pay = (j) => {
    for (; charged <= j && charged < all.length; charged++) meter.spend(2 * (all[charged].length + 2));
    return !meter.over;
  };
  const opens = (l) => COMMENT.test(l) || RULE.test(l) || heading(l) || ITEM.test(l) || ROW.test(l) || QUOTE.test(l) || AREA.test(l) || ONE.test(l);

  // The header: the first three lines, unless the first is empty.
  let title;
  const meta = {};
  let k = 0;
  if (all.length && !BLANK.test(all[0]) && pay(Math.min(2, all.length - 1))) {
    const [t, author, date] = all.slice(0, 3).map((h) => (h ?? '').trim());
    title = t;
    if (author) meta.author = author;
    if (date) meta.date = date;
    k = 3;
  }

  let cut = null;
  let cutAt = null;
  let noClose = false;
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
    let h;
    if (BLANK.test(l) || COMMENT.test(l)) k++;
    else if ((m = AREA.exec(l)) && !(noClose && m[1] === '"""')) {
      // Closed by the next line of the same mark; a ``` area with none runs to the end.
      let c = k + 1;
      while (c < all.length && pay(c) && all[c].trimEnd() !== m[1]) c++;
      if (meter.over) continue;
      if (c >= all.length && m[1] === '"""') {
        noClose = true;
        continue;
      }
      const body = all.slice(k + 1, c).join('\n');
      if (m[1] === '```') own({ type: 'code', value: body });
      else {
        note('raw area');
        if (body.trim()) own({ type: 'paragraph', content: [text(body)] });
      }
      k = c + 1;
    } else if ((m = ONE.exec(l))) {
      if (m[1] === '```') own({ type: 'code', value: m[2] });
      else {
        note('raw area');
        if (m[2].trim()) own({ type: 'paragraph', content: [text(m[2])] });
      }
      k++;
    } else if (RULE.test(l)) {
      own({ type: 'divider' });
      k++;
    } else if ((h = heading(l))) {
      const content = flat(unblock(inline(h.words)));
      if (content.length) own({ type: 'heading', level: h.level, content, ...(h.id ? { id: h.id } : {}) });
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
        const x = all[k];
        if (BLANK.test(x)) {
          if (!ITEM.test(all[k + 1] ?? '')) break;
          continue;
        }
        if (!(m = ITEM.exec(x))) {
          // A line with no marker goes on with the item before it: a definition's words, or more of an item.
          if (opens(x) || !items.length) break;
          items.at(-1).words.push(x.trim());
          continue;
        }
        let indent = m[1].length;
        const kind = m[2];
        if (m[3] === undefined || m[3].trim() === '') {
          // An empty item closes the list it stands in.
          while (stack.length && stack.at(-1).indent >= indent) stack.pop();
          if (!stack.length) {
            k++;
            break;
          }
          continue;
        }
        while (stack.length && stack.at(-1).indent > indent) stack.pop();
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
        items.push({ item, kind, words: [m[3]] });
      }
      for (const { item, kind, words } of items) {
        // A definition: its term strong, then the words on the lines under it.
        const nodes =
          kind === ':'
            ? (() => {
                const head = flat(unblock(inline(words[0])));
                const said = flat(unblock(inline(words.slice(1).join(' '))));
                return merge([...(head.length ? [{ type: 'strong', children: head }] : []), ...(head.length && said.length ? [text(': ')] : []), ...said]);
              })()
            : flat(unblock(inline(words.join(' '))));
        for (const n of nodes) item.push(n);
      }
      for (const list of lists) own(list);
    } else if (ROW.test(l)) {
      const rows = [];
      const first = k;
      for (; k < all.length && pay(k) && ROW.test(all[k]); k++) {
        const row = all[k].trim();
        const head = row.startsWith('||');
        let body = row.slice(head ? 2 : 1);
        while (body.endsWith('|')) body = body.slice(0, -1);
        const parts = ` ${body} `.split(/ \|(?=[ \t])/).map((p) => p.trim());
        if (!meter.spend(parts.length * CELL_WORK)) break;
        rows.push({ head, cells: parts.map((p) => flat(unblock(inline(p)))) });
      }
      let width = 0;
      for (const r of rows) width = Math.max(width, r.cells.length);
      const fill = (r) => r.cells.concat(Array.from({ length: width - r.cells.length }, () => []));
      const head = rows.length > 1 && rows[0].head ? rows.shift() : null;
      if (!meter.spend(width * (rows.length + 1) * CELL_WORK)) k = first;
      else if (rows.length || head) own({ type: 'table', ...(head ? { head: fill(head) } : {}), rows: rows.map(fill) });
    } else {
      const words = [l];
      for (k++; k < all.length && pay(k) && !BLANK.test(all[k]) && !opens(all[k]); k++) words.push(all[k]);
      paragraph(words.join(' '));
    }
  }

  const notices = [...kept].map(([kind, { line: at, path, count }]) => ({
    code: 'markup_kept_as_text',
    importer: 'txt2tags',
    path,
    line: at,
    kind,
    count,
    fix: 'a txt2tags """ raw area is passed to the target as written; its words are kept as plain text',
  }));
  if (cut) {
    cut.path = `/blocks/${Math.max(0, blocks.indexOf(cutAt))}`;
    notices.push(cut);
  }
  const doc = importMeta({ ...(title ? { title } : {}), ...(Object.keys(meta).length ? { meta } : {}), blocks });
  return { doc, notices };
}
