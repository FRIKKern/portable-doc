// SPDX-License-Identifier: Apache-2.0
// The report MCP tool: a set of docs' health in one call, as portable-doc report --json gives it for
// the same docs written as files. tools.js lists this file as the tool report, at its order; the
// bin's --help and the README's tool table are built from help, flow and readme.

import path from 'node:path';
import { CHECKS, RUN, lintOptionsOf } from '../../cli/commands/check.js';
import { edges } from '../../cli/commands/graph.js';
import { fragment, isRelative, ownFound, target } from '../../cli/commands/links.js';
import { anchorsOf } from '../../cli/doc-anchors.js';
import { stats } from '../../cli/doc-stats.js';
import { orphansOf } from '../../cli/graph-map.js';
import { links } from '../../cli/link-list.js';
import { shown } from '../../cli/words.js';
import { isName } from '../graph.js';
import { clip } from '../section.js';
import { DOC, LOCAL, bad, checkDoc, isMap, result } from '../tool-kit.js';

export const MIN_REPORT_DOCS = 1;
export const MAX_REPORT_DOCS = 200;

export const order = 285;
export const help = "report each doc's problems, size and links, the dead links and the orphans of a set of docs";
export const flow = 'packages/cli/commands/check.js validate + lint, stats, graph.js edges and the links among the docs sent ─► { summary, docs, dead_links, orphans }';
export const readme =
  `| \`report\` | \`docs\` (${MIN_REPORT_DOCS} to ${MAX_REPORT_DOCS} entries \`{ name, doc }\`, \`name\` a relative \`.json\` path such as \`guide/setup.json\`) | ` +
  '`{ summary: { docs, problems: { validate, lint, links }, orphans, dead_links }, docs: [{ name, title, words, minutes, problems: [{ check, rule, path, message }], links_in, links_out }], dead_links: [{ name, path, href, message }], orphans: [name...] }`, ' +
  'the data `portable-doc report --json` gives for the same docs written as files named `name`, with no portable-doc.json: validate and lint as `check` runs them on each doc, `words` and `minutes` as `stats`, `links_in` and `links_out` the links between the docs as `graph` finds them, `orphans` the docs no other doc links to; ' +
  'as `links` `missing` each `#anchor` naming no heading anchor or block id of its doc and each relative `.json` address naming no doc sent or no anchor in it (nothing is read from disk, so addresses to other files and the web are not judged), each also a `dead_links` row; ' +
  'a name that is not a relative `.json` path, a name used twice, or a `doc` that is not a doc is `InvalidParams` naming it |';

export const schema = {
  annotations: LOCAL,
  description:
    `Report the health of ${MIN_REPORT_DOCS} to ${MAX_REPORT_DOCS} PortableDocs in one call, as portable-doc report --json does for the same docs written as files named name (a relative .json path such as guide/setup.json). ` +
    'Gives { summary: { docs, problems: { validate, lint, links }, orphans, dead_links }, docs: [{ name, title, words, minutes, problems: [{ check, rule, path, message }], links_in, links_out }], dead_links: [{ name, path, href, message }], orphans: [name...] }: ' +
    'each doc\'s validate and lint problems as check gives them, its words and reading minutes as stats counts them, and the links to and from it among the docs sent as graph finds them; ' +
    'links problems (rule missing, also listed in dead_links) are each #anchor naming no heading anchor or block id of its doc and each relative .json address naming no doc sent or no anchor in it; addresses to other files and the web are not judged. ' +
    'orphans are the docs no other doc links to. Nothing is read from or written to disk. Fix a problem with one apply_ops edit to the block at its path. A name that is not a relative .json path or a name used twice is InvalidParams.',
  inputSchema: {
    type: 'object',
    properties: {
      docs: {
        type: 'array',
        minItems: MIN_REPORT_DOCS,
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

/** The links check of `file`'s doc against the docs sent (`byPath`: resolved name to its doc), as RUN.links rows: nothing read from disk. */
function linkProblems(file, doc, byPath) {
  let own; // read only when the doc has a #link, as links --check does
  const dead = links(Array.isArray(doc) ? doc : doc.blocks).filter((l) => {
    if (l.href.startsWith('#')) return !ownFound((own ??= anchorsOf(doc)), l.href);
    if (!isRelative(l.href) || target(l.href) === '') return false;
    const there = byPath.get(path.resolve(path.dirname(file), target(l.href)));
    if (there === undefined) return /\.json$/i.test(target(l.href));
    return fragment(l.href) !== '' && !anchorsOf(there).has(fragment(l.href));
  });
  return dead.map((l) => ({ rule: 'missing', path: l.path, message: `${shown(l.href)} is not there`, href: l.href }));
}

export function handler(args, size) {
  const { docs } = args;
  if (!Array.isArray(docs) || docs.length < MIN_REPORT_DOCS || docs.length > MAX_REPORT_DOCS) throw bad(`docs must be an array of ${MIN_REPORT_DOCS} to ${MAX_REPORT_DOCS} { name, doc } entries`);
  const names = [];
  docs.forEach((entry, i) => {
    if (!isMap(entry)) throw bad(`docs[${i}] must be an object { name, doc }`);
    for (const key of Object.keys(entry)) if (key !== 'name' && key !== 'doc') throw bad(`docs[${i}] takes no key ${quoted(key)}; it takes name, doc`);
    if (typeof entry.name !== 'string' || !isName(entry.name)) throw bad(`docs[${i}].name ${typeof entry.name === 'string' ? quoted(entry.name) : 'must be a string and'} is not a relative .json path such as guide/setup.json`);
    if (names.includes(entry.name)) throw bad(`docs[${i}].name ${quoted(entry.name)} is already the name of an earlier doc; give each doc its own name`);
    names.push(entry.name);
    checkDoc(entry.doc, size, `docs[${i}].doc`);
  });
  // As portable-doc report --no-config: lint's own defaults.
  const lintOptions = lintOptionsOf({}, null);
  const files = docs.map(({ name, doc }) => ({ file: name, doc }));
  const byPath = new Map(files.map((d) => [path.resolve(d.file), d.doc]));
  const list = edges(files);
  const deadLinks = [];
  const rows = files.map(({ file, doc }) => {
    const problems = [];
    for (const check of CHECKS) {
      const found = check === 'links' ? linkProblems(file, doc, byPath) : RUN[check](file, doc, lintOptions);
      for (const p of found) {
        problems.push({ check, rule: p.rule, path: p.path, message: p.message });
        if (check === 'links') deadLinks.push({ name: file, path: p.path, href: p.href, message: p.message });
      }
    }
    const { words, minutes } = stats(doc);
    const title = isMap(doc) && typeof doc.title === 'string' ? doc.title.trim() : '';
    return { name: file, title, words, minutes, problems, links_in: list.filter((e) => e.to === file).length, links_out: list.filter((e) => e.from === file).length };
  });
  const all = rows.flatMap((r) => r.problems);
  const orphans = orphansOf(names, list);
  const summary = { docs: rows.length, problems: Object.fromEntries(CHECKS.map((c) => [c, all.filter((p) => p.check === c).length])), orphans: orphans.length, dead_links: deadLinks.length };
  return result({ summary, docs: rows, dead_links: deadLinks, orphans }, false, 'report');
}
