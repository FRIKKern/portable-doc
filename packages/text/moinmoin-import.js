// SPDX-License-Identifier: Apache-2.0
// fromMoinMoin: a MoinMoin 1.9 wiki page as a doc. Read block by block:
//   = to ===== with the same run closing   headings; a lone first level 1 of plain words is the title
//   '' ''' ''''' __ ` {{{ }}} ^ ,, --( )--   em, strong, both, underline, code, sup and sub marks, strikethrough
//   [[Page]] [[Page|words]] [[url|words]]  links: a page name its doc beside this one (./slug.json), an
//                                          address through safeUrl; never fetched
//   http:// and https:// addresses         links, the sentence's stop left out; in a link's words, words as written
//   !WikiWord                              the CamelCase word as text, its ! escape left out
//   {{attachment:x.png|alt}} {{url}}       images through safeImageUrl, never read; out of the folder: words
//   " * a" " 1. a"                         lists, nested by the indent before the marker; " 1.#3 a" on the
//                                          item that opens a list its start, as toMoinMoin writes it
//   ||a||b||                               table rows; <span> markup and |||| spans dropped, one notice
//   {{{ ... }}} over lines                 a code block; a #!name first line its language
//   ----  ## comments  #pragma lines       a divider; comments and the page's # lines left out
//   <<TableOfContents>>                    a toc block; any other <<Macro()>> keeps its words, one notice per name
// Every line is charged to the import's work meter (import-work.js) before it is read, every inline run and
// table cell as it is read; where the work passes the budget the rest is one plain paragraph with the
// budget's notice. Each closer is searched for once from where the last search for it stopped.

import { MAX_VALUE_DEPTH } from '@portable-doc/validate';
import { slug } from './heading-anchors.js';
import { CELL_WORK, budgetNotice, meterFor } from './import-work.js';
import { safeImageUrl, safeUrl } from './util.js';

const text = (value) => ({ type: 'text', value });
const BLANK = /^[ \t]*$/;
const HEADING = /^(={1,5})[ \t]/;
const ITEM = /^([ \t]+)(\*|\d+\.|[aAiI]\.)(?:#(\d+))?(?:[ \t]+|$)/;
const ROW = /^[ \t]*\|\|/;
const RULE = /^-{4,}[ \t]*$/;
const OPEN = /^[ \t]*(\{{3,})/;
// A web address, as the writer leaves one as written: no letter or digit before it, nor a lone _. Two or more
// _ before it the writer wraps, so a } stands there. Only the words since the last mark count: the __ that
// closed an underline is not a _ before the address.
const WEB = /https?:\/\/[^\s<>"'[\]{}|\\]+/y;
const WEB_BEFORE = /(?:[\p{L}\p{N}]|(?<!_)_)$/u;
const WORD = /[\p{L}\p{N}]/u;
// A CamelCase word, as the writer's escape finds it: after a ! that no letter or digit stands before, the ! is
// MoinMoin's escape. Only a letter or digit after it goes on the word: a _ may open a __ the writer wrapped.
const CAMEL = /(?:\p{Lu}[\p{Ll}\p{N}]+){2,}(?![\p{L}\p{N}])/uy;
const MARKS = { __: ['__', 'underline'], ',,': [',,', 'sub'], '--(': [')--', 'strikethrough'] };
const PAIRS = { '[[': ']]', '{{': '}}', '<<': '>>' };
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
// A block where only words can stand (an image, a toc): its words.
const unblock = (nodes) => merge(nodes.map((n) => (n.type === 'file' ? text(n.block.type === 'image' ? n.block.alt ?? n.block.src : 'TableOfContents') : n)));
function flat(nodes) {
  const out = unblock(nodes);
  if (out[0]?.type === 'text' && !out[0].marks) out[0] = text(out[0].value.trimStart());
  if (out.at(-1)?.type === 'text' && !out.at(-1).marks) out[out.length - 1] = text(out.at(-1).value.trimEnd());
  return out.filter((n) => n.type !== 'text' || n.value !== '');
}
const plain = (nodes) => nodes.map((n) => (n.type === 'text' || n.type === 'code' ? n.value : plain(n.children ?? []))).join('');
function urlEnd(url) {
  let end = url.length;
  while (end > 0 && '.,;:!?'.includes(url[end - 1])) end--;
  if (url[end - 1] === ')' && !url.slice(0, end).includes('(')) end--;
  return url.slice(0, end);
}

/** A MoinMoin page as { doc, notices }. `limits`: the import's limits or its work meter. Never throws. */
export function fromMoinMoin(moin, limits) {
  const meter = meterFor(limits);
  const all = (typeof moin === 'string' ? moin : '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split('\n');
  if (all.at(-1) === '') all.pop();
  const blocks = [];
  const kept = new Map();
  const own = (b) => blocks.push(b);
  const note = (kind) => {
    const seen = kept.get(kind);
    if (seen) seen.count++;
    else kept.set(kind, { line, path: `/blocks/${blocks.length}`, count: 1 });
  };
  let line = 1;

  // A link's address: a scheme through safeUrl, attachment: a file beside the page, a page name its doc.
  function address(target) {
    const t = target.trim();
    if (/^attachment:/i.test(t)) {
      const file = t.slice(11).trim();
      return file && !OUTSIDE.test(file) ? safeUrl(`./${file.replace(/\s/g, '%20')}`) : null;
    }
    if (/^[a-z][a-z0-9+.-]*:/i.test(t)) return safeUrl(t);
    const hash = t.indexOf('#');
    const name = slug((hash < 0 ? t : t.slice(0, hash)).replace(/\//g, ' '));
    const part = hash < 0 ? '' : `#${slug(t.slice(hash + 1))}`;
    if (name === '') return part.length > 1 && hash === 0 ? safeUrl(part) : null;
    return safeUrl(`./${name}.json${part.length > 1 ? part : ''}`);
  }

  function image(target, alt) {
    let t = target.trim();
    if (/^attachment:/i.test(t)) t = t.slice(11).trim();
    else if (!/^https?:/i.test(t)) return null;
    const src = OUTSIDE.test(t) ? null : safeImageUrl(t);
    return src === null ? null : { type: 'image', src, ...(alt ? { alt } : {}) };
  }

  // Inline nodes of `s`; `linked` inside a link's words, where links and images are their words.
  function inline(s, linked = false, depth = 0) {
    if (!meter.spend(s.length + 1) || depth >= MAX_VALUE_DEPTH) return [text(s)];
    const found = new Map();
    // Code as the loop below reads it: `{{{ }}}` and ` ` spans, read past links, macros, images and addresses as
    // the loop reads past them, and in a link's or image's words as the loop reads those. inCode[k] is the end of
    // the span k stands in, 0 out of code; a mark's closer is never there, so ''a `b''c` d'' is one italic. An
    // address ends before a mark's closer in it (__ ,, )-- ^), as the loop reads it in that mark's words, so
    // __https://e.com/x__`a` reads its ` ` as the loop does. Each token is searched for once from where it stopped.
    let inCode = null;
    if (s.includes('`') || s.includes('{{{')) {
      inCode = new Int32Array(s.length);
      const seen = new Map();
      const next = (tok, at) => {
        let e = seen.get(tok);
        if (e === undefined || (e !== -1 && e < at)) seen.set(tok, (e = s.indexOf(tok, at)));
        return e;
      };
      const SCHEME = /https?:\/\//y;
      // In a link's words: where they end (`limit`) and where the scan goes on after the link (`resume`).
      let limit = s.length;
      let resume = -1;
      let webEnd = -1;
      for (let k = 0; k < s.length; k++) {
        if (k >= limit) {
          [k, limit] = [resume - 1, s.length];
          continue;
        }
        let end = -1;
        let code = false;
        const two = s.slice(k, k + 2);
        if (s.startsWith('{{{', k)) {
          const e = next('}}}', k + 3);
          if (e === -1 || e + 3 > limit) k += 2;
          else [end, code] = [e + 3, true];
        } else if (s[k] === '`') {
          const e = next('`', k + 1);
          if (e > k + 1 && e + 1 <= limit) [end, code] = [e + 1, true];
        } else if (PAIRS[two]) {
          const e = next(PAIRS[two], k + 2);
          if (e !== -1 && e + 2 <= limit) {
            const bar = two === '<<' || limit < s.length ? -1 : next('|', k + 2);
            if (bar !== -1 && bar < e) {
              // The words, from the | to the next | or the closer, read for code as the loop reads them.
              const after = next('|', bar + 1);
              [limit, resume] = [after === -1 || after > e ? e : after, e + 2];
              k = bar;
              continue;
            }
            end = e + 2;
          }
        } else if (s[k] === 'h' && !WEB_BEFORE.test(s.slice(Math.max(0, k - 2), k))) {
          SCHEME.lastIndex = k;
          const scheme = SCHEME.exec(s)?.[0].length ?? 0;
          if (scheme && k + scheme >= webEnd) {
            WEB.lastIndex = k;
            webEnd = k + (WEB.exec(s)?.[0].length ?? 0);
          }
          if (scheme && k + scheme < webEnd) {
            let cut = Math.min(webEnd, limit);
            for (const m of ['__', ',,', ')--', '^']) {
              const at = next(m, k);
              if (at !== -1) cut = Math.min(cut, at);
            }
            const url = urlEnd(s.slice(k, cut));
            if (url.length > scheme) end = k + url.length;
          }
        }
        if (end === -1) continue;
        if (code) inCode.fill(end, k, end);
        k = end - 1;
      }
    }
    // A run of ' at `at` that closes `m`: exactly that many ', or that many and then the '' ''' or ''''' that
    // opens the next mark. toMoinMoin writes marks side by side so: '''a''''''b''' (bold twice), '''a'''''b''
    // (bold, then italic), ''a'''''b''' and '''''a''''''''b''', and MoinMoin reads each run as the closer,
    // then the opener.
    const closes = (m, at) => {
      if (s[at - 1] === "'") return false;
      let end = at + m.length;
      while (s[end] === "'" && end - at <= m.length + 5) end++;
      const rest = end - at - m.length;
      return rest === 0 || rest === 2 || rest === 3 || rest === 5;
    };
    // Links, images and macros as the loop below reads them: [[ ]], {{ }} and << >> past code, as one span each.
    // inPair[k] is the end of the span k stands in, 0 out of one; a '' ''' or ''''' closer is never there, so
    // '''[[page|'''''b''''']]''' is a bold link whose words are bold italic. Each closer is searched for once
    // from where it stopped, so this is one pass.
    let inPair = null;
    if (s.includes("''") && (s.includes('[[') || s.includes('{{') || s.includes('<<'))) {
      inPair = new Int32Array(s.length);
      const seen = new Map();
      const next = (tok, at) => {
        let e = seen.get(tok);
        if (e === undefined || (e !== -1 && e < at)) {
          e = s.indexOf(tok, at);
          while (e !== -1 && inCode && inCode[e]) e = s.indexOf(tok, inCode[e]);
          seen.set(tok, e);
        }
        return e;
      };
      for (let k = 0; k < s.length; k++) {
        if (inCode && inCode[k]) {
          k = inCode[k] - 1;
          continue;
        }
        if (s.startsWith('{{{', k)) {
          k += 2;
          continue;
        }
        const shut = PAIRS[s.slice(k, k + 2)];
        if (!shut) continue;
        const e = next(shut, k + 2);
        if (e === -1) continue;
        inPair.fill(e + 2, k, e + 2);
        k = e + 1;
      }
    }
    // The first place from `from` on where `m` closes; quotes as `closes` says. `from` only grows.
    const closer = (m, from) => {
      let at = found.get(m);
      if (at === undefined || (at !== -1 && at < from)) {
        at = s.indexOf(m, from);
        const code = m !== '}}}' && m !== '`' && inCode;
        const pair = m[0] === "'" && inPair;
        while (at !== -1 && ((code && inCode[at]) || (pair && inPair[at]) || (m[0] === "'" && !closes(m, at)))) at = s.indexOf(m, code && inCode[at] ? inCode[at] : pair && inPair[at] ? inPair[at] : at + m.length);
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
    const wrap = (type, inner) => (type === 'sup' || type === 'sub' ? [{ type: 'text', value: plain(inner), marks: [type] }] : [{ type, children: unblock(inner) }]);
    for (let i = 0; i < s.length; i++) {
      const c = s[i];
      const two = s.slice(i, i + 2);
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
      } else if (c === "'" && s[i + 1] === "'" && (s[i - 1] !== "'" || i === from)) {
        // Right where a mark closed, the rest of a doubled run opens the mark again.
        let run = 2;
        while (s[i + run] === "'") run++;
        const n = run >= 5 ? 5 : run >= 3 ? 3 : 2;
        const m = "'".repeat(n);
        const end = closer(m, i + run);
        if (end === -1) {
          i += run - 1;
          continue;
        }
        const kids = flat(inline(s.slice(i + n, end), linked, depth + 1));
        const nodes = n === 5 ? [{ type: 'strong', children: [{ type: 'em', children: unblock(kids) }] }] : wrap(n === 3 ? 'strong' : 'em', kids);
        i = put(i, end + n, nodes);
      } else if (PAIRS[two]) {
        const end = closer(PAIRS[two], i + 2);
        if (end === -1) continue;
        const inner = s.slice(i + 2, end);
        const bar = inner.indexOf('|');
        const target = (bar < 0 ? inner : inner.slice(0, bar)).trim();
        const words = bar < 0 ? '' : inner.slice(bar + 1).split('|')[0];
        let nodes;
        if (two === '<<') {
          const name = /^[\w.]*/.exec(target)[0] || 'macro';
          const arg = /\(([^)]*)\)/.exec(target)?.[1].trim() ?? '';
          if (name === 'BR') nodes = [text('\n')];
          else if (name === 'TableOfContents' && !linked) {
            const depth = Number(arg);
            nodes = [{ type: 'file', block: { type: 'toc', ...(Number.isInteger(depth) && depth >= 1 && depth <= 6 ? { depth } : {}) } }];
          } else {
            note(name);
            nodes = [text(target.replace(/[()]/g, ' ').replace(/\s+/g, ' ').trim())];
          }
        } else if (two === '{{') {
          const alt = plain(unblock(inline(words, true, depth + 1))).trim();
          const img = linked ? null : image(target, alt);
          nodes = [img ? { type: 'file', block: img } : text(alt || target)];
        } else {
          const kids = words.trim() ? flat(inline(words, true, depth + 1)) : [text(target.replace(/^attachment:/i, ''))];
          const href = linked ? null : address(target);
          nodes = href === null ? kids : [{ type: 'link', href, children: kids }];
        }
        i = put(i, end + 2, nodes);
      } else if (c === '^' || MARKS[two] || s.startsWith('--(', i)) {
        const [open, [shut, type]] = c === '^' ? ['^', ['^', 'sup']] : s.startsWith('--(', i) ? ['--(', MARKS['--(']] : [two, MARKS[two]];
        const end = closer(shut, i + open.length);
        if (end === -1 || end === i + open.length) continue;
        i = put(i, end + shut.length, wrap(type, flat(inline(s.slice(i + open.length, end), linked, depth + 1))));
      } else if (c === '!' && !WORD.test(s[i - 1] ?? '')) {
        CAMEL.lastIndex = i + 1;
        if (CAMEL.test(s)) i = put(i, i + 1, []);
      } else if (c === 'h' && !WEB_BEFORE.test(s.slice(Math.max(from, i - 2), i))) {
        WEB.lastIndex = i;
        const m = WEB.exec(s);
        const url = m ? urlEnd(m[0]) : '';
        if (url.length > url.indexOf('://') + 3) {
          // An address is read as written: a link, or its words in a link's words or where safeUrl refuses it.
          const href = linked ? null : safeUrl(url);
          i = put(i, i + url.length, [href === null ? text(url) : { type: 'link', href, children: [text(url)] }]);
        }
      }
    }
    out.push(text(s.slice(from)));
    return merge(out);
  }

  // A paragraph of `words`; each image or toc in it a block of its own, where it stands.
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
    if (!m) return null;
    const body = l.trimEnd();
    const n = m[1].length;
    const end = body.length - n;
    if (end <= n || body.slice(end) !== m[1] || body[end - 1] === '=' || !/[ \t]/.test(body[end - 1])) return null;
    return { level: n, words: body.slice(n, end).trim() };
  };
  // A {{{ line with no }}} on it opens a code block; one with its }}} is inline code in its paragraph.
  const fence = (l) => (OPEN.test(l) && !l.includes('}}}') ? OPEN.exec(l)[1].length : 0);
  const opens = (l) => heading(l) || ROW.test(l) || RULE.test(l) || fence(l) || ITEM.test(l);
  // A table row's cells, split at the || outside [[ ]], {{ }}, << >> and {{{ }}}.
  function cells(row) {
    const s = row.trim().replace(/^\|\|/, '');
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
      const open = s.startsWith('{{{', i) ? ['{{{', '}}}'] : PAIRS[two] ? [two, PAIRS[two]] : null;
      if (open) {
        const at = end(open[1], i + open[0].length);
        if (at !== -1) i = at + open[1].length - 1;
      } else if (two === '||') {
        parts.push(s.slice(start, i));
        start = i + 2;
        i++;
      }
    }
    if (s.slice(start).trim() !== '') parts.push(s.slice(start));
    // An empty part is a |||| span; a <...> before a cell's words its span or style: both dropped.
    const out = [];
    for (const p of parts) {
      const markup = /^[ \t]*<(?!<)[^<>]*>/.exec(p);
      if (p === '' || markup) note('table span');
      if (p !== '') out.push(markup ? p.slice(markup[0].length) : p);
    }
    return out;
  }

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
    let h;
    let b;
    // ## comments anywhere, and the # processing lines (#pragma, #format, #acl) atop the page, are left out.
    if (l.startsWith('##') || (top && l.startsWith('#'))) {
      k++;
      continue;
    }
    top = false;
    if (BLANK.test(l)) k++;
    else if ((b = fence(l)) && !noClose.has(b)) {
      // Closed by a line of as many }; with none to the end, no later fence of as many braces is either.
      const shut = '}'.repeat(b);
      let c = k + 1;
      while (c < all.length && pay(c) && all[c].trim() !== shut) c++;
      if (c >= all.length || meter.over) {
        if (c >= all.length) noClose.add(b);
        continue;
      }
      const body = [l.slice(OPEN.exec(l)[0].length), ...all.slice(k + 1, c)];
      if (body[0].trim() === '') body.shift();
      // #!python, or #!highlight python, names the language.
      const bang = /^#!([\w+-]+)(?:[ \t]+([\w+-]+))?/.exec(body[0] ?? '');
      if (bang) body.shift();
      const lang = bang && (bang[1] === 'highlight' ? bang[2] : bang[1]);
      own({ type: 'code', value: body.join('\n'), ...(lang ? { lang: lang.toLowerCase() } : {}) });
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
          items.at(-1).words += ` ${all[k].trim()}`;
          continue;
        }
        let indent = m[1].length;
        const ordered = m[2] !== '*';
        while (stack.length && stack.at(-1).indent > indent) stack.pop();
        if (stack.length >= MOST_LISTS && stack.at(-1).indent < indent) indent = stack.at(-1).indent;
        let last = stack.at(-1);
        if (!last || last.indent < indent || last.list.ordered !== ordered) {
          // #n on the item that opens an ordered list is its start; on a later item MoinMoin reads none.
          const start = ordered && m[3] !== undefined ? Number(m[3]) : 1;
          const list = { type: 'list', ordered, ...(Number.isSafeInteger(start) && start !== 1 ? { start } : {}), items: [] };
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
    } else if (ROW.test(l)) {
      const rows = [];
      const first = k;
      for (; k < all.length && pay(k) && ROW.test(all[k]); k++) {
        const parts = cells(all[k]);
        if (!meter.spend(parts.length * CELL_WORK)) break;
        if (parts.length) rows.push(parts.map((p) => flat(inline(p))));
      }
      let width = 0;
      for (const r of rows) width = Math.max(width, r.length);
      if (!meter.spend(width * rows.length * CELL_WORK)) k = first;
      else if (rows.length) own({ type: 'table', rows: rows.map((r) => r.concat(Array.from({ length: width - r.length }, () => []))) });
    } else {
      const words = [l];
      for (k++; k < all.length && pay(k) && !BLANK.test(all[k]) && !opens(all[k]) && !all[k].startsWith('##'); k++) words.push(all[k]);
      paragraph(words.join(' '));
    }
  }

  let title;
  const h1s = blocks.filter((b) => b.type === 'heading' && b.level === 1);
  if (blocks[0]?.type === 'heading' && blocks[0].level === 1 && h1s.length === 1 && blocks[0].content.every((n) => n.type === 'text' && !n.marks)) {
    title = plain(blocks.shift().content);
  }
  const notices = [...kept].map(([kind, { line: at, path, count }]) =>
    kind === 'table span'
      ? { code: 'moin_table_markup_dropped', importer: 'moinmoin', path, line: at, count, fix: 'cell spans and styles (|||| and <...>) have no doc form; the cells keep their words' }
      : { code: 'markup_kept_as_text', importer: 'moinmoin', path, line: at, kind, count, fix: `<<${kind}>> is a wiki macro with no doc form; its words are kept` },
  );
  if (cut) {
    cut.path = `/blocks/${Math.max(0, blocks.indexOf(cutAt))}`;
    notices.push(cut);
  }
  return { doc: { ...(title ? { title } : {}), blocks }, notices };
}
