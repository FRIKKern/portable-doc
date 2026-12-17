// SPDX-License-Identifier: Apache-2.0
// What the tool files in tools/ share: the doc schema, the annotations, the argument checks
// and the reply envelope. A tool file imports what it needs from here; tools.js does the rest.

import { MAX_VALUE_DEPTH } from '@portable-doc/validate';
import { ErrorCode, McpError } from '@modelcontextprotocol/sdk/types.js';
import { MAX_ARGS_DEPTH, MAX_NODES, measure } from './limits.js';
import { clip } from '../cli/doc-section.js';
import { MAX_MESSAGE_BYTES, MAX_REPLY_BYTES } from './stdio.js';
import { VIEWS } from './diff-ids.js';

export const DOC = { description: 'A PortableDoc: an object with a blocks array, or a blocks array', type: ['object', 'array'] };
// Nothing is stored: every tool returns a new value. Only render reaches out, to BARKPARK_URL for html.
export const LOCAL = { readOnlyHint: true, idempotentHint: true, openWorldHint: false };
export const NETWORK = { ...LOCAL, openWorldHint: true };

export const VALIDATE_DOC = { description: 'Any JSON value. Invalid PortableDoc shapes are returned as validator diagnostics.' };

// Why a tool call failed, by code, so an agent branches on the code and not on the words. Every
// InvalidParams error carries one as data.code, and every tool error result as error.code; the
// MCP README's error table is written from this one (readme.mjs).
export const ERROR_CODES = Object.freeze({
  not_a_doc: 'a doc argument is not an object with a blocks array, or a blocks array',
  too_large: 'an argument or the reply is over a size limit: the bytes one MCP message carries, the JSON values, or the steps of an explain error path (a pointer, not a doc, so not too_deep)',
  too_deep: 'an argument nests deeper than MAX_VALUE_DEPTH (1000) JSON levels; for a doc, the reason validate gives too',
  too_many: 'a list holds more entries than the tool takes',
  time_limit: 'matching took longer than its time limit and was stopped',
  work_limit: 'the work meter stopped the call; today an import that runs out cuts its text instead and says so in notices',
  unknown_format: 'a format the tool does not read or write',
  unknown_name: 'a tool, block type or other name the call gives is not there',
  bad_argument: 'any other argument the tool cannot take',
});

/** `code` when ERROR_CODES has it; throws otherwise, so a tool cannot send a code the table lacks. */
export function errorCode(code) {
  if (!Object.hasOwn(ERROR_CODES, code)) throw new Error(`no tool error code ${JSON.stringify(code)} in ERROR_CODES`);
  return code;
}

/** An InvalidParams error carrying `code` (bad_argument unless given) as its data.code. */
export const bad = (message, code = 'bad_argument') => new McpError(ErrorCode.InvalidParams, message, { code: errorCode(code) });
export const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
export const argumentText = (value) => (Array.isArray(value) ? '[array]' : isMap(value) ? '[object Object]' : String(value));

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
  if (!Array.isArray(doc) && !(isMap(doc) && Array.isArray(doc.blocks))) throw bad(`${name} must be an object with a blocks array, or a blocks array, got ${held(doc)}`, 'not_a_doc');
  checkDepth(size);
  if (overBytes(doc, MAX_MESSAGE_BYTES)) throw bad(`${name} is over ${MAX_MESSAGE_BYTES} bytes as JSON, more than one MCP message carries; send a smaller doc`, 'too_large');
}

export function checkDepth(size) {
  if (size.over === 'depth') throw bad(`values nest deeper than MAX_VALUE_DEPTH (${MAX_VALUE_DEPTH}) JSON levels; the arguments object around them adds one level, ${MAX_ARGS_DEPTH} in all; validate answers too_deep with the path`, 'too_deep');
}

// The diff and apply_ops view: rows unless set; anything else is InvalidParams naming the four.
export function viewOf(args) {
  if (!Object.hasOwn(args, 'view')) return 'rows';
  if (!VIEWS.includes(args.view)) throw bad(`view must be one of ${VIEWS.join(', ')}, not ${show(args.view)}`);
  return args.view;
}

export function checkDecoded(args) {
  const over = measure(args, { strings: true }).over;
  if (over === 'nodes') throw bad(`a table edit reads the JSON inside strings, and with it the arguments hold more than ${MAX_NODES} JSON values`, 'too_large');
  if (over === 'depth') throw bad(`a table edit reads the JSON inside strings, and with it the arguments nest deeper than ${MAX_ARGS_DEPTH} JSON levels`, 'too_deep');
}

// An MCP stdio client reads at most 10 MiB per message (the SDK's default buffer, which also
// holds the start of the next chunk), so a reply stays under MAX_REPLY_BYTES, measured on the
// serialized reply. content always carries the full JSON, because many clients read only
// content. structuredContent repeats it when both copies fit; when only one fits, the reply is
// the compact JSON text alone. A reply that does not fit once is a tool error.
export { MAX_REPLY_BYTES } from './stdio.js';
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
  return toolError('too_large', `the ${tool} reply would be ${bytes} bytes, over the ${MAX_REPLY_BYTES} one reply may carry; send fewer or smaller blocks`);
};

/** A tool error result: { error: { code, message } } as structuredContent, and as JSON text in content. */
export function toolError(code, message) {
  const error = { error: { code: errorCode(code), message } };
  return { content: [{ type: 'text', text: JSON.stringify(error, null, 2) }], structuredContent: error, isError: true };
}
