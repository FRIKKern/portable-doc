// SPDX-License-Identifier: Apache-2.0
// The report MCP tool: the health of a set of docs in one call, as portable-doc report --json gives it
// for the same docs written as files. tools.js lists this file as the tool report, at its order; the
// bin's --help and the README's tool table are built from help, flow and readme. See tools.js.

import path from 'node:path';
import { CHECKS, RUN, lintOptionsOf } from '../../cli/commands/check.js';
import { edges } from '../../cli/commands/graph.js';
import { fragment, isRelative, ownFound, target } from '../../cli/commands/links.js';
import { anchorsOf } from '../../cli/doc-anchors.js';
import { stats } from '../../cli/doc-stats.js';
import { orphansOf } from '../../cli/graph-map.js';
import { links } from '../../cli/link-list.js';
import { compareReports, readSaved, savedReport } from '../../cli/report-compare.js';
import { shown } from '../../cli/words.js';
import { isName } from '../graph.js';
import { DOC, LOCAL, bad, checkDoc, isMap, result } from '../tool-kit.js';

export const MAX_REPORT_DOCS = 200;
// portable-doc report runs check's checks but budget, which needs portable-doc.json's budget.
const REPORTED = CHECKS.filter((c) => c !== 'budget');
const blocksOf = (doc) => (Array.isArray(doc) ? doc : doc.blocks);

export const order = 380;
export const help = "report a set of docs' problems, sizes, links, dead links and orphans in one call";
export const flow = 'packages/cli/commands/check.js RUN + doc-stats.js stats + commands/graph.js edges ─► { summary, docs, dead_links, orphans }';
export const readme =
  `| \`report\` | \`docs\` (1 to ${MAX_REPORT_DOCS} entries \`{ name, doc }\`, \`name\` a relative \`.json\` path such as \`guide/setup.json\`) | ` +
  '`{ summary: { docs, problems: { validate, lint, links }, orphans, dead_links }, docs: [{ name, title, words, minutes, problems, links_in, links_out }], dead_links: [{ name, path, href }], orphans: [name...] }`, ' +
  'the data `portable-doc report --json --no-config` gives for the same docs written as files named `name`: each doc\'s problems as `check` lists them (`{ check, rule, path, message }`, lint with its default choices), ' +
  'its words and minutes as `stats` counts them, its links in and out as `graph` links the docs; a dead link is a `#name` the doc lacks, or a relative address to no doc sent or to a `#name` that doc lacks; ' +
  'optional `save` (`true` adds `saved`, the report object `portable-doc report --save` writes for these docs, `name` as its `file`, to keep and send back later as `compare`), ' +
  'optional `compare` (a saved report, as `save` gives it or `report --save` writes it: adds `changes`, `{ docs: { added, removed }, problems: { new, fixed }, deadLinks: { new, fixed }, words: { before, after, docs } }`, what `report --compare --json` gives against it, docs matched by `name`); ' +
  'nothing is read from disk and no address is fetched; a name that is not a relative `.json` path, a name used twice, a `doc` that is not a doc, or a `compare` that is not a saved report is `InvalidParams` |';

export const schema = {
  annotations: LOCAL,
  description:
    `Report the health of 1 to ${MAX_REPORT_DOCS} PortableDocs in one call, as portable-doc report --json --no-config does for the same docs written as files named name (a relative .json path such as guide/setup.json). ` +
    'Gives { summary: { docs, problems: { validate, lint, links }, orphans, dead_links }, docs: [{ name, title, words, minutes, problems: [{ check, rule, path, message }], links_in, links_out }], dead_links: [{ name, path, href }], orphans: [name...] }: ' +
    'problems as the check tool lists them (lint with its default choices), words and minutes as the stats tool counts them, links_in and links_out as the graph tool links the docs, ' +
    'dead_links each #name link the doc lacks and each relative address that names no doc sent or a #name that doc lacks, orphans the docs no other doc links to. Nothing is read from disk and no address is fetched. ' +
    'Fix a problem with one apply_ops edit to the block at its path. save: true adds saved, the object portable-doc report --save writes, to keep and send back as compare next time; ' +
    'compare (a saved report) adds changes, as report --compare --json gives them: docs added and removed, problems new and fixed, dead links new and fixed, words before and after per doc. ' +
    'A name that is not a relative .json path, a name used twice or a compare that is not a saved report is InvalidParams.',
  inputSchema: {
    type: 'object',
    properties: {
      docs: {
        type: 'array',
        minItems: 1,
        maxItems: MAX_REPORT_DOCS,
        items: {
          type: 'object',
          properties: { name: { type: 'string', minLength: 1, description: "The doc's relative file name, such as guide/setup.json; links resolve against it" }, doc: DOC },
          required: ['name', 'doc'],
          additionalProperties: false,
        },
        description: 'The docs to report on, in order',
      },
      save: { type: 'boolean', description: 'Also give saved, the report as portable-doc report --save writes it, to send back as compare later' },
      compare: { type: 'object', description: 'A saved report (save\'s saved, or a file report --save wrote, as an object): also give changes since it' },
    },
    required: ['docs'],
    additionalProperties: false,
  },
};

// The anchors and ids of the doc sent as `name`, worked out once per call, as links --check reads each file once.
function anchorsFor(name, byName, cache) {
  if (!cache.has(name)) cache.set(name, anchorsOf(byName.get(name)));
  return cache.get(name);
}

// Whether a relative address from `name` names a doc sent (and its #name, when it has one), or a folder one is in.
function reaches(name, href, byName, cache) {
  const to = target(href);
  if (to === '') return true;
  const at = path.posix.normalize(path.posix.join(path.posix.dirname(name), to)).replace(/\/$/, '');
  if (!byName.has(at)) return at === '.' || [...byName.keys()].some((n) => n.startsWith(`${at}/`));
  return fragment(href) === '' || anchorsFor(at, byName, cache).has(fragment(href));
}

/** The dead links of the doc `name`: [{ path, href }] in block order, as check's links check finds them on disk. The inventory tool counts them too. */
export function deadLinks(name, doc, byName, cache) {
  const all = links(blocksOf(doc));
  const names = all.some((l) => l.href.startsWith('#')) ? anchorsFor(name, byName, cache) : new Set();
  return all.filter((l) => (l.href.startsWith('#') ? !ownFound(names, l.href) : isRelative(l.href) && !reaches(name, l.href, byName, cache))).map((l) => ({ path: l.path, href: l.href }));
}

/**
 * The report of `docs` ([{ name, doc }], checked here): { summary, docs, dead_links, orphans }, each row with its
 * name, title, words, minutes, problems and links in and out. The badge tool counts from it too.
 */
export function reportOf(docs, size) {
  if (!Array.isArray(docs) || docs.length < 1 || docs.length > MAX_REPORT_DOCS) throw bad(`docs must be an array of 1 to ${MAX_REPORT_DOCS} { name, doc } entries`);
  const byName = new Map();
  docs.forEach((entry, i) => {
    if (!isMap(entry)) throw bad(`docs[${i}] must be an object { name, doc }`);
    for (const key of Object.keys(entry)) if (key !== 'name' && key !== 'doc') throw bad(`docs[${i}] takes no key ${shown(key)}; it takes name, doc`);
    if (typeof entry.name !== 'string' || !isName(entry.name)) throw bad(`docs[${i}].name ${typeof entry.name === 'string' ? shown(entry.name) : 'must be a string and'} is not a relative .json path such as guide/setup.json`);
    if (byName.has(entry.name)) throw bad(`docs[${i}].name ${shown(entry.name)} is already the name of an earlier doc; give each doc its own name`);
    checkDoc(entry.doc, size, `docs[${i}].doc`);
    byName.set(entry.name, entry.doc);
  });
  const files = docs.map(({ name, doc }) => ({ file: name, doc }));
  const list = edges(files);
  const lintOptions = lintOptionsOf({}, null);
  const dead = [];
  const cache = new Map();
  const rows = files.map(({ file: name, doc }) => {
    const problems = REPORTED.flatMap((check) => {
      if (check !== 'links') return RUN[check](name, doc, lintOptions).map((p) => ({ check, rule: p.rule, path: p.path, message: p.message }));
      const found = deadLinks(name, doc, byName, cache);
      for (const l of found) dead.push({ name, ...l });
      return found.map((l) => ({ check, rule: 'missing', path: l.path, message: `${shown(l.href)} is not there` }));
    });
    const { words, minutes } = stats(doc);
    const title = isMap(doc) && typeof doc.title === 'string' ? doc.title.trim() : '';
    return { name, title, words, minutes, problems, links_in: list.filter((e) => e.to === name).length, links_out: list.filter((e) => e.from === name).length };
  });
  const all = rows.flatMap((r) => r.problems);
  const problems = Object.fromEntries(REPORTED.map((c) => [c, all.filter((p) => p.check === c).length]));
  const orphans = orphansOf([...byName.keys()], list);
  return { summary: { docs: rows.length, problems, orphans: orphans.length, dead_links: dead.length }, docs: rows, dead_links: dead, orphans };
}

export function handler(args, size) {
  const { docs, save, compare } = args;
  if (save !== undefined && typeof save !== 'boolean') throw bad('save must be true or false');
  const old = compare === undefined ? null : readSaved(compare);
  if (compare !== undefined && !old) throw bad('compare must be a saved report: an object of kind "portable-doc report", as save gives it or report --save writes it');
  const out = reportOf(docs, size);
  const { docs: rows, summary: { problems }, orphans } = out;
  if (save || old) {
    // The data report --json gives for these docs, each name its file: what --save keeps and --compare reads.
    const deadLinks = rows.flatMap((r) => r.problems.filter((p) => p.check === 'links').map((p) => ({ file: r.name, path: p.path, message: p.message })));
    const data = {
      summary: { docs: rows.length, problems, orphans: orphans.length, deadLinks: deadLinks.length },
      docs: rows.map((r) => ({ file: r.name, title: r.title, words: r.words, minutes: r.minutes, problems: r.problems, in: r.links_in, out: r.links_out })),
      deadLinks,
      orphans,
    };
    if (save) out.saved = savedReport(data);
    if (old) out.changes = compareReports(old, data);
  }
  return result(out, false, 'report');
}
