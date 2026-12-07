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
//   any other {{macro}}                    keeps its words, one notice per name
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
const RAW_CLOSE_AT = /\{\{\/([A-Za-z][\w.-]*)[ \t]*\}\}/y;
const PARAM = /([\w-]+)[ \t]*=[ \t]*"((?:[^"~]|~[\s\S])*)"/g;
const WEB = /https?:\/\/[^\s<>"'[\]{}|]+/y;
const WORD = /[\p{L}\p{N}]/u;
const MARKS = { '**': 'strong', '//': 'em', __: 'underline', '--': 'strikethrough', '##': 'code', '^^': 'sup', ',,': 'sub' };
const CALLOUTS = new Set(['info', 'warning', 'error', 'success']);
const SCRIPTS = new Set(['velocity', 'groovy', 'python', 'html']);
const RAW_MACROS = new Set(['code', 'verbatim', 'velocity', 'groovy', 'python', 'html']);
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
// XWiki 2.1 link labels go through one outer ~ escape layer before inline parsing; {{{...}}} verbatim spans stay untouched.
function unescapeLinkLabel(s) {
  if (!s.includes('~')) return s;
  let out = '';
  let verbEnd = -2;
  for (let i = 0; i < s.length; i++) {
    if (s.startsWith('{{{', i)) {
      if (verbEnd !== -1 && verbEnd < i + 3) verbEnd = s.indexOf('}}}', i + 3);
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
function newLinkCache() {
  return { nextClose: -2, nextVerb: -2, noCloseFrom: Infinity, noQuoteFrom: Infinity };
}
// Scan a [[...]] link/image span starting right after '[[' in O(N) amortized time, respecting ~ escapes,
// {{{...}}} verbatim spans, and quoted parameter values after ||.
function scanLinkSpan(s, start, cache) {
  if (start >= cache.noCloseFrom) return null;
  if (cache.nextClose !== -1 && cache.nextClose < start) cache.nextClose = s.indexOf(']]', start);
  if (cache.nextClose === -1) {
    cache.noCloseFrom = Math.min(cache.noCloseFrom, start);
    return null;
  }
  let arrow = -1;
  let bar = -1;
  let sawQuotedOpen = false;
  for (let j = start; j < s.length; j++) {
    const c = s.charCodeAt(j);
    if (c === 126) {
      if (j + 1 < s.length) j += s.codePointAt(j + 1) > 0xffff ? 2 : 1;
      continue;
    }
    if (bar === -1 && c === 123 && s.charCodeAt(j + 1) === 123 && s.charCodeAt(j + 2) === 123) {
      if (cache.nextVerb !== -1 && cache.nextVerb < j + 3) cache.nextVerb = s.indexOf('}}}', j + 3);
      if (cache.nextVerb !== -1) {
        j = cache.nextVerb + 2;
        continue;
      }
      j += 2;
      continue;
    }
    if (bar !== -1 && c === 34) {
      if (j + 1 < cache.noQuoteFrom) {
        let q = j + 1;
        let closed = false;
        let hasOpen = false;
        for (; q < s.length; q++) {
          const qc = s.charCodeAt(q);
          if (qc === 126) {
            if (q + 1 < s.length) q += s.codePointAt(q + 1) > 0xffff ? 2 : 1;
          } else if (qc === 34) {
            closed = true;
            break;
          } else if (qc === 91 && s.charCodeAt(q + 1) === 91) {
            hasOpen = true;
          }
        }
        if (closed) {
          if (hasOpen) sawQuotedOpen = true;
          j = q;
          continue;
        }
        cache.noQuoteFrom = Math.min(cache.noQuoteFrom, j + 1);
      }
      continue;
    }
    if (c === 93 && s.charCodeAt(j + 1) === 93) {
      return { end: j, arrow, bar };
    }
    if (arrow === -1 && bar === -1 && c === 62 && s.charCodeAt(j + 1) === 62) {
      arrow = j;
      j++;
      continue;
    }
    if (bar === -1 && c === 124 && s.charCodeAt(j + 1) === 124) {
      bar = j;
      j++;
      continue;
    }
  }
  if (!sawQuotedOpen) cache.noCloseFrom = Math.min(cache.noCloseFrom, start);
  return null;
}
// Match a leading {{name ...}} opener in O(line.length) without regex backtracking.
function leadingMacro(l) {
  let i = 0;
  while (i < l.length && (l[i] === ' ' || l[i] === '\t')) i++;
  if (l.charCodeAt(i) !== 123 || l.charCodeAt(i + 1) !== 123) return null;
  const end = l.indexOf('}', i + 2);
  if (end === -1 || l.charCodeAt(end + 1) !== 125) return null;
  TAG_HEAD.lastIndex = i + 2;
  const hm = TAG_HEAD.exec(l);
  if (!hm || hm[1] === '/') return null;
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
const params = (s) => Object.fromEntries([...s.matchAll(PARAM)].map((m) => [m[1].toLowerCase(), unescapeTilde(m[2])]));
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
    const linkCache = newLinkCache();
    // The first place from `from` on where `m` closes (a // after a : is an address's; ~ escapes outside {{{...}}}). `from` only grows.
    const closer = (m, from) => {
      let at = found.get(m);
      if (at === undefined || (at !== -1 && at < from)) {
        at = s.indexOf(m, from);
        if (m !== '}}}') {
          while (at !== -1 && (escapedAt(s, at) || (m === '//' && s[at - 1] === ':'))) at = s.indexOf(m, at + 1);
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
        const end = closer('}}}', i + 3);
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
        const end = closer('}}', i + 2);
        if (end === -1) continue;
        const tag = s.slice(i + 2, end);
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
    const ends = new Map();
    const linkCache = newLinkCache();
    const end = (m, from) => {
      let at = ends.get(m);
      if (at === undefined || (at !== -1 && at < from)) ends.set(m, (at = s.indexOf(m, from)));
      return at;
    };
    let start = 0;
    for (let i = 0; i < s.length; i++) {
      const two = s.slice(i, i + 2);
      if (s[i] === '~') i++;
      else if (s.startsWith('{{{', i)) {
        const at = end('}}}', i + 3);
        if (at !== -1) i = at + 2;
      } else if (two === '[[') {
        const span = scanLinkSpan(s, i + 2, linkCache);
        if (span) i = span.end + 1;
      } else if (two === '{{') {
        const at = end('}}', i + 2);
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
    // ({{code}}, {{verbatim}}, script macros, {{{...}}}, [[...]] spans, and ~-escapes).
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
      const verbatimEnds = [];
      for (let j = 0; j < lines.length; j++) {
        if (!meter.spend(lines[j].length + 1)) break;
        const row = lines[j];
        for (let p = row.indexOf('}}}'); p !== -1; p = row.indexOf('}}}', p + 1)) {
          verbatimEnds.push({ line: j, pos: p });
        }
        for (let p = row.indexOf('{{/'); p !== -1; p = row.indexOf('{{/', p + 3)) {
          RAW_CLOSE_AT.lastIndex = p;
          const m = RAW_CLOSE_AT.exec(row);
          if (m) {
            const lower = m[1].toLowerCase();
            if (RAW_MACROS.has(lower)) {
              const at = rawCloses.get(lower) ?? rawCloses.set(lower, []).get(lower);
              at.push({ line: j, pos: p, len: m[0].length });
            }
          }
        }
      }
      const macroStacks = new Map();
      const groupStack = [];
      const rawCursor = new Map();
      let verbCursor = 0;
      let j = 0;
      let i = 0;
      let row = lines[0] ?? '';
      let nextBrace = -2;
      let linkCache = newLinkCache();
      const jumpTo = (lineIdx, colIdx) => {
        if (lineIdx !== j) {
          j = lineIdx;
          row = lines[j] ?? '';
          nextBrace = -2;
          linkCache = newLinkCache();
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
          if (i + 1 < row.length) i += 1 + (row.codePointAt(i + 1) > 0xffff ? 2 : 1);
          else i++;
          continue;
        }
        if (ch === 123 && row.charCodeAt(i + 1) === 123) {
          if (row.charCodeAt(i + 2) === 123) {
            while (verbCursor < verbatimEnds.length && (verbatimEnds[verbCursor].line < j || (verbatimEnds[verbCursor].line === j && verbatimEnds[verbCursor].pos < i + 3))) {
              verbCursor++;
            }
            if (verbCursor < verbatimEnds.length) {
              const end = verbatimEnds[verbCursor];
              jumpTo(end.line, end.pos + 3);
              continue;
            }
            i += 3;
            continue;
          }
          if (nextBrace !== -1 && nextBrace < i + 2) nextBrace = row.indexOf('}', i + 2);
          if (nextBrace !== -1 && row.charCodeAt(nextBrace + 1) === 125) {
            TAG_HEAD.lastIndex = i + 2;
            const hm = TAG_HEAD.exec(row);
            if (hm) {
              const isClose = hm[1] === '/';
              const lower = hm[2].toLowerCase();
              const afterName = TAG_HEAD.lastIndex;
              if (isClose) {
                let spacesOnly = true;
                for (let p = afterName; p < nextBrace; p++) {
                  const cc = row.charCodeAt(p);
                  if (cc !== 32 && cc !== 9) { spacesOnly = false; break; }
                }
                if (spacesOnly) {
                  const len = nextBrace + 2 - i;
                  const st = macroStacks.get(lower);
                  if (st?.length) {
                    const open = st.pop();
                    macroMatches.set(`${open.line}:${open.pos}`, { line: j, pos: i, len });
                  }
                  i = nextBrace + 2;
                  continue;
                }
              } else {
                const selfClosing = nextBrace > afterName && row.charCodeAt(nextBrace - 1) === 47;
                const tagEnd = nextBrace + 2;
                if (!selfClosing && RAW_MACROS.has(lower)) {
                  const at = rawCloses.get(lower) ?? [];
                  let p = rawCursor.get(lower) ?? 0;
                  while (p < at.length && (at[p].line < j || (at[p].line === j && at[p].pos < tagEnd))) p++;
                  rawCursor.set(lower, p);
                  if (p < at.length) {
                    const end = at[p];
                    jumpTo(end.line, end.pos + end.len);
                    continue;
                  }
                } else if (!selfClosing) {
                  const st = macroStacks.get(lower) ?? macroStacks.set(lower, []).get(lower);
                  st.push({ line: j, pos: i });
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
          const span = scanLinkSpan(row, i + 2, linkCache);
          if (span) {
            i = span.end + 2;
            continue;
          }
          i += 2;
          continue;
        }
        if (ch === 40 && row.charCodeAt(i + 1) === 40 && row.charCodeAt(i + 2) === 40) {
          groupStack.push({ line: j, pos: i });
          i += 3;
          continue;
        }
        if (ch === 41 && row.charCodeAt(i + 1) === 41 && row.charCodeAt(i + 2) === 41) {
          if (groupStack.length) {
            const open = groupStack.pop();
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
    const opens = (l) => HEADING.test(l) || ROW.test(l) || RULE.test(l) || itemOf(l) !== null || QUOTE.test(l) || leadingMacro(l) !== null;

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
        const body = c === k ? [l.slice(fullLen, shut)] : [l.slice(fullLen), ...lines.slice(k + 1, c), lines[c].slice(0, shut)];
        while (body.length > 1 && BLANK.test(body[0])) body.shift();
        while (body.length > 1 && BLANK.test(body.at(-1))) body.pop();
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
            const body = endLine === k
              ? [lines[k].slice(openPos + 3, endPos)]
              : [lines[k].slice(openPos + 3), ...lines.slice(k + 1, endLine), lines[endLine].slice(0, endPos)];
            while (body.length > 1 && BLANK.test(body[0])) body.shift();
            while (body.length > 1 && BLANK.test(body.at(-1))) body.pop();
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
