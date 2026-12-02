// SPDX-License-Identifier: Apache-2.0
// The validate MCP tool. tools.js lists this file as the tool validate, at its order; the bin's --help
// and the README's tool table are built from help, flow and readme. See tools.js.

import { MAX_ERRORS, validate } from '@portable-doc/validate';
import { explain } from '../explain.js';
import { VALIDATE_DOC, LOCAL, bad, result } from '../tool-kit.js';

export const order = 10;
export const help = 'check a doc against the spec';
export const flow = '@portable-doc/validate (packages/validate)';
export const readme = '| `validate` | `doc`, optional `explain` (a boolean) | `{ ok }` or `{ ok: false, errors: [{ code, path, message }] }`, at most `MAX_ERRORS` (1,000) errors, with `more` counting any left out; with `explain: true` a refused doc also gets `explanations`, the `explain` reply, in the same call |';

export const schema = {
  annotations: LOCAL,
  description: `Check a PortableDoc against the synced spec. Returns { ok: true } or { ok: false, errors: [{ code, path, message }] }, with at most ${MAX_ERRORS} errors and, when there were more, more: how many were left out. With explain: true, a refused doc also gets explanations: [{ code, path, where, text }], what the explain tool would give, in the same call.`,
  inputSchema: {
    type: 'object',
    properties: { doc: VALIDATE_DOC, explain: { type: 'boolean', default: false, description: 'true adds explanations to a refused doc, as the explain tool gives them' } },
    required: ['doc'],
    additionalProperties: false,
  },
};

export function handler(args) {
  if (Object.hasOwn(args, 'explain') && typeof args.explain !== 'boolean') throw bad('explain must be true or false');
  const checked = validate(args.doc);
  if (checked.ok || args.explain !== true) return result(checked, false, 'validate');
  return result({ ...checked, explanations: explain(checked.errors, args.doc) }, false, 'validate');
}
