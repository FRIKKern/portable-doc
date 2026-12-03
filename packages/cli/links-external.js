// SPDX-License-Identifier: Apache-2.0
// `links --check --external`: each distinct http(s) address asked once, so a link to a page that is gone fails.
// Only public addresses are asked, every redirect too (public-address.js): a doc's link to localhost, a private
// or link-local address (cloud metadata at 169.254.169.254) or a host that resolves to one is never requested,
// and is reported 'refused', a warning. The fetch is passed in, so tests need no network.

import { addressRefusal, hostRefusal, pinnedFetch } from './public-address.js';

// What every web request sends and allows: links --check --external and import of a web address.
export const USER_AGENT = 'portable-doc';
export const TIMEOUT = 10; // seconds
export const REDIRECTS = 5;
export const MAX_BYTES = 5 * 1024 * 1024; // the most of a body read

// An address a browser would fetch over the web: http:// or https:// with a host.
export const isWeb = (href) => /^https?:\/\/[^/]/i.test(href);

// The address asked: its #fragment dropped, so page#a and page#b are asked once.
export const asked = (href) => href.replace(/#[\s\S]*$/, '');

// HEAD answers a server may give when it does not take HEAD; the address is then asked with GET.
const REFUSED = new Set([405, 501]);
// Answers that may only mean the server turns away scripts: a warning, not a dead link.
const WARNED = new Set([403, 429]);

/** 'ok', 'warning' (403, 429, or 'refused': an address that is not public, never asked) or 'dead' (another 4xx or 5xx, or a word such as timeout, dns, unreachable). */
export const verdict = (status) => (status === 'refused' ? 'warning' : typeof status === 'string' || status >= 400 ? (WARNED.has(status) ? 'warning' : 'dead') : 'ok');

// Whether `url` (a URL) may be asked: http or https, and a host that is not localhost or an address that is not public.
const mayAsk = (url, refusal) => (url.protocol === 'http:' || url.protocol === 'https:') && !hostRefusal(url.hostname, refusal);

async function request(fetch, url, method, signal) {
  const res = await fetch(url, { method, redirect: 'manual', signal, headers: { 'user-agent': USER_AGENT } });
  await res.body?.cancel().catch(() => {});
  return res;
}

/**
 * The answer to one address: its HTTP status after up to `redirects` redirects, else 'timeout' (no answer
 * within `timeout` seconds), 'dns' (the host does not resolve), 'redirects' (too many), 'invalid', 'unreachable' or
 * 'refused' (the address, or one it redirects to or resolves to, is not public: it is not asked).
 * The default fetch, pinnedFetch, connects only to the addresses it looked up and checked. `refusal` and
 * `lookup` are for tests.
 */
export const ask = async (href, options) => (await follow(href, options)).status;

/**
 * `ask`, with the way there: { status, url, chain }, url the last address reached (the refused one when a
 * redirect leads off the public web) and chain the status of each redirect followed, in order.
 */
export async function follow(href, { refusal = addressRefusal, lookup, fetch = pinnedFetch({ refusal, ...(lookup ? { lookup } : {}) }), timeout = TIMEOUT, redirects = REDIRECTS } = {}) {
  let url;
  const chain = [];
  try {
    url = new URL(href).href;
  } catch {
    return { status: 'invalid', url: href, chain };
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout * 1000);
  const answer = (status) => ({ status, url, chain });
  try {
    for (let hop = 0; ; hop++) {
      if (!mayAsk(new URL(url), refusal)) return answer('refused');
      let res = await request(fetch, url, 'HEAD', controller.signal);
      if (REFUSED.has(res.status)) res = await request(fetch, url, 'GET', controller.signal);
      const to = res.headers.get('location');
      if (res.status < 300 || res.status >= 400 || !to) return answer(res.status);
      chain.push(res.status);
      if (hop === redirects) return answer('redirects');
      url = new URL(to, url).href;
    }
  } catch (err) {
    if (controller.signal.aborted) return answer('timeout');
    const code = err?.cause?.code ?? err?.code;
    if (code === 'ERR_NOT_PUBLIC') return answer('refused');
    return answer(code === 'ENOTFOUND' || code === 'EAI_AGAIN' ? 'dns' : 'unreachable');
  } finally {
    clearTimeout(timer);
  }
}

/** A Map of each distinct address (fragment dropped) to its answer, at most `limit` asked at a time. */
export async function askAll(hrefs, options = {}, limit = 8) {
  const queue = [...new Set(hrefs.map(asked))];
  const answers = new Map();
  const worker = async () => {
    while (queue.length) {
      const href = queue.shift();
      answers.set(href, await ask(href, options));
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, queue.length) }, worker));
  return answers;
}

/**
 * Each web link in `places` ([{ file, href, path }]) asked once: { dead, warnings, asked }, dead and warnings
 * as rows of { file, href, path, status } in the order of `places`, asked the count of distinct addresses.
 */
export async function externalLinks(places, options = {}, limit = 8) {
  const web = places.filter((p) => isWeb(p.href));
  const answers = await askAll(web.map((p) => p.href), options, limit);
  const rows = web.map((p) => ({ file: p.file, href: p.href, path: p.path, status: answers.get(asked(p.href)) }));
  return { dead: rows.filter((r) => verdict(r.status) === 'dead'), warnings: rows.filter((r) => verdict(r.status) === 'warning'), asked: answers.size };
}
