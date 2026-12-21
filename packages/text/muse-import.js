// SPDX-License-Identifier: Apache-2.0
// fromMuse: an Emacs Muse (or Amusewiki) .muse text as a doc. Read block by block:
//   #title #author #date #lang atop the text   the doc's title and meta; any other directive dropped, one notice
//   * to ***** at line start                   headings
//   *em* **strong** ***both*** _u_ =code=      marks, each opened after no letter and before no space
//   <code>…</code>                             code as written, no markup read in it; code runs side by side one run
//   [[url][words]] [[url]]                     links through safeUrl; a page name its doc beside this one (./slug.json)
//   [[x.png][alt]], bare image addresses       images through safeImageUrl, never read; out of the folder: words
//   " - a" " 1. a"                             lists, nested by the indent before the marker; " 3. a" starts at 3
//   term :: definition                         a list of strong terms, each with its definition
//   a || b, a | b, |+ caption +|               a table, a first || row its head; a caption makes it a figure
//   <example> <src lang="x"> <quote> <verse>   code with no language, code with that language, a quote, lines
//   <quote> … — name </quote>                  a quote whose last paragraph "— name" is its cite
//   <literal> <lisp>                           their bodies kept as plain text, never run
//   [1] marks, [1] words at line start         the doc's notes, the markers numbered to match
//   ----                                       a divider
// Any other Muse tag (<center>, <em>, …) keeps its words with one notice per tag name; other <…> stays text.
// Every line is charged to the import's work meter (import-work.js) before it is read, every inline run and
// table cell as it is read; where the work passes the budget the rest is one plain paragraph with the
// budget's notice. Each closer is searched for once from where the last search for it stopped.

import { MAX_VALUE_DEPTH } from '@portable-doc/validate';
import { renumberMarkers } from './footnote-import.js';
import { slug } from './heading-anchors.js';
import { importMeta } from './import-meta.js';
import { CELL_WORK, budgetNotice, meterFor } from './import-work.js';
import { safeImageUrl, safeUrl } from './util.js';

const text = (value) => ({ type: 'text', value });
const BLANK = /^[ \t]*$/;
const DIRECTIVE = /^#([A-Za-z]+)(?:[ \t]+(.*))?$/;
const META = { title: 'title', author: 'author', date: 'date', lang: 'lang' };
const HEADING = /^(\*{1,5})[ \t]+(?=\S)/;
const ITEM = /^([ \t]*)(-|\d+\.)[ \t]+/;
const ROW = /[^ \t][ \t]+\|{1,3}[ \t]+[^ \t]/;
const CAPTION = /^[ \t]*\|\+(.*)\+\|[ \t]*$/;
const RULE = /^-{4,}[ \t]*$/;
const NOTE = /^\[(\d{1,4})\][ \t]+/;
const BLOCK = /^[ \t]*<(example|src|quote|verse|literal|lisp)(?=[ \t>])([^<>]*)>(.*)$/;
const TAG = /<(\/?)([a-z]+)(?:[ \t][^<>\n]*)?\/?>/y;
const TAGS = new Set(['br', 'center', 'cite', 'class', 'code', 'comment', 'contents', 'del', 'div', 'em', 'example', 'lisp', 'literal', 'markup', 'quote', 'right', 'src', 'strong', 'sub', 'sup', 'verbatim', 'verse']);
const RAW = { code: 'code', verbatim: 'text', literal: 'text', lisp: 'text' };
const RAW_OPEN = /<(code|verbatim|literal|lisp)(?:[ \t][^<>\n]*)?\/?>/g;
const WEB = /https?:\/\/[^\s<>"'[\]{}|]+/y;
const IMAGE = /\.(?:png|jpe?g|gif|svg|webp|avif)$/i;
const WORD = /[\p{L}\p{N}]/u;
const MARKS = { 1: 'em', 2: 'strong', 3: 'strong' };
// A path that leaves the text's folder: a .. step, or led by / or \.
const OUTSIDE = /^[/\\]|(?:^|[/\\])\.\.(?:[/\\]|$)/;
// The most lists built one in another; a deeper item is an item of the last one.
const MOST_LISTS = 8;

function merge(nodes) {
  const out = [];
  for (const n of nodes) {
    if (n.type === 'text' && !n.marks && out.at(-1)?.type === 'text' && !out.at(-1).marks) out.at(-1).value += n.value;
    // Code runs side by side are one run: <code>a<</code><code>/b></code> is the code a</b>.
    else if (n.type === 'code' && out.at(-1)?.type === 'code') out.at(-1).value += n.value;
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
const plain = (nodes) => nodes.map((n) => (n.type === 'text' || n.type === 'code' ? n.value : plain(n.children ?? []))).join('');

/** A Muse text as { doc, notices }. `limits`: the import's limits or its work meter. Never throws. */
export function fromMuse(muse, limits) {
  const meter = meterFor(limits);
  const all = (typeof muse === 'string' ? muse : '').replace(/^﻿/, '').replace(/\r\n?/g, '\n').split('\n');
  if (all.at(-1) === '') all.pop();
  const blocks = [];
  const meta = {};
  const notes = [];
  const numbers = new Map();
  const kept = new Map();
  const own = (b) => blocks.push(b);
  // While a read may be undone, the kinds it noted, so undoing takes them back.
  let trial = null;
  const note = (kind) => {
    trial?.push(kind);
    const seen = kept.get(kind);
    if (seen) seen.count++;
    else kept.set(kind, { line, path: `/blocks/${blocks.length}`, count: 1 });
  };
  let line = 1;

  // A link's address: a scheme or #anchor through safeUrl, a file beside the text, a page name its doc.
  function address(t) {
    if (/^[a-z][a-z0-9+.-]*:/i.test(t) || t.startsWith('#')) return safeUrl(t);
    if (OUTSIDE.test(t)) return null;
    const hash = t.indexOf('#');
    const name = hash < 0 ? t : t.slice(0, hash);
    const part = hash < 0 ? '' : `#${slug(t.slice(hash + 1))}`;
    if (name.includes('.')) return safeUrl(`./${name.replace(/\s/g, '%20')}${part}`);
    return slug(name) ? safeUrl(`./${slug(name)}.json${part.length > 1 ? part : ''}`) : null;
  }
  const image = (t, alt) => {
    const src = OUTSIDE.test(t) || (/^[a-z][a-z0-9+.-]*:/i.test(t) && !/^https?:/i.test(t)) ? null : safeImageUrl(t);
    return src === null ? null : { type: 'file', block: { type: 'image', src, ...(alt ? { alt } : {}) } };
  };

  // Inline nodes of `s`; `linked` inside a link's words, where links and images are their words.
  function inline(s, linked = false, depth = 0) {
    if (!meter.spend(s.length + 1) || depth >= MAX_VALUE_DEPTH) return [text(s)];
    const found = new Map();
    // Where each <code>, <verbatim>, <literal> or <lisp> run stands, start to past its closing tag: Muse
    // reads these before marks, so no mark closes inside one. One pass, each closing tag searched for
    // once from where the last search for it stopped.
    const starts = [];
    const ends = [];
    const shuts = new Map();
    RAW_OPEN.lastIndex = 0;
    for (let r; (r = RAW_OPEN.exec(s));) {
      const shut = `</${r[1]}>`;
      let c = shuts.get(shut);
      if (c === undefined || (c !== -1 && c < RAW_OPEN.lastIndex)) shuts.set(shut, (c = s.indexOf(shut, RAW_OPEN.lastIndex)));
      if (c === -1) continue;
      starts.push(r.index);
      ends.push(c + shut.length);
      RAW_OPEN.lastIndex = c + shut.length;
    }
    // Past the end of the raw run `at` is in, or -1 where it is in none. Each closer `m` asks with an `at`
    // that only grows, so its cursor only steps forward over the runs: one walk over them per closer.
    const cursors = new Map();
    const rawEnd = (m, at) => {
      let r = cursors.get(m) ?? 0;
      while (r < starts.length && ends[r] <= at) r++;
      cursors.set(m, r);
      return r < starts.length && starts[r] <= at ? ends[r] : -1;
    };
    // The first place from `from` on where the run `m` closes, never inside a raw run: a link's ]] that
    // a <verbatim> holds is its words. A mark's closer also has no space before it, no more of its sign
    // about it. `from` only grows, so each closer is searched for once.
    const closer = (m, from) => {
      let at = found.get(m);
      if (at === undefined || (at !== -1 && at < from)) {
        at = s.indexOf(m, from);
        const mark = /^[*_=]+$/.test(m);
        if (mark || m === ']]') {
          while (at !== -1) {
            const past = rawEnd(m, at);
            if (past !== -1) at = s.indexOf(m, past);
            else if (mark && (/\s/.test(s[at - 1]) || s[at - 1] === m[0] || s[at + m.length] === m[0])) at = s.indexOf(m, at + 1);
            else break;
          }
        }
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
      const canOpen = !WORD.test(s[i - 1] ?? '') && !/\s/.test(s[i + 1] ?? ' ');
      if (c === '*' || c === '_' || c === '=') {
        let run = 1;
        while (s[i + run] === c) run++;
        if (!canOpen || (c === '*' ? run > 3 : run > 1) || /\s/.test(s[i + run] ?? ' ')) {
          i += run - 1;
          continue;
        }
        const end = closer(c.repeat(run), i + run);
        if (end === -1) {
          i += run - 1;
          continue;
        }
        const inner = s.slice(i + run, end);
        let nodes;
        if (c === '=') nodes = [{ type: 'code', value: inner }];
        else {
          const kids = flat(inline(inner, linked, depth + 1));
          nodes = [{ type: c === '_' ? 'underline' : MARKS[run], children: run === 3 ? [{ type: 'em', children: kids }] : kids }];
        }
        i = put(i, end + run, nodes);
      } else if (s.startsWith('[[', i)) {
        const end = closer(']]', i + 2);
        if (end === -1) continue;
        const inner = s.slice(i + 2, end);
        const bar = inner.indexOf('][');
        const target = (bar < 0 ? inner : inner.slice(0, bar)).trim();
        const words = bar < 0 ? '' : inner.slice(bar + 2);
        const kids = words.trim() ? flat(inline(words, true, depth + 1)) : [text(target)];
        const img = !linked && IMAGE.test(target) ? image(target, plain(kids).trim() === target ? '' : plain(kids).trim()) : null;
        const href = linked || img ? null : address(target);
        i = put(i, end + 2, img ? [img] : href === null ? kids : [{ type: 'link', href, children: kids }]);
      } else if (c === '<') {
        TAG.lastIndex = i;
        const m = TAG.exec(s);
        if (!m || !TAGS.has(m[2])) continue;
        const name = m[2];
        const shut = !m[1] && RAW[name] ? closer(`</${name}>`, TAG.lastIndex) : -1;
        if (name !== 'code' && name !== 'br' && name !== 'verbatim') note(`<${name}>`);
        if (shut !== -1) i = put(i, shut + name.length + 3, [{ type: RAW[name], value: s.slice(TAG.lastIndex, shut) }]);
        else i = put(i, TAG.lastIndex, name === 'br' ? [text('\n')] : []);
      } else if (c === 'h' && !linked && !WORD.test(s[i - 1] ?? '')) {
        WEB.lastIndex = i;
        const m = WEB.exec(s);
        let url = m ? m[0] : '';
        while (url && '.,;:!?)'.includes(url.at(-1))) url = url.slice(0, -1);
        if (url.length <= url.indexOf('://') + 3) continue;
        const img = IMAGE.test(url) ? image(url, '') : null;
        const href = img ? null : safeUrl(url);
        if (img || href !== null) i = put(i, i + url.length, [img ?? { type: 'link', href, children: [text(url)] }]);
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
  const term = (l) => {
    const at = l.indexOf(' ::');
    return at > 0 && /^[ \t]*\S/.test(l) && /^(?:[ \t]|$)/.test(l.slice(at + 3)) ? at : -1;
  };
  const opens = (l) => HEADING.test(l) || RULE.test(l) || ITEM.test(l) || ROW.test(l) || CAPTION.test(l) || BLOCK.test(l) || NOTE.test(l) || term(l) > 0;
  // Lines from k on to a blank line or one that opens a block, joined.
  const more = (k, first) => {
    const words = [first];
    for (; k < all.length && pay(k) && !BLANK.test(all[k]) && !opens(all[k]); k++) words.push(all[k].trim());
    return [k, words.join(' ')];
  };

  let cut = null;
  let cutAt = null;
  const noClose = new Set();
  let top = true;
  for (let k = 0; k < all.length;) {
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
    if (top && (m = DIRECTIVE.exec(l))) {
      const key = m[1].toLowerCase();
      if (Object.hasOwn(META, key) && m[2]?.trim()) meta[META[key]] = m[2].trim();
      else note(`#${key}`);
      k++;
      continue;
    }
    if (BLANK.test(l)) {
      k++;
      continue;
    }
    top = false;
    if ((m = BLOCK.exec(l)) && !noClose.has(m[1])) {
      // Closed by </name>, on this line or a later one; with none to the end, no later <name> is either.
      const [, name, attrs, rest] = m;
      const shut = `</${name}>`;
      let c = k;
      const got = [rest];
      if (!rest.includes(shut)) while (++c < all.length && pay(c) && !all[c].includes(shut)) got.push(all[c]);
      if (c >= all.length || meter.over) {
        if (c >= all.length) noClose.add(name);
        continue;
      }
      if (c > k) got.push(all[c]);
      let body = got.join('\n');
      const after = body.slice(body.indexOf(shut) + shut.length).trim();
      body = body.slice(0, body.indexOf(shut)).replace(/^[ \t]*\n/, '').replace(/\n[ \t]*$/, '');
      const lang = name === 'src' ? /lang="([\w+-]+)"/.exec(attrs)?.[1] : null;
      if (name === 'example' || name === 'src') own({ type: 'code', value: body, ...(lang ? { lang } : {}) });
      else if (name === 'quote') {
        // toMuse writes a quote's source as its last paragraph, "— name": with words before it, that is its cite.
        const paras = body.split(/\n[ \t]*\n/).map((p) => p.trim()).filter(Boolean);
        // Read once as a trial; when it is no cite, its work and notices are undone, so the quote reads as one run.
        let cite = '';
        if (paras.length > 1 && paras.at(-1).startsWith('\u2014 ')) {
          const before = meter.mark();
          trial = [];
          const said = flat(inline(paras.at(-1).replace(/\s+/g, ' ')));
          // Past the budget inline gives its words unread, so they are no cite.
          if (!meter.over && said.length === 1 && said[0].type === 'text' && said[0].value.startsWith('\u2014 ')) cite = said[0].value.slice(2).trim();
          if (cite) paras.pop();
          else {
            meter.undo(before);
            for (const kind of trial) if (--kept.get(kind).count === 0) kept.delete(kind);
          }
          trial = null;
        }
        const content = flat(inline(paras.join(' ').replace(/\s+/g, ' ')));
        if (content.length || cite) own({ type: 'blockquote', content, ...(cite ? { cite } : {}) });
      } else if (name === 'verse') paragraph(body.split('\n').map((v) => v.trim()).join('\n'));
      else if (body.trim()) own({ type: 'paragraph', content: [text(body.trim())] });
      if (after) paragraph(after);
      k = c + 1;
    } else if ((m = HEADING.exec(l))) {
      const content = flat(inline(l.slice(m[0].length)));
      if (content.length) own({ type: 'heading', level: m[1].length, content });
      k++;
    } else if (RULE.test(l)) {
      own({ type: 'divider' });
      k++;
    } else if ((m = NOTE.exec(l))) {
      let words;
      [k, words] = more(k + 1, l.slice(m[0].length));
      notes.push({ text: plain(unblock(inline(words))).trim() });
      if (!numbers.has(m[1])) numbers.set(m[1], notes.length);
    } else if (ITEM.test(l)) {
      const lists = [];
      const stack = [];
      const items = [];
      for (; k < all.length && pay(k); k++) {
        m = ITEM.exec(all[k]);
        if (!m) {
          if (BLANK.test(all[k]) || opens(all[k]) || !/^[ \t]/.test(all[k])) break;
          items.at(-1).words += ` ${all[k].trim()}`;
          continue;
        }
        let indent = m[1].length;
        const ordered = m[2] !== '-';
        while (stack.length && stack.at(-1).indent > indent) stack.pop();
        if (stack.length >= MOST_LISTS && stack.at(-1).indent < indent) indent = stack.at(-1).indent;
        let last = stack.at(-1);
        if (!last || last.indent < indent || last.list.ordered !== ordered) {
          // An ordered list starts at its first item's number, as toMuse writes a list's start.
          const start = ordered ? Number(m[2].slice(0, -1)) : 1;
          const list = { type: 'list', ordered, ...(start !== 1 && Number.isSafeInteger(start) ? { start } : {}), items: [] };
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
    } else if (term(l) > 0) {
      // Each term strong, then its definition: the words after :: and the lines under it.
      const items = [];
      while (k < all.length && pay(k) && term(all[k]) > 0) {
        const at = term(all[k]);
        const head = flat(inline(all[k].slice(0, at)));
        let words;
        [k, words] = more(k + 1, all[k].slice(at + 3).trim());
        const said = flat(unblock(inline(words)));
        items.push(merge([{ type: 'strong', children: head }, ...(said.length ? [text(': '), ...said] : [])]));
      }
      own({ type: 'list', ordered: false, items });
    } else if (ROW.test(l) || CAPTION.test(l)) {
      const rows = [];
      let caption;
      const first = k;
      for (; k < all.length && pay(k) && (ROW.test(all[k]) || CAPTION.test(all[k])); k++) {
        if ((m = CAPTION.exec(all[k]))) {
          caption = m[1].trim();
          continue;
        }
        const parts = all[k].trim().split(/[ \t]+\|{1,3}[ \t]+/);
        if (!meter.spend(parts.length * CELL_WORK)) break;
        rows.push({ head: / \|\|(?!\|) /.test(all[k].replace(/\t/g, ' ')), cells: parts.map((p) => flat(inline(p))) });
      }
      let width = 0;
      for (const r of rows) width = Math.max(width, r.cells.length);
      if (!meter.spend(width * rows.length * CELL_WORK)) k = first;
      else if (rows.length) {
        const fill = (r) => r.cells.concat(Array.from({ length: width - r.cells.length }, () => []));
        const head = rows[0].head && rows.length > 1;
        const table = { type: 'table', ...(head ? { head: fill(rows[0]) } : {}), rows: rows.slice(head ? 1 : 0).map(fill) };
        own(caption ? { type: 'figure', caption, child: table } : table);
      }
    } else {
      let words;
      [k, words] = more(k + 1, l.trim());
      paragraph(words);
    }
  }

  const renumber = new Map([...numbers].filter(([n, at]) => Number(n) !== at).map(([n, at]) => [Number(n), at]));
  if (renumber.size) renumberMarkers(blocks, renumber);
  if (notes.length) own({ type: 'footnote', notes });
  const notices = [...kept].map(([kind, { line: at, path, count }]) =>
    kind[0] === '#'
      ? { code: 'muse_directive_dropped', importer: 'muse', path, line: at, kind, count, fix: `${kind} has no doc form; only #title, #author, #date and #lang are read` }
      : { code: 'markup_kept_as_text', importer: 'muse', path, line: at, kind, count, fix: `${kind} is a Muse tag with no doc form; its words are kept` },
  );
  if (cut) {
    cut.path = `/blocks/${Math.max(0, blocks.indexOf(cutAt))}`;
    notices.push(cut);
  }
  const { title, ...rest } = meta;
  return { doc: importMeta({ ...(title ? { title } : {}), ...(Object.keys(rest).length ? { meta: rest } : {}), blocks }), notices };
}
