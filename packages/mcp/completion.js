// SPDX-License-Identifier: Apache-2.0
// completion/complete: the values a tool or prompt argument takes, offered as a client types it.
// An argument whose schema has an enum (a string, or an array of strings) offers that enum, so the
// format, rule, only, ignore, profile, view and code arguments complete from the same tables their
// schemas are built from. An argument a schema leaves open but the server knows (a block type) offers
// that table. Nothing is listed by hand here: a new format, rule or block type completes as it lands.
// MCP names prompts (ref/prompt) and resource templates (ref/resource); ref/tool { name } is taken too.

import { blockSchema } from '@portable-doc/validate';
import { PROMPTS } from './prompts.js';
import { TOOLS } from './tools.js';

/** The most values one reply carries, as MCP allows. */
export const MAX_VALUES = 100;

// Open arguments the server knows, by name: what a string argument of that name with no enum takes.
const defs = blockSchema.definitions ?? {};
const KNOWN = { type: [...Object.keys(defs.blocks ?? {}), ...Object.keys(defs.aliases ?? {})].sort() };

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const strings = (list) => (Array.isArray(list) ? list.filter((v) => typeof v === 'string') : null);

/** The schema of the argument `name` in `schema`: a top-level property first, else the first one nested in objects and arrays. */
function findArg(schema, name, nest = 0) {
  if (!isMap(schema) || nest > 4) return null;
  const props = isMap(schema.properties) ? schema.properties : {};
  if (Object.hasOwn(props, name)) return props[name];
  for (const child of [...Object.values(props), schema.items, ...(schema.anyOf ?? []), ...(schema.oneOf ?? [])]) {
    const found = findArg(child, name, nest + 1);
    if (found) return found;
  }
  return null;
}

/** What an argument of `name` with this schema takes: its enum, its items' enum, the known table for its name, or []. */
function valuesOf(name, arg) {
  const own = strings(arg?.enum) ?? strings(arg?.items?.enum);
  if (own) return own;
  const open = !arg || arg.type === 'string' || (arg.type === 'array' && arg.items?.type === 'string');
  return open && Object.hasOwn(KNOWN, name) ? KNOWN[name] : [];
}

/** The values that start with `typed`, case-insensitive: an exact match first, then the ones that match its case, then the rest, each in table order; at most MAX_VALUES, with total and hasMore. */
export function matching(values, typed = '') {
  const want = String(typed);
  const low = want.toLowerCase();
  const rank = (v) => (v.toLowerCase() === low ? 0 : v.startsWith(want) ? 1 : 2);
  const hits = values.map((v, i) => ({ v, i })).filter(({ v }) => v.toLowerCase().startsWith(low))
    .sort((a, b) => rank(a.v) - rank(b.v) || a.i - b.i).map(({ v }) => v);
  return { values: hits.slice(0, MAX_VALUES), total: hits.length, hasMore: hits.length > MAX_VALUES };
}

/** What completion/complete gives for `params` ({ ref, argument: { name, value } }); an unknown tool, prompt or argument gives an empty list. */
export function complete(params) {
  const ref = isMap(params?.ref) ? params.ref : {};
  const name = typeof params?.argument?.name === 'string' ? params.argument.name : '';
  const typed = typeof params?.argument?.value === 'string' ? params.argument.value : '';
  let values = [];
  if (ref.type === 'ref/tool') {
    const tool = TOOLS.find((t) => t.name === ref.name);
    const arg = tool && findArg(tool.inputSchema, name);
    if (arg) values = valuesOf(name, arg);
  } else if (ref.type === 'ref/prompt') {
    const prompt = PROMPTS.find((p) => p.name === ref.name);
    const arg = prompt?.arguments.find((a) => a.name === name);
    if (arg) values = valuesOf(name, arg.schema ?? null);
  }
  return { completion: matching(values, typed) };
}
