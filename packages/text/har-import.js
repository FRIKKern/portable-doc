// SPDX-License-Identifier: Apache-2.0
// fromHar: a HAR 1.2 file (a browser's "Save all as HAR": JSON with log.pages and log.entries) as an API trace
// doc. The first page's title is the title; the creator and every page title the intro; a summary (requests by
// status, total size received, the five slowest); then each request in time order: a heading "METHOD path", an
// api-endpoint block (method and URL), its status and time, its request and response headers as tables, and its
// bodies when text (cut at BODY_CUT; a binary body named by type and size only). Always "(hidden)": Cookie,
// Set-Cookie, Authorization and Proxy-Authorization, and any header, query parameter, form field or JSON key
// whose name holds KEY, TOKEN, SECRET, PASSWORD, SESSION or AUTH; cookies arrays and the server IP are left out.
// Every step is drawn from the import's work meter (import-work.js); where it runs out the rest is left out,
// said in a last paragraph and the budget notice. Nothing is replayed or fetched and no other file is read.

import { importMeta } from './import-meta.js';
import { CELL_WORK, budgetNotice, meterFor } from './import-work.js';
import { numberText } from './number-text.js';
import { safeUrl } from './util.js';

/** The work of one request's heading, endpoint and frames. */
export const ENTRY_WORK = 1024;
/** The most characters of a text body shown; the rest is cut. */
export const BODY_CUT = 4096;
/** What a secret value is shown as. */
export const HIDDEN = '(hidden)';
const SECRET = /KEY|TOKEN|SECRET|PASSWORD|SESSION|AUTH/i;
const ALWAYS = /^\s*(?:cookie|set-cookie|authorization|proxy-authorization)\s*$/i;
const TEXT_TYPE = /^text\/|[/+](?:json|xml|javascript|ecmascript|graphql|csv|yaml|x-ndjson)\b/i;
const FORM = /^application\/x-www-form-urlencoded/i;
const LANG = [[/json/i, 'json'], [/html/i, 'html'], [/xml/i, 'xml'], [/javascript|ecmascript/i, 'javascript'], [/css/i, 'css']];
const COLON = /\s*:\s*/y;
const PLAIN_VALUE = /[^,}\]\s]*/y;
const JSON_START = /^\s*[[{]/;
const URL_START = /^[a-z][\w+.-]*:\/\//i;
const CUT = "The rest of this trace was not read: the import's work budget ran out.";

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const str = (v) => (typeof v === 'string' ? v : '');
const list = (v) => (Array.isArray(v) ? v : []);
const num = (v) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null);
const t = (value) => [{ type: 'text', value }];
const para = (value) => ({ type: 'paragraph', content: t(value) });
const cell = (v) => (v ? t(v) : []);
const count = (n, word) => `${numberText(n)} ${word}${n === 1 ? '' : 's'}`;
const secret = (name) => ALWAYS.test(name) || SECRET.test(name);
const sizeText = (n) => (n < 1024 ? `${numberText(n)} B` : n < 1048576 ? `${numberText(n / 1024, 1)} KB` : `${numberText(n / 1048576, 1)} MB`);
const decode = (s) => {
  try {
    return decodeURIComponent(s.replace(/\+/g, ' '));
  } catch {
    return s;
  }
};
// The index just past the JSON string opening at q, or the text's end when it is cut short.
const stringEnd = (s, q) => {
  for (let i = q + 1; i < s.length; i++) {
    if (s[i] === '\\') i++;
    else if (s[i] === '"') return i + 1;
  }
  return s.length;
};
// The index just past the JSON value starting at v: a string, a whole object or array, or a number or word.
const valueEnd = (s, v) => {
  if (s[v] === '"') return stringEnd(s, v);
  if (s[v] !== '{' && s[v] !== '[') {
    PLAIN_VALUE.lastIndex = v;
    return v + PLAIN_VALUE.exec(s)[0].length;
  }
  let depth = 0;
  for (let i = v; i < s.length; i++) {
    if (s[i] === '"') i = stringEnd(s, i) - 1;
    else if (s[i] === '{' || s[i] === '[') depth++;
    else if ((s[i] === '}' || s[i] === ']') && --depth === 0) return i + 1;
  }
  return s.length;
};
// JSON text with every secret-named key's value (string, number, object or array) shown as HIDDEN, in one pass;
// a value cut at the end of the shown text is hidden all the same.
function hideJson(s) {
  let out = '';
  let i = 0;
  for (let q = s.indexOf('"'); q >= 0; q = s.indexOf('"', i)) {
    const end = stringEnd(s, q);
    COLON.lastIndex = end;
    const colon = COLON.exec(s);
    if (!colon || !secret(s.slice(q + 1, end - 1))) {
      out += s.slice(i, end);
      i = end;
      continue;
    }
    const v = end + colon[0].length;
    const after = valueEnd(s, v);
    out += s.slice(i, v) + (after > v ? `"${HIDDEN}"` : '');
    i = after;
  }
  return out + s.slice(i);
}
const fail = (message) => ({ doc: null, notices: [], failure: { kind: 'usage', message: `not a HAR file: ${message}` } });

/**
 * A HAR file (JSON text) as { doc, notices }, by the rules above; `title` the doc's title when no page has one.
 * Text that is not JSON, or JSON with no log.entries, gives { doc: null, notices: [], failure }. `limits` are the
 * import's limits or its meter. Never throws, reads no file and fetches nothing.
 */
export function fromHar(text, limits, { title } = {}) {
  const meter = meterFor(limits);
  const src = str(text).replace(/^\uFEFF/, '');
  const lines = () => src.split('\n').length;
  if (!meter.spend(src.length)) return { doc: importMeta({ ...(title ? { title } : {}), blocks: [para(CUT)] }), notices: [budgetNotice(meter, '/blocks/0', 1, lines())] };
  let root;
  try {
    root = JSON.parse(src);
  } catch {
    return fail('its text is not JSON');
  }
  const log = isObject(root) && isObject(root.log) ? root.log : null;
  if (!log || !Array.isArray(log.entries)) return fail('it has no log.entries list');

  const blocks = [];
  const words = (v) => (meter.spend(str(v).length) ? str(v).replace(/\s+/g, ' ').trim() : '');
  // A query or fragment with each secret parameter's value hidden; a part with no = is kept as written.
  const hideQuery = (q) => (meter.spend(q.length) ? q.split('&').map((part) => (part.includes('=') && secret(decode(part.slice(0, part.indexOf('='))))) ? `${part.slice(0, part.indexOf('='))}=${HIDDEN}` : part).join('&') : '');
  function hideUrl(url) {
    // The userinfo runs to the last @ before the host's end, so a password holding an @ is hidden whole.
    const scheme = /^[a-z][\w+.-]*:\/\//i.exec(url);
    const end = scheme ? url.slice(scheme[0].length).search(/[/?#]/) : -1;
    const auth = scheme ? (end < 0 ? url.slice(scheme[0].length) : url.slice(scheme[0].length, scheme[0].length + end)) : '';
    const cut = auth.lastIndexOf('@');
    const at = cut < 0 ? url : `${scheme[0]}${HIDDEN}${url.slice(scheme[0].length + cut)}`;
    const hash = at.indexOf('#');
    const rest = hash < 0 ? at : at.slice(0, hash);
    const frag = hash < 0 ? '' : `#${hideQuery(at.slice(hash + 1))}`;
    const q = rest.indexOf('?');
    return q < 0 ? rest + frag : `${rest.slice(0, q)}?${hideQuery(rest.slice(q + 1))}${frag}`;
  }
  const pathOf = (url) => url.replace(/^[a-z][\w+.-]*:\/\/[^/?#]*/i, '').replace(/[?#].*$/s, '') || '/';
  const table = (head, rows) => {
    if (rows.length && meter.spend((rows.length + 1) * head.length * CELL_WORK)) blocks.push({ type: 'table', head: head.map((h) => t(h)), rows });
  };
  // Name/value rows (headers, form fields), each secret value hidden; charged before any row is made.
  function pairs(label, given) {
    const rows = [];
    if (!given.length || !meter.spend(given.length * 2 * CELL_WORK)) return;
    for (const p of given) {
      if (meter.over) return;
      const name = isObject(p) ? words(p.name) : '';
      const value = !isObject(p) ? '' : secret(name) ? HIDDEN : typeof p.value === 'string' ? words(p.value) : p.fileName ? `file ${words(p.fileName)}` : '';
      // A value that is an address (Referer, Location) keeps its secret query parameters hidden too.
      rows.push([cell(name), cell(URL_START.test(value) ? hideUrl(value) : value)]);
    }
    blocks.push(para(`${label}:`));
    table(['Name', 'Value'], rows);
  }
  // A body: text shown (JSON secrets hidden, cut at BODY_CUT), anything else named by its type and size only.
  function body(label, mime, given, size, base64) {
    const value = str(given);
    const bytes = num(size) ?? (base64 ? Math.floor((value.length * 3) / 4) : value.length);
    if (!value) {
      if (bytes > 0) blocks.push(para(`${label}: ${mime || 'unknown type'}, ${sizeText(bytes)}, not in the file.`));
      return;
    }
    if (base64 || (mime && !TEXT_TYPE.test(mime))) {
      blocks.push(para(`${label}: ${mime || 'binary'}, ${sizeText(bytes)}, not shown.`));
      return;
    }
    if (!meter.spend(value.length)) return;
    // Cut first, so the secret scan reads BODY_CUT characters at most; a value cut short is hidden all the same.
    const cut = value.length > BODY_CUT;
    const kept = cut ? value.slice(0, /[\uD800-\uDBFF]/.test(value[BODY_CUT - 1]) ? BODY_CUT - 1 : BODY_CUT) : value;
    // JSON is scanned by its type or by its look: a fetch with a string body is sent as text/plain.
    const shown = /json/i.test(mime) || JSON_START.test(kept) ? hideJson(kept) : kept;
    blocks.push(para(`${label} (${mime || 'text'}${cut ? `, the first 4 KB of ${sizeText(bytes)}` : ''}):`));
    const lang = LANG.find(([re]) => re.test(mime))?.[1];
    blocks.push({ type: 'code', value: shown, ...(lang ? { lang } : {}) });
  }

  // Each request with its start time, status, size and time, charged one at a time; then in time order.
  const rows = [];
  for (const [i, e] of log.entries.entries()) {
    if (!meter.spend(CELL_WORK)) break;
    if (!isObject(e)) continue;
    const req = isObject(e.request) ? e.request : {};
    const res = isObject(e.response) ? e.response : {};
    const content = isObject(res.content) ? res.content : {};
    const started = Date.parse(str(e.startedDateTime));
    rows.push({ i, e, req, res, content, at: Number.isFinite(started) ? started : Infinity, status: num(res.status) ?? 0, size: num(content.size) ?? num(res.bodySize) ?? 0, time: num(e.time) ?? 0 });
  }
  if (meter.spend(rows.length * 32)) rows.sort((a, b) => (a.at === b.at ? 0 : a.at < b.at ? -1 : 1) || a.i - b.i);
  rows.forEach((r, k) => Object.assign(r, { id: `request-${k + 1}`, head: `${words(r.req.method).toUpperCase() || '?'} ${pathOf(words(r.req.url))}` }));

  const pages = list(log.pages).filter(isObject);
  const own = pages.length && meter.spend(pages.length * CELL_WORK) ? words(pages[0].title) : '';
  const creator = isObject(log.creator) ? [words(log.creator.name), words(log.creator.version)].filter(Boolean).join(' ') : '';
  if (creator) blocks.push(para(`Recorded with ${creator}.`));
  const named = meter.over ? [] : pages.map((p) => words(p.title)).filter(Boolean);
  if (named.length) blocks.push(para(`${named.length === 1 ? 'Page' : 'Pages'}: ${named.join('; ')}.`));

  if (!meter.over) {
    blocks.push({ type: 'heading', level: 1, id: 'summary', content: t('Summary') });
    const total = rows.reduce((sum, r) => sum + r.size, 0);
    blocks.push(para(`${count(rows.length, 'request')}, ${sizeText(total)} received.`));
    const by = new Map();
    for (const r of rows) by.set(r.status, (by.get(r.status) ?? 0) + 1);
    table(['Status', 'Requests'], [...by].sort((a, b) => a[0] - b[0]).map(([s, n]) => [cell(numberText(s)), cell(numberText(n))]));
    const slow = meter.spend(rows.length * 32) ? [...rows].sort((a, b) => b.time - a.time || a.i - b.i).slice(0, 5) : [];
    const link = (r) => [{ type: 'link', href: safeUrl(`#${r.id}`), children: t(r.head) }];
    if (slow.length) blocks.push(para('Slowest requests:'));
    table(['Request', 'Status', 'Time'], slow.map((r) => [link(r), cell(numberText(r.status)), cell(`${numberText(Math.round(r.time))} ms`)]));
  }

  for (const r of rows) {
    if (meter.over || !meter.spend(ENTRY_WORK)) break;
    const { req, res, content } = r;
    blocks.push({ type: 'heading', level: 1, id: r.id, content: t(r.head) });
    blocks.push({ type: 'api-endpoint', method: words(req.method).toUpperCase(), path: hideUrl(words(req.url)) });
    const status = [numberText(r.status), words(res.statusText)].filter(Boolean).join(' ');
    blocks.push(para(`Status ${status}, ${numberText(Math.round(r.time))} ms, ${sizeText(r.size)} received${str(r.e.startedDateTime) ? `, started ${words(r.e.startedDateTime)}` : ''}.`));
    pairs('Request headers', list(req.headers));
    const post = isObject(req.postData) ? req.postData : null;
    const mime = post ? words(post.mimeType) : '';
    if (post && list(post.params).length) pairs(`Request body (${mime || 'form'})`, list(post.params));
    else if (post && FORM.test(mime) && meter.spend(str(post.text).length)) pairs(`Request body (${mime})`, str(post.text).split('&').filter(Boolean).map((p) => ({ name: decode(p.split('=')[0]), value: decode(p.slice(p.split('=')[0].length + 1)) })));
    else if (post && /^multipart\//i.test(mime)) body('Request body', mime, str(post.text), str(post.text).length, true);
    else if (post) body('Request body', mime, post.text, null, false);
    pairs('Response headers', list(res.headers));
    body('Response body', words(content.mimeType), content.text, content.size, content.encoding === 'base64');
  }

  if (meter.over) {
    blocks.push(para(CUT));
    return { doc: importMeta({ ...((own || title) ? { title: own || title } : {}), blocks }), notices: [budgetNotice(meter, `/blocks/${blocks.length - 1}`, 1, lines())] };
  }
  return { doc: importMeta({ ...((own || title) ? { title: own || title } : {}), blocks }), notices: [] };
}
