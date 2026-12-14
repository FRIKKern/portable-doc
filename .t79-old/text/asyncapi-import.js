// SPDX-License-Identifier: Apache-2.0
// fromAsyncApi: an AsyncAPI 2.x or 3.x description (JSON) as a reference doc.
//   info       its title the doc's title; its version and description (Markdown) first
//   servers    a table: name, address (2.x url; 3.x host and pathname), protocol and description, as text
//   channels   a heading each (3.x its address, else its name) with its description and a parameters table
//   operation  a heading under its channel (2.x publish/subscribe; 3.x send/receive, found by its channel's
//              $ref; one whose channel is not in the file goes under Other operations), its description, and
//              each message: its name and content type, description, payload as a fields table (path, type,
//              required, description; nested objects as dotted paths, at most NAME_PARTS levels and MAX_ROWS
//              rows) and each example as json code
// A $ref is followed only inside the file (#/...), at most MAX_REFS in a chain; a cycle or a longer chain is
// shown by the name it stopped at. Any other $ref stays as text with a notice: nothing is read or fetched.
// All the work is drawn from the import's work meter (import-work.js); where it runs out the rest is left
// out, said in a last paragraph and the budget notice.

import { readMarkdown } from './heading-attrs.js';
import { importMeta } from './import-meta.js';
import { CELL_WORK, budgetNotice, meterFor } from './import-work.js';

/** The work of one channel, operation, message or server over its words. */
export const OP_WORK = 256;
/** The most $refs followed in one chain. */
export const MAX_REFS = 8;
/** The most parts in a dotted path: how far nested objects' properties are shown. */
export const NAME_PARTS = 6;
/** The most rows in one fields table. */
export const MAX_ROWS = 500;
/** The deepest example shown as JSON; a deeper one is named, not shown. */
export const EXAMPLE_LAYERS = 64;
/** The notice for a $ref that leaves the file. */
export const REF_EXTERNAL = 'asyncapi_ref_external';
const REF_WORK = 32;
const FIELDS = ['Path', 'Type', 'Required', 'Description'];
const CUT = "The rest of this description was not read: the import's work budget ran out.";

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const str = (v) => (typeof v === 'string' ? v : '');
const t = (value) => [{ type: 'text', value }];
const para = (value) => ({ type: 'paragraph', content: t(value) });
const nameOf = (ref) => ref.slice(ref.lastIndexOf('/') + 1).replace(/~1/g, '/').replace(/~0/g, '~');
const fail = (message) => ({ doc: null, notices: [], failure: { kind: 'usage', message: `not an AsyncAPI description: ${message}` } });

/** True when the first 4 kB of `text` are a JSON object with a top-level asyncapi key whose value starts with 2. or 3. */
export function asyncApiRoot(text) {
  const s = str(text).slice(0, 4096);
  if (!/^\uFEFF?\s*\{/.test(s)) return false;
  let depth = 0;
  for (const m of s.matchAll(/"((?:[^"\\]|\\.)*)"(\s*:\s*"[23]\.)?|[{}[\]]/g)) {
    if (m[0] === '{' || m[0] === '[') depth++;
    else if (m[0] === '}' || m[0] === ']') depth--;
    else if (depth === 1 && m[1] === 'asyncapi' && m[2]) return true;
  }
  return false;
}

/**
 * An AsyncAPI 2.x or 3.x description (JSON text) as { doc, notices }, by the rules above; `title` the doc's
 * title when info has none. Text that is not JSON, or an object with no asyncapi key of 2.x or 3.x, gives
 * { doc: null, notices: [], failure }. `limits` are readMarkdown's, or the import's meter. Never throws,
 * reads no file and fetches nothing.
 */
export function fromAsyncApi(text, limits, { title } = {}) {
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
  if (!isObject(api) || !/^[23]\./.test(str(api.asyncapi))) return fail('it needs an asyncapi key of 2.x or 3.x');
  const v3 = str(api.asyncapi).startsWith('3');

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
  const map = (v) => Object.entries(isObject(v) ? v : {});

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

  // A payload's properties as rows, nested objects' as dotted paths, at most NAME_PARTS levels and MAX_ROWS rows.
  function fields(schema) {
    const rows = [];
    const walk = (s, prefix, depth) => {
      const required = new Set(Array.isArray(s.required) && meter.spend(s.required.length) ? s.required : []);
      for (const [name, given] of map(s.properties)) {
        if (rows.length === MAX_ROWS || !meter.spend(FIELDS.length * CELL_WORK)) return;
        const { value: p } = deref(given);
        rows.push([cell(prefix + name), cell(typeOf(given)), cell(required.has(name) ? 'yes' : 'no'), cell(isObject(p) ? p.description : '')]);
        if (depth < NAME_PARTS && isObject(p) && isObject(p.properties)) walk(p, `${prefix}${name}.`, depth + 1);
      }
    };
    walk(schema, '', 1);
    table(FIELDS, rows);
  }

  // A message by itself, else by its $ref's name, else by `key` (its id in a 3.x channel's messages).
  function message(given, key = '') {
    if (!meter.spend(OP_WORK)) return;
    const { value: m, name } = deref(given);
    if (!isObject(m)) return void (name && blocks.push(para(`Message: ${words(name)}`)));
    const type = words(m.contentType) || words(api.defaultContentType);
    const label = words(m.name) || words(m.title) || words(name) || words(key);
    blocks.push(para(`Message${label ? `: ${label}` : ''}${type ? ` (${type})` : ''}`));
    markdown(m.description);
    // 3.x may wrap the schema as { schemaFormat, schema }.
    const { value: p, name: ref } = deref(m.payload);
    const schema = v3 && isObject(p) && str(p.schemaFormat) && isObject(p.schema) ? deref(p.schema).value : p;
    if (isObject(schema) && isObject(schema.properties)) fields(schema);
    else if (m.payload !== undefined) {
      const kind = isObject(schema) ? typeOf(schema) : ref;
      if (kind) blocks.push(para(`Payload: ${words(kind)}`));
    }
    for (const [i, ex] of (Array.isArray(m.examples) ? m.examples : []).entries()) {
      if (!meter.spend(REF_WORK)) return;
      const shaped = isObject(ex) && (Object.hasOwn(ex, 'payload') || Object.hasOwn(ex, 'headers'));
      if (shaped && !Object.hasOwn(ex, 'payload')) continue;
      const json = print(shaped ? ex.payload : ex);
      if (json === '') return;
      const exName = shaped ? words(ex.name) || words(ex.summary) : '';
      blocks.push(para(`Example ${exName || i + 1}:`), json === null ? para('Not shown: this example is more than 64 layers deep.') : { type: 'code', value: json, lang: 'json' });
    }
  }

  function operation({ verb, id, op, channel }) {
    const heading = { type: 'heading', level: 2, content: t([verb, words(op.title) || words(op.summary) || words(id) || words(op.operationId)].filter(Boolean).join(': ')) };
    const anchor = words(op.operationId) || words(id);
    if (anchor && !ids.has(anchor)) heading.id = anchor;
    ids.add(anchor);
    blocks.push(heading);
    markdown(op.description);
    // 2.x: one message or a oneOf list; 3.x: the operation's messages, else every message of its channel.
    const { value: m2 } = v3 ? {} : deref(op.message);
    const list = v3 ? (Array.isArray(op.messages) && op.messages.length ? op.messages.map((m) => ['', m]) : map(channel?.messages)) : (isObject(m2) && Array.isArray(m2.oneOf) ? m2.oneOf : op.message === undefined ? [] : [op.message]).map((m) => ['', m]);
    for (const [key, m] of list) {
      if (cut()) return;
      message(m, key);
    }
  }

  const info = isObject(api.info) ? api.info : {};
  if (str(info.version)) blocks.push(para(`Version ${words(info.version)}`));
  markdown(info.description);
  const servers = [];
  for (const [name, given] of map(api.servers)) {
    if (!meter.spend(OP_WORK)) break;
    const { value: s } = deref(given);
    if (!isObject(s)) continue;
    const address = v3 ? `${str(s.host)}${str(s.pathname)}` : s.url;
    servers.push([cell(name), cell(address), cell([str(s.protocol), str(s.protocolVersion)].filter(Boolean).join(' ')), cell(s.description)]);
  }
  table(['Name', 'Address', 'Protocol', 'Description'], servers);

  // 3.x operations by the channel their $ref names; those naming no channel of the file go last.
  const byChannel = new Map();
  for (const [id, given] of v3 ? map(api.operations) : []) {
    if (!meter.spend(REF_WORK)) break;
    const { value: op } = deref(given);
    if (!isObject(op)) continue;
    const ref = isObject(op.channel) ? str(op.channel.$ref) : '';
    const rest = ref.startsWith('#/channels/') ? ref.slice(11) : '';
    const key = rest.includes('/') ? '' : rest.replace(/~1/g, '/').replace(/~0/g, '~');
    const verb = op.action === 'send' ? 'Send' : op.action === 'receive' ? 'Receive' : 'Operation';
    if (!byChannel.has(key)) byChannel.set(key, []);
    byChannel.get(key).push({ verb, id, op });
  }
  const known = isObject(api.channels) ? api.channels : {};
  const others = [...byChannel].filter(([k]) => k === '' || !Object.hasOwn(known, k)).flatMap(([, list]) => list);
  const channels = map(known);
  if (others.length) channels.push(['', null]);
  emit: for (const [key, given] of channels) {
    if (cut() || !meter.spend(OP_WORK)) break;
    const { value: channel, name } = given === null ? { value: null } : deref(given);
    const ch = isObject(channel) ? channel : {};
    blocks.push({ type: 'heading', level: 1, content: t(given === null ? 'Other operations' : (v3 && words(ch.address)) || words(key) || words(name) || 'Channel') });
    markdown(ch.description);
    const params = [];
    for (const [pname, pgiven] of map(ch.parameters)) {
      if (!meter.spend(4 * CELL_WORK)) break;
      const { value: p } = deref(pgiven);
      const q = isObject(p) ? p : {};
      const list = Array.isArray(q.enum) ? q.enum : isObject(q.schema) && Array.isArray(q.schema.enum) ? q.schema.enum : [];
      const allowed = list.length && meter.spend(list.length) ? list.filter((x) => typeof x !== 'object').join(', ') : '';
      // A 3.x parameter is always a string; a 2.x one has a schema.
      params.push([cell(pname), cell(v3 ? 'string' : typeOf(q.schema)), cell(allowed), cell(q.description)]);
    }
    table(['Parameter', 'Type', 'Allowed', 'Description'], params);
    const ops = given === null ? others : v3 ? (byChannel.get(key) ?? []) : ['publish', 'subscribe'].filter((verb) => isObject(ch[verb])).map((verb) => ({ verb: verb[0].toUpperCase() + verb.slice(1), op: ch[verb] }));
    for (const o of ops) {
      if (cut() || !meter.spend(OP_WORK)) break emit;
      operation({ ...o, channel: ch });
    }
  }

  if (cut()) {
    blocks.push(para(CUT));
    if (!notices.some((x) => x.code === meter.limits.notice && x.rule === 'budget')) notices.push(budgetNotice(meter, `/blocks/${blocks.length - 1}`, 1, lines()));
  }
  return { doc: importMeta({ ...(words(info.title) ? { title: words(info.title) } : title ? { title } : {}), blocks }), notices };
}
