// SPDX-License-Identifier: Apache-2.0
// fromPostman: a Postman collection (JSON, schema v2.0 or v2.1) as an API usage doc. info's name is the title and
// its description (Markdown) the intro; the collection's auth (by type only) and variables follow. Each folder is
// a heading nested by depth (at most level 6) with its description, auth and variables; each request a heading
// with its description, an api-endpoint block (method, the URL as written with {{variables}} as text, its query
// params), a headers table, its body (raw as code, a form as a table, GraphQL as code), its auth by type, and
// each saved response as an example: its name, status and body (cut at 4 kB). Always "(hidden)": Authorization,
// Cookie, and any header, param, form field, JSON key or variable whose name holds KEY, TOKEN, SECRET, PASSWORD
// or AUTH. Scripts are counted, never shown or run. Every step is drawn from the import's work meter
// (import-work.js); where it runs out the rest is left out, said in a last paragraph and the budget notice.
// Nothing is sent, evaluated or read besides the given text.

import { readMarkdown } from './heading-attrs.js';
import { importMeta } from './import-meta.js';
import { CELL_WORK, budgetNotice, meterFor } from './import-work.js';
import { numberText, stringOf } from './number-text.js';

/** The work of one folder or request's heading and endpoint. */
export const ENTRY_WORK = 256;
/** What a secret value is shown as. */
export const HIDDEN = '(hidden)';
/** How much of a saved response's body is shown. */
export const EXAMPLE_BYTES = 4096;
const SCHEMA = /^https?:\/\/schema\.getpostman\.com\/json\/collection\/v2\.[01]\.0\//;
const SECRET = /KEY|TOKEN|SECRET|PASSWORD|AUTH|^\s*cookie\s*$/i;
const LANGS = new Set(['json', 'xml', 'html', 'javascript', 'graphql', 'yaml']);
const JSON_PAIR = /"((?:[^"\\]|\\.)*)"(\s*:\s*)("(?:[^"\\]|\\.)*"|-?\d[\d.eE+-]*)/g;
const CUT = "The rest of this collection was not read: the import's work budget ran out.";

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const str = (v) => (typeof v === 'string' ? v : '');
const list = (v) => (Array.isArray(v) ? v : []);
const t = (value) => [{ type: 'text', value }];
const para = (value) => ({ type: 'paragraph', content: t(value) });
const cell = (v) => (v ? t(v) : []);
const baseName = (v) => str(v).split(/[/\\]/).pop();
const fail = (message) => ({ doc: null, notices: [], failure: { kind: 'usage', message: `not a Postman collection: ${message}` } });

/** True when the first 4 kB of `text` are a JSON object whose top-level info.schema names a Postman collection v2.0 or v2.1 schema. */
export function postmanRoot(text) {
  const s = str(text).slice(0, 4096);
  if (!/^﻿?\s*\{/.test(s)) return false;
  let depth = 0;
  let key = '';
  let info = false;
  for (const m of s.matchAll(/"((?:[^"\\]|\\.)*)"(\s*:\s*(?:"((?:[^"\\]|\\.)*)")?)?|[{}[\]]/g)) {
    if (m[0] === '{' || m[0] === '[') {
      depth++;
      if (depth === 2) info = m[0] === '{' && key === 'info';
    } else if (m[0] === '}' || m[0] === ']') {
      if (depth === 2) info = false;
      depth--;
    } else if (m[2]) {
      if (depth === 1) key = m[1];
      if (depth === 2 && info && m[1] === 'schema' && SCHEMA.test(m[3] ?? '')) return true;
    }
  }
  return false;
}

/**
 * A Postman collection (JSON text) as { doc, notices }, by the rules above; `title` the doc's title when info
 * has no name. Other JSON gives { doc: null, notices: [], failure }. `limits` are the import's limits or its
 * meter. Never throws, reads no file and fetches nothing.
 */
export function fromPostman(text, limits, { title } = {}) {
  const meter = meterFor(limits);
  const src = str(text).replace(/^﻿/, '');
  const lines = () => src.split('\n').length;
  if (!meter.spend(src.length)) return { doc: importMeta({ ...(title ? { title } : {}), blocks: [para(CUT)] }), notices: [budgetNotice(meter, '/blocks/0', 1, lines())] };
  let root;
  try {
    root = JSON.parse(src);
  } catch {
    return fail('its text is not JSON');
  }
  if (!isObject(root) || !isObject(root.info) || !SCHEMA.test(str(root.info.schema))) return fail('it needs info.schema naming a collection v2.0 or v2.1 schema');

  const blocks = [];
  const notices = [];
  const words = (v) => (meter.spend(str(v).length) ? str(v).replace(/\s+/g, ' ').trim() : '');
  const secret = (name) => SECRET.test(name);
  const hideJson = (body) => body.replace(JSON_PAIR, (m, k, c) => (secret(k) ? `"${k}"${c}"${HIDDEN}"` : m));
  const hideUrl = (url) => url.replace(/([?&])([^=&#]*)=([^&#]*)/g, (m, sep, name) => (secret(name) ? `${sep}${name}=${HIDDEN}` : m));
  function markdown(value) {
    const md = isObject(value) ? str(value.content) : str(value);
    if (!md.trim() || meter.over) return;
    const read = readMarkdown(md, meter);
    const at = blocks.length;
    for (const x of read.notices) notices.push(typeof x.path === 'string' ? { ...x, path: x.path.replace(/^\/blocks\/(\d+)/, (_, i) => `/blocks/${Number(i) + at}`) } : x);
    for (const b of read.blocks) blocks.push(b);
  }
  // Key/value rows, each secret value hidden and a disabled one marked; charged before any row is made.
  function pairs(label, given, valueOf = (p) => (typeof p.value === 'string' ? words(p.value) : stringOf(p.value ?? ''))) {
    const rows = list(given).filter(isObject);
    if (!rows.length || !meter.spend((rows.length + 1) * 2 * CELL_WORK)) return;
    const made = rows.map((p) => {
      const name = words(p.key);
      const value = secret(name) ? HIDDEN : valueOf(p);
      return [cell(name), cell(p.disabled === true ? `${value} (off)`.trim() : value)];
    });
    blocks.push(para(`${label}:`), { type: 'table', head: [t('Name'), t('Value')], rows: made });
  }
  const auth = (a) => {
    const type = isObject(a) ? words(a.type) : '';
    if (type && type !== 'noauth') blocks.push(para(`Authentication: ${type}.`));
  };
  let scripts = 0;
  const countScripts = (x) => {
    scripts += list(x.event).filter((e) => isObject(e) && isObject(e.script)).length;
  };

  const info = root.info;
  const named = words(info.name) || title;
  markdown(info.description);
  auth(root.auth);
  pairs('Variables', root.variable);
  countScripts(root);

  // The item tree, walked with a stack (never by recursion), in written order.
  const stack = list(root.item).map((item) => ({ item, level: 1 })).reverse();
  while (stack.length && !meter.over) {
    const { item, level } = stack.pop();
    if (!isObject(item) || !meter.spend(ENTRY_WORK)) continue;
    countScripts(item);
    if (Array.isArray(item.item)) {
      blocks.push({ type: 'heading', level: Math.min(level, 6), content: t(words(item.name) || 'Folder') });
      markdown(item.description);
      auth(item.auth);
      pairs('Variables', item.variable);
      if (meter.spend(item.item.length)) for (let i = item.item.length - 1; i >= 0; i--) stack.push({ item: item.item[i], level: level + 1 });
    } else request(item, Math.min(level, 6));
  }

  function urlOf(u) {
    if (typeof u === 'string') return { raw: words(u), query: [] };
    if (!isObject(u)) return { raw: '', query: [] };
    const host = Array.isArray(u.host) ? u.host.map(str).join('.') : str(u.host);
    const path = Array.isArray(u.path) ? u.path.map(str).join('/') : str(u.path);
    const built = `${u.protocol ? `${str(u.protocol)}://` : ''}${host}${path ? `/${path}` : ''}`;
    return { raw: words(str(u.raw) || built), query: list(u.query).filter(isObject) };
  }

  function request(item, level) {
    const r = typeof item.request === 'string' ? { url: item.request } : isObject(item.request) ? item.request : {};
    const method = words(r.method).toUpperCase() || 'GET';
    const url = urlOf(r.url);
    const path = hideUrl(url.raw);
    blocks.push({ type: 'heading', level, content: t(words(item.name) || `${method} ${path}`) });
    markdown(r.description);
    if (meter.over || !meter.spend(url.query.length * CELL_WORK)) return;
    const params = url.query.map((q) => {
      const name = words(q.key);
      const value = secret(name) ? HIDDEN : words(q.value);
      return { name, in: q.disabled === true ? 'query (disabled)' : 'query', ...(value ? { description: value } : {}) };
    });
    blocks.push({ type: 'api-endpoint', method, path, ...(params.length ? { params } : {}) });
    pairs('Headers', r.header);
    body(isObject(r.body) ? r.body : {});
    auth(r.auth);
    for (const res of list(item.response)) if (isObject(res) && !meter.over) example(res);
  }

  function body(b) {
    const mode = words(b.mode);
    if (mode === 'urlencoded' || mode === 'formdata') {
      pairs(`Body (${mode})`, b[mode], (p) => (p.type === 'file' ? `file ${words(baseName(Array.isArray(p.src) ? p.src[0] : p.src))}`.trim() : words(p.value)));
    } else if (mode === 'raw' && str(b.raw) && meter.spend(b.raw.length)) {
      const lang = isObject(b.options) && isObject(b.options.raw) ? str(b.options.raw.language) : '';
      blocks.push(para(`Body (${lang || 'raw'}):`), { type: 'code', value: lang === 'json' ? hideJson(b.raw) : b.raw, ...(LANGS.has(lang) ? { lang } : {}) });
    } else if (mode === 'graphql' && isObject(b.graphql) && meter.spend(str(b.graphql.query).length + str(b.graphql.variables).length)) {
      blocks.push(para('Body (GraphQL):'), { type: 'code', value: str(b.graphql.query), lang: 'graphql' });
      if (str(b.graphql.variables).trim()) blocks.push(para('Variables:'), { type: 'code', value: hideJson(b.graphql.variables), lang: 'json' });
    } else if (mode === 'file') {
      const name = isObject(b.file) ? words(baseName(b.file.src)) : '';
      blocks.push(para(`Body: a file${name ? ` (${name})` : ''}, not read.`));
    }
  }

  function example(res) {
    const code = typeof res.code === 'number' && Number.isFinite(res.code) ? numberText(res.code) : '';
    const status = [code, words(res.status)].filter(Boolean).join(' ');
    const name = words(res.name);
    blocks.push(para(`Example response${name ? ` "${name}"` : ''}${status ? `: ${status}` : ''}.`));
    const raw = str(res.body);
    if (!raw || !meter.spend(Math.min(raw.length, EXAMPLE_BYTES))) return;
    const lang = words(res._postman_previewlanguage);
    const shown = lang === 'json' ? hideJson(raw.slice(0, EXAMPLE_BYTES)) : raw.slice(0, EXAMPLE_BYTES);
    blocks.push({ type: 'code', value: shown, ...(LANGS.has(lang) ? { lang } : {}) });
    if (raw.length > EXAMPLE_BYTES) blocks.push(para(`The body is cut at ${numberText(EXAMPLE_BYTES)} of its ${numberText(raw.length)} characters.`));
  }

  if (!meter.over && scripts) blocks.push(para(`Not shown: ${numberText(scripts)} script${scripts === 1 ? '' : 's'}, never run.`));
  if (meter.over) {
    blocks.push(para(CUT));
    notices.push(budgetNotice(meter, `/blocks/${blocks.length - 1}`, 1, lines()));
  }
  return { doc: importMeta({ ...(named ? { title: named } : {}), blocks }), notices };
}
