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

// Postman stopgap until the URL masking redesign. Run the legacy replacements
// in their original order, including BOTH form passes (#3654). If a secret
// pair swallowed an @, remember where it starts so the apparent host before
// it can be hidden too. Keep separate fields in url=...&token=... intact.
function maskCredentials(text, swallowed) {
  const masked = `//${HIDDEN}@`;
  if (!swallowed.size) return { credentials: text.replace(URL_CREDENTIALS, masked), moved: swallowed };
  // Carry marked separators through the second credential replacement.
  const positions = swallowed.values();
  let next = positions.next(), shift = 0;
  const moved = new Set();
  function carry(until) {
    while (!next.done && next.value < until) {
      moved.add(next.value + shift);
      next = positions.next();
    }
  }
  const credentials = text.replace(URL_CREDENTIALS, (match, at) => {
    carry(at);
    while (!next.done && next.value < at + match.length) next = positions.next();
    shift += masked.length - match.length;
    return masked;
  });
  carry(text.length);
  return { credentials, moved };
}

function legacyMasks(text, form) {
  let swallowed = new Set();
  for (const prefix of form ? ['', '&'] : ['']) {
    const { credentials, moved } = maskCredentials(text, swallowed);
    swallowed = new Set();
    let shift = -prefix.length;
    text = (prefix + credentials).replace(QUERY_PAIR, (match, sep, name, value, at) => {
      if (!SECRET.test(name)) return match;
      if ((sep === ';' || sep === '&') && (moved.has(at - prefix.length) || /^[^/?#@]*@/.test(value))) swallowed.add(at + shift);
      const masked = `${sep}${name}=${HIDDEN}`;
      shift += masked.length - match.length;
      return masked;
    }).slice(prefix.length);
  }
  return { text, swallowed };
}

// Only remove text from the finished legacy output. A saved example may
// shrink, but nothing past its old cut can move into view.
function hideAmbiguous({ text, swallowed }, { limit = text.length, bareHost = false } = {}) {
  // Start at a field boundary, never at // or :// in an existing path.
  // Capture an unquoted assignment separately so its siblings stay outside.
  const start = /(?:^|(?<=[\s,|;&"'(<>?#]))([\w.%[\]-]+=)?(?:(?:[a-z][a-z\d+.-]*:)+|\{\{[\w.-]+\}\}:)?\/\//gi;
  const sibling = /[&;][^=?&#;\s/"']*=/y;
  let out = '', from = 0;
  for (;;) {
    const m = bareHost ? { index: 0 } : start.exec(text);
    if (!m) break;
    bareHost = false;
    const at = start.lastIndex, scheme = m.index + (m[1]?.length ?? 0);
    if (at >= limit) break; // even the slashes may straddle the old cut
    const quote = text[scheme - 1];
    const boundary = (i) => {
      // An apostrophe in an unquoted password isn't a closing quote.
      if ((quote === '"' || quote === "'") && text[i] === quote && text[i - 1] !== '\\') return true;
      sibling.lastIndex = i;
      return !!m[1] && sibling.test(text);
    };
    let end = at, last = -1, ambiguous = false, pair = -1, separator = -1;
    // Scan each authority once. A second :// (u://v:pass@host) makes
    // the split ambiguous even when only the inner pass found a user.
    while (end < text.length && !/[\s/?#]/.test(text[end]) && !boundary(end)) {
      if (text[end] === '@') {
        ambiguous ||= last !== -1;
        last = end;
      }
      if (/[,|;&]/.test(text[end])) separator = end;
      if (last >= at && swallowed?.has(end)) pair = end;
      if (text.startsWith('://', end)) {
        // A new URL in another field is independent, e.g. &next=https://...
        if (separator > last && separator >= at) {
          end = separator;
          break;
        }
        ambiguous = true;
        end += 3;
      } else end++;
    }
    start.lastIndex = Math.max(end, m.index + 1);
    if (last < at) continue;
    if (pair > last) {
      out += text.slice(from, at) + HIDDEN;
      if (last < limit) out += '@' + HIDDEN;
      from = pair;
      continue;
    }
    if (!ambiguous) continue;
    const host = text.slice(last + 1, end);
    // Parse only the host and port. Never reserialize the supplied URL.
    if (!host.includes('\\') && !host.endsWith(':') && URL.canParse('https://' + host)) {
      out += text.slice(from, at) + HIDDEN;
      from = last; // retain the final @ and host, subject to the original cut
    } else {
      // No trustworthy host. Drop this URL, including scheme, path and query.
      while (end < text.length && !/[\s'"]/.test(text[end]) && !boundary(end)) end++;
      out += text.slice(from, scheme) + HIDDEN;
      from = start.lastIndex = end;
    }
  }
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
export function fromPostman(text, limits, { title } = {}) {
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
  const hideJson = (s) => {
    let out = '';
    let from = 0;
    JSON_KEY.lastIndex = 0;
    for (let m; (m = JSON_KEY.exec(s)); ) {
      if (m.index < from || !secret(jsonKey(m[1]))) continue;
      const at = m.index + m[0].length;
      const end = valueEnd(s, at);
      out += `${s.slice(from, at)}"${HIDDEN}"`;
      from = end;
      JSON_KEY.lastIndex = Math.max(end, JSON_KEY.lastIndex);
    }
    return out + s.slice(from);
  };
  const hideUrl = (url) => hideAmbiguous(legacyMasks(url));
  // A raw body: secret JSON keys hidden, URL credentials hidden, and a form-encoded one (not starting { [ or <) read as pairs.
  const hideBody = (s) => legacyMasks(hideJson(s), !/^\s*[{[<]/.test(s));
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
  function pairs(label, given, valueOf = (p) => hideUrl(words(scalar(p.value)))) {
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
    const type = isObject(a) ? hideAmbiguous({ text: words(a.type) }) : '';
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
    const url = hideAmbiguous(legacyMasks(words(raw)), { bareHost: !u.raw && !u.protocol && !!host && !host.includes('//') });
    blocks.push({ type: 'heading', level, content: t(words(x.name) || `${method} ${url}`) });
    markdown(r.description ?? x.description);
    if (meter.over) return;
    const ps = [['query', list(u.query)], ['path', list(u.variable)]].flatMap(([where, given]) =>
      meter.spend(given.length * CELL_WORK) ? given.filter(isObject).map((p) => ({ name: words(p.key), in: p.disabled === true ? `${where} (off)` : where, ...(scalar(p.value) !== '' ? { description: secret(str(p.key)) ? HIDDEN : hideUrl(words(scalar(p.value))) } : {}) })) : [],
    );
    blocks.push({ type: 'api-endpoint', method, path: url, ...(ps.length ? { params: ps } : {}) });
    pairs('Headers', list(r.header));
    const body = isObject(r.body) ? r.body : {};
    const mode = words(body.mode);
    if (mode === 'urlencoded' || mode === 'formdata') pairs(`Body (${mode})`, list(body[mode]), (p) => (p.type === 'file' ? `file ${words(str(Array.isArray(p.src) ? p.src[0] : p.src).split(/[/\\]/).pop())}`.trim() : hideUrl(words(scalar(p.value)))));
    else if (mode === 'raw' && str(body.raw) && meter.spend(body.raw.length)) {
      const lang = words(body.options?.raw?.language);
      // A secret JSON key is hidden whatever the body is labelled: an unlabelled or text body may hold JSON too.
      blocks.push(para(`Body (${lang || 'raw'}):`), code(hideAmbiguous(hideBody(body.raw)), langOf(lang)));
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
      const legacy = hideBody(full);
      const hidden = hideAmbiguous(legacy, { limit: EXAMPLE_CUT });
      const cut = legacy.text.length > EXAMPLE_CUT || hidden.length > EXAMPLE_CUT;
      const shown = cut ? `${hidden.slice(0, EXAMPLE_CUT)}\n...` : hidden;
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
