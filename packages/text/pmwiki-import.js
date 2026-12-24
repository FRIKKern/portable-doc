// SPDX-License-Identifier: Apache-2.0
// fromPmWiki: a PmWiki page's source as a doc. Read block by block:
//   (:title words:)                        the doc's title; any other (:directive:) left out, one notice per name
//   ! to !!!!!!                            headings
//   '' ''' ''''' @@ @@ {+ +} {- -}         em, strong, both, code, underline and strikethrough marks
//   [@ @] [= =]                            code and plain words, as written; a [@ line with no @] opens a code block
//   [==]                                   nothing: the empty separator toPmWiki writes between marks that would meet
//   [[Page]] [[Group.Page]] [[Page|words]] links: a page its doc beside this one (./group-page.json), an address
//   [[words -> target]] [[url|words]]      through safeUrl; never fetched
//   http:// and https:// addresses         links, the sentence's stop left out; an image address an image
//   Attach:x.png"alt"                      an image through safeImageUrl, never read; out of the folder: words
//   * ** # ##                              lists, nested by how many markers
//   :term:definition                       strong terms with definitions; extra colons nest under list items
//   ||a||!b||                              table rows; ! cells of the first row its head; attribute lines (one ||)
//                                          left out; a row's last cell may lack its closing ||
//   lines led by a space   ----   ->a      code; a divider; a quote
//   a\\ at a line's end                     a line break (a \n in the words); \ alone joins the lines
// Every line is charged to the import's work meter (import-work.js) before it is read, every inline run and
// table cell as it is read; where the work passes the budget the rest is one plain paragraph with the
// budget's notice. Each closer is searched for once from where the last search for it stopped.

import { MAX_VALUE_DEPTH } from '@portable-doc/validate';
import { slug } from './heading-anchors.js';
import { CELL_WORK, budgetNotice, meterFor } from './import-work.js';
import { safeImageUrl, safeUrl } from './util.js';

const text = (value) => ({ type: 'text', value });
const BLANK = /^[ \t]*$/;
const HEADING = /^(!{1,6})(?!!)/;
const ITEM = /^(\*+|#+)[ \t]*/;
const TERM_START = /^:+/;
const ROW = /^\|\|/;
const RULE = /^-{4,}[ \t]*$/;
const QUOTE = /^-+>/;
const PRE = /^[ \t]+\S/;
const WEB = /https?:\/\/[^\s<>"'[\]{}|]+/y;
const ATTACH = /Attach:([^\s"'<>[\]{}|]+)(?:"([^"\n]*)")?/y;
const IMAGE = /\.(?:png|jpe?g|gif|webp|svg|avif)$/i;
const WORD = /[\p{L}\p{N}]/u;
const LITERALS = { '[@': '@]', '[=': '=]' };
const MARKS = { '@@': ['@@', 'code'], '[@': ['@]', 'code'], '[=': ['=]', 'raw'], '{+': ['+}', 'underline'], '{-': ['-}', 'strikethrough'] };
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
// Where only words can stand: an image's words.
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

// Cache the next occurrence of each delimiter as the search moves forward.
function closerIn(s) {
  const found = new Map();
  return (m, from) => {
    let at = found.get(m);
    if (at === undefined || (at !== -1 && at < from)) {
      at = s.indexOf(m, from);
      if (m[0] === "'") while (at !== -1 && (s[at - 1] === "'" || s[at + m.length] === "'")) at = s.indexOf(m, at + m.length);
      found.set(m, at);
    }
    return at;
  };
}

// PmWiki preserves [= =] and [@ @] before reading the enclosing markup.
function outsideLiterals(s, delimiter, from, closer) {
  let end = closer(delimiter, from);
  while (end !== -1) {
    const open = closer('[', from);
    if (open === -1 || open >= end) break;
    const shut = LITERALS[s.slice(open, open + 2)];
    const at = shut ? closer(shut, open + 2) : -1;
    from = at === -1 ? open + 1 : at + 2;
    if (from > end) end = closer(delimiter, from);
  }
  return end;
}

// `s` with each empty [==] outside [= =] and [@ @] left out, as PmWiki reads it: for a link's target, which is
// not read as inline words. One pass: each literal's closer is searched for once from where the last stopped.
function dropEmpty(s) {
  if (!s.includes('[==]')) return s;
  const closer = closerIn(s);
  let out = '';
  let from = 0;
  for (let i = s.indexOf('['); i !== -1; i = s.indexOf('[', i)) {
    const shut = LITERALS[s.slice(i, i + 2)];
    const end = shut ? closer(shut, i + 2) : -1;
    if (end === -1) {
      i++;
      continue;
    }
    if (shut === '=]' && end === i + 2) {
      out += s.slice(from, i);
      from = i + 4;
    }
    i = end + 2;
  }
  return out + s.slice(from);
}

// `s` with each [= =] and [@ @] in it read as its words, as PmWiki reads the inside of @@code@@: it keeps
// the literals before it reads the @@, so toPmWiki's [=|=] in code is a |. One pass, as dropEmpty.
function literalWords(s) {
  if (!s.includes('[')) return s;
  const closer = closerIn(s);
  const parts = [];
  let from = 0;
  for (let i = s.indexOf('['); i !== -1; i = s.indexOf('[', i)) {
    const shut = LITERALS[s.slice(i, i + 2)];
    const end = shut ? closer(shut, i + 2) : -1;
    if (end === -1) {
      i++;
      continue;
    }
    parts.push(s.slice(from, i), s.slice(i + 2, end));
    from = end + 2;
    i = from;
  }
  parts.push(s.slice(from));
  return parts.join('');
}

// Where each @@ of `s` outside [= =] and [@ @] stands, in order. PmWiki keeps the literals from the line's
// start before it reads any @@, so they are found here once, from the start, on their own cache: never from
// where a search for one @@ stopped. One pass.
function codeClosers(s) {
  const closer = closerIn(s);
  const at = [];
  let from = 0;
  // Each @@ is looked at once, the search only moving on: those in a literal (before `from`) are passed.
  let k = s.indexOf('@@');
  const outside = (end) => {
    for (; k !== -1 && k + 2 <= end; k = s.indexOf('@@', k + 1)) if (k >= from) at.push(k);
  };
  for (let i = s.indexOf('['); i !== -1; i = s.indexOf('[', i)) {
    const shut = LITERALS[s.slice(i, i + 2)];
    const end = shut ? closer(shut, i + 2) : -1;
    if (end === -1) {
      i++;
      continue;
    }
    outside(i);
    from = end + 2;
    i = from;
  }
  outside(s.length);
  return at;
}

// A directive's name, lower case, as far as NAME_SPAN reaches: the source's and the inline reader's compare.
const NAME_SPAN = 200;
const directiveName = (inner) => (/^[ \t]*([\w-]*)/.exec(inner.slice(0, NAME_SPAN))[1].toLowerCase() || 'directive');
// How many (: past the last one matched a directive's source line is looked for among.
const MARK_WINDOW = 64;

function definitionLine(s) {
  const mark = TERM_START.exec(s);
  if (!mark) return null;
  const indent = mark[0].length;
  const end = outsideLiterals(s, ':', indent, closerIn(s));
  return end === -1 ? null : { indent, term: s.slice(indent, end), words: s.slice(end + 1) };
}

// The page's lines, each with the line of the source it starts on. As PmWiki does before it reads any
// block, a line that ends in backslashes is joined to the next: \ joins them, \\ breaks the line there
// (a \n in the words, the spaces after it left out), \\\ twice, and so on. In [= =] and [@ @] a
// backslash is a word, never a join. With them, each (: outside [= =] and [@ @]: the line of the source it
// is on and the name after it, as the inline reader names a directive.
function pageLines(s) {
  const closer = closerIn(s);
  const joins = new Set();
  const marks = [];
  let at = 0;
  for (let i = 0; i < s.length; i++) {
    const shut = s[i] === '[' && LITERALS[s.slice(i, i + 2)];
    if (shut) {
      const end = closer(shut, i + 2);
      if (end === -1) continue;
      // Only the literal's own characters are looked at: a search for \n past its end, on a line of many
      // literals, would read the rest of the page once for each.
      for (let n = i + 2; n < end; n++) if (s[n] === '\n') at++;
      i = end + 1;
    } else if (s[i] === '\n') {
      at++;
      if (s[i - 1] === '\\') joins.add(i);
    } else if (s[i] === '(' && s[i + 1] === ':') marks.push({ line: at + 1, name: directiveName(s.slice(i + 2, i + 2 + NAME_SPAN)) });
  }
  const lines = [];
  const first = [];
  let words = '';
  let from = 0;
  let row = 0;
  let start = 0;
  for (let j = s.indexOf('\n'); ; j = s.indexOf('\n', j + 1)) {
    if (joins.has(j)) {
      let b = j;
      while (s[b - 1] === '\\') b--;
      words += s.slice(from, b) + '\n'.repeat(j - b - 1);
      from = j + 1;
      if (j - b > 1) while (s[from] === ' ' || s[from] === '\t') from++;
      row++;
      continue;
    }
    lines.push(words + s.slice(from, j === -1 ? s.length : j));
    first.push(start);
    if (j === -1) break;
    words = '';
    from = j + 1;
    start = ++row;
  }
  if (lines.at(-1) === '') {
    lines.pop();
    first.pop();
  }
  // The source's lines, as many as a split at each \n gives, less the one after a last \n.
  return { all: lines, first, rows: row + (s.endsWith('\n') ? 0 : 1), marks };
}

/** A PmWiki page's source as { doc, notices }. `limits`: the import's limits or its work meter. Never throws. */
export function fromPmWiki(source, limits) {
  const meter = meterFor(limits);
  const { all, first, rows, marks } = pageLines((typeof source === 'string' ? source : '').replace(/^﻿/, '').replace(/\r\n?/g, '\n'));
  const blocks = [];
  const kept = new Map();
  const own = (b) => blocks.push(b);
  let title;
  let line = 1;
  // The last line of the source the block being read is on: no directive in it is matched past it.
  let last = 1;
  const lastOf = (k) => (k + 1 < first.length ? first[k + 1] : rows);
  // The next (: of the source a directive is matched to. Directives are read in the source's order, so
  // each takes the first one ahead with its name, in its block; with none there, the line its block starts on.
  let mark = 0;
  const sourceLine = (name) => {
    for (let d = mark; d < marks.length && d < mark + MARK_WINDOW && marks[d].line <= last; d++) {
      if (marks[d].name === name) {
        mark = d + 1;
        return marks[d].line;
      }
    }
    return line;
  };
  const note = (name, key) => {
    const at = sourceLine(key);
    const seen = kept.get(name);
    if (seen) seen.count++;
    else kept.set(name, { line: at, path: `/blocks/${blocks.length}`, count: 1 });
  };

  // A link's address: a scheme through safeUrl, Attach: a file beside the page, a page name its doc.
  function address(target) {
    const t = target.trim();
    if (/^attach:/i.test(t)) {
      const file = t.slice(7).trim();
      return file && !OUTSIDE.test(file) ? safeUrl(`./${file.replace(/\s/g, '%20')}`) : null;
    }
    if (/^[a-z][a-z0-9+.-]*:/i.test(t)) return safeUrl(t);
    const hash = t.indexOf('#');
    const name = slug(hash < 0 ? t : t.slice(0, hash));
    const part = hash < 0 ? '' : `#${slug(t.slice(hash + 1))}`;
    if (name === '') return part.length > 1 && hash === 0 ? safeUrl(part) : null;
    return safeUrl(`./${name}.json${part.length > 1 ? part : ''}`);
  }
  const image = (src, alt) => {
    const s = OUTSIDE.test(src) ? null : safeImageUrl(src);
    return s === null ? null : { type: 'file', block: { type: 'image', src: s, ...(alt ? { alt } : {}) } };
  };

  // Inline nodes of `s`; `linked` inside a link's words, where links and images are their words.
  function inline(s, linked = false, depth = 0) {
    if (!meter.spend(s.length + 1) || depth >= MAX_VALUE_DEPTH) return [text(s)];
    const closer = closerIn(s);
    // A failed link search can look ahead past escapes the inline scan still has to read.
    const linkCloser = closerIn(s);
    // The @@ that ends a @@code@@ opened at i: the first outside the literals past it. Openers only move on.
    let codeEnds = null;
    let codeAt = 0;
    const codeCloser = (from) => {
      codeEnds ??= codeClosers(s);
      while (codeAt < codeEnds.length && codeEnds[codeAt] < from) codeAt++;
      return codeAt < codeEnds.length ? codeEnds[codeAt] : -1;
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
      if (MARKS[two]) {
        const [shut, type] = MARKS[two];
        // @@code@@ ends at the first @@ outside [= =] and [@ @]: a literal in it is read first.
        const end = two === '@@' ? codeCloser(i + 2) : closer(shut, i + 2);
        // [==]: the empty separator, read as nothing. An empty [@@] or @@@@ stays its characters.
        if (end === i + 2 && type === 'raw') {
          i = put(i, end + 2, []);
          continue;
        }
        if (end === -1 || end === i + 2) continue;
        const inner = s.slice(i + 2, end);
        const nodes = type === 'code' ? [{ type, value: two === '@@' ? literalWords(inner) : inner }] : type === 'raw' ? [text(inner)] : [{ type, children: unblock(flat(inline(inner, linked, depth + 1))) }];
        i = put(i, end + 2, nodes);
      } else if (two === '(:') {
        const end = closer(':)', i + 2);
        if (end === -1) continue;
        const inner = s.slice(i + 2, end);
        const name = /^[ \t]*([\w-]*)/.exec(inner)[1].toLowerCase() || 'directive';
        if (name === 'title') {
          sourceLine(name);
          title = inner.trim().slice(5).trim() || title;
        } else note(name, directiveName(inner));
        i = put(i, end + 2, []);
      } else if (c === "'" && s[i + 1] === "'" && s[i - 1] !== "'") {
        let run = 2;
        while (s[i + run] === "'") run++;
        const n = run >= 5 ? 5 : run >= 3 ? 3 : 2;
        const m = "'".repeat(n);
        const end = closer(m, i + run);
        if (end === -1) {
          i += run - 1;
          continue;
        }
        const kids = unblock(flat(inline(s.slice(i + n, end), linked, depth + 1)));
        const nodes = n === 5 ? [{ type: 'strong', children: [{ type: 'em', children: kids }] }] : [{ type: n === 3 ? 'strong' : 'em', children: kids }];
        i = put(i, end + n, nodes);
      } else if (two === '[[') {
        const end = outsideLiterals(s, ']]', i + 2, linkCloser);
        if (end === -1) continue;
        const inner = s.slice(i + 2, end);
        const bar = outsideLiterals(inner, '|', 0, closerIn(inner));
        const arrow = bar === -1 ? outsideLiterals(inner, '->', 0, closerIn(inner)) : -1;
        let [raw, words] = bar >= 0 ? [inner.slice(0, bar), inner.slice(bar + 1)] : arrow >= 0 ? [inner.slice(arrow + 2), inner.slice(0, arrow)] : [inner, ''];
        if (words.trim() === '+') words = '';
        const target = dropEmpty(raw);
        const t = target.trim();
        const shown = /^[a-z][a-z0-9+.-]*:/i.test(t) && !/^attach:/i.test(t) ? t : t.replace(/^attach:/i, '').replace(/^.*\//, '');
        const kids = words.trim() ? flat(inline(words, true, depth + 1)) : [text(shown)];
        const href = linked ? null : address(target);
        i = put(i, end + 2, href === null ? kids : [{ type: 'link', href, children: kids }]);
      } else if (c === 'A' && !WORD.test(s[i - 1] ?? '') && s.startsWith('Attach:', i)) {
        ATTACH.lastIndex = i;
        const m = ATTACH.exec(s);
        const file = m && (m[2] === undefined ? urlEnd(m[1]) : m[1]);
        if (!file) continue;
        const stop = m[2] === undefined ? i + 7 + file.length : ATTACH.lastIndex;
        const img = linked ? null : IMAGE.test(file) ? image(file, m[2]?.trim()) : null;
        const href = linked || img || IMAGE.test(file) ? null : address(`Attach:${file}`);
        i = put(i, stop, [img ?? (href === null ? text(m[2]?.trim() || file) : { type: 'link', href, children: [text(file)] })]);
      } else if (c === 'h' && !linked && !WORD.test(s[i - 1] ?? '')) {
        WEB.lastIndex = i;
        const m = WEB.exec(s);
        const url = m ? urlEnd(m[0]) : '';
        if (url.length <= url.indexOf('://') + 3) continue;
        const alt = IMAGE.test(url) && s[i + url.length] === '"' ? /^"([^"\n]*)"/.exec(s.slice(i + url.length, i + url.length + 400)) : null;
        const img = IMAGE.test(url) ? image(url, alt?.[1].trim()) : null;
        const href = img ? null : safeUrl(url);
        if (img) i = put(i, i + url.length + (alt ? alt[0].length : 0), [img]);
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
  // A [@ line with no @] after it opens a code block.
  const fence = (l) => l.startsWith('[@') && !l.includes('@]', 2);
  const opens = (l) => HEADING.test(l) || ROW.test(l) || RULE.test(l) || ITEM.test(l) || definitionLine(l) || QUOTE.test(l) || PRE.test(l) || fence(l);
  // A table row's cells, split at the || outside [[ ]], [@ @] and [= =], `open` when the last one has no || after
  // it; null for a line of table attributes.
  function cells(row) {
    const s = row.trim().slice(2);
    const parts = [];
    const closer = closerIn(s);
    const linkCloser = closerIn(s);
    let start = 0;
    for (let i = 0; i < s.length; i++) {
      const two = s.slice(i, i + 2);
      const shut = LITERALS[two];
      if (two === '[[' || shut) {
        const at = shut ? closer(shut, i + 2) : outsideLiterals(s, ']]', i + 2, linkCloser);
        if (at !== -1) i = at + 1;
      } else if (two === '||') {
        parts.push(s.slice(start, i));
        start = i + 2;
        i++;
      }
    }
    if (!parts.length) return null;
    const open = s.slice(start).trim() !== '';
    if (open) parts.push(s.slice(start));
    return { parts, open };
  }

  let cut = null;
  let cutAt = null;
  let noClose = false;
  for (let k = 0; k < all.length;) {
    line = first[k] + 1;
    last = lastOf(k);
    while (mark < marks.length && marks[mark].line < line) mark++;
    if (!pay(k)) {
      const words = all.slice(k).join(' ').replace(/\s+/g, ' ').trim();
      if (words) own({ type: 'paragraph', content: [text(words)] });
      cutAt = blocks.at(-1);
      cut = budgetNotice(meter, '', line, rows - first[k]);
      break;
    }
    const l = all[k];
    let m;
    if (BLANK.test(l)) k++;
    else if (fence(l) && !noClose) {
      // Closed by the first line with @]; with none to the end, no later [@ line is either.
      let c = k + 1;
      while (c < all.length && pay(c) && !all[c].includes('@]')) c++;
      if (c >= all.length || meter.over) {
        if (c >= all.length) noClose = true;
        continue;
      }
      const at = all[c].indexOf('@]');
      const body = [l.slice(2), ...all.slice(k + 1, c), all[c].slice(0, at)];
      if (body[0].trim() === '') body.shift();
      if (body.at(-1)?.trim() === '') body.pop();
      own({ type: 'code', value: body.join('\n') });
      last = lastOf(c);
      if (all[c].slice(at + 2).trim()) paragraph(all[c].slice(at + 2));
      k = c + 1;
    } else if ((m = HEADING.exec(l))) {
      const content = flat(inline(l.slice(m[1].length)));
      if (content.length) own({ type: 'heading', level: m[1].length, content });
      k++;
    } else if (RULE.test(l)) {
      own({ type: 'divider' });
      k++;
    } else if (QUOTE.test(l)) {
      const words = [];
      for (; k < all.length && pay(k) && QUOTE.test(all[k]); k++) words.push(all[k].replace(QUOTE, ''));
      last = lastOf(k - 1);
      const content = flat(unblock(inline(words.join(' '))));
      if (content.length) own({ type: 'blockquote', content });
    } else if (PRE.test(l)) {
      const lines = [];
      for (; k < all.length && pay(k) && PRE.test(all[k]); k++) lines.push(all[k].slice(1));
      own({ type: 'code', value: lines.join('\n') });
    } else if (ITEM.test(l)) {
      const lists = [];
      const stack = [];
      const items = [];
      for (; k < all.length && pay(k); k++) {
        const marker = ITEM.exec(all[k]);
        const term = marker ? null : definitionLine(all[k]);
        // At the first list's depth, a definition starts a separate block.
        if (!marker && (!term || term.indent <= stack[0].indent)) break;
        let indent = marker ? marker[1].length : term.indent;
        const kind = marker ? marker[1][0] : ':';
        while (stack.length && stack.at(-1).indent > indent) stack.pop();
        if (stack.length >= MOST_LISTS && stack.at(-1).indent < indent) indent = stack.at(-1).indent;
        let last = stack.at(-1);
        if (!last || last.indent < indent || last.kind !== kind) {
          const list = { type: 'list', ordered: kind === '#', items: [] };
          if (last && last.indent === indent) stack.pop();
          const parent = stack.at(-1)?.list.items;
          if (!parent) lists.push(list);
          else {
            if (Array.isArray(parent.at(-1))) parent[parent.length - 1] = { content: parent.at(-1), children: [] };
            parent.at(-1).children.push(list);
          }
          stack.push((last = { indent, kind, list }));
        }
        const content = [];
        const definition = term && { type: 'paragraph', content: [] };
        last.list.items.push(definition ? { content, children: [definition] } : content);
        items.push({ content, definition, term: term?.term, words: marker ? all[k].slice(marker[0].length) : term.words, end: lastOf(k) });
      }
      // Each item read up to its own last line, as a table's rows: the items can be lists of their own.
      for (const { content, definition, term, words, end } of items) {
        last = end;
        if (definition) {
          const head = flat(inline(term));
          if (head.length) content.push({ type: 'strong', children: head });
          definition.content = flat(inline(words));
        } else {
          for (const n of flat(inline(words))) content.push(n);
        }
      }
      for (const list of lists) own(list);
    } else if (definitionLine(l)) {
      // Each term strong, then its definition: the words after its second colon.
      const items = [];
      for (; k < all.length && pay(k); k++) {
        const definition = definitionLine(all[k]);
        if (!definition) break;
        last = lastOf(k);
        const head = flat(inline(definition.term));
        const said = flat(unblock(inline(definition.words)));
        const item = merge([...(head.length ? [{ type: 'strong', children: head }] : []), ...(head.length && said.length ? [text(': ')] : []), ...said]);
        if (item.length) items.push(item);
      }
      if (items.length) own({ type: 'list', ordered: false, items });
    } else if (ROW.test(l)) {
      const rows = [];
      const first = k;
      for (; k < all.length && pay(k) && ROW.test(all[k]); k++) {
        const row = cells(all[k]);
        if (!row) continue;
        const { parts, open } = row;
        last = lastOf(k);
        if (!meter.spend(parts.length * CELL_WORK)) break;
        // Words after a head row's last || leave it a head row.
        rows.push(parts.map((p, i) => ({ head: p.startsWith('!') || (open && i === parts.length - 1), cell: flat(unblock(inline(p.startsWith('!') ? p.slice(1) : p))) })));
      }
      let width = 0;
      for (const r of rows) width = Math.max(width, r.length);
      const fill = (r) => r.map((c) => c.cell).concat(Array.from({ length: width - r.length }, () => []));
      const head = rows.length > 1 && rows[0].every((c) => c.head) ? rows.shift() : null;
      if (!meter.spend(width * (rows.length + 1) * CELL_WORK)) k = first;
      else if (rows.length || head) own({ type: 'table', ...(head ? { head: fill(head) } : {}), rows: rows.map(fill) });
    } else {
      const words = [l];
      for (k++; k < all.length && pay(k) && !BLANK.test(all[k]) && !opens(all[k]); k++) words.push(all[k]);
      last = lastOf(k - 1);
      paragraph(words.join(' '));
    }
  }

  const notices = [...kept].map(([name, { line: at, path, count }]) => ({
    code: 'pmwiki_directive_dropped',
    importer: 'pmwiki',
    path,
    line: at,
    name,
    count,
    fix: `(:${name}:) is a PmWiki directive with no doc form; it is left out, only (:title:) is read`,
  }));
  if (cut) {
    cut.path = `/blocks/${Math.max(0, blocks.indexOf(cutAt))}`;
    notices.push(cut);
  }
  return { doc: { ...(title ? { title } : {}), blocks }, notices };
}
