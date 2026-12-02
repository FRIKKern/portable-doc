// SPDX-License-Identifier: Apache-2.0
// The graph tool: which of the docs sent link to which, each doc's backlinks and the orphans, as portable-doc graph does for files.

import { ErrorCode, McpError } from '@modelcontextprotocol/sdk/types.js';
import { docLinks } from '../cli/commands/graph.js';
import { target } from '../cli/commands/links.js';
import { closest } from '../cli/shared.js';
import { clip } from './section.js';

export const MIN_GRAPH_DOCS = 2;
export const MAX_GRAPH_DOCS = 50;

const bad = (message) => new McpError(ErrorCode.InvalidParams, message);
const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const shown = (v) => JSON.stringify(clip(String(v)));

// A relative .json path inside the set: guide/setup.json, never /a.json, ./a.json, ../a.json or a\b.json.
const isName = (n) => typeof n === 'string' && /\.json$/i.test(n) && !n.startsWith('/') && !n.includes('\\') && !/^[a-z][a-z0-9+.-]*:/i.test(n) && n.split('/').every((s) => s !== '' && s !== '.' && s !== '..');

export const graphTool = (DOC, annotations) => ({
  name: 'graph',
  annotations,
  description:
    `Map which of ${MIN_GRAPH_DOCS} to ${MAX_GRAPH_DOCS} PortableDocs link to which, as portable-doc graph --json does for the same docs written as files named name (a relative .json path such as guide/setup.json): ` +
    'a relative address (./setup.json, ../index.json#install, the #name ignored) resolved from the folder of its doc, and a [[wikilink]] naming a doc by its title or file name without .json, case ignored, as links --check resolves them; a link from a doc to itself is no edge. ' +
    'Gives { edges: [{ from, to, path, kind }], backlinks: { name: [from...] }, orphans: [name...], missing: [{ from, href, path, kind }] }: path the JSON pointer of the linking block, kind link or wikilink, ' +
    'backlinks every doc with the docs that link to it, orphans the docs no other doc links to (root, the doc a reader starts from, is never one), missing each link to a .json name or [[page]] not among the docs. ' +
    'to (one name) gives only { edges, backlinks } into that doc; orphans: true gives only { orphans }. A name that is not a relative .json path, a name used twice, or a to or root not among the names is InvalidParams naming it.',
  inputSchema: {
    type: 'object',
    properties: {
      docs: {
        type: 'array',
        minItems: MIN_GRAPH_DOCS,
        maxItems: MAX_GRAPH_DOCS,
        items: {
          type: 'object',
          properties: { name: { type: 'string', minLength: 1, description: 'The relative file name of this doc, such as guide/setup.json; links resolve against it' }, doc: DOC },
          required: ['name', 'doc'],
          additionalProperties: false,
        },
        description: 'The docs to map, in order; rows keep this order',
      },
      to: { type: 'string', minLength: 1, description: 'One name: give only the edges into it and its backlinks, as portable-doc graph --to' },
      orphans: { type: 'boolean', default: false, description: 'true gives only the orphans, as portable-doc graph --orphans' },
      root: { type: 'string', minLength: 1, description: 'The name of the start doc (an index or README), never an orphan, as portable-doc graph --root-doc' },
    },
    required: ['docs'],
    additionalProperties: false,
  },
});

function among(names, wanted, key) {
  if (typeof wanted !== 'string' || wanted === '') throw bad(`${key} must be the name of one of the docs`);
  if (names.includes(wanted)) return wanted;
  const near = closest(wanted, names);
  throw bad(`${key} ${shown(wanted)} is not the name of a doc sent${near === undefined ? '' : `; did you mean ${shown(near)}?`}`);
}

/** The graph reply for `args`, each doc checked by `checkDoc(doc, name)`. */
export function graphReply(args, checkDoc) {
  const { docs } = args;
  if (!Array.isArray(docs) || docs.length < MIN_GRAPH_DOCS || docs.length > MAX_GRAPH_DOCS) throw bad(`docs must be an array of ${MIN_GRAPH_DOCS} to ${MAX_GRAPH_DOCS} { name, doc } entries`);
  const names = [];
  docs.forEach((entry, i) => {
    if (!isMap(entry)) throw bad(`docs[${i}] must be an object { name, doc }`);
    for (const key of Object.keys(entry)) if (key !== 'name' && key !== 'doc') throw bad(`docs[${i}] takes no key ${shown(key)}; it takes name, doc`);
    if (!isName(entry.name)) throw bad(`docs[${i}].name ${typeof entry.name === 'string' ? shown(entry.name) : 'must be a string; it'} is not a relative .json path such as guide/setup.json`);
    if (names.includes(entry.name)) throw bad(`docs[${i}].name ${shown(entry.name)} is already the name of an earlier doc; give each doc its own name`);
    names.push(entry.name);
    checkDoc(entry.doc, `docs[${i}].doc`);
  });
  if (Object.hasOwn(args, 'orphans') && typeof args.orphans !== 'boolean') throw bad('orphans must be true or false');
  if (Object.hasOwn(args, 'to') && args.orphans === true) throw bad('to and orphans cannot be used together');
  if (Object.hasOwn(args, 'to') && Object.hasOwn(args, 'root')) throw bad('root works only without to: it names the doc that is never an orphan');
  const to = Object.hasOwn(args, 'to') ? among(names, args.to, 'to') : undefined;
  const root = Object.hasOwn(args, 'root') ? among(names, args.root, 'root') : undefined;

  const all = docLinks(docs.map(({ name, doc }) => ({ file: name, doc })));
  const edges = all.filter((l) => l.to !== undefined && l.to !== l.from).map(({ from, to: t, path, kind }) => ({ from, to: t, path, kind }));
  const backlinksOf = (name) => [...new Set(edges.filter((e) => e.to === name).map((e) => e.from))];
  if (to !== undefined) return { edges: edges.filter((e) => e.to === to), backlinks: { [to]: backlinksOf(to) } };
  const linked = new Set(edges.map((e) => e.to));
  const orphans = names.filter((n) => n !== root && !linked.has(n));
  if (args.orphans === true) return { orphans };
  const missing = all
    .filter((l) => l.to === undefined && (l.kind === 'wikilink' || /\.json$/i.test(target(l.href))))
    .map(({ from, href, path, kind }) => ({ from, href, path, kind }));
  return { edges, backlinks: Object.fromEntries(names.map((n) => [n, backlinksOf(n)])), orphans, missing };
}
