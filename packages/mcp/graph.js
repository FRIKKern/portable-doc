// SPDX-License-Identifier: Apache-2.0
// The graph tool: which of the docs sent link to which, their backlinks and the orphans, as portable-doc graph --json maps them.

import path from 'node:path';
import { ErrorCode, McpError } from '@modelcontextprotocol/sdk/types.js';
import { linkTarget } from '../cli/commands/graph.js';
import { isRelative, target } from '../cli/commands/links.js';
import { closest } from '../cli/shared.js';
import { allLinks, wikiPages } from '../cli/wikilinks.js';
import { clip } from '../cli/doc-section.js';

export const MIN_GRAPH_DOCS = 2;
export const MAX_GRAPH_DOCS = 50;

const bad = (message) => new McpError(ErrorCode.InvalidParams, message);
const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const blocksOf = (doc) => (Array.isArray(doc) ? doc : doc.blocks);
const quoted = (s) => JSON.stringify(clip(s));

export const graphTool = (DOC, annotations) => ({
  name: 'graph',
  annotations,
  description:
    `Map how ${MIN_GRAPH_DOCS} to ${MAX_GRAPH_DOCS} PortableDocs link to each other, as portable-doc graph --json does for the same docs written as files named name (a relative .json path such as guide/setup.json): ` +
    'a relative .json address (./setup.json, ../index.json#install; the #name ignored) and a [[wikilink]] naming a doc by its title or file name without .json, case ignored, as links --check resolves them. A link from a doc to itself is no edge. ' +
    'Gives { edges: [{ from, to, path, kind }], backlinks: { name: [from...] }, orphans: [name...], missing: [{ from, href, path, kind }] }: path the JSON pointer of the linking block, kind link or wikilink, ' +
    'backlinks each doc\'s linking docs in order, orphans the docs no other doc links to (root, the doc every reader starts from, is never one), missing each .json link or wikilink that names no doc sent. ' +
    'to, one name, gives only { edges, backlinks } for the links to that doc; orphans: true gives only { orphans }. A name that is not a relative .json path, a name used twice, or a to or root that names no doc is InvalidParams.',
  inputSchema: {
    type: 'object',
    properties: {
      docs: {
        type: 'array',
        minItems: MIN_GRAPH_DOCS,
        maxItems: MAX_GRAPH_DOCS,
        items: {
          type: 'object',
          properties: { name: { type: 'string', minLength: 1, description: 'The doc\'s relative file name, such as guide/setup.json; links resolve against it' }, doc: DOC },
          required: ['name', 'doc'],
          additionalProperties: false,
        },
        description: 'The docs to map, in order',
      },
      to: { type: 'string', minLength: 1, description: 'One name: only the links to that doc, as portable-doc graph --to' },
      orphans: { type: 'boolean', default: false, description: 'true gives only the orphans, as portable-doc graph --orphans' },
      root: { type: 'string', minLength: 1, description: 'The name of the start doc (an index or README), never an orphan, as portable-doc graph --root-doc' },
    },
    required: ['docs'],
    additionalProperties: false,
  },
});

// A relative .json path in its plain form: guide/setup.json, not /a.json, ./a.json, ../a.json, a//b.json or a\b.json.
export const isName = (name) => /\.json$/i.test(name) && isRelative(name) && !name.includes('\\') && !/[?#]/.test(name) && path.posix.normalize(name) === name && !name.startsWith('../');

export function named(names, wanted, key) {
  if (typeof wanted !== 'string') throw bad(`${key} must be a doc's name`);
  if (names.includes(wanted)) return wanted;
  const near = closest(wanted, names);
  throw bad(`${key} ${quoted(wanted)} names no doc sent${near === undefined ? '' : `; did you mean ${quoted(near)}?`}`);
}

/** The graph reply for `args`, each doc checked by `checkDoc(doc, name)`. */
export function graphReply(args, checkDoc) {
  const { docs } = args;
  if (!Array.isArray(docs) || docs.length < MIN_GRAPH_DOCS || docs.length > MAX_GRAPH_DOCS) throw bad(`docs must be an array of ${MIN_GRAPH_DOCS} to ${MAX_GRAPH_DOCS} { name, doc } entries`);
  const names = [];
  docs.forEach((entry, i) => {
    if (!isMap(entry)) throw bad(`docs[${i}] must be an object { name, doc }`);
    for (const key of Object.keys(entry)) if (key !== 'name' && key !== 'doc') throw bad(`docs[${i}] takes no key ${quoted(key)}; it takes name, doc`);
    if (typeof entry.name !== 'string' || !isName(entry.name)) throw bad(`docs[${i}].name ${typeof entry.name === 'string' ? quoted(entry.name) : 'must be a string and'} is not a relative .json path such as guide/setup.json`);
    if (names.includes(entry.name)) throw bad(`docs[${i}].name ${quoted(entry.name)} is already the name of an earlier doc; give each doc its own name`);
    names.push(entry.name);
    checkDoc(entry.doc, `docs[${i}].doc`);
  });
  if (Object.hasOwn(args, 'orphans') && typeof args.orphans !== 'boolean') throw bad('orphans must be true or false');
  if (Object.hasOwn(args, 'to') && args.orphans === true) throw bad('to and orphans cannot be used together');
  if (Object.hasOwn(args, 'to') && Object.hasOwn(args, 'root')) throw bad('root works only without to: it names the doc that is no orphan');
  const to = Object.hasOwn(args, 'to') ? named(names, args.to, 'to') : undefined;
  const root = Object.hasOwn(args, 'root') ? named(names, args.root, 'root') : undefined;

  const files = docs.map(({ name, doc }) => ({ file: name, doc }));
  const byPath = new Map(names.map((n) => [path.resolve(n), n]));
  const pages = wikiPages(files);
  const edges = [];
  const missing = [];
  for (const { file, doc } of files) {
    for (const l of allLinks(blocksOf(doc))) {
      const hit = linkTarget(l, file, byPath, pages);
      if (hit !== undefined) {
        if (hit !== file) edges.push({ from: file, to: hit, path: l.path, kind: l.kind === 'wikilink' ? 'wikilink' : 'link' });
      } else if (l.kind === 'wikilink' ? !l.target.trim().startsWith('#') : isRelative(l.href) && /\.json$/i.test(target(l.href))) {
        missing.push({ from: file, href: l.href, path: l.path, kind: l.kind === 'wikilink' ? 'wikilink' : 'link' });
      }
    }
  }
  const backOf = (name) => [...new Set(edges.filter((e) => e.to === name).map((e) => e.from))];
  if (to !== undefined) return { edges: edges.filter((e) => e.to === to), backlinks: { [to]: backOf(to) } };
  const linked = new Set(edges.map((e) => e.to));
  const orphans = names.filter((n) => n !== root && !linked.has(n));
  if (args.orphans === true) return { orphans };
  return { edges, backlinks: Object.fromEntries(names.map((n) => [n, backOf(n)])), orphans, missing };
}
