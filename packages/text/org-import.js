// SPDX-License-Identifier: Apache-2.0
// fromOrg: an Emacs Org mode file as a doc. Read line by line:
//   #+TITLE, #+AUTHOR, #+DATE, #+LANGUAGE, #+FILETAGS   the doc's title and meta (author, date, lang, tags)
//   * to ******                                         headings; TODO/DONE, [#A] and :tags: as the heading's meta
//   - + 1. 1)                                           lists, nested by indent; [ ] [X] [-] make it a checklist
//   1. [@3] a                                           the first item's [@n] cookie is an ordered list's start
//   #+BEGIN_SRC lang, #+BEGIN_EXAMPLE                   code (lang kept); #+BEGIN_QUOTE a blockquote
//   #+BEGIN_NOTE / TIP / WARNING / IMPORTANT / CAUTION  a callout with that tone
//   | a | b | and |---+---|                             a table, the rows above the first rule its head
//   *b* /i/ _u_ +s+ =v= ~c~, [[url][words]], [[url]]    marks and links; [[file:x.org]] is ./x.org
//   [fn:1] markers and [fn:1] definitions               [n] in the text and one footnote block at the end
// A drawer (:PROPERTIES: … :END:) is dropped, #+INCLUDE kept as text, and any other #+KEYWORD
// line dropped, each with a notice; a `# ` comment line is dropped as Org drops it.

import { MAX_DEPTH } from '@portable-doc/validate';
import { toneOf } from './admonition-import.js';
import { importMeta } from './import-meta.js';
import { budgetNotice, meterFor } from './import-work.js';
import { safeUrl } from './util.js';

const HEADING = /^(\*+)[ \t]+(.*)$/;
const ITEM = /^([ \t]*)([-+]|\d+[.)])(?:[ \t]+(.*))?$/;
const KEYWORD = /^[ \t]*#\+(\w+):[ \t]*(.*)$/;
const BEGIN = /^[ \t]*#\+begin_(\w+)(?:[ \t]+(.*))?$/i;
const DRAWER = /^[ \t]*:([\w-]+):[ \t]*$/;
const DRAWER_END = /^[ \t]*:end:[ \t]*$/i;
const RULE = /^[ \t]*\|-/;
const FOOTNOTE = /^\[fn:([\w-]+)\][ \t]+(.*)$/;
const CHECKBOX = /^\[([ xX-])\](?:[ \t]+|$)/;
// A counter cookie [@n] on an ordered list's first item: the number the list starts at.
const COOKIE = /^\[@(\d+)\](?:[ \t]+|$)/;
const CALLOUTS = new Set(['note', 'tip', 'warning', 'important', 'caution']);
const META_KEYS = { author: 'author', date: 'date', language: 'lang' };

// The line that closes a #+BEGIN_<kind> block, its kind lower-cased.
const END = /^[ \t]*#\+end_(\w+)[ \t]*$/i;

/**
 * `closeAfter(kind, i)`: the first line after lines[i] that closes a #+BEGIN_<kind> block (kind
 * ':end' for a drawer's :END:), or -1. Every closing line is found in one pass, so a file full
 * of openers that never close costs linear time, not a scan of the rest of the file per opener.
 */
function closers(lines) {
  const at = new Map();
  lines.forEach((l, k) => {
    const kind = DRAWER_END.test(l) ? ':end' : END.exec(l)?.[1].toLowerCase();
    if (!kind) return;
    if (!at.has(kind)) at.set(kind, []);
    at.get(kind).push(k);
  });
  return (kind, i) => {
    const ks = at.get(kind.toLowerCase()) ?? [];
    let [lo, hi] = [0, ks.length];
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (ks[mid] > i) hi = mid;
      else lo = mid + 1;
    }
    return lo < ks.length ? ks[lo] : -1;
  };
}
const blank = (l) => /^[ \t]*$/.test(l);
const indentOf = (l) => /^[ \t]*/.exec(l)[0].replace(/\t/g, '        ').length;
const text = (value) => ({ type: 'text', value });
const tagsOf = (s) => s.split(':').map((t) => t.trim()).filter(Boolean);

/* ── inline ── */

const MARKS = { '*': 'strong', '/': 'em', _: 'underline', '+': 'strikethrough', '=': 'code', '~': 'code' };
const PRE = /[\s\-({'"]/;
/** What may stand after a marker that closes a mark, as Org reads it. */
export const ORG_POST = /[\s\-.,:!?;'")}[\\]/;
const POST = ORG_POST;
// The markers of the marks that hold words, not code.
const WORD_MARKS = '*/_+';
export const ORG_ZW = '\u200b';

/**
 * Which characters of `s` stand in verbatim (~code~ or =code=), as a mask. An opener stands before
 * a non-space, at the start or after a space or -({'", or after word marks' markers that stand
 * there and so could open marks (bold's *~ in *~a* b~*, not the + of i+=1 or the * of 2*~3). Its
 * closer is the first of its kind after a non-space, then the end or a POST character, or word
 * marks' markers and then one of those. toOrg passes over these when it breaks a closer, and
 * fromOrg when it looks for one, so a marker in code (bold ~a* b~) never ends the mark round it.
 * One pass over `s`: a run of markers is walked only by the ~ or = just after or before it.
 */
export function orgVerbatim(s) {
  const mask = new Uint8Array(s.length);
  const closes = (q) => {
    if (/\s/.test(s[q - 1])) return false;
    let r = q + 1;
    while (r < s.length && WORD_MARKS.includes(s[r])) r++;
    return r >= s.length || POST.test(s[r]);
  };
  const opens = (p) => {
    if (!s[p + 1] || /\s/.test(s[p + 1])) return false;
    let q = p - 1;
    while (q >= 0 && WORD_MARKS.includes(s[q])) q--;
    return q < 0 || PRE.test(s[q]);
  };
  const lists = {};
  const at = {};
  for (const c of '~=') {
    lists[c] = [];
    at[c] = 0;
    for (let q = s.indexOf(c, 1); q !== -1; q = s.indexOf(c, q + 1)) if (closes(q)) lists[c].push(q);
  }
  for (let p = 0; p < s.length; p++) {
    const c = s[p];
    if ((c !== '~' && c !== '=') || !opens(p)) continue;
    const list = lists[c];
    let k = at[c];
    while (k < list.length && list[k] < p + 2) k++;
    at[c] = k;
    if (k === list.length) continue;
    mask.fill(1, p, list[k] + 1);
    p = list[k];
  }
  return mask;
}

/**
 * Whether the zero-width space at s[i] is one toOrg wrote to break a closer: right after a marker
 * of a mark round it (`held`) that follows a non-space or opens the run, and before more of them
 * and a POST character.
 */
function breaksCloser(s, i, held) {
  const m = i - 1;
  if (m < 0 || !held.includes(s[m]) || (m > 0 && /\s/.test(s[m - 1]))) return false;
  let k = i + 1;
  while (s[k] === ORG_ZW) k++;
  return k < s.length && POST.test(s[k]);
}

// An Org link's target as an address: file:x.org is ./x.org (its ::search dropped), else as written.
function address(target) {
  const file = /^file:(.*?)(?:::.*)?$/.exec(target);
  if (!file) return target;
  const p = file[1];
  return /^(?:\.{0,2}\/|~)/.test(p) ? p : `./${p}`;
}

function merge(nodes) {
  const out = [];
  for (const n of nodes) {
    const last = out.at(-1);
    if (n.type === 'text' && last?.type === 'text') last.value += n.value;
    else if (n.type !== 'text' || n.value !== '') out.push(n);
  }
  return out;
}

const LINK = /\[\[([^\]]+)\](?:\[([^\]]*)\])?\]/y;
const FN = /\[fn:([\w-]+)\]/y;

/**
 * One run of Org text as inline nodes; [fn:name] becomes [n] when `numbers` holds the name. A mark's
 * closer and a link's ] are found from what one pass over the run lists, never by a walk over the
 * rest of the run from each opener. `meter` is the import's (import-work.js): each run is charged
 * its length, and past the budget a run is its text as written; marks nested past validate's
 * MAX_DEPTH are their text. `held` are the markers of the word marks round the run: a zero-width
 * space toOrg wrote after one of them to break a closer is read away, and a word mark's closer is
 * never inside verbatim.
 */
export function orgInline(s, numbers = new Map(), meter = null, depth = 0, held = '') {
  if ((meter && !meter.spend(s.length + 1)) || depth >= MAX_DEPTH) return s ? [text(s)] : [];
  const out = [];
  let plain = '';
  const flush = () => {
    if (plain) out.push(text(plain));
    plain = '';
  };
  // A mark's closer: its character with no space before it and the run's end or a POST character after it, the same for any opener.
  const lists = new Map();
  const at = new Map();
  let verbatim = null;
  const closer = (c, from) => {
    if (!lists.has(c)) {
      const list = [];
      const word = WORD_MARKS.includes(c);
      if (word && !verbatim) verbatim = orgVerbatim(s);
      for (let j = s.indexOf(c); j !== -1; j = s.indexOf(c, j + 1)) if (j > 0 && !/\s/.test(s[j - 1]) && (j + 1 >= s.length || POST.test(s[j + 1])) && !(word && verbatim[j])) list.push(j);
      lists.set(c, list);
      at.set(c, 0);
    }
    const list = lists.get(c);
    let k = at.get(c);
    while (k < list.length && list[k] < from) k++;
    at.set(c, k);
    return k < list.length ? list[k] : -1;
  };
  // The first ] at `from` or after: two pointers, for a link's first ] and for its words' ].
  const next = [0, 0].map(() => {
    let found = -2;
    let since = 0;
    return (from) => {
      if (found === -2 || (found !== -1 && found < from) || since > from) found = s.indexOf(']', from);
      since = from;
      return found;
    };
  });
  const sticky = (re, i) => ((re.lastIndex = i), re.exec(s));
  for (let i = 0; i < s.length;) {
    // [[target]] or [[target][words]]: its target runs to the first ], then ] or [words] and ].
    let link = null;
    if (s[i] === '[' && s[i + 1] === '[') {
      const q = next[0](i + 2);
      const r = q > i + 2 && s[q + 1] === '[' ? next[1](q + 2) : -1;
      if (q > i + 2 && (s[q + 1] === ']' || (r !== -1 && s[r + 1] === ']'))) link = sticky(LINK, i);
    }
    if (link) {
      flush();
      const href = safeUrl(address(link[1]));
      const label = link[2] ? orgInline(link[2], numbers, meter, depth + 1, held) : [];
      const words = label.length ? label : [text(link[1])];
      if (href === null) for (const w of words) out.push(w);
      else out.push({ type: 'link', href, children: words });
      i += link[0].length;
      continue;
    }
    const fn = s[i] === '[' ? sticky(FN, i) : null;
    if (fn && numbers.has(fn[1])) {
      plain += `[${numbers.get(fn[1])}]`;
      i += fn[0].length;
      continue;
    }
    const c = s[i];
    if (Object.hasOwn(MARKS, c) && (i === 0 || PRE.test(s[i - 1])) && s[i + 1] && !/\s/.test(s[i + 1]) && !(s[i + 1] === ORG_ZW && held && breaksCloser(s, i + 1, held))) {
      const j = closer(c, i + 2);
      if (j !== -1) {
        flush();
        const inner = s.slice(i + 1, j);
        if (MARKS[c] === 'code') out.push({ type: 'code', value: inner });
        else out.push({ type: MARKS[c], children: orgInline(inner, numbers, meter, depth + 1, held.includes(c) ? held : held + c) });
        i = j + 1;
        continue;
      }
    }
    if (c === ORG_ZW && held && breaksCloser(s, i, held)) {
      i += 1;
      continue;
    }
    plain += c;
    i += 1;
  }
  flush();
  return merge(out);
}

/* ── blocks ── */

// Whether `line` opens something other than paragraph text, so a paragraph ends before it.
const opens = (line) =>
  blank(line) || HEADING.test(line) || ITEM.test(line) || /^[ \t]*(?:#\+|# |#$|\|)/.test(line) || DRAWER.test(line) || /^[ \t]*-{5,}[ \t]*$/.test(line);

const TAGS = /^:(?:[\w@#%]+:)+$/;
const SPACE = (ch) => ch === ' ' || ch === '\t';

/**
 * A heading's words and :tags: as [all, words, tags], as /^(.*?)[ \t]+(:(?:[\w@#%]+:)+)[ \t]*$/ and
 * then /^()(:(?:[\w@#%]+:)+)[ \t]*$/ find them, else null, in one pass: the tags are the last word
 * after the trailing spaces and tabs. (The regex, for each place its lazy words could end, read
 * a long run of spaces again.)
 */
function headingTags(words) {
  let end = words.length;
  while (end > 0 && SPACE(words[end - 1])) end--;
  let sp = end - 1;
  while (sp >= 0 && !SPACE(words[sp])) sp--;
  const tags = words.slice(sp + 1, end);
  if (!TAGS.test(tags)) return null;
  if (sp < 0) return [words, '', tags];
  let r = sp;
  while (r > 0 && SPACE(words[r - 1])) r--;
  const before = words.slice(0, r);
  return /[\n\r\u2028\u2029]/.test(before) ? null : [words, before, tags];
}

function heading(stars, rest, ctx) {
  const level = Math.min(stars.length, 6);
  let words = rest;
  const meta = {};
  const kw = /^(TODO|DONE)(?:[ \t]+|$)(.*)$/.exec(words);
  if (kw) [meta.todo, words] = [kw[1], kw[2]];
  const pri = /^\[#([A-Za-z0-9])\](?:[ \t]+|$)(.*)$/.exec(words);
  if (pri) [meta.priority, words] = [pri[1], pri[2]];
  const tags = headingTags(words);
  if (tags) [words, meta.tags] = [tags[1], tagsOf(tags[2])];
  const block = { type: 'heading', level, content: orgInline(words.trim(), ctx.numbers, ctx.meter) };
  return Object.keys(meta).length ? { ...block, meta } : block;
}

/**
 * Org lines as blocks. `at(i)` is the path of the i-th block read here; `first` the 1-based line
 * of lines[0], for notices; `ctx.numbers` the footnote names' numbers and `ctx.meter` the
 * import's meter; notices are pushed to `notices`. Each line read is charged its bytes; past the
 * budget the rest of the lines are one paragraph of plain text, with the one budget notice at the
 * block where the work passed it.
 */
function readBlocks(lines, first, at, ctx, notices) {
  const blocks = [];
  const closeAfter = closers(lines);
  const notice = (code, i, extra = {}) => notices.push({ code, path: at(Math.max(blocks.length - 1, 0)), line: first + i, ...extra });
  const passed = (k, path) => {
    if (ctx.cut || first + k > ctx.counted) return;
    notices.push((ctx.cut = budgetNotice(ctx.meter, path, first + k, ctx.counted - (first + k) + 1)));
  };
  let last = null;
  let charged = 0;
  let i = 0;
  while (i < lines.length) {
    for (; charged < i; charged++) ctx.meter.spend(lines[charged].length + 1);
    if (ctx.meter.over) {
      const words = lines.slice(i).join(' ').replace(/\s+/g, ' ').trim();
      if (last) passed(last.i, last.before < blocks.length ? at(last.before) : '/blocks');
      passed(i, words ? at(blocks.length) : '/blocks');
      if (words) blocks.push({ type: 'paragraph', content: [text(words)] });
      return blocks;
    }
    last = { i, before: blocks.length };
    const line = lines[i];
    if (blank(line) || /^[ \t]*#(?: |$)/.test(line)) {
      i++;
      continue;
    }
    const h = HEADING.exec(line);
    if (h) {
      blocks.push(heading(h[1], h[2], ctx));
      i++;
      continue;
    }
    const begin = BEGIN.exec(line);
    if (begin) {
      const kind = begin[1].toLowerCase();
      const end = closeAfter(kind, i);
      if (end !== -1) {
        const body = lines.slice(i + 1, end);
        if (kind === 'src' || kind === 'example') {
          let cut = Infinity;
          for (const l of body) if (!blank(l)) cut = Math.min(cut, indentOf(l));
          const value = body.map((l) => (blank(l) ? '' : l.slice(Math.min(cut, l.length))).replace(/^,(?=\*|#\+)/, '')).join('\n');
          const lang = kind === 'src' ? (begin[2] ?? '').trim().split(/\s+/)[0] : '';
          blocks.push({ type: 'code', value, ...(lang ? { lang } : {}) });
        } else if (kind === 'quote') {
          // A blockquote holds words only: its paragraphs one run, any list or table in it after it.
          const n = blocks.length;
          const inner = readBlocks(body, first + i + 1, (k) => at(n + k), ctx, notices);
          const words = inner.filter((b) => b.type === 'paragraph').map((b) => b.content);
          if (words.length) blocks.push({ type: 'blockquote', content: merge(words.flatMap((w, k) => (k ? [text(' '), ...w] : w))) });
          for (const b of inner) if (b.type !== 'paragraph') blocks.push(b);
        } else if (CALLOUTS.has(kind)) {
          const n = blocks.length;
          const inner = readBlocks(body, first + i + 1, (k) => `${at(n)}/slots/body/${k}`, ctx, notices);
          const lead = inner[0]?.type === 'paragraph' ? inner.shift().content : [];
          blocks.push({ type: 'callout', tone: toneOf(kind), content: lead, ...(inner.length ? { slots: { body: inner } } : {}) });
        } else {
          blocks.push({ type: 'code', value: lines.slice(i, end + 1).join('\n') });
          notice('org_block_kept_as_code', i, { fix: `#+BEGIN_${kind.toUpperCase()} has no doc block; it is kept as code` });
        }
        i = end + 1;
        continue;
      }
    }
    const kw = KEYWORD.exec(line);
    if (kw) {
      if (kw[1].toLowerCase() === 'include') {
        blocks.push({ type: 'paragraph', content: [text(line.trim())] });
        notice('include_not_followed', i, { importer: 'org', fix: 'paste the included file in, or import it on its own' });
      } else notice('org_keyword_dropped', i, { fix: `#+${kw[1]} has no place in a doc` });
      i++;
      continue;
    }
    if (DRAWER.test(line)) {
      const end = closeAfter(':end', i);
      if (end !== -1) {
        notice('org_drawer_dropped', i, { lines: end - i + 1 });
        i = end + 1;
        continue;
      }
    }
    if (/^[ \t]*\|/.test(line)) {
      const rows = [];
      while (i < lines.length && /^[ \t]*\|/.test(lines[i])) rows.push(lines[i++]);
      const cells = (l) => l.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => orgInline(c.trim(), ctx.numbers, ctx.meter));
      // The first data row is the head when a rule follows it with data rows after.
      const top = rows.findIndex((l) => !RULE.test(l));
      const rule = rows.findIndex((l, k) => k > top && RULE.test(l));
      const data = rows.filter((l) => !RULE.test(l));
      const head = top !== -1 && rule !== -1 && rows.slice(rule).some((l) => !RULE.test(l)) ? data[0] : null;
      if (data.length) blocks.push({ type: 'table', ...(head ? { head: cells(head) } : {}), rows: data.slice(head ? 1 : 0).map(cells) });
      continue;
    }
    if (/^[ \t]*-{5,}[ \t]*$/.test(line)) {
      blocks.push({ type: 'divider' });
      i++;
      continue;
    }
    if (ITEM.test(line)) {
      const partial = [];
      const { block, next } = readList(lines, i, ctx, (k) => partial.push(k));
      blocks.push(block);
      for (const k of partial) notice('org_checkbox_partial', k, { fix: '[-] is read as not checked' });
      i = next;
      continue;
    }
    const words = [line.trim()];
    for (i++; i < lines.length && !opens(lines[i]); i++) words.push(lines[i].trim());
    blocks.push({ type: 'paragraph', content: orgInline(words.join(' '), ctx.numbers, ctx.meter) });
  }
  for (; charged < lines.length; charged++) ctx.meter.spend(lines[charged].length + 1);
  if (ctx.meter.over && last) passed(last.i, last.before < blocks.length ? at(last.before) : '/blocks');
  return blocks;
}

/** The list that starts at lines[i]: { block, next }, next the first line after it. */
function readList(lines, i, ctx, partial) {
  const top = ITEM.exec(lines[i]);
  const indent = indentOf(lines[i]);
  const ordered = /\d/.test(top[2]);
  const items = [];
  let start = 1;
  while (i < lines.length) {
    const m = ITEM.exec(lines[i]);
    if (!m || indentOf(lines[i]) !== indent || /\d/.test(m[2]) !== ordered) break;
    const words = [m[3] ?? ''];
    const children = [];
    const at = i;
    for (i++; i < lines.length;) {
      if (blank(lines[i])) {
        let j = i;
        while (j < lines.length && blank(lines[j])) j++;
        if (j < lines.length && indentOf(lines[j]) > indent && j - i < 2) i = j;
        else {
          if (j - i < 2 && j < lines.length && ITEM.test(lines[j]) && indentOf(lines[j]) === indent) i = j;
          break;
        }
        continue;
      }
      if (indentOf(lines[i]) <= indent || HEADING.test(lines[i])) break;
      if (ITEM.test(lines[i])) {
        const sub = readList(lines, i, ctx, partial);
        children.push(sub.block);
        i = sub.next;
        continue;
      }
      words.push(lines[i++].trim());
    }
    let all = words.join(' ').trim();
    const cookie = ordered && items.length === 0 ? COOKIE.exec(all) : null;
    if (cookie && Number.isSafeInteger(Number(cookie[1]))) {
      start = Number(cookie[1]);
      all = all.slice(cookie[0].length);
    }
    const box = CHECKBOX.exec(all);
    if (box?.[1] === '-') partial(at);
    const content = orgInline(box ? all.slice(box[0].length) : all, ctx.numbers, ctx.meter);
    items.push({ content, children, checked: box ? box[1] !== ' ' && box[1] !== '-' : undefined });
  }
  const kids = (it) => (it.children.length ? { children: it.children } : {});
  if (items.some((it) => it.checked !== undefined)) {
    return { block: { type: 'list', ordered: false, task: true, items: items.map((it) => ({ content: it.content, checked: it.checked ?? false, ...kids(it) })) }, next: i };
  }
  return { block: { type: 'list', ordered, ...(ordered && start !== 1 ? { start } : {}), items: items.map((it) => (it.children.length ? { content: it.content, children: it.children } : it.content)) }, next: i };
}

/**
 * An Org file's text as { doc, notices }: the doc { title?, meta?, blocks } and one notice
 * { code, path, line, fix? } for each thing it dropped or kept as text. `limits` are readMarkdown's
 * (merged over IMPORT_WORK): the import's work is counted on one meter (import-work.js), and from
 * the block where it passes the budget the rest of the text is one paragraph of plain text with one
 * { code: 'import_work_spent', rule: 'budget', path, line, lines } notice.
 */
export function fromOrg(org, limits) {
  const lines = (typeof org === 'string' ? org : '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split('\n');
  const notices = [];
  let title;
  const meta = {};
  // Footnote definitions and the file's own keywords, outside #+BEGIN blocks, read first, so a marker before its definition is numbered.
  const notes = [];
  const numbers = new Map();
  const closeAfter = closers(lines);
  for (let i = 0; i < lines.length; i++) {
    const begin = BEGIN.exec(lines[i]);
    const end = begin ? closeAfter(begin[1], i) : -1;
    if (end !== -1) {
      i = end;
      continue;
    }
    const kw = KEYWORD.exec(lines[i]);
    const key = kw?.[1].toLowerCase();
    if (key === 'title') title = kw[2].trim();
    else if (Object.hasOwn(META_KEYS, key)) meta[META_KEYS[key]] = kw[2].trim();
    else if (key === 'filetags') meta.tags = tagsOf(kw[2]);
    if (kw && (key === 'title' || key === 'filetags' || Object.hasOwn(META_KEYS, key))) {
      lines[i] = '';
      continue;
    }
    const fn = FOOTNOTE.exec(lines[i]);
    if (!fn) continue;
    const words = [fn[2].trim()];
    lines[i] = '';
    for (let k = i + 1; k < lines.length && !opens(lines[k]) && !FOOTNOTE.test(lines[k]); k++) {
      words.push(lines[k].trim());
      lines[k] = '';
    }
    notes.push(words.join(' '));
    if (!numbers.has(fn[1])) numbers.set(fn[1], notes.length);
  }
  const counted = lines.at(-1) === '' ? lines.length - 1 : lines.length;
  const blocks = readBlocks(lines, 1, (k) => `/blocks/${k}`, { numbers, meter: meterFor(limits), cut: null, counted }, notices);
  if (notes.length) blocks.push({ type: 'footnote', notes: notes.map((t) => ({ text: t })) });
  const doc = importMeta({ ...(title ? { title } : {}), ...(Object.keys(meta).length ? { meta } : {}), blocks });
  return { doc, notices };
}
