// SPDX-License-Identifier: Apache-2.0
// Barkpark's split (its decision 0014) gives spec/core.schema.json, the core types, and one
// spec/packs/<name>.schema.json per public pack. This folds them back into one block schema: core
// with every pack's definitions, allOf rows and type names, in the order the single schema had them:
// blocks, then aliases, by name, then the other rows. A spec folder from before the split, with no
// core.schema.json, reads as its spec/blocks.schema.json.
// It imports no spec, so code that has a spec folder to name and no spec of its own beside it can read
// one: scripts/sync-from-barkpark.mjs reads Barkpark's. spec-schema.js reads the spec beside it.
// The sync workflow's merge job runs no node, so it folds the same way in jq
// (.github/workflows/sync-from-barkpark.yml); scripts/sync-schema-jq.test.mjs holds the two equal.

const fs = globalThis.process?.getBuiltinModule?.('node:fs');

// Names a JSON object may hold as its own key that a plain object would read from its prototype.
// A pack naming one (a group, or a definition) is refused, so no pack can reach Object.prototype.
const RESERVED = new Set(['__proto__', 'constructor', 'prototype']);

const isObject = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const sorted = (object) => Object.fromEntries(Object.entries(object).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
const target = (row) => (typeof row?.then?.$ref === 'string' ? row.then.$ref : '');
const typeName = (row) => row?.if?.properties?.type?.const;

/** allOf as the single schema orders it: block rows by type, then alias rows by type, then the rest as found. */
function orderRows(rows) {
  const by = (group) => rows.filter((row) => target(row).startsWith(`#/definitions/${group}/`)).sort((a, b) => (typeName(a) < typeName(b) ? -1 : 1));
  const blocks = by('blocks');
  const aliases = by('aliases');
  // A Set, not includes: a row is looked up once, so many rows cost one pass, not rows times block rows.
  const taken = new Set([...blocks, ...aliases]);
  return [...blocks, ...aliases, ...rows.filter((row) => !taken.has(row))];
}

/**
 * Core with each pack folded in: a pack's definitions join core's under the same group, its allOf
 * rows join core's, its type names join properties.type.enum. A name two of them define is an error,
 * naming the pack; so is a pack with no definitions.blocks, and a group or definition named
 * __proto__, constructor or prototype. Neither argument is changed.
 * @param {Record<string, any>} core spec/core.schema.json
 * @param {Array<[string, Record<string, any>]>} packs [file name, schema] for each spec/packs/*.schema.json
 */
export function mergeBlockSchema(core, packs) {
  const out = structuredClone(core);
  out.definitions ??= {};
  const types = new Set(out.properties?.type?.enum ?? []);
  const rows = [...(out.allOf ?? [])];
  // Each group a pack touches is sorted once, after every pack is in, not once per pack: the same keys
  // in the same order, at one sort however many packs add to it.
  const touched = new Set();
  for (const [file, pack] of packs) {
    if (!isObject(pack?.definitions?.blocks)) throw new Error(`spec/packs/${file}: no definitions.blocks`);
    for (const [group, defs] of Object.entries(pack.definitions)) {
      if (RESERVED.has(group)) throw new Error(`spec/packs/${file}: definitions.${group} is a name no group may have`);
      if (!isObject(defs)) throw new Error(`spec/packs/${file}: definitions.${group} is not an object`);
      const into = Object.hasOwn(out.definitions, group) ? out.definitions[group] : {};
      if (!isObject(into)) throw new Error(`spec/packs/${file}: definitions.${group} is not an object in core`);
      for (const [name, def] of Object.entries(defs)) {
        if (RESERVED.has(name)) throw new Error(`spec/packs/${file}: definitions.${group}.${name} is a name no definition may have`);
        if (Object.hasOwn(into, name)) throw new Error(`spec/packs/${file}: definitions.${group}.${name} is already defined`);
        into[name] = structuredClone(def);
      }
      // The first touch puts a copy in place, as a sort did each touch before: core's object, which other
      // groups may share, takes the pack's names, and the group then holds its own object from here on.
      out.definitions[group] = touched.has(group) ? into : Object.fromEntries(Object.entries(into));
      touched.add(group);
    }
    for (const name of pack.properties?.type?.enum ?? []) {
      if (types.has(name)) throw new Error(`spec/packs/${file}: type ${JSON.stringify(name)} is already a block type`);
      types.add(name);
    }
    for (const row of pack.allOf ?? []) rows.push(structuredClone(row));
  }
  for (const group of touched) out.definitions[group] = sorted(out.definitions[group]);
  out.allOf = orderRows(rows);
  if (out.properties?.type) out.properties.type.enum = [...types].sort();
  return out;
}

/**
 * The block schema of the spec folder `spec` (a file URL ending in /, or a path): core and its packs
 * merged where spec/core.schema.json is there, else spec/blocks.schema.json. Reads the folder each call.
 */
export function readBlockSchema(spec) {
  if (!fs) throw new Error('readBlockSchema reads files, and this runtime has no node:fs');
  if (spec === undefined) throw new Error('readBlockSchema: no spec folder given');
  // The path without its trailing slashes, cut once by a walk back from its end: a regex for them would
  // try each slash of a long run as a start, a square in the run.
  let base = '';
  if (!(spec instanceof URL)) {
    base = String(spec);
    let end = base.length;
    while (end > 0 && (base[end - 1] === '/' || base[end - 1] === '\\')) end--;
    base = base.slice(0, end);
  }
  // A URL's query and fragment play no part in where a name resolves against it, so they go once here:
  // each name resolved against the URL as given would read them anew, a square in a long one.
  let root = spec;
  if (spec instanceof URL && URL.canParse('a', spec)) {
    root = new URL(spec);
    root.search = '';
    root.hash = '';
  }
  const at = (name) => (spec instanceof URL ? new URL(name, root) : `${base}/${name}`);
  const read = (name) => JSON.parse(fs.readFileSync(at(name), 'utf8'));
  if (!fs.existsSync(at('core.schema.json'))) return read('blocks.schema.json');
  const packs = fs.existsSync(at('packs/'))
    ? fs.readdirSync(at('packs/')).filter((f) => f.endsWith('.schema.json')).sort().map((f) => [f, read(`packs/${f}`)])
    : [];
  return mergeBlockSchema(read('core.schema.json'), packs);
}
