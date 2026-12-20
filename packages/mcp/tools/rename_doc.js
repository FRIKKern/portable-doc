// SPDX-License-Identifier: Apache-2.0
// The rename_doc MCP tool. tools.js lists this file as the tool rename_doc, at its order; the bin's --help
// and the README's tool table are built from help, flow and readme. See tools.js.

import path from 'node:path';
import { validate } from '@portable-doc/validate';
import { rewriteLinks } from '../../cli/commands/rename.js';
import { retitle } from '../../cli/rename-title.js';
import { isName, named } from '../graph.js';
import { clip } from '../../cli/doc-section.js';
import { DOC, LOCAL, bad, checkDoc, isMap, result } from '../tool-kit.js';

export const MIN_RENAME_DOCS = 2;
export const MAX_RENAME_DOCS = 200;

export const order = 245;
export const help = 'rename one of the docs sent and rewrite every link and file-name wikilink to it';
export const flow = 'rename_doc.js ─► packages/cli/commands/rename.js rewriteLinks on copies ─► { docs, changed }';
export const readme = `| \`rename_doc\` | \`docs\` (${MIN_RENAME_DOCS} to ${MAX_RENAME_DOCS} entries \`{ name, doc }\`, \`name\` a relative \`.json\` path such as \`guide/setup.json\`), \`from\` (one name), \`to\` (the new name), \`title\` (its new title), at least one of \`to\` and \`title\` | \`{ docs: [{ name, doc }], changed: [{ name, path, from, to }] }\`, as \`portable-doc rename --json\` moves the same docs written as files named \`name\`, on copies and never on disk: the \`from\` entry renamed \`to\`, in its place, and in every doc each relative address to it rewritten (its \`#fragment\` kept, the path made relative to the linking doc) and each \`[[wikilink]]\` naming it by file name (one by title is left), and the renamed doc's own relative addresses so they name the same docs from its new folder; \`title\` sets the doc's title (and its first h1 when that reads the old title) and rewrites each \`[[Old title]]\` wikilink that names it, one with a \`#heading\` or alias words too, keeping the heading and any stored alias. Plain links display the new title. Markdown import treats words identical to the target as a plain link; \`changed\` lists each one, \`name\` the linking doc's name after the rename, \`path\` the JSON pointer of its block; a \`from\` that names no doc sent, a \`to\` already taken, a \`title\` another doc has as its title or file name, neither \`to\` nor \`title\`, or a name that is not a relative \`.json\` path is \`InvalidParams\` naming it; a doc that would not validate after the change is a tool error with its \`errors\`, and nothing is renamed |`;

const quoted = (s) => JSON.stringify(clip(s));

export const schema = {
  annotations: LOCAL,
  description:
    `Rename one of ${MIN_RENAME_DOCS} to ${MAX_RENAME_DOCS} PortableDocs, each sent as { name, doc } (name a relative .json path such as guide/setup.json), and rewrite every link to it, as portable-doc rename does for the same docs as files, without touching disk. ` +
    'Each relative address to from (./setup.json#ports, ../guide/setup.json) is rewritten to name to from the linking doc, its #fragment kept, and each [[wikilink]] naming it by file name gets the new file name; one by title is left. The renamed doc\'s own relative addresses are rewritten so they still name the same docs. ' +
    'With title (beside to or instead of it), the doc gets that title, and its first h1 too when it read the old title, and each [[Old title]], [[Old title#Heading]] or [[Old title|words]] that names it becomes [[New title]], keeping its #Heading and any stored alias. Plain links display the new title. Markdown import treats words identical to the target as a plain link. ' +
    'Gives { docs: [{ name, doc }], changed: [{ name, path, from, to }] }: every doc in order, the renamed one under to; changed each rewritten link, name the linking doc\'s name after the rename, path its block\'s JSON pointer. ' +
    'A from that names no doc sent, a to that is taken, a title another doc has as its title or file name, neither to nor title, or a name that is not a relative .json path is InvalidParams; a doc that would not validate after the change is a tool error with its errors.',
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
      to: { type: 'string', minLength: 1, description: 'Its new name, a relative .json path no doc sent has; leave it out to keep the name' },
      title: { type: 'string', minLength: 1, description: 'Its new title, which no other doc sent has as its title or file name; each [[Old title]] wikilink to it is rewritten' },
    },
    required: ['docs', 'from'],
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
  const { title } = args;
  if (args.to === undefined && title === undefined) throw bad('give to (a new name), title (a new title) or both');
  if (title !== undefined && (typeof title !== 'string' || title.trim() === '')) throw bad('title must be a string with words');
  if (args.to !== undefined && (typeof args.to !== 'string' || !isName(args.to))) throw bad(`to ${typeof args.to === 'string' ? quoted(args.to) : 'must be a string and'} is not a relative .json path such as guide/install.json`);
  const to = args.to ?? from;
  if (args.to !== undefined && names.includes(to)) throw bad(`to ${quoted(to)} is already the name of a doc sent; rename does not overwrite it`);

  // Names stand for files in one folder; the CLI's rewrite works on the copies, so the docs sent are left as they were.
  const fileOf = (name) => path.resolve(name);
  const nameOf = new Map([...names.map((n) => [fileOf(n), n]), [fileOf(to), to]]);
  const copies = docs.map(({ name, doc }) => ({ file: fileOf(name), doc: structuredClone(doc) }));
  const edits = to === from ? [] : rewriteLinks(copies, fileOf(from), fileOf(to));
  const changed = edits.flatMap((e) => e.places.map((p) => ({ name: nameOf.get(e.after), ...p })));
  const after = names.map((n) => (n === from ? to : n));
  // The title after the move: the move left [[Old title]] links, and they resolve by the names after it.
  if (title !== undefined) {
    const titled = retitle(after.map((name, i) => ({ name, doc: copies[i].doc })), names.indexOf(from), title);
    if (titled.bare) throw bad(`from ${quoted(from)} is a bare list of blocks, which has no title to set`);
    if (titled.taken) throw bad(`title ${quoted(title)} is already the title or file name of ${quoted(titled.taken)}, so [[${clip(title.trim())}]] would not name ${quoted(from)}`);
    for (const p of titled.places) changed.push(p);
  }
  const touched = new Set([...changed.map((c) => c.name), ...(title === undefined ? [] : [to])]);
  for (const name of after.filter((n) => touched.has(n))) {
    const checked = validate(copies[after.indexOf(name)].doc);
    if (!checked.ok) return result({ error: `${name} would not validate after the rename, so nothing was renamed; explain turns the errors into words`, name, errors: checked.errors, ...(checked.more ? { more: checked.more } : {}) }, true, 'rename_doc');
  }
  return result({ docs: copies.map((c, i) => ({ name: after[i], doc: c.doc })), changed }, false, 'rename_doc');
}
