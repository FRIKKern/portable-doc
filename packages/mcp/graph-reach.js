// SPDX-License-Identifier: Apache-2.0
// The graph tool's from and max_depth: each doc's click depth and shortest path from a start doc,
// walked by portable-doc graph --from's own reach over the graph's edges, as --from --max-depth --json gives them.

import { ErrorCode, McpError } from '@modelcontextprotocol/sdk/types.js';
import { reach } from '../cli/commands/graph.js';
import { named } from './graph.js';

// The most clicks max_depth takes: a click count, not the format's block depth.
export const MAX_CLICKS = 20;

const bad = (message) => new McpError(ErrorCode.InvalidParams, message);

/** The graph tool's schema with from and max_depth added. */
export function withReach(tool) {
  return {
    ...tool,
    description:
      `${tool.description} from, one name, adds reach: { depths: [{ name, depth, path }], unreachable: [name], too_deep: [name] }: breadth-first over the same edges, each doc the start reaches with its click depth (the start 0) and shortest path (the names from the start), ` +
      `the docs no path reaches, and with max_depth (1 to ${MAX_CLICKS}) the docs more than that many clicks from it, as portable-doc graph --from --max-depth --json; from with to or orphans: true is InvalidParams.`,
    inputSchema: {
      ...tool.inputSchema,
      properties: {
        ...tool.inputSchema.properties,
        from: { type: 'string', minLength: 1, description: 'One name: the start doc; adds reach, each doc\'s click depth and shortest path from it, as portable-doc graph --from' },
        max_depth: { type: 'integer', minimum: 1, maximum: MAX_CLICKS, description: `With from, the most clicks a doc may be from the start (1 to ${MAX_CLICKS}); the docs past it are listed in reach.too_deep, as portable-doc graph --max-depth` },
      },
    },
  };
}

/** The graph reply `map(args)` gives, with reach added when args has from. */
export function reachReply(args, map) {
  const hasDepth = Object.hasOwn(args, 'max_depth');
  if (hasDepth && !(Number.isInteger(args.max_depth) && args.max_depth >= 1 && args.max_depth <= MAX_CLICKS)) throw bad(`max_depth must be a whole number from 1 to ${MAX_CLICKS}`);
  if (!Object.hasOwn(args, 'from')) return map(args);
  if (Object.hasOwn(args, 'to')) throw bad('from cannot be used with to');
  if (args.orphans === true) throw bad('from cannot be used with orphans: true');
  const reply = map(args);
  const names = args.docs.map((d) => d.name);
  const start = named(names, args.from, 'from');
  const depths = reach(start, reply.edges).map((r) => ({ name: r.file, depth: r.depth, path: r.path }));
  const reached = new Set(depths.map((r) => r.name));
  const unreachable = names.filter((n) => !reached.has(n));
  const tooDeep = hasDepth ? depths.filter((r) => r.depth > args.max_depth).map((r) => r.name) : [];
  return { ...reply, reach: { depths, unreachable, too_deep: tooDeep } };
}
