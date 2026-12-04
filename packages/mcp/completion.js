// SPDX-License-Identifier: Apache-2.0
// completion/complete: the values a tool or prompt argument takes, offered as a client types them.
// Nothing is listed by hand. A tool argument's values are the enum its inputSchema already holds,
// built from the server's own tables (render's formats, import's formats, lint's rules, the
// profiles, diff's views, validate's codes), so a new format or rule completes with no edit here.
// The one argument the schemas leave open that the server still knows is blocks' type: the block
// types and aliases of the spec. MCP names a prompt with ref/prompt; a tool is ref/tool, with its
// name, as the server's own extension. An unknown ref, tool, prompt or argument gives an empty list.

import { CompleteRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import { listTypes } from '../cli/commands/types.js';
import { PROMPTS } from './prompts.js';
import { TOOLS } from './tools.js';

/** The most values one reply offers; total and hasMore say how many more matched. */
export const MAX_VALUES = 100;

// The request as the server reads it: any ref, so ref/tool reaches the handler (the SDK's own
// schema knows only ref/prompt and ref/resource).
export const CompleteCall = CompleteRequestSchema.pick({ method: true }).loose();

// The open arguments, each tool's own, whose values the server knows.
const OPEN = {
  blocks: {
    type: () => {
      const { blocks, aliases } = listTypes();
      return blocks.map((b) => b.type).concat(aliases.map((a) => a.type));
    },
  },
};

const isMap = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

/** Every enum value of a property named `name` anywhere in `schema`, nested ones too (explain's errors[].code), in schema order, once each. */
export function enumOf(schema, name, out = new Set()) {
  if (!isMap(schema)) return out;
  const own = isMap(schema.properties) && Object.hasOwn(schema.properties, name) ? schema.properties[name] : null;
  if (own) for (const v of valuesOf(own)) out.add(v);
  const subs = [schema.items, schema.additionalProperties].concat(isMap(schema.properties) ? Object.values(schema.properties) : [], schema.anyOf ?? [], schema.oneOf ?? [], schema.allOf ?? []);
  for (const sub of subs) enumOf(sub, name, out);
  return out;
}

// One property's own values: its enum, or its items' enum for a list (lint's only and ignore).
function valuesOf(prop) {
  const list = Array.isArray(prop.enum) ? prop.enum : isMap(prop.items) && Array.isArray(prop.items.enum) ? prop.items.enum : [];
  return list.filter((v) => typeof v === 'string');
}

/** The values that start with `typed`, ignoring case: one equal to it first, then those that start with it in its own case, then the rest, each group in table order; at most MAX_VALUES, with total and hasMore. */
export function matches(values, typed = '') {
  const low = typed.toLowerCase();
  const rank = (v) => (v.toLowerCase() === low ? 0 : v.startsWith(typed) ? 1 : 2);
  const found = [...new Set(values)].filter((v) => v.toLowerCase().startsWith(low))
    .map((v, i) => ({ v, i, r: rank(v) }))
    .sort((a, b) => a.r - b.r || a.i - b.i)
    .map((m) => m.v);
  return { values: found.slice(0, MAX_VALUES), total: found.length, hasMore: found.length > MAX_VALUES };
}

/** The values the server knows for one argument of a tool or prompt; [] when it knows none. */
export function argumentValues(ref, name) {
  if (!isMap(ref) || typeof ref.name !== 'string' || typeof name !== 'string') return [];
  if (ref.type === 'ref/tool') {
    const tool = TOOLS.find((t) => t.name === ref.name);
    if (!tool) return [];
    const open = Object.hasOwn(OPEN, ref.name) && Object.hasOwn(OPEN[ref.name], name) ? OPEN[ref.name][name]() : [];
    return [...enumOf(tool.inputSchema, name)].concat(open);
  }
  if (ref.type === 'ref/prompt') {
    const arg = PROMPTS.find((p) => p.name === ref.name)?.arguments.find((a) => a.name === name);
    return arg ? valuesOf(arg) : [];
  }
  return [];
}

/** The completion/complete reply: { completion: { values, total, hasMore } }. */
export function complete(params) {
  const p = isMap(params) ? params : {};
  const arg = isMap(p.argument) ? p.argument : {};
  const typed = typeof arg.value === 'string' ? arg.value : '';
  return { completion: matches(argumentValues(p.ref, arg.name), typed) };
}
