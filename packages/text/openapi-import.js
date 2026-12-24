// SPDX-License-Identifier: Apache-2.0
// fromOpenApi: an OpenAPI 3 description (JSON) as a reference doc.
//   info       its title the doc's title; its version and description (Markdown) first; servers as text, never links,
//              a password or secret query value in a server's address shown as (hidden) (url-secret.js)
//   tags       a heading each, in the tags list's order, then the tags only an operation names; untagged operations
//              last, under Other operations (with no tag anywhere, the operations are the headings)
//   operation  a heading under its first tag (its summary, else METHOD /path; its id the operationId) with its
//              description, an api-endpoint block (its method, the path as written, and its params: the path
//              item's, each overridden by the operation's of the same name and in, with name, in, required, type
//              and description as plain text), the request body's media type and its schema's properties as a
//              table, a Responses table, and each example as a json code block
// A $ref is followed only inside the file (#/...), at most MAX_REFS in a chain; a cycle or a longer chain is
// shown by the name it stopped at. Any other $ref stays as text with a notice: nothing is read or fetched.
// All the work, $refs and examples included, is drawn from the import's work meter (import-work.js); where it
// runs out the rest is left out, said in a last paragraph and the budget notice.

import { readMarkdown } from './heading-attrs.js';
import { importMeta } from './import-meta.js';
import { CELL_WORK, budgetNotice, meterFor } from './import-work.js';
import { hideAddress } from './masked-doc.js';
import { maskedImport } from './url-secret.js';

/** The work of one operation, tag, media type or server over its words; finding an operation costs REF_WORK. */
export const OP_WORK = 256;
/** The most $refs followed in one chain. */
export const MAX_REFS = 8;
/** The deepest example shown as JSON; a deeper one is named, not shown. */
export const EXAMPLE_LAYERS = 64;
/** The notice for a $ref that leaves the file. */
export const REF_EXTERNAL = 'openapi_ref_external';
const REF_WORK = 32;
const METHODS = ['get', 'put', 'post', 'delete', 'options', 'head', 'patch', 'trace'];
const CUT = "The rest of this description was not read: the import's work budget ran out.";

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const str = (v) => (typeof v === 'string' ? v : '');
const t = (value) => [{ type: 'text', value }];
const para = (value) => ({ type: 'paragraph', content: t(value) });
const nameOf = (ref) => ref.slice(ref.lastIndexOf('/') + 1).replace(/~1/g, '/').replace(/~0/g, '~');
const fail = (message) => ({ doc: null, notices: [], failure: { kind: 'usage', message: `not an OpenAPI 3 description: ${message}` } });

/** True when the first 4 kB of `text` are a JSON object with a top-level openapi key whose value starts with 3. */
export function openApiRoot(text) {
  const s = str(text).slice(0, 4096);
  if (!/^\uFEFF?\s*\{/.test(s)) return false;
  let depth = 0;
  for (const m of s.matchAll(/"((?:[^"\\]|\\.)*)"(\s*:\s*"3)?|[{}[\]]/g)) {
    if (m[0] === '{' || m[0] === '[') depth++;
    else if (m[0] === '}' || m[0] === ']') depth--;
    else if (depth === 1 && m[1] === 'openapi' && m[2]) return true;
  }
  return false;
}

/**
 * An OpenAPI 3 description (JSON text) as { doc, notices }, by the rules above; `title` the doc's title when
 * info has none (the file name). Text that is not JSON, or an object with no openapi key of 3.x, gives
 * { doc: null, notices: [], failure: { kind: 'usage', message } }. `limits` are readMarkdown's, or the
 * import's meter. Never throws, reads no file and fetches nothing.
 */
export function fromOpenApi(text, limits, options = {}) {
  return maskedImport(read, text, limits, options);
}

function read(text, limits, { title } = {}) {
  const meter = meterFor(limits);
  const src = str(text).replace(/^\uFEFF/, '');
  const lines = () => src.split('\n').length;
  if (!meter.spend(src.length)) return { doc: importMeta({ ...(title ? { title } : {}), blocks: [para(CUT)] }), notices: [budgetNotice(meter, '/blocks/0', 1, lines())] };
  let api;
  try {
    api = JSON.parse(src);
  } catch {
    return fail('its text is not JSON');
  }
  if (!isObject(api) || !/^3\./.test(str(api.openapi))) return fail('it needs an openapi key of 3.x');

  const blocks = [];
  const notices = [];
  const ids = new Set();
  const external = new Set();
  const cut = () => meter.over;
  // A string's words, whitespace collapsed, charged by its length: a $ref'd string costs each time it is shown.
  const words = (v) => (meter.spend(str(v).length) ? str(v).replace(/\s+/g, ' ').trim() : '');
  const cell = (v) => {
    const w = words(v);
    return w ? t(w) : [];
  };

  // A value with its $refs followed: { value, name } (name: the last ref's), or { name } where it stopped.
  function deref(v) {
    const seen = new Set();
    let name = '';
    while (isObject(v) && typeof v.$ref === 'string') {
      const ref = v.$ref;
      if (!meter.spend(REF_WORK + ref.length)) return { name: nameOf(ref) };
      if (!ref.startsWith('#/')) {
        if (!external.has(ref)) notices.push({ code: REF_EXTERNAL, path: `/blocks/${blocks.length}`, ref, fix: 'only a $ref inside the file (#/...) is followed; nothing is read or fetched' });
        external.add(ref);
        return { name: ref };
      }
      if (seen.has(ref)) return { name: `${nameOf(ref)} (cycle)` };
      if (seen.size === MAX_REFS) return { name: `${nameOf(ref)} (too deep)` };
      seen.add(ref);
      let at = api;
      for (const key of ref.slice(2).split('/')) {
        const k = key.replace(/~1/g, '/').replace(/~0/g, '~');
        at = at !== null && typeof at === 'object' && Object.hasOwn(at, k) ? at[k] : undefined;
      }
      if (at === undefined) return { name: `${nameOf(ref)} (not found)` };
      [v, name] = [at, nameOf(ref)];
    }
    return { value: v, name };
  }

  // A schema's type in words: its $ref's name, its type (and format), an array one level down.
  function typeOf(schema, inner = false) {
    if (isObject(schema) && typeof schema.$ref === 'string') return schema.$ref.startsWith('#/') ? nameOf(schema.$ref) : deref(schema).name;
    const s = isObject(schema) ? schema : {};
    const type = Array.isArray(s.type) ? s.type.slice(0, 8).filter((x) => typeof x === 'string').join(' or ') : str(s.type) || (isObject(s.properties) ? 'object' : '');
    if (type === 'array' && !inner) return `array of ${typeOf(s.items, true) || 'any'}`;
    return str(s.format) ? `${type} (${s.format})` : type;
  }

  // Markdown read on the meter, its notices moved to where its blocks land.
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

  // An example as pretty JSON: each value charged before it is written; null when past EXAMPLE_LAYERS layers.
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

  function examples(media, label) {
    const list = Object.hasOwn(media, 'example') ? [['', media.example]] : [];
    for (const [name, e] of Object.entries(isObject(media.examples) ? media.examples : {})) {
      if (!meter.spend(REF_WORK)) break;
      const { value } = deref(e);
      if (isObject(value) && Object.hasOwn(value, 'value')) list.push([name, value.value]);
      else if (isObject(value) && str(value.externalValue)) blocks.push(para(`${label} example ${name}: ${words(value.externalValue)} (not read)`));
    }
    for (const [name, value] of list) {
      const json = print(value);
      if (json === '') return;
      blocks.push(para(`${label} example${name ? ` ${name}` : ''}:`), json === null ? para('Not shown: this example is more than 64 layers deep.') : { type: 'code', value: json, lang: 'json' });
    }
  }

  // Each media type of a request body or response: `each(type, media)`, charged per type.
  function mediaOf(content, each) {
    for (const [type, media] of Object.entries(isObject(content) ? content : {})) {
      if (!meter.spend(OP_WORK)) return;
      if (isObject(media)) each(type, media);
    }
  }

  function requestBody(given) {
    const { value: body, name } = deref(given);
    if (!isObject(body)) return void (name && blocks.push(para(`Request body: ${name}`)));
    markdown(body.description);
    mediaOf(body.content, (type, media) => {
      blocks.push({ type: 'paragraph', content: [...t(`Request body${body.required === true ? ' (required)' : ''}: `), { type: 'code', value: type }] });
      const { value: schema } = deref(media.schema);
      const props = isObject(schema) && isObject(schema.properties) ? Object.entries(schema.properties) : [];
      const required = new Set(Array.isArray(schema?.required) && meter.spend(schema.required.length) ? schema.required : []);
      const rows = [];
      for (const [prop, s] of props) {
        if (!meter.spend(CELL_WORK)) break;
        const { value } = isObject(s) && typeof s.$ref === 'string' ? { value: {} } : deref(s);
        rows.push([cell(prop), cell(typeOf(s)), cell(required.has(prop) ? 'yes' : 'no'), cell(isObject(value) ? value.description : '')]);
      }
      if (rows.length) table(['Name', 'Type', 'Required', 'Description'], rows);
      else if (typeOf(media.schema)) blocks.push(para(`Schema: ${typeOf(media.schema)}`));
      examples(media, 'Request');
    });
  }

  function operation({ method, path, op, shared }, level) {
    const line = `${method.toUpperCase()} ${path}`;
    const heading = { type: 'heading', level, content: t(words(op.summary) || line) };
    const id = words(op.operationId);
    if (id && !ids.has(id)) heading.id = id;
    ids.add(id);
    blocks.push(heading);
    markdown(op.description);
    // Params by name and in: an operation's replaces the path item's of the same name and in, in its place.
    const params = new Map();
    for (const list of [shared, Array.isArray(op.parameters) ? op.parameters : []]) {
      for (const given of list) {
        if (!meter.spend(5 * CELL_WORK)) break;
        const { value: p, name } = deref(given);
        if (!isObject(p)) {
          if (name) params.set(`ref ${params.size}`, { name: words(name) });
          continue;
        }
        const param = { name: words(p.name), in: words(p.in), required: p.required === true, type: words(typeOf(p.schema)), description: words(p.description) };
        for (const key of ['in', 'type', 'description']) if (param[key] === '') delete param[key];
        params.set(JSON.stringify([param.name, param.in ?? '']), param);
      }
    }
    blocks.push({ type: 'api-endpoint', method: method.toUpperCase(), path, ...(params.size ? { params: [...params.values()] } : {}) });
    if (op.requestBody !== undefined) requestBody(op.requestBody);
    const responses = [];
    const after = [];
    for (const [status, given] of Object.entries(isObject(op.responses) ? op.responses : {})) {
      if (!meter.spend(3 * CELL_WORK)) break;
      const { value: r, name } = deref(given);
      const types = [];
      if (isObject(r)) mediaOf(r.content, (type, media) => {
        types.push(type);
        after.push([status, media]);
      });
      responses.push([cell(status), cell(isObject(r) ? r.description : name), cell(types.join(', '))]);
    }
    table(['Status', 'Description', 'Media type'], responses);
    for (const [status, media] of after) examples(media, `Response ${status}`);
  }

  // The operations, path by path in the methods' order, while the budget lasts.
  const ops = [];
  const paths = isObject(api.paths) ? api.paths : {};
  walk: for (const path of Object.keys(paths)) {
    if (!meter.spend(REF_WORK)) break;
    const { value: item } = deref(paths[path]);
    if (!isObject(item)) continue;
    for (const method of METHODS) {
      if (!isObject(item[method])) continue;
      if (!meter.spend(REF_WORK)) break walk;
      ops.push({ method, path, op: item[method], shared: Array.isArray(item.parameters) ? item.parameters : [] });
    }
  }
  // Each operation under its first tag: the tags list's order, then the tags only operations name.
  const tags = new Map();
  for (const tag of Array.isArray(api.tags) ? api.tags : []) {
    if (!meter.spend(OP_WORK)) break;
    if (isObject(tag) && str(tag.name) && !tags.has(tag.name)) tags.set(tag.name, { tag, ops: [] });
  }
  const untagged = [];
  for (const o of ops) {
    const name = Array.isArray(o.op.tags) ? str(o.op.tags[0]) : '';
    if (!name) untagged.push(o);
    else {
      if (!tags.has(name)) tags.set(name, { tag: { name }, ops: [] });
      tags.get(name).ops.push(o);
    }
  }

  const info = isObject(api.info) ? api.info : {};
  if (str(info.version)) blocks.push(para(`Version ${words(info.version)}`));
  markdown(info.description);
  const servers = [];
  for (const s of Array.isArray(api.servers) ? api.servers : []) {
    if (!meter.spend(OP_WORK)) break;
    if (isObject(s) && str(s.url)) servers.push({ content: t([hideAddress(words(s.url)), words(s.description)].filter(Boolean).join(' — ')) });
  }
  if (servers.length) blocks.push(para('Servers:'), { type: 'list', ordered: false, items: servers });
  const groups = [...tags.values()];
  if (untagged.length && groups.length) groups.push({ tag: { name: 'Other operations' }, ops: untagged });
  emit: for (const { tag, ops: list } of groups.length ? groups : [{ ops: untagged }]) {
    if (cut()) break;
    if (tag) {
      blocks.push({ type: 'heading', level: 1, content: t(words(tag.name) || 'Tag') });
      markdown(tag.description);
    }
    for (const o of list) {
      if (cut() || !meter.spend(OP_WORK)) break emit;
      operation(o, tag ? 2 : 1);
    }
  }

  if (cut()) {
    blocks.push(para(CUT));
    if (!notices.some((x) => x.code === meter.limits.notice && x.rule === 'budget')) notices.push(budgetNotice(meter, `/blocks/${blocks.length - 1}`, 1, lines()));
  }
  return { doc: importMeta({ ...(words(info.title) ? { title: words(info.title) } : title ? { title } : {}), blocks }), notices };
}
