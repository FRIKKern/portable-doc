// SPDX-License-Identifier: Apache-2.0
// Internal, shadow only. A complete URL is the unit of authority. Never
// search arbitrary text for a plausible prefix or borrow a sibling's @.
import { MaskingRefused } from './url-mask-map.js';

import MarkdownIt from 'markdown-it';
import { parser as product, markdownTokenSpan } from './from-markdown-inline.js';

const stock = new MarkdownIt('default', product.options);
// Compare the stock cursor too. A matching href alone cannot distinguish
// two occurrences of the same address.
const labels = new WeakMap();
stock.inline.State = class extends stock.inline.State {
  push(type, tag, nesting) {
    const token = super.push(type, tag, nesting);
    if (type === 'link_open') labels.set(token, [this.pos - 1, this.posMax]);
    if (type === 'image') labels.set(token, [this.pos + 1]);
    return token;
  }
};
const { parseLinkDestination, parseLinkTitle } = product.helpers;
const candidate = s => (s.includes('//') && s.includes('@')) || /[?&#;][^?&#;\s=]+=/.test(s);
function unfinished(s) {
  if (candidate(s)) throw new MaskingRefused('masking_boundary');
}

// This check only rejects. An unrecognized destination never authorizes
// a mask. Markdown-it uses ok:false for both depth and missing delimiters.
function validateDestination(text, start, ref) {
  const dest = parseLinkDestination(text, start, text.length);
  if (!dest.ok) {
    const part = text.slice(start).split(/\s/, 1)[0];
    // Distinguish simultaneous nesting from repeated balanced pairs.
    let depth = 0;
    for (let i = 0; i < part.length; i++) {
      if (part[i] === '\\') i++;
      else if (part[i] === '(' && ++depth > 32) throw new MaskingRefused('masking_limit');
      else if (part[i] === ')' && --depth < 0) break;
    }
    if (!ref) unfinished(part);
    return;
  }
  if (ref) return;
  let end = dest.pos;
  while (/[ \t]/.test(text[end])) end++;
  if (end > dest.pos && /["'(]/.test(text[end])) {
    const title = parseLinkTitle(text, end, text.length);
    if (!title.ok) return unfinished(text.slice(start));
    end = title.pos;
  }
  if (text[end] !== ')') unfinished(text.slice(start, end));
}

// Validate only constructs left as text by the product. Linkify can
// promote the URL inside an unfinished link, so its text stays in the
// run. Real links, images, code and raw markup are hard boundaries.
// This pass can only refuse, never grant a span.
function validateText(blocks, charge) {
  for (const block of blocks) {
    if (block.type !== 'inline') continue;
    let run = '', linked = false, floor = 0;
    function flush(ceiling = block.content.length) {
      if (run.includes('[')) {
        for (const match of run.matchAll(/\]([(:])[ \t]*/g)) {
          charge(run.length);
          const open = run.lastIndexOf('[', match.index);
          if (open < 0 || (match[1] === ':' && open !== 0)) continue;
          // The core escape pass turns literal brackets into text. Check
          // the original block for an unescaped opener and close too.
          const raw = run.slice(open, match.index + 2);
          let pos = block.content.indexOf(raw, floor);
          while (pos >= 0 && block.content[pos - 1] === '\\') pos = block.content.indexOf(raw, pos + 1);
          if (pos >= 0 && pos + raw.length <= ceiling) validateDestination(run, match.index + match[0].length, match[1] === ':');
        }
      }
      run = '';
    }
    for (const token of block.children) {
      if (token.markup === 'linkify' || token.markup === 'autolink') {
        linked = token.type === 'link_open';
        if (token.markup === 'autolink') run += linked ? '<' : '>';
        continue;
      }
      if (token.type === 'text' && (!token.level || linked)) run += token.content;
      else {
        // Identical bracket text inside a neighboring code span or
        // parsed link cannot stand in for an escaped literal opener.
        const span = markdownTokenSpan(token);
        flush(span?.start);
        if (span) floor = Math.max(floor, span.end);
      }
    }
    flush();
  }
}

function inlineTokens(blocks, text) {
  const body = blocks[1];
  if (blocks.length !== 3 || body?.type !== 'inline' || body.content !== text) return [];
  return body.children.filter(t => !t.level && !t.markup && !t.meta?.label &&
    (t.type === 'link_open' || t.type === 'image'));
}

const jsonLike = text => /\{\s*\\*"|\[\s*(?:\\*"|\{|\[|(?:-?\d[\d.eE+-]*|null|true|false)\s*,)/.test(text);

// A grant needs an actual product token with exact source coordinates.
// Verify the same whole construct in stock Markdown. Never use the href
// to search for a location, even with duplicate destinations.
function markdown(text, charge) {
  if (!text.includes('](') && !text.includes(']:')) return [];
  for (let i = text.indexOf('['); i >= 0; i = text.indexOf('[', i + 1)) charge(text.length);
  const blocks = product.parse(text, {});
  validateText(blocks, charge);
  if (jsonLike(text) || text.includes(']:')) return [];
  const real = inlineTokens(blocks, text), plain = inlineTokens(stock.parse(text, {}), text);
  if (!real.length || real.length !== plain.length) return [];
  const grants = [];
  let from = 0;
  for (const [i, token] of real.entries()) {
    const span = markdownTokenSpan(token);
    if (!span || span.start < from || span.end > text.length || token.type !== plain[i].type) return [];
    const { start, end } = span;
    const image = token.type === 'image', attr = image ? 'src' : 'href';
    if (start && !/\s/.test(text[start - 1])) return [];
    const open = start + Number(image);
    if (text.indexOf('[', from) !== open || text[end - 1] !== ')') return [];
    const label = labels.get(plain[i]);
    if (!label || label[0] !== open) return [];
    const close = label[1] ?? open + 1 + plain[i].content.length;
    let confirmed;
    for (const [parser, emitted] of [[product, token], [stock, plain[i]]]) {
      const state = new parser.inline.State(text, parser, {}, []);
      state.posMax = end;
      const stop = parser.helpers.parseLinkLabel(state, open, !image);
      if (stop !== close || text[stop + 1] !== '(' || text.slice(open + 1, stop).includes('](')) return [];
      let a = stop + 2;
      while (/[ \t]/.test(text[a])) a++;
      const dest = parseLinkDestination(text, a, end);
      if (!dest.ok || emitted.attrGet(attr) !== parser.normalizeLink(dest.str)) return [];
      let b = dest.pos;
      while (/[ \t]/.test(text[b])) b++;
      if (b > dest.pos && b < end - 1) {
        const title = parseLinkTitle(text, b, end);
        if (!title.ok || title.str !== (emitted.attrGet('title') ?? '')) return [];
        b = title.pos;
        while (/[ \t]/.test(text[b])) b++;
      }
      if (b !== end - 1 || (confirmed && (a !== confirmed[0] || dest.pos !== confirmed[1]))) return [];
      confirmed = [a, dest.pos];
    }
    const [a, b] = confirmed;
    const inside = text[a] === '<' && text[b - 1] === '>' ? 1 : 0;
    const owned = complete(text.slice(a + inside, b - inside), a + inside, charge);
    for (const t of owned) {
      const [[left, right]] = t.layers[0];
      if (left < a || right > b) return [];
      grants.push(t);
    }
    from = end;
  }
  return text.includes('[', from) ? [] : grants;
}

const SECRET = /pass(?:word|wd)?$|^pwd$|secret|token|api[-_]?key|^key$|^auth$|credential|accountkey|accesskey|^sig$|signature/i;
const secret = name => SECRET.test(name) && !/(?:name|file|path)$/i.test(name);
const absolute = /^[a-z][a-z\d+.-]*:\/\//i;
const mark = (kind, a, b) => ({ kind, layers: [[[a, b]]], matches: [[0, b - a]] });

// URL does not expose offsets. Require an exact decomposition into the
// parser's components. The only tolerated changes are an implicit root
// slash and password encoding proved by setting the same URL property.
function complete(source, base, charge) {
  if (!absolute.test(source) || /[\s<>"'(){}[\]\\`,;|]/.test(source)) return [];
  let url;
  try { url = new URL(source); } catch { return []; }
  if (!url.host) return [];
  const prefix = url.protocol + '//' + (url.password ? url.username + ':' : url.username ? url.username + '@' : '');
  const tail = url.search + url.hash;
  const host = (url.password ? '@' : '') + url.host;
  if (url.href !== prefix + url.password + host + url.pathname + tail || !source.startsWith(prefix)) return [];
  let suffix = host + url.pathname + tail;
  if (url.pathname === '/' && !source.endsWith(suffix)) suffix = host + tail;
  if (!source.endsWith(suffix) || source.length < prefix.length + suffix.length) return [];
  const end = source.length - suffix.length;
  const password = source.slice(prefix.length, end);
  if (password.includes('&') || !!password !== !!url.password) return [];
  const proof = new URL(url.href);
  proof.password = password;
  if (proof.href !== url.href) return [];
  const tokens = [];
  if (password) tokens.push(mark('password', base + prefix.length, base + end));
  if (!url.search) return tokens;

  // The URL's own ordered searchParams are authoritative. Associate
  // each occurrence with one complete raw field, including duplicate
  // names. A disagreement discards every provisional grant in this URL.
  const entries = url.searchParams.entries();
  let pos = source.length - tail.length + 1;
  for (const raw of url.search.slice(1).split('&')) {
    if (raw) {
      charge(8);
      const entry = entries.next().value;
      const [field] = new URLSearchParams('?' + raw);
      if (!entry || !field || entry[0] !== field[0] || entry[1] !== field[1]) return [];
      const [key, value] = entry;
      const eq = raw.indexOf('=');
      if (value && eq >= 0 && secret(key)) tokens.push(mark('field', base + pos + eq + 1, base + pos + raw.length));
      // Nested URLs can exhaust the depth budget, but do not inherit
      // ownership of the outer field or cause additional grants.
      if (absolute.test(value)) depthLimit(value, charge, 2);
    }
    pos += raw.length + 1;
  }
  return entries.next().done ? tokens : [];
}

function depthLimit(value, charge, depth) {
  charge(value.length, depth);
  let url;
  try { url = new URL(value); } catch { return; }
  for (const child of url.searchParams.values()) if (absolute.test(child)) depthLimit(child, charge, depth + 1);
}

export function readUrlTokens(text, { policy = 'shared', context = 'text', work = 16_000_000 } = {}) {
  if (typeof text !== 'string' || !['shared', 'userinfo'].includes(policy) ||
      !['text', 'field', 'address', 'connection'].includes(context) || !Number.isSafeInteger(work) || work < 0)
    throw new MaskingRefused('masking_boundary');
  function charge(n, depth = 0) {
    if ((work -= n) < 0 || depth > 32) throw new MaskingRefused('masking_limit');
  }
  if (text.length > 2_000_000 || work > 16_000_000) throw new MaskingRefused('masking_limit');
  charge(5 * text.length);
  // Multi-line and extension syntax defer together: never enter the
  // link parser for a grant or a boundary refusal in these containers.
  if (context === 'connection' || /[\r\0]/.test(text)) return [];
  if (context === 'text' && /\n|%%|<template/i.test(text)) return [];
  if (text.includes('[')) return context === 'text' ? markdown(text, charge) : [];
  if (jsonLike(text)) return [];
  return complete(text, 0, charge);
}
