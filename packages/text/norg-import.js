// SPDX-License-Identifier: Apache-2.0
// fromNorg: a Neorg (.norg) note from Neovim as a doc. Read block by block:
//   @document.meta ... @end            title into the doc; description, authors, categories, created into meta
//   * to ******                        headings by the run of *
//   *b* /i/ _u_ -s- `c` ^sup^          strong, em, underline, strikethrough, code and sup marks
//   *`x* y`* *{https://x/a*}*          a mark closes past the code or link it holds
//   un:*believ*:able a:`b`:c           Neorg's link modifier: the : joining a mark or code to a word is left out
//   `|a`b|`                            code in free form: its words as written to the first |` no \ escapes, when
//                                      its first ` closes no code; `|a|` is code |a|, `|a`. `b|` two codes
//   {https://x}[words] {:file:}[words] links: an address through safeUrl, a file its doc beside this one
//   {:file:* h} {* heading}            (./slug.json), a heading an anchor (#slug); never fetched or read
//   .image src                         an image through safeImageUrl; out of the folder, words
//   - ~ -- ~~                          lists nested by the run; ( ) (x) (-) ... a task list, only (x) done
//   > >>                               quotes, one per run of the same depth
//   > words then > — name              a quote whose last > line "— name" is its cite
//   $ term + its lines                 a definition: a list item of the bold term and its words
//   @code lang ... @end, @math ... @end   code with its language; display math
//   ___                                a divider; --- and === closers are left out
//   any other @tag or |tag ... @end    its words kept, one notice per tag name
//   \* \{ \\ ...                       a \ before ASCII punctuation keeps it as text; any other \ stays
// Every line is charged to the import's work meter (import-work.js) before it is read, every inline run as
// it is read; where the work passes the budget the rest is one plain paragraph with the budget's notice.

import { MAX_VALUE_DEPTH } from '@portable-doc/validate';
import { slug } from './heading-anchors.js';
import { importMeta } from './import-meta.js';
import { budgetNotice, meterFor } from './import-work.js';
import { safeImageUrl, safeUrl } from './util.js';

const text = (value) => ({ type: 'text', value });
const BLANK = /^[ \t]*$/;
const HEADING = /^[ \t]*(\*+)[ \t]+(?=\S)/;
const ITEM = /^[ \t]*(-+|~+)[ \t]+(?=\S)/;
const QUOTE = /^[ \t]*(>+)[ \t]+(?=\S)/;
const TERM = /^[ \t]*\$[ \t]+(?=\S)/;
const TAG = /^[ \t]*[@|]([\w.-]+)/;
const END = /^[ \t]*[@|]end[ \t]*$/;
const IMAGE = /^[ \t]*\.image[ \t]+(\S+)/;
const RULE = /^[ \t]*_{3,}[ \t]*$/;
const CLOSER = /^[ \t]*(?:-{3,}|={3,})[ \t]*$/;
const BOX = /^\(([ x\-=_!+?])\)[ \t]+/;
const MARKS = { '*': 'strong', '/': 'em', _: 'underline', '-': 'strikethrough', '`': 'code', '^': 'sup' };
const WORD = /[\p{L}\p{N}]/u;
const SPACE = /\s/;
// What a \ before it keeps as text: ASCII punctuation, as the Neorg writer escapes it. A \ before a letter,
// a digit or a space stays, so C:\Users reads as written.
const ESCAPABLE = /^[!-/:-@[-`{-~]$/;
// The same escapes read out of words kept as one string (a ^sup^), left to right: \\ is one backslash.
const UNESCAPE = /\\([!-/:-@[-`{-~])/g;
// What may stand before a mark's opener: a space, an opening bracket or quote, or another mark.
const BEFORE = /[\s([{"'*_`^]/;
// A path that leaves the note's folder: a .. step, or led by / \ ~ or $ (Neorg's workspace root).
const OUTSIDE = /^[/\\~$]|(?:^|[/\\])\.\.(?:[/\\]|$)/;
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
const plain = (nodes) => nodes.map((n) => (n.type === 'text' || n.type === 'code' ? n.value : plain(n.children ?? []))).join('');

/** A Neorg note as { doc, notices }. `limits`: the import's limits or its work meter. Never throws. */
export function fromNorg(norg, limits) {
  const meter = meterFor(limits);
  const all = (typeof norg === 'string' ? norg : '').replace(/^﻿/, '').replace(/\r\n?/g, '\n').split('\n');
  if (all.at(-1) === '') all.pop();
  const blocks = [];
  const meta = {};
  let title;
  const kept = new Map();
  const note = (kind, line) => {
    const seen = kept.get(kind);
    if (seen) seen.count++;
    else kept.set(kind, { line, path: `/blocks/${blocks.length}`, count: 1 });
  };

  // A link's address: a scheme through safeUrl, :file: its doc beside this one, a * heading an anchor.
  function address(target) {
    const t = target.trim();
    const anchor = (h) => (/^(?:\*+|#)[ \t]+\S/.test(h) ? slug(h.replace(/^(?:\*+|#)/, '').trim()) : '');
    const file = /^:([^:]*):(.*)$/.exec(t);
    if (file) {
      const name = file[1].trim().replace(/\.norg$/i, '');
      const part = anchor(file[2].trim());
      if (!name || OUTSIDE.test(name)) return null;
      return safeUrl(`./${slug(name.replace(/[/\\]/g, ' '))}.json${part ? `#${part}` : ''}`);
    }
    if (/^[a-z][a-z0-9+.-]*:/i.test(t)) return safeUrl(t);
    const part = anchor(t);
    return part ? safeUrl(`#${part}`) : null;
  }
  // A link's words when it has none: the heading it names, else its file or address.
  const shown = (target) => {
    const file = /^:([^:]*):(.*)$/.exec(target.trim());
    const rest = (file ? file[2] : target).trim().replace(/^(?:\*+|#)[ \t]+/, '');
    return rest || file?.[1].trim() || target.trim();
  };

  // Inline nodes of `s`; `linked` inside a link's words, where links are their words. A mark's words are read
  // in place, from the one pass over `s` that finds its code and links, so what a closer skips reads as code.
  function inline(s, linked = false, depth = 0) {
    if (!meter.spend(s.length + 1) || depth >= MAX_VALUE_DEPTH) return [text(s)];
    // Which characters a \ escapes, read left to right in one pass: \\ is one backslash, so \\* leaves the * free.
    const escaped = new Uint8Array(s.length + 1);
    for (let j = 0; j < s.length; j++) if (s[j] === '\\' && ESCAPABLE.test(s[j + 1] ?? '')) escaped[++j] = 1;
    // Where a mark, a link or code ends: what follows one may open, as toNorg writes /a//b/ for two italic
    // runs side by side and {url}[a]*b* for bold right after a link. Set as each is read, left to right.
    const after = new Uint8Array(s.length + 1);
    // What may stand before an opener at j, in words from lo: lo itself, a space, a bracket, a quote, another
    // mark or the end of one, a character a \ in those words keeps as text (as toNorg escapes a modifier before
    // a mark, so a \/ before _u_ leaves the underline to open), or any other sign but a letter or digit, as
    // Neorg opens a mark after punctuation and toNorg writes one there: a? then bold b is a?*b*, bold in curly
    // quotes “*x*”. A / or - that ends no mark stays text before one (--c-, https://a/`x`), and a letter
    // outside the BMP (𝐀) is read whole, so it keeps a * after it as text as any letter does.
    const signAt = (j) => {
      const cp = s.codePointAt(j);
      return cp >= 0xdc00 && cp <= 0xdfff && j > 0 && s.codePointAt(j - 1) > 0xffff ? s.codePointAt(j - 1) : cp;
    };
    const signLeads = (j) => {
      const c = String.fromCodePoint(signAt(j));
      return c !== '/' && c !== '-' && !WORD.test(c);
    };
    // `sign` false leaves that last rule out, for a ` that may close code the pass below cannot yet read.
    const leads = (j, lo = 0, sign = true) => j === lo || BEFORE.test(s[j - 1]) || (after[j] === 1 && j > lo) || (escaped[j - 1] === 1 && j - 2 >= lo) || (sign && signLeads(j - 1));
    // The opener rule every mark shares, in words from lo to hi: after what leads (above), before a non-space
    // that is not its own sign.
    const opens = (j, c, lo = 0, hi = s.length, lead = leads(j, lo)) => lead && j + 1 < hi && !SPACE.test(s[j + 1]) && s[j + 1] !== c;
    // Whether a letter or digit starts at k, read as a whole code point, so a letter outside the BMP (𝐀) after a
    // closer keeps it from closing as any letter does.
    const wordAt = (k) => k < s.length && WORD.test(String.fromCodePoint(s.codePointAt(k)));
    // A search for where `c` closes from `from` on (not escaped, save the ` that ends code; a mark: after a
    // non-space, before a non-word, and not inside code or a link it holds); each search keeps its own place,
    // so it goes forward once per character.
    const search = (held) => {
      const found = new Map();
      return (c, from) => {
        let at = found.get(c);
        if (at === undefined || (at !== -1 && at < from)) {
          at = s.indexOf(c, from);
          while (at !== -1 && ((escaped[at] && c !== '`') || (MARKS[c] && (SPACE.test(s[at - 1]) || wordAt(at + 1))) || (held && c !== '`' && MARKS[c] && held[at]))) at = s.indexOf(c, at + 1);
          found.set(c, at);
        }
        return at;
      };
    };
    // The link a { opens: its target, its words (null when it has none), its address and the end; null when
    // the { is text. A target holds no other { (toNorg writes one as %7B), so no two targets share a character
    // and each is read once.
    const linkAt = (i, find) => {
      const end = find('}', i + 1);
      if (end === -1) return null;
      const next = find('{', i + 1);
      if (next !== -1 && next < end) return null;
      const close = s[end + 1] === '[' ? find(']', end + 2) : -1;
      const target = s.slice(i + 1, end);
      const words = close === -1 ? null : s.slice(end + 2, close);
      const href = linked ? null : address(target);
      if (href === null && words === null) return null;
      return { target, words, href, stop: close === -1 ? end + 1 : close + 1 };
    };
    // Where code and links run and what is inside one, read left to right in one pass: a mark that holds one
    // closes past it, so *`x* y`* is bold code. A ` right after a mark's opener opens code only when that mark
    // closes past the code; *a /`x* y` is bold a /`x, as / never closes.
    const held = new Uint8Array(s.length + 1);
    // Each code's words, from and to, and where it stops.
    const codeEnd = new Map();
    // The first `c` from `from` on: a free form's |`, its | not escaped by a \ (\\| still closes), or the
    // first ` in its words, as written; kept per `c`, so each place is looked at once.
    const rawSearch = () => {
      const rawAt = new Map();
      return (c, from) => {
        let at = rawAt.get(c);
        if (at === undefined || (at !== -1 && at < from)) {
          at = s.indexOf(c, from);
          while (at !== -1 && c === '|`' && escaped[at]) at = s.indexOf(c, at + 1);
          rawAt.set(c, at);
        }
        return at;
      };
    };
    const raw = rawSearch();
    // Code at j whose opener leads: its words' from and to and where it stops, plain or in free form; null when
    // the ` is text. `plainAt` and `rawAt` are the searches it goes forward with.
    const codeAt = (j, plainAt, rawAt) => {
      const plain = plainAt('`', j + 2);
      if (plain === -1) return null;
      // `|a`b|` is code in free form, as toNorg writes code that holds a backtick: it runs to the first |`.
      // Only when its words hold a ` and that first ` closes no plain code (a space before it, or a letter or
      // digit after it): `|a|` and `||` are plain code, bars and all, and `|a`. `b|` two codes.
      const free = s[j + 1] === '|' ? rawAt('|`', j + 2) : -1;
      const tick = free === -1 ? -1 : rawAt('`', j + 2);
      return free !== -1 && tick < free && tick !== plain ? [j + 2, free, free + 2] : [j + 1, plain, plain + 1];
    };
    const links = new Map();
    const ahead = search(null);
    const past = search(null);
    // Where each code or link the pass finds starts, left to right.
    const starts = [];
    // Code a / or - may end a mark right before (/a/`?`. `b`, toNorg's italic run then code ?; /a/`|?`y|` with
    // a ` in it): only reading the mark shows it is code, so here each ` up to and including its closing one
    // opens code only by the rules without the sign before it, and the ` after the . is the next code's opener,
    // as the read finds. Only a ` past it starts another wait, so it only moves forward, and a / or - before the
    // closer (/a/`x-`. ?`b`) holds no ` after it: the ? still leads the code b.
    let maybeCloses = -1;
    for (let j = 0; j < s.length; j++) {
      let stop = -1;
      if (s[j] === '\\' && escaped[j + 1]) j++;
      else if (s[j] === '{') {
        const link = linkAt(j, ahead);
        if (link !== null) {
          links.set(j, link);
          stop = link.stop;
        }
      } else if (s[j] === '`') {
        // The / and - right before it, which open only after a space, a bracket, a quote or another mark: at
        // most one of each (a second would close the first), and each must close past the code, as each then
        // opens in the words of the one before it, so /-`x`-/ is em strikethrough code.
        let t = j;
        while (t > 0 && j - t < 3 && MARKS[s[t - 1]] && !BEFORE.test(s[t - 1]) && !escaped[t - 1]) t--;
        const chain = s.slice(t, j);
        const lead = leads(t, 0, j > maybeCloses) && new Set(chain).size === chain.length;
        const code = opens(j, '`', 0, s.length, lead) ? codeAt(j, ahead, raw) : null;
        const end = code === null ? -1 : code[2] - 1;
        if (end !== -1 && [...chain].every((m) => past(m, end + 1) !== -1)) {
          codeEnd.set(j, code);
          stop = end + 1;
        } else if (chain !== '' && j > maybeCloses && opens(j, '`', j, s.length, true)) {
          // Only a ` past the code already waiting: one inside it or its closer is that code's, never a new one.
          const later = codeAt(j, ahead, raw);
          if (later !== null) maybeCloses = later[2] - 1;
        }
      }
      if (stop !== -1) {
        starts.push(j);
        after[stop] = 1;
        held.fill(1, j + 1, stop - 1);
        j = stop - 1;
      }
    }
    // Every search goes forward: a mark's words are read before what follows its closer.
    const closer = search(held);
    // Code right after a mark's closer (/a/`b`, toNorg's italic run then code), which the pass above leaves as
    // text: only here is it known that a mark ended there. It is read as the pass reads code, free form too, and
    // must end inside the words it is read in and before the next code or link the pass found. Its searches
    // only go forward.
    const tick = search(null);
    const rawTick = rawSearch();
    let next = 0;
    const codeAfter = (i, hi) => {
      if (after[i] !== 1 || !opens(i, '`', i, hi)) return null;
      while (next < starts.length && starts[next] <= i) next++;
      const code = codeAt(i, tick, rawTick);
      return code !== null && code[2] <= hi && (next === starts.length || code[2] <= starts[next]) ? code : null;
    };
    // The nodes from lo to hi: all of `s`, or a mark's words, which end where no code or link does.
    const read = (lo, hi, depth) => {
      const out = [];
      let from = lo;
      // Neorg's link modifier, the : that joins a mark to a word beside it (un:*believ*:able, as toNorg writes
      // a mark inside a word): one right before what opens at i, a letter or digit before it, and one right
      // after what ends at end, a letter or digit after it, are left out. A \: is the words :, never one.
      const joinedBefore = (i) => i - 2 >= Math.max(lo, from) && s[i - 1] === ':' && !escaped[i - 1] && WORD.test(String.fromCodePoint(signAt(i - 2)));
      const joinedAfter = (end) => end + 1 < hi && s[end] === ':' && WORD.test(String.fromCodePoint(s.codePointAt(end + 1)));
      const put = (i, end, node, joined = false) => {
        const stop = joined && joinedAfter(end) ? end + 1 : end;
        out.push(text(s.slice(from, joined && joinedBefore(i) ? i - 1 : i)), node);
        after[stop] = 1;
        from = stop;
        return stop - 1;
      };
      for (let i = lo; i < hi; i++) {
        const c = s[i];
        if (c === '\\' && escaped[i + 1]) i = put(i, i + 2, text(s[i + 1]));
        else if (c === '{') {
          const link = links.get(i);
          if (link === undefined) continue;
          const { target, words, href, stop } = link;
          const kids = words === null ? [text(shown(target))] : merge(inline(words, true, depth + 1));
          i = put(i, stop, href === null ? { type: 'text', value: plain(kids) } : { type: 'link', href, children: kids });
        } else if (c === '`') {
          // Code where the pass found it, so what a mark's closer skips is what reads as code.
          const code = codeEnd.get(i) ?? codeAfter(i, hi);
          if (code) i = put(i, code[2], { type: 'code', value: s.slice(code[0], code[1]) }, true);
        } else if (MARKS[c] && opens(i, c, lo, hi)) {
          const end = closer(c, i + 2);
          if (end === -1 || end >= hi) continue;
          const inner = s.slice(i + 1, end);
          const type = MARKS[c];
          const words = () => (depth + 1 >= MAX_VALUE_DEPTH || !meter.spend(inner.length + 1) ? [text(inner)] : read(i + 1, end, depth + 1));
          const node = type === 'sup' ? { type: 'text', value: inner.replace(UNESCAPE, '$1'), marks: ['sup'] } : { type, children: merge(words()) };
          i = put(i, end + 1, node, true);
        }
      }
      out.push(text(s.slice(from, hi)));
      return merge(out);
    };
    return read(0, s.length, depth);
  }

  // Lines 0 to j charged to the meter, each twice its length; false once the meter is over.
  let charged = 0;
  const pay = (j) => {
    for (; charged <= j && charged < all.length; charged++) meter.spend(2 * (all[charged].length + 2));
    return !meter.over;
  };
  let noEnd = false;
  const opens = (l) => HEADING.test(l) || ITEM.test(l) || QUOTE.test(l) || TERM.test(l) || RULE.test(l) || CLOSER.test(l) || IMAGE.test(l) || (!noEnd && TAG.test(l));
  // Lines after k up to a blank line or a line that opens a block, as words.
  const more = (k, words) => {
    let j = k + 1;
    for (; j < all.length && pay(j) && !BLANK.test(all[j]) && !opens(all[j]); j++) words.push(all[j].trim());
    return j;
  };
  const metaOf = (lines) => {
    for (let i = 0; i < lines.length; i++) {
      const m = /^[ \t]*([\w-]+)[ \t]*:[ \t]*(.*?)[ \t]*$/.exec(lines[i]);
      if (!m) continue;
      let value = m[2];
      if (value === '[') {
        const items = [];
        for (i++; i < lines.length && lines[i].trim() !== ']'; i++) if (lines[i].trim()) items.push(lines[i].trim());
        value = items;
      } else if (/^\[.*\]$/.test(value)) {
        const inner = value.slice(1, -1);
        value = inner.split(inner.includes(',') ? ',' : /\s+/).map((v) => v.trim()).filter(Boolean);
      }
      const key = m[1].toLowerCase();
      const one = Array.isArray(value) ? value.join(', ') : value;
      if (key === 'title' && one) title = one;
      else if (key === 'description' && one) meta.description = one;
      else if (key === 'authors' && one) meta.author = Array.isArray(value) && value.length > 1 ? value : one;
      else if (key === 'categories' && (Array.isArray(value) ? value.length : one)) meta.tags = Array.isArray(value) ? value : [one];
      else if (key === 'created' && one) meta.date = one;
    }
  };

  let cut = null;
  let cutAt = null;
  for (let k = 0; k < all.length;) {
    const line = k + 1;
    if (!pay(k)) {
      const words = all.slice(k).join(' ').replace(/\s+/g, ' ').trim();
      if (words) blocks.push({ type: 'paragraph', content: [text(words)] });
      cutAt = blocks.at(-1);
      cut = budgetNotice(meter, '', line, all.length - k);
      break;
    }
    const l = all[k];
    let m;
    if (BLANK.test(l) || CLOSER.test(l)) k++;
    else if (!noEnd && (m = TAG.exec(l))) {
      // Closed by the next @end line; with none to the end, no later tag is closed either.
      let c = k + 1;
      while (c < all.length && pay(c) && !END.test(all[c])) c++;
      if (meter.over) continue;
      if (c >= all.length) {
        noEnd = true;
        continue;
      }
      const name = m[1].toLowerCase();
      const body = all.slice(k + 1, c);
      let indent = Infinity;
      for (const b of body) if (!BLANK.test(b)) indent = Math.min(indent, /^[ \t]*/.exec(b)[0].length);
      const value = body.map((b) => b.slice(Math.min(indent, /^[ \t]*/.exec(b)[0].length))).join('\n');
      if (name === 'document.meta') metaOf(body);
      else if (name === 'code') {
        const lang = /^[\w+#.-]+/.exec(l.slice(m[0].length).trim())?.[0];
        blocks.push({ type: 'code', value, ...(lang ? { lang: lang.toLowerCase() } : {}) });
      } else if (name === 'math') {
        if (value.trim()) blocks.push({ type: 'equation', tex: value.trim(), display: true });
      } else {
        note(`@${name}`, line);
        const words = value.replace(/\s+/g, ' ').trim();
        if (words) blocks.push({ type: 'paragraph', content: [text(words)] });
      }
      k = c + 1;
    } else if ((m = HEADING.exec(l))) {
      const content = merge(inline(l.slice(m[0].length).trim()));
      blocks.push({ type: 'heading', level: Math.min(m[1].length, 6), content });
      k++;
    } else if (RULE.test(l)) {
      blocks.push({ type: 'divider' });
      k++;
    } else if ((m = IMAGE.exec(l))) {
      const src = OUTSIDE.test(m[1]) || (/^[a-z][a-z0-9+.-]*:/i.test(m[1]) && !/^https?:/i.test(m[1])) ? null : safeImageUrl(m[1]);
      blocks.push(src === null ? { type: 'paragraph', content: [text(m[1])] } : { type: 'image', src });
      k++;
    } else if (ITEM.test(l)) {
      const lists = [];
      const stack = [];
      const items = [];
      for (; k < all.length && pay(k); k++) {
        const it = ITEM.exec(all[k]);
        if (!it) {
          if (BLANK.test(all[k]) || opens(all[k])) break;
          items.at(-1).words += ` ${all[k].trim()}`;
          continue;
        }
        const ordered = it[1][0] === '~';
        let depth = Math.min(it[1].length, MOST_LISTS);
        while (stack.length && stack.at(-1).depth > depth) stack.pop();
        if (stack.length && stack.at(-1).depth < depth) depth = stack.at(-1).depth + 1;
        let top = stack.at(-1);
        if (top && top.depth === depth && top.list.ordered !== ordered) stack.pop();
        if (!top || top.depth < depth || top.list.ordered !== ordered) {
          const list = { ordered, items: [] };
          const parent = stack.at(-1)?.list.items.at(-1);
          (parent ? parent.children : lists).push(list);
          stack.push((top = { depth, list }));
        }
        let words = all[k].slice(it[0].length);
        const box = BOX.exec(words);
        if (box) words = words.slice(box[0].length);
        const item = { content: [], children: [], ...(box ? { checked: box[1] === 'x' } : {}) };
        top.list.items.push(item);
        items.push({ item, words });
      }
      for (const { item, words } of items) item.content = merge(inline(words.trim()));
      const done = (list) => {
        const task = list.items.some((i) => i.checked !== undefined);
        const items = list.items.map((i) => {
          const children = i.children.map(done);
          if (task) return { content: i.content, checked: i.checked === true, ...(children.length ? { children } : {}) };
          return children.length ? { content: i.content, children } : i.content;
        });
        return { type: 'list', ordered: list.ordered, ...(task ? { task: true } : {}), items };
      };
      for (const list of lists) blocks.push(done(list));
    } else if ((m = QUOTE.exec(l))) {
      const depth = m[1].length;
      const words = [l.slice(m[0].length).trim()];
      // Whether the last line read is a > line of this quote, not a line run on under it.
      let marked = true;
      for (k++; k < all.length && pay(k); k++) {
        const q = QUOTE.exec(all[k]);
        if (q && q[1].length === depth) words.push(all[k].slice(q[0].length).trim());
        else if (q || BLANK.test(all[k]) || opens(all[k])) break;
        else words.push(all[k].trim());
        marked = Boolean(q);
      }
      // toNorg writes a quote's source as its last > line, "— name": with lines before it, that is its cite.
      const said = marked && words.length > 1 && words.at(-1).startsWith('— ') ? merge(inline(words.at(-1))) : [];
      const cite = said.length === 1 && said[0].type === 'text' && !said[0].marks && said[0].value.startsWith('— ') ? said[0].value.slice(2).trim() : '';
      if (cite) words.pop();
      blocks.push({ type: 'blockquote', content: merge(inline(words.join(' '))), ...(cite ? { cite } : {}) });
    } else if (TERM.test(l)) {
      const items = [];
      while (k < all.length && pay(k) && (m = TERM.exec(all[k]))) {
        const words = [];
        const term = merge(inline(all[k].slice(m[0].length).trim()));
        k = more(k, words);
        const said = words.length ? [text(': '), ...inline(words.join(' '))] : [];
        items.push(merge([{ type: 'strong', children: term }, ...said]));
        while (k < all.length && BLANK.test(all[k]) && pay(k)) k++;
      }
      if (items.length) blocks.push({ type: 'list', ordered: false, items });
    } else {
      const words = [l.trim()];
      k = more(k, words);
      blocks.push({ type: 'paragraph', content: merge(inline(words.join(' '))) });
    }
  }

  const notices = [...kept].map(([kind, { line, path, count }]) => ({
    code: 'markup_kept_as_text',
    importer: 'norg',
    path,
    line,
    kind,
    count,
    fix: `${kind} is a ranged tag with no doc form; its words are kept`,
  }));
  if (cut) {
    cut.path = `/blocks/${Math.max(0, blocks.indexOf(cutAt))}`;
    notices.push(cut);
  }
  const doc = importMeta({ ...(title ? { title } : {}), ...(Object.keys(meta).length ? { meta } : {}), blocks });
  return { doc, notices };
}
