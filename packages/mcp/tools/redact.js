// SPDX-License-Identifier: Apache-2.0
// The redact MCP tool. tools.js lists this file as the tool redact, at its order; the bin's --help
// and the README's tool table are built from help, flow and readme. See tools.js.

import { KINDS, redact } from '../../cli/redact-core.js';
import { DOC, LOCAL, bad, checkDoc, result } from '../tool-kit.js';

export const order = 450;
export const help = 'take emails, phone numbers, keys and tokens, internal hosts and private blocks out of a doc, as portable-doc redact does';
export const flow = 'packages/cli/redact-core.js redact on a copy ─► { doc, findings }';
export const readme = `| \`redact\` | \`doc\`, optional \`keep\` (kinds to leave in: ${KINDS.join(', ')}), optional \`allow\` (strings never redacted, as portable-doc.json's redact.allow) | \`{ doc, findings: [{ path, kind, length }] }\`: the doc with each email, phone number, key or token and internal host in text, code and link addresses replaced by \`[redacted <kind>]\` (marks kept), blocks whose role is private or with meta.private true removed and links to them or to internal hosts made plain text; \`length\` the characters taken out, never the text; the same function as portable-doc redact, on a copy |`;

export const schema = {
  annotations: LOCAL,
  description:
    'Take what should not be published out of a PortableDoc, on a copy: email addresses, phone numbers (+ and 8 to 15 digits, or (555) 123-4567), keys and tokens (AWS, GitHub, GitLab, Slack, Stripe, Google and npm prefixes, JWTs, and in code long hex or high-entropy base64 strings), ' +
    'internal hosts (file: addresses and the hosts lint link-local names) in text, code and link addresses, and blocks whose role is private or with meta.private true. ' +
    'Gives { doc, findings: [{ path, kind, length }] }: each finding replaced by [redacted <kind>] with its marks kept, private blocks removed, links to them or to internal hosts made plain text; path is the JSON pointer of what was found, length the characters taken out, never the text. The same function as portable-doc redact.',
  inputSchema: {
    type: 'object',
    properties: {
      doc: DOC,
      keep: { type: 'array', items: { enum: KINDS }, uniqueItems: true, description: 'Kinds to leave in: email, phone, secret, host or private' },
      allow: { type: 'array', items: { type: 'string', minLength: 1 }, description: 'Strings never redacted, case aside, such as a press address; as portable-doc.json\'s redact.allow' },
    },
    required: ['doc'],
    additionalProperties: false,
  },
};

export function handler(args, size) {
  const { doc, keep, allow } = args;
  checkDoc(doc, size);
  if (keep !== undefined && !(Array.isArray(keep) && keep.every((k) => KINDS.includes(k)))) throw bad(`keep must be a list of ${KINDS.join(', ')}`);
  if (allow !== undefined && !(Array.isArray(allow) && allow.every((s) => typeof s === 'string' && s !== ''))) throw bad('allow must be a list of non-empty strings');
  return result(redact(doc, { keep, allow }), false, 'redact');
}
