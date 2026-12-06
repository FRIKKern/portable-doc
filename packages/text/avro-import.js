// SPDX-License-Identifier: Apache-2.0
// fromAvro: an Apache Avro schema (.avsc JSON: a record, enum or fixed schema, or an array of them) as a data
// reference doc. Every named type, nested ones too, is a heading by its full name (namespace.name) in the order
// first seen, its doc (plain text) under it; a record's fields as a table (name, type, default as JSON, doc); an
// enum's symbols as a table with its default; a fixed type's size. Types read as words: a union with null as
// "optional X", arrays as "list of X", maps as "map of X", a logicalType by its name (decimal(10,2)), a named
// type as a link to its heading. A name the file does not define stays as code with one notice. Every node,
// cell and doc is drawn from the import's work meter (import-work.js); where it runs out the rest is left out,
// said in a last paragraph and the budget notice. Nothing is fetched and no other file is read.

import { importMeta } from './import-meta.js';
import { CELL_WORK, budgetNotice, meterFor } from './import-work.js';
import { numberText } from './number-text.js';
import { safeUrl } from './util.js';

/** The work of one named type's heading and table frame. */
export const DEF_WORK = 1024;
/** The deepest type written as words; a deeper one is cut to "…". */
export const TYPE_LAYERS = 32;
/** The deepest default shown as JSON; a deeper one is named, not shown. */
export const DEFAULT_LAYERS = 64;
/** The notice for a type name the file does not define. */
export const UNDEFINED = 'avro_type_undefined';
const PRIMITIVE = new Set(['null', 'boolean', 'int', 'long', 'float', 'double', 'bytes', 'string']);
const NAMED = new Set(['record', 'error', 'enum', 'fixed']);
const FIELDS = ['Field', 'Type', 'Default', 'Doc'];
const CUT = "The rest of this schema was not read: the import's work budget ran out.";

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const str = (v) => (typeof v === 'string' ? v : '');
const t = (value) => [{ type: 'text', value }];
const para = (value) => ({ type: 'paragraph', content: t(value) });
const count = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const fail = (message) => ({ doc: null, notices: [], failure: { kind: 'usage', message: `not an Avro schema: ${message}` } });

// A named schema's full name and namespace, `ns` the enclosing one.
function fullName(s, ns) {
  const name = str(s.name);
  if (name.includes('.')) return { full: name, ns: name.slice(0, name.lastIndexOf('.')) };
  const own = typeof s.namespace === 'string' ? s.namespace : ns;
  return { full: own ? `${own}.${name}` : name, ns: own };
}

/**
 * An Avro schema (JSON text) as { doc, notices }, by the rules above; `title` the doc's title. Text that is not
 * JSON, or JSON that is no schema, gives { doc: null, notices: [], failure }. `limits` are the import's limits or
 * its meter. Never throws, reads no file and fetches nothing.
 */
export function fromAvro(text, limits, { title } = {}) {
  const meter = meterFor(limits);
  const src = str(text).replace(/^\uFEFF/, '');
  const lines = () => src.split('\n').length;
  const meta = title ? { title } : {};
  if (!meter.spend(src.length)) return { doc: importMeta({ ...meta, blocks: [para(CUT)] }), notices: [budgetNotice(meter, '/blocks/0', 1, lines())] };
  let root;
  try {
    root = JSON.parse(src);
  } catch {
    return fail('its text is not JSON');
  }
  if (!isObject(root) && !Array.isArray(root) && !PRIMITIVE.has(root)) return fail('its root is not a schema, a union or a type name');

  const blocks = [];
  const notices = [];
  const missing = new Set();
  const words = (v) => (meter.spend(str(v).length) ? str(v).replace(/\s+/g, ' ').trim() : '');

  // Every named type by its full name, in the order first seen: one walk on a stack of its own, one node charged at a time.
  const defs = new Map();
  const ids = new Set();
  const stack = [[root, '']];
  while (stack.length && !meter.over) {
    const [s, ns] = stack.pop();
    if (Array.isArray(s)) {
      if (!meter.spend(s.length + 1)) break;
      for (let i = s.length - 1; i >= 0; i--) stack.push([s[i], ns]);
      continue;
    }
    if (!isObject(s) || !meter.spend(CELL_WORK)) continue;
    let inner = ns;
    if (NAMED.has(s.type) && str(s.name)) {
      const named = fullName(s, ns);
      inner = named.ns;
      if (!defs.has(named.full)) {
        if (!meter.spend(DEF_WORK + named.full.length)) break;
        const base = `type-${named.full.replace(/[^\w-]+/g, '-')}`;
        const id = ids.has(base) ? `${base}.${defs.size}` : base;
        ids.add(id);
        defs.set(named.full, { full: named.full, ns: inner, id, schema: s });
      }
    }
    const kids = [];
    if ((s.type === 'record' || s.type === 'error') && Array.isArray(s.fields)) {
      if (!meter.spend(s.fields.length)) break;
      for (const f of s.fields) if (isObject(f)) kids.push(f.type);
    } else if (s.type === 'array') kids.push(s.items);
    else if (s.type === 'map') kids.push(s.values);
    else if (typeof s.type === 'object') kids.push(s.type);
    for (let i = kids.length - 1; i >= 0; i--) stack.push([kids[i], inner]);
  }

  // A type as inline words: a link to a named type's heading, or a name the file does not define as code with one notice.
  function nameCell(name, ns) {
    const def = defs.get(name.includes('.') || !ns ? name : `${ns}.${name}`) ?? defs.get(name);
    const href = def && safeUrl(`#${def.id}`);
    if (href) return [{ type: 'link', href, children: t(def.full) }];
    if (!missing.has(name)) notices.push({ code: UNDEFINED, path: `/blocks/${blocks.length}`, name, fix: 'define the type in this file: no other file is read and nothing is fetched' });
    missing.add(name);
    return [{ type: 'code', value: name }];
  }
  // A logicalType by its name, a decimal with its precision and scale (0 when left out).
  const logical = (s) => (s.logicalType === 'decimal' ? `decimal(${numberText(s.precision) || '?'},${numberText(s.scale ?? 0) || '?'})` : words(s.logicalType));
  function typeCell(s, ns, depth = 0) {
    if (depth > TYPE_LAYERS || !meter.spend(16)) return t('…');
    if (typeof s === 'string') return PRIMITIVE.has(s) ? t(s) : nameCell(s, ns);
    if (Array.isArray(s)) {
      if (!meter.spend(s.length)) return t('…');
      const others = s.filter((m) => m !== 'null');
      if (others.length === 1 && others.length < s.length) return [...t('optional '), ...typeCell(others[0], ns, depth + 1)];
      return s.flatMap((m, i) => [...(i ? t(' or ') : []), ...typeCell(m, ns, depth + 1)]);
    }
    if (!isObject(s)) return t('?');
    if (NAMED.has(s.type) && str(s.name)) return nameCell(fullName(s, ns).full, '');
    if (str(s.logicalType)) return t(logical(s));
    if (s.type === 'array') return [...t('list of '), ...typeCell(s.items, ns, depth + 1)];
    if (s.type === 'map') return [...t('map of '), ...typeCell(s.values, ns, depth + 1)];
    return typeCell(s.type, ns, depth + 1);
  }

  // A default as JSON: each value charged before it is written; named, not shown, past DEFAULT_LAYERS layers.
  function json(value) {
    const todo = [[value, 0]];
    while (todo.length) {
      const [v, depth] = todo.pop();
      if (depth > DEFAULT_LAYERS) return '(too deep to show)';
      if (v === null || typeof v !== 'object') continue;
      const kids = Object.values(v);
      if (!meter.spend(kids.length + 1)) return '';
      for (const k of kids) todo.push([k, depth + 1]);
    }
    const out = JSON.stringify(value) ?? 'null';
    return meter.spend(out.length) ? out : '';
  }
  const cell = (v) => (v ? t(v) : []);
  const table = (head, rows) => {
    if (meter.spend((rows.length + 1) * head.length * CELL_WORK)) blocks.push({ type: 'table', head: head.map((h) => t(h)), rows });
  };

  for (const def of defs.values()) {
    if (meter.over || !meter.spend(DEF_WORK)) break;
    const s = def.schema;
    blocks.push({ type: 'heading', level: 1, id: def.id, content: t(def.full) });
    const doc = words(s.doc);
    if (doc) blocks.push(para(doc));
    if (s.type === 'enum') {
      const symbols = Array.isArray(s.symbols) && meter.spend(s.symbols.length) ? s.symbols : [];
      blocks.push(para(`Enum of ${count(symbols.length, 'symbol')}${typeof s.default === 'string' ? `, default ${words(s.default)}` : ''}.`));
      if (symbols.length) table(['Symbol'], symbols.map((x) => [cell(words(x))]));
    } else if (s.type === 'fixed') {
      const kind = str(s.logicalType) ? `: ${logical(s)}` : '';
      blocks.push(para(`Fixed, ${numberText(s.size) || '?'} bytes${kind}.`));
    } else {
      const fields = Array.isArray(s.fields) ? s.fields : [];
      blocks.push(para(`Record of ${count(fields.length, 'field')}.`));
      const rows = [];
      for (const given of fields) {
        if (!meter.spend(FIELDS.length * CELL_WORK)) break;
        const f = isObject(given) ? given : {};
        rows.push([cell(words(f.name)), typeCell(f.type, def.ns), cell(Object.hasOwn(f, 'default') ? json(f.default) : ''), cell(words(f.doc))]);
      }
      if (rows.length) table(FIELDS, rows);
    }
  }
  if (!defs.size && !meter.over) blocks.push({ type: 'paragraph', content: [...t('Type: '), ...typeCell(root, '')] });

  if (meter.over) {
    blocks.push(para(CUT));
    notices.push(budgetNotice(meter, `/blocks/${blocks.length - 1}`, 1, lines()));
  }
  return { doc: importMeta({ ...meta, blocks }), notices };
}
