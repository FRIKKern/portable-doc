// SPDX-License-Identifier: Apache-2.0
// fromJsonSchema: a JSON Schema (draft-07 to 2020-12, JSON text) as a reference doc.
//   title        the doc's title (else the file's name); description (Markdown) first
//   properties   a fields table: name, type (with format), required, default, allowed values (enum or const)
//                and description; a nested object's properties as dotted names, at most NAME_PARTS levels and
//                MAX_ROWS rows a table
//   oneOf/anyOf/allOf  a list of the alternatives; examples each as json code
//   $defs, definitions  a heading each (its own id) with its own table, after the root's
// A $ref to one of the file's own definitions is a link to its heading; any other #... $ref is its name as text;
// a $ref that leaves the file stays as text with a notice: nothing is read or fetched. All the work is drawn
// from the import's work meter (import-work.js); where it runs out the rest is left out, said in a last
// paragraph and the budget notice.

import { readMarkdown } from './heading-attrs.js';
import { importMeta } from './import-meta.js';
import { CELL_WORK, budgetNotice, meterFor } from './import-work.js';
import { safeUrl } from './util.js';

/** The work of one definition's heading and table frame. */
export const DEF_WORK = 1024;
/** The most parts in a dotted name: how far nested objects' properties are shown. */
export const NAME_PARTS = 6;
/** The most rows in one fields table. */
export const MAX_ROWS = 500;
/** The deepest example or default shown as JSON; a deeper one is named, not shown. */
export const EXAMPLE_LAYERS = 64;
/** The notice for a $ref that leaves the file. */
export const REF_EXTERNAL = 'jsonschema_ref_external';
const REF_WORK = 32;
const KINDS = [['oneOf', 'One of'], ['anyOf', 'Any of'], ['allOf', 'All of']];
const HEAD = ['Name', 'Type', 'Required', 'Default', 'Allowed', 'Description'];
const CUT = "The rest of this schema was not read: the import's work budget ran out.";

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const str = (v) => (typeof v === 'string' ? v : '');
const t = (value) => [{ type: 'text', value }];
const para = (value) => ({ type: 'paragraph', content: t(value) });
const nameOf = (ref) => ref.slice(ref.lastIndexOf('/') + 1).replace(/~1/g, '/').replace(/~0/g, '~');
const fail = (message) => ({ doc: null, notices: [], failure: { kind: 'usage', message: `not a JSON Schema: ${message}` } });

/** True when the first 4 kB of `text` are a JSON object with a top-level $schema naming json-schema.org. */
export function jsonSchemaRoot(text) {
  const s = str(text).slice(0, 4096);
  if (!/^﻿?\s*\{/.test(s)) return false;
  let depth = 0;
  for (const m of s.matchAll(/"((?:[^"\\]|\\.)*)"(?:\s*:\s*"((?:[^"\\]|\\.)*)")?|[{}[\]]/g)) {
    if (m[0] === '{' || m[0] === '[') depth++;
    else if (m[0] === '}' || m[0] === ']') depth--;
    else if (depth === 1 && m[1] === '$schema' && /^https?:\/\/json-schema\.org\//.test(m[2] ?? '')) return true;
  }
  return false;
}

/**
 * A JSON Schema (JSON text) as { doc, notices }, by the rules above; `title` the doc's title when the schema
 * has none. Text that is not JSON, or not an object, gives { doc: null, notices: [], failure }. `limits` are
 * readMarkdown's, or the import's meter. Never throws, reads no file and fetches nothing.
 */
export function fromJsonSchema(text, limits, { title } = {}) {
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
  if (!isObject(root)) return fail('its root is not an object');

  const blocks = [];
  const notices = [];
  const external = new Set();
  const cut = () => meter.over;
  const words = (v) => (meter.spend(str(v).length) ? str(v).replace(/\s+/g, ' ').trim() : '');
  const cell = (v) => {
    const w = words(v);
    return w ? t(w) : [];
  };

  // Each definition by the $ref that names it, with its heading's id: one entry charged at a time.
  const defs = new Map();
  const ids = new Set();
  index: for (const key of ['$defs', 'definitions']) {
    for (const [name, schema] of Object.entries(isObject(root[key]) ? root[key] : {})) {
      if (!meter.spend(REF_WORK + name.length)) break index;
      const base = `def-${name.replace(/[^\w-]+/g, '-')}`;
      const id = ids.has(base) ? `${base}.${defs.size}` : base;
      ids.add(id);
      defs.set(`#/${key}/${name.replace(/~/g, '~0').replace(/\//g, '~1')}`, { name, id, schema });
    }
  }

  // A $ref as words: a link to the definition it names, its name, or (leaving the file) as written, with a notice.
  function refCell(ref) {
    const def = defs.get(ref);
    const href = def && safeUrl(`#${def.id}`);
    if (href) return [{ type: 'link', href, children: t(words(def.name) || def.id) }];
    if (!ref.startsWith('#')) {
      if (!external.has(ref)) notices.push({ code: REF_EXTERNAL, path: `/blocks/${blocks.length}`, ref, fix: 'only a $ref inside the file (#/...) is followed; nothing is read or fetched' });
      external.add(ref);
      return cell(ref);
    }
    return cell(nameOf(ref));
  }

  // A schema's type: its $ref, its type (and format), an array one level down.
  function typeCell(s, inner = false) {
    if (!isObject(s)) return [];
    if (typeof s.$ref === 'string') return refCell(s.$ref);
    const type = Array.isArray(s.type) ? s.type.slice(0, 8).filter((x) => typeof x === 'string').join(' or ') : str(s.type) || (isObject(s.properties) ? 'object' : '');
    if (type === 'array' && !inner) {
      const of = typeCell(s.items, true);
      return of.length ? [...t('array of '), ...of] : t('array');
    }
    return cell(str(s.format) ? `${type} (${s.format})` : type);
  }

  // A value as JSON: each value charged before it is written; null when past EXAMPLE_LAYERS layers.
  function print(value, indent) {
    const stack = [[value, 0]];
    while (stack.length) {
      const [v, depth] = stack.pop();
      if (depth > EXAMPLE_LAYERS) return null;
      if (v === null || typeof v !== 'object') continue;
      const kids = Object.values(v);
      if (!meter.spend(kids.length + 1)) return '';
      for (const k of kids) stack.push([k, depth + 1]);
    }
    const out = JSON.stringify(value, null, indent) ?? 'null';
    return meter.spend(out.length) ? out : '';
  }
  const show = (v) => (typeof v === 'string' ? v : (print(v, 0) ?? '(too deep)'));
  const allowed = (s) => (Array.isArray(s.enum) && meter.spend(s.enum.length) ? s.enum.map(show).join(', ') : Object.hasOwn(s, 'const') ? show(s.const) : '');

  function markdown(text) {
    if (!str(text).trim() || cut()) return;
    const read = readMarkdown(str(text), meter);
    const at = blocks.length;
    for (const x of read.notices) notices.push(typeof x.path === 'string' ? { ...x, path: x.path.replace(/^\/blocks\/(\d+)/, (_, i) => `/blocks/${Number(i) + at}`) } : x);
    for (const b of read.blocks) blocks.push(b);
  }

  // The properties as rows, nested objects' as dotted names, at most NAME_PARTS levels and MAX_ROWS rows.
  function fields(schema) {
    const rows = [];
    const walk = (s, prefix, depth) => {
      const required = new Set(Array.isArray(s.required) && meter.spend(s.required.length) ? s.required : []);
      for (const [name, given] of Object.entries(s.properties)) {
        if (rows.length === MAX_ROWS || !meter.spend(HEAD.length * CELL_WORK)) return;
        const p = isObject(given) ? given : {};
        rows.push([cell(prefix + name), typeCell(p), cell(required.has(name) ? 'yes' : 'no'), cell(Object.hasOwn(p, 'default') ? show(p.default) : ''), cell(allowed(p)), cell(p.description)]);
        if (depth < NAME_PARTS && typeof p.$ref !== 'string' && isObject(p.properties)) walk(p, `${prefix}${name}.`, depth + 1);
      }
    };
    walk(schema, '', 1);
    if (rows.length && meter.spend((rows.length + 1) * HEAD.length * CELL_WORK)) blocks.push({ type: 'table', head: HEAD.map((h) => t(h)), rows });
  }

  // One schema's body: what its $ref names, its fields or its type, its alternatives and its examples.
  function body(s) {
    if (!isObject(s) || cut()) return;
    if (typeof s.$ref === 'string') blocks.push({ type: 'paragraph', content: [...t('Same as '), ...refCell(s.$ref)] });
    if (isObject(s.properties)) fields(s);
    else if (typeof s.$ref !== 'string') {
      const line = [['Type', typeCell(s)], ['Allowed', cell(allowed(s))], ['Default', cell(Object.hasOwn(s, 'default') ? show(s.default) : '')]].filter(([, c]) => c.length);
      if (line.length) blocks.push({ type: 'paragraph', content: line.flatMap(([label, c], i) => [...t(`${i ? '. ' : ''}${label}: `), ...c]) });
    }
    for (const [key, label] of KINDS) {
      const items = [];
      for (const alt of Array.isArray(s[key]) ? s[key] : []) {
        if (!meter.spend(CELL_WORK)) break;
        const a = isObject(alt) ? alt : {};
        const name = typeof a.$ref !== 'string' && str(a.title) ? cell(a.title) : typeCell(a);
        const about = typeof a.$ref === 'string' ? '' : words(a.description);
        const content = [...name, ...(about ? t(name.length ? ` — ${about}` : about) : [])];
        items.push({ content: content.length ? content : t('any') });
      }
      if (items.length) blocks.push(para(`${label}:`), { type: 'list', ordered: false, items });
    }
    for (const example of Array.isArray(s.examples) ? s.examples : []) {
      const json = print(example, 2);
      if (json === '') return;
      blocks.push(para('Example:'), json === null ? para('Not shown: this example is more than 64 layers deep.') : { type: 'code', value: json, lang: 'json' });
    }
  }

  markdown(root.description);
  body(root);
  for (const def of defs.values()) {
    if (cut() || !meter.spend(DEF_WORK)) break;
    blocks.push({ type: 'heading', level: 1, id: def.id, content: t(words(def.name) || def.id) });
    if (isObject(def.schema)) markdown(def.schema.description);
    body(def.schema);
  }

  if (cut()) {
    blocks.push(para(CUT));
    if (!notices.some((x) => x.code === meter.limits.notice && x.rule === 'budget')) notices.push(budgetNotice(meter, `/blocks/${blocks.length - 1}`, 1, lines()));
  }
  return { doc: importMeta({ ...(words(root.title) ? { title: words(root.title) } : title ? { title } : {}), blocks }), notices };
}
