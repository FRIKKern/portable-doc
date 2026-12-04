// SPDX-License-Identifier: Apache-2.0
// What the tool files in tools/ share: the doc schema, the annotations, the argument checks
// and the reply envelope. A tool file imports what it needs from here; tools.js does the rest.

import { MAX_VALUE_DEPTH } from '@portable-doc/validate';
import { ErrorCode, McpError } from '@modelcontextprotocol/sdk/types.js';
import { MAX_ARGS_DEPTH, MAX_NODES, measure } from './limits.js';
import { clip } from '../cli/doc-section.js';
import { MAX_MESSAGE_BYTES } from './stdio.js';
import { VIEWS } from './diff-ids.js';

export const DOC = { description: 'A PortableDoc: an object with a blocks array, or a blocks array', type: ['object', 'array'] };
// Nothing is stored: every tool returns a new value. Only render reaches out, to BARKPARK_URL for html.
export const LOCAL = { readOnlyHint: true, idempotentHint: true, openWorldHint: false };
export const NETWORK = { ...LOCAL, openWorldHint: true };

export const VALIDATE_DOC = { description: 'Any JSON value. Invalid PortableDoc shapes are returned as validator diagnostics.' };

export const bad = (message) => new McpError(ErrorCode.InvalidParams, message);
export const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);

// What a refused doc held, as validate's not_a_doc says it: a string is clipped like a name.
const show = (v) => (isMap(v) ? 'an object' : typeof v === 'string' ? JSON.stringify(clip(v)) : JSON.stringify(v));
const held = (doc) => (!isMap(doc) ? show(doc) : Object.hasOwn(doc, 'blocks') ? `blocks ${show(doc.blocks)}` : 'no blocks');

// At least how many bytes `value` takes as JSON, counted until it passes `limit`: its strings and
// keys with their quotes, one byte for each other value. Never a JSON.stringify, which a doc
// that shares one long string many times would make huge.
function overBytes(value, limit) {
  let bytes = 0;
  const stack = [value];
  while (stack.length) {
    const v = stack.pop();
    if (typeof v === 'string') bytes += Buffer.byteLength(v) + 2;
    else if (v !== null && typeof v === 'object') {
      for (const [key, child] of Object.entries(v)) {
        bytes += Array.isArray(v) ? 1 : Buffer.byteLength(key) + 4;
        stack.push(child);
      }
    } else bytes += 1;
    if (bytes > limit) return true;
  }
  return false;
}

/** Throws InvalidParams unless `doc` is a doc, the arguments (`size`, from measure) are not too deep and the doc is not over MAX_MESSAGE_BYTES. */
export function checkDoc(doc, size, name = 'doc') {
  if (!Array.isArray(doc) && !(isMap(doc) && Array.isArray(doc.blocks))) throw bad(`${name} must be an object with a blocks array, or a blocks array, got ${held(doc)}`);
  if (size.over === 'depth') throw bad(`the doc or ops nest deeper than MAX_VALUE_DEPTH (${MAX_VALUE_DEPTH}) JSON levels; the arguments object around them adds one level, ${MAX_ARGS_DEPTH} in all; validate answers too_deep with the path`);
  if (overBytes(doc, MAX_MESSAGE_BYTES)) throw bad(`${name} is over ${MAX_MESSAGE_BYTES} bytes as JSON, more than one MCP message carries; send a smaller doc`);
}

// The diff and apply_ops view: rows unless set; anything else is InvalidParams naming the four.
export function viewOf(args) {
  if (!Object.hasOwn(args, 'view')) return 'rows';
  if (!VIEWS.includes(args.view)) throw bad(`view must be one of ${VIEWS.join(', ')}, not ${show(args.view)}`);
  return args.view;
}

export function checkDecoded(args) {
  const over = measure(args, { strings: true }).over;
  if (over === 'nodes') throw bad(`a table edit reads the JSON inside strings, and with it the arguments hold more than ${MAX_NODES} JSON values`);
  if (over === 'depth') throw bad(`a table edit reads the JSON inside strings, and with it the arguments nest deeper than ${MAX_ARGS_DEPTH} JSON levels`);
}

// An MCP stdio client reads at most 10 MiB per message (the SDK's default buffer, which also
// holds the start of the next chunk), so a reply stays under MAX_REPLY_BYTES, measured on the
// serialized reply. content always carries the full JSON, because many clients read only
// content. structuredContent repeats it when both copies fit; when only one fits, the reply is
// the compact JSON text alone. A reply that does not fit once is a tool error.
export const MAX_REPLY_BYTES = 10 * 1024 * 1024 - 256 * 1024;
const ENVELOPE_BYTES = 1024;

const fits = (reply) => Buffer.byteLength(JSON.stringify(reply)) + ENVELOPE_BYTES <= MAX_REPLY_BYTES;
const flag = (isError) => (isError ? { isError: true } : {});

/** The tool reply for `value`, as content and, when it fits, structuredContent too. */
export const result = (value, isError = false, tool = 'tool') => {
  const both = { content: [{ type: 'text', text: JSON.stringify(value, null, 2) }], structuredContent: value, ...flag(isError) };
  if (fits(both)) return both;
  const once = { content: [{ type: 'text', text: JSON.stringify(value) }], ...flag(isError) };
  if (fits(once)) return once;
  const bytes = Buffer.byteLength(JSON.stringify(once)) + ENVELOPE_BYTES;
  const error = { error: `the ${tool} reply would be ${bytes} bytes, over the ${MAX_REPLY_BYTES} one reply may carry; send fewer or smaller blocks` };
  return { content: [{ type: 'text', text: JSON.stringify(error, null, 2) }], structuredContent: error, isError: true };
};
