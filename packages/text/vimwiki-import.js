// SPDX-License-Identifier: Apache-2.0
// fromVimwiki: a VimWiki page (default syntax) as a doc. Read block by block:
//   %title Words  %date d  %nohtml %template  the doc's title and date; %nohtml and %template left out
//   :tag:other:                               a line of tags: the doc's meta.tags
//   = to ====== with the same run closing     headings; with no %title, a lone first level 1 of plain words is the title
//   *bold* _italic_ ~~strike~~ `code` ^sup^ ,,sub,,   marks
//   [[page]] [[page|words]] [[dir/page]] [[#anchor]]  links: a page its doc beside this one (./slug.json), an
//                                             address through safeUrl; out of the folder: words; never fetched
//   http:// and https:// addresses            links, the sentence's stop left out
//   <br> <br/> <br />                         a line break (a \n in the words); at a line's end, no space after it
//   {{src}} {{src|alt}}                       images through safeImageUrl, never read; out of the folder: words
//   - * # 1. 1) items, nested by indent       lists; [ ] [.] [o] [O] [X] boxes a checklist, only [X] done
//   term:: definition, :: more                a list of a bold term and its definition
//   | a | b |, |---|---|                       table rows; a row before a |---| line the head
//   {{{lang ... }}}                           a code block with its language
//   > words, or a line indented 4 or more     a quote; a last quoted line "— name" after a blank line its cite
//   ----                                      a divider
// Every line is charged to the import's work meter (import-work.js) before it is read, every inline run and
// table cell as it is read; where the work passes the budget the rest is one plain paragraph with the
// budget's notice. Each closer is searched for once from where the last search for it stopped; a mark's
// closer inside a `code`, {{{code}}}, [[link]] or {{image}} span never ends the mark.
// A table row splits at the | outside those spans, so a | in `code`, as toVimwiki writes one, stays in its cell.

import { MAX_VALUE_DEPTH } from '@portable-doc/validate';
import { slug } from './heading-anchors.js';
import { importMeta } from './import-meta.js';
import { CELL_WORK, budgetNotice, meterFor } from './import-work.js';
import { safeImageUrl, safeUrl } from './util.js';

const text = (value) => ({ type: 'text', value });
const BLANK = /^[ \t]*$/;
const ITEM = /^([ \t]*)([-*#]|\d+[.)])[ \t]+(?:\[([ .oOX])\](?:[ \t]+|$))?/;
const ROW = /^[ \t]*\|/;
const HEAD_RULE = /^[ \t]*\|[-|:+ \t]*$/;
const RULE = /^-{4,}[ \t]*$/;
const TAGS = /^[ \t]*:(?:[^:\s]+:)+[ \t]*$/;
const SETTING = /^%(title|date|nohtml|template)(?:[ \t]+(.*))?$/;
const QUOTE = /^(?:[ \t]*>[ \t]?| {4,}|\t)/;
// An address ends at a ` too: no address holds one as written, so `code` written right after it stays code.
const WEB = /https?:\/\/[^\s<>"'`[\]{}|]+/y;
const WORD = /[\p{L}\p{N}]/u;
// A line break as toVimwiki writes one; the spaces after it are the words', kept.
const BR = /<br[ \t]*\/?>/iy;
const BR_ALONE = /^<br[ \t]*\/?>$/i;
// Whether a line ends in a <br>, its last spaces aside: the line after it then follows the break with no space.
function breakEnds(l) {
  let end = l.length;
  while (end > 0 && (l[end - 1] === ' ' || l[end - 1] === '\t')) end--;
  const at = l.lastIndexOf('<', end - 1);
  return at !== -1 && BR_ALONE.test(l.slice(at, end));
}
// A block's lines as one run of words: joined by a space, but right after a line's last <br>, its last spaces cut.
function joinLines(lines) {
  const out = [];
  for (const l of lines) {
    if (out.length) {
      const last = out[out.length - 1];
      if (!breakEnds(last)) out.push(' ');
      else {
        let end = last.length;
        while (end > 0 && (last[end - 1] === ' ' || last[end - 1] === '\t')) end--;
        out[out.length - 1] = last.slice(0, end);
      }
    }
    out.push(l);
  }
  return out.join('');
}
// Spaces at a run's edges, cut; a \n there is a line break the doc holds, so it stays.
const cuttable = (c) => c !== '\n' && /\s/.test(c);
function trimEdges(v, start, end) {
  let a = 0;
  let b = v.length;
  if (start) while (a < b && cuttable(v[a])) a++;
  if (end) while (b > a && cuttable(v[b - 1])) b--;
  return v.slice(a, b);
}
// Marks that open only after a non-word and close before one: *bold* and _italic_, never snake_case.
const MARKS = { '*': ['*', 'strong'], _: ['_', 'em'], '~~': ['~~', 'strikethrough'], '^': ['^', 'sup'], ',,': [',,', 'sub'] };
// A path that leaves the page's folder: a .. step, or led by / or \.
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
  if (out[0]?.type === 'text' && !out[0].marks) out[0] = text(trimEdges(out[0].value, true, false));
  if (out.at(-1)?.type === 'text' && !out.at(-1).marks) out[out.length - 1] = text(trimEdges(out.at(-1).value, false, true));
  return out.filter((n) => n.type !== 'text' || n.value !== '');
}
const plain = (nodes) => nodes.map((n) => (n.type === 'text' || n.type === 'code' ? n.value : plain(n.children ?? []))).join('');
function urlEnd(url) {
  let end = url.length;
  while (end > 0 && '.,;:!?'.includes(url[end - 1])) end--;
  if (url[end - 1] === ')' && !url.slice(0, end).includes('(')) end--;
  return url.slice(0, end);
}

// A link's address: a scheme through safeUrl, #anchor in this doc, a page (dir/page#anchor) its doc beside this one.
function address(target) {
  const t = target.trim();
  if (/^[a-z][a-z0-9+.-]*:/i.test(t)) return safeUrl(t);
  if (OUTSIDE.test(t)) return null;
  const hash = t.indexOf('#');
  const part = hash < 0 ? '' : slug(t.slice(hash + 1));
  const path = (hash < 0 ? t : t.slice(0, hash)).split('/').map((p) => slug(p)).filter(Boolean).join('/');
  if (path === '') return hash === 0 && part ? safeUrl(`#${part}`) : null;
  return safeUrl(`./${path}.json${part ? `#${part}` : ''}`);
}
function image(target, alt) {
  const t = target.trim();
  const src = OUTSIDE.test(t) ? null : safeImageUrl(t);
  return src === null || src.startsWith('#') ? null : { type: 'image', src, ...(alt ? { alt } : {}) };
}

/** A VimWiki page as { doc, notices }. `limits`: the import's limits or its work meter. Never throws. */
export function fromVimwiki(wiki, limits) {
  const meter = meterFor(limits);
  const all = (typeof wiki === 'string' ? wiki : '').replace(/^﻿/, '').replace(/\r\n?/g, '\n').split('\n');
  if (all.at(-1) === '') all.pop();
  const blocks = [];
  const own = (b) => blocks.push(b);
  const meta = {};
  const tags = [];
  let title;

  // Inline nodes of `s`; `linked` inside a link's words, where links and images are their words.
  function inline(s, linked = false, depth = 0) {
    if (!meter.spend(s.length + 1) || depth >= MAX_VALUE_DEPTH) return [text(s)];
    // Where a place inside a `code`, {{{code}}}, [[link]] or {{image}} span ends that span, else 0.
    const inside = new Int32Array(s.length + 1);
    // The first place from `from` on where `m` closes: a mark never in a span, * and _ not after a space nor before a word. `from` only grows.
    const searcher = () => {
      const found = new Map();
      return (m, from) => {
        let at = found.get(m);
        if (at === undefined || (at !== -1 && at < from)) {
          at = s.indexOf(m, from);
          if (MARKS[m]) {
            while (at !== -1 && (inside[at] > at || ((m === '*' || m === '_') && (/\s/.test(s[at - 1]) || WORD.test(s[at + 1] ?? ''))))) at = s.indexOf(m, Math.max(at + 1, inside[at]));
          }
          found.set(m, at);
        }
        return at;
      };
    };
    // The spans, found as the loop below finds them, so a mark's closer in one never ends the mark.
    const ahead = searcher();
    for (let i = 0; i < s.length; i++) {
      const two = s.slice(i, i + 2);
      let end = -1;
      if (s.startsWith('{{{', i)) {
        const at = ahead('}}}', i + 3);
        if (at === -1) i += 2;
        else end = at + 3;
      } else if (s[i] === '`') {
        const at = ahead('`', i + 1);
        if (at > i + 1) end = at + 1;
      } else if (two === '[[' || two === '{{') {
        const at = ahead(two === '[[' ? ']]' : '}}', i + 2);
        if (at !== -1) end = at + 2;
      }
      if (end === -1) continue;
      for (let j = i + 1; j < end; j++) inside[j] = end;
      i = end - 1;
    }
    const closer = searcher();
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
      const mark = MARKS[two] ? two : MARKS[c] && c !== ',' && c !== '~' ? c : null;
      if (s.startsWith('{{{', i)) {
        const end = closer('}}}', i + 3);
        if (end === -1) {
          i += 2;
          continue;
        }
        i = put(i, end + 3, [{ type: 'code', value: s.slice(i + 3, end) }]);
      } else if (c === '`') {
        const end = closer('`', i + 1);
        if (end > i + 1) i = put(i, end + 1, [{ type: 'code', value: s.slice(i + 1, end) }]);
      } else if (two === '[[' || two === '{{') {
        const end = closer(two === '[[' ? ']]' : '}}', i + 2);
        if (end === -1) continue;
        const inner = s.slice(i + 2, end);
        const bar = inner.indexOf('|');
        const target = (bar < 0 ? inner : inner.slice(0, bar)).trim();
        const words = bar < 0 ? '' : inner.slice(bar + 1).split('|')[0];
        let nodes;
        if (two === '{{') {
          const alt = plain(unblock(inline(words, true, depth + 1))).trim();
          const img = linked ? null : image(target, alt);
          nodes = [img ? { type: 'file', block: img } : text(alt || target)];
        } else {
          const kids = words.trim() ? flat(inline(words, true, depth + 1)) : [text(target)];
          const href = linked ? null : address(target);
          nodes = href === null ? kids : [{ type: 'link', href, children: kids }];
        }
        i = put(i, end + 2, nodes);
      } else if (mark && (mark.length === 2 || !(mark === '*' || mark === '_') || !WORD.test(s[i - 1] ?? ''))) {
        const [shut, type] = MARKS[mark];
        if (/\s/.test(s[i + mark.length] ?? ' ')) continue;
        const end = closer(shut, i + mark.length);
        if (end === -1 || end === i + mark.length) continue;
        const kids = flat(inline(s.slice(i + mark.length, end), linked, depth + 1));
        const nodes = type === 'sup' || type === 'sub' ? [{ type: 'text', value: plain(unblock(kids)), marks: [type] }] : [{ type, children: unblock(kids) }];
        i = put(i, end + shut.length, nodes);
      } else if (c === '<' && ((BR.lastIndex = i), BR.test(s))) {
        i = put(i, BR.lastIndex, [text('\n')]);
      } else if (c === 'h' && !linked && !WORD.test(s[i - 1] ?? '')) {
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
    const body = l.trim();
    let n = 0;
    while (body[n] === '=' && n < 7) n++;
    const end = body.length - n;
    if (n < 1 || n > 6 || end <= n || body.slice(end) !== '='.repeat(n) || body[end - 1] === '=' || body[n] === '=') return null;
    if (!/[ \t]/.test(body[n]) || !/[ \t]/.test(body[end - 1])) return null;
    return { level: n, words: body.slice(n, end).trim() };
  };
  const fence = (l) => l.trimStart().startsWith('{{{') && !l.includes('}}}');
  // `term:: words` or `:: words`: where the :: stands, else -1.
  const define = (l) => {
    const at = l.indexOf('::');
    return at >= 0 && l[at - 1] !== ':' && /^(?:[ \t]|$)/.test(l.slice(at + 2, at + 3)) ? at : -1;
  };
  const opens = (l) => heading(l) || ROW.test(l) || RULE.test(l) || fence(l) || ITEM.test(l) || TAGS.test(l) || SETTING.test(l) || define(l) >= 0;
  // A table row's cells, split at the | outside `code`, {{{code}}}, [[ ]] and {{ }}, the spans inline reads, found as it finds them.
  function cells(row) {
    const s = row.trim().slice(1);
    const parts = [];
    const ends = new Map();
    const end = (m, from) => {
      let at = ends.get(m);
      if (at === undefined || (at !== -1 && at < from)) ends.set(m, (at = s.indexOf(m, from)));
      return at;
    };
    let start = 0;
    for (let i = 0; i < s.length; i++) {
      const two = s.slice(i, i + 2);
      if (s.startsWith('{{{', i)) {
        const at = end('}}}', i + 3);
        i = at === -1 ? i + 2 : at + 2;
      } else if (s[i] === '`') {
        const at = end('`', i + 1);
        if (at > i + 1) i = at;
      } else if (two === '[[' || two === '{{') {
        const at = end(two === '[[' ? ']]' : '}}', i + 2);
        if (at !== -1) i = at + 1;
      } else if (s[i] === '|') {
        parts.push(s.slice(start, i));
        start = i + 1;
      }
    }
    if (s.slice(start).trim() !== '') parts.push(s.slice(start));
    return parts;
  }

  let cut = null;
  let cutAt = null;
  let noClose = false;
  for (let k = 0; k < all.length;) {
    if (!pay(k)) {
      const words = all.slice(k).join(' ').replace(/\s+/g, ' ').trim();
      if (words) own({ type: 'paragraph', content: [text(words)] });
      cutAt = blocks.at(-1);
      cut = budgetNotice(meter, '', k + 1, all.length - k);
      break;
    }
    const l = all[k];
    let h;
    let m;
    if (BLANK.test(l)) k++;
    else if ((m = SETTING.exec(l.trimEnd()))) {
      const value = (m[2] ?? '').trim();
      if (m[1] === 'title' && value) title = value;
      else if (m[1] === 'date' && value) meta.date = value;
      k++;
    } else if (TAGS.test(l)) {
      for (const tag of l.trim().slice(1, -1).split(':')) if (!tags.includes(tag)) tags.push(tag);
      k++;
    } else if (fence(l) && !noClose) {
      // Closed by a line of }}}; with none to the end, no later {{{ line opens a block either.
      let c = k + 1;
      while (c < all.length && pay(c) && all[c].trim() !== '}}}') c++;
      if (c >= all.length || meter.over) {
        if (c >= all.length) noClose = true;
        continue;
      }
      // {{{python, or {{{class="brush: python", names the language.
      const after = l.trimStart().slice(3).trim();
      const lang = /^(?:class="(?:brush:[ \t]*)?)?([\w+#-]+)/.exec(after)?.[1];
      own({ type: 'code', value: all.slice(k + 1, c).join('\n'), ...(lang ? { lang: lang.toLowerCase() } : {}) });
      k = c + 1;
    } else if ((h = heading(l))) {
      const content = flat(inline(h.words));
      if (content.length) own({ type: 'heading', level: h.level, content });
      k++;
    } else if (RULE.test(l)) {
      own({ type: 'divider' });
      k++;
    } else if (ITEM.test(l)) {
      const lists = [];
      const stack = [];
      const items = [];
      for (; k < all.length && pay(k); k++) {
        const m = ITEM.exec(all[k]);
        if (!m) {
          if (BLANK.test(all[k]) || opens(all[k]) || !/^[ \t]/.test(all[k])) break;
          items.at(-1).words.push(all[k].trim());
          continue;
        }
        let indent = m[1].replace(/\t/g, '    ').length;
        const ordered = m[2] === '#' || /\d/.test(m[2]);
        while (stack.length && stack.at(-1).indent > indent) stack.pop();
        if (stack.length >= MOST_LISTS && stack.at(-1).indent < indent) indent = stack.at(-1).indent;
        let last = stack.at(-1);
        if (!last || last.indent < indent || last.list.ordered !== ordered) {
          // A numbered list starts at its first item's number, as toVimwiki writes it (3. 4. ...).
          const start = /\d/.test(m[2]) ? Number(m[2].slice(0, -1)) : 1;
          const list = { type: 'list', ordered, ...(Number.isSafeInteger(start) && start !== 1 ? { start } : {}), items: [] };
          if (last && last.indent === indent) stack.pop();
          const parent = stack.at(-1)?.list.items;
          if (!parent) lists.push(list);
          else (parent.at(-1).children ??= []).push(list);
          stack.push((last = { indent, list }));
        }
        const item = { content: [], box: m[3] };
        if (m[3] !== undefined) last.list.task = true;
        last.list.items.push(item);
        items.push({ item, words: [all[k].slice(m[0].length)] });
      }
      for (const { item, words } of items) item.content = flat(inline(joinLines(words)));
      // Items as the spec has them: bare content, or { content, checked?, children? }; in a checklist only [X] is done.
      const shape = (list) => {
        list.items = list.items.map(({ content, box, children }) => {
          if (children) for (const c of children) shape(c);
          if (!list.task && !children) return content;
          return { content, ...(list.task ? { checked: box === 'X' } : {}), ...(children ? { children } : {}) };
        });
        if (!list.task) delete list.task;
        return list;
      };
      for (const list of lists) own(shape(list));
    } else if (ROW.test(l)) {
      const rows = [];
      let head = null;
      const first = k;
      for (; k < all.length && pay(k) && ROW.test(all[k]); k++) {
        if (HEAD_RULE.test(all[k]) && all[k].includes('-')) {
          if (rows.length === 1 && head === null) head = rows.pop();
          continue;
        }
        const parts = cells(all[k]);
        if (!meter.spend(parts.length * CELL_WORK)) break;
        if (parts.length) rows.push(parts.map((p) => flat(inline(p))));
      }
      let width = head?.length ?? 0;
      for (const r of rows) width = Math.max(width, r.length);
      const fill = (r) => r.concat(Array.from({ length: width - r.length }, () => []));
      if (!meter.spend(width * (rows.length + 1) * CELL_WORK)) k = first;
      else if (rows.length || head) own({ type: 'table', ...(head ? { head: fill(head) } : {}), rows: rows.map(fill) });
    } else if (QUOTE.test(l) && define(l) < 0) {
      const words = [];
      const quoted = (x) => QUOTE.test(x) && !BLANK.test(x) && !ITEM.test(x) && !heading(x);
      for (; k < all.length && pay(k) && quoted(all[k]); k++) words.push(all[k].replace(QUOTE, ''));
      const content = flat(inline(joinLines(words)));
      // toVimwiki writes a quote's source after a blank line, as a quoted line of its own, "— name": its cite.
      // The blank lines after the quote are passed here, cite or not, so the loop never looks at them again.
      let cite = '';
      if (content.length) {
        let j = k;
        while (j < all.length && pay(j) && BLANK.test(all[j])) j++;
        const by = j > k && j < all.length && pay(j) && quoted(all[j]) ? /^—[ \t]+(\S.*)$/.exec(all[j].replace(QUOTE, '').trimEnd()) : null;
        if (by && !(j + 1 < all.length && pay(j + 1) && quoted(all[j + 1]))) cite = plain(unblock(inline(by[1]))).trim();
        k = cite ? j + 1 : j;
      }
      if (content.length) own({ type: 'blockquote', content, ...(cite ? { cite } : {}) });
    } else if (define(l) >= 0) {
      const items = [];
      for (let at; k < all.length && pay(k) && (at = define(all[k])) >= 0; k++) {
        const term = all[k].slice(0, at).trim();
        const def = flat(inline(all[k].slice(at + 2)));
        if (term || !items.length) items.push(merge([...(term ? [{ type: 'strong', children: flat(inline(term)) }] : []), ...(def.length && term ? [text(': ')] : []), ...def]));
        else if (def.length) items[items.length - 1] = merge([...items.at(-1), text('; '), ...def]);
      }
      own({ type: 'list', ordered: false, items });
    } else {
      const words = [l];
      for (k++; k < all.length && pay(k) && !BLANK.test(all[k]) && !opens(all[k]); k++) words.push(all[k]);
      paragraph(joinLines(words));
    }
  }

  // With no %title, a lone first level 1 heading of plain words is the page's title.
  const h1s = blocks.filter((b) => b.type === 'heading' && b.level === 1);
  if (title === undefined && blocks[0]?.type === 'heading' && blocks[0].level === 1 && h1s.length === 1 && blocks[0].content.every((n) => n.type === 'text' && !n.marks)) {
    title = plain(blocks.shift().content);
  }
  if (tags.length) meta.tags = tags;
  const notices = [];
  if (cut) {
    cut.path = `/blocks/${Math.max(0, blocks.indexOf(cutAt))}`;
    notices.push(cut);
  }
  const doc = importMeta({ ...(title ? { title } : {}), ...(Object.keys(meta).length ? { meta } : {}), blocks });
  return { doc, notices };
}
