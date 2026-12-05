// SPDX-License-Identifier: Apache-2.0
// fromTxt2tags: a txt2tags source file (.t2t) as a doc. Read line by line:
//   the first three lines                  the header: title, author and date into meta (none when line 1 is empty)
//   %!settings and % comments              dropped
//   = to ===== and + to +++++ titles       headings, a [label] after the closing marks their id
//   ** // __ -- ``                         strong, em, underline, strikethrough and code
//   [label url] and bare addresses         links through safeUrl; a page beside this one ./page; never fetched
//   [image.png]                            an image through safeImageUrl, never read; out of the folder: words
//   - + :                                  bullet, numbered and definition lists nested by indent, closed by an
//                                          empty item, a non-item line or two blank lines
//   | and || rows                          a table, a first || row its head
//   ``` … ``` and ``` words                a code block, and a one-line code block
//   """ … """ and ''' … ''' areas           kept as plain text, never passed through, one notice per kind
//   a tab-indented line                    a quote
//   20 or more - = or _                    a divider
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
const TITLE = /^ *(={1,5}|\+{1,5})([^=+](?:.*[^=+])?)\1(?:\[([\w-]*)\])?[ \t]*$/;
const RULE = /^[ \t]*(?:-{20,}|={20,}|_{20,})[ \t]*$/;
const ITEM = /^( *)([-+:])(?:[ \t]+|$)/;
const ROW = /^ *(\|\|?)(?:[ \t]|$)/;
const QUOTE = /^\t/;
const AREA = /^(```|"""|''')[ \t]*$/;
const LINE_AREA = /^(```|"""|''') (.*)$/;
const WEB = /(?:https?:\/\/|www\.)[^\s<>"'[\]{}|]+/y;
const WORD = /[\p{L}\p{N}]/u;
const IMAGE = /^[^\s[\]]+\.(?:png|jpe?g|gif|svg|webp|bmp)$/i;
const MARKS = { '**': 'strong', '//': 'em', __: 'underline', '--': 'strikethrough', '``': 'code' };
// A path that leaves the file's folder: a .. step, or led by / or \.
const OUTSIDE = /^[/\\]|(?:^|[/\\])\.\.(?:[/\\]|$)/;
// The most lists built one in another.
const MOST_LISTS = 8;

function merge(nodes) {
  const out = [];
  for (const n of nodes) {
    if (n.type === 'text' && !n.marks && out.at(-1)?.type === 'text' && !out.at(-1).marks) out.at(-1).value += n.value;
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
  while (end > 0 && '.,;:!?'.includes(url[end - 1])) end--;
  if (url[end - 1] === ')' && !url.slice(0, end).includes('(')) end--;
  return url.slice(0, end);
}
function address(u) {
  if (/^[a-z][a-z0-9+.-]*:/i.test(u)) return safeUrl(u);
  if (/^www\./i.test(u)) return safeUrl(`https://${u}`);
  if (u.startsWith('#')) return safeUrl(u);
  return OUTSIDE.test(u) ? null : safeUrl(u.startsWith('./') ? u : `./${u}`);
}

/** A txt2tags source file as { doc, notices }. `limits`: the import's limits or its work meter. Never throws. */
export function fromTxt2tags(t2t, limits) {
  const meter = meterFor(limits);
  const all = (typeof t2t === 'string' ? t2t : '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split('\n');
  if (all.at(-1) === '') all.pop();
  const blocks = [];
  const kept = new Map();
  let line = 1;
  let cut = null;
  let charged = 0;
  const pay = (j) => {
    for (; charged <= j && charged < all.length; charged++) meter.spend(2 * (all[charged].length + 2));
    return !meter.over;
  };

  // Inline nodes of `s`; `linked` inside a link's words, where links and images are their words.
  function inline(s, linked = false, depth = 0) {
    if (!meter.spend(s.length + 1) || depth >= MAX_VALUE_DEPTH) return [text(s)];
    const found = new Map();
    // The first place from `from` on where `m` closes (a // after a : is an address's). `from` only grows.
    const closer = (m, from) => {
      let at = found.get(m);
      if (at === undefined || (at !== -1 && at < from)) {
        at = s.indexOf(m, from);
        if (m === '//') while (at !== -1 && s[at - 1] === ':') at = s.indexOf(m, at + 2);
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
      if (MARKS[two] && !(two === '//' && s[i - 1] === ':') && /\S/.test(s[i + 2] ?? ' ')) {
        const end = closer(two, i + 2);
        if (end === -1 || /\s/.test(s[end - 1])) continue;
        const type = MARKS[two];
        const body = s.slice(i + 2, end);
        const nodes = type === 'code' ? [{ type: 'code', value: body }] : [{ type, children: unblock(flat(inline(body, linked, depth + 1))) }];
        i = put(i, end + 2, nodes);
      } else if (c === '[') {
        const end = closer(']', i + 1);
        if (end === -1) continue;
        // The innermost [ ]: each character is in at most one, so no text is read twice.
        const open = closer('[', i + 1);
        if (open !== -1 && open < end) continue;
        const inner = s.slice(i + 1, end).trim();
        let space = inner.length - 1;
        while (space > 0 && !/\s/.test(inner[space])) space--;
        let nodes = null;
        if (space > 0) {
          const kids = flat(inline(inner.slice(0, space), true, depth + 1));
          const href = linked ? null : address(inner.slice(space + 1));
          nodes = href === null ? kids : [{ type: 'link', href, children: kids }];
        } else if (IMAGE.test(inner)) {
          const src = linked || OUTSIDE.test(inner) ? null : safeImageUrl(inner);
          nodes = [src === null ? text(inner) : { type: 'file', block: { type: 'image', src } }];
        }
        if (nodes) i = put(i, end + 1, nodes);
      } else if ((c === 'h' || c === 'w') && !linked && !WORD.test(s[i - 1] ?? '')) {
        WEB.lastIndex = i;
        const m = WEB.exec(s);
        const url = m ? urlEnd(m[0]) : '';
        const lead = url.startsWith('www.') ? 4 : url.indexOf('://') + 3;
        const href = url.length > lead ? address(url) : null;
        if (href !== null) i = put(i, i + url.length, [{ type: 'link', href, children: [text(url)] }]);
      }
    }
    out.push(text(s.slice(from)));
    return merge(out);
  }

  // A paragraph of `words` into `out`; each image in it a block of its own, where it stands.
  function paragraph(words, out) {
    let run = [];
    const flush = () => {
      const content = flat(run);
      if (content.length) out.push({ type: 'paragraph', content });
      run = [];
    };
    for (const n of inline(words)) {
      if (n.type !== 'file') run.push(n);
      else {
        flush();
        out.push(n.block);
      }
    }
    flush();
  }
  const keep = (kind, value) => {
    const seen = kept.get(kind);
    if (seen) seen.count++;
    else kept.set(kind, { line, path: `/blocks/${blocks.length}`, count: 1 });
    if (value.trim()) blocks.push({ type: 'paragraph', content: [text(value)] });
  };
  const opens = (l) => COMMENT.test(l) || RULE.test(l) || TITLE.test(l) || AREA.test(l) || LINE_AREA.test(l) || ROW.test(l) || ITEM.test(l) || QUOTE.test(l);
  const cells = (l) => {
    const parts = l.replace(ROW, '').split(/[ \t]\|(?=[ \t]|$)/).map((p) => p.trim());
    if (parts.length > 1 && parts.at(-1) === '') parts.pop();
    return parts;
  };

  // The header: title, author and date, plain words as written.
  let k = 0;
  const meta = {};
  let title;
  if (all.length && !BLANK.test(all[0])) {
    const [t, author, date] = all.slice(0, 3).map((h) => (COMMENT.test(h) ? '' : h.trim()));
    pay(Math.min(2, all.length - 1));
    if (t) title = t;
    if (author) meta.author = author;
    if (date) meta.date = date;
    k = 3;
  }

  while (k < all.length) {
    line = k + 1;
    if (!pay(k)) {
      const words = all.slice(k).join(' ').replace(/\s+/g, ' ').trim();
      if (words) blocks.push({ type: 'paragraph', content: [text(words)] });
      cut = budgetNotice(meter, `/blocks/${Math.max(0, blocks.length - 1)}`, line, all.length - k);
      break;
    }
    const l = all[k];
    let m;
    if (BLANK.test(l) || COMMENT.test(l)) k++;
    else if (RULE.test(l)) {
      blocks.push({ type: 'divider' });
      k++;
    } else if ((m = TITLE.exec(l))) {
      const content = flat(inline(m[2]));
      if (content.length) blocks.push({ type: 'heading', level: m[1].length, content, ...(m[3] ? { id: m[3] } : {}) });
      k++;
    } else if ((m = AREA.exec(l))) {
      // The area runs to the next line of the same marks, or to the end of the file.
      const body = [];
      for (k++; k < all.length && pay(k) && all[k].trimEnd() !== m[1]; k++) body.push(all[k]);
      if (!meter.over) k++;
      if (m[1] === '```') blocks.push({ type: 'code', value: body.join('\n') });
      else keep(m[1] === '"""' ? 'raw' : 'tagged', body.join('\n'));
    } else if ((m = LINE_AREA.exec(l))) {
      if (m[1] === '```') blocks.push({ type: 'code', value: m[2] });
      else keep(m[1] === '"""' ? 'raw' : 'tagged', m[2]);
      k++;
    } else if (QUOTE.test(l)) {
      const said = [];
      for (; k < all.length && pay(k) && QUOTE.test(all[k]) && !BLANK.test(all[k]); k++) said.push(all[k].trim());
      const content = flat(inline(said.join(' ')));
      if (content.length) blocks.push({ type: 'blockquote', content });
    } else if (ROW.test(l)) {
      const rows = [];
      const first = k;
      const head = ROW.exec(l)[1] === '||';
      for (; k < all.length && pay(k) && ROW.test(all[k]); k++) {
        const parts = cells(all[k]);
        if (!meter.spend(parts.length * CELL_WORK)) break;
        rows.push(parts.map((p) => flat(unblock(inline(p)))));
      }
      let width = 0;
      for (const r of rows) width = Math.max(width, r.length);
      const fill = (r) => r.concat(Array.from({ length: width - r.length }, () => []));
      if (!meter.spend(width * rows.length * CELL_WORK)) k = first;
      else if (width) blocks.push({ type: 'table', ...(head ? { head: fill(rows[0]) } : {}), rows: rows.slice(head ? 1 : 0).map(fill) });
    } else if (ITEM.test(l)) {
      const lists = [];
      const stack = [];
      const items = [];
      let cur = null;
      for (; k < all.length && pay(k); k++) {
        const s = all[k];
        if (BLANK.test(s)) {
          if (k + 1 < all.length && ITEM.test(all[k + 1]) && !TITLE.test(all[k + 1])) continue;
          break;
        }
        m = ITEM.exec(s);
        if (!m || TITLE.test(s) || RULE.test(s)) {
          // A line indented past its item goes on with it; any other line ends the lists.
          if (!cur || COMMENT.test(s) || (s.length - s.trimStart().length) <= cur.indent) break;
          cur.more.push(s.trim());
          continue;
        }
        let indent = m[1].length;
        const kind = m[2];
        if (BLANK.test(s.slice(m[0].length))) {
          // An empty item closes the list at its indent; the outermost one closed ends the lists.
          while (stack.length && stack.at(-1).indent >= indent) stack.pop();
          cur = null;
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
        items.push((cur = { item, indent, kind, words: s.slice(m[0].length).trim(), more: [] }));
      }
      for (const { item, kind, words, more } of items) {
        // A definition's term is strong, its definition the lines after it.
        const nodes = kind === ':' ? merge([{ type: 'strong', children: flat(unblock(inline(words))) }, ...(more.length ? [text(': '), ...flat(unblock(inline(more.join(' '))))] : [])]) : flat(unblock(inline([words, ...more].join(' '))));
        for (const n of nodes) item.push(n);
      }
      for (const list of lists) blocks.push(list);
    } else {
      const words = [l];
      for (k++; k < all.length && pay(k) && !BLANK.test(all[k]) && !(opens(all[k]) && !COMMENT.test(all[k])); k++) if (!COMMENT.test(all[k])) words.push(all[k]);
      paragraph(words.join(' '), blocks);
    }
  }

  const notices = [...kept].map(([kind, { line: at, path, count }]) => ({
    code: 'markup_kept_as_text',
    importer: 'txt2tags',
    path,
    line: at,
    kind,
    count,
    fix: `a txt2tags ${kind} area is passed to the target as written; its text is kept as plain text`,
  }));
  if (cut) notices.push(cut);
  const doc = importMeta({ ...(title ? { title } : {}), ...(Object.keys(meta).length ? { meta } : {}), blocks });
  return { doc, notices };
}
