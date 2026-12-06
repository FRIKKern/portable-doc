// SPDX-License-Identifier: Apache-2.0
// fromTxt2tags: a txt2tags source (.t2t) as a doc. Read block by block:
//   the first three lines                  title, author and date, unless the first line is empty
//   %!keyword lines, % lines, %%% areas    dropped; each %! keyword one notice
//   = to =====, + to +++++, [label] after  headings, the + ones numbered in txt2tags; the label their id
//   **b** //i// __u__ --s-- ``mono``       strong, em, underline, strike, code; ""raw"" and ''tagged'' as written
//   [label url] and bare addresses         links through safeUrl; a path out of the file's folder is its words
//   [image.png]                            an image through safeImageUrl, never read
//   - + : items, nested by indent          bullet, numbered and definition lists; an empty item closes its list
//   | and || rows                          a table, a first || row its head
//   ``` areas, ``` text                    code, as written
//   """ areas, """ text, ''' areas         kept as plain text, one notice each kind
//   a tab at line start                    a quote
//   20 or more - = or _                    a divider
// Every line is charged to the import's work meter (import-work.js) before it is read, every inline run and
// table cell as it is read; where the work passes the budget the rest is one plain paragraph with the
// budget's notice. Each closer is searched for once from where the last search for it stopped.

import { MAX_VALUE_DEPTH } from '@portable-doc/validate';
import { importMeta } from './import-meta.js';
import { CELL_WORK, budgetNotice, meterFor } from './import-work.js';
import { safeImageUrl, safeUrl } from './util.js';

const text = (value) => ({ type: 'text', value });
const BLANK = /^[ \t]*$/;
const HEADING = /^[ \t]*(={1,5}|\+{1,5})(?![=+])(.+?)\1(?:\[([\w-]+)\])?[ \t]*$/;
const RULE = /^[ \t]*(?:-{20,}|={20,}|_{20,})[ \t]*$/;
const ITEM = /^( *)([-+:])(?:[ \t]+(.*))?$/;
const ROW = /^[ \t]*\|/;
const AREA = /^(```|"""|''')[ \t]*$/;
const LINE = /^(```|"""|''') (.*)$/;
const WEB = /(?:https?:\/\/|www\.)[^\s<>"'[\]{}|]+/iy;
const IMAGE = /^[^\s[\]]+\.(?:png|jpe?g|gif|svg|webp|bmp)$/i;
const WORD = /[\p{L}\p{N}]/u;
const MARKS = { '**': 'strong', '//': 'em', __: 'underline', '--': 'strike', '``': 'code', '""': 'raw', "''": 'raw' };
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
// Where only words can stand: an image is its address.
const unblock = (nodes) => merge(nodes.map((n) => (n.type === 'file' ? text(n.block.src) : n)));
function flat(nodes) {
  const out = unblock(nodes);
  if (out[0]?.type === 'text') out[0] = text(out[0].value.trimStart());
  if (out.at(-1)?.type === 'text') out[out.length - 1] = text(out.at(-1).value.trimEnd());
  return out.filter((n) => n.type !== 'text' || n.value !== '');
}

/** A txt2tags source as { doc, notices }. `limits`: the import's limits or its work meter. Never throws. */
export function fromTxt2tags(t2t, limits) {
  const meter = meterFor(limits);
  const all = (typeof t2t === 'string' ? t2t : '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split('\n');
  if (all.at(-1) === '') all.pop();
  const blocks = [];
  const meta = {};
  const kept = new Map();
  const own = (b) => blocks.push(b);
  let line = 1;
  const note = (kind) => {
    const seen = kept.get(kind);
    if (seen) seen.count++;
    else kept.set(kind, { line, path: `/blocks/${blocks.length}`, count: 1 });
  };

  // A link's address: a scheme or #anchor through safeUrl, www. as https, a path beside the file as ./path.
  function address(t) {
    if (/^[a-z][a-z0-9+.-]*:/i.test(t)) return safeUrl(t);
    if (/^www\./i.test(t)) return safeUrl(`https://${t}`);
    if (t.startsWith('#')) return t.length > 1 ? safeUrl(t) : null;
    if (OUTSIDE.test(t) || /[\x00-\x1f\x7f\\]/.test(t)) return null;
    return safeUrl(t.startsWith('./') ? t : `./${t}`);
  }
  const image = (t) => {
    const src = OUTSIDE.test(t) || (/^[a-z][a-z0-9+.-]*:/i.test(t) && !/^https?:/i.test(t)) ? null : safeImageUrl(t);
    return src === null ? null : { type: 'file', block: { type: 'image', src } };
  };

  // Inline nodes of `s`; `linked` inside a link's words, where links and images are their words.
  function inline(s, linked = false, depth = 0) {
    if (!meter.spend(s.length + 1) || depth >= MAX_VALUE_DEPTH) return [text(s)];
    const found = new Map();
    // The first place from `from` on where `m` closes: no space before it, and a // after no :. `from`
    // only grows, so each closer is searched for once.
    const closer = (m, from) => {
      let at = found.get(m);
      if (at === undefined || (at !== -1 && at < from)) {
        at = s.indexOf(m, from);
        if (m !== ']') while (at !== -1 && (/\s/.test(s[at - 1]) || (m === '//' && s[at - 1] === ':'))) at = s.indexOf(m, at + 1);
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
      if (MARKS[two] && !(two === '//' && s[i - 1] === ':')) {
        let run = 2;
        while (s[i + run] === c) run++;
        if (run > 2 || /\s/.test(s[i + 2] ?? ' ')) {
          i += run - 1;
          continue;
        }
        const end = closer(two, i + 2);
        if (end === -1) {
          i++;
          continue;
        }
        const inner = s.slice(i + 2, end);
        const mark = MARKS[two];
        const nodes = mark === 'code' ? [{ type: 'code', value: inner }] : mark === 'raw' ? [text(inner)] : [{ type: mark, children: unblock(flat(inline(inner, linked, depth + 1))) }];
        i = put(i, end + 2, nodes);
      } else if (c === '[' && !linked) {
        // Only the innermost [ before a ] opens: a link or image holds no [.
        const end = closer(']', i + 1);
        if (end === -1 || s.lastIndexOf('[', end) !== i) continue;
        const inner = s.slice(i + 1, end);
        if (IMAGE.test(inner)) {
          const img = image(inner);
          if (img) i = put(i, end + 1, [img]);
          continue;
        }
        const space = Math.max(inner.lastIndexOf(' '), inner.lastIndexOf('\t'));
        const label = inner.slice(0, space).trim();
        const target = inner.slice(space + 1);
        if (space < 0 || !label || !target) continue;
        const kids = flat(inline(label, true, depth + 1));
        const href = address(target);
        i = put(i, end + 1, href === null ? kids : [{ type: 'link', href, children: kids }]);
      } else if ((c === 'h' || c === 'w' || c === 'H' || c === 'W') && !linked && !WORD.test(s[i - 1] ?? '')) {
        WEB.lastIndex = i;
        const m = WEB.exec(s);
        let url = m ? m[0] : '';
        while (url && '.,;:!?)'.includes(url.at(-1))) url = url.slice(0, -1);
        if (!/^(?:https?:\/\/|www\.)[^/]/i.test(url)) continue;
        const href = address(url);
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
  const opens = (l) => l[0] === '%' || l[0] === '\t' || AREA.test(l) || LINE.test(l) || RULE.test(l) || HEADING.test(l) || ROW.test(l) || ITEM.test(l);

  // The header: the first three lines, unless the first is empty.
  let k = 0;
  if (all.length && !BLANK.test(all[0])) {
    pay(Math.min(2, all.length - 1));
    if (!meter.over) {
      ['title', 'author', 'date'].forEach((key, i) => {
        const v = (all[i] ?? '').trim();
        if (v && v[0] !== '%') meta[key] = v;
      });
      k = Math.min(3, all.length);
    }
  }

  let cut = null;
  let cutAt = null;
  const noClose = new Set();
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
    else if (/^%%%[ \t]*$/.test(l) && !noClose.has('%%%')) {
      // A comment area, to its closing %%%; with none, the line alone, and no later %%% opens one.
      let c = k + 1;
      while (c < all.length && pay(c) && !/^%%%[ \t]*$/.test(all[c])) c++;
      if (meter.over) continue;
      if (c >= all.length) noClose.add('%%%');
      k = c >= all.length ? k + 1 : c + 1;
    } else if (l[0] === '%') {
      if ((m = /^%!\s*([\w-]*)/.exec(l))) note(`%!${m[1].toLowerCase()}`);
      k++;
    } else if ((m = AREA.exec(l))) {
      // An area to its closing mark, or to the end when it has none, as txt2tags reads it.
      const mark = m[1];
      let c = k + 1;
      while (c < all.length && pay(c) && all[c].trimEnd() !== mark) c++;
      if (meter.over) continue;
      const body = all.slice(k + 1, c).join('\n');
      if (mark === '```') own({ type: 'code', value: body });
      else {
        note(mark);
        if (body.trim()) own({ type: 'paragraph', content: [text(body)] });
      }
      k = c + 1;
    } else if ((m = LINE.exec(l))) {
      if (m[1] === '```') own({ type: 'code', value: m[2] });
      else {
        note(m[1]);
        if (m[2].trim()) own({ type: 'paragraph', content: [text(m[2])] });
      }
      k++;
    } else if (l[0] === '\t') {
      const words = [];
      for (; k < all.length && pay(k) && all[k][0] === '\t'; k++) words.push(all[k].trim());
      const content = flat(unblock(inline(words.join(' '))));
      if (content.length) own({ type: 'blockquote', content });
    } else if (RULE.test(l)) {
      own({ type: 'divider' });
      k++;
    } else if ((m = HEADING.exec(l)) && m[2].trim()) {
      const content = flat(unblock(inline(m[2])));
      if (content.length) own({ type: 'heading', level: m[1].length, content, ...(m[3] ? { id: m[3] } : {}) });
      k++;
    } else if (ITEM.test(l)) {
      const lists = [];
      const stack = [];
      const items = [];
      let blanks = 0;
      for (; k < all.length && pay(k); k++) {
        const now = all[k];
        if (BLANK.test(now)) {
          if (++blanks >= 2) break;
          continue;
        }
        m = ITEM.exec(now);
        const indent = /^ */.exec(now)[0].length;
        if (!m) {
          // A line under an item, indented past its marker, is more of its words; else the list ends.
          while (stack.length && stack.at(-1).indent >= indent) stack.pop();
          if (!stack.length || now[0] === '%' || (indent === 0 && opens(now))) break;
          stack.at(-1).last.more.push(now.trim());
          blanks = 0;
          continue;
        }
        blanks = 0;
        if (!m[3]?.trim()) {
          // An empty item closes the list it stands in.
          while (stack.length && stack.at(-1).indent >= indent) stack.pop();
          if (!stack.length) {
            k++;
            break;
          }
          continue;
        }
        let at = indent;
        const kind = m[2];
        while (stack.length && stack.at(-1).indent > at) stack.pop();
        if (stack.length >= MOST_LISTS && stack.at(-1).indent < at) at = stack.at(-1).indent;
        let last = stack.at(-1);
        if (!last || last.indent < at || last.kind !== kind) {
          const list = { type: 'list', ordered: kind === '+', items: [] };
          if (last && last.indent === at) stack.pop();
          const parent = stack.at(-1)?.list.items;
          if (!parent) lists.push(list);
          else {
            if (Array.isArray(parent.at(-1))) parent[parent.length - 1] = { content: parent.at(-1), children: [] };
            parent.at(-1).children.push(list);
          }
          stack.push((last = { indent: at, kind, list }));
        }
        const item = [];
        last.list.items.push(item);
        items.push((last.last = { item, kind, words: m[3], more: [] }));
      }
      // Each item read once its lines are all in; a : item's first line its term, strong, the rest its words.
      for (const { item, kind, words, more } of items) {
        const nodes = kind === ':' ? merge([{ type: 'strong', children: flat(unblock(inline(words))) }, ...(more.length ? [text(': '), ...flat(unblock(inline(more.join(' '))))] : [])]) : flat(unblock(inline([words, ...more].join(' '))));
        for (const n of nodes) item.push(n);
      }
      for (const list of lists) if (list.items.length) own(list);
    } else if (ROW.test(l)) {
      const rows = [];
      const first = k;
      for (; k < all.length && pay(k) && ROW.test(all[k]); k++) {
        const row = all[k].trim();
        const parts = row.replace(/^\|+/, '').split(/[ \t]\|+(?=[ \t]|$)/);
        if (parts.length > 1 && parts.at(-1).trim() === '') parts.pop();
        if (!meter.spend(parts.length * CELL_WORK)) break;
        rows.push({ head: row.startsWith('||'), cells: parts.map((p) => flat(unblock(inline(p)))) });
      }
      let width = 0;
      for (const r of rows) width = Math.max(width, r.cells.length);
      if (!meter.spend(width * rows.length * CELL_WORK)) k = first;
      else if (rows.length) {
        const fill = (r) => r.cells.concat(Array.from({ length: width - r.cells.length }, () => []));
        const head = rows[0].head && rows.length > 1;
        own({ type: 'table', ...(head ? { head: fill(rows[0]) } : {}), rows: rows.slice(head ? 1 : 0).map(fill) });
      }
    } else {
      const words = [l.trim()];
      for (k++; k < all.length && pay(k) && !BLANK.test(all[k]) && !opens(all[k]); k++) words.push(all[k].trim());
      // A comment line inside a paragraph is dropped; the paragraph goes on after it.
      while (k < all.length && all[k][0] === '%' && !/^%%%[ \t]*$/.test(all[k]) && pay(k)) {
        for (k++; k < all.length && pay(k) && !BLANK.test(all[k]) && !opens(all[k]); k++) words.push(all[k].trim());
      }
      paragraph(words.join(' '));
    }
  }

  const notices = [...kept].map(([kind, { line: at, path, count }]) =>
    kind[0] === '%'
      ? { code: 'txt2tags_setting_dropped', importer: 'txt2tags', path, line: at, kind, count, fix: `${kind} is a txt2tags setting with no doc form; it is dropped` }
      : { code: 'markup_kept_as_text', importer: 'txt2tags', path, line: at, kind, count, fix: `${kind} areas are target markup with no doc form; their words are kept as plain text` },
  );
  if (cut) {
    cut.path = `/blocks/${Math.max(0, blocks.indexOf(cutAt))}`;
    notices.push(cut);
  }
  const { title, ...rest } = meta;
  return { doc: importMeta({ ...(title ? { title } : {}), ...(Object.keys(rest).length ? { meta: rest } : {}), blocks }), notices };
}
