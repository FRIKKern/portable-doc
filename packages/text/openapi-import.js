// SPDX-License-Identifier: Apache-2.0
// fromOpenApi: an OpenAPI 3 description (JSON) as a reference doc.
//   info.title            the doc's title; info.version a "Version" line and info.description (Markdown) first
//   servers               a list of their addresses as code text, never links
//   tags                  one h2 each, in the order `tags` lists them (a tag only an operation names after
//                         those), its description Markdown; operations with no tag last, under "Other operations"
//   an operation          a heading under its first tag (h2 when there are no tags): its summary, else
//                         METHOD /path, its operationId the id; its description (Markdown); a code line
//                         METHOD /path; Parameters (name, in, required, type, description; the path's own
//                         and the operation's), Request body (each media type, the schema's properties as a
//                         table, allOf parts merged) and Responses (status, description, media type)
//                         tables; each example a json code block
// A $ref is resolved only inside the same file (#/…), at most MAX_REFS hops: a cycle, or a target not
// there, is shown as its name. A $ref to another file or an address is kept as its text with one
// notice per ref, never read or fetched. A schema's type is named, its own $ref as the target's name, so
// nothing expands past what a table shows. The parse, each $ref, cell, example node and Markdown
// description is charged to the import's work meter (import-work.js); past the budget the operations
// not yet read are named in one paragraph, with the budget's notice. No file is read and nothing fetched.

import { readMarkdown } from './heading-attrs.js';
import { importMeta } from './import-meta.js';
import { CELL_WORK, budgetNotice, meterFor } from './import-work.js';

/** The code of the notice for a $ref to another file or an address, kept as its text. */
export const OPENAPI_REF_EXTERNAL = 'openapi_ref_external';

// The most $ref hops followed, and the most schema parts a type or properties table goes into.
const MAX_REFS = 8;
// The most arrays and objects inside each other an example is written out to; past it, "…".
const MAX_EXAMPLE_HOPS = 64;
// What one operation costs over its words: about ten blocks made and checked.
const OPERATION_WORK = 2048;
// What reading one Markdown description costs over its lines: a parser run.
const MARKDOWN_WORK = 2048;
// What one $ref, schema part or example node costs.
const REF_WORK = 64;
const METHODS = ['get', 'put', 'post', 'delete', 'options', 'head', 'patch', 'trace'];

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const str = (v) => (typeof v === 'string' ? v : '');
const squash = (s) => str(s).replace(/\s+/g, ' ').trim();
const text = (value) => ({ type: 'text', value });
const code = (value) => ({ type: 'code', value });
const unescape = (part) => {
  try {
    return decodeURIComponent(part).replace(/~1/g, '/').replace(/~0/g, '~');
  } catch {
    return part;
  }
};
const refName = (ref) => unescape(ref.split('/').at(-1)) || ref;

/**
 * An OpenAPI 3 description's JSON text as { doc, notices }, read by the rules above, or { doc: null,
 * notices: [], failure: { kind: 'openapi', message } } when it is not JSON or its root has no openapi key
 * starting 3. `limits` are the import's (importLimits), or the meter of an import under way. Never throws.
 */
export function fromOpenApi(json, limits) {
  const meter = meterFor(limits);
  const s = str(json).replace(/^\uFEFF/, '');
  const failure = (message) => ({ doc: null, notices: [], failure: { kind: 'openapi', message } });
  if (!meter.spend(s.length)) {
    return { doc: importMeta({ blocks: [{ type: 'code', lang: 'json', value: s }] }), notices: [budgetNotice(meter, '/blocks/0', 1, s.split('\n').length)] };
  }
  let root;
  try {
    root = JSON.parse(s);
  } catch (error) {
    return failure(`not JSON: ${error.message}`);
  }
  if (!isObj(root) || typeof root.openapi !== 'string' || !root.openapi.startsWith('3.')) return failure('not an OpenAPI 3 description: its root object has no openapi key starting 3.');

  const blocks = [];
  const notices = [];
  const outside = new Set();
  const left = [];
  const ids = new Set();
  const push = (block) => blocks.push(block);
  const heading = (level, words, id) => push({ type: 'heading', level, content: [text(words)], ...(id ? { id } : {}) });
  const paragraph = (content) => push({ type: 'paragraph', content });

  // A $ref to another file or an address: its text, with one notice per ref.
  const external = (ref) => {
    if (outside.has(ref)) return;
    outside.add(ref);
    notices.push({ code: OPENAPI_REF_EXTERNAL, path: `/blocks/${Math.max(0, blocks.length - 1)}`, ref, fix: 'bundle the description into one file: a $ref to another file or an address is kept as its text, never read or fetched' });
  };
  // The value a #/… pointer names in this file, or undefined.
  const lookup = (ref) => {
    if (!ref.startsWith('#/')) return undefined;
    let node = root;
    for (const part of ref.slice(2).split('/')) {
      const key = unescape(part);
      if (node === null || typeof node !== 'object' || !Object.hasOwn(node, key)) return undefined;
      node = node[key];
    }
    return node;
  };
  // `node` with its $ref followed in this file: { node, name }, node null when the ref leaves the file,
  // cycles, runs past MAX_REFS hops or names nothing; name the last ref's name (the text of one outside).
  const deref = (node) => {
    const seen = new Set();
    let name;
    while (isObj(node) && typeof node.$ref === 'string') {
      const ref = node.$ref;
      if (!meter.spend(REF_WORK + ref.length)) return { node: null, name: refName(ref) };
      if (!ref.startsWith('#')) {
        external(ref);
        return { node: null, name: ref };
      }
      name = refName(ref);
      if (seen.has(ref) || seen.size >= MAX_REFS) return { node: null, name };
      seen.add(ref);
      node = lookup(ref);
    }
    return { node: node ?? null, name };
  };
  // A schema's type in words: a $ref as its name, arrays as "array of", parts as "one of" or "all of".
  const typeOf = (schema, hops = 0) => {
    if (!isObj(schema) || hops > MAX_REFS || !meter.spend(REF_WORK)) return '';
    if (typeof schema.$ref === 'string') {
      if (schema.$ref.startsWith('#')) return refName(schema.$ref);
      external(schema.$ref);
      return schema.$ref;
    }
    const types = (Array.isArray(schema.type) ? schema.type : [schema.type]).filter((t) => typeof t === 'string');
    let words = types.map((t) => (t === 'array' ? `array of ${typeOf(schema.items, hops + 1) || 'any'}` : t)).join(' or ');
    if (!words && isObj(schema.properties)) words = 'object';
    const kind = ['oneOf', 'anyOf', 'allOf'].find((k) => Array.isArray(schema[k]));
    if (kind) {
      const parts = [];
      for (const part of schema[kind]) {
        if (meter.over) break;
        const said = typeOf(part, hops + 1);
        if (said) parts.push(said);
      }
      words = [words, `${kind === 'allOf' ? 'all of' : 'one of'} ${parts.join(', ')}`].filter(Boolean).join(', ');
    }
    if (typeof schema.format === 'string' && words) words += ` (${squash(schema.format)})`;
    return schema.nullable === true && words ? `${words} or null` : words;
  };
  const cell = (words) => (meter.spend(CELL_WORK + words.length) && words ? [text(words)] : []);
  const table = (head, rows) => push({ type: 'table', head: head.map((h) => [text(h)]), rows });

  // The rows of a schema's properties, its allOf parts' merged in, each schema read once.
  const propertyRows = (schema) => {
    const rows = [];
    const read = new Set();
    const visit = (raw, hops) => {
      const { node } = deref(raw);
      if (!isObj(node) || read.has(node) || hops > MAX_REFS || !meter.spend(REF_WORK)) return;
      read.add(node);
      const need = new Set(Array.isArray(node.required) && meter.spend(node.required.length) ? node.required : []);
      if (isObj(node.properties)) {
        for (const [name, prop] of Object.entries(node.properties)) {
          if (meter.over) return;
          rows.push([cell(name), cell(typeOf(prop)), cell(need.has(name) ? 'yes' : 'no'), cell(squash(isObj(prop) ? prop.description : ''))]);
        }
      }
      if (Array.isArray(node.allOf)) for (const part of node.allOf) visit(part, hops + 1);
    };
    visit(schema, 0);
    return rows;
  };

  // A Markdown description, read on the meter; its notices' paths moved to where its blocks land.
  const markdown = (value) => {
    const said = str(value).trim();
    if (!said || meter.over || !meter.spend(MARKDOWN_WORK)) return;
    const at = blocks.length;
    const read = readMarkdown(said, meter);
    for (const block of read.blocks) push(block);
    for (const n of read.notices) {
      if (n.rule !== 'budget') notices.push(typeof n.path === 'string' ? { ...n, path: n.path.replace(/^\/blocks\/(\d+)/, (_, k) => `/blocks/${Number(k) + at}`) } : n);
    }
  };

  // An example value as pretty JSON, each node charged; past MAX_EXAMPLE_HOPS or the budget, "…".
  const exampleText = (value) => {
    const show = (v, pad, hops) => {
      if (!meter.spend(16)) return '…';
      if (typeof v === 'string') return meter.spend(v.length) ? JSON.stringify(v) : '…';
      if (v === null || typeof v !== 'object') return JSON.stringify(v) ?? 'null';
      if (hops >= MAX_EXAMPLE_HOPS) return '…';
      const inner = `${pad}  `;
      const lines = [];
      const array = Array.isArray(v);
      for (const key of array ? v.keys() : Object.keys(v)) {
        // Each line is charged its indent too, so a deep example costs what it writes.
        if (meter.over || !meter.spend(inner.length)) {
          lines.push(`${inner}…`);
          break;
        }
        lines.push(`${inner}${array ? '' : `${JSON.stringify(key)}: `}${show(v[key], inner, hops + 1)}`);
      }
      const [open, close] = array ? ['[', ']'] : ['{', '}'];
      return lines.length ? `${open}\n${lines.join(',\n')}\n${pad}${close}` : `${open}${close}`;
    };
    return show(value, '', 0);
  };
  const example = (value, where, media) => {
    paragraph([text(`Example (${where})`)]);
    if (typeof value === 'string' && !/json/i.test(media)) push({ type: 'code', value: meter.spend(value.length) ? value : '…' });
    else push({ type: 'code', lang: 'json', value: exampleText(value) });
  };
  // A media type's example and examples (each resolved in the file; an externalValue kept as text).
  const examples = (media, where, type) => {
    if (!isObj(media)) return;
    if (Object.hasOwn(media, 'example')) example(media.example, where, type);
    if (!isObj(media.examples)) return;
    for (const [name, raw] of Object.entries(media.examples)) {
      if (meter.over) return;
      const { node, name: ref } = deref(raw);
      if (isObj(node) && Object.hasOwn(node, 'value')) example(node.value, `${where}, ${name}`, type);
      else if (isObj(node) && typeof node.externalValue === 'string') paragraph([text(`Example (${where}, ${name}): `), code(node.externalValue)]);
      else if (ref) paragraph([text(`Example (${where}, ${name}): `), code(ref)]);
    }
  };

  const parameters = (shared, own, level) => {
    const byKey = new Map();
    for (const list of [shared, own]) {
      if (!Array.isArray(list)) continue;
      for (const raw of list) {
        if (!meter.spend(REF_WORK)) break;
        const { node, name } = deref(raw);
        if (isObj(node)) byKey.set(`${str(node.in)} ${str(node.name)}`, node);
        else if (name) byKey.set(name, { name });
      }
    }
    if (!byKey.size) return;
    const rows = [];
    for (const p of byKey.values()) {
      if (meter.over) break;
      const media = isObj(p.content) ? Object.values(p.content).find(isObj) : undefined;
      rows.push([cell(squash(p.name)), cell(squash(p.in)), cell(p.in === undefined ? '' : p.required === true || p.in === 'path' ? 'yes' : 'no'), cell(typeOf(p.schema ?? media?.schema)), cell(squash(p.description))]);
    }
    heading(level, 'Parameters');
    table(['Name', 'In', 'Required', 'Type', 'Description'], rows);
  };

  const requestBody = (raw, level) => {
    if (raw === undefined) return;
    const { node: body, name } = deref(raw);
    heading(level, 'Request body');
    if (!isObj(body)) return void paragraph(name ? [code(name)] : []);
    markdown(body.description);
    for (const [type, media] of Object.entries(isObj(body.content) ? body.content : {})) {
      if (meter.over) return;
      const { node: schema, name: schemaName } = deref(isObj(media) ? media.schema : undefined);
      paragraph([code(type), ...(body.required === true ? [text(', required')] : []), ...(schemaName ? [text(': '), code(schemaName)] : [])]);
      const rows = propertyRows(schema);
      if (rows.length) table(['Property', 'Type', 'Required', 'Description'], rows);
      else if (isObj(schema) && typeOf(schema)) paragraph([text(`Type: ${typeOf(schema)}`)]);
      examples(media, `request, ${type}`, type);
    }
  };

  const responses = (all, level) => {
    if (!isObj(all)) return;
    const rows = [];
    const later = [];
    for (const [status, raw] of Object.entries(all)) {
      if (meter.over) break;
      const { node, name } = deref(raw);
      const types = isObj(node) && isObj(node.content) ? Object.keys(node.content) : [];
      rows.push([cell(status), cell(isObj(node) ? squash(node.description) : str(name)), cell(types.join(', '))]);
      for (const type of types) later.push([node.content[type], `${status}, ${type}`, type]);
    }
    if (!rows.length) return;
    heading(level, 'Responses');
    table(['Status', 'Description', 'Media type'], rows);
    for (const [media, where, type] of later) examples(media, where, type);
  };

  const operation = ({ method, path, op, shared }, level) => {
    const line = `${method.toUpperCase()} ${path}`;
    if (meter.over || !meter.spend(OPERATION_WORK + line.length)) return void left.push(line);
    const id = squash(op.operationId);
    heading(level, squash(op.summary) || line, id && id.length <= 200 && !ids.has(id) && ids.add(id) ? id : undefined);
    if (op.deprecated === true) paragraph([text('Deprecated.')]);
    markdown(op.description);
    push({ type: 'code', lang: 'http', value: line });
    parameters(shared, op.parameters, level + 1);
    requestBody(op.requestBody, level + 1);
    responses(op.responses, level + 1);
  };

  // The operations, each path's in METHODS order, by tag.
  const groups = new Map();
  for (const tag of Array.isArray(root.tags) ? root.tags : []) {
    if (!meter.spend(REF_WORK)) break;
    if (isObj(tag) && squash(tag.name) && !groups.has(tag.name)) groups.set(tag.name, { tag, ops: [] });
  }
  const untagged = [];
  // Paths past the budget before their operations are sorted: named after the operations left.
  const unread = [];
  for (const [path, raw] of Object.entries(isObj(root.paths) ? root.paths : {})) {
    if (meter.over || !meter.spend(METHODS.length + path.length)) {
      unread.push(path);
      continue;
    }
    const { node: item } = deref(raw);
    if (!isObj(item)) continue;
    for (const method of METHODS) {
      if (!isObj(item[method])) continue;
      const one = { method, path, op: item[method], shared: item.parameters };
      const tag = (Array.isArray(one.op.tags) ? one.op.tags : []).find((t) => squash(t));
      if (tag === undefined) untagged.push(one);
      else {
        if (!groups.has(tag)) groups.set(tag, { tag: { name: tag }, ops: [] });
        groups.get(tag).ops.push(one);
      }
    }
  }

  const info = isObj(root.info) ? root.info : {};
  if (squash(info.version)) paragraph([text('Version '), code(squash(info.version))]);
  markdown(info.description);
  const servers = (Array.isArray(root.servers) ? root.servers : []).filter((server) => isObj(server) && typeof server.url === 'string');
  if (servers.length && meter.spend(CELL_WORK * servers.length)) {
    paragraph([text('Servers:')]);
    push({ type: 'list', ordered: false, items: servers.map((server) => [code(server.url), ...(squash(server.description) ? [text(` ${squash(server.description)}`)] : [])]) });
  }
  const opLevel = groups.size ? 3 : 2;
  for (const { tag, ops } of groups.values()) {
    if (meter.over || !meter.spend(REF_WORK)) left.push(tag.name);
    else {
      heading(2, squash(tag.name));
      markdown(tag.description);
    }
    for (const one of ops) operation(one, opLevel);
  }
  if (groups.size && untagged.length) {
    if (meter.over) left.push('Other operations');
    else heading(2, 'Other operations');
  }
  for (const one of untagged) operation(one, opLevel);

  for (const path of unread) left.push(path);
  if (meter.over) {
    if (left.length) paragraph([text(left.join(' · '))]);
    notices.push(budgetNotice(meter, `/blocks/${Math.max(0, blocks.length - 1)}`, 1, left.length));
  }
  const title = squash(info.title);
  return { doc: importMeta({ ...(title ? { title } : {}), blocks }), notices };
}
