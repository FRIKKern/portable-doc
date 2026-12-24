// SPDX-License-Identifier: Apache-2.0
// Internal readers. A complete URL is the unit of authority. Never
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
  // Only emitted inline destinations can spend a URL depth budget.
  // markdown-it turns excessive parenthesis nesting into ordinary text.
  if (!text.includes('](') || jsonLike(text) || text.includes(']:')) return [];
  for (let i = text.indexOf('['); i >= 0; i = text.indexOf('[', i + 1)) charge(text.length);
  const blocks = product.parse(text, {});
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

/** What the name of a secret field holds. */
export const SECRET = /pass(?:word|wd)?$|^pwd$|secret|token|api[-_]?key|^key$|^auth$|credential|accountkey|accesskey|^sig$|signature/i;
/** Whether a field named so holds a secret. */
export const secret = name => SECRET.test(name) && !/(?:name|file|path)$/i.test(name);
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
  // link parser in these containers.
  if (context === 'connection' || /[\r\0]/.test(text)) return [];
  if (context === 'text' && /\n|%%|<template/i.test(text)) return [];
  if (text.includes('[')) return context === 'text' ? markdown(text, charge) : [];
  if (jsonLike(text)) return [];
  return complete(text, 0, charge);
}

// What JSON is made of: signs, texts, numbers and words of its own letters.
const JSON_SIGNS = /^(?:[\s[\]{},:]|"(?:[^"\\]|\\.)*"|[-+.\dEtruefalsn]+(?![-+.\dEtruefalsn]))*$/;
let asked = { source: '', is: false };
/**
 * Whether `source` is JSON. A try that fails is slow, and a body may hold a hundred thousand short texts like [a]: a short
 * one is looked over first, and tried once however many ask.
 */
export function isJsonText(source) {
  const short = source.length < 300;
  if (short && source === asked.source) return asked.is;
  let is = !short || JSON_SIGNS.test(source);
  if (is) try { JSON.parse(source); } catch { is = false; }
  if (short) asked = { source, is };
  return is;
}

// JSON.parse validates the entire grammar, including numbers and escapes.
// Tokenize the original spelling separately. A parsed object would lose
// duplicate keys, escape widths and the location of repeated values.
export function readJsonTokens(source, isSecret = secret, { urls = true } = {}) {
  if (source.length > 2_000_000 || !/^[ \r\n\t]*[{"[]/.test(source)) return [];
  if (!isJsonText(source)) return [];
  // Only the optional JSON pass can spend this budget. Discard all its
  // grants together, leaving the caller's own limits and legacy path intact.
  const exhausted = Symbol();
  let work = 16_000_000 - 5 * source.length;
  function charge(n, depth = 0) {
    if ((work -= n) < 0 || depth > 32) throw exhausted;
  }
  try {
    return jsonStrings(source, isSecret, charge, urls);
  } catch (error) {
    if (error !== exhausted) throw error;
    return [];
  }
}

function jsonStrings(source, isSecret, charge, urls) {
  const stack = [], strings = [];
  let at = 0, named = false;
  // Each JSON escape represents exactly one UTF-16 code unit, including
  // each half of a surrogate pair. Never search for a decoded substring.
  const next = i => source[i] !== '\\' ? i + 1 : source[i + 1] === 'u' ? i + 6 : i + 2;
  while (at < source.length) {
    const c = source[at++];
    if (c === '{' || c === '[') {
      charge(1, stack.length + 1);
      stack.push(c === '{' ? new Set() : null);
    } else if (c === '}' || c === ']') stack.pop();
    else if (c === '"') {
      const start = at;
      while (source[at] !== '"') at = next(at);
      const end = at++;
      const value = JSON.parse(source.slice(start - 1, at));
      if (!value.isWellFormed()) return [];
      while (at < source.length && /[ \r\n\t]/.test(source[at])) at++;
      if (source[at] === ':') {
        const keys = stack.at(-1);
        if (keys.has(value)) return [];
        keys.add(value);
        named = isSecret(value);
        at++;
        continue;
      }
      if (value && (named || (urls && absolute.test(value)))) strings.push({ start, end, value, named });
    } else if (/[ \r\n\t]/.test(c)) continue;
    // A name owns only its direct string value, never a child or sibling.
    named = false;
  }

  const tokens = [];
  for (const { start, end, value, named } of strings) {
    if (named) {
      tokens.push(mark('field', start, end));
      continue;
    }
    let raw = start, decoded = 0;
    function offset(i) {
      while (decoded < i) { raw = next(raw); decoded++; }
      return raw;
    }
    for (const token of complete(value, 0, charge)) {
      const [[a, b]] = token.layers[0];
      if (a < decoded || b > value.length) return [];
      const left = offset(a), right = offset(b);
      if (left < start || right > end || right <= left) return [];
      tokens.push(mark(token.kind, left, right));
    }
  }
  return tokens;
}
