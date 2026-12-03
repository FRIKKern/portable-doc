// SPDX-License-Identifier: Apache-2.0
// The graph tool's from and max_depth: each doc's click depth and shortest path from a start doc,
// breadth-first over the graph's edges, as portable-doc graph --from --max-depth --json walks them.

import { ErrorCode, McpError } from '@modelcontextprotocol/sdk/types.js';
import { named } from './graph.js';

export const MAX_REACH_DEPTH = 20;

const bad = (message) => new McpError(ErrorCode.InvalidParams, message);

/** The graph tool's schema with from and max_depth added. */
export function withReach(tool) {
  return {
    ...tool,
    description:
      `${tool.description} from, one name, adds reach: { depths: [{ name, depth, path }], unreachable: [name], too_deep: [name] }: breadth-first over the same edges, each doc the start reaches with its click depth (the start 0) and shortest path (the names from the start), ` +
      `the docs no path reaches, and with max_depth (1 to ${MAX_REACH_DEPTH}) the docs more than that many clicks deep, as portable-doc graph --from --max-depth --json; from with to or orphans: true is InvalidParams.`,
    inputSchema: {
      ...tool.inputSchema,
      properties: {
        ...tool.inputSchema.properties,
        from: { type: 'string', minLength: 1, description: 'One name: the start doc; adds reach, each doc\'s click depth and shortest path from it, as portable-doc graph --from' },
        max_depth: { type: 'integer', minimum: 1, maximum: MAX_REACH_DEPTH, description: `With from, the most clicks a doc may be from the start (1 to ${MAX_REACH_DEPTH}); the docs deeper are listed in reach.too_deep, as portable-doc graph --max-depth` },
      },
    },
  };
}

/** Breadth-first from `start` over `edges`: [{ name, depth, path }] in the order reached, path the names from start to name. */
export function reach(start, edges) {
  const next = new Map();
  for (const e of edges) {
    if (!next.has(e.from)) next.set(e.from, []);
    next.get(e.from).push(e.to);
  }
  const depths = [{ name: start, depth: 0, path: [start] }];
  const seen = new Set([start]);
  for (const row of depths) {
    for (const to of next.get(row.name) ?? []) {
      if (seen.has(to)) continue;
      seen.add(to);
      depths.push({ name: to, depth: row.depth + 1, path: [...row.path, to] });
    }
  }
  return depths;
}

/** The graph reply `map(args)` gives, with reach added when args has from. */
export function reachReply(args, map) {
  const hasFrom = Object.hasOwn(args, 'from');
  const hasDepth = Object.hasOwn(args, 'max_depth');
  if (hasDepth && !(Number.isInteger(args.max_depth) && args.max_depth >= 1 && args.max_depth <= MAX_REACH_DEPTH)) throw bad(`max_depth must be a whole number from 1 to ${MAX_REACH_DEPTH}`);
  if (!hasFrom) return map(args);
  if (Object.hasOwn(args, 'to')) throw bad('from cannot be used with to');
  if (args.orphans === true) throw bad('from cannot be used with orphans: true');
  const { from, max_depth: maxDepth, ...rest } = args;
  const reply = map(rest);
  const names = args.docs.map((d) => d.name);
  const start = named(names, from, 'from');
  const depths = reach(start, reply.edges);
  const reached = new Set(depths.map((r) => r.name));
  const unreachable = names.filter((n) => !reached.has(n));
  const too_deep = hasDepth ? depths.filter((r) => r.depth > maxDepth).map((r) => r.name) : [];
  return { ...reply, reach: { depths, unreachable, too_deep } };
}
