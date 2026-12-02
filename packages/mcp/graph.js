// SPDX-License-Identifier: Apache-2.0
// The graph tool: which of the docs sent link to which, each doc's backlinks and the orphans,
// as portable-doc graph --json maps the same docs written as files with those names.

import path from 'node:path';
import { ErrorCode, McpError } from '@modelcontextprotocol/sdk/types.js';
import { edges } from '../cli/commands/graph.js';
import { isRelative, target } from '../cli/commands/links.js';
import { closest } from '../cli/shared.js';
import { allLinks, wikiPages } from '../cli/wikilinks.js';
import { clip } from './section.js';

export const MIN_GRAPH_DOCS = 2;
export const MAX_GRAPH_DOCS = 50;

const bad = (message) => new McpError(ErrorCode.InvalidParams, message);
const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const blocksOf = (doc) => (Array.isArray(doc) ? doc : doc.blocks);
const shown = (v) => JSON.stringify(clip(String(v)));
// A wikilink's href is [[target]], as wikilinks.js writes it; every other edge is a link.
const kindOf = (href) => (href.startsWith('[[') && href.endsWith(']]') ? 'wikilink' : 'link');

// A relative .json path such as guide/setup.json: no leading / or drive, no backslash, no . or .. step, nothing to normalise.
const relativeJson = (name) =>
  /\.json$/i.test(name) && !/^\/|^[a-z]:|\\/i.test(name) && path.posix.normalize(name) === name && !name.split('/').some((s) => s === '' || s === '.' || s === '..' || s === '.json');

export const graphTool = (DOC, annotations) => ({
  name: 'graph',
  annotations,
  description:
    `Map which of ${MIN_GRAPH_DOCS} to ${MAX_GRAPH_DOCS} PortableDocs link to which, as portable-doc graph --json does for the same docs written as files named name (a relative .json path such as guide/setup.json): ` +
    'a relative address (./b.json, ../a.json#install, the #name ignored) resolved from the linking doc\'s folder, and a [[wikilink]] naming a doc by its title or file name without .json, case ignored, as links --check resolves them. A link from a doc to itself is no edge. ' +
    'Gives { edges: [{ from, to, href, path, text, kind }], backlinks: { name: [from...] }, orphans: [name...], missing: [{ from, href, path, kind }] }: kind link or wikilink, path the JSON pointer of the linking block, ' +
    'backlinks every doc\'s linking docs in order, orphans the docs no other doc links to, root (the start doc, an index or README) never one, missing each .json address or [[wikilink]] naming no doc sent. ' +
    'to (one name) gives only { edges, backlinks } for that doc; orphans: true gives only { orphans }. A name that is not a relative .json path, a name used twice, or a to or root that names no doc is InvalidParams.',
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
        description: 'The docs to map, in order; edges keep this order',
      },
      to: { type: 'string', minLength: 1, description: 'The name of one doc: give only the edges into it and its backlinks, as portable-doc graph --to' },
      orphans: { type: 'boolean', default: false, description: 'true gives only the orphans, as portable-doc graph --orphans' },
      root: { type: 'string', minLength: 1, description: 'The name of the start doc, an index or README, which is never an orphan, as portable-doc graph --root-doc' },
    },
    required: ['docs'],
    additionalProperties: false,
  },
});

// The doc name `wanted` gives for `key`, else InvalidParams naming the closest name.
function named(names, wanted, key) {
  if (typeof wanted !== 'string' || wanted === '') throw bad(`${key} must be the name of one of the docs`);
  if (names.includes(wanted)) return wanted;
  const near = closest(wanted, names);
  throw bad(`${key} ${shown(wanted)} names no doc sent${near === undefined ? '' : `; did you mean ${shown(near)}?`}`);
}

// The .json addresses and [[wikilinks]] of `docs` that name no doc among them.
function missingLinks(docs) {
  const known = new Set(docs.map((d) => path.resolve(d.file)));
  const pages = wikiPages(docs);
  const out = [];
  for (const { file, doc } of docs) {
    for (const l of allLinks(blocksOf(doc))) {
      let gone = false;
      if (l.kind === 'wikilink') {
        const cut = l.target.indexOf('#');
        const key = (cut < 0 ? l.target : l.target.slice(0, cut)).trim().toLowerCase();
        gone = key !== '' && !pages.some((p) => p.keys.has(key));
      } else if (isRelative(l.href) && /\.json$/i.test(target(l.href))) gone = !known.has(path.resolve(path.dirname(file), target(l.href)));
      if (gone) out.push({ from: file, href: l.href, path: l.path, kind: kindOf(l.href) });
    }
  }
  return out;
}

/** The graph reply for `args`, each doc checked by `checkDoc(doc, name)`. */
export function graphReply(args, checkDoc) {
  const { docs } = args;
  if (!Array.isArray(docs) || docs.length < MIN_GRAPH_DOCS || docs.length > MAX_GRAPH_DOCS) throw bad(`docs must be an array of ${MIN_GRAPH_DOCS} to ${MAX_GRAPH_DOCS} { name, doc } entries`);
  const names = [];
  docs.forEach((entry, i) => {
    if (!isMap(entry)) throw bad(`docs[${i}] must be an object { name, doc }`);
    for (const key of Object.keys(entry)) if (key !== 'name' && key !== 'doc') throw bad(`docs[${i}] takes no key ${shown(key)}; it takes name, doc`);
    if (typeof entry.name !== 'string' || !relativeJson(entry.name)) throw bad(`docs[${i}].name ${shown(entry.name)} must be a relative .json path such as guide/setup.json`);
    if (names.includes(entry.name)) throw bad(`docs[${i}].name ${shown(entry.name)} is already the name of an earlier doc; give each doc its own name`);
    names.push(entry.name);
    checkDoc(entry.doc, `docs[${i}].doc`);
  });
  if (Object.hasOwn(args, 'orphans') && typeof args.orphans !== 'boolean') throw bad('orphans must be true or false');
  const onlyOrphans = args.orphans === true;
  if (Object.hasOwn(args, 'to') && onlyOrphans) throw bad('to and orphans cannot be used together');
  if (Object.hasOwn(args, 'to') && Object.hasOwn(args, 'root')) throw bad('root works only without to: it keeps a doc off the orphans');
  const to = Object.hasOwn(args, 'to') ? named(names, args.to, 'to') : undefined;
  const root = Object.hasOwn(args, 'root') ? named(names, args.root, 'root') : undefined;
  const files = docs.map(({ name, doc }) => ({ file: name, doc }));
  const list = edges(files).map((e) => ({ ...e, kind: kindOf(e.href) }));
  const backlinksOf = (name) => [...new Set(list.filter((e) => e.to === name).map((e) => e.from))];
  if (to !== undefined) return { edges: list.filter((e) => e.to === to), backlinks: { [to]: backlinksOf(to) } };
  const linked = new Set(list.map((e) => e.to));
  const orphans = names.filter((n) => n !== root && !linked.has(n));
  if (onlyOrphans) return { orphans };
  return { edges: list, backlinks: Object.fromEntries(names.map((n) => [n, backlinksOf(n)])), orphans, missing: missingLinks(files) };
}
