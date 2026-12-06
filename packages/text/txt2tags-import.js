// SPDX-License-Identifier: Apache-2.0
// fromTxt2tags: a txt2tags source (.t2t) as a doc. Read block by block:
//   the first three lines                  the header: title, author and date (meta); none when line one is empty
//   %!settings  % comments  %%% areas      left out
//   = to =====  + to +++++ (numbered)      headings, closed by as many; a [label] after them the heading's id
//   ** // __ -- `` "" ''                   strong, em, underline, strikethrough, code marks; raw and tagged words
//   [label url] [label #anchor]            links through safeUrl; a page beside this one as ./page; never fetched
//   http(s)://, ftp://, www., mailto:      links
//   [image.png]  [[image.png] url]         an image through safeImageUrl (never read); a linked image its link
//   - + :                                  bullet, numbered and definition lists, nested by indent, closed by
//                                          an empty item; a line after an item, not blank, goes on with it
//   | cells |  || head cells |             a table; the first row its head when it opens with ||
//   ``` area ```  ``` words                code: an area to its closing ``` (or the end), one line as code
//   """ raw """  ''' tagged '''            kept as words, one markup_kept_as_text notice a kind
//   TAB-led lines                          a quote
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
const COMMENT = /^%/;
const AREA = /^%%%[ \t]*$/;
const RULE = /^[ \t]*(?:-{20,}|={20,}|_{20,})[ \t]*$/;
const HEADING = /^[ \t]*(={1,5}|\+{1,5})([^=+](?:.*[^=+])?)\1(?:\[([\w-]*)\])?[ \t]*$/;
const FENCE = /^(```|"""|''')[ \t]*$/;
const LINE = /^(```|"""|''') (.*)$/;
const ITEM = /^( *)([-+:])(?: (.*)|[ \t]*)$/;
const ROW = /^ *\|\|?[ \t]/;
const QUOTE = /^\t+/;
const WEB = /(?:https?:\/\/|ftp:\/\/|www\.|mailto:)[^\s<>"'[\]{}|]+/y;
const IMAGE = /\.(?:png|jpe?g|gif|webp|svg|avif|bmp)$/i;
const WORD = /[\p{L}\p{N}]/u;
const MARKS = { '**': 'strong', '//': 'em', __: 'underline', '--': 'strikethrough', '``': 'code', '""': 'raw', "''": 'raw' };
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
// A link's address: a scheme or #anchor through safeUrl, www. as http://, an e-mail as mailto:, a file beside this one as ./file.
function address(target) {
  const t = target.trim();
  if (/^www\./i.test(t)) return safeUrl(`http://${t}`);
  if (/^[a-z][a-z0-9+.-]*:|^#/i.test(t)) return safeUrl(t);
  if (/^[^\s@/]+@[^\s@/]+\.[^\s@/]+$/.test(t)) return safeUrl(`mailto:${t}`);
  return t && !OUTSIDE.test(t) ? safeUrl(`./${t.replace(/^\.\//, '')}`) : null;
}
const image = (src) => {
  const s = OUTSIDE.test(src) ? null : safeImageUrl(src);
  return s === null ? null : { type: 'file', block: { type: 'image', src: s } };
};

/** A txt2tags source as { doc, notices }. `limits`: the import's limits or its work meter. Never throws. */
export function fromTxt2tags(source, limits) {
  const meter = meterFor(limits);
  const all = (typeof source === 'string' ? source : '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split('\n');
  if (all.at(-1) === '') all.pop();
  const blocks = [];
  const kept = new Map();
  const own = (b) => blocks.push(b);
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
    // The first place from `from` on where `m` stands (a mark: after a character that is not a space). `from` only grows.
    const closer = (m, from) => {
      let at = found.get(m);
      if (at === undefined || (at !== -1 && at < from)) {
        at = s.indexOf(m, from);
        if (MARKS[m]) while (at !== -1 && /\s/.test(s[at - 1])) at = s.indexOf(m, at + 1);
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
        const nodes = type === 'code' ? [{ type, value: inner }] : type === 'raw' ? [text(inner)] : [{ type, children: unblock(flat(inline(inner, linked, depth + 1))) }];
        i = put(i, end + 2, nodes);
      } else if (c === '[') {
        // No [ inside: each ] closes one run, so no run is read twice.
        const nested = s[i + 1] === '[';
        const first = closer(']', i + 1);
        const inside = closer('[', i + (nested ? 2 : 1));
        if (first === -1 || (inside !== -1 && inside < first)) continue;
        // Searched for apart from the cache, which must not run ahead of `from`; each ] is the first of one [[ at most.
        const end = nested ? s.indexOf(']', first + 1) : first;
        if (end === -1 || (nested && inside !== -1 && inside < end)) continue;
        if (nested) {
          // [[image.png] url]: the image's file name as the link's words.
          const src = s.slice(i + 2, first).trim();
          const href = linked || !IMAGE.test(src) || !image(src) ? null : address(s.slice(first + 1, end));
          if (href !== null && !/\s/.test(src)) i = put(i, end + 1, [{ type: 'link', href, children: [text(src)] }]);
          continue;
        }
        const inner = s.slice(i + 1, end);
        const space = inner.search(/\s\S*$/);
        if (space === -1) {
          const img = !linked && IMAGE.test(inner) ? image(inner) : null;
          if (img) i = put(i, end + 1, [img]);
          continue;
        }
        const words = inner.slice(0, space);
        const href = linked ? null : address(inner.slice(space));
        const kids = flat(inline(words, true, depth + 1));
        if (href !== null) i = put(i, end + 1, [{ type: 'link', href, children: kids.length ? kids : [text(inner.slice(space).trim())] }]);
      } else if ('hfwm'.includes(c) && !linked && !WORD.test(s[i - 1] ?? '')) {
        WEB.lastIndex = i;
        const m = WEB.exec(s);
        const url = m ? urlEnd(m[0]) : '';
        const href = url.length > 4 ? address(url) : null;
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
  const opens = (l) => COMMENT.test(l) || RULE.test(l) || HEADING.test(l) || FENCE.test(l) || LINE.test(l) || ITEM.test(l) || ROW.test(l) || QUOTE.test(l);
  // The line after `k` that is `l` again, or all.length: an area with no closer runs to the end.
  const shut = (k, l) => {
    let c = k + 1;
    while (c < all.length && pay(c) && all[c].trimEnd() !== l) c++;
    return c;
  };

  // The header: three lines, unless the first is empty.
  const head = all[0] !== undefined && !BLANK.test(all[0]) ? all.slice(0, 3).map((h) => h.trim()) : [];
  const [title, author, date] = head;
  let cut = null;
  let cutAt = null;
  for (let k = head.length; k < all.length;) {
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
    else if (AREA.test(l)) k = shut(k, '%%%') + 1;
    else if (COMMENT.test(l)) k++;
    else if (RULE.test(l)) {
      own({ type: 'divider' });
      k++;
    } else if ((m = HEADING.exec(l))) {
      const content = flat(inline(m[2]));
      if (content.length) own({ type: 'heading', level: m[1].length, ...(m[3] ? { id: m[3] } : {}), content });
      k++;
    } else if ((m = FENCE.exec(l))) {
      const c = shut(k, m[1]);
      if (meter.over) continue;
      const body = all.slice(k + 1, c);
      if (m[1] === '```') own({ type: 'code', value: body.join('\n') });
      else {
        note(m[1] === '"""' ? 'raw' : 'tagged');
        const words = body.join(' ').trim();
        if (words) own({ type: 'paragraph', content: [text(words)] });
      }
      k = c + 1;
    } else if ((m = LINE.exec(l))) {
      if (m[1] === '```') own({ type: 'code', value: m[2] });
      else {
        note(m[1] === '"""' ? 'raw' : 'tagged');
        if (m[2].trim()) own({ type: 'paragraph', content: [text(m[2].trim())] });
      }
      k++;
    } else if (QUOTE.test(l)) {
      const words = [];
      for (; k < all.length && pay(k) && QUOTE.test(all[k]) && !BLANK.test(all[k]); k++) words.push(all[k].trim());
      const content = flat(inline(words.join(' ')));
      if (content.length) own({ type: 'blockquote', content });
    } else if (ITEM.test(l)) {
      const lists = [];
      const stack = [];
      const items = [];
      for (; k < all.length && pay(k); k++) {
        const at = all[k];
        if (BLANK.test(at)) {
          // One blank line goes on to an item after it; two, or anything else, end the lists.
          if (k + 1 < all.length && ITEM.test(all[k + 1]) && ITEM.exec(all[k + 1])[3] !== undefined) continue;
          break;
        }
        m = ITEM.exec(at);
        if (!m) {
          if (!items.length || opens(at)) break;
          items.at(-1).more.push(at.trim());
          continue;
        }
        let indent = m[1].length;
        const marker = m[2];
        while (stack.length && stack.at(-1).indent > indent) stack.pop();
        if (m[3] === undefined) {
          // An empty item closes the list it stands in.
          if (stack.length && stack.at(-1).indent === indent) stack.pop();
          if (!stack.length) {
            k++;
            break;
          }
          continue;
        }
        if (stack.length >= MOST_LISTS && stack.at(-1).indent < indent) indent = stack.at(-1).indent;
        let last = stack.at(-1);
        if (!last || last.indent < indent || last.marker !== marker) {
          const list = { type: 'list', ordered: marker === '+', items: [] };
          if (last && last.indent === indent) stack.pop();
          const parent = stack.at(-1)?.list.items;
          if (!parent) lists.push(list);
          else {
            if (Array.isArray(parent.at(-1))) parent[parent.length - 1] = { content: parent.at(-1), children: [] };
            parent.at(-1).children.push(list);
          }
          stack.push((last = { indent, marker, list }));
        }
        const item = [];
        last.list.items.push(item);
        items.push({ item, term: marker === ':', words: m[3], more: [] });
      }
      for (const { item, term, words, more } of items) {
        const said = flat(inline(term ? more.join(' ') : [words, ...more].join(' ')));
        const name = term ? flat(inline(words)) : [];
        const nodes = term ? merge([...(name.length ? [{ type: 'strong', children: name }] : []), ...(name.length && said.length ? [text(': ')] : []), ...said]) : said;
        for (const n of nodes) item.push(n);
      }
      for (const list of lists) own(list);
    } else if (ROW.test(l)) {
      const rows = [];
      const first = k;
      for (; k < all.length && pay(k) && ROW.test(all[k]); k++) {
        const row = all[k].trim();
        const parts = row.replace(/^\|\|?/, ' ').replace(/[ \t]\|+[ \t]*$/, ' ').split(/[ \t]\|+(?=[ \t])/);
        if (!meter.spend(parts.length * CELL_WORK)) break;
        rows.push({ head: row.startsWith('||'), cells: parts.map((p) => flat(inline(p))) });
      }
      let width = 0;
      for (const r of rows) width = Math.max(width, r.cells.length);
      const fill = (r) => r.cells.concat(Array.from({ length: width - r.cells.length }, () => []));
      const top = rows[0]?.head ? rows.shift() : null;
      if (!meter.spend(width * (rows.length + 1) * CELL_WORK)) k = first;
      else if (rows.length || top) own({ type: 'table', ...(top ? { head: fill(top) } : {}), rows: rows.map(fill) });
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
    fix: `a txt2tags ${kind} area ${kind === 'raw' ? 'has no marks read' : 'is written for one output only'}; its words are kept as plain text`,
  }));
  if (cut) {
    cut.path = `/blocks/${Math.max(0, blocks.indexOf(cutAt))}`;
    notices.push(cut);
  }
  const meta = { ...(author ? { author } : {}), ...(date ? { date } : {}) };
  return { doc: importMeta({ ...(title ? { title } : {}), ...(Object.keys(meta).length ? { meta } : {}), blocks }), notices };
}
