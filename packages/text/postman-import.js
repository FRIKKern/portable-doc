// SPDX-License-Identifier: Apache-2.0
// fromPostman: a Postman collection (v2.0 or v2.1 JSON: info and an item tree) as an API usage doc. The
// collection's name is the title and its description (Markdown) the intro, then its auth type and variables;
// each folder a heading nested by depth (at most level 6) with its description, auth type and variables; each
// request a heading with its description, an api-endpoint block (method, URL with {{variables}} kept as text,
// its query and path params), a headers table, its body (raw as code, a form as a table) and its auth by type
// only; then each saved response as an example (its status and body, cut at 4 KB). Always "(hidden)":
// Authorization, Cookie, and any header, param, form field, JSON key or variable whose name holds KEY, TOKEN,
// SECRET, PASSWORD or AUTH. Scripts are counted, never shown or run. Every step is drawn from the import's
// work meter (import-work.js); where it runs out the rest is left out, said in a last paragraph and the budget
// notice. Nothing is sent, run, evaluated or read besides.

import { readJsonTokens } from './url-mask-readers.js';
import { Origins } from './url-mask-shell.js';
import { maskedImport } from './url-secret.js';
import { readMarkdown } from './heading-attrs.js';
import { importMeta } from './import-meta.js';
import { CELL_WORK, budgetNotice, meterFor } from './import-work.js';
import { numberText } from './number-text.js';

/** The work of one folder or request's heading and endpoint. */
export const ENTRY_WORK = 256;
/** What a secret value is shown as. */
export const HIDDEN = '(hidden)';
/** How much of a saved response's body is shown. */
export const EXAMPLE_CUT = 4096;
const SCHEMA = /^https?:\/\/schema\.getpostman\.com\/json\/collection\/v2\.[01]\.\d+\/collection\.json$/;
const SECRET = /KEY|TOKEN|SECRET|PASSWORD|AUTH|^\s*cookie\s*$/i;
const LANG = [[/json/i, 'json'], [/graphql/i, 'graphql'], [/html/i, 'html'], [/xml/i, 'xml'], [/javascript/i, 'javascript']];
// A JSON key (at most 256 characters, so a run of quotes is never scanned twice) and the colon after it.
const JSON_KEY = /"((?:[^"\\\n]|\\.){0,256})"(\s*:\s*)/g;
// A URL's user and password, after its // whatever the scheme (jdbc:postgresql:, {{proto}}:), anywhere in the
// text. Each match starts at a //, and the user part is bounded, so the scan is linear.
const URL_CREDENTIALS = /\/\/[^\s/?#@'"]{1,256}@/g;
// A query, fragment or form pair: after ? & # ; or the start of a form body.
// A name never holds ? & # ; or =, so a run of them is never scanned from each start; a value stops at a quote.
const QUERY_PAIR = /([?&#;])([^=?&#;\s"']*)=([^&#;\s"']*)/g;

// Postman stopgap until the URL masking redesign. Decide on the original
// authority, before a legacy replacement can erase a strict terminator.
// Return sorted half-open ranges. Never count @ signs in a path or sibling.
function strictMasks(text) {
  const ranges = [];
  const scheme = /(?:^|(?<=[\s"'`=(<,;&?#\[{|]))(?:[a-z][a-z\d+.-]*|\{\{[\w.-]+\}\}):\/\//gi;
  const stop = /[/?#\\'"`\s,;&<>()\[\]{}|]/;
  let cursor = -1, part = 'authority';
  for (let m; (m = scheme.exec(text)); ) {
    // A delimiter inside an open path is still path text. Walk only the
    // gap since the previous candidate, even when repeatedly rejecting one.
    for (; cursor >= 0 && cursor < m.index; cursor++) {
      const c = text[cursor];
      if (/[\s"'`]/.test(c)) {
        part = 'authority';
        break;
      }
      if (c === '?' || c === '#') part = 'parameters';
      else if (c === '/' && part === 'authority') part = 'path';
    }
    cursor = scheme.lastIndex;
    if (part === 'path' || (part === 'parameters' && !/[=?&]/.test(text[m.index - 1]))) continue;
    const at = scheme.lastIndex;
    let end = at, first = -1, last = -1;
    while (end < text.length && !stop.test(text[end])) {
      if (text[end] === '@') {
        if (first < 0) first = end;
        last = end;
      }
      end++;
    }
    if (last === first) continue;
    // Brackets are allowed only around a host literal immediately after @.
    if (end === last + 1 && text[end] === '[') {
      end++;
      while (end < text.length && !stop.test(text[end])) end++;
      if (text[end] === ']') {
        end++;
        while (end < text.length && !stop.test(text[end])) end++;
      }
    }
    const host = text.slice(last + 1, end);
    if (!host.endsWith(':') && !host.includes('@') && URL.canParse('https://' + host)) {
      ranges.push(at, last);
    } else {
      // Invalid host or port. Include this URL's path, query and fragment.
      while (end < text.length && (!stop.test(text[end]) || /[/?#]/.test(text[end]))) end++;
      ranges.push(m.index, end);
    }
    scheme.lastIndex = end;
  }
  return ranges;
}

// Carry the range endpoints through one legacy pass. Only the positions
// change. Never substitute the wider masks before the last form pass (#3654).
function trackedPass(text, ranges, prefix, map) {
  const edits = [];
  let i = 0, shift = 0;
  function move(start, end) {
    if (map) edits.push([start, end]);
    while (i < ranges.length && ranges[i] <= start) ranges[i++] += shift;
    while (i < ranges.length && ranges[i] < end) ranges[i++] = start + shift;
    shift += HIDDEN.length - (end - start);
  }
  const credentials = text.replace(URL_CREDENTIALS, (match, at) => {
    move(at + 2, at + match.length - 1);
    return `//${HIDDEN}@`;
  });
  while (i < ranges.length) ranges[i++] += shift;
  map?.edit(edits);
  edits.length = 0;
  i = shift = 0;
  const pairs = (prefix + credentials).replace(QUERY_PAIR, (match, sep, name, value, at) => {
    if (!SECRET.test(name)) return match;
    const end = at + match.length - prefix.length;
    move(end - value.length, end);
    return `${sep}${name}=${HIDDEN}`;
  });
  while (i < ranges.length) ranges[i++] += shift;
  map?.edit(edits);
  return pairs.slice(prefix.length);
}

// Slice only the legacy output. A shorter mask cannot move omitted bytes
// into a saved example, including when the old cut falls inside ://.
function widen({ text, ranges }, limit = text.length, map) {
  const edits = [];
  let out = '', from = 0;
  for (let i = 0; i < ranges.length && ranges[i] < limit; i += 2) {
    const start = ranges[i], end = ranges[i + 1];
    if (start === end) continue;
    if (map) edits.push([start, end, new Int32Array(HIDDEN.length)]);
    out += text.slice(from, start) + HIDDEN;
    from = end;
  }
  map?.edit(edits);
  return out + text.slice(from, limit);
}

/** The key `raw` (as written between its quotes) as JSON reads it: password is password. */
function jsonKey(raw) {
  try {
    return JSON.parse(`"${raw}"`);
  } catch {
    return raw;
  }
}

/** Where the JSON value starting at `at` in `s` ends: past a string, a balanced { } or [ ] (strings inside skipped), or a bare word. */
function valueEnd(s, at) {
  const c = s[at];
  if (c === '"') {
    let i = at + 1;
    while (i < s.length && s[i] !== '"') i += s[i] === '\\' ? 2 : 1;
    return Math.min(i + 1, s.length);
  }
  if (c === '{' || c === '[') {
    let depth = 0;
    for (let i = at; i < s.length; i++) {
      if (s[i] === '"') {
        i++;
        while (i < s.length && s[i] !== '"') i += s[i] === '\\' ? 2 : 1;
      } else if (s[i] === '{' || s[i] === '[') depth++;
      else if ((s[i] === '}' || s[i] === ']') && --depth === 0) return i + 1;
    }
    return s.length;
  }
  let i = at;
  while (i < s.length && !/[,}\]\s]/.test(s[i])) i++;
  return i;
}
const CUT = "The rest of this collection was not read: the import's work budget ran out.";

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const str = (v) => (typeof v === 'string' ? v : '');
const list = (v) => (Array.isArray(v) ? v : []);
const t = (value) => [{ type: 'text', value }];
const para = (value) => ({ type: 'paragraph', content: t(value) });
const cell = (v) => (v ? t(v) : []);
const scalar = (v) => (typeof v === 'string' ? v : typeof v === 'number' ? numberText(v) : typeof v === 'boolean' ? (v ? 'true' : 'false') : '');
const fail = (message) => ({ doc: null, notices: [], failure: { kind: 'usage', message: `not a Postman collection: ${message}` } });

/** True when the first 64 kB of `text` are a JSON object whose info.schema names a Postman collection v2.0 or v2.1 schema. */
export function postmanRoot(text) {
  const s = str(text).slice(0, 65536);
  if (!/^\uFEFF?\s*\{/.test(s)) return false;
  const path = [];
  let key = null;
  for (const m of s.matchAll(/"((?:[^"\\]|\\.)*)"(\s*:)?|[{}[\]]/g)) {
    if (m[0] === '{' || m[0] === '[') {
      path.push(key);
      key = null;
    } else if (m[0] === '}' || m[0] === ']') {
      path.pop();
      key = null;
    } else if (m[2]) key = m[1];
    else if (path.length === 2 && path[1] === 'info' && key === 'schema' && SCHEMA.test(m[1].replace(/\\\//g, '/'))) return true;
    else key = null;
  }
  return false;
}

/**
 * A Postman collection (JSON text) as { doc, notices }, by the rules above; `title` the doc's title when the
 * collection has no name. Other JSON gives { doc: null, notices: [], failure }. `limits` are the import's
 * limits or its meter. Never throws, reads no file and fetches nothing.
 */
export function fromPostman(text, limits, options) {
  return maskedImport(readPostman, text, limits, options);
}

function readPostman(text, limits, { title } = {}) {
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
  if (!isObject(root) || !isObject(root.info) || !Array.isArray(root.item)) return fail('it needs an info object and an item list');

  const blocks = [];
  const notices = [];
  let scripts = 0;
  const words = (v) => (meter.spend(str(v).length) ? str(v).replace(/\s+/g, ' ').trim() : '');
  const secret = (name) => SECRET.test(name);
  // Each secret JSON key's whole value (a string, number, literal, object or array, even one cut short) as "(hidden)";
  // one pass, each value scanned once.
  const hideJson = (s, map) => {
    const edits = [];
    let out = '';
    let from = 0;
    JSON_KEY.lastIndex = 0;
    for (let m; (m = JSON_KEY.exec(s)); ) {
      if (m.index < from || !secret(jsonKey(m[1]))) continue;
      const at = m.index + m[0].length;
      const end = valueEnd(s, at);
      if (map) edits.push([at, end, new Int32Array(HIDDEN.length + 2)]);
      out += `${s.slice(from, at)}"${HIDDEN}"`;
      from = end;
      JSON_KEY.lastIndex = Math.max(end, JSON_KEY.lastIndex);
    }
    map?.edit(edits);
    return out + s.slice(from);
  };
  const legacyUrl = (url) => url.replace(URL_CREDENTIALS, `//${HIDDEN}@`).replace(QUERY_PAIR, (m, sep, name) => (secret(name) ? `${sep}${name}=${HIDDEN}` : m));
  function masked(input, form = false, map) {
    const ranges = strictMasks(input);
    if (!ranges.length && !map) {
      const text = legacyUrl(input);
      return { text: form ? legacyUrl(`&${text}`).slice(1) : text, ranges };
    }
    const text = trackedPass(input, ranges, '', map);
    return { text: form ? trackedPass(text, ranges, '&', map) : text, ranges };
  }
  // Keep the exact old spelling and visibility cut. The map follows only
  // copied source, never generated quotes, markers or a previously cut tail.
  function display(source, body, limit = Infinity) {
    const tokens = readJsonTokens(source, secret);
    const map = tokens.length ? new Origins(source.length) : null;
    const input = body ? hideJson(source, map) : source;
    const legacy = masked(input, body && !/^\s*[{[<]/.test(source), map);
    const shown = widen(legacy, limit, map);
    const prior = shown.slice(0, limit);
    let text = prior;
    if (map) {
      map.keepPrefix(prior.length);
      text = map.finish(source.length, prior, tokens).shown;
    }
    return { text: text.slice(0, limit), cut: legacy.text.length > limit || shown.length > limit || text.length > limit };
  }
  function hideUrl(raw) {
    const url = words(raw);
    // Normalization may have changed string contents or repaired invalid
    // JSON. Only original text has authoritative source offsets.
    return raw === url ? display(url, false).text : widen(masked(url));
  }
  function markdown(value) {
    const md = isObject(value) ? str(value.content) : str(value);
    if (!md.trim() || meter.over) return;
    const read = readMarkdown(md, meter);
    const at = blocks.length;
    for (const x of read.notices) notices.push(typeof x.path === 'string' ? { ...x, path: x.path.replace(/^\/blocks\/(\d+)/, (_, i) => `/blocks/${Number(i) + at}`) } : x);
    for (const b of read.blocks) blocks.push(b);
  }
  // Key/value rows, each secret value hidden (and a URL's user and password in any value) and a disabled one
  // marked; charged before any row is made.
  function pairs(label, given, valueOf = (p) => hideUrl(scalar(p.value))) {
    const rows = given.filter(isObject);
    if (!rows.length || !meter.spend((rows.length + 1) * 2 * CELL_WORK)) return;
    const made = rows.map((p) => {
      const name = words(p.key);
      const value = secret(name) ? HIDDEN : valueOf(p);
      return [cell(name), cell(p.disabled === true ? `${value} (off)`.trim() : value)];
    });
    blocks.push(para(`${label}:`), { type: 'table', head: [t('Name'), t('Value')], rows: made });
  }
  const auth = (a) => {
    const text = isObject(a) ? words(a.type) : '';
    const type = widen({ text, ranges: strictMasks(text) });
    if (type && type !== 'noauth') blocks.push(para(`Authentication: ${type}.`));
  };
  const code = (value, lang) => ({ type: 'code', value, ...(lang ? { lang } : {}) });
  const langOf = (v) => LANG.find(([re]) => re.test(v))?.[1];
  // Each part of a folder or the collection besides its items: description, auth, variables; scripts counted.
  function owned(x) {
    markdown(x.description);
    auth(x.auth);
    pairs('Variables', list(x.variable));
    scripts += list(x.event).length;
  }

  const named = words(root.info.name);
  owned({ ...root.info, auth: root.auth, variable: root.variable, event: root.event });

  // The item tree, walked with a stack (never by recursion).
  const stack = [...root.item].reverse().map((x) => ({ x, level: 1 }));
  while (stack.length && !meter.over) {
    const { x, level } = stack.pop();
    if (!isObject(x) || !meter.spend(ENTRY_WORK)) continue;
    if (Array.isArray(x.item)) {
      blocks.push({ type: 'heading', level: Math.min(level, 6), content: t(words(x.name) || 'Folder') });
      owned(x);
      if (meter.spend(x.item.length)) for (let i = x.item.length - 1; i >= 0; i--) stack.push({ x: x.item[i], level: level + 1 });
    } else request(x, Math.min(level, 6));
  }

  function request(x, level) {
    const r = isObject(x.request) ? x.request : { url: x.request };
    const method = words(r.method).toUpperCase() || 'GET';
    const u = isObject(r.url) ? r.url : { raw: str(r.url) };
    const host = Array.isArray(u.host) ? u.host.map(str).join('.') : str(u.host);
    const path = Array.isArray(u.path) ? u.path.map((p) => (isObject(p) ? str(p.value) : str(p))).join('/') : str(u.path);
    const raw = str(u.raw) || `${u.protocol ? `${str(u.protocol)}://` : ''}${host}${path ? `/${path}` : ''}`;
    const url = hideUrl(raw);
    blocks.push({ type: 'heading', level, content: t(words(x.name) || `${method} ${url}`) });
    markdown(r.description ?? x.description);
    if (meter.over) return;
    const ps = [['query', list(u.query)], ['path', list(u.variable)]].flatMap(([where, given]) =>
      meter.spend(given.length * CELL_WORK) ? given.filter(isObject).map((p) => ({ name: words(p.key), in: p.disabled === true ? `${where} (off)` : where, ...(scalar(p.value) !== '' ? { description: secret(str(p.key)) ? HIDDEN : hideUrl(scalar(p.value)) } : {}) })) : [],
    );
    blocks.push({ type: 'api-endpoint', method, path: url, ...(ps.length ? { params: ps } : {}) });
    pairs('Headers', list(r.header));
    const body = isObject(r.body) ? r.body : {};
    const mode = words(body.mode);
    if (mode === 'urlencoded' || mode === 'formdata') pairs(`Body (${mode})`, list(body[mode]), (p) => (p.type === 'file' ? `file ${words(str(Array.isArray(p.src) ? p.src[0] : p.src).split(/[/\\]/).pop())}`.trim() : hideUrl(scalar(p.value))));
    else if (mode === 'raw' && str(body.raw) && meter.spend(body.raw.length)) {
      const lang = words(body.options?.raw?.language);
      // A secret JSON key is hidden whatever the body is labelled: an unlabelled or text body may hold JSON too.
      blocks.push(para(`Body (${lang || 'raw'}):`), code(display(body.raw, true).text, langOf(lang)));
    } else if (mode === 'graphql' && isObject(body.graphql) && meter.spend(str(body.graphql.query).length)) blocks.push(para('Body (GraphQL):'), code(str(body.graphql.query), 'graphql'));
    else if (mode === 'file') blocks.push(para(`Body: a file${isObject(body.file) && str(body.file.src) ? ` (${words(body.file.src.split(/[/\\]/).pop())})` : ''}.`));
    auth(r.auth);
    scripts += list(x.event).length;
    for (const res of list(x.response)) {
      if (meter.over || !meter.spend(ENTRY_WORK)) break;
      if (!isObject(res)) continue;
      const status = [Number.isFinite(res.code) ? numberText(res.code) : '', words(res.status)].filter(Boolean).join(' ');
      blocks.push(para(`Example${words(res.name) ? ` "${words(res.name)}"` : ''}${status ? `: ${status}` : ''}.`));
      const full = str(res.body);
      // A body is charged at its whole size, though only its first 4 KB are shown.
      if (!full || !meter.spend(full.length)) continue;
      const lang = langOf(words(res._postman_previewlanguage));
      // Hidden before the cut, so a secret the cut falls inside is hidden whole.
      const { text: hidden, cut } = display(full, true, EXAMPLE_CUT);
      const shown = cut ? `${hidden}\n...` : hidden;
      blocks.push(code(shown, lang));
      if (cut) blocks.push(para(`Cut at 4 KB of ${numberText(full.length)} characters.`));
    }
  }

  if (!meter.over && scripts) blocks.push(para(`Not shown: ${numberText(scripts)} script${scripts === 1 ? '' : 's'}, never run.`));
  const own = named || title;
  if (meter.over) {
    blocks.push(para(CUT));
    notices.push(budgetNotice(meter, `/blocks/${blocks.length - 1}`, 1, lines()));
  }
  return { doc: importMeta({ ...(own ? { title: own } : {}), blocks }), notices };
}
