// SPDX-License-Identifier: Apache-2.0
// The approvals MCP tool. tools.js lists this file as the tool approvals, at its order; the bin's --help
// and the README's tool table are built from help, flow and readme. See tools.js. It reads approvals and
// never records one: approving stays `portable-doc approve`, run by a person.

import path from 'node:path';
import { approvalState } from '../../cli/approval.js';
import { MAX_DOCS } from '../../cli/index-file.js';
import { DOC, LOCAL, bad, checkDoc, isMap, result } from '../tool-kit.js';

// What a stale doc's row says changed: the approval keeps only a hash of the approved text, so which blocks differ is not known.
export const CHANGED = 'the content differs from the approved text; the approval keeps only its hash, so which blocks changed is not known';

export const order = 453;
export const help = 'list the docs sent as approved, stale or unapproved, as approve --status does; it cannot approve';
export const flow = 'packages/cli/approval.js approvalState ─► { docs: [{ name, status, by, date }] }';
export const readme = `| \`approvals\` | \`docs\` (1 to ${MAX_DOCS.toLocaleString('en')} \`{ name, doc }\`) | \`{ docs: [{ name, status, by, date, changed }] }\` in the order sent: \`status\` what \`portable-doc approve --status\` lists (\`approved\`, \`stale\` when the content changed since, \`unapproved\`), \`by\` and \`date\` from \`meta.approval\` when it holds one, \`changed\` on a stale doc saying the content changed (the hash alone cannot name blocks); read only: it has no way to approve, which stays \`portable-doc approve\` run by a person; a bad entry or a name used twice is \`InvalidParams\` naming it |`;

export const schema = {
  annotations: LOCAL,
  description:
    'Read the approval status of each doc sent, as portable-doc approve --status lists it for a folder holding them, so an agent knows which docs a person approved before it changes them and can warn first. ' +
    "A doc is approved when its meta.approval hash (a sha256 of its content, meta.approval left out, keys sorted) matches its content now, stale when it does not, and unapproved when it has no meta.approval with by, date and hash. " +
    'Gives { docs: [{ name, status, by, date, changed }] } in the order sent; by and date only when the doc holds an approval, changed only on a stale doc. ' +
    'The approval keeps only a hash, so a stale doc is reported as changed without naming blocks. ' +
    'This tool cannot approve anything: there is no approve action, and an agent must never approve on a person\'s behalf; a person records an approval with portable-doc approve <file> --by <name>.',
  inputSchema: {
    type: 'object',
    properties: {
      docs: {
        type: 'array',
        minItems: 1,
        maxItems: MAX_DOCS,
        description: 'The docs, as a folder would hold them: each its relative path and its doc',
        items: { type: 'object', properties: { name: { type: 'string', description: 'The relative path, such as policies/leave.json' }, doc: DOC }, required: ['name', 'doc'], additionalProperties: false },
      },
    },
    required: ['docs'],
    additionalProperties: false,
  },
};

const quoted = (s) => JSON.stringify(String(s).slice(0, 80));
// A name a folder could hold: a relative path such as policies/leave.json, no .. and no backslash.
const isName = (name) => typeof name === 'string' && name !== '' && !name.includes('\\') && !path.posix.isAbsolute(name) && path.posix.normalize(name) === name && !name.split('/').includes('..');

export function handler(args, size) {
  const { docs } = args;
  if (!Array.isArray(docs) || docs.length < 1 || docs.length > MAX_DOCS) throw bad(`docs must be an array of 1 to ${MAX_DOCS} { name, doc } entries`);
  const names = new Set();
  docs.forEach((entry, i) => {
    if (!isMap(entry)) throw bad(`docs[${i}] must be an object { name, doc }`);
    for (const key of Object.keys(entry)) if (key !== 'name' && key !== 'doc') throw bad(`docs[${i}] takes no key ${quoted(key)}; it takes name, doc`);
    if (!isName(entry.name)) throw bad(`docs[${i}].name must be a relative file name such as policies/leave.json`);
    if (names.has(entry.name)) throw bad(`docs[${i}].name ${quoted(entry.name)} is already the name of an earlier doc; give each doc its own name`);
    names.add(entry.name);
    checkDoc(entry.doc, size, `docs[${i}].doc`);
  });
  const rows = docs.map(({ name, doc }) => {
    const { state, approval } = approvalState(doc);
    return { name, status: state, ...(approval ? { by: approval.by, date: approval.date } : {}), ...(state === 'stale' ? { changed: CHANGED } : {}) };
  });
  return result({ docs: rows }, false, 'approvals');
}
