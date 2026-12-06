// SPDX-License-Identifier: Apache-2.0
// fromOpenRpc: an OpenRPC 1.x document (a JSON-RPC API description, JSON) as a reference doc.
//   info        its title the doc's title; its version and description (Markdown) first
//   servers     a table: name, address (as text, never contacted) and description
//   methods     a heading per tag (first named, in order) with the methods that name it first, untagged ones
//               last under Other methods; with no tag anywhere, one Methods heading. Each method a heading
//               (its name as code, its id the name) with its summary and description, a params table (name,
//               type, required, description), a result table, an errors table (code, message) and each
//               example pairing as json code ({ params, result })
//   components  each schema a heading (id schema-<name>) with its fields table, under a Schemas heading
// A $ref to a components schema is a link to its heading; any other #/... $ref is followed inside the file, at
// most MAX_REFS in a chain (a cycle or a longer chain shown by the name it stopped at). A $ref that leaves the
// file stays as text with a notice: nothing is read or fetched. All the work is drawn from the import's work
// meter (import-work.js); where it runs out the rest is left out, said in a last paragraph and the budget notice.

import { readMarkdown } from './heading-attrs.js';
import { importMeta } from './import-meta.js';
import { CELL_WORK, budgetNotice, meterFor } from './import-work.js';
import { numberText } from './number-text.js';
import { safeUrl } from './util.js';

/** The work of one method, tag, schema or server over its words. */
export const METHOD_WORK = 1024;
/** The most $refs followed in one chain. */
export const MAX_REFS = 8;
/** The deepest example shown as JSON; a deeper one is named, not shown. */
export const EXAMPLE_LAYERS = 64;
/** The notice for a $ref that leaves the file. */
export const REF_EXTERNAL = 'openrpc_ref_external';
const REF_WORK = 32;
const CUT = "The rest of this description was not read: the import's work budget ran out.";

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const str = (v) => (typeof v === 'string' ? v : '');
const list = (v) => (Array.isArray(v) ? v : []);
const t = (value) => [{ type: 'text', value }];
const para = (value) => ({ type: 'paragraph', content: t(value) });
const unescape = (key) => key.replace(/~1/g, '/').replace(/~0/g, '~');
const nameOf = (ref) => unescape(ref.slice(ref.lastIndexOf('/') + 1));
const fail = (message) => ({ doc: null, notices: [], failure: { kind: 'usage', message: `not an OpenRPC document: ${message}` } });

/** True when the first 4 kB of `text` are a JSON object with a top-level openrpc key whose value starts with 1. */
export function openRpcRoot(text) {
  const s = str(text).slice(0, 4096);
  if (!/^﻿?\s*\{/.test(s)) return false;
  let depth = 0;
  for (const m of s.matchAll(/"((?:[^"\\]|\\.)*)"(\s*:\s*"1\.)?|[{}[\]]/g)) {
    if (m[0] === '{' || m[0] === '[') depth++;
    else if (m[0] === '}' || m[0] === ']') depth--;
    else if (depth === 1 && m[1] === 'openrpc' && m[2]) return true;
  }
  return false;
}

/**
 * An OpenRPC document (JSON text) as { doc, notices }, by the rules above; `title` the doc's title when info
 * has none. Text that is not JSON, or an object with no openrpc key of 1.x, gives { doc: null, notices: [],
 * failure }. `limits` are readMarkdown's, or the import's meter. Never throws, reads no file, fetches nothing.
 */
export function fromOpenRpc(text, limits, { title } = {}) {
  const meter = meterFor(limits);
  const src = str(text).replace(/^﻿/, '');
  const lines = () => src.split('\n').length;
  if (!meter.spend(src.length)) return { doc: importMeta({ ...(title ? { title } : {}), blocks: [para(CUT)] }), notices: [budgetNotice(meter, '/blocks/0', 1, lines())] };
  let api;
  try {
    api = JSON.parse(src);
  } catch {
    return fail('its text is not JSON');
  }
  if (!isObject(api) || !/^1\./.test(str(api.openrpc))) return fail('it needs an openrpc key of 1.x');

  const blocks = [];
  const notices = [];
  const ids = new Set();
  const external = new Set();
  const cut = () => meter.over;
  const words = (v) => (meter.spend(str(v).length) ? str(v).replace(/\s+/g, ' ').trim() : '');
  const cell = (v) => {
    const w = words(v);
    return w ? t(w) : [];
  };
  const idFor = (base) => {
    const id = ids.has(base) ? `${base}.${ids.size}` : base;
    ids.add(id);
    return id;
  };
  const outside = (ref) => {
    if (!external.has(ref)) notices.push({ code: REF_EXTERNAL, path: `/blocks/${blocks.length}`, ref, fix: 'only a $ref inside the file (#/...) is followed; nothing is read or fetched' });
    external.add(ref);
  };

  // Each components schema by the $ref that names it, with its heading's id.
  const schemas = new Map();
  for (const [name, schema] of Object.entries(isObject(api.components?.schemas) ? api.components.schemas : {})) {
    if (!meter.spend(REF_WORK + name.length)) break;
    schemas.set(`#/components/schemas/${name.replace(/~/g, '~0').replace(/\//g, '~1')}`, { name, schema, id: idFor(`schema-${name.replace(/[^\w-]+/g, '-')}`) });
  }

  // A value with its $refs followed: { value, name } (name: the last ref's), or { name } where it stopped.
  function deref(v) {
    const seen = new Set();
    let name = '';
    while (isObject(v) && typeof v.$ref === 'string') {
      const ref = v.$ref;
      if (!meter.spend(REF_WORK + ref.length)) return { name: nameOf(ref) };
      if (!ref.startsWith('#/')) return outside(ref), { name: ref };
      if (seen.has(ref)) return { name: `${nameOf(ref)} (cycle)` };
      if (seen.size === MAX_REFS) return { name: `${nameOf(ref)} (too deep)` };
      seen.add(ref);
      let at = api;
      for (const key of ref.slice(2).split('/')) at = at !== null && typeof at === 'object' && Object.hasOwn(at, unescape(key)) ? at[unescape(key)] : undefined;
      if (at === undefined) return { name: `${nameOf(ref)} (not found)` };
      [v, name] = [at, nameOf(ref)];
    }
    return { value: v, name };
  }

  // A schema's type as inline nodes: a components schema a link to its heading, another $ref its name, a
  // type (and format), an array one level down.
  function typeCell(s, inner = false) {
    if (!isObject(s)) return [];
    if (typeof s.$ref === 'string') {
      const def = schemas.get(s.$ref);
      const href = def && safeUrl(`#${def.id}`);
      if (href) return [{ type: 'link', href, children: t(words(def.name) || def.id) }];
      if (!s.$ref.startsWith('#')) return outside(s.$ref), cell(s.$ref);
      return cell(nameOf(s.$ref));
    }
    const type = Array.isArray(s.type) ? s.type.slice(0, 8).filter((x) => typeof x === 'string').join(' or ') : str(s.type) || (isObject(s.properties) ? 'object' : '');
    if (type === 'array' && !inner) {
      const of = typeCell(s.items, true);
      return of.length ? [...t('array of '), ...of] : t('array');
    }
    return cell(str(s.format) ? `${type} (${s.format})` : type);
  }

  function markdown(text) {
    if (!str(text).trim() || cut()) return;
    const read = readMarkdown(str(text), meter);
    const at = blocks.length;
    for (const x of read.notices) notices.push(typeof x.path === 'string' ? { ...x, path: x.path.replace(/^\/blocks\/(\d+)/, (_, i) => `/blocks/${Number(i) + at}`) } : x);
    for (const b of read.blocks) blocks.push(b);
  }

  function table(head, rows) {
    if (rows.length && meter.spend((rows.length + 1) * head.length * CELL_WORK)) blocks.push({ type: 'table', head: head.map((h) => t(h)), rows });
  }

  // A value as pretty JSON: each value charged before it is written; null when past EXAMPLE_LAYERS layers.
  function print(value) {
    const stack = [[value, 0]];
    while (stack.length) {
      const [v, depth] = stack.pop();
      if (depth > EXAMPLE_LAYERS) return null;
      if (v === null || typeof v !== 'object') continue;
      const kids = Object.values(v);
      if (!meter.spend(kids.length + 1)) return '';
      for (const k of kids) stack.push([k, depth + 1]);
    }
    const out = JSON.stringify(value, null, 2) ?? 'null';
    return meter.spend(out.length) ? out : '';
  }

  // A content descriptor (param or result) as a row: name, type, [required,] description.
  function descriptor(given, required) {
    const { value: d, name } = deref(given);
    if (!isObject(d)) return [cell(name), [], ...(required ? [[]] : []), []];
    return [cell(d.name), typeCell(d.schema), ...(required ? [cell(d.required === true ? 'yes' : 'no')] : []), cell(d.summary || d.description)];
  }

  function method(m, level) {
    const name = words(m.name) || 'method';
    blocks.push({ type: 'heading', level, id: idFor(name), content: [{ type: 'code', value: name }] });
    if (str(m.summary)) blocks.push(para(words(m.summary)));
    markdown(m.description);
    if (m.deprecated === true) blocks.push(para('Deprecated.'));
    const params = [];
    for (const p of list(m.params)) {
      if (!meter.spend(4 * CELL_WORK)) break;
      params.push(descriptor(p, true));
    }
    table(['Param', 'Type', 'Required', 'Description'], params);
    if (m.result !== undefined) table(['Result', 'Type', 'Description'], [descriptor(m.result, false)]);
    const errors = [];
    for (const e of list(m.errors)) {
      if (!meter.spend(2 * CELL_WORK)) break;
      const { value, name: ref } = deref(e);
      errors.push(isObject(value) ? [cell(typeof value.code === 'number' ? numberText(value.code) : str(value.code)), cell(value.message)] : [cell(ref), []]);
    }
    table(['Code', 'Message'], errors);
    for (const [i, given] of list(m.examples).entries()) {
      if (cut() || !meter.spend(REF_WORK)) return;
      const { value: x } = deref(given);
      if (!isObject(x)) continue;
      const pairing = { params: {} };
      for (const p of list(x.params)) {
        if (!meter.spend(REF_WORK)) return;
        const { value: e } = deref(p);
        if (isObject(e) && Object.hasOwn(e, 'value')) pairing.params[str(e.name) || numberText(Object.keys(pairing.params).length)] = e.value;
      }
      const { value: r } = deref(x.result);
      if (isObject(r) && Object.hasOwn(r, 'value')) pairing.result = r.value;
      const json = print(pairing);
      if (json === '') return;
      blocks.push(para(`Example ${words(x.name) || i + 1}:`), json === null ? para('Not shown: this example is more than 64 layers deep.') : { type: 'code', value: json, lang: 'json' });
    }
  }

  const info = isObject(api.info) ? api.info : {};
  if (str(info.version)) blocks.push(para(`Version ${words(info.version)}`));
  markdown(info.description);
  const servers = [];
  for (const s of list(api.servers)) {
    if (!meter.spend(METHOD_WORK)) break;
    if (isObject(s) && str(s.url)) servers.push([cell(s.name), cell(s.url), cell(s.summary || s.description)]);
  }
  table(['Name', 'Address', 'Description'], servers);

  // Each method under its first tag, tags in the order methods first name them.
  const tags = new Map();
  const untagged = [];
  for (const m of list(api.methods)) {
    if (!meter.spend(REF_WORK)) break;
    const { value } = deref(m);
    if (!isObject(value)) continue;
    const { value: tag } = list(value.tags).length ? deref(value.tags[0]) : {};
    const name = isObject(tag) ? str(tag.name) : '';
    if (!name) untagged.push(value);
    else {
      if (!tags.has(name)) tags.set(name, { tag, methods: [] });
      tags.get(name).methods.push(value);
    }
  }
  const groups = [...tags.values()];
  if (untagged.length) groups.push({ tag: { name: groups.length ? 'Other methods' : 'Methods' }, methods: untagged });
  emit: for (const { tag, methods } of groups) {
    if (cut() || !meter.spend(METHOD_WORK)) break;
    blocks.push({ type: 'heading', level: 1, content: t(words(tag.name)) });
    markdown(tag.description);
    for (const m of methods) {
      if (cut() || !meter.spend(METHOD_WORK)) break emit;
      method(m, 2);
    }
  }

  if (schemas.size && !cut()) blocks.push({ type: 'heading', level: 1, content: t('Schemas') });
  for (const { name, schema, id } of schemas.values()) {
    if (cut() || !meter.spend(METHOD_WORK)) break;
    blocks.push({ type: 'heading', level: 2, id, content: t(words(name)) });
    const s = isObject(schema) ? schema : {};
    markdown(s.description);
    const required = new Set(list(s.required).length && meter.spend(s.required.length) ? s.required : []);
    const rows = [];
    for (const [prop, p] of Object.entries(isObject(s.properties) ? s.properties : {})) {
      if (!meter.spend(4 * CELL_WORK)) break;
      rows.push([cell(prop), typeCell(p), cell(required.has(prop) ? 'yes' : 'no'), cell(isObject(p) && typeof p.$ref !== 'string' ? p.description : '')]);
    }
    if (rows.length) table(['Field', 'Type', 'Required', 'Description'], rows);
    else if (typeCell(s).length) blocks.push({ type: 'paragraph', content: [...t('Type: '), ...typeCell(s)] });
  }

  if (cut()) {
    blocks.push(para(CUT));
    if (!notices.some((x) => x.code === meter.limits.notice && x.rule === 'budget')) notices.push(budgetNotice(meter, `/blocks/${blocks.length - 1}`, 1, lines()));
  }
  return { doc: importMeta({ ...(words(info.title) ? { title: words(info.title) } : title ? { title } : {}), blocks }), notices };
}
