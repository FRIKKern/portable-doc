// SPDX-License-Identifier: Apache-2.0
// `portable-doc import https://…/README.md -o doc.json`: the Markdown fetched as links --check --external
// asks (its timeout, redirect limit and user-agent), and each relative address made full under the page.
// The fetch is passed in, so tests need no network.

import { REDIRECTS, TIMEOUT, USER_AGENT } from './links-external.js';
import { addresses } from './link-list.js';
import { readWords, utf8Text } from './shared.js';

// The most a page may hold: a README is far smaller, and a cut page would import wrong.
export const MAX_BYTES = 10 * 1024 * 1024;
// Content types that are Markdown: text/plain too, as raw GitHub files are served.
const TEXT = new Set(['text/markdown', 'text/x-markdown', 'text/plain']);

/** A github.com …/blob/… page as its raw file's address; any other address as given, its #fragment dropped. */
export function rawUrl(href) {
  const at = href.replace(/#[\s\S]*$/, '');
  const m = at.match(/^https?:\/\/(?:www\.)?github\.com\/([^/?]+)\/([^/?]+)\/blob\/([^?]+)(?:\?.*)?$/is);
  return m ? `https://raw.githubusercontent.com/${m[1]}/${m[2]}/${m[3]}` : at;
}

const cancel = (res) => res.body?.cancel?.().catch(() => {});

/** The body's bytes, or null when it holds more than `max`. */
async function bodyBytes(res, max) {
  if (!res.body?.getReader) {
    const bytes = new Uint8Array(await res.arrayBuffer());
    return bytes.length > max ? null : bytes;
  }
  const reader = res.body.getReader();
  const parts = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return Buffer.concat(parts);
    size += value.length;
    if (size > max) {
      await reader.cancel().catch(() => {});
      return null;
    }
    parts.push(value);
  }
}

/**
 * Fetch the Markdown at `href` (a github.com blob page through its raw form): { text } or
 * { error } in plain words, such as 'HTTP 404', 'no answer within 10 s' or 'not text: image/png'.
 */
export async function fetchMarkdown(href, { fetch = globalThis.fetch, timeout = TIMEOUT, redirects = REDIRECTS, max = MAX_BYTES } = {}) {
  let url;
  try {
    url = new URL(rawUrl(href)).href;
  } catch {
    return { error: 'not a valid address' };
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout * 1000);
  try {
    for (let hop = 0; ; hop++) {
      const res = await fetch(url, { method: 'GET', redirect: 'manual', signal: controller.signal, headers: { 'user-agent': USER_AGENT } });
      const to = res.headers.get('location');
      if (res.status >= 300 && res.status < 400 && to) {
        await cancel(res);
        if (hop === redirects) return { error: `more than ${redirects} redirects` };
        url = new URL(to, url).href;
        continue;
      }
      if (res.status < 200 || res.status >= 300) {
        await cancel(res);
        return { error: `HTTP ${res.status}` };
      }
      const type = (res.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase();
      if (!TEXT.has(type)) {
        await cancel(res);
        return { error: `not text: ${type || 'no content type'}` };
      }
      const bytes = Number(res.headers.get('content-length')) > max ? null : await bodyBytes(res, max);
      if (bytes === null) {
        await cancel(res);
        return { error: `larger than ${max / 1024 / 1024} MB` };
      }
      try {
        return { text: utf8Text(bytes).replace(/^﻿/, '') };
      } catch (error) {
        return { error: readWords(error) };
      }
    }
  } catch (err) {
    if (controller.signal.aborted) return { error: `no answer within ${timeout} s` };
    const code = err?.cause?.code ?? err?.code;
    return { error: code === 'ENOTFOUND' || code === 'EAI_AGAIN' ? 'the host does not resolve' : 'cannot connect' };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Rewrite in place each relative address in `doc` (links, image src and the other address fields)
 * as a full address under `base`; #anchors and addresses with a scheme stay as written.
 */
export function fullAddresses(doc, base) {
  for (const { href, sets } of addresses(doc.blocks)) {
    if (href === '' || href.startsWith('#') || /^[a-z][a-z0-9+.-]*:/i.test(href)) continue;
    let to;
    try {
      to = new URL(href, base).href;
    } catch {
      continue;
    }
    for (const set of sets) set(to);
  }
}
