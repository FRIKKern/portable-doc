// SPDX-License-Identifier: Apache-2.0
// The graph tool: which of the docs sent link to which, each one's backlinks and the orphans, as portable-doc graph --json
// maps the same docs written as files named name. Relative links resolve as links --check resolves them, [[wikilinks]] as wikilinks.js does.

import path from 'node:path';
import { ErrorCode, McpError } from '@modelcontextprotocol/sdk/types.js';
import { isRelative, target } from '../cli/commands/links.js';
import { closest } from '../cli/shared.js';
import { allLinks, wikiPages } from '../cli/wikilinks.js';
import { clip } from './section.js';

export const MIN_GRAPH_DOCS = 2;
export const MAX_GRAPH_DOCS = 50;

const bad = (message) => new McpError(ErrorCode.InvalidParams, message);
const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const blocksOf = (doc) => (Array.isArray(doc) ? doc : doc.blocks);
const posix = path.posix;

export const graphTool = (DOC, annotations) => ({
  name: 'graph',
  annotations,
  description:
    `Map which of ${MIN_GRAPH_DOCS} to ${MAX_GRAPH_DOCS} PortableDocs link to which, as portable-doc graph --json does for the same docs written as files named name (a relative path such as guide/setup.json). ` +
    'An edge is a relative .json address from one doc to another (./setup.json#install, the #anchor ignored) or a [[wikilink]] naming a doc by its title or file name without .json, case ignored, as links --check resolves them; a link from a doc to itself is no edge. ' +
    'Gives { edges: [{ from, to, path, kind, href, text }], backlinks: { name: [from...] }, orphans: [name...], missing: [{ from, path, kind, href }] }: kind link or wikilink, path the JSON pointer of the linking block, ' +
    'backlinks every doc\'s linking docs in edge order, orphans the docs no other doc links to (root, the doc a reader starts from, is never one), missing each .json link or wikilink to a name not among the docs. ' +
    'to gives only { edges, backlinks } for that one doc; orphans: true gives only { orphans }. A name that is not a relative .json path, a name used twice, or a to or root not among the names is InvalidParams naming it.',
  inputSchema: {
    type: 'object',
    properties: {
      docs: {
        type: 'array',
        minItems: MIN_GRAPH_DOCS,
        maxItems: MAX_GRAPH_DOCS,
        items: {
          type: 'object',
          properties: { name: { type: 'string', minLength: 1, description: 'The relative file name links reach this doc by, such as guide/setup.json' }, doc: DOC },
          required: ['name', 'doc'],
          additionalProperties: false,
        },
        description: 'The docs to map, in order; edges and orphans keep this order',
      },
      to: { type: 'string', minLength: 1, description: 'Give only the links into this doc, named as in docs' },
      orphans: { type: 'boolean', description: 'Give only the docs no other doc links to' },
      root: { type: 'string', minLength: 1, description: 'The doc a reader starts from, such as index.json; never an orphan' },
    },
    required: ['docs'],
    additionalProperties: false,
  },
});

// A name links can reach: relative, forward slashes, already normal (no ./, .. or //), ending in .json, no # or ? a link would cut at.
const relativeJson = (name) => /\.json$/i.test(name) && !name.startsWith('/') && !/[\\#?]/.test(name) && posix.normalize(name) === name && name !== '..' && !name.startsWith('../');

function oneOf(names, wanted, key) {
  if (typeof wanted !== 'string') throw bad(`${key} must be a doc name`);
  if (names.includes(wanted)) return wanted;
  const near = closest(wanted, names);
  throw bad(`${key} ${JSON.stringify(clip(wanted))} is not the name of a doc sent${near === undefined ? '' : `; did you mean ${JSON.stringify(near)}?`}`);
}

/** The edges among `docs` ([{ name, doc }]) as graph.js edges() finds them, each with its kind, and the links to names not among them. */
export function graphEdges(docs) {
  const names = new Set(docs.map((d) => d.name));
  const pages = wikiPages(docs.map(({ name, doc }) => ({ file: name, doc })));
  const edges = [];
  const missing = [];
  for (const { name: from, doc } of docs) {
    for (const l of allLinks(blocksOf(doc))) {
      const kind = l.kind === 'wikilink' ? 'wikilink' : 'link';
      let to;
      let named = false;
      if (kind === 'wikilink') {
        const cut = l.target.indexOf('#');
        const key = (cut < 0 ? l.target : l.target.slice(0, cut)).trim().toLowerCase();
        named = key !== '';
        if (named) to = pages.find((p) => p.keys.has(key))?.file;
      } else if (isRelative(l.href) && target(l.href) !== '') {
        const at = posix.normalize(posix.join(posix.dirname(from), target(l.href)));
        named = /\.json$/i.test(at);
        if (names.has(at)) to = at;
      }
      if (to === undefined) {
        if (named) missing.push({ from, path: l.path, kind, href: l.href });
      } else if (to !== from) edges.push({ from, to, path: l.path, kind, href: l.href, text: l.text });
    }
  }
  return { edges, missing };
}

/** The graph reply for `args`, each doc checked by `checkDoc(doc, name)`. */
export function graphReply(args, checkDoc) {
  const { docs } = args;
  if (!Array.isArray(docs) || docs.length < MIN_GRAPH_DOCS || docs.length > MAX_GRAPH_DOCS) throw bad(`docs must be an array of ${MIN_GRAPH_DOCS} to ${MAX_GRAPH_DOCS} { name, doc } entries`);
  const names = [];
  docs.forEach((entry, i) => {
    if (!isMap(entry)) throw bad(`docs[${i}] must be an object { name, doc }`);
    for (const key of Object.keys(entry)) if (key !== 'name' && key !== 'doc') throw bad(`docs[${i}] takes no key ${JSON.stringify(clip(key))}; it takes name, doc`);
    if (typeof entry.name !== 'string' || entry.name === '') throw bad(`docs[${i}].name must be a non-empty string`);
    if (!relativeJson(entry.name)) throw bad(`docs[${i}].name ${JSON.stringify(clip(entry.name))} is not a relative .json path such as guide/setup.json (forward slashes, no ./ or ..)`);
    if (names.includes(entry.name)) throw bad(`docs[${i}].name ${JSON.stringify(clip(entry.name))} is already the name of an earlier doc; give each doc its own name`);
    names.push(entry.name);
    checkDoc(entry.doc, `docs[${i}].doc`);
  });
  if (Object.hasOwn(args, 'orphans') && typeof args.orphans !== 'boolean') throw bad('orphans must be true or false');
  if (Object.hasOwn(args, 'to') && args.orphans === true) throw bad('to and orphans cannot be used together');
  if (Object.hasOwn(args, 'to') && Object.hasOwn(args, 'root')) throw bad('root works only for orphans, not with to');
  const to = Object.hasOwn(args, 'to') ? oneOf(names, args.to, 'to') : undefined;
  const root = Object.hasOwn(args, 'root') ? oneOf(names, args.root, 'root') : undefined;
  const { edges, missing } = graphEdges(docs);
  const into = (name) => [...new Set(edges.filter((e) => e.to === name).map((e) => e.from))];
  if (to !== undefined) return { edges: edges.filter((e) => e.to === to), backlinks: { [to]: into(to) } };
  const linked = new Set(edges.map((e) => e.to));
  const orphans = names.filter((n) => n !== root && !linked.has(n));
  if (args.orphans === true) return { orphans };
  return { edges, backlinks: Object.fromEntries(names.map((n) => [n, into(n)])), orphans, missing };
}
