// SPDX-License-Identifier: Apache-2.0
// fromXWiki: an XWiki 2.1 page as a doc. Read block by block:
//   = to ====== with the same run closing   headings; a lone first level 1 of plain words is the title
//   ** // __ -- ## ^^ ,, {{{ }}} \\ ~x       strong, em, underline, strikethrough, code, sup, sub, verbatim code, a
//                                          break and an escaped character
//   [[Space.Page]] [[words>>ref||params]]  links: a page its doc beside this one (./slug.json), attach: a file
//                                          beside it, an address through safeUrl; never fetched
//   http:// and https:// addresses         links, the sentence's stop left out
//   [[image:x.png||alt="words"]]           images through safeImageUrl, never read; out of the folder: words
//   * ** 1. 11.                            lists, nested by how many markers lead the item
//   |= head | cell                         table rows, a first row of |= cells the head
//   > >>  ----                             a quote, its levels as one; a divider
//   {{code language="x"}} … {{/code}}      a code block
//   {{info}} {{warning}} {{error}}         callouts of those tones, their body read as blocks
//   {{toc/}}                               a contents block
//   {{velocity}} {{groovy}} {{python}} {{html}}  their bodies kept as plain text, never run, one notice per name
//   any other {{macro}}                    keeps its words, one notice per name; {{ words }} with no macro's name
//                                          are the words as written
// Every line is charged to the import's work meter (import-work.js) before it is read, every inline run and
// table cell as it is read; where the work passes the budget the rest is one plain paragraph with the
// budget's notice. Each closer is searched for once from where the last search for it stopped.

import { MAX_VALUE_DEPTH } from '@portable-doc/validate';
import { toneOf } from './admonition-import.js';
import { slug } from './heading-anchors.js';
import { CELL_WORK, budgetNotice, meterFor } from './import-work.js';
import { safeImageUrl, safeUrl } from './util.js';

const text = (value) => ({ type: 'text', value });
const BLANK = /^[ \t]*$/;
const HEADING = /^[ \t]*(={1,6})(?!=)/;
const ITEM = /^[ \t]*([*1]+)(\.?)[ \t]+/;
function itemOf(l) {
  const m = ITEM.exec(l);
  if (!m) return null;
  const hasOne = m[1].includes('1');
  if (hasOne ? m[2] !== '.' : m[2] !== '') return null;
  return { length: m[0].length, level: Math.min(MOST_LISTS, m[1].length), ordered: m[1].endsWith('1') };
}
const ROW = /^[ \t]*\|/;
const RULE = /^[ \t]*-{4,}[ \t]*$/;
const QUOTE = /^>+[ \t]?/;
const TAG_HEAD = /(\/?)([A-Za-z][\w.-]*)/y;
// What {{ }} hold where they are a macro's tag: a name, or / and a name, and nothing joined on to it.
const MACRO_TAG = /^\/?[A-Za-z][\w.-]*(?:[ \t]*$|[\s/])/;
const RAW_CLOSE_AT = /\{\{\/([A-Za-z][\w.-]*)[ \t]*\}\}/y;
const PLAIN_LINE = { inQuote: false, isHeadingOrRow: false, isItem: false, isBlockMacro: false };
const PARAM = /([\w-]+)[ \t]*=[ \t]*(?:"((?:[^"~\\]|~[~\\"\]{}]|~(?![~\\"\]{}])|\\[\s\S])*)"|'((?:[^'~\\]|~[~\\'\]{}]|~(?![~\\'\]{}])|\\[\s\S])*)')/g;
const WEB = /https?:\/\/[^\s<>"'[\]{}|]+/y;
const WORD = /[\p{L}\p{N}]/u;
const MARKS = { '**': 'strong', '//': 'em', __: 'underline', '--': 'strikethrough', '##': 'code', '^^': 'sup', ',,': 'sub' };
const CALLOUTS = new Set(['info', 'warning', 'error', 'success']);
const SCRIPTS = new Set(['velocity', 'groovy', 'python', 'html']);
const RAW_MACROS = new Set(['code', 'verbatim', 'velocity', 'groovy', 'python', 'html']);
const skipEscape = (s, i) => (i + 1 < s.length ? i + 1 + (s.codePointAt(i + 1) > 0xffff ? 2 : 1) : i + 1);
function trimBlankLines(body) {
  if (body.length <= 1) return body;
  let lo = 0;
  let hi = body.length - 1;
  while (lo < hi && BLANK.test(body[lo])) lo++;
  while (hi > lo && BLANK.test(body[hi])) hi--;
  return lo === 0 && hi === body.length - 1 ? body : body.slice(lo, hi + 1);
}
function escapedAt(s, i) {
  let n = 0;
  while (i - 1 - n >= 0 && s[i - 1 - n] === '~') n++;
  return n % 2 === 1;
}
function unescapeTilde(s) {
  if (!s.includes('~')) return s;
  let out = '';
  for (let i = 0; i < s.length; i++) {
    if (s[i] === '~' && i + 1 < s.length) {
      const ch = String.fromCodePoint(s.codePointAt(i + 1));
      out += ch;
      i += ch.length;
    } else out += s[i];
  }
  return out;
}
function isParamTildeEscaped(code, quoteCode) {
  return code === 126 || code === 92 || code === quoteCode || code === 93 || code === 123 || code === 125;
}
function unescapeParam(s, quote) {
  if (!s.includes('~') && !s.includes('\\')) return s;
  const quoteCode = quote.charCodeAt(0);
  let out = '';
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c === 126 && i + 1 < s.length && isParamTildeEscaped(s.charCodeAt(i + 1), quoteCode)) {
      out += s[++i];
    } else if (c === 92 && i + 1 < s.length) {
      out += s[++i];
    } else {
      out += s[i];
    }
  }
  return out;
}
// Build a map of openPos -> closePos for all balanced {{{...}}} verbatim spans in `s`.
// Outside verbatim, ~ escapes the next character (so ~{{{ does not open verbatim); when `skipSpans`
// is true, closed [[...]] links and {{...}} macro tags are also skipped so literal {{{ inside them
// cannot desync verbatim nesting. Inside verbatim, content is literal while nested {{{...}}} balances in O(N).
function buildVerbatimMap(s, skipSpans = true) {
  const map = new Map();
  const st = [];
  let macroCache = null;
  let linkCache = null;
  for (let i = 0; i < s.length; ) {
    const c = s.charCodeAt(i);
    if (st.length === 0) {
      if (c === 126) {
        i = skipEscape(s, i);
      } else if (c === 123 && s.charCodeAt(i + 1) === 123) {
        if (s.charCodeAt(i + 2) === 123) {
          st.push(i);
          i += 3;
        } else if (skipSpans) {
          if (!macroCache) macroCache = newMacroCache();
          const mEnd = scanMacroEnd(s, i + 2, macroCache);
          i = mEnd !== -1 ? mEnd + 2 : i + 2;
        } else {
          i += 2;
        }
      } else if (skipSpans && c === 91 && s.charCodeAt(i + 1) === 91) {
        if (!linkCache) linkCache = newLinkCache();
        const span = scanLinkSpan(s, i + 2, linkCache);
        i = span ? span.end + 2 : i + 2;
      } else if (c === 125 && s.charCodeAt(i + 1) === 125 && s.charCodeAt(i + 2) === 125) {
        i += 3;
      } else {
        i++;
      }
    } else if (c === 123 && s.charCodeAt(i + 1) === 123 && s.charCodeAt(i + 2) === 123) {
      st.push(i);
      i += 3;
    } else if (c === 125 && s.charCodeAt(i + 1) === 125 && s.charCodeAt(i + 2) === 125) {
      map.set(st.pop(), i);
      i += 3;
    } else {
      i++;
    }
  }
  return map;
}
// Find the closing quote `quoteCode` (34 '"' or 39 "'") starting at `start`, matching PARAM's exact
// ~-escape ([~\\\]\{\}] + quote) and \-escape (any char) rules, memoized in `memo` for strict O(N) total time.
function findQuoteEnd(s, start, quoteCode, memo) {
  if (start >= s.length) return -1;
  if (memo[start] !== -2) return memo[start];
  const path = [];
  let q = start;
  let res = -1;
  while (q < s.length) {
    if (memo[q] !== -2) {
      res = memo[q];
      break;
    }
    path.push(q);
    const qc = s.charCodeAt(q);
    if (qc === 126 && q + 1 < s.length && isParamTildeEscaped(s.charCodeAt(q + 1), quoteCode)) q += 2;
    else if (qc === 92 && q + 1 < s.length) q += 2;
    else if (qc === quoteCode) {
      res = q;
      break;
    } else q++;
  }
  for (let k = 0; k < path.length; k++) memo[path[k]] = res;
  return res;
}
// Find the next unescaped ## at index >= `from` in O(N) amortized time for monotonically increasing `from`.
function findMonoClose(s, from, state) {
  if (state.next !== -1 && state.next < from) {
    let at = s.indexOf('##', from);
    while (at !== -1 && escapedAt(s, at)) at = s.indexOf('##', at + 1);
    state.next = at;
  }
  return state.next;
}
// XWiki 2.1 link labels go through one outer ~ escape layer before inline parsing; {{{...}}} verbatim spans stay untouched.
function unescapeLinkLabel(s) {
  if (!s.includes('~')) return s;
  let out = '';
  let verbMap = null;
  for (let i = 0; i < s.length; i++) {
    if (s.startsWith('{{{', i)) {
      if (!verbMap) verbMap = buildVerbatimMap(s);
      const verbEnd = verbMap.get(i) ?? -1;
      if (verbEnd !== -1) {
        out += s.slice(i, verbEnd + 3);
        i = verbEnd + 2;
        continue;
      }
    }
    if (s[i] === '~' && i + 1 < s.length) {
      const ch = String.fromCodePoint(s.codePointAt(i + 1));
      out += ch;
      i += ch.length;
    } else out += s[i];
  }
  return out;
}
function newLinkCache(verbRef) {
  return {
    nextClose: -2,
    p1Pos: 0,
    p1Stop: null,
    p1Arrows: [],
    p1ArrowCursor: 0,
    p2Memo: null,
    dqMemo: null,
    sqMemo: null,
    verbRef: verbRef ?? { map: null },
  };
}
function scanLinkPhase2(s, start, cache) {
  if (start >= s.length) return -1;
  if (!cache.p2Memo) cache.p2Memo = new Int32Array(s.length + 1).fill(-2);
  const memo = cache.p2Memo;
  if (memo[start] !== -2) return memo[start];
  const path = [];
  let p = start;
  let res = -1;
  while (p < s.length) {
    if (memo[p] !== -2) {
      res = memo[p];
      break;
    }
    path.push(p);
    const c = s.charCodeAt(p);
    if (c === 126) {
      p = skipEscape(s, p);
    } else if (c === 34) {
      if (!cache.dqMemo) cache.dqMemo = new Int32Array(s.length + 1).fill(-2);
      const qEnd = findQuoteEnd(s, p + 1, 34, cache.dqMemo);
      if (qEnd === -1) {
        res = -1;
        break;
      }
      p = qEnd + 1;
    } else if (c === 39) {
      if (!cache.sqMemo) cache.sqMemo = new Int32Array(s.length + 1).fill(-2);
      const qEnd = findQuoteEnd(s, p + 1, 39, cache.sqMemo);
      if (qEnd === -1) {
        res = -1;
        break;
      }
      p = qEnd + 1;
    } else if (c === 93 && s.charCodeAt(p + 1) === 93) {
      res = p;
      break;
    } else {
      p++;
    }
  }
  for (let k = 0; k < path.length; k++) memo[path[k]] = res;
  return res;
}
// Scan a [[...]] link/image span starting right after '[[' in strict O(N) total time across all
// monotonically increasing `start` positions, respecting ~-escapes, nested {{{...}}} verbatim spans,
// and quoted parameter values ("..." / '...') after ||.
function scanLinkSpan(s, start, cache) {
  if (cache.nextClose === -2) cache.nextClose = s.indexOf(']]', start);
  else if (cache.nextClose !== -1 && cache.nextClose < start) cache.nextClose = s.indexOf(']]', start);
  if (cache.nextClose === -1) return null;

  if (cache.p1Stop !== null && start > cache.p1Stop.pos) {
    cache.p1Stop = null;
    cache.p1Arrows.length = 0;
    cache.p1ArrowCursor = 0;
  }
  if (cache.p1Stop === null && cache.p1Pos < s.length) {
    if (start > cache.p1Pos) cache.p1Pos = start;
    let j = cache.p1Pos;
    while (j < s.length) {
      const c = s.charCodeAt(j);
      if (c === 126) {
        j = skipEscape(s, j);
      } else if (c === 123 && s.charCodeAt(j + 1) === 123 && s.charCodeAt(j + 2) === 123) {
        if (!cache.verbRef.map) cache.verbRef.map = buildVerbatimMap(s, false);
        const vEnd = cache.verbRef.map.get(j) ?? -1;
        j = vEnd !== -1 ? vEnd + 3 : j + 3;
      } else if (c === 62 && s.charCodeAt(j + 1) === 62) {
        cache.p1Arrows.push(j);
        j += 2;
      } else if (c === 124 && s.charCodeAt(j + 1) === 124) {
        cache.p1Stop = { pos: j, isBar: true };
        j += 2;
        break;
      } else if (c === 93 && s.charCodeAt(j + 1) === 93) {
        cache.p1Stop = { pos: j, isBar: false };
        j += 2;
        break;
      } else {
        j++;
      }
    }
    cache.p1Pos = j;
  }
  if (cache.p1Stop === null) return null;
  while (cache.p1ArrowCursor < cache.p1Arrows.length && cache.p1Arrows[cache.p1ArrowCursor] < start) {
    cache.p1ArrowCursor++;
  }
  const arrow = cache.p1ArrowCursor < cache.p1Arrows.length ? cache.p1Arrows[cache.p1ArrowCursor] : -1;
  if (!cache.p1Stop.isBar) return { end: cache.p1Stop.pos, arrow, bar: -1 };

  const bar = cache.p1Stop.pos;
  const end = scanLinkPhase2(s, bar + 2, cache);
  return end === -1 ? null : { end, arrow, bar };
}
function newMacroCache() {
  return { nextClose: -2, noCloseFrom: Infinity, memo: null, dqMemo: null, sqMemo: null };
}
// Scan a {{name ...}} macro opener from `start` to its closing `}}`, skipping quoted attribute values
// ("..." / '...' with ~ and \ escapes) in strict O(N) total time in any call order.
function scanMacroEnd(s, start, cache = newMacroCache()) {
  if (start >= s.length || start >= cache.noCloseFrom) return -1;
  if (s.charCodeAt(start) === 125 && s.charCodeAt(start + 1) === 125) return start;
  if (cache.nextClose < start) {
    const at = s.indexOf('}}', start);
    if (at === -1) {
      cache.noCloseFrom = Math.min(cache.noCloseFrom, start);
      return -1;
    }
    cache.nextClose = at;
  }
  if (!cache.memo) cache.memo = new Int32Array(s.length + 1).fill(-2);
  const memo = cache.memo;
  if (memo[start] !== -2) return memo[start];
  const path = [];
  let p = start;
  let res = -1;
  while (p < s.length) {
    if (memo[p] !== -2) {
      res = memo[p];
      break;
    }
    path.push(p);
    const c = s.charCodeAt(p);
    if (c === 126) {
      p = skipEscape(s, p);
    } else if (c === 34) {
      if (!cache.dqMemo) cache.dqMemo = new Int32Array(s.length + 1).fill(-2);
      const qEnd = findQuoteEnd(s, p + 1, 34, cache.dqMemo);
      if (qEnd === -1) {
        res = -1;
        break;
      }
      p = qEnd + 1;
    } else if (c === 39) {
      if (!cache.sqMemo) cache.sqMemo = new Int32Array(s.length + 1).fill(-2);
      const qEnd = findQuoteEnd(s, p + 1, 39, cache.sqMemo);
      if (qEnd === -1) {
        res = -1;
        break;
      }
      p = qEnd + 1;
    } else if (c === 125) {
      res = s.charCodeAt(p + 1) === 125 ? p : -1;
      break;
    } else {
      p++;
    }
  }
  for (let k = 0; k < path.length; k++) memo[path[k]] = res;
  return res;
}
// Match a leading {{name ...}} opener in O(line.length) without regex backtracking, skipping quoted attribute values.
function leadingMacro(l) {
  let i = 0;
  while (i < l.length && (l[i] === ' ' || l[i] === '\t')) i++;
  if (l.charCodeAt(i) !== 123 || l.charCodeAt(i + 1) !== 123) return null;
  TAG_HEAD.lastIndex = i + 2;
  const hm = TAG_HEAD.exec(l);
  if (!hm || hm[1] === '/') return null;
  const end = scanMacroEnd(l, TAG_HEAD.lastIndex);
  if (end === -1) return null;
  return { openPos: i, name: hm[2], tail: l.slice(TAG_HEAD.lastIndex, end), fullLen: end + 2 };
}
// A path that leaves the page's folder: a .. step, or led by / or \.
const OUTSIDE = /^[/\\]|(?:^|[/\\])\.\.(?:[/\\]|$)/;
// The most lists built one in another, and the most macros read one in another.
const MOST_LISTS = 8;
const MOST_MACROS = 8;

function merge(nodes) {
  const out = [];
  for (const n of nodes) {
    if (n.type === 'text' && !n.marks && out.at(-1)?.type === 'text' && !out.at(-1).marks) out.at(-1).value += n.value;
    else if (n.type !== 'text' || n.value !== '') out.push(n);
  }
  return out;
}
const unblock = (nodes) => merge(nodes.map((n) => (n.type === 'file' ? text(n.block.type === 'image' ? n.block.alt ?? n.block.src : '') : n)));
function flat(nodes) {
  const out = unblock(nodes);
  if (out[0]?.type === 'text' && !out[0].marks) out[0] = text(out[0].value.trimStart());
  if (out.at(-1)?.type === 'text' && !out.at(-1).marks) out[out.length - 1] = text(out.at(-1).value.trimEnd());
  return out.filter((n) => n.type !== 'text' || n.value !== '');
}
const plain = (nodes) => nodes.map((n) => (n.type === 'text' || n.type === 'code' ? n.value : plain(n.children ?? []))).join('');
const params = (s) =>
  Object.fromEntries([...s.matchAll(PARAM)].map((m) => [m[1].toLowerCase(), unescapeParam(m[2] ?? m[3], m[2] !== undefined ? '"' : "'")]));
function urlEnd(url) {
  let end = url.length;
  while (end > 0 && '.,;:!?'.includes(url[end - 1])) end--;
  if (url[end - 1] === ')' && !url.slice(0, end).includes('(')) end--;
  return url.slice(0, end);
}

/** An XWiki 2.1 page as { doc, notices }. `limits`: the import's limits or its work meter. Never throws. */
export function fromXWiki(xwiki, limits) {
  const meter = meterFor(limits);
  const all = (typeof xwiki === 'string' ? xwiki : '').replace(/^﻿/, '').replace(/\r\n?/g, '\n').split('\n');
  if (all.at(-1) === '') all.pop();
  const blocks = [];
  const kept = new Map();
  let line = 1;
  let cut = null;
  let cutAt = null;
  const note = (kind) => {
    const seen = kept.get(kind);
    if (seen) seen.count++;
    else kept.set(kind, { line, path: `/blocks/${blocks.length}`, count: 1 });
  };

  // A link's address: a scheme through safeUrl, attach: a file beside the page, a page reference its doc.
  function address(ref, anchor) {
    const t = ref.trim().replace(/^(?:doc|page|space):/i, '').replace(/^url:/i, '');
    if (/^attach:/i.test(t)) {
      const file = t.slice(7).split('@').at(-1).trim();
      return file && !OUTSIDE.test(file) ? safeUrl(`./${file.replace(/\s/g, '%20')}`) : null;
    }
    if (/^[a-z][a-z0-9+.-]*:/i.test(t)) return safeUrl(t);
    const part = anchor ? `#${slug(anchor.replace(/^H(?=[A-Z])/, ''))}` : '';
    const names = t.split(/(?<!\\)\./).map((n) => n.replace(/\\\./g, '.').trim()).filter(Boolean);
    if (names.length > 1 && names.at(-1) === 'WebHome') names.pop();
    const name = slug(names.at(-1) ?? '');
    if (name === '') return part.length > 1 ? safeUrl(part) : null;
    return safeUrl(`./${name}.json${part.length > 1 ? part : ''}`);
  }

  function image(ref, alt) {
    let t = ref.trim();
    if (!/^https?:/i.test(t)) t = t.split('@').at(-1).trim();
    const src = OUTSIDE.test(t) ? null : safeImageUrl(t);
    return src === null ? null : { type: 'image', src, ...(alt ? { alt } : {}) };
  }

  // Inline nodes of `s`; `linked` inside a link's words, where links and images are their words.
  function inline(s, linked = false, depth = 0) {
    if (!meter.spend(s.length + 1) || depth >= MAX_VALUE_DEPTH) return [text(s)];
    const found = new Map();
    const verbRef = { map: null };
    const linkVerbRef = { map: null };
    const getVerbEnd = (pos) => {
      if (!verbRef.map) verbRef.map = buildVerbatimMap(s);
      return verbRef.map.get(pos) ?? -1;
    };
    const linkCache = newLinkCache(linkVerbRef);
    const macroCache = newMacroCache();
    const closerLinkCaches = new Map();
    const closerMonoStates = new Map();
    // The first place from `from` on where `m` closes. Skips {{{...}}} verbatim, [[...]] links,
    // {{...}} macros, ##...## monospace (when searching for another mark), and ~-escapes in O(N) per mark.
    const closer = (m, from) => {
      let at = found.get(m);
      if (at === undefined || (at !== -1 && at < from)) {
        if (m === '##') {
          at = s.indexOf('##', from);
          while (at !== -1 && escapedAt(s, at)) at = s.indexOf('##', at + 1);
        } else {
          let p = from;
          at = -1;
          while (p < s.length) {
            const ch = s.charCodeAt(p);
            if (ch === 126) {
              p = skipEscape(s, p);
            } else if (ch === 123 && s.charCodeAt(p + 1) === 123) {
              if (s.charCodeAt(p + 2) === 123) {
                const vEnd = getVerbEnd(p);
                p = vEnd !== -1 ? vEnd + 3 : p + 3;
              } else {
                const mEnd = scanMacroEnd(s, p + 2, macroCache);
                p = mEnd !== -1 ? mEnd + 2 : p + 2;
              }
            } else if (ch === 91 && s.charCodeAt(p + 1) === 91) {
              let lc = closerLinkCaches.get(m);
              if (!lc) closerLinkCaches.set(m, (lc = newLinkCache(linkVerbRef)));
              const span = scanLinkSpan(s, p + 2, lc);
              p = span ? span.end + 2 : p + 2;
            } else if (ch === 35 && s.charCodeAt(p + 1) === 35) {
              let ms = closerMonoStates.get(m);
              if (!ms) closerMonoStates.set(m, (ms = { next: -2 }));
              const mEnd = findMonoClose(s, p + 2, ms);
              if (mEnd > p + 2) p = mEnd + 2;
              else if (mEnd === p + 2) p++;
              else p += 2;
            } else if (s.startsWith(m, p) && !(m === '//' && s[p - 1] === ':')) {
              at = p;
              break;
            } else {
              p++;
            }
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
      const two = s.slice(i, i + 2);
      if (c === '~' && i + 1 < s.length) {
        const ch = String.fromCodePoint(s.codePointAt(i + 1));
        i = put(i, i + 1 + ch.length, [text(ch)]);
      } else if (two === '\\\\') {
        i = put(i, i + 2, [text('\n')]);
      } else if (s.startsWith('{{{', i)) {
        const end = getVerbEnd(i);
        if (end === -1) {
          i += 2;
          continue;
        }
        i = put(i, end + 3, [{ type: 'code', value: s.slice(i + 3, end) }]);
      } else if (two === '[[') {
        const span = scanLinkSpan(s, i + 2, linkCache);
        if (!span) continue;
        const { end, arrow, bar } = span;
        const rawWords = arrow < 0 ? '' : s.slice(i + 2, arrow);
        const refStart = arrow < 0 ? i + 2 : arrow + 2;
        const refEnd = bar < 0 ? end : bar;
        const ref = unescapeTilde(s.slice(refStart, refEnd).trim());
        const p = bar < 0 ? {} : params(s.slice(bar + 2, end));
        let nodes;
        if (/^image:/i.test(ref) && !rawWords) {
          const img = linked ? null : image(ref.slice(6), p.alt ?? '');
          nodes = [img ? { type: 'file', block: img } : text(p.alt || ref.slice(6))];
        } else {
          const words = unescapeLinkLabel(rawWords);
          const kids = words.trim() ? flat(inline(words, true, depth + 1)) : [text(ref.replace(/^(?:doc|page|space|url|attach):/i, ''))];
          const href = linked ? null : address(ref, p.anchor);
          nodes = href === null ? kids : [{ type: 'link', href, children: kids }];
        }
        i = put(i, end + 2, nodes);
      } else if (two === '{{') {
        const end = scanMacroEnd(s, i + 2, macroCache);
        if (end === -1) continue;
        const tag = s.slice(i + 2, end);
        // No macro: the words stay, their marks and links read as in any text.
        if (!MACRO_TAG.test(tag) && /\S/.test(tag)) {
          i++;
          continue;
        }
        const m = /^([A-Za-z][\w.-]*)/.exec(tag);
        let nodes = [];
        if (m && tag.endsWith('/')) {
          const p = params(tag);
          if (m[1].toLowerCase() === 'toc' && !linked) {
            const most = Number(p.depth);
            nodes = [{ type: 'file', block: { type: 'toc', ...(Number.isInteger(most) && most >= 1 && most <= 6 ? { depth: most } : {}) } }];
          } else {
            note(m[1]);
            nodes = [text(Object.values(p).join(' '))];
          }
        } else if (m) note(m[1]);
        i = put(i, end + 2, nodes);
      } else if (MARKS[two] && !(two === '//' && s[i - 1] === ':')) {
        const end = closer(two, i + 2);
        if (end === -1 || end === i + 2) continue;
        const type = MARKS[two];
        const body = s.slice(i + 2, end);
        let nodes;
        if (type === 'code') nodes = [{ type: 'code', value: unescapeTilde(body) }];
        else {
          const kids = flat(inline(body, linked, depth + 1));
          nodes = type === 'sup' || type === 'sub' ? [{ type: 'text', value: plain(kids), marks: [type] }] : [{ type, children: unblock(kids) }];
        }
        i = put(i, end + 2, nodes);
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

  // A paragraph of `words` into `out`; each image or toc in it a block of its own, where it stands.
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

  const heading = (l) => {
    const m = HEADING.exec(l);
    if (!m) return null;
    const n = m[1].length;
    let body = l.slice(m[0].length).trimEnd();
    if (body.endsWith(m[1]) && body[body.length - n - 1] !== '=') body = body.slice(0, -n);
    return { level: n, words: body.trim() };
  };
  // A table row's cells, split at the | outside [[ ]] and {{ }}; a ~ escapes the character after it.
  function cells(row) {
    const s = row.trim().slice(1);
    const parts = [];
    const verbRef = { map: null };
    const linkCache = newLinkCache();
    const macroCache = newMacroCache();
    let start = 0;
    for (let i = 0; i < s.length; i++) {
      const two = s.slice(i, i + 2);
      if (s[i] === '~') i++;
      else if (s.startsWith('{{{', i)) {
        if (!verbRef.map) verbRef.map = buildVerbatimMap(s);
        const at = verbRef.map.get(i) ?? -1;
        if (at !== -1) i = at + 2;
      } else if (two === '[[') {
        const span = scanLinkSpan(s, i + 2, linkCache);
        if (span) i = span.end + 1;
      } else if (two === '{{') {
        const at = scanMacroEnd(s, i + 2, macroCache);
        if (at !== -1) i = at + 1;
      } else if (s[i] === '|') {
        parts.push(s.slice(start, i));
        start = i + 1;
      }
    }
    if (s.slice(start).trim() !== '') parts.push(s.slice(start));
    return parts;
  }

  // The blocks of `lines` (the page's lines from `base` on), `depth` macros in, added to `out`.
  function parse(lines, base, depth, out = []) {
    let charged = 0;
    const pay = (j) => {
      for (; charged <= j && charged < lines.length; charged++) meter.spend(2 * (lines[charged].length + 2));
      return !meter.over;
    };
    // Pre-scan macro open/close pairs and ((( ... ))) group boundaries in O(N) time, skipping raw-text spans
    // ({{code}}, {{verbatim}}, script macros, nested {{{...}}}, ##...## monospace, [[...]] spans, and ~-escapes).
    const opens = (l) => {
      const c0 = l.charCodeAt(0);
      if (c0 !== 32 && c0 !== 9 && c0 !== 61 && c0 !== 124 && c0 !== 45 && c0 !== 42 && c0 !== 49 && c0 !== 62 && c0 !== 123) return false;
      return HEADING.test(l) || ROW.test(l) || RULE.test(l) || itemOf(l) !== null || QUOTE.test(l) || leadingMacro(l) !== null;
    };
    const isMonoBoundary = (inner) => {
      if (inner.length === 0) return true;
      const c0 = inner.charCodeAt(0);
      if (c0 !== 32 && c0 !== 9 && c0 !== 61 && c0 !== 124 && c0 !== 45 && c0 !== 42 && c0 !== 49 && c0 !== 62 && c0 !== 123) return false;
      return BLANK.test(inner) || opens(inner);
    };
    const computeLineInfo = (l) => {
      const c0 = l.charCodeAt(0);
      if (c0 !== 32 && c0 !== 9 && c0 !== 62 && c0 !== 61 && c0 !== 124 && c0 !== 42 && c0 !== 49 && c0 !== 123) {
        return PLAIN_LINE;
      }
      const inQuote = QUOTE.test(l);
      const isHeadingOrRow = !inQuote && (HEADING.test(l) || ROW.test(l));
      const isItem = !inQuote && !isHeadingOrRow && itemOf(l) !== null;
      const lm = !inQuote && !isHeadingOrRow && !isItem ? leadingMacro(l) : null;
      return { inQuote, isHeadingOrRow, isItem, isBlockMacro: lm !== null && !lm.tail.endsWith('/') };
    };
    let scanned = false;
    let rawCloses = null;
    let macroMatches = null;
    let groupMatches = null;
    const next = new Map();
    const scanStructure = () => {
      if (scanned) return;
      scanned = true;
      rawCloses = new Map();
      macroMatches = new Map();
      groupMatches = new Map();
      const allMacroCloses = [];
      const allGroupCloses = [];
      const macroTokens = new Map();
      const groupTokens = [];
      for (let rj = 0; rj < lines.length; rj++) {
        if (meter.over) break;
        const rrow = lines[rj];
        for (let p = rrow.indexOf('{{/'); p !== -1; p = rrow.indexOf('{{/', p + 3)) {
          if (escapedAt(rrow, p)) continue;
          RAW_CLOSE_AT.lastIndex = p;
          const m = RAW_CLOSE_AT.exec(rrow);
          if (m) {
            const lower = m[1].toLowerCase();
            if (RAW_MACROS.has(lower)) {
              const at = rawCloses.get(lower) ?? rawCloses.set(lower, []).get(lower);
              at.push({ line: rj, pos: p, len: m[0].length });
            }
          }
        }
      }
      let verbMap = null;
      const matchVerbatimFrom = (startLine, startCol) => {
        if (!verbMap) {
          verbMap = new Map();
          const st = [];
          const verbRawCursor = new Map();
          let lj = 0;
          let li = 0;
          let lrow = lines[0] ?? '';
          let verbMacroCache = null;
          let verbLinkCache = null;
          let spentLine = -1;
          const vJumpTo = (lineIdx, colIdx) => {
            if (lineIdx !== lj) {
              lj = lineIdx;
              lrow = lines[lj] ?? '';
              verbMacroCache = null;
              verbLinkCache = null;
            }
            li = colIdx;
          };
          while (lj < lines.length && !meter.over) {
            if (lj !== spentLine) {
              spentLine = lj;
              if (!meter.spend(lrow.length + 1)) break;
            }
            if (li >= lrow.length) {
              vJumpTo(lj + 1, 0);
              continue;
            }
            const c = lrow.charCodeAt(li);
            if (st.length === 0) {
              if (c === 126) {
                li = skipEscape(lrow, li);
                continue;
              }
              if (c === 123 && lrow.charCodeAt(li + 1) === 123) {
                if (lrow.charCodeAt(li + 2) === 123) {
                  st.push({ line: lj, pos: li });
                  li += 3;
                  continue;
                }
                TAG_HEAD.lastIndex = li + 2;
                const hm = TAG_HEAD.exec(lrow);
                if (hm) {
                  const isClose = hm[1] === '/';
                  const lower = hm[2].toLowerCase();
                  const afterName = TAG_HEAD.lastIndex;
                  if (isClose) {
                    let p = afterName;
                    while (p < lrow.length && (lrow.charCodeAt(p) === 32 || lrow.charCodeAt(p) === 9)) p++;
                    if (lrow.charCodeAt(p) === 125 && lrow.charCodeAt(p + 1) === 125) {
                      li = p + 2;
                      continue;
                    }
                  } else {
                    if (!verbMacroCache) verbMacroCache = newMacroCache();
                    const end = scanMacroEnd(lrow, afterName, verbMacroCache);
                    if (end !== -1) {
                      const selfClosing = end > afterName && lrow.charCodeAt(end - 1) === 47;
                      const tagEnd = end + 2;
                      if (!selfClosing && RAW_MACROS.has(lower)) {
                        const at = rawCloses.get(lower) ?? [];
                        let p = verbRawCursor.get(lower) ?? 0;
                        while (p < at.length && (at[p].line < lj || (at[p].line === lj && at[p].pos < tagEnd))) p++;
                        verbRawCursor.set(lower, p);
                        if (p < at.length) {
                          const cEnd = at[p];
                          vJumpTo(cEnd.line, cEnd.pos + cEnd.len);
                          continue;
                        }
                      }
                      li = tagEnd;
                      continue;
                    }
                  }
                }
                li += 2;
                continue;
              }
              if (c === 91 && lrow.charCodeAt(li + 1) === 91) {
                if (!verbLinkCache) verbLinkCache = newLinkCache();
                const span = scanLinkSpan(lrow, li + 2, verbLinkCache);
                if (span) {
                  li = span.end + 2;
                  continue;
                }
                li += 2;
                continue;
              }
              if (c === 125 && lrow.charCodeAt(li + 1) === 125 && lrow.charCodeAt(li + 2) === 125) {
                li += 3;
                continue;
              }
              li++;
            } else if (c === 123 && lrow.charCodeAt(li + 1) === 123 && lrow.charCodeAt(li + 2) === 123) {
              st.push({ line: lj, pos: li });
              li += 3;
            } else if (c === 125 && lrow.charCodeAt(li + 1) === 125 && lrow.charCodeAt(li + 2) === 125) {
              const open = st.pop();
              verbMap.set(`${open.line}:${open.pos}`, { line: lj, pos: li });
              li += 3;
            } else {
              li++;
            }
          }
        }
        return verbMap.get(`${startLine}:${startCol}`) ?? null;
      };
      // Pre-pass: index real non-verbatim, non-escaped, non-raw macro and group tokens in document order
      // and compute suffix unmatched closer counts (`availFromHere`) for any position after a closed span.
      // Inside a closed ##...## span (`inMonoEnd`), closers are recorded only in `allMacroCloses`/`allGroupCloses`
      // while neither openers nor closers enter `macroTokens`/`groupTokens`.
      let pj = 0;
      let pi = 0;
      let prow = lines[0] ?? '';
      let preMacroCache = null;
      let preLinkCache = null;
      const preRawCursor = new Map();
      const preGroupLines = [];
      let preLineInfo = null;
      let preLineOpenMacros = 0;
      let preLineMacros = null;
      const preMonoState = { next: -2 };
      let preMonoPosLine = -1;
      let preMonoPosCol = -1;
      let preMonoLimitLine = -1;
      let preMonoQuoteMode = null;
      let inMonoEnd = null;
      const getPreLineInfo = () => {
        if (!preLineInfo) preLineInfo = computeLineInfo(prow);
        return preLineInfo;
      };
      const preFindMonoClose = (startLine, startCol, singleLine, inQuote) => {
        if (singleLine) {
          const at = findMonoClose(lines[startLine], startCol, preMonoState);
          return at === -1 ? null : { line: startLine, pos: at };
        }
        if (preMonoQuoteMode === inQuote) {
          if (preMonoPosLine !== -1) {
            if (preMonoPosLine > startLine || (preMonoPosLine === startLine && preMonoPosCol >= startCol)) {
              return { line: preMonoPosLine, pos: preMonoPosCol };
            }
          } else if (startLine < preMonoLimitLine) {
            return null;
          }
        }
        preMonoQuoteMode = inQuote;
        let r = startLine;
        let c = startCol;
        while (r < lines.length && !meter.over) {
          const rRow = lines[r];
          if (r > startLine) {
            if (!meter.spend(1)) break;
            if (inQuote ? !QUOTE.test(rRow) : isMonoBoundary(rRow)) {
              preMonoPosLine = -1;
              preMonoPosCol = -1;
              preMonoLimitLine = r;
              return null;
            }
            c = 0;
          }
          let at = rRow.indexOf('##', c);
          while (at !== -1 && escapedAt(rRow, at)) at = rRow.indexOf('##', at + 1);
          if (at !== -1) {
            preMonoPosLine = r;
            preMonoPosCol = at;
            return { line: r, pos: at };
          }
          r++;
        }
        preMonoPosLine = -1;
        preMonoPosCol = -1;
        preMonoLimitLine = lines.length;
        return null;
      };
      const preJumpTo = (lineIdx, colIdx) => {
        if (lineIdx !== pj) {
          pj = lineIdx;
          prow = lines[pj] ?? '';
          preMacroCache = null;
          preLinkCache = null;
          preLineInfo = null;
          preLineOpenMacros = 0;
          preLineMacros?.clear();
          preMonoState.next = -2;
        }
        pi = colIdx;
      };
      while (pj < lines.length) {
        if (pi === 0 && !meter.spend(prow.length + 1)) break;
        if (pi >= prow.length) {
          preJumpTo(pj + 1, 0);
          continue;
        }
        if (inMonoEnd) {
          if (pj === inMonoEnd.line && pi === inMonoEnd.pos) {
            inMonoEnd = null;
            pi += 2;
            continue;
          }
          if (pj > inMonoEnd.line || (pj === inMonoEnd.line && pi > inMonoEnd.pos)) {
            inMonoEnd = null;
          }
        }
        const ch = prow.charCodeAt(pi);
        if (ch === 126) {
          pi = skipEscape(prow, pi);
          continue;
        }
        if (ch === 123 && prow.charCodeAt(pi + 1) === 123) {
          if (prow.charCodeAt(pi + 2) === 123) {
            const end = matchVerbatimFrom(pj, pi);
            if (end) {
              if (inMonoEnd && (end.line > inMonoEnd.line || (end.line === inMonoEnd.line && end.pos + 3 > inMonoEnd.pos))) {
                preJumpTo(inMonoEnd.line, inMonoEnd.pos + 2);
                inMonoEnd = null;
                continue;
              }
              preJumpTo(end.line, end.pos + 3);
              continue;
            }
            pi += 3;
            continue;
          }
          TAG_HEAD.lastIndex = pi + 2;
          const hm = TAG_HEAD.exec(prow);
          if (hm) {
            const isClose = hm[1] === '/';
            const lower = hm[2].toLowerCase();
            const afterName = TAG_HEAD.lastIndex;
            if (isClose) {
              let p = afterName;
              while (p < prow.length && (prow.charCodeAt(p) === 32 || prow.charCodeAt(p) === 9)) p++;
              if (prow.charCodeAt(p) === 125 && prow.charCodeAt(p + 1) === 125) {
                if (!RAW_MACROS.has(lower)) {
                  allMacroCloses.push({ line: pj, pos: pi, lower });
                  if (!inMonoEnd) {
                    const toks = macroTokens.get(lower) ?? macroTokens.set(lower, []).get(lower);
                    toks.push({ line: pj, pos: pi, isClose: true, availFromHere: 0 });
                    const ld = preLineMacros?.get(lower) ?? 0;
                    if (ld > 0) {
                      if (ld === 1) preLineMacros.delete(lower);
                      else preLineMacros.set(lower, ld - 1);
                      preLineOpenMacros--;
                    }
                  }
                }
                pi = p + 2;
                continue;
              }
            } else if (!inMonoEnd) {
              if (!preMacroCache) preMacroCache = newMacroCache();
              const end = scanMacroEnd(prow, afterName, preMacroCache);
              if (end !== -1) {
                const selfClosing = end > afterName && prow.charCodeAt(end - 1) === 47;
                const tagEnd = end + 2;
                if (!selfClosing && RAW_MACROS.has(lower)) {
                  const at = rawCloses.get(lower) ?? [];
                  let p = preRawCursor.get(lower) ?? 0;
                  while (p < at.length && (at[p].line < pj || (at[p].line === pj && at[p].pos < tagEnd))) p++;
                  preRawCursor.set(lower, p);
                  if (p < at.length) {
                    const cEnd = at[p];
                    preJumpTo(cEnd.line, cEnd.pos + cEnd.len);
                    continue;
                  }
                } else if (!selfClosing) {
                  const toks = macroTokens.get(lower) ?? macroTokens.set(lower, []).get(lower);
                  toks.push({ line: pj, pos: pi, isClose: false, availFromHere: 0 });
                  preLineOpenMacros++;
                  if (!preLineMacros) preLineMacros = new Map();
                  preLineMacros.set(lower, (preLineMacros.get(lower) ?? 0) + 1);
                }
                pi = tagEnd;
                continue;
              }
            }
          }
          pi += 2;
          continue;
        }
        if (ch === 91 && prow.charCodeAt(pi + 1) === 91) {
          if (!preLinkCache) preLinkCache = newLinkCache();
          const span = scanLinkSpan(prow, pi + 2, preLinkCache);
          if (span) {
            if (inMonoEnd && pj === inMonoEnd.line && span.end + 2 > inMonoEnd.pos) {
              pi = inMonoEnd.pos + 2;
              inMonoEnd = null;
              continue;
            }
            pi = span.end + 2;
            continue;
          }
          pi += 2;
          continue;
        }
        if (ch === 35 && prow.charCodeAt(pi + 1) === 35) {
          if (!inMonoEnd) {
            const info = getPreLineInfo();
            const singleLine = info.isHeadingOrRow
              || (info.isItem && preGroupLines.at(-1) !== pj)
              || (info.isBlockMacro && preLineOpenMacros === 0);
            const mEnd = preFindMonoClose(pj, pi + 2, singleLine, info.inQuote);
            if (mEnd) {
              if (mEnd.line === pj && mEnd.pos === pi + 2) {
                pi++;
                continue;
              }
              inMonoEnd = mEnd;
            }
          }
          pi += 2;
          continue;
        }
        if (ch === 40 && prow.charCodeAt(pi + 1) === 40 && prow.charCodeAt(pi + 2) === 40) {
          if (!inMonoEnd) {
            groupTokens.push({ line: pj, pos: pi, isClose: false, availFromHere: 0 });
            preGroupLines.push(pj);
          }
          pi += 3;
          continue;
        }
        if (ch === 41 && prow.charCodeAt(pi + 1) === 41 && prow.charCodeAt(pi + 2) === 41) {
          allGroupCloses.push({ line: pj, pos: pi });
          if (!inMonoEnd) {
            groupTokens.push({ line: pj, pos: pi, isClose: true, availFromHere: 0 });
            if (preGroupLines.length > 0) preGroupLines.pop();
          }
          pi += 3;
          continue;
        }
        pi++;
      }
      for (const toks of macroTokens.values()) {
        let avail = 0;
        for (let t = toks.length - 1; t >= 0; t--) {
          const tok = toks[t];
          if (tok.isClose) avail++;
          else if (avail > 0) avail--;
          tok.availFromHere = avail;
        }
      }
      {
        let avail = 0;
        for (let t = groupTokens.length - 1; t >= 0; t--) {
          const tok = groupTokens[t];
          if (tok.isClose) avail++;
          else if (avail > 0) avail--;
          tok.availFromHere = avail;
        }
      }
      const macroStacks = new Map();
      let activeMacroCount = 0;
      let stackVer = 0;
      const groupStack = [];
      const rawCursor = new Map();
      let monoPosLine = -1;
      let monoPosCol = -1;
      let monoLimitLine = -1;
      let monoLimitCol = 0;
      let monoQuoteMode = null;
      let monoStackVer = -1;
      let j = 0;
      let i = 0;
      let row = lines[0] ?? '';
      let macroCache = null;
      let linkCache = null;
      const monoState = { next: -2 };
      let lineInfo = null;
      let lineOpenMacros = 0;
      const getLineInfo = () => {
        if (!lineInfo) lineInfo = computeLineInfo(row);
        return lineInfo;
      };
      const lowerBoundPos = (arr, line, col) => {
        let lo = 0;
        let hi = arr.length;
        while (lo < hi) {
          const mid = (lo + hi) >> 1;
          const item = arr[mid];
          if (item.line < line || (item.line === line && item.pos < col)) lo = mid + 1;
          else hi = mid;
        }
        return lo;
      };
      const availAfterPos = (toks, line, col) => {
        if (!toks?.length) return 0;
        const idx = lowerBoundPos(toks, line, col);
        return idx < toks.length ? toks[idx].availFromHere : 0;
      };
      const blockingCloserInSpan = (startLine, startCol, endLine, endCol) => {
        let best = null;
        if (activeMacroCount > 0 && allMacroCloses.length > 0) {
          for (let idx = lowerBoundPos(allMacroCloses, startLine, startCol); idx < allMacroCloses.length; idx++) {
            const cl = allMacroCloses[idx];
            if (cl.line > endLine || (cl.line === endLine && cl.pos >= endCol)) break;
            if (!meter.spend(1)) break;
            const depth = macroStacks.get(cl.lower)?.length ?? 0;
            if (depth > 0 && availAfterPos(macroTokens.get(cl.lower), endLine, endCol + 2) < depth) {
              best = { line: cl.line, pos: cl.pos };
              break;
            }
          }
        }
        if (groupStack.length > 0 && allGroupCloses.length > 0) {
          const idx = lowerBoundPos(allGroupCloses, startLine, startCol);
          if (idx < allGroupCloses.length) {
            const cl = allGroupCloses[idx];
            const inSpan = cl.line < endLine || (cl.line === endLine && cl.pos < endCol);
            const earlier = !best || cl.line < best.line || (cl.line === best.line && cl.pos < best.pos);
            if (inSpan && earlier && meter.spend(1) && availAfterPos(groupTokens, endLine, endCol + 2) < groupStack.length) {
              best = { line: cl.line, pos: cl.pos };
            }
          }
        }
        return best;
      };
      const findMonoCloseMulti = (startLine, startCol, singleLine, inQuote) => {
        if (singleLine) {
          const at = findMonoClose(lines[startLine], startCol, monoState);
          if (at === -1) return null;
          return blockingCloserInSpan(startLine, startCol, startLine, at) ? null : { line: startLine, pos: at };
        }
        if (monoQuoteMode === inQuote && monoStackVer === stackVer) {
          if (monoPosLine !== -1) {
            if (monoPosLine > startLine || (monoPosLine === startLine && monoPosCol >= startCol)) {
              return { line: monoPosLine, pos: monoPosCol };
            }
          } else if (startLine < monoLimitLine || (startLine === monoLimitLine && startCol < monoLimitCol)) {
            return null;
          }
        }
        monoQuoteMode = inQuote;
        monoStackVer = stackVer;
        let r = startLine;
        let c = startCol;
        while (r < lines.length && !meter.over) {
          const rRow = lines[r];
          if (r > startLine) {
            if (!meter.spend(1)) break;
            if (inQuote ? !QUOTE.test(rRow) : isMonoBoundary(rRow)) {
              monoPosLine = -1;
              monoPosCol = -1;
              monoLimitLine = r;
              monoLimitCol = 0;
              return null;
            }
            c = 0;
          }
          let at = rRow.indexOf('##', c);
          while (at !== -1 && escapedAt(rRow, at)) at = rRow.indexOf('##', at + 1);
          if (at !== -1) {
            const blocker = blockingCloserInSpan(startLine, startCol, r, at);
            if (blocker) {
              monoPosLine = -1;
              monoPosCol = -1;
              monoLimitLine = blocker.line;
              monoLimitCol = blocker.pos;
              return null;
            }
            monoPosLine = r;
            monoPosCol = at;
            return { line: r, pos: at };
          }
          r++;
        }
        monoPosLine = -1;
        monoPosCol = -1;
        monoLimitLine = lines.length;
        monoLimitCol = 0;
        return null;
      };
      const jumpTo = (lineIdx, colIdx) => {
        if (lineIdx !== j) {
          j = lineIdx;
          row = lines[j] ?? '';
          macroCache = null;
          linkCache = null;
          monoState.next = -2;
          lineInfo = null;
          lineOpenMacros = 0;
        }
        i = colIdx;
      };
      while (j < lines.length) {
        if (i === 0 && !meter.spend(row.length + 1)) break;
        if (i >= row.length) {
          jumpTo(j + 1, 0);
          continue;
        }
        const ch = row.charCodeAt(i);
        if (ch === 126) {
          i = skipEscape(row, i);
          continue;
        }
        if (ch === 123 && row.charCodeAt(i + 1) === 123) {
          if (row.charCodeAt(i + 2) === 123) {
            const end = matchVerbatimFrom(j, i);
            if (end) {
              jumpTo(end.line, end.pos + 3);
              continue;
            }
            i += 3;
            continue;
          }
          TAG_HEAD.lastIndex = i + 2;
          const hm = TAG_HEAD.exec(row);
          if (hm) {
            const isClose = hm[1] === '/';
            const lower = hm[2].toLowerCase();
            const afterName = TAG_HEAD.lastIndex;
            if (isClose) {
              let p = afterName;
              while (p < row.length && (row.charCodeAt(p) === 32 || row.charCodeAt(p) === 9)) p++;
              if (row.charCodeAt(p) === 125 && row.charCodeAt(p + 1) === 125) {
                const len = p + 2 - i;
                const st = macroStacks.get(lower);
                if (st?.length) {
                  const open = st.pop();
                  activeMacroCount--;
                  stackVer++;
                  if (open.line === j && lineOpenMacros > 0) lineOpenMacros--;
                  macroMatches.set(`${open.line}:${open.pos}`, { line: j, pos: i, len });
                }
                i = p + 2;
                continue;
              }
            } else {
              if (!macroCache) macroCache = newMacroCache();
              const end = scanMacroEnd(row, afterName, macroCache);
              if (end !== -1) {
                const selfClosing = end > afterName && row.charCodeAt(end - 1) === 47;
                const tagEnd = end + 2;
                if (!selfClosing && RAW_MACROS.has(lower)) {
                  const at = rawCloses.get(lower) ?? [];
                  let p = rawCursor.get(lower) ?? 0;
                  while (p < at.length && (at[p].line < j || (at[p].line === j && at[p].pos < tagEnd))) p++;
                  rawCursor.set(lower, p);
                  if (p < at.length) {
                    const cEnd = at[p];
                    jumpTo(cEnd.line, cEnd.pos + cEnd.len);
                    continue;
                  }
                } else if (!selfClosing) {
                  const st = macroStacks.get(lower) ?? macroStacks.set(lower, []).get(lower);
                  st.push({ line: j, pos: i });
                  activeMacroCount++;
                  stackVer++;
                  lineOpenMacros++;
                }
                i = tagEnd;
                continue;
              }
            }
          }
          i += 2;
          continue;
        }
        if (ch === 91 && row.charCodeAt(i + 1) === 91) {
          if (!linkCache) linkCache = newLinkCache();
          const span = scanLinkSpan(row, i + 2, linkCache);
          if (span) {
            i = span.end + 2;
            continue;
          }
          i += 2;
          continue;
        }
        if (ch === 35 && row.charCodeAt(i + 1) === 35) {
          const info = getLineInfo();
          const singleLine = info.isHeadingOrRow
            || (info.isItem && groupStack.at(-1)?.line !== j)
            || (info.isBlockMacro && lineOpenMacros === 0);
          const mEnd = findMonoCloseMulti(j, i + 2, singleLine, info.inQuote);
          if (mEnd) {
            if (mEnd.line === j && mEnd.pos === i + 2) {
              i++;
              continue;
            }
            jumpTo(mEnd.line, mEnd.pos + 2);
            continue;
          }
          i += 2;
          continue;
        }
        if (ch === 40 && row.charCodeAt(i + 1) === 40 && row.charCodeAt(i + 2) === 40) {
          groupStack.push({ line: j, pos: i });
          stackVer++;
          i += 3;
          continue;
        }
        if (ch === 41 && row.charCodeAt(i + 1) === 41 && row.charCodeAt(i + 2) === 41) {
          if (groupStack.length) {
            const open = groupStack.pop();
            stackVer++;
            groupMatches.set(`${open.line}:${open.pos}`, { line: j, pos: i });
          }
          i += 3;
          continue;
        }
        i++;
      }
    };
    const closeOf = (lower, fromLine, fromPos) => {
      scanStructure();
      const at = rawCloses.get(lower) ?? [];
      let p = next.get(lower) ?? 0;
      while (p < at.length && (at[p].line < fromLine || (at[p].line === fromLine && at[p].pos < fromPos))) p++;
      next.set(lower, p);
      return p < at.length ? at[p] : null;
    };
    const macro = (l) => {
      const m = depth < MOST_MACROS ? leadingMacro(l) : null;
      return m && !m.tail.endsWith('/') ? m : null;
    };

    for (let k = 0; k < lines.length;) {
      line = base + k + 1;
      if (!pay(k)) {
        const words = lines.slice(k).join(' ').replace(/\s+/g, ' ').trim();
        if (words) out.push({ type: 'paragraph', content: [text(words)] });
        if (!cut) {
          cutAt = out.at(-1);
          cut = budgetNotice(meter, '', line, lines.length - k);
        }
        break;
      }
      const l = lines[k];
      let h;
      let m;
      let shut = -1;
      let c = -1;
      if (BLANK.test(l)) k++;
      else if ((m = macro(l))) {
        // The body runs to its matching {{/name}} (tracking nesting depth for callouts and container macros).
        const { name, openPos, tail: mTail, fullLen } = m;
        const lower = name.toLowerCase();
        let end = null;
        if (RAW_MACROS.has(lower)) {
          end = closeOf(lower, k, fullLen);
        } else {
          scanStructure();
          end = macroMatches.get(`${k}:${openPos}`) ?? null;
        }
        if (!end) {
          paragraph(l, out);
          k++;
          continue;
        }
        c = end.line;
        shut = end.pos;
        const body = trimBlankLines(c === k ? [l.slice(fullLen, shut)] : [l.slice(fullLen), ...lines.slice(k + 1, c), lines[c].slice(0, shut)]);
        const p = params(mTail);
        if (lower === 'code') {
          const lang = (p.language ?? p.lang ?? '').toLowerCase();
          out.push({ type: 'code', value: body.join('\n'), ...(lang && lang !== 'none' ? { lang } : {}) });
        } else if (CALLOUTS.has(lower)) {
          const inner = parse(body, line - 1, depth + 1);
          const lead = inner[0]?.type === 'paragraph' ? inner.shift().content : [];
          out.push({ type: 'callout', tone: toneOf(lower), ...(p.title ? { title: p.title } : {}), content: lead, ...(inner.length ? { slots: { body: inner } } : {}) });
        } else if (lower === 'verbatim' || SCRIPTS.has(lower)) {
          note(name);
          const value = body.join('\n');
          if (value.trim()) out.push({ type: 'paragraph', content: [text(value)] });
        } else {
          note(name);
          for (const b of parse(body, line - 1, depth + 1)) out.push(b);
        }
        const tail = lines[c].slice(shut + end.len);
        if (!BLANK.test(tail)) paragraph(tail, out);
        k = c + 1;
      } else if ((h = heading(l))) {
        const content = flat(inline(h.words));
        if (content.length) out.push({ type: 'heading', level: h.level, content });
        k++;
      } else if (RULE.test(l)) {
        out.push({ type: 'divider' });
        k++;
      } else if (QUOTE.test(l)) {
        const said = [];
        for (; k < lines.length && pay(k) && QUOTE.test(lines[k]); k++) said.push(lines[k].replace(QUOTE, ''));
        const content = flat(inline(said.join('\n')));
        if (content.length) out.push({ type: 'blockquote', content });
      } else if (itemOf(l)) {
        const lists = [];
        const stack = [];
        const items = [];
        for (; k < lines.length && pay(k) && (m = itemOf(lines[k])); k++) {
          const { level, ordered } = m;
          while (stack.length && stack.at(-1).level > level) stack.pop();
          let last = stack.at(-1);
          if (!last || last.level < level || last.list.ordered !== ordered) {
            const list = { type: 'list', ordered, items: [] };
            if (last && last.level === level) stack.pop();
            const parent = stack.at(-1)?.list.items;
            if (!parent) lists.push(list);
            else {
              if (Array.isArray(parent.at(-1))) parent[parent.length - 1] = { content: parent.at(-1), children: [] };
              parent.at(-1).children.push(list);
            }
            stack.push((last = { level, list }));
          }
          const rest = lines[k].slice(m.length);
          const gm = depth < MOST_MACROS && /^[ \t]*\(\(\(/.exec(rest);
          let gEnd = null;
          let openPos = -1;
          if (gm) {
            scanStructure();
            openPos = m.length + gm[0].length - 3;
            gEnd = groupMatches.get(`${k}:${openPos}`) ?? null;
          }
          if (gEnd) {
            const endLine = gEnd.line;
            const endPos = gEnd.pos;
            const body = trimBlankLines(endLine === k
              ? [lines[k].slice(openPos + 3, endPos)]
              : [lines[k].slice(openPos + 3), ...lines.slice(k + 1, endLine), lines[endLine].slice(0, endPos)]);
            const inner = parse(body, base + k, depth + 1);
            const tail = lines[endLine].slice(endPos + 3);
            if (!BLANK.test(tail)) paragraph(tail, inner);
            const lead = inner[0]?.type === 'paragraph' ? inner.shift().content : [];
            last.list.items.push(inner.length ? { content: lead, children: inner } : lead);
            pay(endLine);
            k = endLine;
          } else {
            const item = [];
            last.list.items.push(item);
            items.push({ item, words: rest });
          }
        }
        for (const { item, words } of items) for (const n of flat(inline(words))) item.push(n);
        for (const list of lists) out.push(list);
      } else if (ROW.test(l)) {
        const rows = [];
        const first = k;
        for (; k < lines.length && pay(k) && ROW.test(lines[k]); k++) {
          const parts = cells(lines[k]);
          if (!meter.spend(parts.length * CELL_WORK)) break;
          rows.push(parts.map((p) => ({ head: p.startsWith('='), content: flat(inline(p.startsWith('=') ? p.slice(1) : p)) })));
        }
        let width = 0;
        for (const r of rows) width = Math.max(width, r.length);
        if (!meter.spend(width * rows.length * CELL_WORK)) k = first;
        else if (width) {
          const head = rows[0].every((cell) => cell.head);
          const fill = (r) => r.map((cell) => cell.content).concat(Array.from({ length: width - r.length }, () => []));
          out.push({ type: 'table', ...(head ? { head: fill(rows[0]) } : {}), rows: rows.slice(head ? 1 : 0).map(fill) });
        }
      } else {
        const words = [l];
        for (k++; k < lines.length && pay(k) && !BLANK.test(lines[k]) && !opens(lines[k]); k++) words.push(lines[k]);
        paragraph(words.join('\n'), out);
      }
    }
    return out;
  }

  parse(all, 0, 0, blocks);
  let title;
  const h1s = blocks.filter((b) => b.type === 'heading' && b.level === 1);
  if (blocks[0]?.type === 'heading' && blocks[0].level === 1 && h1s.length === 1 && blocks[0].content.every((n) => n.type === 'text' && !n.marks)) {
    title = plain(blocks.shift().content);
  }
  const notices = [...kept].map(([kind, { line: at, path, count }]) => ({
    code: 'markup_kept_as_text',
    importer: 'xwiki',
    path,
    line: at,
    kind,
    count,
    fix: SCRIPTS.has(kind.toLowerCase()) ? `{{${kind}}} is a script macro, never run; its body is kept as plain text` : `{{${kind}}} is a wiki macro with no doc form; its words are kept`,
  }));
  if (cut) {
    cut.path = `/blocks/${Math.max(0, blocks.indexOf(cutAt))}`;
    notices.push(cut);
  }
  return { doc: { ...(title ? { title } : {}), blocks }, notices };
}
