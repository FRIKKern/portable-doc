// SPDX-License-Identifier: Apache-2.0
// The rename_doc MCP tool. tools.js lists this file as the tool rename_doc, at its order; the bin's --help
// and the README's tool table are built from help, flow and readme. See tools.js.

import path from 'node:path';
import { validate } from '@portable-doc/validate';
import { rewriteLinks } from '../../cli/commands/rename.js';
import { isName, named } from '../graph.js';
import { clip } from '../section.js';
import { DOC, LOCAL, bad, checkDoc, isMap, result } from '../tool-kit.js';

export const MIN_RENAME_DOCS = 2;
export const MAX_RENAME_DOCS = 200;

export const order = 245;
export const help = 'rename one of the docs sent and rewrite every link and file-name wikilink to it';
export const flow = 'rename_doc.js ─► packages/cli/commands/rename.js rewriteLinks on copies ─► { docs, changed }';
export const readme = `| \`rename_doc\` | \`docs\` (${MIN_RENAME_DOCS} to ${MAX_RENAME_DOCS} entries \`{ name, doc }\`, \`name\` a relative \`.json\` path such as \`guide/setup.json\`), \`from\` (one name), \`to\` (the new name) | \`{ docs: [{ name, doc }], changed: [{ name, path, from, to }] }\`, as \`portable-doc rename --json\` moves the same docs written as files named \`name\`, on copies and never on disk: the \`from\` entry renamed \`to\`, in its place, and in every doc each relative address to it rewritten (its \`#fragment\` kept, the path made relative to the linking doc) and each \`[[wikilink]]\` naming it by file name (one by title is left), and the renamed doc's own relative addresses so they name the same docs from its new folder; \`changed\` lists each one, \`name\` the linking doc's name after the rename, \`path\` the JSON pointer of its block; a \`from\` that names no doc sent, a \`to\` already taken, or a name that is not a relative \`.json\` path is \`InvalidParams\` naming it; a doc that would not validate after the change is a tool error with its \`errors\`, and nothing is renamed |`;

const quoted = (s) => JSON.stringify(clip(s));

export const schema = {
  annotations: LOCAL,
  description:
    `Rename one of ${MIN_RENAME_DOCS} to ${MAX_RENAME_DOCS} PortableDocs, each sent as { name, doc } (name a relative .json path such as guide/setup.json), and rewrite every link to it, as portable-doc rename does for the same docs as files, without touching disk. ` +
    'Each relative address to from (./setup.json#ports, ../guide/setup.json) is rewritten to name to from the linking doc, its #fragment kept, and each [[wikilink]] naming it by file name gets the new file name; one by title is left. The renamed doc\'s own relative addresses are rewritten so they still name the same docs. ' +
    'Gives { docs: [{ name, doc }], changed: [{ name, path, from, to }] }: every doc in order, the renamed one under to; changed each rewritten link, name the linking doc\'s name after the rename, path its block\'s JSON pointer. ' +
    'A from that names no doc sent, a to that is taken, or a name that is not a relative .json path is InvalidParams; a doc that would not validate after the change is a tool error with its errors.',
  inputSchema: {
    type: 'object',
    properties: {
      docs: {
        type: 'array',
        minItems: MIN_RENAME_DOCS,
        maxItems: MAX_RENAME_DOCS,
        items: {
          type: 'object',
          properties: { name: { type: 'string', minLength: 1, description: 'The doc\'s relative file name, such as guide/setup.json; links resolve against it' }, doc: DOC },
          required: ['name', 'doc'],
          additionalProperties: false,
        },
        description: 'The docs that may link to the one renamed, that one too, in order',
      },
      from: { type: 'string', minLength: 1, description: 'The name of the doc to rename' },
      to: { type: 'string', minLength: 1, description: 'Its new name, a relative .json path no doc sent has' },
    },
    required: ['docs', 'from', 'to'],
    additionalProperties: false,
  },
};

export function handler(args, size) {
  const { docs } = args;
  if (!Array.isArray(docs) || docs.length < MIN_RENAME_DOCS || docs.length > MAX_RENAME_DOCS) throw bad(`docs must be an array of ${MIN_RENAME_DOCS} to ${MAX_RENAME_DOCS} { name, doc } entries`);
  const names = [];
  docs.forEach((entry, i) => {
    if (!isMap(entry)) throw bad(`docs[${i}] must be an object { name, doc }`);
    for (const key of Object.keys(entry)) if (key !== 'name' && key !== 'doc') throw bad(`docs[${i}] takes no key ${quoted(key)}; it takes name, doc`);
    if (typeof entry.name !== 'string' || !isName(entry.name)) throw bad(`docs[${i}].name ${typeof entry.name === 'string' ? quoted(entry.name) : 'must be a string and'} is not a relative .json path such as guide/setup.json`);
    if (names.includes(entry.name)) throw bad(`docs[${i}].name ${quoted(entry.name)} is already the name of an earlier doc; give each doc its own name`);
    names.push(entry.name);
    checkDoc(entry.doc, size, `docs[${i}].doc`);
  });
  const from = named(names, args.from, 'from');
  if (typeof args.to !== 'string' || !isName(args.to)) throw bad(`to ${typeof args.to === 'string' ? quoted(args.to) : 'must be a string and'} is not a relative .json path such as guide/install.json`);
  const to = args.to;
  if (names.includes(to)) throw bad(`to ${quoted(to)} is already the name of a doc sent; rename does not overwrite it`);

  // Names stand for files in one folder; the CLI's rewrite works on the copies, so the docs sent are left as they were.
  const fileOf = (name) => path.resolve(name);
  const nameOf = new Map([...names.map((n) => [fileOf(n), n]), [fileOf(to), to]]);
  const copies = docs.map(({ name, doc }) => ({ file: fileOf(name), doc: structuredClone(doc) }));
  const edits = rewriteLinks(copies, fileOf(from), fileOf(to));
  for (const e of edits.filter((x) => x.places.length > 0)) {
    const checked = validate(e.doc);
    if (!checked.ok) {
      const name = nameOf.get(e.after);
      return result({ error: `${name} would not validate after the rename, so nothing was renamed; explain turns the errors into words`, name, errors: checked.errors, ...(checked.more ? { more: checked.more } : {}) }, true, 'rename_doc');
    }
  }
  const changed = edits.flatMap((e) => e.places.map((p) => ({ name: nameOf.get(e.after), ...p })));
  return result({ docs: copies.map((c, i) => ({ name: names[i] === from ? to : names[i], doc: c.doc })), changed }, false, 'rename_doc');
}
