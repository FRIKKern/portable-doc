// SPDX-License-Identifier: Apache-2.0
// `portable-doc import <https address> -o doc.json`: the Markdown fetched as links --check --external
// asks (same timeout, redirect limit and user-agent, a capped body), each relative address made full.
// Only public addresses are fetched, every redirect too (public-address.js). The fetch is passed in,
// so tests need no network.

import { addresses } from './link-list.js';
import { MAX_BYTES, REDIRECTS, TIMEOUT, USER_AGENT, asked } from './links-external.js';
import { hostRefusal, pinnedFetch } from './public-address.js';

// A page on github.com's file view: fetched through its raw form.
const BLOB = /^https:\/\/github\.com\/([^/]+)\/([^/]+)\/blob\/(.+)$/i;

/** The address fetched for `href`: its #fragment dropped, a github.com blob page as raw.githubusercontent.com. */
export const rawUrl = (href) => asked(href).replace(BLOB, 'https://raw.githubusercontent.com/$1/$2/$3');

// Text a Markdown page may come as; anything else (an image, a zip, an HTML page) is refused.
const isText = (type) => type === '' || (/^text\//.test(type) && type !== 'text/html');

/** The body as text, or null when it is longer than `max` bytes. */
async function body(res, max) {
  if (Number(res.headers.get('content-length')) > max) return null;
  const chunks = [];
  let size = 0;
  if (res.body) {
    const reader = res.body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > max) {
        await reader.cancel().catch(() => {});
        return null;
      }
      chunks.push(value);
    }
  }
  return new TextDecoder().decode(Buffer.concat(chunks));
}

// Why `url` (a URL) is not fetched, or null: an address that is not http or https, or whose host is localhost or an address that is not public.
function urlRefusal(url) {
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return `${url.protocol} addresses are not fetched, only http and https`;
  const why = hostRefusal(url.hostname);
  return why && `${url.hostname} is not a public address (${why}); import fetches only public web addresses`;
}

/**
 * Fetch `href` as Markdown text: { text } or { error } in plain words (the HTTP status, no answer
 * in time, a host that does not resolve, too many redirects, a body that is not text or too long,
 * an address that is not public or not http(s), the first one and each one redirected to).
 * The default fetch, pinnedFetch, also refuses a host that resolves to an address that is not public,
 * and connects only to the addresses it checked.
 */
export async function fetchText(href, { fetch = pinnedFetch(), timeout = TIMEOUT, redirects = REDIRECTS, maxBytes = MAX_BYTES } = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout * 1000);
  try {
    let url = new URL(rawUrl(href)).href;
    for (let hop = 0; ; hop++) {
      const refusal = urlRefusal(new URL(url));
      if (refusal) return { error: hop ? `redirected to ${url}, but ${refusal}` : refusal };
      const res = await fetch(url, { method: 'GET', redirect: 'manual', signal: controller.signal, headers: { 'user-agent': USER_AGENT, accept: 'text/markdown, text/plain;q=0.9, text/*;q=0.8' } });
      const to = res.headers.get('location');
      if (res.status >= 300 && res.status < 400 && to) {
        await res.body?.cancel().catch(() => {});
        if (hop === redirects) return { error: `more than ${redirects} redirects` };
        url = new URL(to, url).href;
        continue;
      }
      if (res.status >= 400 || res.status < 200) {
        await res.body?.cancel().catch(() => {});
        return { error: `the server answered ${res.status}${res.statusText ? ` ${res.statusText}` : ''}` };
      }
      const type = (res.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase();
      if (!isText(type)) {
        await res.body?.cancel().catch(() => {});
        return { error: `the server sent ${type}, not Markdown text` };
      }
      const text = await body(res, maxBytes);
      return text === null ? { error: `the page is longer than ${maxBytes} bytes` } : { text };
    }
  } catch (err) {
    if (controller.signal.aborted) return { error: `no answer within ${timeout} s` };
    if (err instanceof TypeError && /invalid url/i.test(err.message)) return { error: 'not a valid address' };
    const code = err?.cause?.code ?? err?.code;
    if (code === 'ERR_NOT_PUBLIC') return { error: `${(err.code === code ? err : err.cause).message}; import fetches only public web addresses` };
    return { error: code === 'ENOTFOUND' || code === 'EAI_AGAIN' ? 'the host does not resolve' : 'the server cannot be reached' };
  } finally {
    clearTimeout(timer);
  }
}

// An address relative to the page that the import would refuse as written: images/logo.png, docs/a.md.
const isBare = (href) => !/^(?:[a-z][a-z0-9+.-]*:|[#?/]|\.\.?\/)/i.test(href);
const dotted = (_, lead, href) => lead + (isBare(href) ? `./${href}` : href);
// A link or image destination, a reference definition, and an HTML src or href.
const INLINE = /(\]\(\s*<?)([^\s()<>]+)/g;
const DEFINITION = /^( {0,3}\[[^\]]+\]:[ \t]*<?)([^\s<>]+)/;
const ATTRIBUTE = /(\s(?:src|href)\s*=\s*["']?)([^"'\s<>]+)/gi;
// An open fence: its character run.
const FENCE = /^ {0,3}(`{3,}|~{3,})/;

/**
 * The Markdown with each bare relative address (images/x.png) written ./images/x.png, so the import
 * keeps it and fullAddresses can make it full. Fenced code and code spans are left as written.
 */
export function dotRelative(markdown) {
  let fence = null;
  return markdown
    .split('\n')
    .map((line) => {
      const open = line.match(FENCE)?.[1];
      if (fence) {
        if (open && open[0] === fence[0] && open.length >= fence.length && line.trim() === open) fence = null;
        return line;
      }
      if (open) {
        fence = open;
        return line;
      }
      // Odd parts are code spans.
      return line
        .split(/(`+[^`]*`+)/)
        .map((part, i) => (i % 2 ? part : part.replace(DEFINITION, dotted).replace(INLINE, dotted).replace(ATTRIBUTE, dotted)))
        .join('');
    })
    .join('\n');
}

/** Rewrite in place each relative address in `doc` (links, image src) as a full address under `base`. */
export function fullAddresses(doc, base) {
  for (const { href, sets } of addresses(doc.blocks)) {
    if (href === '' || href.startsWith('#') || /^[a-z][a-z0-9+.-]*:/i.test(href)) continue;
    let full;
    try {
      full = new URL(href, base).href;
    } catch {
      continue;
    }
    for (const set of sets) set(full);
  }
}
