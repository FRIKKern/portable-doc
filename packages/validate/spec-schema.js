// SPDX-License-Identifier: Apache-2.0
// The block schema validate checks against, as one object, from the synced spec/ folder.
// Barkpark's split (its decision 0014) gives spec/core.schema.json, the core types, and one
// spec/packs/<name>.schema.json per public pack. Where core.schema.json is there, the schema is core
// with every pack's definitions, allOf rows and type names folded in, in the order the single
// schema had them: blocks, then aliases, by name, then the other rows. Where it is not (a spec from
// before the split), the schema is spec/blocks.schema.json as it is. Bundled code has no spec/
// two folders up (a browser has no folder at all): there the default export is the
// spec/blocks.schema.json the bundler inlined, unless the bundle takes the merged schema in place of
// #block-schema, as the playground's (scripts/playground/build.mjs) and React's
// (packages/react/tsup.config.ts) do.
import legacy from '../../spec/blocks.schema.json' with { type: 'json' };

const fs = globalThis.process?.getBuiltinModule?.('node:fs');
/** The spec folder beside this file in a checkout, or undefined where there is none (a bundle, a browser). */
function specHere() {
  try {
    const spec = new URL('../../spec/', import.meta.url);
    return spec.protocol === 'file:' && fs?.existsSync(new URL('blocks.schema.json', spec)) ? spec : undefined;
  } catch {
    return undefined;
  }
}
const SPEC = specHere();

const isObject = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const sorted = (object) => Object.fromEntries(Object.entries(object).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
const target = (row) => (typeof row?.then?.$ref === 'string' ? row.then.$ref : '');
const typeName = (row) => row?.if?.properties?.type?.const;

/** allOf as the single schema orders it: block rows by type, then alias rows by type, then the rest as found. */
function orderRows(rows) {
  const by = (group) => rows.filter((row) => target(row).startsWith(`#/definitions/${group}/`)).sort((a, b) => (typeName(a) < typeName(b) ? -1 : 1));
  const blocks = by('blocks');
  const aliases = by('aliases');
  return [...blocks, ...aliases, ...rows.filter((row) => !blocks.includes(row) && !aliases.includes(row))];
}

/**
 * Core with each pack folded in: a pack's definitions join core's under the same group, its allOf
 * rows join core's, its type names join properties.type.enum. A name two of them define is an error,
 * naming the pack; so is a pack with no definitions.blocks. Neither argument is changed.
 * @param {Record<string, any>} core spec/core.schema.json
 * @param {Array<[string, Record<string, any>]>} packs [file name, schema] for each spec/packs/*.schema.json
 */
export function mergeBlockSchema(core, packs) {
  const out = structuredClone(core);
  out.definitions ??= {};
  const types = new Set(out.properties?.type?.enum ?? []);
  const rows = [...(out.allOf ?? [])];
  for (const [file, pack] of packs) {
    if (!isObject(pack?.definitions?.blocks)) throw new Error(`spec/packs/${file}: no definitions.blocks`);
    for (const [group, defs] of Object.entries(pack.definitions)) {
      if (!isObject(defs)) throw new Error(`spec/packs/${file}: definitions.${group} is not an object`);
      const into = (out.definitions[group] ??= {});
      for (const [name, def] of Object.entries(defs)) {
        if (Object.hasOwn(into, name)) throw new Error(`spec/packs/${file}: definitions.${group}.${name} is already defined`);
        into[name] = structuredClone(def);
      }
      out.definitions[group] = sorted(into);
    }
    for (const name of pack.properties?.type?.enum ?? []) {
      if (types.has(name)) throw new Error(`spec/packs/${file}: type ${JSON.stringify(name)} is already a block type`);
      types.add(name);
    }
    for (const row of pack.allOf ?? []) rows.push(structuredClone(row));
  }
  out.allOf = orderRows(rows);
  if (out.properties?.type) out.properties.type.enum = [...types].sort();
  return out;
}

/**
 * The block schema of the spec folder `spec` (a file URL ending in /, or a path): core and its packs
 * merged where spec/core.schema.json is there, else spec/blocks.schema.json. Reads the folder each call.
 */
export function readBlockSchema(spec = SPEC) {
  if (!fs) throw new Error('readBlockSchema reads files, and this runtime has no node:fs');
  if (spec === undefined) throw new Error('readBlockSchema: no spec folder given, and none is beside packages/validate');
  const at = (name) => (spec instanceof URL ? new URL(name, spec) : `${String(spec).replace(/[\\/]+$/, '')}/${name}`);
  const read = (name) => JSON.parse(fs.readFileSync(at(name), 'utf8'));
  if (!fs.existsSync(at('core.schema.json'))) return read('blocks.schema.json');
  const packs = fs.existsSync(at('packs/'))
    ? fs.readdirSync(at('packs/')).filter((f) => f.endsWith('.schema.json')).sort().map((f) => [f, read(`packs/${f}`)])
    : [];
  return mergeBlockSchema(read('core.schema.json'), packs);
}

export default SPEC ? readBlockSchema(SPEC) : legacy;
