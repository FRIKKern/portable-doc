// SPDX-License-Identifier: Apache-2.0
// fromTxt2tags: a txt2tags source (.t2t) as a doc. Read block by block:
//   the first three lines, unless the first is empty  title, author and date; an empty line ends them early
//   %!setting and % comment lines, %%% areas         left out
//   = to ===== Words =====[label], + Words +[label]   headings; [label] the heading's id
//   **bold** //italic// __underline__ --strike-- ``mono``  marks, never opened before a space nor closed after one
//   [words address], bare http(s) addresses           links through safeUrl; a file out of the folder: words; never fetched
//   [image.png]                                       an image through safeImageUrl, never read
//   - + : items, nested by indent                     lists; a : item's term its first line, its definition the next
//                                                     lines; an empty item closes a list, as do two empty lines
//   | a | b |, || head |                              table rows; a first || row the head
//   ``` ... ```, ``` words                            code; an area left open ends with the text
//   """ ... """, """ words, ''' ... '''               raw and tagged areas kept as plain text, one notice per kind
//   lines led by a tab                                a quote
//   20 or more - = or _                               a divider
// Every line is charged to the import's work meter (import-work.js) before it is read, every inline run and
// table cell as it is read; where the work passes the budget the rest is one plain paragraph with the
// budget's notice. Each closer is searched for once from where the last search for it stopped.

import { MAX_VALUE_DEPTH } from '@portable-doc/validate';
import { importMeta } from './import-meta.js';
import { CELL_WORK, budgetNotice, meterFor } from './import-work.js';
import { safeImageUrl, safeUrl } from './util.js';

const text = (value) => ({ type: 'text', value });
const BLANK = /^[ \t]*$/;
const HEADING = /^ *(?:(=+)([^=](?:.*[^=])?)\1|(\++)([^+](?:.*[^+])?)\3)(?:\[([\w-]*)\])?[ \t]*$/;
const ITEM = /^( *)([-+:])(?:[ \t]+(\S.*)|[ \t]*)$/;
const ROW = /^ *\|\|?[ \t]/;
const RULE = /^[ \t]*(?:-{20,}|={20,}|_{20,})[ \t]*$/;
const AREA = /^(```|"""|''')(?:[ \t]*$|[ \t](.*)$)/;
const QUOTE = /^\t/;
const WEB = /https?:\/\/[^\s<>"'[\]{}|]+/y;
const WORD = /[\p{L}\p{N}]/u;
const IMAGE = /^[^\s[\]]+\.(?:png|jpe?g|gif|bmp|svg|webp|eps)$/i;
const MARKS = { '**': 'strong', '//': 'em', __: 'underline', '--': 'strikethrough' };
const KEPT = { '"""': 'raw area', "'''": 'tagged area' };
// A path that leaves the text's folder: a .. step, or led by / or \.
const OUTSIDE = /^[/\\]|(?:^|[/\\])\.\.(?:[/\\]|$)/;
// The most lists built one in another; a deeper item is an item of the last one.
const MOST_LISTS = 8;

function merge(nodes) {
  const out = [];
  for (const n of nodes) {
    if (n.type === 'text' && !n.marks && out.at(-1)?.type === 'text' && !out.at(-1).marks) out.at(-1).value += n.value;
    else if (n.type !== 'text' || n.value !== '') out.push(n);
  }
  return out;
}
// A place where only words can stand: an image's words.
const unblock = (nodes) => merge(nodes.map((n) => (n.type === 'file' ? text(n.block.alt ?? n.block.src) : n)));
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
function address(t) {
  if (/^[a-z][a-z0-9+.-]*:/i.test(t) || t.startsWith('#')) return safeUrl(t);
  if (/^[^\s@/]+@[^\s@/]+\.[a-z]{2,}$/i.test(t)) return safeUrl(`mailto:${t}`);
  if (/^www\./i.test(t)) return safeUrl(`http://${t}`);
  return OUTSIDE.test(t) ? null : safeUrl(t);
}
function image(t) {
  const src = OUTSIDE.test(t) ? null : safeImageUrl(t);
  return src === null || src.startsWith('#') ? null : { type: 'image', src };
}

/** A txt2tags source as { doc, notices }. `limits`: the import's limits or its work meter. Never throws. */
export function fromTxt2tags(source, limits) {
  const meter = meterFor(limits);
  const all = (typeof source === 'string' ? source : '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split('\n');
  if (all.at(-1) === '') all.pop();
  const blocks = [];
  const own = (b) => blocks.push(b);
  const ids = new Set();
  const kept = new Map();

  // Inline nodes of `s`; `linked` inside a link's words, where links and images are their words.
  function inline(s, linked = false, depth = 0) {
    if (!meter.spend(s.length + 1) || depth >= MAX_VALUE_DEPTH) return [text(s)];
    const found = new Map();
    // The first place from `from` on where `m` closes, not after a space (nor // after a colon). `from` only grows.
    const closer = (m, from) => {
      let at = found.get(m);
      if (at === undefined || (at !== -1 && at < from)) {
        at = s.indexOf(m, from);
        if (MARKS[m]) while (at !== -1 && (/\s/.test(s[at - 1]) || (m === '//' && s[at - 1] === ':'))) at = s.indexOf(m, at + 1);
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
      if (two === '``') {
        const end = closer('``', i + 2);
        if (end > i + 2) i = put(i, end + 2, [{ type: 'code', value: s.slice(i + 2, end) }]);
      } else if (MARKS[two] && !/\s/.test(s[i + 2] ?? ' ') && s[i + 2] !== two[0] && !(two === '//' && s[i - 1] === ':')) {
        const end = closer(two, i + 2);
        if (end === -1) continue;
        i = put(i, end + 2, [{ type: MARKS[two], children: unblock(inline(s.slice(i + 2, end), linked, depth + 1)) }]);
      } else if (s[i] === '[') {
        // No [ inside: each [ ... ] read once, never a run of [ over the same words.
        const end = closer(']', i + 1);
        const next = closer('[', i + 1);
        if (end === -1 || (next !== -1 && next < end)) continue;
        const inner = s.slice(i + 1, end);
        const space = inner.search(/\s\S*$/);
        if (IMAGE.test(inner)) {
          const img = linked ? null : image(inner);
          i = put(i, end + 1, [img ? { type: 'file', block: img } : text(inner)]);
        } else if (space > 0 && inner.slice(0, space).trim()) {
          const kids = flat(inline(inner.slice(0, space), true, depth + 1));
          const href = linked ? null : address(inner.slice(space + 1));
          i = put(i, end + 1, href === null ? kids : [{ type: 'link', href, children: kids }]);
        }
      } else if (s[i] === 'h' && !linked && !WORD.test(s[i - 1] ?? '')) {
        WEB.lastIndex = i;
        const url = urlEnd(WEB.exec(s)?.[0] ?? '');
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
  const heading = (l) => {
    const m = HEADING.exec(l);
    return m && (m[1] ?? m[3]).length <= 5 ? m : null;
  };
  const opens = (l) => l.startsWith('%') || heading(l) || ROW.test(l) || RULE.test(l) || AREA.test(l) || ITEM.test(l) || QUOTE.test(l);
  const keep = (kind, line) => {
    const seen = kept.get(kind);
    if (seen) seen.count++;
    else kept.set(kind, { line, path: `/blocks/${blocks.length}`, count: 1 });
  };

  // The header: the first three lines, unless the first is empty (or a % line); an empty line ends it early.
  const head = [];
  let k = 0;
  if (all.length && !BLANK.test(all[0]) && !all[0].startsWith('%')) for (; k < 3 && k < all.length && pay(k) && !BLANK.test(all[k]); k++) head.push(all[k].trim());
  const [title, author, date] = head.map((h) => (h.startsWith('%%') ? '' : h));
  const meta = { ...(author ? { author } : {}), ...(date ? { date } : {}) };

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
    if (BLANK.test(l)) k++;
    else if (/^%%%[ \t]*$/.test(l) || ((m = AREA.exec(l)) && m[2] === undefined)) {
      // An area runs to its closing line, or to the end of the text.
      const shut = l.trimEnd();
      let c = k + 1;
      while (c < all.length && pay(c) && all[c].trimEnd() !== shut) c++;
      if (meter.over) continue;
      const lines = all.slice(k + 1, c);
      if (shut === '```') own({ type: 'code', value: lines.join('\n') });
      else if (KEPT[shut] && lines.join('').trim()) {
        keep(KEPT[shut], k + 1);
        own({ type: 'paragraph', content: [text(lines.join(' ').replace(/\s+/g, ' ').trim())] });
      }
      k = c + 1;
    } else if (m) {
      if (m[1] === '```') own({ type: 'code', value: m[2] });
      else if (m[2].trim()) {
        keep(KEPT[m[1]], k + 1);
        own({ type: 'paragraph', content: [text(m[2].trim())] });
      }
      k++;
    } else if (l.startsWith('%')) k++;
    else if ((m = heading(l))) {
      const content = flat(inline((m[2] ?? m[4]).trim()));
      const id = m[5] && !ids.has(m[5]) ? m[5] : '';
      if (id) ids.add(id);
      if (content.length) own({ type: 'heading', level: (m[1] ?? m[3]).length, content, ...(id ? { id } : {}) });
      k++;
    } else if (RULE.test(l)) {
      own({ type: 'divider' });
      k++;
    } else if (ITEM.test(l)) {
      const lists = [];
      const stack = [];
      const items = [];
      for (; k < all.length && pay(k); k++) {
        const it = ITEM.exec(all[k]);
        if (!it) {
          if (BLANK.test(all[k])) {
            if (ITEM.test(all[k + 1] ?? '')) continue;
            break;
          }
          if (!items.length || opens(all[k]) || !all[k].startsWith(' ')) break;
          items.at(-1).words.push(all[k].trim());
          continue;
        }
        let indent = it[1].length;
        while (stack.length && stack.at(-1).indent > indent) stack.pop();
        if (it[3] === undefined) {
          // An empty item closes the list it stands in; with none left open, the lists end.
          if (stack.at(-1)?.indent === indent) stack.pop();
          if (stack.length) continue;
          k++;
          break;
        }
        if (stack.length >= MOST_LISTS && stack.at(-1).indent < indent) indent = stack.at(-1).indent;
        let last = stack.at(-1);
        if (!last || last.indent < indent || last.kind !== it[2]) {
          const list = { type: 'list', ordered: it[2] === '+', items: [] };
          if (last && last.indent === indent) stack.pop();
          const parent = stack.at(-1)?.list.items;
          if (!parent) lists.push(list);
          else (parent.at(-1).children ??= []).push(list);
          stack.push((last = { indent, kind: it[2], list }));
        }
        const item = { content: [] };
        last.list.items.push(item);
        items.push({ item, words: [it[3]], term: it[2] === ':' });
      }
      for (const { item, words, term } of items) {
        if (!term) item.content = flat(inline(words.join(' ')));
        else {
          const def = words.length > 1 ? flat(inline(words.slice(1).join(' '))) : [];
          item.content = merge([{ type: 'strong', children: flat(inline(words[0])) }, ...(def.length ? [text(': '), ...def] : [])]);
        }
      }
      // Items as the spec has them: bare content, or { content, children }.
      const shape = (list) => {
        list.items = list.items.map(({ content, children }) => (children ? { content, children: children.map(shape) } : content));
        return list;
      };
      for (const list of lists) own(shape(list));
    } else if (ROW.test(l)) {
      const rows = [];
      let headRow = null;
      const first = k;
      for (; k < all.length && pay(k) && ROW.test(all[k]); k++) {
        const parts = all[k].replace(/^ *\|\|?/, '').split(/(?<=[ \t])\|+(?=[ \t]|$)/);
        if (!parts.at(-1).trim()) parts.pop();
        if (!meter.spend(parts.length * CELL_WORK)) break;
        const cells = parts.map((p) => flat(inline(p)));
        if (k === first && /^ *\|\|/.test(all[k])) headRow = cells;
        else if (cells.length) rows.push(cells);
      }
      let width = headRow?.length ?? 0;
      for (const r of rows) width = Math.max(width, r.length);
      const fill = (r) => r.concat(Array.from({ length: width - r.length }, () => []));
      if (!meter.spend(width * (rows.length + 1) * CELL_WORK)) k = first;
      else if (rows.length || headRow) own({ type: 'table', ...(headRow ? { head: fill(headRow) } : {}), rows: rows.map(fill) });
    } else if (QUOTE.test(l)) {
      const words = [];
      for (; k < all.length && pay(k) && QUOTE.test(all[k]) && !BLANK.test(all[k]); k++) words.push(all[k].trim());
      const content = flat(inline(words.join(' ')));
      if (content.length) own({ type: 'blockquote', content });
    } else {
      const words = [l];
      for (k++; k < all.length && pay(k) && !BLANK.test(all[k]) && !opens(all[k]); k++) words.push(all[k]);
      paragraph(words.join(' '));
    }
  }

  const notices = [...kept].map(([kind, { line, path, count }]) => ({
    code: 'markup_kept_as_text',
    importer: 'txt2tags',
    path,
    line,
    kind,
    count,
    fix: `${kind === 'raw area' ? '"""' : "'''"} areas have no doc form; their words are kept as plain text`,
  }));
  if (cut) {
    cut.path = `/blocks/${Math.max(0, blocks.indexOf(cutAt))}`;
    notices.push(cut);
  }
  const doc = importMeta({ ...(title ? { title } : {}), ...(Object.keys(meta).length ? { meta } : {}), blocks });
  return { doc, notices };
}
