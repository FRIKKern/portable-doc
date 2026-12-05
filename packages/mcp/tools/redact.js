// SPDX-License-Identifier: Apache-2.0
// The redact MCP tool. tools.js lists this file as the tool redact, at its order; the bin's --help
// and the README's tool table are built from help, flow and readme. See tools.js.

import { KINDS, RedactRefused, redactDoc } from '../../cli/commands/redact.js';
import { DOC, LOCAL, bad, checkDoc, result } from '../tool-kit.js';

export const order = 460;
export const help = 'take out emails, phone numbers, keys and tokens, internal hosts and private blocks before a doc goes out';
export const flow = 'packages/cli/commands/redact.js redactDoc on a copy ─► { doc, findings: [{ path, kind, length }] }';
export const readme = `| \`redact\` | \`doc\`, optional \`keep\` (kinds: ${KINDS.join(', ')}), \`allow\` (strings never redacted, as portable-doc.json's \`redact.allow\`) | \`{ doc, findings: [{ path, kind, length }] }\`, as \`portable-doc redact -o\` writes and \`--json\` lists, on a copy: each email, phone number, key or token, internal address and private block taken out, findings by JSON pointer, kind and length, never the text found |`;

const strings = (description) => ({ type: 'array', items: { type: 'string', minLength: 1 }, description });

export const schema = {
  annotations: LOCAL,
  description:
    'Take out what must not be published from a PortableDoc, as portable-doc redact -o does, on a copy: email addresses, phone numbers, keys and tokens (by their shapes, and long random hex or base64 in code), ' +
    'addresses only the writer\'s network reaches (as lint\'s link-local reads them), and blocks with role private or meta.private true (a heading so marked with the blocks under it). ' +
    'Each finding becomes [redacted <kind>], its marks kept; a link to a taken-out address or block becomes its words. Gives { doc, findings: [{ path, kind, length }] }, path the JSON pointer in the doc sent; never the text found.',
  inputSchema: {
    type: 'object',
    properties: {
      doc: DOC,
      keep: { type: 'array', items: { enum: KINDS }, uniqueItems: true, description: `Kinds to leave as they are, as portable-doc redact --keep: ${KINDS.slice(0, -1).join(', ')} or ${KINDS.at(-1)}` },
      allow: strings('Strings never redacted, such as a published press@example.com, as portable-doc.json\'s redact.allow'),
    },
    required: ['doc'],
    additionalProperties: false,
  },
};

export function handler(args, size) {
  checkDoc(args.doc, size);
  const keep = args.keep ?? [];
  if (!Array.isArray(keep) || !keep.every((k) => KINDS.includes(k))) throw bad(`keep must be a list of kinds: ${KINDS.join(', ')}`);
  const allow = args.allow ?? [];
  if (!Array.isArray(allow) || !allow.every((s) => typeof s === 'string' && s !== '')) throw bad('allow must be a list of strings, such as ["press@example.com"]');
  let redacted;
  try {
    redacted = redactDoc(args.doc, { keep, allow });
  } catch (error) {
    // checkDoc refuses a doc too deep already; this keeps the tool closed if the two limits ever part.
    if (error instanceof RedactRefused) throw bad(`doc: ${error.message}`, error.code);
    throw error;
  }
  return result(redacted, false, 'redact');
}
