// SPDX-License-Identifier: Apache-2.0
// The approvals MCP tool: read-only. tools.js lists this file as the tool approvals, at its order; the bin's
// --help and the README's tool table are built from help, flow and readme. See tools.js. Approving stays a
// person's command (portable-doc approve --by); this tool has no way to record one.

import { approvalProblems, approvalState } from '../../cli/approval.js';
import { MAX_OUTLINE_DOCS, named } from '../outline-sets.js';
import { DOC, LOCAL, result } from '../tool-kit.js';

export const order = 490;
export const help = 'read whether docs are approved, stale (changed since) or unapproved, and by whom; never approves';
export const flow = 'packages/cli/approval.js approvalState ─► { docs: [{ name, status, by, date, changed }] }';
export const readme = `| \`approvals\` | \`docs\` (1 to ${MAX_OUTLINE_DOCS} entries \`{ name, doc }\`) | \`{ docs: [{ name, status, by?, date?, changed? }] }\` sorted by name: \`status\` approved, stale or unapproved from the doc's \`meta.approval\` hash, as \`portable-doc approve --status --json\` lists the same docs written as files; \`by\` and \`date\` from the approval; a stale doc's \`changed\` says its content changed since (only a hash is kept, so not which blocks). Read-only: it cannot approve; a person records an approval with \`portable-doc approve <file> --by <name>\` |`;

export const schema = {
  annotations: LOCAL,
  description:
    `Read the approval status of 1 to ${MAX_OUTLINE_DOCS} PortableDocs, as portable-doc approve --status --json lists the same docs written as files named name. ` +
    'Gives { docs: [{ name, status, by, date, changed }] }, sorted by name: status approved when meta.approval\'s hash matches the content, stale when the content changed since (changed says so; ' +
    'only a hash is kept, so which blocks changed is not known), unapproved when there is none; by and date say who approved it and when. ' +
    'Use it to warn before editing an approved doc. This tool cannot approve anything: approval is a person\'s act, recorded with portable-doc approve <file> --by <name>. Nothing is read from disk or written.',
  inputSchema: {
    type: 'object',
    properties: {
      docs: {
        type: 'array',
        minItems: 1,
        maxItems: MAX_OUTLINE_DOCS,
        items: {
          type: 'object',
          properties: { name: { type: 'string', minLength: 1, description: 'The doc\'s path in the folder, such as policies/leave.json' }, doc: DOC },
          required: ['name', 'doc'],
          additionalProperties: false,
        },
        description: 'The docs to read, each under its path',
      },
    },
    required: ['docs'],
    additionalProperties: false,
  },
};

export function handler(args, size) {
  const docs = named(args.docs, size).map(({ name, doc }) => {
    const { state, approval } = approvalState(doc);
    const row = { name, status: state, ...(approval ? { by: approval.by, date: approval.date } : {}) };
    if (state === 'stale') row.changed = approvalProblems(doc)[0].message;
    return row;
  });
  return result({ docs }, false, 'approvals');
}
