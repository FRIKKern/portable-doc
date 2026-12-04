// SPDX-License-Identifier: Apache-2.0
// The tags MCP tool. tools.js lists this file as the tool tags, at its order; the bin's --help
// and the README's tool table are built from help, flow and readme. See tools.js.

import { validate } from '@portable-doc/validate';
import { retag, similar as similarGroups, tagRows } from '../../cli/commands/tags.js';
import { clip } from '../../cli/doc-section.js';
import { DOC, LOCAL, bad, checkDoc, isMap, result } from '../tool-kit.js';

export const MAX_TAGS_DOCS = 500;
export const OPS = ['rename', 'remove'];

export const order = 400;
export const help = 'list the tags across the docs sent with their counts, group near-duplicates, or rename or remove one everywhere';
export const flow = 'packages/cli/commands/tags.js tagRows, similar, retag on copies ─► { tags } | { groups } | { docs, changed }';
export const readme = `| \`tags\` | \`docs\` (1 to ${MAX_TAGS_DOCS} entries \`{ name, doc }\`), optional \`similar\` (true for the near-duplicate groups), optional \`op\` (\`rename\` with \`from\` and \`to\`, or \`remove\` with \`tag\`) | with no \`op\`, \`{ tags: [{ tag, count, names }] }\`: each tag in \`meta.tags\` and each \`#tag\` node or mark, \`count\` its uses and \`names\` the docs using it, most used first, a nested tag such as \`ops/oncall\` a tag of its own; with \`similar\`, \`{ groups: [{ uses, tags: [{ tag, count }] }] }\`, the tags that differ only by case, a plural s or a hyphen; with \`op\`, \`{ docs: [{ name, doc }], changed: [{ name, path, from, to }] }\`, every doc in order with the tag renamed or removed in \`meta.tags\` (a tag already there is not repeated) and in each \`#tag\` node or mark, nested tags too (renaming \`ops\` turns \`#ops/oncall\` into \`#operations/oncall\`), \`to\` null for a removal; on copies, never on disk; a doc that would not validate after the change is a tool error with its \`errors\`, and nothing is changed; a \`docs\` entry that is not a doc, a name used twice or a tag starting with # is \`InvalidParams\` naming it |`;

const quoted = (s) => JSON.stringify(clip(s));
const TAG = { type: 'string', minLength: 1 };

export const schema = {
  annotations: LOCAL,
  description:
    `List the tags across 1 to ${MAX_TAGS_DOCS} PortableDocs, each sent as { name, doc }, or rename or remove one in all of them, without touching disk. ` +
    'Tags are the strings in meta.tags and the #tag nodes or marks in the text; a nested tag such as ops/oncall is a tag of its own. ' +
    'With no op, gives { tags: [{ tag, count, names }] }: count the uses, names the docs using it, most used first. With similar true, gives { groups: [{ uses, tags: [{ tag, count }] }] }: the tags that differ only by case, a plural s or a hyphen (ops, Ops and op), most used group first. ' +
    'op rename (with from and to) or remove (with tag) gives { docs: [{ name, doc }], changed: [{ name, path, from, to }] }: every doc in order, the tag rewritten in meta.tags (a tag already there is not repeated) and in each #tag node or mark, nested ones too: renaming ops turns #ops/oncall into #operations/oncall; a removal drops the tags nested under it too and gives to null. ' +
    'path is the JSON pointer of the change. A doc that would not validate after the change is a tool error with its errors, and nothing is changed. Give tags without their #.',
  inputSchema: {
    type: 'object',
    properties: {
      docs: {
        type: 'array',
        minItems: 1,
        maxItems: MAX_TAGS_DOCS,
        items: {
          type: 'object',
          properties: { name: { type: 'string', minLength: 1, description: 'The doc\'s name, such as notes/pager.json; names and changed give it back' }, doc: DOC },
          required: ['name', 'doc'],
          additionalProperties: false,
        },
        description: 'The docs to read, in order',
      },
      similar: { type: 'boolean', default: false, description: 'true gives the groups of near-duplicate tags instead of the list; not with op' },
      op: { type: 'string', enum: OPS, description: 'rename (with from and to) or remove (with tag); leave it out to list the tags' },
      from: { ...TAG, description: 'With op rename: the tag to rename, without its #' },
      to: { ...TAG, description: 'With op rename: its new name, without its #' },
      tag: { ...TAG, description: 'With op remove: the tag to remove, and those nested under it, without its #' },
    },
    required: ['docs'],
    additionalProperties: false,
  },
};

/** A tag argument: a non-empty string without its #. */
function tagArg(value, key) {
  if (typeof value !== 'string' || value === '') throw bad(`${key} must be a non-empty string, the tag without its #`);
  if (value.startsWith('#')) throw bad(`${key} ${quoted(value)}: give the tag without its #`);
  return value;
}

export function handler(args, size) {
  const { docs, similar, op, from, to, tag } = args;
  if (!Array.isArray(docs) || docs.length < 1 || docs.length > MAX_TAGS_DOCS) throw bad(`docs must be an array of 1 to ${MAX_TAGS_DOCS} { name, doc } entries`);
  const names = new Set();
  docs.forEach((entry, i) => {
    if (!isMap(entry)) throw bad(`docs[${i}] must be an object { name, doc }`);
    for (const key of Object.keys(entry)) if (key !== 'name' && key !== 'doc') throw bad(`docs[${i}] takes no key ${quoted(key)}; it takes name, doc`);
    if (typeof entry.name !== 'string' || entry.name === '') throw bad(`docs[${i}].name must be a non-empty string`);
    if (names.has(entry.name)) throw bad(`docs[${i}].name ${quoted(entry.name)} is already the name of an earlier doc; give each doc its own name`);
    names.add(entry.name);
    checkDoc(entry.doc, size, `docs[${i}].doc`);
  });
  if (similar !== undefined && typeof similar !== 'boolean') throw bad(`similar must be true or false, not ${JSON.stringify(similar)}`);
  if (op !== undefined && !OPS.includes(op)) throw bad(`op must be rename or remove, not ${JSON.stringify(op)}`);
  for (const [key, wants] of [['from', 'rename'], ['to', 'rename'], ['tag', 'remove']]) {
    if (args[key] !== undefined && op !== wants) throw bad(`${key} goes with op ${wants}`);
  }
  if (op === undefined) {
    const rows = tagRows(docs.map(({ name, doc }) => ({ file: name, doc })));
    if (similar) return result({ groups: similarGroups(rows) }, false, 'tags');
    return result({ tags: rows.map((r) => ({ tag: r.tag, count: r.count, names: r.docs })) }, false, 'tags');
  }
  if (similar) throw bad('similar lists tags; it does not go with op');
  const [old, next] = op === 'rename' ? [tagArg(from, 'from'), tagArg(to, 'to')] : [tagArg(tag, 'tag'), null];
  if (old === next) throw bad('from and to are the same tag');

  // The docs sent are left as they were: each is rewritten on a copy.
  const copies = docs.map(({ name, doc }) => ({ name, doc: structuredClone(doc) }));
  const changed = [];
  for (const copy of copies) {
    const changes = retag(copy.doc, old, next);
    if (!changes.length) continue;
    for (const c of changes) changed.push({ name: copy.name, path: c.at, from: c.before, to: c.after });
    const checked = validate(copy.doc);
    if (!checked.ok) return result({ error: `${copy.name} would not validate after the change, so nothing was changed; explain turns the errors into words`, name: copy.name, errors: checked.errors, ...(checked.more ? { more: checked.more } : {}) }, true, 'tags');
  }
  return result({ docs: copies, changed }, false, 'tags');
}
