// SPDX-License-Identifier: Apache-2.0
// The report MCP tool: the health of a set of docs in one call, the data portable-doc report --json
// gives for the same docs written as files. tools.js lists this file as the tool report, at its
// order; the bin's --help and the README's tool table are built from help, flow and readme.

import path from 'node:path';
import { RUN, lintOptionsOf } from '../../cli/commands/check.js';
import { edges, linkTarget } from '../../cli/commands/graph.js';
import { isRelative, ownFound, fragment, target } from '../../cli/commands/links.js';
import { anchorsOf } from '../../cli/doc-anchors.js';
import { stats } from '../../cli/doc-stats.js';
import { orphansOf } from '../../cli/graph-map.js';
import { links } from '../../cli/link-list.js';
import { shown } from '../../cli/words.js';
import { isName } from '../graph.js';
import { clip } from '../section.js';
import { DOC, LOCAL, bad, checkDoc, isMap, result } from '../tool-kit.js';

export const MAX_REPORT_DOCS = 200;
// The checks report runs: check's but budget, which needs portable-doc.json's budget.
const CHECKS = ['validate', 'lint', 'links'];

export const order = 290;
export const help = 'give each doc\'s problems, size and links, the dead links and the orphans of a set of docs';
export const flow = 'packages/cli/commands/check.js validate + lint, stats, graph edges and the links among the docs sent ─► { summary, docs, dead_links, orphans }';
export const readme =
  `| \`report\` | \`docs\` (1 to ${MAX_REPORT_DOCS} entries \`{ name, doc }\`, \`name\` a relative \`.json\` path such as \`guide/setup.json\`) | ` +
  '`{ summary: { docs, problems: { validate, lint, links }, orphans, dead_links }, docs: [{ name, title, words, minutes, problems: [{ check, rule, path, message }], links_in, links_out }], dead_links: [{ name, path, href }], orphans: [name...] }`, ' +
  'the data `portable-doc report --json --no-config` gives for the same docs written as files named `name`: validate and lint as `check` runs them, words and minutes as `stats` counts them, links in and out as `graph` maps them; ' +
  'a dead link is a `#name` naming no heading anchor or block id of its doc, or a relative `.json` address naming no doc sent or no anchor in it (other files and the web are not judged: nothing is read or fetched); a name that is not a relative `.json` path or a name used twice is `InvalidParams` naming it |';

export const schema = {
  annotations: LOCAL,
  description:
    `Report the health of 1 to ${MAX_REPORT_DOCS} PortableDocs in one call, the data portable-doc report --json --no-config gives for the same docs written as files named name (a relative .json path such as guide/setup.json). ` +
    'Gives { summary: { docs, problems: { validate, lint, links }, orphans, dead_links }, docs: [{ name, title, words, minutes, problems: [{ check, rule, path, message }], links_in, links_out }], dead_links: [{ name, path, href }], orphans: [name...] }: ' +
    'each doc\'s validate errors and lint problems as the check tool finds them, its words and reading minutes as the stats tool counts them, and the links to it from and from it to the other docs as the graph tool maps them. ' +
    'A dead link is a #name that names no heading anchor or block id of its own doc, or a relative .json address that names no doc sent, or no anchor or block id in it; addresses to other files and the web are not judged, as nothing is read from disk and nothing is fetched. ' +
    'orphans are the docs no other doc links to. Fix a problem with one apply_ops edit to the block at its path. A name that is not a relative .json path, or a name used twice, is InvalidParams.',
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

const blocksOf = (doc) => (Array.isArray(doc) ? doc : doc.blocks);
const quoted = (s) => JSON.stringify(clip(s));

/** The docs sent, checked: [{ file, doc }], file the name. */
function sent(args, size) {
  const { docs } = args;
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

// check's links rows for one doc, as links --check finds them with only the docs sent on disk: its #names against
// its own anchors and ids, its relative .json addresses against the docs sent and their anchors and ids.
function deadIn({ file, doc }, byPath, anchors) {
  return links(blocksOf(doc))
    .filter((l) => {
      if (l.href.startsWith('#')) return !ownFound(anchors(file), l.href);
      if (!isRelative(l.href) || !/\.json$/i.test(target(l.href))) return false;
      const to = linkTarget(l, file, byPath, []);
      return to === undefined || (fragment(l.href) !== '' && !anchors(to).has(fragment(l.href)));
    })
    .map((l) => ({ rule: 'missing', path: l.path, message: `${shown(l.href)} is not there`, href: l.href }));
}

export function handler(args, size) {
  const docs = sent(args, size);
  const docOf = new Map(docs.map((d) => [d.file, d.doc]));
  const seen = new Map();
  const anchors = (file) => (seen.has(file) ? seen.get(file) : seen.set(file, anchorsOf(docOf.get(file))).get(file));
  const byPath = new Map(docs.map((d) => [path.resolve(d.file), d.file]));
  const lintOptions = lintOptionsOf({}, null);
  const list = edges(docs);
  const dead = [];
  const rows = docs.map((d) => {
    const problems = [];
    for (const check of CHECKS) {
      const found = check === 'links' ? deadIn(d, byPath, anchors) : RUN[check](d.file, d.doc, lintOptions);
      for (const p of found) problems.push({ check, rule: p.rule, path: p.path, message: p.message });
      if (check === 'links') for (const p of found) dead.push({ name: d.file, path: p.path, href: p.href });
    }
    const { words, minutes } = stats(d.doc);
    const title = isMap(d.doc) && typeof d.doc.title === 'string' ? d.doc.title.trim() : '';
    return { name: d.file, title, words, minutes, problems, links_in: list.filter((e) => e.to === d.file).length, links_out: list.filter((e) => e.from === d.file).length };
  });
  const all = rows.flatMap((r) => r.problems);
  const orphans = orphansOf(docs.map((d) => d.file), list);
  const summary = { docs: rows.length, problems: Object.fromEntries(CHECKS.map((c) => [c, all.filter((p) => p.check === c).length])), orphans: orphans.length, dead_links: dead.length };
  return result({ summary, docs: rows, dead_links: dead, orphans }, false, 'report');
}
