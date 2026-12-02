// SPDX-License-Identifier: Apache-2.0
// `portable-doc import <address> -o doc.json`: fetch a published Markdown page, then make each relative
// link and image in the doc a full address under that page. The fetch is passed in, so tests need no network.

import { REDIRECTS, TIMEOUT } from './links-external.js';
import { addresses } from './link-list.js';

// The most a page may weigh, in bytes; a larger one is refused, not cut.
export const MAX_BYTES = 5 * 1024 * 1024;
export const USER_AGENT = 'portable-doc';
// Markdown, or plain text (raw GitHub files are served as text/plain).
const TEXT = /^text\/(?:markdown|x-markdown|plain)$/;

/** A github.com/<owner>/<repo>/blob/<ref>/<path> address as its raw form; any other address as given. */
export function rawAddress(href) {
  const m = href.match(/^https?:\/\/(?:www\.)?github\.com\/([^/?#]+)\/([^/?#]+)\/blob\/([^?#]+)/i);
  return m ? `https://raw.githubusercontent.com/${m[1]}/${m[2]}/${m[3]}` : href;
}

/** The body as text, or null when it passes `cap` bytes. */
async function body(res, cap) {
  if (Number(res.headers.get('content-length')) > cap) return null;
  if (!res.body) {
    const text = await res.text();
    return Buffer.byteLength(text) > cap ? null : text;
  }
  const chunks = [];
  let size = 0;
  for await (const chunk of res.body) {
    size += chunk.byteLength;
    if (size > cap) return null; // leaving the loop cancels the stream
    chunks.push(chunk);
  }
  return new TextDecoder().decode(Buffer.concat(chunks));
}

/**
 * Fetch `href` (a blob address through its raw form) as read() reads a file: { name, text }, or
 * { name, failure: { kind: 'read', message } } naming the status or error in plain words.
 */
export async function fetchPage(href, { fetch = globalThis.fetch, timeout = TIMEOUT, redirects = REDIRECTS, cap = MAX_BYTES } = {}) {
  const fail = (message) => ({ name: href, failure: { kind: 'read', message } });
  let url;
  try {
    url = new URL(rawAddress(href)).href;
  } catch {
    return fail('not a valid address');
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout * 1000);
  try {
    for (let hop = 0; ; hop++) {
      const res = await fetch(url, { method: 'GET', redirect: 'manual', signal: controller.signal, headers: { 'user-agent': USER_AGENT } });
      const to = res.headers.get('location');
      if (res.status >= 300 && res.status < 400 && to) {
        await res.body?.cancel().catch(() => {});
        if (hop === redirects) return fail(`more than ${redirects} redirects`);
        url = new URL(to, url).href;
        continue;
      }
      if (res.status < 200 || res.status >= 300) {
        await res.body?.cancel().catch(() => {});
        return fail(`the server answered ${res.status}${res.statusText ? ` ${res.statusText}` : ''}`);
      }
      const type = (res.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase();
      if (!TEXT.test(type)) {
        await res.body?.cancel().catch(() => {});
        return fail(`${type || 'a page with no content-type'} is not Markdown or plain text`);
      }
      const text = await body(res, cap);
      if (text === null) return fail(`larger than ${cap / 1024 / 1024} MB`);
      return { name: href, text: text.replace(/^﻿/, '') };
    }
  } catch (err) {
    if (controller.signal.aborted) return fail(`no answer within ${timeout} seconds`);
    const code = err?.cause?.code ?? err?.code;
    return fail(code === 'ENOTFOUND' || code === 'EAI_AGAIN' ? 'the host does not resolve' : 'cannot reach the host');
  } finally {
    clearTimeout(timer);
  }
}

/**
 * `doc` with each relative address (./a.md, images/x.png, /docs, ?q) made full against `base`, as
 * toMarkdown's baseUrl writes them, and meta.source the address. #anchors and full addresses stay.
 */
export function fromAddress(doc, base) {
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
  const { blocks, meta, ...head } = doc;
  return { ...head, meta: { ...meta, source: base }, blocks };
}
