// SPDX-License-Identifier: Apache-2.0
// The report MCP tool: the health of a set of docs in one call, as portable-doc report --json gives it for
// the same docs written as files. tools.js lists this file as the tool report, at its order; the bin's
// --help and the README's tool table are built from help, flow and readme.

import path from 'node:path';
import { stats } from '../../cli/doc-stats.js';
import { orphansOf } from '../../cli/graph-map.js';
import { RUN, lintOptionsOf } from '../../cli/commands/check.js';
import { edges } from '../../cli/commands/graph.js';
import { fragment, isRelative, ownFound, target } from '../../cli/commands/links.js';
import { anchorsOf } from '../../cli/doc-anchors.js';
import { links } from '../../cli/link-list.js';
import { shown } from '../../cli/words.js';
import { isName } from '../graph.js';
import { clip } from '../section.js';
import { DOC, LOCAL, bad, checkDoc, isMap, result } from '../tool-kit.js';

export const MAX_REPORT_DOCS = 200;
// The checks report runs: check's, but budget, which needs portable-doc.json.
const CHECKS = ['validate', 'lint', 'links'];

export const order = 248;
export const help = 'report the health of a set of docs: each doc\'s problems, size and links, the dead links and the orphans';
export const flow = 'packages/cli/commands/check.js validate + lint, stats, packages/cli/commands/graph.js edges over the docs sent ─► { summary, docs, dead_links, orphans }';
export const readme =
  '| `report` | `docs` (1 to 200 entries `{ name, doc }`, `name` a relative `.json` path such as `guide/setup.json`) | ' +
  '`{ summary: { docs, problems: { validate, lint, links }, orphans, dead_links }, docs: [{ name, title, words, minutes, problems, links_in, links_out }], dead_links: [{ name, path, href }], orphans: [name] }`, ' +
  'what `portable-doc report --json --no-config` gives for the same docs written as files named `name`: each doc\'s `problems` (`{ check, rule, path, message }`, validate, lint and links as `check` finds them), its words and minutes as `stats` counts them, ' +
  'its links in from and out to the other docs as `graph` maps them; a dead link is a `#anchor` naming no heading anchor or block id of its doc, or a relative `.json` address naming no doc sent or no anchor in it (other files and the web are not judged, nothing is read or fetched); ' +
  '`orphans` the docs no other doc links to; a name that is not a relative `.json` path, a name used twice, or a `doc` that is not a doc is `InvalidParams` naming it |';

export const schema = {
  annotations: LOCAL,
  description:
    `Report the health of 1 to ${MAX_REPORT_DOCS} PortableDocs in one call, as portable-doc report --json --no-config does for the same docs written as files named name (a relative .json path such as guide/setup.json). ` +
    'Gives { summary: { docs, problems: { validate, lint, links }, orphans, dead_links }, docs: [{ name, title, words, minutes, problems, links_in, links_out }], dead_links: [{ name, path, href }], orphans: [name] }: ' +
    'each doc\'s problems ({ check, rule, path, message }) as the check tool finds them with lint\'s defaults, words and minutes as the stats tool counts them, links_in and links_out the links between the docs sent as the graph tool maps them. ' +
    'A dead link is a #anchor naming no heading anchor or block id of its doc, or a relative .json address naming no doc sent or no anchor in that doc; other files and web addresses are not judged, and nothing is read from disk or fetched. ' +
    'orphans are the docs no other doc links to. Fix each problem with one apply_ops edit to the block at its path. A name that is not a relative .json path or a name used twice is InvalidParams.',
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
        description: 'The docs to report on, in order: the folder the report reads',
      },
    },
    required: ['docs'],
    additionalProperties: false,
  },
};

const quoted = (s) => JSON.stringify(clip(s));
const blocksOf = (doc) => (Array.isArray(doc) ? doc : doc.blocks);

/** The docs sent as [{ file, doc }], each name and doc checked; a wrong entry is InvalidParams naming it. */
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
 * The dead links of `file`'s doc, in document order, as check's links finds them on disk when the docs sent are
 * all the files: a #anchor not in the doc, a relative .json address naming no doc sent or no anchor of it.
 */
function deadLinks(file, doc, byPath, anchors) {
  return links(blocksOf(doc)).filter((l) => {
    if (l.href.startsWith('#')) return !ownFound(anchors(file), l.href);
    if (!isRelative(l.href) || !/\.json$/i.test(target(l.href))) return false;
    const to = byPath.get(path.resolve(path.dirname(file), target(l.href)));
    return to === undefined || (fragment(l.href) !== '' && !anchors(to).has(fragment(l.href)));
  });
}

export function reportReply(args, size) {
  const docs = docsOf(args.docs, size);
  const lintOptions = lintOptionsOf({}, null);
  const list = edges(docs);
  const byPath = new Map(docs.map((d) => [path.resolve(d.file), d.file]));
  const docOf = new Map(docs.map((d) => [d.file, d.doc]));
  const seen = new Map();
  const anchors = (file) => (seen.has(file) ? seen.get(file) : seen.set(file, anchorsOf(docOf.get(file))).get(file));
  const dead = [];
  const rows = docs.map(({ file, doc }) => {
    const missing = deadLinks(file, doc, byPath, anchors);
    for (const l of missing) dead.push({ name: file, path: l.path, href: l.href });
    const found = {
      validate: RUN.validate(file, doc),
      lint: RUN.lint(file, doc, lintOptions),
      links: missing.map((l) => ({ rule: 'missing', path: l.path, message: `${shown(l.href)} is not there` })),
    };
    const problems = CHECKS.flatMap((check) => found[check].map((p) => ({ check, rule: p.rule, path: p.path, message: p.message })));
    const { words, minutes } = stats(doc);
    const title = isMap(doc) && typeof doc.title === 'string' ? doc.title.trim() : '';
    return { name: file, title, words, minutes, problems, links_in: list.filter((e) => e.to === file).length, links_out: list.filter((e) => e.from === file).length };
  });
  const all = rows.flatMap((r) => r.problems);
  const orphans = orphansOf(docs.map((d) => d.file), list);
  return {
    summary: { docs: rows.length, problems: Object.fromEntries(CHECKS.map((c) => [c, all.filter((p) => p.check === c).length])), orphans: orphans.length, dead_links: dead.length },
    docs: rows,
    dead_links: dead,
    orphans,
  };
}

export const handler = (args, size) => result(reportReply(args, size), false, 'report');
