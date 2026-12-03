// SPDX-License-Identifier: Apache-2.0
// The report MCP tool: the health of a set of docs in one call, as portable-doc report --json gives it for
// the same docs written as files: each doc's problems, size and links, the dead links and the orphans.
// tools.js lists this file as the tool report, at its order; the bin's --help and the README's tool table
// are built from help, flow and readme.

import path from 'node:path';
import { RUN, lintOptionsOf } from '../../cli/commands/check.js';
import { fragment, isRelative, ownFound, target } from '../../cli/commands/links.js';
import { reportData } from '../../cli/commands/report.js';
import { anchorsOf } from '../../cli/doc-anchors.js';
import { links } from '../../cli/link-list.js';
import { shown } from '../../cli/words.js';
import { isName } from '../graph.js';
import { clip } from '../section.js';
import { DOC, LOCAL, bad, checkDoc, isMap, result } from '../tool-kit.js';

export const MAX_REPORT_DOCS = 200;

export const order = 290;
export const help = 'report the health of a set of docs: each doc\'s problems, size and links, the dead links and the orphans';
export const flow = 'packages/cli/commands/report.js reportData (check\'s validate and lint, stats, graph\'s edges) + a links check among the docs sent ─► { summary, docs, dead_links, orphans }';
export const readme =
  `| \`report\` | \`docs\` (1 to ${MAX_REPORT_DOCS} entries \`{ name, doc }\`, \`name\` a relative \`.json\` path such as \`guide/setup.json\`) | ` +
  '`{ summary: { docs, problems: { validate, lint, links }, orphans, dead_links }, docs: [{ name, title, words, minutes, problems: [{ check, rule, path, message }], links_in, links_out }], dead_links: [{ name, path, href }], orphans: [name...] }`, ' +
  'the data `portable-doc report --json --no-config` gives for the same docs written as files named `name`: check\'s validate and lint rows on every doc, words and minutes as `stats` counts them, links in and out as `graph` maps them, ' +
  'and as `links` `missing` each `#anchor` that names nothing in its doc and each relative `.json` address (its `#name` too) that names no doc sent or no anchor in it; other relative files and web addresses are not judged and nothing is fetched; ' +
  '`orphans` the docs no other doc links to; a name that is not a relative `.json` path, a name used twice or an entry that is not a doc is `InvalidParams` |';

export const schema = {
  annotations: LOCAL,
  description:
    `Report the health of 1 to ${MAX_REPORT_DOCS} PortableDocs in one call, as portable-doc report --json does for the same docs written as files named name (a relative .json path such as guide/setup.json). ` +
    'Gives { summary: { docs, problems: { validate, lint, links }, orphans, dead_links }, docs: [{ name, title, words, minutes, problems: [{ check, rule, path, message }], links_in, links_out }], dead_links: [{ name, path, href }], orphans: [name...] }: ' +
    'validate and lint rows as the check tool gives them, words and minutes as the stats tool counts them, links_in and links_out the links between the docs as the graph tool maps them, ' +
    'and as links rule missing each #anchor that names nothing in its doc and each relative .json address (its #name too) that names no doc sent or no heading anchor or block id in it. Other relative files and web addresses are not judged; nothing is fetched or read from disk. ' +
    'orphans are the docs no other doc links to. Fix a problem with one apply_ops edit to the block at its path. A name that is not a relative .json path, a name used twice or an entry that is not a doc is InvalidParams.',
  inputSchema: {
    type: 'object',
    properties: {
      docs: {
        type: 'array',
        minItems: 1,
        maxItems: MAX_REPORT_DOCS,
        items: {
          type: 'object',
          properties: { name: { type: 'string', minLength: 1, description: 'The doc\'s relative file name, such as guide/setup.json; links resolve against it' }, doc: DOC },
          required: ['name', 'doc'],
          additionalProperties: false,
        },
        description: 'The docs to report on, in order',
      },
    },
    required: ['docs'],
    additionalProperties: false,
  },
};

const quoted = (s) => JSON.stringify(clip(s));
const blocksOf = (doc) => (Array.isArray(doc) ? doc : doc.blocks);

/** The links of `doc` (sent as `name`) that point nowhere among `byName`, as check's links finds them on disk: { href, path } in link order. */
export function deadLinks(name, doc, byName) {
  const own = anchorsOf(doc);
  return links(blocksOf(doc)).filter((l) => {
    if (l.href.startsWith('#')) return !ownFound(own, l.href);
    if (!isRelative(l.href) || !/\.json$/i.test(target(l.href))) return false;
    const there = byName.get(path.posix.normalize(path.posix.join(path.posix.dirname(name), target(l.href))));
    return there === undefined || (fragment(l.href) !== '' && !anchorsOf(there).has(fragment(l.href)));
  }).map((l) => ({ href: l.href, path: l.path }));
}

export function handler(args, size) {
  const { docs } = args;
  if (!Array.isArray(docs) || docs.length < 1 || docs.length > MAX_REPORT_DOCS) throw bad(`docs must be an array of 1 to ${MAX_REPORT_DOCS} { name, doc } entries`);
  const byName = new Map();
  docs.forEach((entry, i) => {
    if (!isMap(entry)) throw bad(`docs[${i}] must be an object { name, doc }`);
    for (const key of Object.keys(entry)) if (key !== 'name' && key !== 'doc') throw bad(`docs[${i}] takes no key ${quoted(key)}; it takes name, doc`);
    if (typeof entry.name !== 'string' || !isName(entry.name)) throw bad(`docs[${i}].name ${typeof entry.name === 'string' ? quoted(entry.name) : 'must be a string and'} is not a relative .json path such as guide/setup.json`);
    if (byName.has(entry.name)) throw bad(`docs[${i}].name ${quoted(entry.name)} is already the name of an earlier doc; give each doc its own name`);
    checkDoc(entry.doc, size, `docs[${i}].doc`);
    byName.set(entry.name, entry.doc);
  });
  const dead = new Map(docs.map(({ name, doc }) => [name, deadLinks(name, doc, byName)]));
  const run = { ...RUN, links: (name) => dead.get(name).map((l) => ({ rule: 'missing', path: l.path, message: `${shown(l.href)} is not there` })) };
  const data = reportData(docs.map(({ name, doc }) => ({ file: name, name, doc })), [], lintOptionsOf({}, null), null, run);
  const { validate, lint, links: linkCount } = data.summary.problems;
  return result({
    summary: { docs: data.summary.docs, problems: { validate, lint, links: linkCount }, orphans: data.summary.orphans, dead_links: data.summary.deadLinks },
    docs: data.docs.map((r) => ({ name: r.file, title: r.title, words: r.words, minutes: r.minutes, problems: r.problems, links_in: r.in, links_out: r.out })),
    dead_links: docs.flatMap(({ name }) => dead.get(name).map((l) => ({ name, path: l.path, href: l.href }))),
    orphans: data.orphans,
  }, false, 'report');
}
