// SPDX-License-Identifier: Apache-2.0
// The report MCP tool: a set of docs' health in one call, as portable-doc report --json gives it for the
// same docs written as files. tools.js lists this file as the tool report, at its order; the bin's
// --help and the README's tool table are built from help, flow and readme.

import path from 'node:path';
import { anchorsOf } from '../../cli/doc-anchors.js';
import { stats } from '../../cli/doc-stats.js';
import { orphansOf } from '../../cli/graph-map.js';
import { links } from '../../cli/link-list.js';
import { RUN, lintOptionsOf } from '../../cli/commands/check.js';
import { edges } from '../../cli/commands/graph.js';
import { fragment, isRelative, ownFound, target } from '../../cli/commands/links.js';
import { shown } from '../../cli/words.js';
import { isName } from '../graph.js';
import { clip } from '../section.js';
import { DOC, LOCAL, bad, checkDoc, isMap, result } from '../tool-kit.js';

export const MAX_REPORT_DOCS = 200;
// The checks portable-doc report runs: check's, but budget, which needs portable-doc.json.
const REPORTED = ['validate', 'lint', 'links'];

export const order = 285;
export const help = 'report a set of docs\' health in one call: each doc\'s problems, size and links, the dead links and the orphans';
export const flow = 'packages/cli/commands/check.js RUN + doc-stats.js stats + commands/graph.js edges over the docs sent ─► { summary, docs, dead_links, orphans }';
export const readme =
  `| \`report\` | \`docs\` (1 to ${MAX_REPORT_DOCS} entries \`{ name, doc }\`, \`name\` a relative \`.json\` path such as \`guide/setup.json\`) | ` +
  '`{ summary: { docs, problems: { validate, lint, links }, orphans, dead_links }, docs: [{ name, title, words, minutes, problems, links_in, links_out }], dead_links: [{ name, path, href }], orphans: [name...] }`, ' +
  'the data `portable-doc report --json` gives for the same docs written as files named `name` and nothing else: `problems` each doc\'s `{ check, rule, path, message }` rows from check\'s validate, lint and links, ' +
  '`words` and `minutes` as `stats` counts them, `links_in` and `links_out` the links between the docs as `graph` finds them, `dead_links` each `#anchor` naming nothing in its doc and each relative address naming no doc sent (or no anchor in it), ' +
  '`orphans` the docs no other doc links to; nothing is read from disk or the web; a name that is not a relative `.json` path, a name used twice or a `doc` that is not a doc is `InvalidParams` |';

export const schema = {
  annotations: LOCAL,
  description:
    `Report the health of 1 to ${MAX_REPORT_DOCS} PortableDocs in one call, as portable-doc report --json does for the same docs written as files named name (a relative .json path such as guide/setup.json) and nothing else. ` +
    'Gives { summary: { docs, problems: { validate, lint, links }, orphans, dead_links }, docs: [{ name, title, words, minutes, problems, links_in, links_out }], dead_links: [{ name, path, href }], orphans: [name...] }: ' +
    'problems each doc\'s { check, rule, path, message } rows from check\'s validate, lint and links; words and minutes as stats counts them; links_in and links_out the links between the docs sent, relative .json addresses and [[wikilinks]], as graph finds them; ' +
    'dead_links each #anchor link naming no heading anchor or block id of its doc and each relative address naming no doc sent, or no anchor or id in it (web addresses and /paths are not judged); orphans the docs no other doc links to. ' +
    'Nothing is read from disk and no address is fetched. Fix a problem with one apply_ops edit to the block at its path. A name that is not a relative .json path or a name used twice is InvalidParams.',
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

/** The docs sent, checked: [{ file, doc }], file the name. */
function docsOf(docs, size) {
  if (!Array.isArray(docs) || docs.length < 1 || docs.length > MAX_REPORT_DOCS) throw bad(`docs must be an array of 1 to ${MAX_REPORT_DOCS} { name, doc } entries`);
  const names = new Set();
  return docs.map((entry, i) => {
    if (!isMap(entry)) throw bad(`docs[${i}] must be an object { name, doc }`);
    for (const key of Object.keys(entry)) if (key !== 'name' && key !== 'doc') throw bad(`docs[${i}] takes no key ${quoted(key)}; it takes name, doc`);
    if (typeof entry.name !== 'string' || !isName(entry.name)) throw bad(`docs[${i}].name ${typeof entry.name === 'string' ? quoted(entry.name) : 'must be a string and'} is not a relative .json path such as guide/setup.json`);
    if (names.has(entry.name)) throw bad(`docs[${i}].name ${quoted(entry.name)} is already the name of an earlier doc; give each doc its own name`);
    names.add(entry.name);
    checkDoc(entry.doc, size, `docs[${i}].doc`);
    return { file: entry.name, doc: entry.doc };
  });
}

/**
 * check's links over the docs sent, as RUN.links finds them on disk with only these docs there: each #name
 * against the doc's own anchors and ids, each relative address against the docs sent (a folder holding one counts).
 */
function deadIn(file, doc, byName) {
  const names = anchorsOf(doc);
  const there = (at) => at === '.' || byName.has(at) || [...byName.keys()].some((n) => n.startsWith(`${at}/`));
  return links(blocksOf(doc)).filter((l) => {
    if (l.href.startsWith('#')) return !ownFound(names, l.href);
    if (!isRelative(l.href)) return false;
    const at = path.posix.normalize(path.posix.join(path.posix.dirname(file), target(l.href))).replace(/\/$/, '');
    if (!there(at)) return true;
    const name = fragment(l.href);
    return name !== '' && byName.has(at) && !anchorsOf(byName.get(at)).has(name);
  });
}

export function handler(args, size) {
  const docs = docsOf(args.docs, size);
  const byName = new Map(docs.map((d) => [d.file, d.doc]));
  const lintOptions = lintOptionsOf({}, null);
  const list = edges(docs);
  const dead_links = [];
  const rows = docs.map(({ file, doc }) => {
    const dead = deadIn(file, doc, byName);
    for (const l of dead) dead_links.push({ name: file, path: l.path, href: l.href });
    const found = { ...RUN, links: () => dead.map((l) => ({ rule: 'missing', path: l.path, message: `${shown(l.href)} is not there` })) };
    const problems = REPORTED.flatMap((check) => found[check](file, doc, lintOptions).map((p) => ({ check, rule: p.rule, path: p.path, message: p.message })));
    const { words, minutes } = stats(doc);
    const title = isMap(doc) && typeof doc.title === 'string' ? doc.title.trim() : '';
    return { name: file, title, words, minutes, problems, links_in: list.filter((e) => e.to === file).length, links_out: list.filter((e) => e.from === file).length };
  });
  const all = rows.flatMap((r) => r.problems);
  const problems = Object.fromEntries(REPORTED.map((c) => [c, all.filter((p) => p.check === c).length]));
  const orphans = orphansOf(docs.map((d) => d.file), list);
  return result({ summary: { docs: rows.length, problems, orphans: orphans.length, dead_links: dead_links.length }, docs: rows, dead_links, orphans }, false, 'report');
}
