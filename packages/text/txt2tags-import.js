// SPDX-License-Identifier: Apache-2.0
// fromTxt2tags: a txt2tags source (.t2t) as a doc. Read block by block:
//   the first three lines, unless the first is empty   the header: the doc's title, then author and date in meta
//   %!key: value                                       a setting, dropped with one notice per key
//   % at line start, %%% areas                         comments, dropped
//   = to ===== title =====, + numbered +, [label]      headings, the label after the closing signs their id
//   **b** //i// __u__ --s-- ``mono``                   strong, em, underline, strikethrough and code marks
//   ""raw"" ''tagged''                                  their words kept as text
//   [label url], bare http:// and www. addresses       links through safeUrl; a file out of the folder: words
//   [image.png]                                        an image through safeImageUrl, never read
//   - + : items                                        bullet, numbered and definition lists nested by
//                                                      indent; an empty item closes its list
//   - ""[ ]"" and - ""[X]"" items                       a checklist, when every item of its list has a box
//   | and || rows                                      a table, a first || row its head
//   ``` lines around an area, ``` text                 code
//   """ and ''' areas, """ text                        their lines kept as plain text, one notice each kind
//   a TAB at line start                                a quote
//   20 or more - = or _                                a divider
// Every line is charged to the import's work meter (import-work.js) before it is read, every inline run and
// table cell as it is read; where the work passes the budget the rest is one plain paragraph with the
// budget's notice. Each closer is searched for once from where the last search for it stopped.

import { MAX_VALUE_DEPTH } from '@portable-doc/validate';
import { importMeta } from './import-meta.js';
import { CELL_WORK, budgetNotice, meterFor } from './import-work.js';
import { safeImageUrl, safeUrl } from './util.js';

const text = (value) => ({ type: 'text', value });
const BLANK = /^[ \t]*$/;
const RULE = /^[ \t]*[-=_]{20,}[ \t]*$/;
const ITEM = /^([ \t]*)([-+:])[ \t]+(?=\S)/;
const CLOSE = /^([ \t]*)[-+:][ \t]*$/;
// The box toTxt2tags writes first in a checklist item, in "" raw marks so txt2tags shows it as written.
const BOX = /^""\[([ Xx])\]""(?:[ \t]+|$)/;
const ROW = /^[ \t]*\|\|?(?:[ \t]|$)/;
const AREA = /^(```|"""|'''|%%%)[ \t]*$/;
const ONE = /^(```|"""|''')[ \t]+(\S.*)$/;
const SETTING = /^%!\s*([A-Za-z]+)/;
const ANCHOR = /\[([\w-]+)\]$/;
const WEB = /(?:[a-z][a-z0-9+.-]{0,31}:\/\/|www\.)[^\s<>"'[\]{}|]+/iy;
const SCHEME = /^[a-z][a-z0-9+.-]*:/i;
const IMAGE = /\.(?:png|jpe?g|gif|svg|webp|avif|bmp)$/i;
const WORD = /[\p{L}\p{N}]/u;
const MARKS = { '*': 'strong', '/': 'em', _: 'underline', '-': 'strikethrough' };
const SIGNS = new Set(['*', '/', '_', '-', '`', '"', "'"]);
/** Percent-decode one layer of %XX escapes matching path resolution without throwing. */
const decodeOnce = (src) => src.replace(/%([0-9a-fA-F]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16)));
/** Whether a URL's raw or single-decoded path holds a `..` step, control character, or angle bracket. */
function hasDotDot(url) {
  if (typeof url !== 'string' || url !== url.trim()) return true;
  const cut = url.search(/[?#]/);
  const raw = cut < 0 ? url : url.slice(0, cut);
  const decoded = decodeOnce(raw);
  return /[\x00-\x1f\x7f<>]/.test(url) || /[\x00-\x1f\x7f<>]/.test(decoded) || raw.split(/[\\/]/).includes('..') || decoded.split(/[\\/]/).includes('..');
}
/** Whether a bare URL candidate (with its trimmed punctuation tail) holds a `..` step or unsafe chars. */
function badBare(raw, tail) {
  if (hasDotDot(raw)) return true;
  const dots = tail.match(/^\.+/)?.[0].length ?? 0;
  if (!dots || /[?#]/.test(raw)) return false;
  const last = decodeOnce(raw).split(/[\\/]/).at(-1);
  return (last === '.' && dots >= 1) || (last === '' && dots >= 2);
}
/** A path inside the text's folder: no scheme, not rooted, no `..` step (plain or percent-encoded). */
function inFolder(src) {
  if (typeof src !== 'string' || src !== src.trim() || /[\x00-\x1f\x7f<>]/.test(src)) return false;
  const cut = src.search(/[?#]/);
  const raw = cut < 0 ? src : src.slice(0, cut);
  const decoded = decodeOnce(raw);
  if (raw === '' || decoded === '' || /[\x00-\x1f\x7f<>]/.test(decoded)) return false;
  if (/^[/\\]/.test(raw) || /^[/\\]/.test(decoded)) return false;
  if (SCHEME.test(raw) || SCHEME.test(decoded)) return false;
  return !raw.split(/[\\/]/).includes('..') && !decoded.split(/[\\/]/).includes('..');
}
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
// Where only words can stand: an image is its alt, else its address.
const unblock = (nodes) => merge(nodes.map((n) => (n.type === 'file' ? text(n.block.alt ?? n.block.src) : n)));
function flat(nodes) {
  const out = unblock(nodes);
  if (out[0]?.type === 'text') out[0] = text(out[0].value.trimStart());
  if (out.at(-1)?.type === 'text') out[out.length - 1] = text(out.at(-1).value.trimEnd());
  return out.filter((n) => n.type !== 'text' || n.value !== '');
}

// A title line as { level, words, id }, or null: as many = (or +) at its end as at its start, 1 to 5.
function title(l) {
  const c = l[0];
  if (c !== '=' && c !== '+') return null;
  let n = 0;
  while (l[n] === c) n++;
  if (n > 5) return null;
  let s = l.trimEnd();
  const m = ANCHOR.exec(s);
  if (m) s = s.slice(0, m.index);
  let e = 0;
  while (e < s.length && s[s.length - 1 - e] === c) e++;
  if (e !== n || s.length <= 2 * n) return null;
  const words = s.slice(n, s.length - n).trim();
  return words ? { level: n, words, id: m?.[1] } : null;
}

// The cells of a table row after its leading | or ||: split at a run of | with space or tab about it.
function cellsOf(row) {
  const out = [];
  let from = 0;
  for (let i = 0; i < row.length; i++) {
    if (row[i] !== '|' || !/[ \t]/.test(row[i - 1] ?? ' ')) continue;
    let j = i;
    while (row[j] === '|') j++;
    if (j < row.length && !/[ \t]/.test(row[j])) {
      i = j - 1;
      continue;
    }
    out.push(row.slice(from, i));
    from = j;
    i = j - 1;
  }
  out.push(row.slice(from));
  if (out.length > 1 && !out.at(-1).trim()) out.pop();
  return out.map((c) => c.trim());
}

/** A txt2tags source as { doc, notices }. `limits`: the import's limits or its work meter. Never throws. */
export function fromTxt2tags(source, limits) {
  const meter = meterFor(limits);
  const all = (typeof source === 'string' ? source : '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split('\n');
  if (all.at(-1) === '') all.pop();
  const blocks = [];
  const meta = {};
  const ids = new Set();
  const kept = new Map();
  const own = (b) => blocks.push(b);
  const note = (kind) => {
    const seen = kept.get(kind);
    if (seen) seen.count++;
    else kept.set(kind, { line, path: `/blocks/${blocks.length}`, count: 1 });
  };
  let line = 1;

  // A link's address: a scheme or #anchor through safeUrl, www. as https, a file beside the text; null for
  // one that is no address at all, false for one refused.
  function address(t) {
    if (t.startsWith('#')) return t !== t.trim() || /[\x00-\x1f\x7f<>]/.test(t) ? false : safeUrl(t) ?? false;
    if (SCHEME.test(t)) {
      if (/^https?:/i.test(t) && (!/^https?:\/\//i.test(t) || hasDotDot(t))) return false;
      return t !== t.trim() || /[\x00-\x1f\x7f<>]/.test(t) ? false : safeUrl(t) ?? false;
    }
    if (/^www\./i.test(t)) {
      const url = `https://${t}`;
      return hasDotDot(url) ? false : safeUrl(url) ?? false;
    }
    if (!/[./]/.test(t)) return null;
    if (!inFolder(t)) return false;
    return safeUrl(t.startsWith('./') ? t : `./${t}`) ?? false;
  }
  const image = (t) => {
    const src = /^https?:\/\//i.test(t)
      ? hasDotDot(t) ? null : safeImageUrl(t)
      : inFolder(t) ? safeImageUrl(t.startsWith('.') && !t.startsWith('./') ? `./${t}` : t) : null;
    return src === null ? null : { type: 'file', block: { type: 'image', src } };
  };

  // Inline nodes of `s`; `linked` inside a link's words, where links and images are their words.
  function inline(s, linked = false, depth = 0) {
    if (!meter.spend(s.length + 1) || depth >= MAX_VALUE_DEPTH) return [text(s)];
    const found = new Map();
    // The first place from `from` on where the pair `m` closes, in `cache`: no space before it and no more of
    // its sign after it. Each caller's `from` only grows, so each closer is searched for once.
    const pair = (cache, m, from, skip) => {
      let at = cache.get(m);
      if (at === undefined || (at !== -1 && at < from)) {
        at = s.indexOf(m, from);
        for (;;) {
          if (at === -1) break;
          const end = skip ? linkEnd(m, at) : -1;
          if (end !== -1) at = s.indexOf(m, end + 1);
          else if (/\s/.test(s[at - 1]) || s[at + 2] === m[0] || (skip && m === '//' && schemeAt(at))) at = s.indexOf(m, at + 1);
          else break;
        }
        cache.set(m, at);
      }
      return at;
    };
    // Where each [label address] link of `s` starts and ends, found once, left to right as the run is read:
    // a ""raw"", ''tagged'' or ``code`` span first holds its [ and ]. A mark's closer inside a link is the
    // link's, so a mark around a link toTxt2tags writes closes after it, not in its address or words.
    let links = null;
    const ahead = new Map();
    const next = (ch, from) => {
      let at = ahead.get(ch);
      if (at === undefined || (at !== -1 && at < from)) ahead.set(ch, (at = s.indexOf(ch, from)));
      return at;
    };
    const findLinks = () => {
      links = [];
      if (linked) return;
      const spans = new Map();
      for (let k = 0; k < s.length; k++) {
        const ch = s[k];
        if ((ch === '"' || ch === "'" || ch === '`') && s[k + 1] === ch) {
          let run = 2;
          while (s[k + run] === ch) run++;
          if (run > 2 || /\s/.test(s[k + 2] ?? ' ')) {
            k += run - 1;
            continue;
          }
          const end = pair(spans, ch + ch, k + 2, false);
          k = end === -1 ? k + 1 : end + 1;
        } else if (ch === '[') {
          const c = next(']', k + 1);
          if (c === -1) break;
          const open = next('[', k + 1);
          if (open !== -1 && open < c) continue;
          const inner = s.slice(k + 1, c);
          const sp = Math.max(inner.lastIndexOf(' '), inner.lastIndexOf('\t'));
          if (sp < 0 || !inner.trim() || address(inner.slice(sp + 1)) === null) continue;
          links.push(k, c);
          k = c;
        }
      }
    };
    // The end of the link holding `at`, or -1; each mark's places only grow, so its cursor only moves on.
    const cursor = new Map();
    const linkEnd = (m, at) => {
      if (!links) findLinks();
      let k = cursor.get(m) ?? 0;
      while (k < links.length && links[k + 1] < at) k += 2;
      cursor.set(m, k);
      return k < links.length && links[k] < at ? links[k + 1] : -1;
    };
    // Whether the // at `at` is the one after a bare address's scheme, as in https://x: at most 33 signs back
    // and one ahead are read.
    const schemeAt = (at) => {
      if (s[at - 1] !== ':' || !/[^\s<>"'[\]{}|]/.test(s[at + 2] ?? ' ')) return false;
      let b = at - 1;
      while (b > 0 && at - b <= 33 && /[a-z0-9+.-]/i.test(s[b - 1])) b--;
      return /[a-z]/i.test(s[b] ?? '') && !WORD.test(s[b - 1] ?? '');
    };
    // The first place from `from` on where `m` closes; a mark's closer skips links and a bare address's ://,
    // a raw, tagged or code closer does not.
    const closer = (m, from) => {
      if (m.length === 2) return pair(found, m, from, !'"\'`'.includes(m[0]));
      let at = found.get(m);
      if (at === undefined || (at !== -1 && at < from)) found.set(m, (at = s.indexOf(m, from)));
      return at;
    };
    const out = [];
    let from = 0;
    let noWebUntil = 0;
    const put = (i, end, nodes) => {
      out.push(text(s.slice(from, i)));
      for (const n of nodes) out.push(n);
      from = end;
      return end - 1;
    };
    for (let i = 0; i < s.length; i++) {
      const c = s[i];
      if (SIGNS.has(c) && s[i + 1] === c) {
        let run = 2;
        while (s[i + run] === c) run++;
        if (run > 2 || (c === '/' && i < noWebUntil && s[i - 1] === ':') || /\s/.test(s[i + 2] ?? ' ')) {
          i += run - 1;
          continue;
        }
        const end = closer(c + c, i + 2);
        if (end === -1) {
          i += 1;
          continue;
        }
        const inner = s.slice(i + 2, end);
        let node;
        if (c === '`') node = { type: 'code', value: inner };
        else if (c === '"' || c === "'") node = text(inner);
        else node = { type: MARKS[c], children: flat(inline(inner, linked, depth + 1)) };
        i = put(i, end + 2, [node]);
      } else if (c === '[' && !linked) {
        const end = closer(']', i + 1);
        if (end === -1) continue;
        const inner = s.slice(i + 1, end);
        if (inner.includes('[') || !inner.trim()) continue;
        const sp = Math.max(inner.lastIndexOf(' '), inner.lastIndexOf('\t'));
        if (sp < 0) {
          const img = IMAGE.test(inner) ? image(inner) : null;
          if (img) i = put(i, end + 1, [img]);
          continue;
        }
        const label = inner.slice(0, sp).trim();
        const href = address(inner.slice(sp + 1));
        if (href === null) continue;
        const kids = label ? flat(inline(label, true, depth + 1)) : [text(inner.slice(sp + 1))];
        i = put(i, end + 1, href === false ? kids : [{ type: 'link', href, children: kids }]);
      } else if (!linked && i >= noWebUntil && /[a-z]/i.test(c) && !WORD.test(s[i - 1] ?? '')) {
        WEB.lastIndex = i;
        const m = WEB.exec(s);
        if (!m) continue;
        let url = m[0];
        while (url && '.,;:!?)'.includes(url.at(-1))) url = url.slice(0, -1);
        const tail = m[0].slice(url.length);
        const raw = /^www\./i.test(url) ? `https://${url}` : url;
        const href = !url || url.length <= Math.max(url.indexOf('://') + 3, 4) || badBare(raw, tail) ? null : safeUrl(raw);
        if (href !== null) i = put(i, i + url.length, [{ type: 'link', href, children: [text(url)] }]);
        else noWebUntil = i + m[0].length;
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
  // A comment line, true; a %!setting drawn a notice.
  const comment = (l) => {
    if (l[0] !== '%') return false;
    const m = SETTING.exec(l);
    if (m) note(`%!${m[1].toLowerCase()}`);
    return true;
  };
  const opens = (l) => RULE.test(l) || title(l) || ITEM.test(l) || ROW.test(l) || AREA.test(l) || ONE.test(l) || l[0] === '\t';
  // Lines from k on to a blank line or one that opens a block, joined; comments left out.
  const more = (k, first) => {
    const words = [first];
    for (; k < all.length && pay(k) && !BLANK.test(all[k]) && !opens(all[k]); k++) if (!comment(all[k])) words.push(all[k].trim());
    return [k, words.join(' ')];
  };

  let start = 0;
  if (all.length && !BLANK.test(all[0])) {
    pay(2);
    ['title', 'author', 'date'].forEach((key, i) => {
      const v = all[i]?.trim();
      if (v) meta[key] = v;
    });
    start = 3;
  }

  let cut = null;
  let cutAt = null;
  for (let k = start; k < all.length;) {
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
    if (BLANK.test(l) || (l[0] === '%' && !AREA.test(l) && comment(l))) {
      k++;
      continue;
    }
    if ((m = AREA.exec(l))) {
      // Closed by the same line again; with none, the area runs to the end, as txt2tags reads it.
      let c = k + 1;
      while (c < all.length && pay(c) && all[c].trimEnd() !== m[1]) c++;
      if (meter.over) continue;
      const body = all.slice(k + 1, c).join('\n');
      if (m[1] === '```') own({ type: 'code', value: body });
      else if (m[1] !== '%%%') {
        note(m[1]);
        if (body.trim()) own({ type: 'paragraph', content: [text(body)] });
      }
      k = c + 1;
    } else if ((m = ONE.exec(l))) {
      if (m[1] === '```') own({ type: 'code', value: m[2] });
      else {
        note(m[1]);
        own({ type: 'paragraph', content: [text(m[2])] });
      }
      k++;
    } else if (RULE.test(l)) {
      own({ type: 'divider' });
      k++;
    } else if ((m = title(l))) {
      const content = flat(inline(m.words));
      const id = m.id && !ids.has(m.id) ? m.id : null;
      if (id) ids.add(id);
      if (content.length) own({ type: 'heading', level: m.level, content, ...(id ? { id } : {}) });
      k++;
    } else if (ITEM.test(l)) {
      const lists = [];
      const stack = [];
      const items = [];
      for (; k < all.length && pay(k); k++) {
        const row = all[k];
        if (comment(row)) continue;
        if (BLANK.test(row)) {
          // One blank line keeps the list when an item follows it; two end it.
          if (k + 1 < all.length && (ITEM.test(all[k + 1]) || CLOSE.test(all[k + 1])) && !title(all[k + 1])) continue;
          break;
        }
        const shut = CLOSE.exec(row);
        if (shut) {
          while (stack.length && stack.at(-1).indent >= shut[1].length) stack.pop();
          if (stack.length) continue;
          k++;
          break;
        }
        m = ITEM.exec(row);
        if (!m || title(row)) {
          const last = items.at(-1);
          if ((opens(row) && row[0] !== '\t') || !(last.def || /^[ \t]/.test(row))) break;
          if (last.def) last.body = last.body ? `${last.body} ${row.trim()}` : row.trim();
          else last.words += ` ${row.trim()}`;
          continue;
        }
        let indent = m[1].length;
        const kind = m[2];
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
        items.push({ item, list: last.list, at: last.list.items.length - 1, words: row.slice(m[0].length), def: kind === ':', body: '' });
      }
      // A list whose every item opens with a box is a checklist: each box read off as the item's checked.
      const unboxed = new Set();
      for (const it of items) if (!(it.box = it.def ? null : BOX.exec(it.words))) unboxed.add(it.list);
      for (const it of items) {
        if (!it.box || unboxed.has(it.list)) continue;
        it.words = it.words.slice(it.box[0].length);
        const was = it.list.items[it.at];
        const checked = it.box[1] !== ' ';
        it.list.items[it.at] = Array.isArray(was) ? { content: was, checked } : Object.assign(was, { checked });
        it.list.task = true;
      }
      for (const { item, words, def, body } of items) {
        const head = flat(inline(words));
        const said = def && body ? flat(inline(body)) : [];
        const nodes = def ? merge([{ type: 'strong', children: head }, ...(said.length ? [text(': '), ...said] : [])]) : head;
        for (const n of nodes) item.push(n);
      }
      for (const list of lists) own(list);
    } else if (ROW.test(l)) {
      const rows = [];
      const first = k;
      for (; k < all.length && pay(k) && ROW.test(all[k]); k++) {
        const row = all[k].trimStart();
        const head = row.startsWith('||');
        const parts = cellsOf(row.slice(head ? 2 : 1));
        if (!meter.spend(parts.length * CELL_WORK)) break;
        rows.push({ head, cells: parts.map((p) => flat(inline(p))) });
      }
      let width = 0;
      for (const r of rows) width = Math.max(width, r.cells.length);
      if (!meter.spend(width * rows.length * CELL_WORK)) k = first;
      else if (rows.length) {
        const fill = (r) => r.cells.concat(Array.from({ length: width - r.cells.length }, () => []));
        const head = rows[0].head && rows.length > 1;
        own({ type: 'table', ...(head ? { head: fill(rows[0]) } : {}), rows: rows.slice(head ? 1 : 0).map(fill) });
      }
    } else if (l[0] === '\t') {
      const words = [];
      for (; k < all.length && pay(k) && all[k][0] === '\t' && !BLANK.test(all[k]) && !ITEM.test(all[k]); k++) words.push(all[k].trim());
      const content = flat(inline(words.join(' ')));
      if (content.length) own({ type: 'blockquote', content });
    } else {
      let words;
      [k, words] = more(k + 1, l.trim());
      paragraph(words);
    }
  }

  const notices = [...kept].map(([kind, { line: at, path, count }]) =>
    kind[0] === '%'
      ? { code: 'txt2tags_setting_dropped', importer: 'txt2tags', path, line: at, kind, count, fix: `${kind} sets how txt2tags converts; a doc has no place for it` }
      : { code: 'markup_kept_as_text', importer: 'txt2tags', path, line: at, kind, count, fix: `a ${kind} area is raw target markup with no doc form; its lines are kept as plain text` },
  );
  if (cut) {
    cut.path = `/blocks/${Math.max(0, blocks.indexOf(cutAt))}`;
    notices.push(cut);
  }
  const { title: name, ...rest } = meta;
  return { doc: importMeta({ ...(name ? { title: name } : {}), ...(Object.keys(rest).length ? { meta: rest } : {}), blocks }), notices };
}
