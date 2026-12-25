// SPDX-License-Identifier: Apache-2.0
// fromHar: a HAR 1.2 file (a browser's "Save all as HAR": JSON with log.pages and log.entries) as an API trace
// doc. The first page's title is the title; the creator and every page title the intro; a summary (requests by
// status, total size received, the five slowest); then each request in time order: a heading "METHOD path", an
// api-endpoint block (method and URL), its status and time, its request and response headers as tables, and its
// bodies when text (cut at BODY_CUT; a binary body named by type and size only). Always "(hidden)": Cookie,
// Set-Cookie, Authorization and Proxy-Authorization, and any header, query parameter, form field or JSON key
// whose name holds KEY, TOKEN, SECRET, PASSWORD, SESSION or AUTH, and what body-places.js finds; cookies arrays and
// the server IP are left out. Every step is drawn from the import's work meter (import-work.js); where it runs out the
// rest is left out, said in a last paragraph and the budget notice. Nothing is replayed or fetched and no other file is read.

import { addressPlaces, bodyPlaces, codedSecret, fieldSecret, shownPlaces, textIn, told, valuePlaces, written } from './body-places.js';
import { importMeta } from './import-meta.js';
import { CELL_WORK, budgetNotice, meterFor } from './import-work.js';
import { numberText } from './number-text.js';
import { apart, joined, moved, pairPlaces } from './places.js';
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
// One with no host: Location: /a?b=c, and HTTP/2's :path.
const PATH_START = /^[/?#]/;
const CUT = "The rest of this trace was not read: the import's work budget ran out.";

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const str = (v) => (typeof v === 'string' ? v : '');
const spaced = (v) => str(v).replace(/\s+/g, ' ').trim();
const list = (v) => (Array.isArray(v) ? v : []);
// Places in `raw` as they stand in `shown`, which is spaced(raw).
function inSpaced(raw, shown, places) {
  if (raw === shown) return places;
  const at = new Int32Array(raw.length + 1);
  let n = 0;
  let space = true;
  for (let i = 0; i < raw.length; i++) {
    at[i] = n;
    const now = /\s/.test(raw[i]);
    if (!now || !space) n++;
    space = now;
  }
  at[raw.length] = n;
  return places.map((place) => ({ ...place, start: at[place.start], end: Math.min(at[place.end], shown.length) })).filter(({ start, end }) => start < end);
}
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
// Where the values to hide stand (places.js): each step gives places, and the doc is written once, at the end (written). First
// this import's own steps: what they have always hidden stays hidden. Then the rule the imports share (body-places.js), which
// reads each text as it is written and only adds.
//
// Those of every secret-named key's value in JSON text (string, number, object or array), in one pass; a value cut at the
// end of the shown text is hidden all the same.
function jsonPlaces(s) {
  const places = [];
  let i = 0;
  for (let q = s.indexOf('"'); q >= 0; q = s.indexOf('"', i)) {
    const end = stringEnd(s, q);
    COLON.lastIndex = end;
    const colon = COLON.exec(s);
    if (!colon || !secret(s.slice(q + 1, end - 1))) {
      i = end;
      continue;
    }
    const v = end + colon[0].length;
    i = valueEnd(s, v);
    if (i > v) places.push({ start: v, end: i, write: `"${HIDDEN}"` });
  }
  return places;
}
const fail = (message) => ({ doc: null, notices: [], failure: { kind: 'usage', message: `not a HAR file: ${message}` } });

/**
 * A HAR file (JSON text) as { doc, notices }, by the rules above; `title` the doc's title when no page has one.
 * Text that is not JSON, or JSON with no log.entries, gives { doc: null, notices: [], failure }. `limits` are the
 * import's limits or its meter. Never throws, reads no file and fetches nothing.
 */
export const fromHar = (text, limits, options) => written(readHar(text, limits, options));

function readHar(text, limits, { title } = {}) {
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
  const words = (v) => (meter.spend(str(v).length) ? spaced(v) : '');
  // The places of a query's or fragment's secret parameters; a part with no = is kept as written. With no work left, all of it is left out.
  const inQuery = (q) => (meter.spend(q.length) ? pairPlaces(q, (name) => secret(decode(name)), HIDDEN) : [{ start: 0, end: q.length, write: '' }]);
  function hideUrl(url, added = addressPlaces(url)) {
    // The userinfo runs to the last @ before the host's end, so a password holding an @ is hidden whole.
    const scheme = /^[a-z][\w+.-]*:\/\//i.exec(url);
    const end = scheme ? url.slice(scheme[0].length).search(/[/?#]/) : -1;
    const auth = scheme ? (end < 0 ? url.slice(scheme[0].length) : url.slice(scheme[0].length, scheme[0].length + end)) : '';
    const cut = auth.lastIndexOf('@');
    const login = cut < 0 ? [] : [{ start: scheme[0].length, end: scheme[0].length + cut, write: HIDDEN }];
    const from = cut < 0 ? 0 : login[0].end;
    const hash = url.indexOf('#', from);
    const stop = hash < 0 ? url.length : hash;
    const q = url.slice(from, stop).indexOf('?');
    const fragment = hash < 0 ? [] : moved(inQuery(url.slice(hash + 1)), hash + 1);
    const query = q < 0 ? [] : moved(inQuery(url.slice(from + q + 1, stop)), from + q + 1);
    return told(url, [...login, ...query, ...fragment], added);
  }
  // A request's heading: its method and its address's path, with what is secret there by the whole address, a webhook's by its host.
  function heading(method, url, added) {
    const from = /^(?:[a-z][\w+.-]*:\/\/[^/?#]*)?/i.exec(url)[0].length;
    const path = /^[^?#]*/.exec(url.slice(from))[0];
    const head = `${method} ${path || '/'}`;
    return told(head, [], joined(textIn(head), moved(apart(added, [[from, from + path.length]])[0], method.length + 1)));
  }
  const table = (head, rows) => {
    if (rows.length && meter.spend((rows.length + 1) * head.length * CELL_WORK)) blocks.push({ type: 'table', head: head.map((h) => t(h)), rows });
  };
  // Rows of a form, read as it was sent too, with its line breaks: JSON (curl -d sends it as a form), where an object under a
  // secret's name may go on past an & or an =, or fields on lines of their own. `rows` are names and values as told() gives
  // them, or HIDDEN, and `given` their texts as written: a name, its value, a name.
  function readWhole(rows, given) {
    let text = '';
    const at = given.map((piece, i) => {
      if (i) text += i % 2 ? (piece ? '=' : '') : '&';
      text += piece;
      return [text.length - piece.length, text.length];
    });
    apart(bodyPlaces(text, { type: 'application/x-www-form-urlencoded' }), at).forEach((places, i) => {
      const one = rows[i >> 1][i % 2];
      if (one.added && places.length) one.added = joined(one.added, inSpaced(given[i], one.text, places));
    });
  }
  // Name/value rows (headers, form fields), each secret value hidden; charged before any row is made.
  function pairs(label, given, isForm = false) {
    const rows = [];
    const texts = [];
    if (!given.length || !meter.spend(given.length * 2 * CELL_WORK)) return;
    const isJson = isForm && JSON_START.test(str(given[0]?.name));
    // In a form that is JSON, a name with a quote in it is no field's: the = stands inside a text.
    const isSecret = (name, value) => (isForm ? !(isJson && /["']/.test(name)) && (fieldSecret(decode(name), decode(value)) || codedSecret(value)) : fieldSecret(name, value));
    for (const p of given) {
      if (meter.over) return;
      const name = isObject(p) ? words(p.name) : '';
      const isText = isObject(p) && typeof p.value === 'string';
      const value = !isObject(p) ? '' : secret(name) ? HIDDEN : isText ? words(p.value) : p.fileName ? `file ${words(p.fileName)}` : '';
      // A value that is an address (Referer, Location) keeps its secret query parameters hidden too.
      const shown = URL_START.test(value) ? hideUrl(value) : value && told(value, [], PATH_START.test(value) ? addressPlaces(value) : valuePlaces(value));
      rows.push([name && told(name, [], isJson ? [] : undefined), secret(name) || (isText && isSecret(name, value)) ? HIDDEN : shown]);
      const [rawName, rawValue] = [name && str(p.name), isText ? p.value : value];
      if (isJson) texts.push(rawName, rawValue);
      else if (isForm && (rawValue === '' || rawValue.includes('\n'))) readWhole(rows.slice(-1), [rawName, rawValue]);
    }
    if (isJson) readWhole(rows, texts);
    blocks.push(para(`${label}:`));
    table(['Name', 'Value'], rows.map((row) => row.map(cell)));
  }
  // A body: text shown (JSON secrets hidden, cut at BODY_CUT), anything else named by its type and size only.
  function body(label, mime, given, size, base64, answer = false) {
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
    const own = /json/i.test(mime) || JSON_START.test(kept) ? jsonPlaces(kept) : [];
    blocks.push(para(`${label} (${mime || 'text'}${cut ? `, the first 4 KB of ${sizeText(bytes)}` : ''}):`));
    const lang = LANG.find(([re]) => re.test(mime))?.[1];
    blocks.push({ type: 'code', value: told(kept, own, shownPlaces(value, kept.length, { type: mime, answer })), ...(lang ? { lang } : {}) });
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
  rows.forEach((r, k) => {
    const method = words(r.req.method).toUpperCase() || '?';
    const url = words(r.req.url);
    const added = addressPlaces(url);
    Object.assign(r, { id: `request-${k + 1}`, added, head: heading(method, url, added) });
  });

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
    const method = words(req.method).toUpperCase();
    const url = words(req.url);
    blocks.push({ type: 'api-endpoint', method, path: url && hideUrl(url, r.added) });
    const status = [numberText(r.status), words(res.statusText)].filter(Boolean).join(' ');
    blocks.push(para(`Status ${status}, ${numberText(Math.round(r.time))} ms, ${sizeText(r.size)} received${str(r.e.startedDateTime) ? `, started ${words(r.e.startedDateTime)}` : ''}.`));
    pairs('Request headers', list(req.headers));
    const post = isObject(req.postData) ? req.postData : null;
    const mime = post ? words(post.mimeType) : '';
    if (post && list(post.params).length) pairs(`Request body (${mime || 'form'})`, list(post.params), true);
    else if (post && FORM.test(mime) && meter.spend(str(post.text).length)) pairs(`Request body (${mime})`, str(post.text).split('&').filter(Boolean).map((p) => ({ name: decode(p.split('=')[0]), value: decode(p.slice(p.split('=')[0].length + 1)) })), true);
    else if (post && /^multipart\//i.test(mime)) body('Request body', mime, str(post.text), str(post.text).length, true);
    else if (post) body('Request body', mime, post.text, null, false);
    pairs('Response headers', list(res.headers));
    body('Response body', words(content.mimeType), content.text, content.size, content.encoding === 'base64', true);
  }

  if (meter.over) {
    blocks.push(para(CUT));
    return { doc: importMeta({ ...((own || title) ? { title: own || title } : {}), blocks }), notices: [budgetNotice(meter, `/blocks/${blocks.length - 1}`, 1, lines())] };
  }
  return { doc: importMeta({ ...((own || title) ? { title: own || title } : {}), blocks }), notices: [] };
}
